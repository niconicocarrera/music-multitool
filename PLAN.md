# Music Multitool: PLAN.md

> **Direction 2026-10-30: MULTI.** The app becomes a screen of scalable windows, one per module, with a
> "voltage wizard" assistant that floats over them and operates them through natural language (tool
> use, past plain RAG). v1 = window shell + Ask (this RAG) + DJ Transcode (`projects/dj-transcode/`);
> marketplace designed, not built. Target roles: AI Product Designer, design engineer. Session-by-session
> plan: `CAREER/proof-projects/music-multitool/BUILD-PROMPT.md`. The RAG described below becomes the Ask module.
>
> **Next, scoped 2026-12-29:** one wizard over every window, and a library you can add to. See [docs/SCOPE-WIZARD-LIBRARY.md](docs/SCOPE-WIZARD-LIBRARY.md).

## What It Is
Standalone web app for music producers. Natural language gear integration Q&A, reduces forum rabbit holes, confusing manuals, and YouTube tutorials. RAG-based answer generation grounded strictly in uploaded source documents, with transparent confidence scoring.

## Stack

| Layer | Choice |
|---|---|
| Frontend | Vite + React + TypeScript |
| Backend | FastAPI (Python) |
| Database | Supabase, pgvector + standard tables |
| Embeddings | fastembed local (BAAI/bge-small-en-v1.5, 384-dim), no API cost |
| LLM | Claude API, claude-sonnet-4-6 |
| Diagrams | Mermaid.js (complex flows) + text arrows (simple) |

## Architecture

```
User question
  → fastembed (local, 384-dim vector)
  → match_cache(), cosine sim ≥ 0.92 → return cached answer (free)
  → match_chunks(), top 6 chunks from pgvector
  → Claude (chunks as context, strict grounding prompt)
  → save to answer_cache + session messages
```

## Source Tiers

| Tier | Description | Confidence Weight |
|---|---|---|
| `high` | Admin-approved PDFs and vetted sources | High |
| `user` | User-uploaded, pending review | Low–Medium |

Confidence score (0–100) is derived from chunk similarity + tier weighting. Shown as a visual bar on every answer.

## Filename Convention
`brand_model_type.pdf` → auto-parsed on upload
- `roland_sp404sx_manual.pdf` → Title: "Roland SP404SX Manual", Tags: "roland, manual"
- Model is the device name (shown in sidebar), not a tag

## What's Built

### Backend (`/backend`)
- `api/ingest.py`: PDF + URL ingestion, chunking, embedding, Supabase insert
- `api/query.py`: RAG query endpoint
- `api/sources.py`: list sources
- `api/admin.py`: promote, flag, delete, score sources
- `api/sessions.py`: create, list, load, delete conversation sessions + messages
- `core/rag.py`: full RAG pipeline: cache check → chunk search → Claude → cache write
- `core/embeddings.py`: fastembed singleton, lazy-loaded, warmed on startup
- `core/chunker.py`: PDF and text chunking
- `core/confidence.py`: confidence scoring from chunk similarity + tier
- `db/client.py`: sync Supabase client singleton
- `db/schema.sql`: sources, chunks (vector 384), answer_cache (vector 384), questions, sessions, messages
- `db/functions.sql`: match_chunks(), match_cache() pgvector RPC functions

### Frontend (`/frontend/src`)
- `components/ChatInterface/`: chat UI, session load/save, device filter chips, suggestions
- `components/GearSidebar/`: VS Code-style library panel, device grouping, tag chips, confidence bar, delete, cmd+click multi-select, horizontally resizable
- `components/SourceUpload/`: drag-and-drop PDF + URL ingestion, filename auto-parse
- `components/AnswerRenderer/`: markdown + Mermaid diagram rendering, confidence meter, progressive disclosure
- `components/AdminPanel/`: source promotion, flagging, score editing
- `lib/api.ts`: all API calls: query, sources, ingest, admin, sessions
- `types/index.ts`: QueryResponse, Source, Message, Session

### Supabase Tables
- `sources`: uploaded documents, tier, confidence_score, gear_tags
- `chunks`: chunked text + vector(384) embeddings
- `answer_cache`: cached high-confidence answers with question embeddings
- `questions`: raw question log
- `sessions`: conversation sessions (id, title, timestamps)
- `messages`: persisted chat messages per session (role, content, metadata)

## Key Behaviors
- **Answer grounding:** Claude is instructed never to speculate beyond provided chunks. If no chunks match, returns a "no documentation" message, no hallucination.
- **Cache:** semantically similar repeat questions (≥ 0.92 cosine) are answered from cache at zero API cost.
- **Multi-source filter:** cmd+click multiple devices in sidebar → `@Device1 @Device2` chips in chat → question prefixed with all selected devices.
- **Session persistence:** first message auto-creates a session (title = first 60 chars of question), stored in localStorage. Survives page refresh. History tab shows all past sessions.

## Deferred
- Admin review flow (currently all uploads go to `high` tier for local dev)
- User auth + personal library scoping
- Stem separation, theory Q&A, rhyme scheme mapping
- Community features, shared libraries
- Mobile-optimized layout
- Session search / tagging

## What is left (2026-12-22)

Done: MCP server, own-model support, tests and CI, runbook, container (built and started in CI, not deployed).

1. **Check the 25 eval questions by hand** (`eval/questions.jsonl`), and add real questions from the desk. No result is published before that.
2. Done 2026-12-23: removed the duplicate SP-404SX manual and the empty one. Next, once the questions are checked, record the baseline as `eval/results-baseline.json`.
3. **Device filter**: written and tested on branch `device-filter`. Run `backend/db/migrations/001_device_filter.sql` on the live database, merge the branch, then rerun with `--device` into `eval/results-after.json`.
4. **Load more manuals.** Only the SP-404SX and BeatStep Pro are in the library.
5. **Search misses that neither fix covers**, to look at next: text from the other languages in the SP-404SX manual competes with the English, and some right passages score just under the 0.75 floor. Lowering the floor also lets loosely related passages through, so measure it first.
6. **Deploy** to Google Cloud Run (Nico, 2026-12-29), behind Google sign-in for Network members. Done: sign-in, member check and limits (`RUNBOOK.md`, Sign-in). Done: page and backend in one container, not yet built with Docker. Done: security audit and load test (`security/AUDIT-2026-12-30.md`). Next: Nico makes the Google Cloud project, and CI builds the container for the first time.
7. Stretch: a small router and retrieval sub-agent flow. Not started.

Not checked: the OpenRouter sign-in, and a successful answer from a paid provider. The Ollama path and the rejected-key messages were checked.
