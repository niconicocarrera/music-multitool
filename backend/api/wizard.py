from fastapi import APIRouter

from core.wizard import ACTIONS

router = APIRouter(prefix="/wizard", tags=["wizard"])


@router.get("")
def list_actions():
    """What the wizard can do. The page builds its buttons from this."""
    return {"actions": ACTIONS}
