"""A hostile PDF may only stop its own reader, never the server."""

import subprocess
import sys
import zlib

import pytest

from core import read_pdf


def pdf(stream: bytes) -> bytes:
    parts = [
        b"<</Type/Catalog/Pages 2 0 R>>",
        b"<</Type/Pages/Kids[3 0 R]/Count 1>>",
        b"<</Type/Page/Parent 2 0 R/Resources<</Font<</F<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>>>>>/Contents 4 0 R>>",
        b"<</Filter/FlateDecode/Length %d>>stream\n%s\nendstream" % (len(stream), stream),
    ]
    out, starts = b"%PDF-1.4\n", []
    for number, part in enumerate(parts, 1):
        starts.append(len(out))
        out += b"%d 0 obj\n%s\nendobj\n" % (number, part)
    table = b"".join(b"%010d 00000 n \n" % start for start in starts)
    return out + b"xref\n0 5\n0000000000 65535 f \n" + table + b"trailer<</Size 5/Root 1 0 R>>\nstartxref\n%d\n%%%%EOF" % len(out)


def test_text_comes_back_page_by_page():
    assert read_pdf.extract_pdf_pages(pdf(zlib.compress(b"BT /F 12 Tf (Hold SHIFT) Tj ET"))) == ["Hold SHIFT"]


def test_a_small_file_that_unpacks_to_a_huge_one_is_refused():
    bomb = pdf(zlib.compress(b"0" * 60_000_000, 9))
    assert len(bomb) < 100_000
    with pytest.raises(ValueError, match="more than 50 MB"):
        read_pdf.extract_pdf_pages(bomb)


def test_a_reader_that_never_finishes_is_stopped(monkeypatch):
    monkeypatch.setattr(read_pdf, "SECONDS", 0.01)
    with pytest.raises(subprocess.TimeoutExpired):
        read_pdf.extract_pdf_pages(pdf(zlib.compress(b"")))


def test_the_reader_is_not_given_the_servers_keys(monkeypatch):
    monkeypatch.setenv("SUPABASE_SERVICE_KEY", "secret")
    seen = {}
    monkeypatch.setattr(read_pdf.subprocess, "run", lambda *a, **k: seen.update(k) or subprocess.CompletedProcess(a, 0, b"[]", b""))
    read_pdf.extract_pdf_pages(b"")
    assert seen["env"] == {"PYTHONDONTWRITEBYTECODE": "1"}


@pytest.mark.skipif(sys.platform != "linux", reason="only Linux, which the server runs on, enforces the limit")
def test_a_file_whose_parts_add_up_to_too_much_stops_the_reader():
    # Each part is just under the limit for one part. Only the limit on memory stops all of them together.
    bomb = pdf(zlib.compress(b" " * 49_000_000, 9)).replace(b"/Contents 4 0 R", b"/Contents[" + b"4 0 R " * 14 + b"]")
    assert len(bomb) < 100_000
    with pytest.raises(ValueError, match="MemoryError"):
        read_pdf.extract_pdf_pages(bomb)
