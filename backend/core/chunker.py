import io
import re
from bisect import bisect_left, bisect_right
from collections import Counter

import tiktoken
from pypdf import PdfReader

CHUNK_SIZE = 512
CHUNK_OVERLAP = 64
ENCODING = tiktoken.get_encoding("cl100k_base")


def chunk_text(text: str) -> list[dict]:
    tokens = ENCODING.encode(text)
    chunks = []
    i = 0
    index = 0
    while i < len(tokens):
        chunk_tokens = tokens[i : i + CHUNK_SIZE]
        chunk_text = ENCODING.decode(chunk_tokens)
        chunks.append({"content": chunk_text, "chunk_index": index, "token_count": len(chunk_tokens)})
        i += CHUNK_SIZE - CHUNK_OVERLAP
        index += 1
    return chunks


def extract_pdf_pages(file_bytes: bytes) -> list[str]:
    # Postgres cannot store a NUL, and some PDFs have them.
    return [(page.extract_text() or "").replace("\x00", "") for page in PdfReader(io.BytesIO(file_bytes)).pages]


def printed_numbers(pages: list[str]) -> list[int | None]:
    """The number printed on each page, or None where the text does not settle it.

    Covers shift the count, and a manual in several languages starts again at 1 for each. So a number
    at the edge of a page only counts when nearby pages are shifted by the same amount.
    """
    shifts = []
    for index, text in enumerate(pages):
        text = text.strip()
        # The number is often glued to the heading: "12" and "3. Press" come out as "123. Press".
        start = re.match(r"\d{0,4}", text).group()
        end = re.search(r"(?<!\d)\d{0,4}$", text).group()
        numbers = {int(start[:n]) for n in range(1, len(start) + 1)} | ({int(end)} if end else set())
        shifts.append({index + 1 - number for number in numbers if number > 0})

    settled = []
    for index, own in enumerate(shifts):
        nearby = Counter(s for page in shifts[max(0, index - 4) : index + 5] for s in page)
        settled.append(next((s for s, count in nearby.most_common() if s in own and count >= 3), None))

    # A page with no readable number is counted only between two numbered pages that agree.
    known = [i for i, shift in enumerate(settled) if shift is not None]
    for before, after in zip(known, known[1:]):
        if settled[before] == settled[after]:
            settled[before:after] = [settled[before]] * (after - before)
    return [None if shift is None else index + 1 - shift for index, shift in enumerate(settled)]


def chunk_pages(pages: list[str]) -> list[dict]:
    """Chunk the whole document, and note in each chunk where every page starts.

    The chunk text is exactly what chunk_text gives, so page numbers never change search results.
    """
    text = "\n".join(pages)
    if not text.strip():
        return []  # a scan with no text layer
    chunks = chunk_text(text)
    tokens = ENCODING.encode(text)
    _, token_starts = ENCODING.decode_with_offsets(tokens)

    marks = []  # (first token of the page, page number in the file, printed number)
    position = 0
    for index, (page, printed) in enumerate(zip(pages, printed_numbers(pages))):
        if page.strip():
            marks.append((bisect_left(token_starts, position), index + 1, printed))
        position += len(page) + 1
    first_tokens = [mark[0] for mark in marks]

    for chunk in chunks:
        begin = chunk["chunk_index"] * (CHUNK_SIZE - CHUNK_OVERLAP)
        end = begin + chunk["token_count"]
        inside = marks[max(0, bisect_right(first_tokens, begin) - 1) : bisect_left(first_tokens, end)]
        chunk["pages"] = [
            {"start": len(ENCODING.decode(tokens[begin : max(begin, first)])), "pdf_page": pdf_page, "printed": printed}
            for first, pdf_page, printed in inside
        ]
    return chunks


def chunk_pdf(file_bytes: bytes) -> list[dict]:
    return chunk_pages(extract_pdf_pages(file_bytes))
