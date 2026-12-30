"""Reads the text of a PDF in a process of its own.

A small hostile file can unpack to gigabytes or never finish, and pypdf 4.3.1 has published holes of both
kinds. Here it can only stop itself: the process has a limit on memory and time, and is given none of the
server's keys. It also keeps a long manual from slowing down everyone else.
"""

import io
import json
import subprocess
import sys
import zlib
from pathlib import Path

MEMORY = 500_000_000  # the SP-404SX manual, 70 MB, needs 390 MB. Linux enforces this, macOS does not
ONE_STREAM = 50_000_000  # the most one part of the file may unpack to
SECONDS = 240


def extract_pdf_pages(file_bytes: bytes) -> list[str]:
    done = subprocess.run(
        [sys.executable, "-m", "core.read_pdf"],
        input=file_bytes,
        capture_output=True,
        timeout=SECONDS,
        cwd=Path(__file__).parents[1],
        env={"PYTHONDONTWRITEBYTECODE": "1"},
    )
    if done.returncode:
        raise ValueError(f"The PDF reader stopped: {done.stderr.decode(errors='replace').strip()[-300:]}")
    return json.loads(done.stdout)


def _read(file_bytes: bytes) -> list[str]:
    from pypdf import PdfReader, filters

    unpack = filters.decompress

    def unpack_a_little(data: bytes) -> bytes:
        try:
            part = zlib.decompressobj()
            text = part.decompress(data, ONE_STREAM)
        except zlib.error:
            return unpack(data)  # pypdf's own way with damaged data
        if part.unconsumed_tail:
            raise SystemExit("one part of the file unpacks to more than 50 MB")
        return text

    filters.decompress = unpack_a_little
    # Postgres cannot store a NUL, and some PDFs have them.
    return [(page.extract_text() or "").replace("\x00", "") for page in PdfReader(io.BytesIO(file_bytes)).pages]


if __name__ == "__main__":
    if sys.platform == "linux":
        import resource

        resource.setrlimit(resource.RLIMIT_DATA, (MEMORY, MEMORY))
        resource.setrlimit(resource.RLIMIT_CPU, (SECONDS, SECONDS))
    print(json.dumps(_read(sys.stdin.buffer.read())))
