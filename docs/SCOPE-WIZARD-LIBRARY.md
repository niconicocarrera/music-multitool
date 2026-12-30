# Scope: one wizard, and a real library

_2026-12-29. From Nico's first hands-on pass. Built so far: slices 1 to 3, and slice 4 switched off until a model is measured (see `LOG.md`, 2026-12-30). Written so that someone new, or a smaller model, can build one slice at a time without asking what was meant._

## In short

1. **The wizard runs all of MULTI.** It knows what every window is showing and can hand work from one window to another.
2. **Library is the shelf, Manual is the open book.** You add, find and remove manuals in Library. You read them in Manual, whether an answer or you opened the page.
3. **The app is smart so the model does not have to be.** The model only picks one action from a short list. Code checks that pick, does the work, and owns every page number. With no model, the wizard still works by rules.

## What each window owns

| Window | Job | Today | Missing |
|---|---|---|---|
| Wizard | Takes any request and sends it to the right window | Runs every window by rules. A model can help, off by default | A measured model |
| Ask | Answers a question from the manuals | Works, for all manuals or one | Nothing |
| Library | The shelf: add, find, open, remove | Works | Nothing |
| Manual | The open book: read any page | Opens from Library or an answer. Previous, next, go to page, find a word | The real page as a picture |
| DJ Transcode | Builds a convert command | Works, and the wizard fills it in | Nothing |
| Model settings | Connect your own model | Next to the wizard | Nothing |

## How the windows hand work to each other

All windows read one shared state object. The wizard does too. No window calls another window directly: it runs an action from the list below.

| When this happens | MULTI offers |
|---|---|
| Ask has no manual for the gear you named | "Add the Moog Mavis manual", with Library open and the name filled in |
| That manual finishes loading | Your question is asked again |
| You click a page number in an answer | Manual opens on that page, with the line marked |
| You are reading a page | "Ask about this manual" |
| You pick a manual in Library | "Open" or "Ask about this one" |
| You remove a manual that the current answer used | The answer is marked as out of date |
| You ask for files in a format | Transcode opens with the formats set |

## The wizard, exactly

### Order of work for every message
1. **Rules, no model.** Starter questions, model settings, very short unclear messages, clear convert jobs, gear with no manual.
2. **Model, only if one is connected and no rule matched.** One call. It returns one action as JSON.
3. **Checks in code.** See below. If a check fails, the wizard asks a short question back. It never runs a guess.
4. **Code does the action** and moves the wizard to that window.
5. **No model, a timeout, or unreadable JSON:** search the manuals, as today.

### The action list
One file, `backend/core/actions.json`, is the only copy. The prompt, the checks and the buttons are all built from it.

| Action | Inputs | Does | Check in code |
|---|---|---|---|
| `ask_manuals` | question, manual (optional) | Searches and answers in Ask | The manual id exists |
| `open_page` | manual, page | Opens Manual | The person typed that number, or said next or previous. The page exists |
| `show_library` | filter (optional) | Opens Library | none |
| `add_manual` | name (optional) | Opens the add form, name filled in | The person picks the file themselves |
| `remove_manual` | manual | Opens the "Remove this?" question | The message says remove, delete or similar. Never removes by itself |
| `set_transcode` | from, to | Fills in the form | The message mentions files, a format or a DJ tool. Only formats the form has. Never runs the command |
| `connect_model` | none | Opens model settings | By rule only. Never offered to the model |
| `ask_back` | question | Asks one short question | none |
| `cannot` | none | Says what MULTI can do | none |

To add a tool later: add its row, its check and its function. The wizard then knows it.

### What the model is told
About 500 tokens, rebuilt for each message, in this order: one line saying what MULTI is, the action list, the state card, five examples, the message.

```
Manuals loaded: M1 = SP-404SX Manual (Roland), M2 = BeatStep Pro Manual (Arturia)
Front window: Ask. Last question: How do I change the BPM of a sample on the SP-404SX?
Open page: M1 page 30. Transcode is set to: flac to mp3. Model connected: yes.
```

Rules that keep a small model on track:
- Short ids (M1), never database ids.
- One action per message. No chains of tools.
- Flat inputs, with fixed choices wherever possible.
- Temperature 0. Ask the provider for JSON where it supports that, and check it either way.
- More than 12 manuals: list only the ones whose names match the message, plus the open one.
- No manual text in this step. Text inside a manual could contain instructions.
- The key itself is never in the card.

### Evidence, 2026-12-29
Mistral 7B on Nico's Mac, no cost. Phrases are in `eval/wizard-phrases.json`.

| Setup | Right | Notes |
|---|---|---|
| Tool names only | 30 of 40 | 2 replies named a tool that does not exist |
| State card and examples | 30 of 40 | Ask, open page, remove and convert: right action 20 of 20, though one convert had the wrong formats. Weak on "I cannot", vague requests and model settings |
| Card, examples, rules first, checks after (30 new phrases) | 21 of 30 | 8 of the 9 misses only asked back or searched. 1 opened model settings by mistake |

So the design does not make a small model clever. It makes its mistakes harmless. One typical call took about 2 seconds.
Limits: the phrases were written by Claude, not by musicians, and only one model was tried.

## Library, exactly

**Add.** Drop a PDF or choose one. Fields: name (filled in from the file name) and maker. Progress shows reading, then indexing, then ready.
**Find.** A filter box over names and tags.
**Open.** Opens Manual on page 1.
**Remove.** Asks first, by name.

| Case | What the person sees |
|---|---|
| Scan with no text | "This PDF is pictures of pages, so I cannot read it." Nothing is saved |
| Not a PDF, or damaged | "I could not open that file." |
| Same manual again | "You already have this one." Offers to open it |
| Loading stops halfway | Nothing half-loaded stays behind |
| Server does not allow adding | No add button. One line says why |
| Backend is not running | "The manual server is not running", not "did not load" |
| You remove a manual the answer on screen used | The answer is replaced by a line saying so, with "Try again" |

### Backend faults fixed in this slice
- `ingest.py` saves the manual's entry before its text. If indexing fails, an empty manual stays in the list. Save the entry last, or remove it on failure.
- It rejects `.PDF` in capitals.
- Indexing blocks every other request until it finishes.
- There is no size limit and no check for duplicates.
- Removing a manual leaves saved answers that were written from it. Delete those too.
- `/ingest/url` fetches any address it is given. It is not in the shell. The fault itself is still there.

## Manual, exactly

- Opens from a citation, from Library, or from the wizard ("open page 47 of the 404 manual").
- Previous, next, go to page, and find a word.
- Page numbers are the printed ones. "PDF page 12" shows only where none can be read.
- `GET /sources/{id}/pages` gives the first page, `?pdf=49` a page of the file, `?printed=47` a printed number. It rebuilds the page from stored text. Tested on both manuals: all 461 pages can be reached, and 460 came back exact.
- It shows text, not a picture of the page, so tables and diagrams still look scrambled. Showing the real page means keeping the PDF. That comes with slice 5.

## Slices, in order

"Ask about this manual" needs the `device-filter` branch and its SQL (`001_device_filter.sql`) on the live database. Do both before slice 3.

Each one ships alone and is checked in the browser at 1366 x 768 and 375 x 812.

| # | Slice | Done when |
|---|---|---|
| 0 | Run it: start the backend, then the page number steps in `RUNBOOK.md` | Library lists both manuals, and a typed question returns pages |
| 1 | Library: add, find, remove, and the backend faults above | A new PDF goes from file to a cited answer. Every case in the table was tried |
| 2 | Manual: open and page through any manual | Any page of both manuals opens from Library |
| 3 | Shared state, action list and handoffs, by rules only | Every handoff in the table works with no model connected |
| 4 | The model step of the wizard | On 60 or more phrases, no unsafe action runs, and a 7B model gets 80% right. Below that it stays off for small models. Rules and search alone get 81% on the 70 phrases, so it must beat that too |
| 5 | Visitors' own manuals | Depends on the decision below |

Slice 4 comes after slice 3 because the model only chooses between things that already work.

## Decision for Nico: whose library is it?

| | You add manuals, everyone reads them | Each visitor also has their own |
|---|---|---|
| Built on | What exists today | Files stay in the visitor's own browser |
| Accounts | None | None |
| Manual copyright | You publish the text, so the open question about makers' terms stays | Their copy never becomes public. Passages do pass through the server to their model |
| Cost | Slices 1 and 2 | A bigger build: reading, indexing and searching inside the browser. Not tested |

**Recommendation:** build 1 to 4 for your own library first. Then do slice 5 in the browser, not with accounts. This changes the 2026-12-28 scope, which said no visitor uploads, because files kept on the visitor's device avoid the storage problem.

## Not in this scope
Accounts, a marketplace, running the convert command for you, tool chains, voice, and new tools such as voltage or MIDI mapping.
