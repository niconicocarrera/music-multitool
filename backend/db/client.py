import os
from postgrest._sync.client import SyncClient
from supabase import create_client, Client

_db: Client | None = None


def get_db() -> Client:
    global _db
    if _db is None:
        db = create_client(
            os.environ["SUPABASE_URL"],
            os.environ["SUPABASE_SERVICE_KEY"],
        )
        # The library shares one HTTP/2 connection between all threads, and under load some calls then fail with
        # "Server disconnected". Plain HTTP/1.1 gives each call a connection of its own, from a pool.
        made = db.postgrest.session
        db.postgrest.session = SyncClient(
            base_url=made.base_url, headers=made.headers, timeout=30, follow_redirects=True, http2=False
        )
        made.close()
        _db = db
    return _db
