# Music Multitool

A retrieval question-answering tool for music gear that is built to refuse.

Most RAG demos optimize for answering. The interesting engineering problem is the opposite:
getting a system to reliably say "I do not have documentation for this" instead of producing a
confident, well-formatted, wrong CC number. For gear questions that distinction matters, because
a fabricated MIDI channel value costs you an hour at the desk.

## What it does

Ask a natural-language question about MIDI routing, signal flow, DAW integration, or hardware
setup. The answer is grounded strictly in documents you have uploaded, cites the sources it drew
from, renders a Mermaid diagram when a signal chain needs one, and carries a visible confidence
score. When the sources do not cover the question, it says so rather than guessing.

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

**Confidence is derived, not asserted.** Sources carry a tier (`high` for vetted documents,
`user` for anything uploaded and unreviewed). The score on each answer is a weighted average
across the retrieved chunks, so an answer assembled from unreviewed uploads visibly scores lower
than one drawn from a manufacturer manual.

## Stack

| Layer | Choice |
|---|---|
| Frontend | Vite, React, TypeScript |
| Backend | FastAPI |
| Database | Supabase, pgvector |
| Embeddings | fastembed, BAAI/bge-small-en-v1.5, 384-dim, local |
| Generation | Claude API |

## Layout

```
backend/
  api/       ingest, query, sources, admin, sessions
  core/      rag.py (cache check, chunk search, generation, cache write)
             embeddings.py (fastembed singleton, warmed on startup)
             chunker.py, confidence.py
  db/        schema.sql (sources, chunks, answer_cache, sessions, messages)
             functions.sql (match_chunks, match_cache pgvector RPCs)
frontend/src/
  components/ChatInterface/   chat, session load and save, device filters
  components/GearSidebar/     library panel, grouping, tags, confidence bar
  components/AdminPanel/      source promotion, flagging, scoring
```

## Running it

Backend needs `ANTHROPIC_API_KEY`, `SUPABASE_URL`, and `SUPABASE_KEY` in the environment.
Frontend config is in `frontend/.env.example`. Apply `backend/db/schema.sql` and
`backend/db/functions.sql` to a Supabase project with the `vector` extension enabled.

```bash
cd backend  && pip install -r requirements.txt && uvicorn main:app --reload
cd frontend && npm install && npm run dev
```

## Status

Working MVP. Ingestion, retrieval, grounded generation, semantic caching, confidence scoring,
session persistence, and the admin review flow are built. Source deduplication, clickable
citations, and a mobile layout are not.

## License

MIT. See [LICENSE](LICENSE).
