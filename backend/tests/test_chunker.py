from core.chunker import CHUNK_OVERLAP, CHUNK_SIZE, ENCODING, chunk_pages, chunk_text, printed_numbers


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


def body(words=300):
    return " pad" * words


def test_pages_do_not_change_the_chunks():
    pages = [f"{n}Heading\n{body()}" for n in range(1, 8)]
    plain = chunk_text("\n".join(pages))
    paged = chunk_pages(pages)
    assert [{k: v for k, v in c.items() if k != "pages"} for c in paged] == plain


def test_each_piece_of_a_chunk_is_text_from_its_own_page():
    pages = [f"é page {n} ♪" + f" word{n}" * 90 for n in range(1, 30)]
    for chunk in chunk_pages(pages):
        marks = chunk["pages"]
        assert marks[0]["start"] == 0
        for mark, after in zip(marks, marks[1:] + [None]):
            piece = chunk["content"][mark["start"] : after["start"] if after else None]
            assert piece.strip("\ufffd \n") in pages[mark["pdf_page"] - 1]


def test_blank_pages_are_not_cited_and_empty_files_have_no_chunks():
    [chunk] = chunk_pages(["", "Hold FUNC.", "  "])
    assert [p["pdf_page"] for p in chunk["pages"]] == [2]
    assert chunk_pages(["", ""]) == []


def test_printed_numbers_follow_the_shift_after_a_cover():
    # Even pages start with the number, glued to the heading. Odd pages carry it on the right.
    inside = [f"{n}Heading text" if n % 2 == 0 else f"text\n{n}" for n in range(1, 9)]
    assert printed_numbers(["Cover", "Legal", *inside]) == [None, None, 1, 2, 3, 4, 5, 6, 7, 8]


def test_printed_numbers_restart_for_each_language():
    section = [f"{n}Heading" for n in range(1, 8)]
    assert printed_numbers([*section, "Deckblatt", *section]) == [*range(1, 8), None, *range(1, 8)]


def test_a_step_number_or_a_missing_number_does_not_break_the_count():
    pages = [f"{n}Heading" for n in range(1, 11)]
    pages[3] = "43.\t Press a pad"  # page 4, then step 3
    pages[6] = "No number on this one"
    assert printed_numbers(pages) == list(range(1, 11))


def test_the_count_does_not_run_on_past_the_last_number():
    pages = ["Title", *[f"{n}Heading" for n in range(2, 8)], "For EU countries", "Information"]
    assert printed_numbers(pages) == [None, *range(2, 8), None, None]


def test_unnumbered_pages_stay_unnumbered():
    assert printed_numbers(["Intro", "3 pads", "Plays 12", "Outro"]) == [None] * 4
