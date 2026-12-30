"""What the container runs: the page and the backend at one address.

/api/* goes to the backend in main.py, with its sign-in gate. Everything else is the built page, which
is public code and holds nothing private. One address keeps the sign-in cookie on this site alone.
"""

import os
from pathlib import Path

from starlette.applications import Starlette
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import MutableHeaders
from starlette.responses import FileResponse
from starlette.routing import Mount, Route
from starlette.staticfiles import StaticFiles

from core.embeddings import embed
from main import app as api

PAGE = Path(os.environ.get("WEB_DIR") or Path(__file__).parent.parent / "frontend" / "dist")

# Google's part is what its sign-in guide lists. OpenRouter is only for visitors who connect their own model.
CSP = "; ".join(
    [
        "default-src 'none'",
        "script-src 'self' https://accounts.google.com/gsi/client",
        "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style",
        "img-src 'self' data:",
        "font-src 'self' data:",
        "connect-src 'self' https://accounts.google.com/gsi/ https://openrouter.ai/api/",
        "frame-src https://accounts.google.com/gsi/",
        "frame-ancestors 'none'",
        "base-uri 'none'",
        "form-action 'none'",
    ]
)
HEADERS = {
    "Content-Security-Policy": CSP,
    "Cross-Origin-Opener-Policy": "same-origin-allow-popups",  # Google's sign-in window reports back to this one
    "Permissions-Policy": "camera=(), geolocation=(), microphone=(), payment=(), usb=()",
    "Referrer-Policy": "strict-origin-when-cross-origin",  # Google checks which site is asking
    "Strict-Transport-Security": "max-age=31536000",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Cache-Control": "no-cache",
}


async def page(request):
    return FileResponse(PAGE / "desk.html")


site = Starlette(
    routes=[
        Route("/", page),
        Route("/desk.html", page),
        Mount("/assets", StaticFiles(directory=PAGE / "assets", check_dir=False)),
    ]
)


async def app(scope, receive, send):
    if scope["type"] == "lifespan":
        # Load the search model before the port opens. Cloud Run gives almost no processor time between requests,
        # so a model that loads in the background would keep the first visitor waiting.
        await run_in_threadpool(embed, "ready")
        return await api(scope, receive, send)

    path = scope["path"]
    if path == "/api" or path.startswith("/api/"):
        return await api({**scope, "path": path[4:] or "/", "raw_path": (path[4:] or "/").encode()}, receive, send)
    if scope["type"] != "http":
        return await send({"type": "websocket.close", "code": 1008})

    async def dressed(message):
        if message["type"] == "http.response.start":
            headers = MutableHeaders(scope=message)
            for name, value in HEADERS.items():
                headers[name] = value
            if path.startswith("/assets/") and message["status"] == 200:
                headers["Cache-Control"] = "public, max-age=31536000, immutable"  # the file name changes with its content
        await send(message)

    await site(scope, receive, dressed)
