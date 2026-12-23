from core.chunker import CHUNK_OVERLAP, CHUNK_SIZE, ENCODING, chunk_text


def test_empty_text_has_no_chunks():
    assert chunk_text("") == []


def test_short_text_is_one_chunk():
    chunks = chunk_text("Set the MIDI channel to 10.")
    assert [c["content"] for c in chunks] == ["Set the MIDI channel to 10."]


def test_chunk_size_and_overlap():
    text = " pad" * 1200
    tokens = ENCODING.encode(text)
    chunks = chunk_text(text)

    assert [c["chunk_index"] for c in chunks] == list(range(len(chunks)))
    assert all(c["token_count"] <= CHUNK_SIZE for c in chunks)
    assert chunks[0]["token_count"] == CHUNK_SIZE

    step = CHUNK_SIZE - CHUNK_OVERLAP
    for i, chunk in enumerate(chunks):
        assert chunk["content"] == ENCODING.decode(tokens[i * step : i * step + CHUNK_SIZE])
