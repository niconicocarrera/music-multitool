from fastapi import APIRouter, Depends, HTTPException
from supabase import Client
from core import library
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


@router.get("/{source_id}/pages")
def read_page(source_id: str, pdf: int | None = None, printed: int | None = None, db: Client = Depends(get_db)):
    """One page as text: by its number in the file, by its printed number, or the first one."""
    try:
        return library.read_page(db, source_id, pdf, printed)
    except library.Refused as error:
        raise HTTPException(error.status, error.message)
