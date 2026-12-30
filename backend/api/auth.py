import logging
import secrets

from fastapi import APIRouter, Request, Response
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from core.auth import SESSION_SECONDS, Members, Settings, SignInError, sign_session, verify_google
from core.gate import SESSION_COOKIE

log = logging.getLogger("uvicorn.error")
NONCE_COOKIE = "__Host-multi-nonce"
COOKIE = {"path": "/", "httponly": True, "secure": True, "samesite": "strict"}


class Credential(BaseModel):
    credential: str = Field(max_length=8000)


def auth_router(settings: Settings, members: Members, keys, can_edit: bool) -> APIRouter:
    router = APIRouter(prefix="/auth", tags=["auth"])

    @router.get("/config")
    def config(response: Response):
        """The nonce ties Google's reply to this browser, so a stolen reply is no use in another one."""
        nonce = secrets.token_urlsafe(24)
        response.set_cookie(NONCE_COOKIE, nonce, max_age=600, **COOKIE)
        return {"client_id": settings.client_id, "nonce": nonce}

    @router.post("/google")
    async def google(body: Credential, request: Request):
        try:
            nonce = request.cookies.get(NONCE_COOKIE, "")
            claims = await run_in_threadpool(verify_google, body.credential, settings.client_id, nonce, keys)
            email = claims["email"].lower()
            if not await members.allows(email):
                log.info("sign-in refused, not a member: %s", email)
                raise SignInError(f"{email} is not on the member list. Ask Nico to add you.", 403)
        except SignInError as error:
            return JSONResponse({"detail": error.message}, error.status)
        log.info("signed in: %s", email)
        response = JSONResponse({"status": "ok"})
        session = sign_session(email, str(claims.get("name", ""))[:100], settings.session_secret)
        response.set_cookie(SESSION_COOKIE, session, max_age=SESSION_SECONDS, **COOKIE)
        response.delete_cookie(NONCE_COOKIE, **COOKIE)
        return response

    @router.post("/logout")
    def logout(response: Response):
        response.delete_cookie(SESSION_COOKIE, **COOKIE)
        return {"status": "signed out"}

    @router.get("/me")
    def me(request: Request):
        person = request.state.person
        return {"email": person.email, "name": person.name, "can_edit": person.admin and can_edit}

    return router
