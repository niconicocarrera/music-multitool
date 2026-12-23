from fastapi import APIRouter, Depends, Header, HTTPException
from postgrest.exceptions import APIError
from pydantic import BaseModel, Field
from supabase import Client
from core import rag
from core.library import Refused, device_of
from core.llm import ModelError
from db.client import get_db

router = APIRouter(tags=["query"])


NO_FUNCTION = "PGRST202"  # the search with a device, before 001_device_filter.sql has run


class RetrieveRequest(BaseModel):
    question: str = Field(max_length=2000)
    device: str | None = Field(default=None, max_length=200)
    manual: str | None = Field(default=None, max_length=60)  # its id. Searches the device it is for


class QueryRequest(RetrieveRequest):
    provider: str | None = Field(default=None, max_length=40)
    model: str | None = Field(default=None, max_length=200)


def _one_device(run, body: RetrieveRequest, db: Client):
    """Runs a search, limited to one device if the caller named one or picked its manual."""
    try:
        return run(device_of(db, body.manual) if body.manual else (body.device or "").strip() or None)
    except Refused as error:
        raise HTTPException(error.status, error.message)
    except APIError as error:
        if error.code == NO_FUNCTION and (body.manual or body.device):
            raise HTTPException(409, "Asking one manual needs a database step first: run 001_device_filter.sql.")
        raise


# Plain functions, so FastAPI runs them in a thread and one slow model does not block other callers.
@router.post("/query")
def ask(
    body: QueryRequest,
    x_model_key: str | None = Header(default=None),
    db: Client = Depends(get_db),
):
    try:
        return _one_device(
            lambda device: rag.query(db, body.question, None, body.provider, body.model, x_model_key, device), body, db
        )
    except ModelError as error:
        raise HTTPException(error.status, error.message)


@router.post("/retrieve")
def retrieve(body: RetrieveRequest, db: Client = Depends(get_db)):
    return _one_device(lambda device: rag.retrieve(db, body.question, None, device), body, db)
