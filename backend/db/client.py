import os
from supabase import create_client, Client

_db: Client | None = None

ADMIN_EMAILS = set(os.environ.get("ADMIN_EMAILS", "niconicocarrera@gmail.com").split(","))


def get_db() -> Client:
    global _db
    if _db is None:
        _db = create_client(
            os.environ["SUPABASE_URL"],
            os.environ["SUPABASE_SERVICE_KEY"],
        )
    return _db
