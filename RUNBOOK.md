# Runbook

How to run Music Multitool, and what to do when it breaks. Background is in [README.md](README.md).

## Set up

1. Supabase project with the `vector` extension. Run `backend/db/schema.sql`, then `backend/db/functions.sql`, in the SQL editor.
2. `backend/.env` holds `SUPABASE_URL` and `SUPABASE_SERVICE_KEY`. Never commit it. The service key bypasses all row security.
3. Optional: `ANTHROPIC_API_KEY`, so the server can write answers itself. Without it, callers bring a model, or use `search_manuals`.
4. `cd backend && pip install -r requirements.txt && uvicorn main:app --port 8000`

## Check it is alive

```bash
curl localhost:8000/health     # the process is up
curl localhost:8000/sources    # the database is up too
curl -X POST localhost:8000/retrieve -H 'Content-Type: application/json' -d '{"question":"How do I change the BPM of a sample on the SP-404SX?"}'
```

The last one should return passages. It uses no model and costs nothing.

## When it breaks

| What you see | Likely cause | What to do |
|---|---|---|
| `/health` works, `/sources` gives 500 and the log says the host name cannot be found | Supabase paused the project. Free projects pause after about a week of low activity | Resume it in the Supabase dashboard, wait a few minutes, retry |
| "Anthropic rejected the key" (HTTP 401) | The key is wrong or was revoked | Replace it in `backend/.env` and restart. `search_manuals` keeps working meanwhile |
| "out of credit" (402) or "rate limiting" (429) | The limit on whichever key was used | Top up, wait, or choose another provider |
| An old answer after a manual changed | The answer cache has no expiry. A question at 0.92 similarity or above returns the stored answer | `delete from answer_cache;` in the SQL editor. It only holds copies of answers |
| Every search gives 500 and the log says `chunks.pages does not exist` | The page number migration has not run | Run `backend/db/migrations/002_chunk_pages.sql` |
| "I don't have documentation" for something the manual covers | No passage scored above 0.75, or duplicate manuals filled the six places | Look at `/retrieve` for that question. Remove duplicates, then rerun the eval before changing the floor |
| Adding a manual says to run `002_chunk_pages.sql`, or opening one does | The page number migration has not run | Same file. Nothing was saved by the failed upload |
| Opening a manual says it has no page numbers yet | It was loaded before 2026-12-29 | Follow "Page numbers" below |
| The Library has no Add or Remove | You are signed in but not in `ADMIN_EMAILS`, the server runs with `PUBLIC_MODE=true`, or it is older than the page | Login off: check `can_edit` in `/health`. Login on: check it in `/auth/me` |
| The backend stops at start with a sentence about `REQUIRE_LOGIN`, `MEMBERS_URL` or `cryptography` | Sign-in is on but half set up. It stops on purpose, so it never runs open by mistake | Do what the sentence says. See "Sign-in" below |
| Google's button is missing, or says the origin is not allowed | The page's address is not on the Google client | Add it under Authorized JavaScript origins, wait a few minutes |
| "is not on the member list" | The person is not in the portal's `ALLOWED_EMAILS` | Add them in the portal. No restart needed here |
| "I cannot check the member list right now" | The portal is down, or `MEMBERS_TOKEN` differs from its `MEMBER_TOKEN` | Admins still get in. Fix the portal or the token |
| A source is flagged in the admin list, and nobody flagged it | The server was killed while saving a manual | Delete it there, then add the manual again |
| An answer about the wrong device | The passages came from another manual | Name the device in the question, and check the titles in `/retrieve` |
| The first question after a start is slow | The embedding model is loading | Wait. The container image already includes it |

## Add a manual

In the Library window at `/desk.html`: Add a manual, choose the PDF (up to 150 MB), check the name, Add it. Indexing takes about 10 passages a second on an M2 Max, so a 370-page manual needs a minute or more. Nothing is saved until all of it is indexed. Remove also clears the saved answers that used the manual.

## Sign-in

Off by default, for work on your own computer. Then the server answers only at `localhost`, and only to its own page and to programs such as the MCP server, so a website you have open cannot use it. The page and the backend must share one address (Vite's proxy does that locally). Set these on the backend:

| Setting | What it is |
|---|---|
| `REQUIRE_LOGIN` | `true` turns it on |
| `GOOGLE_CLIENT_ID` | The web client ID. The Network portal's works once this address is added to it. While that Google app is in testing, each person must also be a test user there |
| `SESSION_SECRET` | 32 or more random characters: `openssl rand -hex 32`. Changing it signs everyone out |
| `ADMIN_EMAILS` | Who may add and remove manuals, comma separated. They get in even when the portal is down |
| `MEMBERS_URL`, `MEMBERS_TOKEN` | The portal's `/svc/member` address, and the same value as its `MEMBER_TOKEN` secret. Leave both out and only admins get in |

Who can do what is in `backend/core/gate.py`, in front of every route. Members can ask, search and read. Anything not listed there is for admins only, so a new route starts closed. A person may ask 20 questions a minute and 300 a day, three at the same time.

- Someone taken off the portal's list is out within a minute.
- A sign-in lasts 7 days. Signing out clears it in that browser. A copied cookie would still work until then. To end every session at once, change `SESSION_SECRET`.
- Limits are kept in memory, so run one instance only.
- The MCP server cannot sign in. It works with a backend that has login off.

## Page numbers

New uploads get them on their own. Manuals loaded before 2026-12-29 need two steps, in this order:

1. Run `backend/db/migrations/002_chunk_pages.sql` in the SQL editor. **Do this before running the new code**: every search fails without the column.
2. For each manual, take its id from `curl localhost:8000/sources`, then:

```bash
cd backend && python -m scripts.add_pages SOURCE_ID manual.pdf
```

It compares the PDF with what is stored and writes nothing. Add `--apply` to write. If the PDF does not match, use the exact file that was uploaded. Then clear old answers, which name no pages: `delete from answer_cache;`

A passage shows the number printed on the page. Where none can be read, it says "PDF page 12" instead.

## Measure a change

`python eval/run_eval.py --answers claude-code --out eval/results-draft.json` runs the questions in `eval/questions.jsonl`. Claude Code writes the answers on your Claude plan, so it needs no API key. Run it before and after any change to search.

## Put it on the internet

One container holds the page and the backend at one address (`Dockerfile`, `backend/web.py`). It refuses to start until every sign-in setting is there. The search model is inside it, so it needs no download to start.

It goes to Google Cloud Run. Done on 2026-12-30 in the console, for the project `multi-494802`: billing (free trial), a $5 monthly cap on Cloud Run that pauses it, a $5 email alert for everything, the four services, the build role and the `multi-server` account. Not done: the secrets and the first deploy. The cap counts use before free amounts are taken off, so it can pause the site while the bill is still $0. Lift it under Billing > Budgets & caps.

**Once, to set up.** Make the project and its billing in the Google Cloud console, add a budget alert there, and install `gcloud`. Then, in this folder:

```bash
gcloud config set project PROJECT_ID
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com
```

The build account may build and nothing more. Google may give it Editor when the services are turned on: take that role away in IAM and leave only Cloud Run Builder. The server gets an account of its own, which can read its secrets and nothing else:

```bash
gcloud projects add-iam-policy-binding PROJECT_ID --role roles/run.builder --member "serviceAccount:$(gcloud projects describe PROJECT_ID --format 'value(projectNumber)')-compute@developer.gserviceaccount.com"
gcloud iam service-accounts create multi-server
```

Three secrets. The first two ask you to paste, so nothing lands in the terminal history. `multi-members-token` is the same value as the portal's `MEMBER_TOKEN`; skip it to start with admins only.

```bash
read -rs "v?Supabase service key: " && printf %s "$v" | gcloud secrets create multi-supabase-key --data-file=-; unset v
read -rs "v?Members token: " && printf %s "$v" | gcloud secrets create multi-members-token --data-file=-; unset v
openssl rand -hex 32 | tr -d '\n' | gcloud secrets create multi-session-secret --data-file=-
for s in multi-supabase-key multi-members-token multi-session-secret; do gcloud secrets add-iam-policy-binding $s --role roles/secretmanager.secretAccessor --member serviceAccount:multi-server@PROJECT_ID.iam.gserviceaccount.com; done
```

**Each time, to ship.** Look at what will be uploaded first: no `.env`, nothing private.

```bash
gcloud meta list-files-for-upload
gcloud run deploy multi --source . --region us-central1 \
  --service-account multi-server@PROJECT_ID.iam.gserviceaccount.com --allow-unauthenticated \
  --memory 2Gi --cpu 1 --max 1 \
  --set-env-vars "^;^SUPABASE_URL=...;GOOGLE_CLIENT_ID=...;ADMIN_EMAILS=...;MAX_UPLOAD_MB=30;MEMBERS_URL=https://PORTAL/svc/member" \
  --update-secrets SUPABASE_SERVICE_KEY=multi-supabase-key:latest,SESSION_SECRET=multi-session-secret:latest,MEMBERS_TOKEN=multi-members-token:latest
```

To start with admins only, leave out `MEMBERS_URL` and `MEMBERS_TOKEN`. The first time, add the address it prints to the Google client (see "Sign-in").

- `--allow-unauthenticated` lets people reach the sign-in page. The gate in the server decides what they may do.
- `--max 1` keeps the limits exact and the bill small.
- 2 GB of memory: the server uses about half of one, and reading a PDF may use up to another half. At one processor it stays inside the same free hours as 1 GB.
- Leave `ANTHROPIC_API_KEY` unset, or members' questions spend your credit.
- Cloud Run takes requests up to 32 MB, so the limit there is 30 MB. Add a bigger manual, like the SP-404SX one, from your own computer: it is the same library.
- Manuals belong to their makers. Check you may share the text before letting others in.

**After it ships:** `ADDRESS/api/health` says `"login":true`, and `ADDRESS/api/sources` in a private window says you are not signed in.

**To go back:** `gcloud run services update-traffic multi --region us-central1 --to-revisions OLDER=100` (names from `gcloud run revisions list --service multi --region us-central1`).

**On your own computer:** `docker compose up --build` runs the same container at `localhost:8000`, with login off and open to this computer only.

## Hand it over

The new owner needs their own Supabase project, the manuals (upload them again), and this file. Do not pass on keys: create new ones and revoke the old.
