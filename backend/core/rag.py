from supabase import Client
from core import llm
from core.embeddings import embed  # synchronous, fastembed runs locally
from core.confidence import score_from_chunks, CACHE_THRESHOLD, LOW_CONFIDENCE_THRESHOLD

CACHE_SIMILARITY_THRESHOLD = 0.92
TOP_K = 6

SYSTEM_PROMPT = """You are a music gear expert assistant. You answer questions about MIDI routing, signal flow, DAW integration, hardware setup, and gear troubleshooting.

Rules:
- Base every answer strictly on the provided source chunks. Do not speculate beyond them.
- If sources don't cover the question, say: "I don't have documentation for this yet. Try uploading the manual or a relevant source."
- Always cite which source you drew from, by title and by the page marked above the text, like (SP-404SX Manual, p. 47). Text with no page mark has no page: cite the title alone.
- When a MIDI routing diagram, signal chain, or connection diagram would help clarity, output a fenced ```mermaid code block.
- Use simple diagrams (text arrows →) for 2-step connections, Mermaid for anything more complex.
- Structure responses: direct answer first, then details, then sources.
- Never fabricate settings, CC numbers, channel values, or device behavior."""


def _device_filter(device: str | None) -> dict:
    return {"p_device": device} if device else {}


def search_cache(db: Client, question_embedding: list[float], device: str | None = None) -> dict | None:
    result = db.rpc(
        "match_cache",
        {"query_embedding": question_embedding, "match_threshold": CACHE_SIMILARITY_THRESHOLD, "match_count": 1,
         **_device_filter(device)},
    ).execute()
    if result.data:
        return result.data[0]
    return None


def search_chunks(
    db: Client, question_embedding: list[float], user_id: str | None, device: str | None = None
) -> list[dict]:
    result = db.rpc(
        "match_chunks",
        {"query_embedding": question_embedding, "match_threshold": 0.75, "match_count": TOP_K, "p_user_id": user_id,
         **_device_filter(device)},
    ).execute()
    chunks = result.data or []
    if chunks:
        # Read apart from match_chunks, so the search function does not have to change.
        rows = db.table("chunks").select("id, pages").in_("id", [c["id"] for c in chunks]).execute().data
        pages = {row["id"]: row["pages"] or [] for row in rows}
        for chunk in chunks:
            chunk["pages"] = pages.get(chunk["id"], [])
    return chunks


def mark_pages(content: str, pages: list[dict]) -> str:
    """Put the page number above the text of each page. The MCP server has the same function."""
    if not pages:
        return content
    ends = [page["start"] for page in pages[1:]] + [len(content)]
    parts = []
    for page, end in zip(pages, ends):
        name = f"p. {page['printed']}" if page["printed"] else f"PDF page {page['pdf_page']}"
        parts.append(f"[{name}]\n{content[page['start']:end].strip()}")
    return "\n".join(parts)


def generate_answer(question: str, chunks: list[dict], choice: llm.ModelChoice) -> str:
    context = "\n\n---\n\n".join(
        f"[Source: {c['source_title']} | {c['tier'].upper()}]\n{mark_pages(c['content'], c['pages'])}" for c in chunks
    )
    return llm.complete(choice, SYSTEM_PROMPT, f"Sources:\n{context}\n\nQuestion: {question}")


def _passages(chunks: list[dict]) -> list[dict]:
    return [
        {
            "source_id": c["source_id"],
            "title": c["source_title"],
            "content": c["content"],
            "pages": c["pages"],
            "similarity": round(c["similarity"], 3),
        }
        for c in chunks
    ]


def retrieve(db: Client, question: str, user_id: str | None, device: str | None = None) -> dict:
    """Search only: the passages and their score, with no model call and no cost."""
    chunks = search_chunks(db, embed(question), user_id, device)
    confidence = score_from_chunks(chunks)
    return {
        "confidence_score": confidence,
        "low_confidence": confidence < LOW_CONFIDENCE_THRESHOLD,
        "passages": _passages(chunks),
    }


def query(
    db: Client,
    question: str,
    user_id: str | None,
    provider: str | None = None,
    model: str | None = None,
    api_key: str | None = None,
    device: str | None = None,
) -> dict:
    question_embedding = embed(question)

    cached = search_cache(db, question_embedding, device)
    if cached:
        db.table("answer_cache").update({"hit_count": cached["hit_count"] + 1}).eq("id", cached["id"]).execute()
        return {
            "answer": cached["answer"],
            "confidence_score": cached["confidence_score"],
            "from_cache": True,
            "source_ids": cached["source_ids"],
            "low_confidence": cached["confidence_score"] < LOW_CONFIDENCE_THRESHOLD,
            "passages": [],  # the cache keeps the answer, not what it was written from
        }

    chunks = search_chunks(db, question_embedding, user_id, device)
    if not chunks:
        return {
            "answer": "I don't have documentation for this yet. Try uploading the relevant manual or a forum source.",
            "confidence_score": 0,
            "from_cache": False,
            "source_ids": [],
            "low_confidence": True,
            "passages": [],
        }

    choice = llm.choose(provider, model, api_key)
    answer = generate_answer(question, chunks, choice)
    confidence = score_from_chunks(chunks)
    source_ids = list({c["source_id"] for c in chunks})

    # The cache is shared, so only the server's own model may write to it. A caller's model could
    # otherwise put a bad answer in front of everyone else.
    if choice.owned_by_server and confidence >= CACHE_THRESHOLD:
        db.table("answer_cache").insert(
            {
                "question": question,
                "question_embedding": question_embedding,
                "answer": answer,
                "confidence_score": confidence,
                "source_ids": source_ids,
                **({"device": device} if device else {}),
            }
        ).execute()

    return {
        "answer": answer,
        "confidence_score": confidence,
        "from_cache": False,
        "source_ids": source_ids,
        "low_confidence": confidence < LOW_CONFIDENCE_THRESHOLD,
        "passages": _passages(chunks),
    }
