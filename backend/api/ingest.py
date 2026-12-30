import json
import logging
from collections.abc import Iterator

from fastapi import APIRouter, UploadFile, File, Form, HTTPException, Depends
from fastapi.responses import StreamingResponse
from supabase import Client
from core import library
from core.chunker import chunk_text
from core.embeddings import embed_batches
from core.library import Refused
from db.client import get_db

log = logging.getLogger("uvicorn.error")
router = APIRouter(prefix="/ingest", tags=["ingest"])
# Fetches any address it is given, so only a server on your own computer has it (main.py).
url_router = APIRouter(prefix="/ingest", tags=["ingest"])


def _tags(gear_tags: str) -> list[str]:
    return [t.strip() for t in gear_tags.split(",") if t.strip()]


def pdf_steps(
    file: UploadFile = File(...),
    title: str = Form(...),
    gear_tags: str = Form(default=""),
    db: Client = Depends(get_db),
) -> Iterator[dict]:
    title = title.strip()
    if not title:
        raise HTTPException(400, "Give the manual a name.")
    if (file.size or 0) > library.MAX_MB * 1_000_000:
        raise HTTPException(413, f"That file is over {library.MAX_MB} MB.")
    return library.add_pdf(db, file.file.read(), file.filename or "", title, _tags(gear_tags))


# Plain functions, so FastAPI runs them in a thread and a long manual does not block other requests.
@router.post("/pdf")
def ingest_pdf(steps: Iterator[dict] = Depends(pdf_steps)):
    try:
        *_, ready = steps
    except Refused as error:
        raise HTTPException(error.status, error.message)
    return {k: ready[k] for k in ("source_id", "chunk_count", "tier")}


@router.post("/pdf/steps")
def ingest_pdf_steps(steps: Iterator[dict] = Depends(pdf_steps)):
    """The same, with one line of JSON per step. The last line is "ready" or "refused"."""

    def lines():
        try:
            for step in steps:
                yield json.dumps(step) + "\n"
        except Refused as error:
            yield json.dumps({"step": "refused", "message": error.message, "source_id": error.source_id}) + "\n"
        except Exception:
            log.exception("Adding a manual failed")
            yield json.dumps({"step": "refused", "message": "The manual server had a problem, so nothing was saved."}) + "\n"

    return StreamingResponse(lines(), media_type="application/x-ndjson")


@url_router.post("/url")
def ingest_url(
    url: str = Form(...),
    title: str = Form(...),
    gear_tags: str = Form(default=""),
    db: Client = Depends(get_db),
):
    import httpx

    with httpx.Client() as client:
        try:
            response = client.get(url, timeout=15, follow_redirects=True)
            response.raise_for_status()
        except Exception as e:
            raise HTTPException(422, f"Could not fetch URL: {e}")

    from html.parser import HTMLParser

    class TextExtractor(HTMLParser):
        def __init__(self):
            super().__init__()
            self.text_parts: list[str] = []
            self._skip = False

        def handle_starttag(self, tag, attrs):
            if tag in ("script", "style", "nav", "footer"):
                self._skip = True

        def handle_endtag(self, tag):
            if tag in ("script", "style", "nav", "footer"):
                self._skip = False

        def handle_data(self, data):
            if not self._skip and data.strip():
                self.text_parts.append(data.strip())

    parser = TextExtractor()
    parser.feed(response.text)
    raw_text = " ".join(parser.text_parts)

    chunks = chunk_text(raw_text)
    if not chunks:
        raise HTTPException(422, "That page has no text.")
    embeddings = [e for batch in embed_batches([c["content"] for c in chunks]) for e in batch]
    source = {"title": title, "source_type": "url", "url": url, "gear_tags": _tags(gear_tags)}
    try:
        source_id = library.save(db, source, chunks, embeddings)
    except Refused as error:
        raise HTTPException(error.status, error.message)

    return {"source_id": source_id, "chunk_count": len(chunks), "tier": "high"}
