from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, Field
from supabase import Client
from core import rag
from core.llm import ModelError
from db.client import get_db

router = APIRouter(tags=["query"])


class RetrieveRequest(BaseModel):
    question: str = Field(max_length=2000)


class QueryRequest(BaseModel):
    question: str = Field(max_length=2000)
    provider: str | None = Field(default=None, max_length=40)
    model: str | None = Field(default=None, max_length=200)


# Plain functions, so FastAPI runs them in a thread and one slow model does not block other callers.
@router.post("/query")
def ask(
    body: QueryRequest,
    x_model_key: str | None = Header(default=None),
    db: Client = Depends(get_db),
):
    try:
        return rag.query(db, body.question, None, body.provider, body.model, x_model_key)
    except ModelError as error:
        raise HTTPException(error.status, error.message)


@router.post("/retrieve")
def retrieve(body: RetrieveRequest, db: Client = Depends(get_db)):
    return rag.retrieve(db, body.question, None)
