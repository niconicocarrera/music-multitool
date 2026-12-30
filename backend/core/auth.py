"""Who may use this server: Google sign-in, signed session cookies, the member list, and limits.

Nothing here knows about routes. core/gate.py decides which request needs what.
"""

import os
import secrets
import time
from collections import deque
from dataclasses import dataclass, field
from urllib.parse import urlsplit

import httpx
import jwt

GOOGLE_KEYS_URL = "https://www.googleapis.com/oauth2/v3/certs"
GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"]
SESSION_SECONDS = 7 * 86400
MEMBER_SECONDS = 60  # someone taken off the member list is out within this long
KEY_REFRESH_SECONDS = 60


class SignInError(Exception):
    def __init__(self, message: str, status: int = 401):
        super().__init__(message)
        self.message, self.status = message, status


@dataclass(frozen=True)
class Person:
    email: str
    name: str
    admin: bool


@dataclass(frozen=True)
class Settings:
    client_id: str
    session_secret: str = field(repr=False)
    admins: frozenset[str]
    members_url: str = ""
    members_token: str = field(default="", repr=False)


def _local(host: str | None) -> bool:
    return host in ("localhost", "127.0.0.1")


def load_settings(env=os.environ) -> Settings | None:
    """None when login is off. A half-finished setup stops the server instead of opening it."""
    switch = env.get("REQUIRE_LOGIN", "").strip().lower()
    if switch in ("", "false"):
        # Cloud Run sets K_SERVICE. An open server there would let anyone change the library.
        if env.get("K_SERVICE") and env.get("PUBLIC_MODE", "").lower() != "true":
            raise RuntimeError("On Cloud Run, set REQUIRE_LOGIN=true, or PUBLIC_MODE=true for a read-only server.")
        return None
    if switch != "true":
        raise RuntimeError("REQUIRE_LOGIN must be true or false.")
    settings = Settings(
        client_id=env.get("GOOGLE_CLIENT_ID", "").strip(),
        session_secret=env.get("SESSION_SECRET", "").strip(),
        admins=frozenset(e.strip().lower() for e in env.get("ADMIN_EMAILS", "").split(",") if e.strip()),
        members_url=env.get("MEMBERS_URL", "").strip(),
        members_token=env.get("MEMBERS_TOKEN", "").strip(),
    )
    if not settings.client_id:
        raise RuntimeError("REQUIRE_LOGIN needs GOOGLE_CLIENT_ID.")
    if len(settings.session_secret) < 32:
        raise RuntimeError("REQUIRE_LOGIN needs a SESSION_SECRET of 32 characters or more.")
    if not settings.admins:
        raise RuntimeError("REQUIRE_LOGIN needs ADMIN_EMAILS.")
    if bool(settings.members_url) != bool(settings.members_token):
        raise RuntimeError("Set MEMBERS_URL and MEMBERS_TOKEN together, or neither.")
    url = urlsplit(settings.members_url)
    if settings.members_url and url.scheme != "https" and not _local(url.hostname):
        raise RuntimeError("MEMBERS_URL must start with https.")
    if not jwt.algorithms.has_crypto:
        raise RuntimeError("Sign-in needs the cryptography package: pip install -r requirements.txt")
    return settings


class GoogleKeys:
    """Google's public keys, kept for an hour. Made-up key names cannot make us call Google in a loop."""

    def __init__(self):
        self._client = jwt.PyJWKClient(GOOGLE_KEYS_URL, lifespan=3600, timeout=5)
        self._refreshed = float("-inf")

    def find(self, kid: str | None):
        def named(keys):
            return next((k.key for k in keys if k.key_id == kid), None)

        key = named(self._client.get_signing_keys())
        if key is None and time.monotonic() - self._refreshed > KEY_REFRESH_SECONDS:
            self._refreshed = time.monotonic()
            key = named(self._client.get_signing_keys(refresh=True))
        return key


def verify_google(token: str, client_id: str, nonce: str, keys) -> dict:
    """The claims of a Google ID token that was made for this app and this sign-in attempt."""
    try:
        key = keys.find(jwt.get_unverified_header(token).get("kid"))
        if key is None:
            raise SignInError("Google sign-in did not check out. Try again.")
        claims = jwt.decode(
            token,
            key,
            algorithms=["RS256"],
            audience=client_id,
            issuer=GOOGLE_ISSUERS,
            leeway=60,
            options={"require": ["exp", "iat", "aud", "iss", "nonce"]},
        )
    except jwt.PyJWKClientError:
        raise SignInError("Google could not be reached to check your sign-in. Try again.", 503) from None
    except jwt.PyJWTError:
        raise SignInError("Google sign-in did not check out. Try again.") from None
    if not nonce or not secrets.compare_digest(str(claims["nonce"]).encode(), nonce.encode()):
        raise SignInError("That sign-in is out of date. Try again.")
    if claims.get("email_verified") is not True or not claims.get("email"):
        raise SignInError("Google has not verified that email address.")
    return claims


def sign_session(email: str, name: str, secret: str) -> str:
    now = int(time.time())
    return jwt.encode(
        {"iss": "multi", "email": email, "name": name, "iat": now, "exp": now + SESSION_SECONDS}, secret, "HS256"
    )


def read_session(token: str | None, secret: str) -> dict | None:
    if not token:
        return None
    try:
        return jwt.decode(
            token, secret, algorithms=["HS256"], issuer="multi", options={"require": ["exp", "iat", "email"]}
        )
    except jwt.PyJWTError:
        return None


class Members:
    """Admins come from the settings. Everyone else is whoever the Network portal says is a member."""

    def __init__(self, settings: Settings, transport=None):
        self._settings = settings
        self._transport = transport
        self._known: dict[str, tuple[float, bool]] = {}

    async def allows(self, email: str) -> bool:
        if email in self._settings.admins:
            return True
        if not self._settings.members_url:
            return False
        at, yes = self._known.get(email, (float("-inf"), False))
        if time.monotonic() - at < MEMBER_SECONDS:
            return yes
        try:
            async with httpx.AsyncClient(timeout=5, transport=self._transport) as client:
                reply = await client.post(
                    self._settings.members_url,
                    json={"email": email},
                    headers={"Authorization": f"Bearer {self._settings.members_token}"},
                )
            reply.raise_for_status()
            yes = reply.json()["member"] is True
        except (httpx.HTTPError, ValueError, KeyError, TypeError):
            # An old yes is not used here: when the list cannot be read, nobody but an admin gets in.
            raise SignInError("I cannot check the member list right now. Try again in a minute.", 503) from None
        if len(self._known) > 1000:
            self._known.clear()
        self._known[email] = (time.monotonic(), yes)
        return yes


class Limits:
    """So many requests per person per window. Kept in memory, so it is exact only on a single instance."""

    def __init__(self):
        self._seen: dict[tuple[str, int, int], deque[float]] = {}

    def wait(self, who: str, rules: tuple[tuple[int, int], ...]) -> int:
        """Seconds until this person may ask again, or 0. A refused request does not count."""
        now = time.monotonic()
        windows = []
        for count, seconds in rules:
            seen = self._seen.setdefault((who, count, seconds), deque())
            while seen and now - seen[0] >= seconds:
                seen.popleft()
            if len(seen) >= count:
                return int(seconds - (now - seen[0])) + 1
            windows.append(seen)
        for seen in windows:
            seen.append(now)
        return 0
