from fastapi import APIRouter, UploadFile, File, Form, HTTPException, Depends
from supabase import Client
from core.chunker import chunk_pdf, chunk_text
from core.embeddings import embed_batch
from db.client import get_db

router = APIRouter(prefix="/ingest", tags=["ingest"])


def _store_chunks(db: Client, source_id: str, chunks: list[dict], embeddings: list[list[float]]):
    rows = [
        {
            "source_id": source_id,
            "content": chunk["content"],
            "embedding": emb,
            "chunk_index": chunk["chunk_index"],
            "token_count": chunk["token_count"],
        }
        for chunk, emb in zip(chunks, embeddings)
    ]
    db.table("chunks").insert(rows).execute()


@router.post("/pdf")
async def ingest_pdf(
    file: UploadFile = File(...),
    title: str = Form(...),
    gear_tags: str = Form(default=""),
    device: str | None = Form(default=None),
    db: Client = Depends(get_db),
):
    if not file.filename or not file.filename.endswith(".pdf"):
        raise HTTPException(400, "File must be a PDF")

    file_bytes = await file.read()
    chunks = chunk_pdf(file_bytes)
    if not chunks:
        raise HTTPException(422, "Could not extract text from PDF")

    tags = [t.strip() for t in gear_tags.split(",") if t.strip()]
    source_result = db.table("sources").insert(
        {"title": title, "source_type": "pdf", "tier": "high", "filename": file.filename, "gear_tags": tags,
         **({"device": device} if device else {})}
    ).execute()
    source_id = source_result.data[0]["id"]

    embeddings = embed_batch([c["content"] for c in chunks])
    _store_chunks(db, source_id, chunks, embeddings)

    return {"source_id": source_id, "chunk_count": len(chunks), "tier": "high"}


@router.post("/url")
async def ingest_url(
    url: str = Form(...),
    title: str = Form(...),
    gear_tags: str = Form(default=""),
    device: str | None = Form(default=None),
    db: Client = Depends(get_db),
):
    import httpx

    async with httpx.AsyncClient() as client:
        try:
            response = await client.get(url, timeout=15, follow_redirects=True)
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
    tags = [t.strip() for t in gear_tags.split(",") if t.strip()]
    source_result = db.table("sources").insert(
        {"title": title, "source_type": "url", "tier": "high", "url": url, "gear_tags": tags,
         **({"device": device} if device else {})}
    ).execute()
    source_id = source_result.data[0]["id"]

    embeddings = embed_batch([c["content"] for c in chunks])
    _store_chunks(db, source_id, chunks, embeddings)

    return {"source_id": source_id, "chunk_count": len(chunks), "tier": "high"}
