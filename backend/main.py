import os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from dotenv import load_dotenv

load_dotenv(override=True)

from api.ingest import router as ingest_router, url_router
from api.query import router as query_router
from api.sources import router as sources_router
from api.admin import router as admin_router
from api.sessions import router as sessions_router
from api.auth import auth_router
from api.wizard import router as wizard_router
from core.auth import GoogleKeys, Limits, Members, load_settings
from core.gate import Gate, LocalOnly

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

# With login on, the page and this server share one address, so no other site gets in at all.
login = load_settings()
if not login:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=ALLOWED_ORIGINS,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

app.include_router(query_router)
app.include_router(sources_router)
app.include_router(wizard_router)

# A server that is open to everyone does not serve uploads, admin and chat history at all.
CAN_EDIT = os.environ.get("PUBLIC_MODE", "").lower() != "true"
if CAN_EDIT:
    app.include_router(ingest_router)
    app.include_router(admin_router)
    app.include_router(sessions_router)

if CAN_EDIT and not login:
    app.include_router(url_router)
    app.add_middleware(LocalOnly, origins=ALLOWED_ORIGINS)
if login:
    members = Members(login)
    app.include_router(auth_router(login, members, GoogleKeys(), CAN_EDIT))
    app.add_middleware(Gate, settings=login, members=members, limits=Limits())


@app.get("/health")
def health():
    # The page hides Add and Remove where they would fail. With login on, /auth/me says who may use them.
    return {"status": "ok", "can_edit": CAN_EDIT and not login, "login": bool(login)}
