import os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from dotenv import load_dotenv

load_dotenv(override=True)

from api.ingest import router as ingest_router
from api.query import router as query_router
from api.sources import router as sources_router
from api.admin import router as admin_router
from api.sessions import router as sessions_router

app = FastAPI(title="Music Multitool API", version="0.1.0")


@app.on_event("startup")
async def warmup():
    import threading
    def _load():
        from core.embeddings import get_model
        get_model()
    threading.Thread(target=_load, daemon=True).start()

_raw_origins = os.environ.get(
    "ALLOWED_ORIGINS",
    "http://localhost:5173,http://localhost:4173"
)
ALLOWED_ORIGINS = [o.strip() for o in _raw_origins.split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(query_router)
app.include_router(sources_router)

# Uploads, admin and chat history have no login yet, so a public server does not serve them at all.
CAN_EDIT = os.environ.get("PUBLIC_MODE", "").lower() != "true"
if CAN_EDIT:
    app.include_router(ingest_router)
    app.include_router(admin_router)
    app.include_router(sessions_router)


@app.get("/health")
def health():
    return {"status": "ok", "can_edit": CAN_EDIT}  # the page hides Add and Remove where they would fail
