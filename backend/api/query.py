from fastapi import APIRouter, Depends
from pydantic import BaseModel
from supabase import Client
from core.rag import query as rag_query
from db.client import get_db

router = APIRouter(prefix="/query", tags=["query"])


class QueryRequest(BaseModel):
    question: str


@router.post("")
async def ask(body: QueryRequest, db: Client = Depends(get_db)):
    return rag_query(db, body.question, None)
