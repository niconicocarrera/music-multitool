import json

import httpx
import pytest
from fastapi.testclient import TestClient

from core import llm


@pytest.fixture(autouse=True)
def clean_env(monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.delenv("OLLAMA_BASE_URL", raising=False)


@pytest.fixture
def provider(monkeypatch):
    """Replace httpx.post with a canned reply. Returns the calls made."""

    def install(status=200, body=None):
        calls = []

        def post(url, **kwargs):
            calls.append((url, kwargs))
            return httpx.Response(status, json=body, request=httpx.Request("POST", url))

        monkeypatch.setattr(llm.httpx, "post", post)
        return calls

    return install


def reply(text):
    return {"choices": [{"message": {"content": text}}]}


def test_no_server_key_means_the_caller_must_bring_one():
    with pytest.raises(llm.ModelError) as error:
        llm.choose(None, None, None)
    assert error.value.status == 402


def test_server_key_is_the_default(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "server-key")
    assert llm.choose(None, None, None).owned_by_server


def test_a_named_provider_never_falls_back_to_the_server_key(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "server-key")
    with pytest.raises(llm.ModelError):
        llm.choose("anthropic", "claude-sonnet-5-6", None)
    assert not llm.choose("anthropic", "claude-sonnet-5-6", "user-key").owned_by_server


@pytest.mark.parametrize(
    "args",
    [
        ("http://169.254.169.254", "m", "k"),
        ("ollama", "mistral:7b", None),
        ("openrouter", None, "k"),
        (None, "m", "k"),
    ],
)
def test_bad_choices_are_refused(args):
    with pytest.raises(llm.ModelError) as error:
        llm.choose(*args)
    assert error.value.status == 400


@pytest.mark.parametrize("name", sorted(llm.OPENAI_COMPATIBLE))
def test_call_goes_to_the_provider_with_the_callers_key(provider, name):
    calls = provider(body=reply("Channel 10."))
    assert llm.complete(llm.choose(name, "some/model", "user-key"), "sys", "user") == "Channel 10."
    [(url, kwargs)] = calls
    assert url == f"{llm.OPENAI_COMPATIBLE[name]}/chat/completions"
    assert kwargs["headers"] == {"Authorization": "Bearer user-key"}
    assert kwargs["json"]["model"] == "some/model"


def test_local_model_needs_no_key(provider, monkeypatch):
    monkeypatch.setenv("OLLAMA_BASE_URL", "http://localhost:11434/")
    calls = provider(body=reply("ok"))
    llm.complete(llm.choose("ollama", "mistral:7b", None), "sys", "user")
    assert calls[0][0] == "http://localhost:11434/v1/chat/completions"
    assert calls[0][1]["headers"] == {}


@pytest.mark.parametrize(("status", "expected"), [(401, 401), (402, 402), (404, 400), (429, 429), (500, 502)])
def test_provider_errors_are_translated_and_never_show_the_key(provider, status, expected):
    provider(status=status, body={"error": "bad key user-key"})
    with pytest.raises(llm.ModelError) as error:
        llm.complete(llm.choose("openrouter", "m", "user-key"), "sys", "user")
    assert error.value.status == expected
    assert "user-key" not in error.value.message


@pytest.mark.parametrize("body", [{}, {"choices": []}, reply(""), reply(None)])
def test_unusable_replies_are_errors(provider, body):
    provider(body=body)
    with pytest.raises(llm.ModelError) as error:
        llm.complete(llm.choose("openrouter", "m", "k"), "sys", "user")
    assert error.value.status == 502


def test_key_is_hidden_when_the_choice_is_printed():
    assert "user-key" not in repr(llm.choose("openrouter", "m", "user-key"))


def test_query_endpoint_uses_the_header_key(provider, make_db, make_chunk, monkeypatch):
    from core import rag
    from db.client import get_db
    from main import app

    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.setattr(rag, "embed", lambda text: [0.0] * 384)
    app.dependency_overrides[get_db] = lambda: make_db(chunks=[make_chunk()])
    calls = provider(body=reply("Channel 10."))
    try:
        client = TestClient(app, base_url="http://localhost:8000")
        body = {"question": "q", "provider": "huggingface", "model": "some/model"}
        response = client.post("/query", json=body, headers={"X-Model-Key": "user-key"})
        assert response.json()["answer"] == "Channel 10."
        assert calls[0][1]["headers"]["Authorization"] == "Bearer user-key"
        assert client.post("/query", json={"question": "q"}).status_code == 402
    finally:
        app.dependency_overrides.clear()


def test_a_short_pick_asks_for_json_and_does_not_wait_long(provider, monkeypatch):
    calls = provider(body=reply("{}"))
    choice = llm.choose("openrouter", "some/model", "k")
    llm.complete(choice, "s", "u", schema={"type": "object"})
    llm.complete(choice, "s", "u")
    picked, answered = (kwargs for _, kwargs in calls)
    assert picked["json"]["temperature"] == 0 and picked["json"]["response_format"] == {"type": "json_object"}
    assert picked["timeout"] < answered["timeout"]
    assert not {"temperature", "response_format"} & set(answered["json"])


def test_claude_is_given_the_shape_and_no_temperature(monkeypatch):
    sent = []

    def handle(request):
        sent.append(json.loads(request.content))
        return httpx.Response(200, json={"id": "m", "type": "message", "role": "assistant", "model": "m", "stop_reason": "end_turn", "stop_sequence": None,
                                         "usage": {"input_tokens": 1, "output_tokens": 1}, "content": [{"type": "text", "text": "{}"}]})

    real = llm.anthropic.Anthropic
    monkeypatch.setattr(llm.anthropic, "Anthropic", lambda **kwargs: real(**kwargs, http_client=httpx.Client(transport=httpx.MockTransport(handle))))
    choice = llm.choose("anthropic", "some-model", "k")
    assert llm.complete(choice, "s", "u", schema={"type": "object"}) == "{}"
    llm.complete(choice, "s", "u")
    assert sent[0]["output_config"]["format"] == {"type": "json_schema", "schema": {"type": "object"}}
    assert "temperature" not in sent[0] and "output_config" not in sent[1]
