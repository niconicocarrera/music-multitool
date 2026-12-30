"""What a load test found: each of these made requests fail or the whole server wait."""

import asyncio
import base64
import json
import threading
from concurrent.futures import ThreadPoolExecutor

import pytest

from core import embeddings
from db import client


@pytest.mark.parametrize("prefix", ["/sources", "/admin"])
def test_no_route_makes_a_database_call_on_the_shared_loop(prefix):
    from api import admin, sources

    routes = {"/sources": sources, "/admin": admin}[prefix].router.routes
    assert routes and not [r.path for r in routes if asyncio.iscoroutinefunction(r.endpoint)]


def test_database_calls_do_not_share_one_http2_connection(monkeypatch):
    part = lambda d: base64.urlsafe_b64encode(json.dumps(d).encode()).rstrip(b"=").decode()  # noqa: E731
    key = f"{part({'alg': 'HS256'})}.{part({'role': 'x'})}.c2ln"
    monkeypatch.setenv("SUPABASE_URL", "http://127.0.0.1:9")
    monkeypatch.setenv("SUPABASE_SERVICE_KEY", key)
    monkeypatch.setattr(client, "_db", None)
    session = client.get_db().postgrest.session
    assert session._transport._pool._http2 is False
    assert session.headers["apikey"] == key and str(session.base_url) == "http://127.0.0.1:9/rest/v1/"


def test_searches_take_turns_with_the_model(monkeypatch):
    inside, most, lock = 0, 0, threading.Lock()

    class Model:
        def embed(self, texts):
            nonlocal inside, most
            with lock:
                inside += 1
                most = max(most, inside)
            threading.Event().wait(0.02)
            with lock:
                inside -= 1
            return [embeddings_row for _ in texts]

    class Row(list):
        tolist = lambda self: list(self)  # noqa: E731

    embeddings_row = Row([0.5])
    monkeypatch.setattr(embeddings, "_model", Model())
    with ThreadPoolExecutor(8) as pool:
        assert list(pool.map(embeddings.embed, "abcdefgh")) == [[0.5]] * 8
    assert most == 1
