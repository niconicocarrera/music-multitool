"""Login is on in these tests. Google and the Network portal are stand-ins: a test key signs the ID tokens."""

import importlib
import json
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from types import SimpleNamespace

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient

import main
from core import auth, gate
from db.client import get_db

HOME = "https://multi.test"
SECRET = "s" * 40
OWNER, MEMBER, STRANGER = "owner@example.com", "member@example.com", "stranger@example.com"
SETTINGS = {
    "REQUIRE_LOGIN": "true",
    "GOOGLE_CLIENT_ID": "client-1",
    "SESSION_SECRET": SECRET,
    "ADMIN_EMAILS": f" {OWNER.upper()} ,",
    "MEMBERS_URL": "https://portal.test/svc/member",
    "MEMBERS_TOKEN": "t" * 32,
}
KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
OTHER_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)


class EmptyDb:
    """Every query works and finds nothing."""

    data = []

    def __getattr__(self, name):
        return lambda *args, **kwargs: self


@pytest.fixture
def server(monkeypatch):
    monkeypatch.setattr("dotenv.load_dotenv", lambda *args, **kwargs: False)
    for name, value in SETTINGS.items():
        monkeypatch.setenv(name, value)
    monkeypatch.delenv("PUBLIC_MODE", raising=False)
    monkeypatch.setattr(auth.GoogleKeys, "find", lambda self, kid: KEY.public_key() if kid == "k1" else None)
    portal = SimpleNamespace(members={MEMBER}, up=True, calls=[])

    def answer(request):
        portal.calls.append(request)
        if not portal.up:
            raise httpx.ConnectError("down")
        return httpx.Response(200, json={"member": json.loads(request.content)["email"] in portal.members})

    make_members = auth.Members
    monkeypatch.setattr(auth, "Members", lambda settings: make_members(settings, httpx.MockTransport(answer)))
    app = importlib.reload(main).app
    app.dependency_overrides[get_db] = EmptyDb
    app.state.portal = portal
    yield app
    monkeypatch.undo()
    importlib.reload(main)


def browser(app, **headers):
    return TestClient(app, base_url=HOME, headers={"Origin": HOME, **headers})


def id_token(nonce, email=OWNER, key=KEY, kid="k1", alg="RS256", **claims):
    now = int(time.time())
    body = {
        "iss": "https://accounts.google.com", "aud": "client-1", "email": email, "email_verified": True,
        "name": "Test Person", "iat": now, "exp": now + 3600, "nonce": nonce, **claims,
    }  # fmt: skip
    return jwt.encode({k: v for k, v in body.items() if v is not None}, key, alg, {"kid": kid})


def sign_in(app, email):
    client = browser(app)
    nonce = client.get("/auth/config").json()["nonce"]
    reply = client.post("/auth/google", json={"credential": id_token(nonce, email)})
    return client, reply


def signed_in(app, email):
    client, reply = sign_in(app, email)
    assert reply.status_code == 200, reply.text
    return client


def every_route(app):
    yield from (("GET", "/docs"), ("GET", "/openapi.json"))
    for path, methods in app.openapi()["paths"].items():
        for method in methods:
            yield method.upper(), path.replace("{source_id}", "x").replace("{session_id}", "x")


def test_a_stranger_reaches_only_the_sign_in_routes(server):
    client = browser(server)
    routes = list(every_route(server))
    assert len(routes) > 20
    reached = {(m, p) for m, p in routes if client.request(m, p).status_code not in (401,)}
    assert reached == gate.PUBLIC


def test_a_member_can_ask_and_read_but_not_change_anything(server):
    client = signed_in(server, MEMBER)
    private = [route for route in every_route(server) if route not in gate.PUBLIC]
    allowed = {(m, p) for m, p in private if client.request(m, p).status_code not in (401, 403)}
    assert allowed == {
        ("GET", "/auth/me"), ("GET", "/sources"), ("GET", "/sources/x/pages"), ("GET", "/sources/x/find"), ("GET", "/wizard"), ("POST", "/wizard/pick"),
        ("POST", "/query"), ("POST", "/retrieve"),
    }  # fmt: skip
    assert client.get("/auth/me").json() == {"email": MEMBER, "name": "Test Person", "can_edit": False}


def test_the_owner_can_change_the_library(server):
    client = signed_in(server, OWNER)
    assert client.get("/auth/me").json()["can_edit"] is True
    assert client.get("/admin/sources").status_code == 200
    assert server.state.portal.calls == []  # the owner gets in even when the portal is down


@pytest.mark.parametrize(
    "path", ["/admin/sources/", "//admin/sources", "/sources/../admin/sources", "/sources/x/pages/..", "/sources%0a",
             "/admin/sources%3F/pages", "/auth/me/", "/docs", "/openapi.json", "/SOURCES"],
)  # fmt: skip
def test_odd_paths_do_not_get_a_member_past_the_gate(server, path):
    client = signed_in(server, MEMBER)
    reply = client.get(httpx.URL(HOME).copy_with(raw_path=path.encode()), follow_redirects=False)
    assert reply.status_code in (403, 404)


def test_a_made_up_host_does_not_change_the_path(server):
    client = signed_in(server, MEMBER)
    assert client.get("/admin/sources", headers={"Host": "multi.test/health?"}).status_code == 403
    assert browser(server).get("/admin/sources", headers={"Host": "multi.test/health?"}).status_code == 401


def test_someone_not_on_the_list_is_told_so_and_gets_no_session(server):
    client, reply = sign_in(server, STRANGER)
    assert reply.status_code == 403 and "not on the member list" in reply.json()["detail"]
    assert client.get("/sources").status_code == 401


def test_someone_taken_off_the_list_is_out_within_a_minute(server, monkeypatch):
    client = signed_in(server, MEMBER)
    server.state.portal.members.clear()
    assert client.get("/sources").status_code == 200  # checked moments ago
    later = time.monotonic() + auth.MEMBER_SECONDS + 1
    monkeypatch.setattr(auth.time, "monotonic", lambda: later)
    reply = client.get("/sources")
    assert reply.status_code == 401 and reply.headers["x-signed-out"] == "1"


def test_members_wait_when_the_portal_is_down(server):
    server.state.portal.up = False
    _, reply = sign_in(server, MEMBER)
    assert reply.status_code == 503


def test_the_email_goes_to_the_portal_in_the_body_with_the_token(server):
    signed_in(server, MEMBER)
    call = server.state.portal.calls[0]
    assert call.headers["authorization"] == "Bearer " + "t" * 32
    assert MEMBER not in str(call.url)


@pytest.mark.parametrize(
    "change",
    [
        {"aud": "another-app"},
        {"iss": "https://evil.example"},
        {"exp": int(time.time()) - 3600},
        {"email_verified": False},
        {"email_verified": "true"},
        {"nonce": "someone-elses"},
        {"nonce": None},
        {"exp": None},
        {"key": OTHER_KEY},
        {"kid": "unknown"},
    ],
    ids=lambda c: next(iter(c)),
)
def test_a_bad_google_token_is_refused(server, change):
    client = browser(server)
    nonce = client.get("/auth/config").json()["nonce"]
    reply = client.post("/auth/google", json={"credential": id_token(**{"nonce": nonce, **change})})
    assert reply.status_code == 401
    assert gate.SESSION_COOKIE not in client.cookies


def test_a_token_that_skips_the_signature_is_refused(server):
    client = browser(server)
    nonce = client.get("/auth/config").json()["nonce"]
    for token in (id_token(nonce, key=None, alg="none"), id_token(nonce, key="client-1" * 8, alg="HS256"), "a.b.c", ""):
        assert client.post("/auth/google", json={"credential": token}).status_code == 401


def test_a_used_sign_in_cannot_be_replayed(server):
    client = browser(server)
    token = id_token(client.get("/auth/config").json()["nonce"])
    assert client.post("/auth/google", json={"credential": token}).status_code == 200
    assert client.post("/auth/google", json={"credential": token}).status_code == 401  # the nonce is spent
    assert browser(server).post("/auth/google", json={"credential": token}).status_code == 401


def test_a_forged_or_old_session_is_refused(server):
    now = int(time.time())
    good = {"iss": "multi", "email": OWNER, "name": "", "iat": now, "exp": now + 100}
    bad = [
        jwt.encode(good, "x" * 40, "HS256"),
        jwt.encode({**good, "exp": now - 1}, SECRET, "HS256"),
        jwt.encode({k: v for k, v in good.items() if k != "exp"}, SECRET, "HS256"),
        jwt.encode({**good, "iss": "other"}, SECRET, "HS256"),
        jwt.encode(good, None, "none"),
        "nonsense",
    ]
    for token in bad:
        assert browser(server, Cookie=f"{gate.SESSION_COOKIE}={token}").get("/sources").status_code == 401
    ok = jwt.encode(good, SECRET, "HS256")
    assert browser(server, Cookie=f"{gate.SESSION_COOKIE}={ok}").get("/sources").status_code == 200


def test_the_session_cookie_is_locked_down(server):
    _, reply = sign_in(server, OWNER)
    cookie = next(c for c in reply.headers.get_list("set-cookie") if c.startswith(gate.SESSION_COOKIE + "="))
    parts = {p.strip().lower() for p in cookie.split(";")[1:]}
    assert {"httponly", "secure", "samesite=strict", "path=/"} <= parts
    assert not any(p.startswith("domain") for p in parts)


def test_signing_out_clears_the_cookie(server):
    client = signed_in(server, OWNER)
    assert client.post("/auth/logout").status_code == 200
    assert client.get("/sources").status_code == 401


@pytest.mark.parametrize("origin", ["https://evil.example", "null", "", "https://multi.test.evil.example", "https://multi.test:444"])
def test_another_site_cannot_make_changes(server, origin):
    client = signed_in(server, OWNER)
    assert client.delete("/admin/sources/x", headers={"Origin": origin}).status_code == 403


def test_other_sites_are_not_allowed_to_read_replies(server):
    reply = signed_in(server, OWNER).get("/sources", headers={"Origin": "http://localhost:5173"})
    assert "access-control-allow-origin" not in reply.headers


def test_big_or_unsized_bodies_stop_at_the_gate(server):
    client = signed_in(server, MEMBER)
    assert client.post("/retrieve", content=b"x" * 70_000).status_code == 413
    assert client.post("/retrieve", content=iter([b"x"])).status_code == 411
    assert browser(server).post("/ingest/pdf/steps", content=b"x" * 200_000).status_code == 401
    assert signed_in(server, OWNER).post("/ingest/pdf", headers={"Content-Length": "999999999"}).status_code == 413
    assert client.post("/retrieve", json={"question": "x" * 2001}).status_code == 422


def test_each_person_has_their_own_limit(server, monkeypatch):
    member, owner = signed_in(server, MEMBER), signed_in(server, OWNER)
    ask = {"content": b"{}"}  # refused as incomplete, which is cheap and still counts
    assert {member.post("/retrieve", **ask).status_code for _ in range(20)} == {422}
    reply = member.post("/retrieve", **ask)
    assert reply.status_code == 429 and 0 < int(reply.headers["retry-after"]) <= 61
    assert member.get("/sources").status_code == 200
    assert owner.post("/retrieve", **ask).status_code == 422
    later = time.monotonic() + 62
    monkeypatch.setattr(auth.time, "monotonic", lambda: later)
    assert member.post("/retrieve", **ask).status_code == 422


def test_replies_carry_the_safety_headers(server):
    for reply in (browser(server).get("/health"), browser(server).get("/sources")):
        assert reply.headers["cache-control"] == "private, no-store"
        assert reply.headers["x-content-type-options"] == "nosniff"


def test_health_says_that_login_is_on(server):
    assert browser(server).get("/health").json() == {"status": "ok", "can_edit": False, "login": True}


@pytest.mark.parametrize(
    "change",
    [
        {"REQUIRE_LOGIN": "yes"},
        {"GOOGLE_CLIENT_ID": ""},
        {"SESSION_SECRET": "short"},
        {"ADMIN_EMAILS": " , "},
        {"MEMBERS_TOKEN": ""},
        {"MEMBERS_URL": "http://portal.test/svc/member"},
    ],
    ids=lambda c: next(iter(c)),
)
def test_a_half_finished_setup_does_not_start(change):
    with pytest.raises(RuntimeError):
        auth.load_settings({**SETTINGS, **change})


def test_cloud_run_is_never_open_to_everyone_by_mistake():
    with pytest.raises(RuntimeError):
        auth.load_settings({"K_SERVICE": "multi"})
    assert auth.load_settings({"K_SERVICE": "multi", "PUBLIC_MODE": "true"}) is None


def test_login_is_off_unless_asked_for():
    assert auth.load_settings({}) is None
    assert SECRET not in repr(auth.load_settings(SETTINGS))


def test_unknown_key_names_do_not_call_google_in_a_loop(monkeypatch):
    calls = []
    keys = auth.GoogleKeys()
    monkeypatch.setattr(keys._client, "get_signing_keys", lambda refresh=False: calls.append(refresh) or [])
    for _ in range(50):
        assert keys.find("made-up") is None
    assert calls.count(True) == 1


def test_one_person_cannot_hold_every_worker_with_a_slow_model(server, monkeypatch):
    started, finish = threading.Semaphore(0), threading.Event()

    def slow(*args):
        started.release()
        finish.wait(10)
        return {}

    monkeypatch.setattr("core.rag.retrieve", slow)
    member, owner = signed_in(server, MEMBER), signed_in(server, OWNER)
    ask = lambda client: client.post("/retrieve", json={"question": "tempo"}).status_code  # noqa: E731
    with ThreadPoolExecutor() as pool:
        waiting = [pool.submit(ask, member) for _ in range(3)]
        assert all(started.acquire(timeout=5) for _ in waiting)
        assert ask(member) == 429
        other = pool.submit(ask, owner)
        assert started.acquire(timeout=5)  # someone else is still served
        finish.set()
        assert [f.result() for f in [*waiting, other]] == [200] * 4
    assert ask(member) == 200  # and the places are free again
