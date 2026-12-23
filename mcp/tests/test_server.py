"""The tool is called through a real MCP client session. Only the backend is stubbed."""

import json
import pathlib
import sys

import httpx
import pytest
from mcp import Client

sys.path.insert(0, str(pathlib.Path(__file__).parents[1]))
import server as gear  # noqa: E402


ANSWER = {
    "answer": "Hold SHIFT and press pad 7.",
    "confidence_score": 90,
    "from_cache": False,
    "source_ids": ["s1"],
    "low_confidence": False,
}
REFUSAL = "I don't have documentation for this yet. Try uploading the relevant manual."


@pytest.fixture
def backend(monkeypatch):
    """Install a handler in place of the HTTP backend. Returns the list of requests it saw."""

    def install(query=ANSWER, handler=None):
        seen = []

        def default(request):
            if request.url.path == "/query":
                return httpx.Response(200, json=query)
            source_id = request.url.path.rsplit("/", 1)[1]
            return httpx.Response(200, json={"s1": {"title": "SP-404SX Manual"}}.get(source_id, {}))

        def record(request):
            seen.append(request)
            return (handler or default)(request)

        monkeypatch.setattr(
            gear,
            "make_client",
            lambda: httpx.AsyncClient(base_url="http://backend", transport=httpx.MockTransport(record)),
        )
        return seen

    return install


async def ask(question="How do I resample?"):
    async with Client(gear.server) as client:
        return await client.call_tool("ask_gear", {"question": question})


async def test_answer_carries_titles_and_scores(backend):
    seen = backend()
    result = await ask()
    assert not result.is_error
    assert result.structured_content == {
        "answer": "Hold SHIFT and press pad 7.",
        "refused": False,
        "confidence": 90,
        "low_confidence": False,
        "from_cache": False,
        "sources": [{"id": "s1", "title": "SP-404SX Manual"}],
    }
    assert json.loads(seen[0].content) == {"question": "How do I resample?"}


async def test_no_matching_passages_is_a_refusal(backend):
    backend({**ANSWER, "answer": REFUSAL, "confidence_score": 0, "source_ids": [], "low_confidence": True})
    content = (await ask()).structured_content
    assert content["refused"] is True
    assert content["sources"] == []


@pytest.mark.parametrize("text", [REFUSAL, REFUSAL.replace("'", "\u2019")])
async def test_refusal_written_by_the_model_is_still_a_refusal(backend, text):
    backend({**ANSWER, "answer": text})
    content = (await ask()).structured_content
    assert content["refused"] is True
    assert content["confidence"] == 90


async def test_low_confidence_is_passed_through(backend):
    backend({**ANSWER, "confidence_score": 50, "low_confidence": True})
    content = (await ask()).structured_content
    assert content["low_confidence"] is True
    assert content["refused"] is False


async def test_deleted_source_has_no_title(backend):
    backend({**ANSWER, "source_ids": ["gone"]})
    assert (await ask()).structured_content["sources"] == [{"id": "gone", "title": None}]


def _raise(error):
    def handler(request):
        raise error("stub", request=request)

    return handler


@pytest.mark.parametrize(
    ("handler", "message"),
    [
        (_raise(httpx.ConnectError), "not reachable"),
        (_raise(httpx.ReadTimeout), "did not reply"),
        (lambda request: httpx.Response(500), "HTTP 500"),
        (lambda request: httpx.Response(401, json={"detail": "anthropic rejected the key."}), "rejected the key"),
        (lambda request: httpx.Response(200, text="<html>"), "not JSON"),
    ],
)
async def test_backend_failure_is_an_error_not_an_answer(backend, handler, message):
    backend(handler=handler)
    result = await ask()
    assert result.is_error
    assert message in result.content[0].text
    assert not result.structured_content


async def test_empty_question_never_reaches_the_backend(backend):
    seen = backend()
    assert (await ask("   ")).is_error
    assert seen == []


async def test_the_callers_own_model_is_sent_along(backend, monkeypatch):
    monkeypatch.setenv("MULTITOOL_PROVIDER", "openrouter")
    monkeypatch.setenv("MULTITOOL_MODEL", "some/model")
    monkeypatch.setenv("MULTITOOL_MODEL_KEY", "user-key")
    seen = backend()
    await ask("q")
    assert json.loads(seen[0].content) == {"question": "q", "provider": "openrouter", "model": "some/model"}
    assert seen[0].headers["X-Model-Key"] == "user-key"
    assert "X-Model-Key" not in seen[1].headers


async def test_search_returns_passages(backend):
    passage = {"source_id": "s1", "title": "SP-404SX Manual", "content": "Pad 7.", "similarity": 0.81}
    reply = {"confidence_score": 90, "low_confidence": False, "passages": [passage]}
    seen = backend(handler=lambda request: httpx.Response(200, json=reply))
    async with Client(gear.server) as client:
        result = await client.call_tool("search_manuals", {"question": "q"})
    assert result.structured_content == {
        "refused": False,
        "confidence": 90,
        "low_confidence": False,
        "passages": [passage],
    }
    assert [request.url.path for request in seen] == ["/retrieve"]


async def test_search_marks_the_printed_page(backend):
    pages = [{"start": 0, "pdf_page": 49, "printed": 47}, {"start": 7, "pdf_page": 50, "printed": None}]
    passage = {"source_id": "s1", "title": "SP-404SX Manual", "content": "Pad 10.\nPad 9.", "similarity": 0.8,
               "pages": pages}
    reply = {"confidence_score": 90, "low_confidence": False, "passages": [passage]}
    backend(handler=lambda request: httpx.Response(200, json=reply))
    async with Client(gear.server) as client:
        result = await client.call_tool("search_manuals", {"question": "q"})
    [found] = result.structured_content["passages"]
    assert found["content"] == "[p. 47]\nPad 10.\n[PDF page 50]\nPad 9."


async def test_search_with_no_passages_is_a_refusal(backend):
    reply = {"confidence_score": 0, "low_confidence": True, "passages": []}
    backend(handler=lambda request: httpx.Response(200, json=reply))
    async with Client(gear.server) as client:
        result = await client.call_tool("search_manuals", {"question": "q"})
    assert result.structured_content["refused"] is True


def test_api_url_comes_from_the_environment(monkeypatch):
    monkeypatch.setenv("MULTITOOL_API_URL", "https://multitool.example")
    assert str(gear.make_client().base_url) == "https://multitool.example"


@pytest.mark.parametrize("tool", ["ask_gear", "search_manuals"])
async def test_device_is_sent_to_the_backend(backend, tool):
    reply = {"confidence_score": 0, "low_confidence": True, "passages": []}
    seen = backend(handler=lambda r: httpx.Response(200, json=reply if r.url.path == "/retrieve" else {**ANSWER, "source_ids": []}))
    async with Client(gear.server) as client:
        result = await client.call_tool(tool, {"question": "q", "device": "SP-404SX"})
    assert not result.is_error
    assert json.loads(seen[0].content) == {"question": "q", "device": "SP-404SX"}
