import io
import json
import re
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from postgrest.exceptions import APIError
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

import main
from core import library
from db.client import get_db


def make_pdf(*pages):
    """A real PDF, one line of text per page. An empty string gives a page with no text."""
    writer = PdfWriter()
    font = DictionaryObject({NameObject("/Type"): NameObject("/Font"), NameObject("/Subtype"): NameObject("/Type1"),
                             NameObject("/BaseFont"): NameObject("/Helvetica")})
    for text in pages:
        page = writer.add_blank_page(600, 800)
        page[NameObject("/Resources")] = DictionaryObject({NameObject("/Font"): DictionaryObject({NameObject("/F1"): font})})
        stream = DecodedStreamObject()
        stream.set_data(f"BT /F1 12 Tf 20 700 Td ({text}) Tj ET".encode() if text else b"")
        page[NameObject("/Contents")] = writer._add_object(stream)
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()


class Query:
    def __init__(self, store, name):
        self.store, self.name, self.keep, self.act, self.sort = store, name, [], ("select", None), None

    def select(self, columns):
        return self

    def insert(self, rows):
        self.act = ("insert", rows if isinstance(rows, list) else [rows])
        return self

    def update(self, row):
        self.act = ("update", row)
        return self

    def delete(self):
        self.act = ("delete", None)
        return self

    def eq(self, column, value):
        self.keep.append(lambda r: r.get(column) == value)
        return self

    def gt(self, column, value):
        self.keep.append(lambda r: r[column] > value)
        return self

    def ilike(self, column, pattern):
        like = "".join({"%": ".*", "_": "."}.get(c, re.escape(c)) for c in pattern)
        self.keep.append(lambda r: re.fullmatch(like, r[column], re.IGNORECASE | re.DOTALL))
        return self

    def in_(self, column, values):
        self.keep.append(lambda r: r.get(column) in values)
        return self

    def contains(self, column, value):
        if isinstance(value, str):  # JSON, as for the pages column
            wanted = json.loads(value)[0].items()
            self.keep.append(lambda r: any(wanted <= mark.items() for mark in r[column] or []))
        else:
            self.keep.append(lambda r: set(value) <= set(r[column]))
        return self

    def order(self, column, desc=False):
        self.sort = (column, desc)
        return self

    def execute(self):
        kind, value = self.act
        table = self.store.tables[self.name]
        if (kind, self.name) in self.store.broken:
            raise self.store.broken[kind, self.name]
        if kind == "insert":
            new = [{"id": f"{self.name}-{len(table) + i}", "created_at": len(table), **row} for i, row in enumerate(value)]
            table += new
            return SimpleNamespace(data=new)
        rows = [r for r in table if all(test(r) for test in self.keep)]
        if kind == "update":
            for row in rows:
                row.update(value)
        if kind == "delete":
            self.store.tables[self.name] = [r for r in table if r not in rows]
            if self.name == "sources":  # on delete cascade
                gone = {r["id"] for r in rows}
                self.store.tables["chunks"] = [c for c in self.store.tables["chunks"] if c["source_id"] not in gone]
        if self.sort:
            rows.sort(key=lambda r: r[self.sort[0]], reverse=self.sort[1])
        return SimpleNamespace(data=rows[: self.store.most])


class Store:
    def __init__(self):
        self.tables, self.broken = {"sources": [], "chunks": [], "answer_cache": []}, {}
        self.most = 1000  # rows in one reply, as on Supabase

    def table(self, name):
        return Query(self, name)


LONG = [f"{n}. " + f"Page {n} explains knob {n} of the synth. " * 30 for n in range(1, 9)]


@pytest.fixture
def store(monkeypatch):
    monkeypatch.setattr(library, "embed_batches", lambda texts: ([[0.0]] for _ in texts))
    store = Store()
    main.app.dependency_overrides[get_db] = lambda: store
    yield store
    main.app.dependency_overrides.clear()


@pytest.fixture
def client(store):
    return TestClient(main.app, base_url="http://localhost:8000")


def add(client, pdf, name="mavis.pdf", title="Moog Mavis Manual", path="/ingest/pdf/steps"):
    return client.post(path, files={"file": (name, pdf)}, data={"title": title, "gear_tags": "Moog"})


def last(response):
    return json.loads(response.text.splitlines()[-1])


def test_a_manual_is_added_with_its_steps(client, store):
    steps = [json.loads(line) for line in add(client, make_pdf(*LONG), name="MAVIS.PDF").text.splitlines()]
    assert [s["step"] for s in steps][:2] == ["reading", "indexing"]
    assert steps[-1]["step"] == "ready" and steps[-2]["done"] == steps[-2]["of"] == len(store.tables["chunks"])
    [source] = store.tables["sources"]
    assert (source["title"], source["gear_tags"], source["flagged"]) == ("Moog Mavis Manual", ["Moog"], False)
    assert client.get("/sources").json()[0]["id"] == steps[-1]["source_id"]


def test_the_plain_upload_still_answers_once(client):
    pdf = make_pdf(*LONG)
    assert set(add(client, pdf, path="/ingest/pdf").json()) == {"source_id", "chunk_count", "tier"}
    assert add(client, pdf, path="/ingest/pdf").status_code == 409


@pytest.mark.parametrize("pdf, says", [
    (make_pdf("", ""), "pictures of pages"),
    (b"PK not a pdf", "not a PDF"),
    (b"%PDF-1.4 cut off", "damaged"),
])
def test_files_it_cannot_read_save_nothing(client, store, pdf, says):
    step = last(add(client, pdf))
    assert step["step"] == "refused" and says in step["message"]
    assert store.tables["sources"] == []


def test_the_same_manual_is_not_added_twice(client, store):
    first = last(add(client, make_pdf(*LONG)))
    again = last(add(client, make_pdf(*LONG), name="copy.pdf", title="Another name"))
    assert again["source_id"] == first["source_id"] and "Moog Mavis Manual" in again["message"]
    assert last(add(client, make_pdf(*LONG[:-1])))["step"] == "ready", "another edition is not the same manual"
    assert len(store.tables["sources"]) == 2


@pytest.mark.parametrize("error, says", [
    (RuntimeError("gone"), "nothing was saved"),
    (APIError({"code": "PGRST204", "message": "no pages column"}), "002_chunk_pages.sql"),
])
def test_a_failed_save_leaves_nothing_behind(client, store, error, says):
    store.broken["insert", "chunks"] = error
    assert says in last(add(client, make_pdf(*LONG)))["message"]
    assert store.tables["sources"] == []


def test_stopping_while_indexing_saves_nothing(store):
    steps = library.add_pdf(store, make_pdf(*LONG), "a.pdf", "A", [])
    assert next(steps)["step"] == "reading" and next(steps)["step"] == "indexing"
    steps.close()
    assert store.tables["sources"] == []


def test_limits(client, monkeypatch):
    assert add(client, make_pdf(*LONG), title="  ").status_code == 400
    monkeypatch.setattr(library, "MAX_MB", 0)
    assert add(client, make_pdf(*LONG)).status_code == 413


def test_removing_a_manual_takes_its_saved_answers_too(client, store):
    source_id = last(add(client, make_pdf(*LONG)))["source_id"]
    store.tables["answer_cache"] = [{"id": "a", "source_ids": ["other", source_id]}, {"id": "b", "source_ids": ["other"]}]
    assert client.delete(f"/admin/sources/{source_id}").status_code == 200
    assert store.tables["sources"] == store.tables["chunks"] == []
    assert [row["id"] for row in store.tables["answer_cache"]] == ["b"]


def test_every_page_reads_back_whole(client):
    # A blank page in the middle is skipped, and the printed number is one behind the file's.
    pdf = make_pdf("Cover", *LONG[:4], "", *[t.replace(f"{n}.", f"{n + 1}.", 1) for n, t in enumerate(LONG[4:], 5)])
    pages = f"/sources/{last(add(client, pdf))['source_id']}/pages"
    page, seen = client.get(pages).json(), []
    while True:
        seen.append((page["pdf_page"], page["printed"]))
        if page["pdf_page"] > 1:
            words = page["text"].split(". ", 1)[1]
            assert words.count("explains knob") == 30, "nothing lost or repeated where chunks meet"
        if not page["after"]:
            break
        page = client.get(pages, params={"pdf": page["after"]}).json()
    assert [n for n, _ in seen] == [1, 2, 3, 4, 5, 7, 8, 9, 10]
    assert client.get(pages, params={"printed": 3}).json()["pdf_page"] == 4
    assert client.get(pages, params={"printed": 300}).status_code == 404
    assert client.get(pages, params={"pdf": 6}).json()["detail"] == "PDF page 6 has no text."


def test_a_manual_from_before_page_numbers_says_so(client, store):
    store.tables["sources"] = [{"id": "old", "title": "Old", "flagged": False}]
    store.tables["chunks"] = [{"source_id": "old", "chunk_index": 0, "content": "x", "pages": None}]
    assert client.get("/sources/old/pages").status_code == 409
    assert client.get("/sources/none/pages").status_code == 404


def test_a_manual_with_no_printed_numbers_counts_the_file_pages(client):
    pages = f"/sources/{last(add(client, make_pdf(*[t.split('. ', 1)[1] for t in LONG])))['source_id']}/pages"
    assert client.get(pages, params={"printed": 5}).json()["pdf_page"] == 5


def test_a_word_is_found_on_every_page_that_has_it(client, store):
    pdf = make_pdf("Cover", *LONG[:3], "Hold [FUNC], then MIDI  sync at 100%.", *LONG[3:6], "midi Sync again")
    find = f"/sources/{last(add(client, pdf))['source_id']}/find"
    store.most = 1  # as if the manual had thousands of parts
    found = lambda word: client.get(find, params={"word": word}).json()["pages"]  # noqa: E731
    assert found("KNOB") == [2, 3, 4, 6, 7, 8]
    assert found("knob 2") == [3]
    assert found("midi sync") == [5, 9], "line breaks and double spaces in the PDF do not matter"
    assert found("[func]") == found("100%") == [5]
    assert found("1%%%") == found("k_ob") == found(".*") == found("resonator") == [], "nothing typed is a wildcard"
    assert client.get(find, params={"word": "  "}).status_code == 400
    assert client.get(find, params={"word": "x" * 81}).status_code == 422
    assert client.get("/sources/none/find", params={"word": "a"}).status_code == 404


def test_a_word_cannot_be_found_before_page_numbers(client, store):
    store.tables["sources"] = [{"id": "old", "title": "Old", "flagged": False}]
    store.tables["chunks"] = [{"source_id": "old", "chunk_index": 0, "content": "sync", "pages": None}]
    assert client.get("/sources/old/find", params={"word": "sync"}).status_code == 409


def test_a_question_can_be_kept_to_one_manual(client, store, monkeypatch):
    asked = []

    def rpc(name, params):
        asked.append(params.get("p_device"))
        if "p_device" in params and store.broken.get("rpc"):
            raise store.broken["rpc"]
        return SimpleNamespace(execute=lambda: SimpleNamespace(data=[]))

    store.rpc = rpc
    monkeypatch.setattr("core.rag.embed", lambda text: [0.0])
    store.tables["sources"] = [
        {"id": "a", "title": "Moog Mavis Manual", "flagged": False},
        {"id": "b", "title": "SP-404SX Manual", "device": "SP-404SX", "flagged": False},
        {"id": "c", "title": "Half saved", "flagged": True},
    ]
    ask = lambda path="/retrieve", **body: client.post(path, json={"question": "q", **body})  # noqa: E731
    assert [ask(manual="a").status_code, ask(manual="b").status_code, ask().status_code] == [200] * 3
    assert asked == ["Moog Mavis Manual", "SP-404SX", None], "a manual with no device goes by its title"
    assert ask(manual="c").status_code == ask(manual="gone").status_code == 404

    store.broken["rpc"] = APIError({"code": "PGRST202", "message": "no such function"})
    for path in ("/retrieve", "/query"):
        reply = ask(path, manual="a")
        assert reply.status_code == 409 and "001_device_filter.sql" in reply.json()["detail"]
    assert ask().status_code == 200, "without the database step, asking every manual still works"
