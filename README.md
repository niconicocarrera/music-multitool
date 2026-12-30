# Music Multitool

[![CI](https://github.com/niconicocarrera/music-multitool/actions/workflows/ci.yml/badge.svg)](https://github.com/niconicocarrera/music-multitool/actions/workflows/ci.yml)

A retrieval question-answering tool for music gear that is built to refuse.

Most RAG demos optimize for answering. The interesting engineering problem is the opposite:
getting a system to reliably say "I do not have documentation for this" instead of producing a
confident, well-formatted, wrong CC number. For gear questions that distinction matters, because
a fabricated MIDI channel value costs you an hour at the desk.

## What it does

Ask a natural-language question about MIDI routing, signal flow, DAW integration, or hardware
setup. The answer is grounded strictly in documents you have uploaded, cites the sources it drew
from, renders a Mermaid diagram when a signal chain needs one, and carries a visible
source trust score. When the sources do not cover the question, it says so rather than guessing.

## How it works

```
question
  -> fastembed (local, 384-dim, no API cost)
  -> match_cache()   cosine similarity >= 0.92, return cached answer, zero API spend
  -> match_chunks()  top 6 chunks from pgvector, similarity floor 0.75
  -> Claude, chunks as context, strict grounding prompt
  -> write to answer_cache + session messages
```

Three decisions worth naming:

**Embeddings run locally.** `fastembed` with BAAI/bge-small-en-v1.5 means every question and
every ingested chunk is embedded at zero marginal cost. Only generation hits an API.

**The cache is semantic, not literal.** Repeat questions match on cosine similarity at 0.92
rather than string equality, so "how do I clock the SP404 from Ableton" hits the cache entry for
"syncing SP404SX to Ableton Live". Repeat questions cost nothing.

**Source trust is derived, not asserted.** Sources carry a tier (`high` for vetted documents,
`user` for anything uploaded and unreviewed). The score on each answer is a weighted average
across the retrieved chunks, so an answer assembled from unreviewed uploads visibly scores lower
than one drawn from a manufacturer manual. It rates the sources, not the answer.

## Stack

| Layer | Choice |
|---|---|
| Frontend | Vite, React, TypeScript |
| Backend | FastAPI |
| Database | Supabase, pgvector |
| Embeddings | fastembed, BAAI/bge-small-en-v1.5, 384-dim, local |
| Generation | Claude, or the caller's own model |

## Layout

```
Dockerfile   the page and the backend in one container
backend/
  web.py     what the container runs: the page at /, the backend under /api
  api/       ingest, query, sources, admin, sessions
  core/      rag.py (cache check, chunk search, generation, cache write)
             embeddings.py (fastembed singleton, warmed on startup)
             chunker.py, confidence.py
  scripts/   add_pages.py (page numbers for a manual that is already loaded)
  db/        schema.sql (sources, chunks, answer_cache, sessions, messages)
             functions.sql (match_chunks, match_cache pgvector RPCs)
frontend/src/
  components/ChatInterface/   chat, session load and save, device filters
  components/GearSidebar/     library panel, grouping, tags, confidence bar
  components/AdminPanel/      source promotion, flagging, scoring
  desk/                       the next interface, at /desk.html: windows on ui-sdk; Ask uses /retrieve, or /query with your own model
```

## Running it

Backend needs `SUPABASE_URL` and `SUPABASE_SERVICE_KEY` in the environment. `ANTHROPIC_API_KEY` is
optional: see [Bring your own model](#bring-your-own-model).
Frontend config is in `frontend/.env.example`. Apply `backend/db/schema.sql` and
`backend/db/functions.sql` to a Supabase project with the `vector` extension enabled.

```bash
cd backend  && pip install -r requirements.txt && uvicorn main:app --reload
cd frontend && npm install && npm run dev
```

Today's app is at `localhost:5173`, and the next interface is at `localhost:5173/desk.html`.

## Ask it from Claude Code (MCP server)

`mcp/` is an [MCP](https://modelcontextprotocol.io) server, so Claude Code can use the manual
library as a tool.

Setup, with the backend running on port 8000:

```bash
python3 -m venv mcp/.venv
mcp/.venv/bin/pip install -r mcp/requirements.txt
claude mcp list   # .mcp.json registers it; approve it when Claude Code asks
```

| Tool | Who writes the answer | Returns |
|---|---|---|
| `search_manuals(question)` | The Claude you are already talking to | `refused`, `confidence`, `low_confidence`, `passages` |
| `ask_gear(question)` | A model on the server, or your own | `answer`, `refused`, `confidence`, `low_confidence`, `from_cache`, `sources` |

`search_manuals` needs no model on the server, so it costs the person hosting it nothing. To have
`ask_gear` use your own model, set `MULTITOOL_PROVIDER`, `MULTITOOL_MODEL` and `MULTITOOL_MODEL_KEY`.

**Contract.** `refused` is true when retrieval found nothing. For `ask_gear` it is also true when the
answer opens with the refusal sentence the model is told to use. The tool descriptions tell Claude to
pass a refusal on and not fill the gap. A backend that is down, slow or broken is a tool error, never
an answer.

**Why it goes over HTTP.** The server calls the public API and imports no backend code. That is how
you wrap a system you do not own, and it means a deployed backend is one setting away:
`MULTITOOL_API_URL` (default `http://localhost:8000`).

## Bring your own model

`POST /query` takes an optional `provider` and `model`, with the key in an `X-Model-Key` header. The
web app has the same settings under **Model**.

| Provider | Needs |
|---|---|
| `openrouter` | An OpenRouter key, or "Connect OpenRouter" in the web app |
| `huggingface` | A Hugging Face token that can call Inference Providers |
| `anthropic` | An Anthropic API key |
| `ollama` | `OLLAMA_BASE_URL` set on the server; no key |

- The key is used for that one call. The server does not store or log it, and the web app keeps it in
  memory only, so a refresh clears it.
- Leave `ANTHROPIC_API_KEY` unset on a public server. Every caller then has to bring a model, and
  nobody can spend the owner's credit.
- Answers from a caller's model are never written to the shared cache.
- Refusing is partly the model's job. If retrieval finds loosely related passages, a small model may
  ramble where a larger one refuses.

## Testing

```bash
cd backend && pip install -r requirements-dev.txt && python -m pytest
cd mcp     && pip install -r requirements-dev.txt && python -m pytest
cd frontend && npm install && npm test   # needs Node 22.18 or newer
```

Covered: chunk size and overlap, page numbers, confidence scoring, retrieval thresholds, the refusal and cache
paths, model choice and provider errors, and both MCP tools called through a real MCP client session. In the frontend: where a question goes, which
page a number opens, error messages, window layout, and the transcode command as text.

CI runs lint and these tests on every push and pull request to `main`, then builds the frontend and the container and
checks that it starts. It has no secrets, so Supabase
and every model provider are stubbed. Live retrieval and real model calls are only checked by hand.

### Search quality

`eval/questions.jsonl` holds 25 questions with the expected line from the manual, and
`eval/run_eval.py` scores the running backend against them by text match, with no model as judge.
The questions are drafts until they are checked by hand, so there are no results here yet.

Running and fixing it: [RUNBOOK.md](RUNBOOK.md).

## Status

Working MVP. Ingestion, retrieval, grounded generation, semantic caching, confidence scoring,
session persistence, and the admin review flow are built. Source deduplication, clickable
citations, and a mobile layout are not. The next interface has the last two.

## License

MIT. See [LICENSE](LICENSE).
