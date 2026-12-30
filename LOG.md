# Log

## 2026-12-30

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
