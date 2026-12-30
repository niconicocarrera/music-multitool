import os

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, Field
from supabase import Client

from core import llm, wizard
from db.client import get_db

router = APIRouter(prefix="/wizard", tags=["wizard"])


def model_step() -> bool:
    """Off until a model has passed eval/run-wizard.ts. The rules work without it."""
    return os.environ.get("WIZARD_MODEL", "").lower() == "true"


class Message(BaseModel):
    """What was typed, and what is on screen."""

    message: str = Field(min_length=1, max_length=2000)
    front: str = Field(default="Ask", max_length=20)
    last_question: str | None = Field(default=None, max_length=2000)
    open_manual: str | None = Field(default=None, max_length=60)
    open_page: str = Field(default="", max_length=20)
    transcode_from: list[str] = Field(default=[], max_length=5)
    transcode_to: str = Field(default="mp3", max_length=10)
    provider: str = Field(max_length=40)  # required: this step never runs on the server's own key
    model: str = Field(max_length=200)


@router.get("")
def list_actions():
    """What the wizard can do. The page builds its buttons from this."""
    return {"actions": wizard.ACTIONS, "model_step": model_step()}


@router.post("/pick")
def pick(body: Message, x_model_key: str | None = Header(default=None), db: Client = Depends(get_db)):
    """The one action the caller's model picks for a message, after the checks."""
    if not model_step():
        raise HTTPException(404, "This server does not let a model pick actions.")
    if not body.provider:
        raise HTTPException(400, "Connect a model first.")
    try:
        choice = llm.choose(body.provider, body.model, x_model_key)
        return wizard.pick(db, body.message, body.model_dump(exclude={"message", "provider", "model"}), choice)
    except llm.ModelError as error:
        raise HTTPException(error.status, error.message)
