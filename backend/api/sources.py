from fastapi import APIRouter, Depends
from supabase import Client
from db.client import get_db

router = APIRouter(prefix="/sources", tags=["sources"])


@router.get("")
async def list_sources(db: Client = Depends(get_db)):
    result = db.table("sources").select(
        "id, title, source_type, tier, url, filename, confidence_score, flagged, gear_tags, created_at"
    ).eq("flagged", False).order("created_at", desc=True).execute()
    return result.data


@router.get("/{source_id}")
async def get_source(source_id: str, db: Client = Depends(get_db)):
    result = db.table("sources").select("*").eq("id", source_id).execute()
    return result.data[0] if result.data else {}
