"""The one door in front of every route when login is on, and a smaller one for a server on your own computer.

Gate runs before a request body is read, so a stranger cannot make the server take in an upload. It
refuses by default: a route that is not listed here is for admins only, so a new route starts closed.
"""

import logging
import re
from collections import Counter

from starlette.datastructures import Headers, MutableHeaders
from starlette.requests import Request
from starlette.responses import JSONResponse, Response

from core.auth import Limits, Members, Person, Settings, SignInError, read_session
from core.library import MAX_MB

log = logging.getLogger("uvicorn.error")

# __Host- cookies only come from this exact address over https. Browsers count localhost as safe too.
SESSION_COOKIE = "__Host-multi"

PUBLIC = {("GET", "/health"), ("GET", "/auth/config"), ("POST", "/auth/google"), ("POST", "/auth/logout")}
MEMBER = [
    ("GET", re.compile(r"/auth/me")),
    ("GET", re.compile(r"/sources")),
    ("GET", re.compile(r"/sources/[^/]+/(pages|find)")),
    ("GET", re.compile(r"/wizard")),
    ("POST", re.compile(r"/wizard/pick")),
    ("POST", re.compile(r"/query")),
    ("POST", re.compile(r"/retrieve")),
]
ASKS = {"/query", "/retrieve", "/wizard/pick"}
UPLOADS = {"/ingest/pdf", "/ingest/pdf/steps"}

EVERY_REQUEST = ((240, 60),)
EVERY_ASK = ((20, 60), (300, 86400))
ASKS_AT_ONCE = 3  # a slow model holds one of the 40 workers for up to a minute
LOCAL_HOST = re.compile(r"(localhost|127\.0\.0\.1|\[::1\])(:\d+)?", re.IGNORECASE)
SMALL_BODY = 64_000
UPLOAD_BODY = (MAX_MB + 1) * 1_000_000

HEADERS = {
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
}


def _no(status: int, message: str, headers: dict | None = None) -> JSONResponse:
    return JSONResponse({"detail": message}, status, headers)


def _signed_out(message: str) -> JSONResponse:
    # The page reads this header. A 401 alone can also mean that a model provider rejected a key.
    return _no(401, message, {"X-Signed-Out": "1"})


def _same_site(origin: str | None, host: str | None) -> bool:
    return origin in (f"https://{host}", f"http://{host}")


class LocalOnly:
    """Login off: only this computer's own pages may use the server.

    Any website you have open can send a form to localhost, and can point its own name at 127.0.0.1. Without
    this, it could add text to the library, read the chat history, or ask questions on your API key.
    """

    def __init__(self, app, origins: list[str]):
        self.app, self.origins = app, origins

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http":
            headers = Headers(scope=scope)
            host, origin = headers.get("host"), headers.get("origin")
            if not LOCAL_HOST.fullmatch(host or ""):
                return await _no(403, "With login off, open this server at localhost.")(scope, receive, send)
            safe = scope["method"] in ("GET", "HEAD") or origin is None  # programs such as the MCP server send none
            if not safe and origin not in self.origins and not _same_site(origin, host):
                return await _no(403, "That request came from another site.")(scope, receive, send)
        await self.app(scope, receive, send)


class Gate:
    def __init__(self, app, settings: Settings, members: Members, limits: Limits):
        self.app, self.settings, self.members, self.limits = app, settings, members, limits
        self.asking: Counter[str] = Counter()

    async def __call__(self, scope, receive, send):
        if scope["type"] == "lifespan":
            return await self.app(scope, receive, send)
        if scope["type"] != "http":
            return await send({"type": "websocket.close", "code": 1008})

        async def guarded(message):
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                for name, value in HEADERS.items():
                    headers.setdefault(name, value)
            await send(message)

        request = Request(scope)
        refused = await self.refuse(request)
        if refused or scope["path"] not in ASKS:
            return await (refused or self.app)(scope, receive, guarded)

        who = request.state.person.email
        if self.asking[who] >= ASKS_AT_ONCE:
            busy = _no(429, "Your last questions are still being answered. Wait for one to finish.", {"Retry-After": "5"})
            return await busy(scope, receive, guarded)
        self.asking[who] += 1
        try:
            await self.app(scope, receive, guarded)
        finally:
            self.asking[who] -= 1
            if not self.asking[who]:
                del self.asking[who]

    async def refuse(self, request: Request) -> Response | None:
        # The path the router will use. request.url is rebuilt from the Host header, which the caller writes.
        method, path = request.method, request.scope["path"]

        if "transfer-encoding" in request.headers:
            return _no(411, "Send the size of the request.")
        size = request.headers.get("content-length", "0")
        if not size.isdecimal() or int(size) > (UPLOAD_BODY if path in UPLOADS else SMALL_BODY):
            return _no(413, f"That file is over {MAX_MB} MB." if path in UPLOADS else "That request is too large.")

        # Browsers always name the page a change comes from. Another site cannot fake it.
        if method not in ("GET", "HEAD"):
            if not _same_site(request.headers.get("origin"), request.headers.get("host")):
                return _no(403, "That request came from another site.")

        if ("GET" if method == "HEAD" else method, path) in PUBLIC:
            return None

        session = read_session(request.cookies.get(SESSION_COOKIE), self.settings.session_secret)
        if not session:
            return _signed_out("Sign in first.")
        email = session["email"]
        try:
            if not await self.members.allows(email):
                return _signed_out("You are not on the member list any more.")
        except SignInError as error:
            return _no(error.status, error.message)

        person = Person(email, session.get("name", ""), email in self.settings.admins)
        if not person.admin and not any(method == m and route.fullmatch(path) for m, route in MEMBER):
            return _no(403, "Only the owner of this library can do that.")

        wait = self.limits.wait(email, EVERY_REQUEST) or (path in ASKS and self.limits.wait(f"{email} asks", EVERY_ASK))
        if wait:
            when = f"{wait} seconds" if wait < 120 else f"{wait // 60} minutes" if wait < 7200 else f"{wait // 3600} hours"
            return _no(429, f"That is a lot at once. Try again in {when}.", {"Retry-After": str(wait)})

        if method not in ("GET", "HEAD") and path not in ASKS:
            log.info("change by %s: %s %r", email, method, path)
        request.state.person = person
        return None
