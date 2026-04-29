import os
import anthropic
from supabase import Client
from core.embeddings import embed  # synchronous, fastembed runs locally
from core.confidence import score_from_chunks, CACHE_THRESHOLD, LOW_CONFIDENCE_THRESHOLD

CACHE_SIMILARITY_THRESHOLD = 0.92
TOP_K = 6

SYSTEM_PROMPT = """You are a music gear expert assistant. You answer questions about MIDI routing, signal flow, DAW integration, hardware setup, and gear troubleshooting.

Rules:
- Base every answer strictly on the provided source chunks. Do not speculate beyond them.
- If sources don't cover the question, say: "I don't have documentation for this yet. Try uploading the manual or a relevant source."
- Always cite which source you drew from (by title).
- When a MIDI routing diagram, signal chain, or connection diagram would help clarity, output a fenced ```mermaid code block.
- Use simple diagrams (text arrows →) for 2-step connections, Mermaid for anything more complex.
- Structure responses: direct answer first, then details, then sources.
- Never fabricate settings, CC numbers, channel values, or device behavior."""


def search_cache(db: Client, question_embedding: list[float]) -> dict | None:
    result = db.rpc(
        "match_cache",
        {"query_embedding": question_embedding, "match_threshold": CACHE_SIMILARITY_THRESHOLD, "match_count": 1},
    ).execute()
    if result.data:
        return result.data[0]
    return None


def search_chunks(db: Client, question_embedding: list[float], user_id: str | None) -> list[dict]:
    result = db.rpc(
        "match_chunks",
        {"query_embedding": question_embedding, "match_threshold": 0.75, "match_count": TOP_K, "p_user_id": user_id},
    ).execute()
    return result.data or []


def generate_answer(question: str, chunks: list[dict]) -> str:
    context = "\n\n---\n\n".join(
        f"[Source: {c['source_title']} | {c['tier'].upper()}]\n{c['content']}" for c in chunks
    )
    client = anthropic.Anthropic(api_key=os.environ["ANTHROPIC_API_KEY"])
    message = client.messages.create(
        model="claude-sonnet-4-6",
        max_tokens=1500,
        system=SYSTEM_PROMPT,
        messages=[
            {
                "role": "user",
                "content": f"Sources:\n{context}\n\nQuestion: {question}",
            }
        ],
    )
    return message.content[0].text


def query(db: Client, question: str, user_id: str | None) -> dict:
    question_embedding = embed(question)

    cached = search_cache(db, question_embedding)
    if cached:
        db.table("answer_cache").update({"hit_count": cached["hit_count"] + 1}).eq("id", cached["id"]).execute()
        return {
            "answer": cached["answer"],
            "confidence_score": cached["confidence_score"],
            "from_cache": True,
            "source_ids": cached["source_ids"],
            "low_confidence": cached["confidence_score"] < LOW_CONFIDENCE_THRESHOLD,
        }

    chunks = search_chunks(db, question_embedding, user_id)
    if not chunks:
        return {
            "answer": "I don't have documentation for this yet. Try uploading the relevant manual or a forum source.",
            "confidence_score": 0,
            "from_cache": False,
            "source_ids": [],
            "low_confidence": True,
        }

    answer = generate_answer(question, chunks)
    confidence = score_from_chunks(chunks)
    source_ids = list({c["source_id"] for c in chunks})

    if confidence >= CACHE_THRESHOLD:
        db.table("answer_cache").insert(
            {
                "question": question,
                "question_embedding": question_embedding,
                "answer": answer,
                "confidence_score": confidence,
                "source_ids": source_ids,
            }
        ).execute()

    return {
        "answer": answer,
        "confidence_score": confidence,
        "from_cache": False,
        "source_ids": source_ids,
        "low_confidence": confidence < LOW_CONFIDENCE_THRESHOLD,
    }
