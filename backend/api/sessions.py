from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from supabase import Client
from db.client import get_db

router = APIRouter(prefix="/sessions", tags=["sessions"])


class CreateSessionRequest(BaseModel):
    title: str | None = None


class AddMessageRequest(BaseModel):
    role: str
    content: str
    confidence_score: int | None = None
    low_confidence: bool | None = None
    source_ids: list[str] | None = None
    from_cache: bool | None = None


@router.post("")
def create_session(body: CreateSessionRequest, db: Client = Depends(get_db)):
    result = db.table("sessions").insert({"title": body.title}).execute()
    return result.data[0]


@router.get("")
def list_sessions(db: Client = Depends(get_db)):
    result = db.table("sessions").select("*").order("updated_at", desc=True).limit(50).execute()
    return result.data


@router.get("/{session_id}/messages")
def get_messages(session_id: str, db: Client = Depends(get_db)):
    session = db.table("sessions").select("id").eq("id", session_id).execute()
    if not session.data:
        raise HTTPException(404, "Session not found")
    result = db.table("messages").select("*").eq("session_id", session_id).order("created_at").execute()
    return result.data


@router.post("/{session_id}/messages")
def add_message(session_id: str, body: AddMessageRequest, db: Client = Depends(get_db)):
    row = {
        "session_id": session_id,
        "role": body.role,
        "content": body.content,
        "confidence_score": body.confidence_score,
        "low_confidence": body.low_confidence,
        "source_ids": body.source_ids,
        "from_cache": body.from_cache,
    }
    result = db.table("messages").insert(row).execute()
    db.table("sessions").update({"updated_at": "now()"}).eq("id", session_id).execute()
    return result.data[0]


@router.patch("/{session_id}")
def update_session(session_id: str, body: CreateSessionRequest, db: Client = Depends(get_db)):
    db.table("sessions").update({"title": body.title}).eq("id", session_id).execute()
    return {"status": "ok"}


@router.delete("/{session_id}")
def delete_session(session_id: str, db: Client = Depends(get_db)):
    db.table("sessions").delete().eq("id", session_id).execute()
    return {"status": "deleted"}
