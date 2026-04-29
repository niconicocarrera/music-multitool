from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from supabase import Client
from db.client import get_db

router = APIRouter(prefix="/admin", tags=["admin"])


class PromoteRequest(BaseModel):
    confidence_score: int = 85


class ScoreRequest(BaseModel):
    confidence_score: int


@router.get("/sources")
async def list_all_sources(db: Client = Depends(get_db)):
    result = db.table("sources").select("*").order("created_at", desc=True).execute()
    return result.data


@router.post("/sources/{source_id}/promote")
async def promote_source(source_id: str, body: PromoteRequest, db: Client = Depends(get_db)):
    from datetime import datetime, timezone
    db.table("sources").update(
        {"tier": "high", "confidence_score": body.confidence_score, "reviewed_at": datetime.now(timezone.utc).isoformat()}
    ).eq("id", source_id).execute()
    return {"status": "promoted"}


@router.post("/sources/{source_id}/flag")
async def flag_source(source_id: str, body: ScoreRequest, db: Client = Depends(get_db)):
    db.table("sources").update({"flagged": True, "confidence_score": body.confidence_score}).eq("id", source_id).execute()
    return {"status": "flagged"}


@router.delete("/sources/{source_id}")
async def delete_source(source_id: str, db: Client = Depends(get_db)):
    db.table("sources").delete().eq("id", source_id).execute()
    return {"status": "deleted"}


@router.patch("/sources/{source_id}/score")
async def update_score(source_id: str, body: ScoreRequest, db: Client = Depends(get_db)):
    if not 0 <= body.confidence_score <= 100:
        raise HTTPException(400, "Score must be 0–100")
    db.table("sources").update({"confidence_score": body.confidence_score}).eq("id", source_id).execute()
    return {"status": "updated"}
