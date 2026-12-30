# Log

## 2026-12-30

Built away from the Mac, on a branch cut from `multi-desk` at `bd372de`. Checked on Linux with stand-ins for the database, the search and the model. Nothing was run on the live database, a real model or Cloud Run.

- Manual can find a word. It marks every match and steps through the pages that have it.
- The wizard runs every window from one list, `backend/core/actions.json`: open a page, show, add or remove a manual, fill in DJ Transcode, open the model settings. All of it works by rules, with no model. Removing always asks first.
- "Ask about this one" keeps a question to one manual. It needs `backend/db/migrations/001_device_filter.sql` on the live database. Until then the app says so, and ordinary questions work as before. The limit goes by device, so two manuals for one device are searched together.
- That SQL also makes such a search exact. On made-up data in a test Postgres, the old search index returned nothing for 46 of 50 questions kept to a small manual. Ordinary searches may lose passages the same way, which could be part of why the eval found only 10 of 16. That is not verified: compare the eval before and after.
- The model step of the wizard is built and off (`WIZARD_MODEL=true` turns it on). It uses the visitor's own model, never the server's key. A pick that fails a check becomes a question back, and a failed call becomes a search. A question then takes two model calls when no rule matched, and both count toward the person's limit.
- `eval/run-wizard.ts` measures a model on the phrases. With no model, rules and search already get 57 of 70 (81%), so the 80% bar alone proves nothing: the runner also asks that a model beats that. The rules were written with these phrases in view, so 81% is flattering. New phrases from musicians would tell more.
- The PDF memory limit works on Linux: a 668 KB file that unpacks to 686 MB is stopped in under a second, and an ordinary 70 MB file still reads. A test now covers it. Not tried inside Cloud Run.
- The page asks the server for the action list, because the container build copies only `frontend/` when it builds the page.
- Tests: 210 backend, 19 MCP, 28 frontend, and the build. The SQL ran twice in a row on Postgres 16. CI has a new job for it, which has not run on GitHub yet. Looked at in Chromium at 1366 x 768 and 375 x 812, not in Safari or on a real phone. The container image was not built.
- `RUNBOOK.md` does not mention the SQL step or `WIZARD_MODEL` yet, because the deploy was being worked on at the same time.

Earlier the same day:

- Security audit and load test (`security/AUDIT-2026-12-30.md`). Nobody got in without signing in, and no member got past the gate. Nine problems fixed, one accepted.
- The serious one was at home: with login off, any website open in the browser could add text to the library and spend the API key. The server now answers only to its own page and to programs that are not a browser.
- With 10 people searching, some requests failed: every thread shared one HTTP/2 connection to the database. After the fixes, 40 people had no failures, in 494 MB of memory where it was 1,247.
- PDFs are read in a separate process with limits, so a hostile file cannot take the server down and a long manual slows nobody.
- Packages updated and locked by checksum. Run `pip install -r requirements.txt` and `npm ci` once.

## 2026-12-29

- One container for the page and the backend at one address, for Cloud Run. It refuses to start without the sign-in settings, and the page may only talk to itself, Google sign-in and OpenRouter. The old container files (Railway, backend only) are gone. Every build step was run by hand on a Mac and the result started in 3 seconds with no internet. The image itself is not built yet: there is no Docker here.
- Sign-in with Google, off by default (`REQUIRE_LOGIN`). One gate in front of every route refuses by default and runs before a request body is read. Members can ask and read, admins can change the library, and each person has a limit. The member list is the Network portal's. Checked with a test key in place of Google's: real Google sign-in is not tried yet.
- Ask in the shell (`/desk.html`) is connected. With no model it shows the closest passages, which costs nothing and never uses the server's key. With a visitor's own model it shows the written answer.
- Page numbers in an answer open the page, with the matching lines highlighted. A page the model was not given is called out. `/query` now returns the passages it used.
- Search is the weak part: on the 16 eval questions with a known answer, it returned the right passage for 10. An empty result now says "Not found", since the manual may still cover it.
- An empty result that names no gear offers the same question for each device in the library. Offline, 11 of 16 test questions then reach the right passage. A question about two devices says which one has no manual.
- DJ Transcode in the shell: a failed file no longer leaves a broken copy that the next run skips, AIFF files are copied and not converted again, copies kept inside the source folder are left alone, and two songs with one name are called out. Run in zsh and bash 3.2 on test files.
- The wizard shows what it is doing: it moves while it searches, leans at the window it used, and that window gets a yellow edge. Cmd or Ctrl + K puts the cursor in its box. With reduced motion on, the same states show without movement.
- Phone layout fits from 320 px wide, with larger touch targets for links. The keyboard keeps its place when an answer replaces the button that was pressed.
- When something fails, Ask says what happened and offers Try again: server down, no reply (gives up after 30 seconds for a search, 2 minutes for a model), rejected key, no credit, empty library. A part that breaks no longer blanks the page.
- CI also runs the frontend tests and build. The new job has not run on GitHub yet.
- Checked against a local copy of both manuals and mistral:7b in Ollama. Not run against the live database or a paid provider.
- Passages now carry page numbers: the printed number to show, and the PDF page to open. In the SP-404SX file they differ by 2, and start again for each of its seven languages.
- Chunk text is unchanged, so nothing is embedded or uploaded again. `backend/scripts/add_pages.py` adds pages to a loaded manual after checking the PDF against the stored chunks.
- Checked offline on both real manuals against a second PDF reader. Not run on the live database: the migration and the script wait for Nico (steps in `RUNBOOK.md`).
- A PDF with no text is now refused. Before, it was stored as one blank chunk.

## 2026-12-28

- React 19, needed by ui-sdk. Today's app checked page by page without a backend.
- Window shell for the next interface at `/desk.html` (branch `multi-desk`): Ask, Manual page, DJ Transcode and Library as windows, tabs on a phone. `@ui-sdk/core` moves and resizes the windows and is pinned to an exact beta.
- Ask in the shell answers from sample content. It is not connected to the backend. DJ Transcode writes real commands.
- The wizard drawing is a placeholder for Nico's.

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
