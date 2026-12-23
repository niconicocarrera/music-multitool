from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel
from supabase import Client
from core import rag
from core.llm import ModelError
from db.client import get_db

router = APIRouter(tags=["query"])


class RetrieveRequest(BaseModel):
    question: str
    device: str | None = None


class QueryRequest(BaseModel):
    question: str
    device: str | None = None
    provider: str | None = None
    model: str | None = None


# Plain functions, so FastAPI runs them in a thread and one slow model does not block other callers.
@router.post("/query")
def ask(
    body: QueryRequest,
    x_model_key: str | None = Header(default=None),
    db: Client = Depends(get_db),
):
    try:
        return rag.query(db, body.question, None, body.provider, body.model, x_model_key, body.device)
    except ModelError as error:
        raise HTTPException(error.status, error.message)


@router.post("/retrieve")
def retrieve(body: RetrieveRequest, db: Client = Depends(get_db)):
    return rag.retrieve(db, body.question, None, body.device)
