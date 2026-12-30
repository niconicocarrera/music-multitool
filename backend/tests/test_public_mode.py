import importlib

import pytest
from fastapi.testclient import TestClient

import main
from db.client import get_db

PRIVATE = [("GET", "/admin/sources"), ("GET", "/sessions"), ("POST", "/ingest/url"), ("DELETE", "/admin/sources/x")]


@pytest.fixture
def paths(monkeypatch):
    def load(public):
        monkeypatch.setattr("dotenv.load_dotenv", lambda *args, **kwargs: False)
        monkeypatch.setenv("PUBLIC_MODE", public)
        app = importlib.reload(main).app
        return app, set(app.openapi()["paths"])

    yield load
    monkeypatch.undo()
    importlib.reload(main)


def test_public_mode_serves_no_unprotected_routes(paths):
    app, routes = paths("true")
    client = TestClient(app)
    assert [client.request(method, path).status_code for method, path in PRIVATE] == [404] * 4
    assert client.get("/health").status_code == 200
    assert {"/query", "/retrieve", "/sources"} <= routes


def test_local_mode_serves_everything(paths):
    _, routes = paths("")
    assert {"/admin/sources", "/sessions", "/ingest/pdf", "/ingest/url", "/query"} <= routes


@pytest.fixture
def local(paths):
    app, _ = paths("")
    app.dependency_overrides[get_db] = lambda: None
    return app


@pytest.mark.parametrize("origin", ["https://evil.example", "null", "http://localhost:9999", "http://localhost:5173.evil.example"])
@pytest.mark.parametrize("method, path", [("POST", "/ingest/url"), ("POST", "/ingest/pdf"), ("POST", "/query"), ("DELETE", "/sessions/x")])
def test_another_website_cannot_change_a_server_with_login_off(local, method, path, origin):
    reply = TestClient(local, base_url="http://localhost:8000").request(method, path, headers={"Origin": origin})
    assert (reply.status_code, reply.json()["detail"]) == (403, "That request came from another site.")


@pytest.mark.parametrize("host", ["evil.example:8000", "localhost.evil.example", "127.0.0.1.evil.example:8000", "[", ""])
def test_a_name_pointed_at_this_computer_reads_nothing(local, host):
    reply = TestClient(local, base_url="http://localhost:8000").get("/health", headers={"Host": host})
    assert reply.status_code == 403


@pytest.mark.parametrize("headers", [{}, {"Origin": "http://localhost:5173"}, {"Origin": "http://127.0.0.1:8000"}])
def test_own_pages_and_programs_still_work_with_login_off(local, headers):
    reply = TestClient(local, base_url="http://127.0.0.1:8000").post("/query", json={}, headers=headers)
    assert reply.status_code == 422  # it got as far as "you sent no question"
