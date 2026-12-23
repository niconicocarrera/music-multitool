import pytest

from core import rag


@pytest.fixture(autouse=True)
def no_model(monkeypatch):
    monkeypatch.setattr(rag, "embed", lambda text: [0.0] * 384)


@pytest.fixture
def generated(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "server-key")
    calls = []

    def fake(question, chunks, choice):
        calls.append((question, chunks))
        return "Hold SHIFT and press pad 7."

    monkeypatch.setattr(rag, "generate_answer", fake)
    return calls


def test_no_chunks_refuses_without_calling_the_model(make_db, generated):
    db = make_db()
    result = rag.query(db, "How do I tune a kazoo?", None)
    assert result["answer"].startswith("I don't have documentation for this yet")
    assert (result["confidence_score"], result["source_ids"], result["low_confidence"]) == (0, [], True)
    assert generated == []
    assert db.writes == []


def test_retrieval_thresholds(make_db, generated):
    db = make_db()
    rag.query(db, "q", None)
    assert db.rpcs["match_chunks"]["match_threshold"] == 0.75
    assert db.rpcs["match_chunks"]["match_count"] == 6
    assert db.rpcs["match_cache"]["match_threshold"] == 0.92


def test_confident_answer_is_cached(make_db, make_chunk, generated):
    db = make_db(chunks=[make_chunk(90), make_chunk(90, "s2")])
    result = rag.query(db, "How do I resample?", None)
    assert result["confidence_score"] == 90
    assert sorted(result["source_ids"]) == ["s1", "s2"]
    assert not result["from_cache"] and not result["low_confidence"]
    [(action, table, row)] = db.writes
    assert (action, table, row["question"]) == ("insert", "answer_cache", "How do I resample?")


@pytest.mark.parametrize(("score", "low"), [(74, False), (55, False), (54, True)])
def test_weaker_answers_are_not_cached(make_db, make_chunk, generated, score, low):
    db = make_db(chunks=[make_chunk(score)])
    assert rag.query(db, "q", None)["low_confidence"] is low
    assert db.writes == []


def test_cache_hit_skips_retrieval_and_the_model(make_db, generated):
    row = {"id": "c1", "answer": "cached", "confidence_score": 80, "source_ids": ["s1"], "hit_count": 2}
    db = make_db(cached=[row])
    result = rag.query(db, "q", None)
    assert result["from_cache"] is True
    assert result["answer"] == "cached"
    assert "match_chunks" not in db.rpcs
    assert generated == []
    assert db.writes == [("update", "answer_cache", {"hit_count": 3})]


def test_an_answer_from_the_callers_model_is_never_cached(make_db, make_chunk, generated):
    db = make_db(chunks=[make_chunk(90)])
    result = rag.query(db, "q", None, "openrouter", "some/model", "user-key")
    assert result["confidence_score"] == 90
    assert db.writes == []


def test_retrieve_returns_passages_without_a_model(make_db, make_chunk, generated):
    result = rag.retrieve(make_db(chunks=[make_chunk(90)]), "q", None)
    assert result["confidence_score"] == 90
    assert result["passages"][0]["title"] == "SP-404SX Manual"
    assert generated == []


def test_retrieve_with_no_match_is_empty(make_db, generated):
    assert rag.retrieve(make_db(), "q", None) == {"confidence_score": 0, "low_confidence": True, "passages": []}


PAGES = [{"start": 0, "pdf_page": 49, "printed": 47}, {"start": 11, "pdf_page": 50, "printed": None}]


def test_retrieve_names_the_page_of_each_passage(make_db, make_chunk):
    [passage] = rag.retrieve(make_db(chunks=[make_chunk(pages=PAGES)]), "q", None)["passages"]
    assert passage["pages"] == PAGES
    assert passage["content"] == "Hold SHIFT and press pad 7."


def test_manuals_without_page_numbers_still_work(make_db, make_chunk):
    [passage] = rag.retrieve(make_db(chunks=[make_chunk()]), "q", None)["passages"]
    assert passage["pages"] == []


def test_the_model_sees_the_page_above_its_text(make_db, make_chunk, monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "server-key")
    seen = []
    monkeypatch.setattr(rag.llm, "complete", lambda choice, system, prompt: seen.append(prompt) or "ok")
    rag.query(make_db(chunks=[make_chunk(pages=PAGES), make_chunk(source_id="s2")]), "q", None)
    assert "| HIGH]\n[p. 47]\nHold SHIFT\n[PDF page 50]\nand press pad 7." in seen[0]
    assert "| HIGH]\nHold SHIFT and press pad 7." in seen[0]


def test_an_answer_comes_with_the_passages_it_was_written_from(make_db, make_chunk, generated):
    [passage] = rag.query(make_db(chunks=[make_chunk(pages=PAGES)]), "q", None)["passages"]
    assert (passage["title"], passage["pages"]) == ("SP-404SX Manual", PAGES)
    assert rag.query(make_db(), "q", None)["passages"] == []


def test_device_reaches_both_searches_and_the_cache_row(make_db, make_chunk, generated):
    db = make_db(chunks=[make_chunk(90)])
    rag.query(db, "q", None, device="SP-404SX")
    assert db.rpcs["match_chunks"]["p_device"] == "SP-404SX"
    assert db.rpcs["match_cache"]["p_device"] == "SP-404SX"
    assert db.writes[0][2]["device"] == "SP-404SX"


def test_no_device_searches_everything(make_db, make_chunk, generated):
    db = make_db(chunks=[make_chunk(90)])
    rag.query(db, "q", None)
    assert "p_device" not in db.rpcs["match_chunks"]
    assert "p_device" not in db.rpcs["match_cache"]
    assert "device" not in db.writes[0][2]
