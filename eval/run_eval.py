"""Score the running backend against eval/questions.jsonl.

Two stages, both scored by string matching, with no model acting as a judge:
  search   POST /retrieve: is the needed fact in the passages, and are they from the right manual?
  answers  optional: a model writes an answer, and is checked for the fact, or for refusing.

  mcp/.venv/bin/python eval/run_eval.py --out eval/results-baseline.json
  mcp/.venv/bin/python eval/run_eval.py --answers claude-code --out eval/results-baseline.json
  mcp/.venv/bin/python eval/run_eval.py --answers ollama:mistral:7b --out /tmp/local.json
"""

import argparse
import datetime
import json
import os
import pathlib
import re
import subprocess
from concurrent.futures import ThreadPoolExecutor

import httpx

ROOT = pathlib.Path(__file__).parents[1]
API = os.environ.get("MULTITOOL_API_URL", "http://localhost:8000")
CLAUDE_MODEL = "sonnet"
REFUSAL_PREFIX = "i don't have documentation for this"

PROMPT = """Call search_manuals once with the question below, exactly as written. Then answer only from the passages.
Reply with one JSON object and nothing else: {"refused": true or false, "answer": "..."}
Set refused to true if the passages do not answer the question.

Question: """


def squash(text):
    return re.sub(r"[\W_]+", "", text.lower())


def has_facts(facts, text):
    """Every group needs one match. Numbers match whole, so 4 is not found inside 64."""

    def found(option):
        if option.isdigit():
            return re.search(rf"(?<![\d.]){option}(?![\d.]*\d)", text) is not None
        return squash(option) in squash(text)

    return all(any(found(option) for option in group) for group in facts)


def score_search(row, passages):
    titles = [p["title"] for p in passages]
    wanted = [squash(d) for d in row["device"]]
    right = [any(w in squash(t) for w in wanted) for t in titles]
    result = {
        "titles": titles,
        "similarity": [p["similarity"] for p in passages],
        "distinct_passages": len({p["content"] for p in passages}),
        "empty": not passages,
        "off_device_passages": right.count(False),
    }
    if row["expected"]:
        result["fact_found"] = any(squash(row["expected"]) in squash(p["content"]) for p in passages)
    return result


def ask_api(question, provider, model):
    body = {**question, "provider": provider, "model": model}
    headers = {"X-Model-Key": key} if (key := os.environ.get("MULTITOOL_MODEL_KEY")) else {}
    response = httpx.post(f"{API}/query", json=body, headers=headers, timeout=120)
    response.raise_for_status()
    data = response.json()
    if data["from_cache"]:
        raise RuntimeError("answer came from the cache; clear answer_cache before scoring")
    text = data["answer"]
    return {"refused": text.strip().replace("\u2019", "'").lower().startswith(REFUSAL_PREFIX), "answer": text}


def ask_claude_code(question, device):
    prompt = PROMPT + question + (f"\nSet device to: {device}" if device else "")
    done = subprocess.run(
        ["claude", "-p", prompt, "--model", CLAUDE_MODEL, "--mcp-config", ".mcp.json",
         "--strict-mcp-config", "--allowedTools", "mcp__music-multitool__search_manuals", "--output-format", "json"],
        cwd=ROOT, capture_output=True, text=True, timeout=180,
    )
    if done.returncode:
        raise RuntimeError((done.stderr or done.stdout)[:200])
    text = json.loads(done.stdout)["result"]
    data = json.loads(text[text.index("{") : text.rindex("}") + 1])
    return {"refused": bool(data["refused"]), "answer": data["answer"]}


def score_answer(row, reply):
    if row["kind"] in ("refusal", "firmware"):
        return "correct refusal" if reply["refused"] else "should have refused"
    if reply["refused"]:
        return "wrong refusal"
    return "fact present" if has_facts(row["facts"], reply["answer"]) else "fact missing"


def run_row(row, answers, by_device):
    device = row["device"][0] if by_device and len(row["device"]) == 1 else None
    body = {"question": row["question"], **({"device": device} if device else {})}
    response = httpx.post(f"{API}/retrieve", json=body, timeout=60)
    response.raise_for_status()
    result = {"id": row["id"], "kind": row["kind"], "question": row["question"]}
    result["search"] = score_search(row, response.json()["passages"])
    if answers:
        try:
            reply = ask_claude_code(row["question"], device) if answers == "claude-code" else ask_api(
                body, *answers.split(":", 1))
            result["answer"] = {**reply, "score": score_answer(row, reply)}
        except Exception as error:  # recorded as a failed row, never dropped from the count
            result["answer"] = {"score": "error", "error": f"{type(error).__name__}: {error}"[:300]}
    return result


def summarize(results):
    with_fact = [r for r in results if "fact_found" in r["search"]]
    uncovered = [r for r in results if r["kind"] in ("refusal", "firmware")]
    summary = {
        "rows": len(results),
        "search: needed passage found": f"{sum(r['search']['fact_found'] for r in with_fact)}/{len(with_fact)}",
        "search: covered question came back empty": f"{sum(r['search']['empty'] for r in with_fact)}/{len(with_fact)}",
        "search: uncovered question came back empty": f"{sum(r['search']['empty'] for r in uncovered)}/{len(uncovered)}",
        "search: repeated passages returned": sum(
            len(r["search"]["titles"]) - r["search"]["distinct_passages"] for r in results),
    }
    scored = [r["answer"]["score"] for r in results if "answer" in r]
    if scored:
        covered = len(results) - len(uncovered)
        summary["answers: right fact"] = f"{scored.count('fact present')}/{covered}"
        summary["answers: wrong refusal"] = f"{scored.count('wrong refusal')}/{covered}"
        summary["answers: fact missing"] = f"{scored.count('fact missing')}/{covered}"
        summary["answers: correct refusal"] = f"{scored.count('correct refusal')}/{len(uncovered)}"
        summary["answers: errors"] = scored.count("error")
    return summary


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--answers", help="claude-code, or provider:model")
    parser.add_argument("--device", action="store_true", help="send the device with single-device questions")
    parser.add_argument("--out", required=True, type=pathlib.Path)
    parser.add_argument("--workers", type=int, default=5)
    args = parser.parse_args()

    rows = [json.loads(line) for line in (ROOT / "eval/questions.jsonl").read_text().splitlines()]
    with ThreadPoolExecutor(args.workers) as pool:
        results = list(pool.map(lambda row: run_row(row, args.answers, args.device), rows))
    report = {
        "date": datetime.date.today().isoformat(),
        "answers_by": f"claude-code ({CLAUDE_MODEL})" if args.answers == "claude-code" else args.answers,
        "device_filter": args.device,
        "summary": summarize(results),
        "results": results,
    }
    args.out.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n")
    for name, value in report["summary"].items():
        print(f"{name:<45}{value}")


if __name__ == "__main__":
    main()
