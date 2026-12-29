# Log

## 2026-12-28

- React 19, needed by ui-sdk. Today's app checked page by page without a backend.
- Window shell for the next interface at `/desk.html` (branch `multi-desk`): Ask, Manual page, DJ Transcode and Library as windows, tabs on a phone. `@ui-sdk/core` moves and resizes the windows and is pinned to an exact beta.
- Ask in the shell answers from sample content. It is not connected to the backend. DJ Transcode writes real commands.
- Next: page numbers on chunks, then connect Ask and the manual page. The wizard drawing is a placeholder for Nico's.

## 2026-12-23

- Removed the duplicate SP-404SX manual and an empty entry from the live library. Two manuals remain: SP-404SX and BeatStep Pro. Search no longer returns repeated passages.
- Set both official manuals to 85, the app's default for approved sources (they were stored at 50). The app now calls the number "Source trust", since it rates the sources and not the answer.

## 2026-12-22

- Added an MCP server (`search_manuals`, `ask_gear`). Proven from real Claude Code sessions: a correct SP-404SX answer checked against the manual, and a refusal for a synth that is not in the library.
- Callers can bring their own model (OpenRouter, Hugging Face, Anthropic, Ollama). The server key is now optional.
- First tests (39 backend, 16 MCP) and CI, which also builds the container and starts it.
- Drafted 25 eval questions and a runner that uses Claude Code, so it needs no API key. No results published until the questions are checked by hand.
- Device filter written on branch `device-filter`. Its migration passes on a test Postgres in CI. Not run on the live database.
- What is left is at the bottom of `PLAN.md`.
