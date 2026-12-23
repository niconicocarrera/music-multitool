import importlib

import pytest
from fastapi.testclient import TestClient

import main

PRIVATE = [("GET", "/admin/sources"), ("GET", "/sessions"), ("POST", "/ingest/url"), ("DELETE", "/admin/sources/x")]


@pytest.fixture
def paths(monkeypatch):
    def load(public):
        monkeypatch.setattr("dotenv.load_dotenv", lambda *args, **kwargs: False)
        monkeypatch.setenv("PUBLIC_MODE", public)
        app = importlib.reload(main).app
        return app, {route.path for route in app.routes}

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
    assert {"/admin/sources", "/sessions", "/ingest/pdf", "/query"} <= routes
