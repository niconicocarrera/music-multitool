"""The container's front: the page and the backend at one address."""

import importlib

import pytest
from fastapi.testclient import TestClient

import main


@pytest.fixture
def client(tmp_path, monkeypatch):
    (tmp_path / "assets").mkdir()
    (tmp_path / "desk.html").write_text("<title>MULTI</title>")
    (tmp_path / "index.html").write_text("the old page")
    (tmp_path / "assets" / "a-1.js").write_text("1")
    (tmp_path / "secret.txt").write_text("secret")
    monkeypatch.setattr("dotenv.load_dotenv", lambda *args, **kwargs: False)
    monkeypatch.setenv("WEB_DIR", str(tmp_path))
    for name, value in {
        "REQUIRE_LOGIN": "true", "GOOGLE_CLIENT_ID": "c", "SESSION_SECRET": "s" * 40, "ADMIN_EMAILS": "a@example.com",
    }.items():  # fmt: skip
        monkeypatch.setenv(name, value)
    importlib.reload(main)
    import web

    app = importlib.reload(web)
    loaded = []
    monkeypatch.setattr(app, "embed", loaded.append)
    with TestClient(app.app, base_url="https://multi.test") as client:
        assert loaded == ["ready"]  # the search model is in before the first request
        yield client
    monkeypatch.undo()
    importlib.reload(main)


def test_the_page_opens_for_anyone_with_its_safety_headers(client):
    reply = client.get("/")
    assert reply.status_code == 200 and "MULTI" in reply.text
    policy = reply.headers["content-security-policy"]
    assert "default-src 'none'" in policy and "frame-ancestors 'none'" in policy
    assert "unsafe" not in policy.split("script-src")[1].split(";")[0]
    assert reply.headers["cache-control"] == "no-cache"
    assert client.get("/desk.html").status_code == 200


def test_assets_are_kept_by_the_browser_and_misses_are_not(client):
    assert "immutable" in client.get("/assets/a-1.js").headers["cache-control"]
    assert client.get("/assets/gone.js").headers["cache-control"] == "no-cache"


def test_the_backend_sits_behind_its_gate_under_api(client):
    assert client.get("/api/health").json()["login"] is True
    assert client.get("/api/auth/config").status_code == 200
    for path in ("/api", "/api/", "/api/sources", "/api/admin/sources", "/api/docs", "/api//admin/sources", "/api/api/health"):
        assert client.get(path).status_code == 401, path


@pytest.mark.parametrize(
    "path", ["/index.html", "/secret.txt", "/assets/../secret.txt", "/assets/%2e%2e/secret.txt", "/assets/..%2fsecret.txt",
             "/sources", "/health", "/admin/sources", "/apix", "/assets/"],
)  # fmt: skip
def test_nothing_else_is_served(client, path):
    import httpx

    url = httpx.URL("https://multi.test").copy_with(raw_path=path.encode())
    assert client.get(url).status_code == 404
