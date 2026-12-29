import pathlib
import sys
from types import SimpleNamespace

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).parents[1]))


class FakeTable:
    def __init__(self, name, log, rows=()):
        self.name, self.log, self.rows = name, log, list(rows)

    def select(self, columns):
        return self

    def in_(self, column, values):
        self.rows = [row for row in self.rows if row[column] in values]
        return self

    def insert(self, row):
        self.log.append(("insert", self.name, row))
        return self

    def update(self, row):
        self.log.append(("update", self.name, row))
        return self

    def eq(self, column, value):
        return self

    def execute(self):
        return SimpleNamespace(data=self.rows)


class FakeDb:
    """Stands in for the Supabase client: canned RPC rows, and a log of what was called."""

    def __init__(self, chunks=(), cached=()):
        self.rows = {"match_chunks": list(chunks), "match_cache": list(cached)}
        self.stored = [{"id": c["id"], "pages": c.pop("pages")} for c in self.rows["match_chunks"]]
        self.rpcs, self.writes = {}, []

    def rpc(self, name, params):
        self.rpcs[name] = params
        return SimpleNamespace(execute=lambda: SimpleNamespace(data=self.rows[name]))

    def table(self, name):
        return FakeTable(name, self.writes, self.stored if name == "chunks" else ())


@pytest.fixture
def make_db():
    return FakeDb


@pytest.fixture
def make_chunk():
    def make(score=90, source_id="s1", pages=None):
        return {
            "id": f"chunk-{source_id}",
            "pages": pages,
            "source_id": source_id,
            "source_title": "SP-404SX Manual",
            "tier": "high",
            "confidence_score": score,
            "similarity": 0.81234,
            "content": "Hold SHIFT and press pad 7.",
        }

    return make
