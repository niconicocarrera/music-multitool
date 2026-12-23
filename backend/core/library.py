"""The shelf: add a manual, remove one, and read a page of one."""

import json
import logging
import os
import re
import threading
from collections.abc import Iterator

from postgrest.exceptions import APIError
from supabase import Client

from core.chunker import CHUNK_OVERLAP, ENCODING, chunk_pdf
from core.embeddings import embed_batches

log = logging.getLogger("uvicorn.error")

MAX_MB = int(os.environ.get("MAX_UPLOAD_MB") or 150)  # The SP-404SX manual is 70 MB
ROWS_PER_INSERT = 100
MISSING_COLUMN = {"PGRST204", "42703"}  # the pages column, before 002_chunk_pages.sql has run

_saving = threading.Lock()  # two uploads of one manual must not both pass the duplicate check


class Refused(Exception):
    """Something the person can act on. `source_id` is set when they already have the manual."""

    def __init__(self, status: int, message: str, source_id: str | None = None):
        super().__init__(message)
        self.status, self.message, self.source_id = status, message, source_id


def _same_manual(db: Client, chunks: list[dict]) -> dict | None:
    """The stored manual with the same first and last chunk, whatever its file or title is called."""
    ends = {c["chunk_index"]: c["content"] for c in (chunks[0], chunks[-1])}
    rows = db.table("chunks").select("source_id, chunk_index, content").in_("chunk_index", list(ends)).execute().data
    matches: dict[str, set[int]] = {}
    for row in rows:
        if row["content"] == ends[row["chunk_index"]]:
            matches.setdefault(row["source_id"], set()).add(row["chunk_index"])
    same = [source_id for source_id, found in matches.items() if found == set(ends)]
    if not same:
        return None
    found = db.table("sources").select("id, title").in_("id", same).eq("flagged", False).execute().data
    return found[0] if found else None


def _refuse_duplicate(db: Client, chunks: list[dict]):
    same = _same_manual(db, chunks)
    if same:
        raise Refused(409, f"You already have this one, as {same['title']}.", same["id"])


def save(db: Client, source: dict, chunks: list[dict], embeddings: list[list[float]]) -> str:
    """Store a source and its text. It stays flagged, so hidden from lists and search, until all of it is in."""
    source_id = db.table("sources").insert({**source, "tier": "high", "flagged": True}).execute().data[0]["id"]
    try:
        rows = [
            {
                "source_id": source_id,
                "content": chunk["content"],
                "embedding": embedding,
                "chunk_index": chunk["chunk_index"],
                "token_count": chunk["token_count"],
                "pages": chunk.get("pages"),
            }
            for chunk, embedding in zip(chunks, embeddings, strict=True)
        ]
        for i in range(0, len(rows), ROWS_PER_INSERT):
            db.table("chunks").insert(rows[i : i + ROWS_PER_INSERT]).execute()
        db.table("sources").update({"flagged": False}).eq("id", source_id).execute()
    except Exception as error:
        log.exception("Saving %s failed, so it is being removed", source["title"])
        db.table("sources").delete().eq("id", source_id).execute()  # its chunks go with it
        if isinstance(error, APIError) and error.code in MISSING_COLUMN:
            raise Refused(503, "The database is not ready for new manuals: run 002_chunk_pages.sql first. Nothing was saved.")
        raise Refused(502, "The database stopped part way, so nothing was saved. Try again.")
    return source_id


def add_pdf(db: Client, file_bytes: bytes, filename: str, title: str, tags: list[str]) -> Iterator[dict]:
    """Yields each step, and last {"step": "ready", ...}. Nothing is saved before every step has worked."""
    yield {"step": "reading"}
    if b"%PDF" not in file_bytes[:1024]:
        raise Refused(400, "I could not open that file. It is not a PDF.")
    try:
        chunks = chunk_pdf(file_bytes)
    except Exception:  # pypdf raises many kinds of error on a broken file
        log.exception("Could not read %s", filename)
        raise Refused(422, "I could not open that file. It may be damaged, locked with a password, or far bigger inside than it looks.")
    if not chunks:
        raise Refused(422, "This PDF is pictures of pages, so I cannot read it. Look for a version with text you can select.")
    _refuse_duplicate(db, chunks)

    embeddings: list[list[float]] = []
    yield {"step": "indexing", "done": 0, "of": len(chunks)}
    for batch in embed_batches([c["content"] for c in chunks]):
        embeddings += batch
        yield {"step": "indexing", "done": len(embeddings), "of": len(chunks)}

    with _saving:
        _refuse_duplicate(db, chunks)
        source = {"title": title, "source_type": "pdf", "filename": filename, "gear_tags": tags}
        source_id = save(db, source, chunks, embeddings)
    yield {"step": "ready", "source_id": source_id, "title": title, "chunk_count": len(chunks), "tier": "high"}


def remove(db: Client, source_id: str):
    # Saved answers first: if this stops half way, the manual is still listed and can be removed again.
    db.table("answer_cache").delete().contains("source_ids", [source_id]).execute()
    db.table("sources").delete().eq("id", source_id).execute()


def _joined(have: str, more: str, repeated: int) -> str:
    """Neighbouring chunks repeat each other's edge. Keep it once.

    `repeated` is about how long that edge is. A page that says the same thing many times fits at
    several lengths, and the nearest one is right.
    """
    fits = [n for n in range(1, min(len(have), len(more)) + 1) if have.endswith(more[:n])]
    return have + more[min(fits, key=lambda n: abs(n - repeated), default=0) :]


NO_PAGES = "This manual has no page numbers yet. RUNBOOK.md says how to add them."
NO_COLUMN = "Pages need a database step first: run 002_chunk_pages.sql."


def _titled(db: Client, source_id: str) -> str:
    manual = db.table("sources").select("title").eq("id", source_id).eq("flagged", False).execute().data
    if not manual:
        raise Refused(404, "That manual is no longer in the library.")
    return manual[0]["title"]


def device_of(db: Client, source_id: str) -> str:
    """What to call the gear a manual is for. The database reads "Mavis Manual" as "Mavis"."""
    manual = db.table("sources").select("*").eq("id", source_id).eq("flagged", False).execute().data
    if not manual:
        raise Refused(404, "That manual is no longer in the library.")
    return manual[0].get("device") or manual[0]["title"]  # no device column before 001_device_filter.sql


def find_word(db: Client, source_id: str, word: str) -> list[int]:
    """The file's page numbers that have this word, or these words in a row. Capitals do not matter."""
    words = word.split()
    if not words:
        raise Refused(400, "Type a word to find.")
    _titled(db, source_id)
    exact = re.compile(r"\s+".join(map(re.escape, words)), re.IGNORECASE)
    # The database only narrows it down, by the longest word. "_" stands for any one character there, so
    # nothing a person types can act as a wildcard that is wider than that.
    rough = re.sub(r"[^\w]", "_", max(words, key=len))
    pages, last = set(), -1
    try:
        # Supabase returns at most 1000 rows at a time, so carry on after the last one until there are none.
        while rows := (
            db.table("chunks").select("content, pages, chunk_index").eq("source_id", source_id)
            .ilike("content", f"%{rough}%").gt("chunk_index", last).order("chunk_index").execute().data
        ):
            last = rows[-1]["chunk_index"]
            for row in rows:
                marks = row["pages"]
                if not marks:
                    raise Refused(409, NO_PAGES)
                for mark, end in zip(marks, [m["start"] for m in marks[1:]] + [len(row["content"])]):
                    if exact.search(row["content"][mark["start"] : end]):
                        pages.add(mark["pdf_page"])
    except APIError as error:
        if error.code in MISSING_COLUMN:
            raise Refused(409, NO_COLUMN)
        raise
    return sorted(pages)


def read_page(db: Client, source_id: str, pdf_page: int | None = None, printed: int | None = None) -> dict:
    """One page, rebuilt from the stored text. With no number, the first page that has text."""
    title = _titled(db, source_id)

    def chunks_with(**mark) -> list[dict]:
        query = db.table("chunks").select("content, pages").eq("source_id", source_id)
        return query.contains("pages", json.dumps([mark])).order("chunk_index").execute().data

    try:
        first = db.table("chunks").select("pages").eq("source_id", source_id).eq("chunk_index", 0).execute().data
        if not first or not first[0]["pages"]:
            raise Refused(409, NO_PAGES)
        if printed is not None:
            marks = [m for c in chunks_with(printed=printed) for m in c["pages"] if m["printed"] == printed]
            pdf_page = marks[0]["pdf_page"] if marks else printed
            if not marks:
                every = db.table("chunks").select("pages").eq("source_id", source_id).execute().data
                if any(m["printed"] for c in every for m in c["pages"]):
                    raise Refused(404, f"I cannot find a page {printed} in this manual.")
                # No page of this manual has a readable number, so the file's own count is all there is.
        elif pdf_page is None:
            pdf_page = first[0]["pages"][0]["pdf_page"]
        chunks = chunks_with(pdf_page=pdf_page)
    except APIError as error:
        if error.code in MISSING_COLUMN:
            raise Refused(409, NO_COLUMN)
        raise
    if not chunks:
        raise Refused(404, f"PDF page {pdf_page} has no text.")

    text, label = "", None
    for chunk in chunks:
        marks = chunk["pages"]
        edge = len(ENCODING.decode(ENCODING.encode(chunk["content"])[:CHUNK_OVERLAP]))
        ends = [m["start"] for m in marks[1:]] + [len(chunk["content"])]
        for mark, end in zip(marks, ends):
            if mark["pdf_page"] == pdf_page:
                part = chunk["content"][mark["start"] : end]
                text, label = _joined(text, part, min(edge - mark["start"], len(part))), mark["printed"]
    # Chunks overlap, so the pages on either side always show up in these ones too.
    near = {m["pdf_page"] for c in chunks for m in c["pages"]}
    return {
        "source_id": source_id,
        "title": title,
        "pdf_page": pdf_page,
        "printed": label,
        "before": max((p for p in near if p < pdf_page), default=None),
        "after": min((p for p in near if p > pdf_page), default=None),
        "text": text.strip(),
    }
