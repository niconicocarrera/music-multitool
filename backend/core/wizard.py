"""The model step of the wizard: one call that picks one action, and the checks on what it picked.

actions.json is the only copy of the list. The prompt, the shape of the reply and the checks are built
from it, and the page builds its buttons from it. The model only ever picks. A pick that fails a check
becomes a short question back, so a weak model wastes a turn and does no harm.
"""

import json
import re
from pathlib import Path

from supabase import Client

from core import library, llm

ACTIONS = json.loads((Path(__file__).parent / "actions.json").read_text())
OFFERED = {a["name"]: a for a in ACTIONS if not a.get("by_rule_only")}

MOST_MANUALS = 12
UNSURE = "I am not sure what you mean. Can you say it another way?"

EXAMPLES = """how do I sync the drums -> {"action": "ask_manuals", "question": "how do I sync the drums"}
open page 12 of the first manual -> {"action": "open_page", "manual": "M1", "page": "12"}
turn my wavs into mp3 -> {"action": "set_transcode", "from": "wav", "to": "mp3"}
is there a manual for my mixer -> {"action": "show_library", "filter": "mixer"}
write me a song -> {"action": "cannot"}"""


def _kind(spec) -> tuple[str, bool]:
    """("text", "manual", "page" or "choice", whether it may be left out)"""
    if isinstance(spec, list):
        return "choice", False
    return spec.rstrip("?"), spec.endswith("?")


def _schema() -> dict:
    """The shape of a reply, for providers that can hold a model to one."""
    fields = {"action": {"type": "string", "enum": list(OFFERED)}}
    for action in OFFERED.values():
        for name, spec in action["inputs"].items():
            fields[name] = {"type": "string", "enum": spec} if isinstance(spec, list) else {"type": "string"}
    return {"type": "object", "properties": fields, "required": ["action"], "additionalProperties": False}


SCHEMA = _schema()


def _squash(text: str) -> str:
    return re.sub(r"[^a-z0-9]", "", text.lower())


def _line(text: str, most: int = 200) -> str:
    return " ".join(text.split())[:most]


def short_ids(sources: list[dict], message: str, open_manual: str | None) -> dict[str, dict]:
    """M1, M2 and so on, oldest first, so a number stays the same when a manual is added."""
    every = {f"M{n}": s for n, s in enumerate(sorted(sources, key=lambda s: s["created_at"]), 1)}
    if len(every) <= MOST_MANUALS:
        return every
    words = [w for w in map(_squash, message.split()) if len(w) > 2]

    def fits(source: dict) -> bool:
        name = _squash(" ".join([source["title"], *(source.get("gear_tags") or [])]))
        return source["id"] == open_manual or any(w in name for w in words)

    return {short: s for short, s in every.items() if fits(s)}


def prompt(manuals: dict[str, dict], total: int, now: dict) -> str:
    """What the model is told. No text from inside a manual, since that could hold instructions."""
    rows = []
    for name, action in OFFERED.items():
        inputs = []
        for field, spec in action["inputs"].items():
            kind, optional = _kind(spec)
            what = {"manual": "a manual id such as M1", "page": "a number, next or previous", "text": "text"}.get(kind) or " or ".join(spec)
            inputs.append(f"{field} ({what}{', optional' if optional else ''})")
        rows.append(f"- {name}: {action['does']}. Inputs: {', '.join(inputs) or 'none'}")

    names = []
    for short, source in manuals.items():
        maker = ", ".join(source.get("gear_tags") or [])
        names.append(f"{short} = {_line(source['title'], 80)}" + (f" ({_line(maker, 40)})" if maker else ""))
    opened = next((short for short, s in manuals.items() if s["id"] == now.get("open_manual")), None)
    page = f"{opened} {now['open_page']}".strip() if opened else "none"
    card = [
        f"Manuals loaded: {', '.join(names) or 'none'}" + (f", and {total - len(names)} more" if total > len(names) else ""),
        f"Front window: {now['front']}. Last question: {_line(now.get('last_question') or '') or 'none'}",
        f"Open page: {page}. "
        f"Transcode is set to: {' and '.join(now['transcode_from']) or 'nothing'} to {now['transcode_to']}. Model connected: yes.",
    ]
    return "\n".join([
        "You pick one action for MULTI, an app that answers questions about music gear from manuals. Reply with one JSON object and nothing else.",
        "", "Actions:", *rows, "", *card, "", "Examples:", EXAMPLES,
    ])  # fmt: skip


def read_reply(reply: str) -> dict | None:
    """The JSON object in a reply, also when the model wrote something around it."""
    found = re.search(r"\{.*\}", reply, re.DOTALL)
    try:
        picked = json.loads(found[0]) if found else None
    except ValueError:
        return None
    return picked if isinstance(picked, dict) else None


def _back(question: str) -> dict:
    return {"action": "ask_back", "question": question}


def _says(message: str, words: list[str]) -> bool:
    """Whether one of these words was typed. "delet*" also stands for delete and deleting."""
    return any(re.search(r"\b" + re.escape(w).replace(r"\*", r"\w*") + r"\b", message, re.IGNORECASE) for w in words)


def _page(value, message: str, manual: dict, open_manual: str | None) -> int | str | None:
    """The page, if the person asked for it: they typed that number, or said next or previous."""
    page = str(value).strip().lower()
    if page in ("next", "previous"):
        return page if _says(message, [page if page == "next" else "prev*"]) and manual["id"] == open_manual else None
    if not re.fullmatch(r"\d{1,4}", page):
        return None
    typed = [int(n) for n in re.findall(r"\d+", message)]
    for number in re.findall(r"\d+", manual["title"]):  # the 404 in "the 404 manual" is a name
        if int(number) in typed:
            typed.remove(int(number))
    return int(page) if int(page) in typed else None


def check(db: Client, picked: dict, message: str, manuals: dict[str, dict], open_manual: str | None) -> dict:
    """The action to run, with only the inputs it knows and real manual ids. Anything doubtful is asked back."""
    action = OFFERED.get(str(picked.get("action")))
    if not action or ("only_if" in action and not _says(message, action["only_if"])):
        return _back(UNSURE)
    which = f"Which manual do you mean: {' or '.join(s['title'] for s in list(manuals.values())[:4])}?" if manuals else UNSURE
    done = {"action": action["name"]}
    for field, spec in action["inputs"].items():
        kind, optional = _kind(spec)
        value = picked.get(field)
        if value is None or str(value).strip().lower() in ("", "none", "null"):
            if optional:
                continue
            if action["name"] == "ask_manuals":
                done[field] = message  # what was typed is a fine question
                continue
            return _back(which if kind == "manual" else UNSURE)
        if kind == "text":
            done[field] = _line(str(value), 2000 if action["name"] == "ask_manuals" else 200)
        elif kind == "choice":
            done[field] = str(value).strip().lower()
            if done[field] not in spec:
                return _back(f"I can convert {', '.join(action['inputs']['from'])} to {' or '.join(action['inputs']['to'])}. Which do you need?")
        elif kind == "manual":
            source = manuals.get(str(value).strip().upper())
            if not source:
                return _back(which)
            done[field] = source["id"]
        elif kind == "page":
            source = next(s for s in manuals.values() if s["id"] == done["manual"])  # comes before page in the list
            page = _page(value, message, source, open_manual)
            if page is None:
                return _back(f"Which page of {source['title']} do you want?")
            if isinstance(page, int):
                try:
                    library.read_page(db, source["id"], printed=page)
                except library.Refused as error:
                    return _back(f"{error.message} Which page do you want?")
            done[field] = page
    return done


def pick(db: Client, message: str, now: dict, choice: llm.ModelChoice) -> dict:
    """One call to the caller's model. A reply that cannot be read becomes a search, as if there were no model."""
    sources = db.table("sources").select("id, title, gear_tags, created_at").eq("flagged", False).execute().data
    manuals = short_ids(sources, message, now.get("open_manual"))
    reply = llm.complete(choice, prompt(manuals, len(sources), now), message, schema=SCHEMA)
    picked = read_reply(reply)
    if picked is None:
        return {"action": "ask_manuals", "question": message}
    return check(db, picked, message, manuals, now.get("open_manual"))
