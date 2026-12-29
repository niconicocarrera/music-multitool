from types import SimpleNamespace

import pytest

from core.chunker import chunk_pages
from scripts.add_pages import add_pages


class ChunkTable:
    """The few Supabase calls the script makes, over a list of rows, one page of results at a time."""

    def __init__(self, rows):
        self.rows, self.patch, self.found, self.window = rows, None, rows, slice(None)

    def table(self, name):
        assert name == "chunks"
        return ChunkTable(self.rows)

    def select(self, columns):
        return self

    def update(self, patch):
        self.patch = patch
        return self

    def eq(self, column, value):
        self.found = [row for row in self.found if row[column] == value]
        return self

    def order(self, column):
        self.found = sorted(self.found, key=lambda row: row[column])
        return self

    def range(self, first, last):
        self.window = slice(first, last + 1)
        return self

    def execute(self):
        if self.patch:
            for row in self.found:
                row.update(self.patch)
        return SimpleNamespace(data=self.found[self.window])


CHUNKS = chunk_pages([f"{n}Heading" + " pad" * 500 for n in range(1, 600)])


@pytest.fixture
def rows():
    stored = [{"id": f"c{c['chunk_index']}", "source_id": "sp", "chunk_index": c["chunk_index"],
               "content": c["content"], "pages": None} for c in CHUNKS]
    return stored[::-1] + [{"id": "x", "source_id": "other", "chunk_index": 0, "content": "x", "pages": None}]


def test_writes_every_chunk_of_that_manual_only(rows):
    assert len(CHUNKS) > 500  # more than one read
    add_pages(ChunkTable(rows), "sp", CHUNKS, apply=True)
    assert rows.pop()["pages"] is None
    assert [row["pages"] for row in rows[::-1]] == [c["pages"] for c in CHUNKS]


def test_writes_nothing_without_apply(rows):
    assert "Nothing written yet" in add_pages(ChunkTable(rows), "sp", CHUNKS, apply=False)
    assert all(row["pages"] is None for row in rows)


def test_refuses_a_different_pdf(rows):
    other = [*CHUNKS[:-1], {**CHUNKS[-1], "content": "Another edition"}]
    with pytest.raises(SystemExit, match="Nothing was written"):
        add_pages(ChunkTable(rows), "sp", other, apply=True)
    assert all(row["pages"] is None for row in rows)
