"""Add page numbers to a manual that is already in the library, from its PDF.

Nothing is uploaded or embedded again. The PDF is chunked here and compared with the stored chunks. If
any chunk differs, it is not the file that was uploaded, and nothing is written.

  cd backend
  python -m scripts.add_pages SOURCE_ID manual.pdf            # compare only
  python -m scripts.add_pages SOURCE_ID manual.pdf --apply    # write the page numbers
"""

import argparse
import pathlib

from core.chunker import chunk_pdf
from db.client import get_db

READ_SIZE = 500  # Supabase returns at most 1000 rows per request


def stored_chunks(db, source_id: str) -> list[dict]:
    rows = []
    while True:
        query = db.table("chunks").select("id, chunk_index, content").eq("source_id", source_id)
        page = query.order("chunk_index").range(len(rows), len(rows) + READ_SIZE - 1).execute().data
        rows += page
        if len(page) < READ_SIZE:
            return rows


def add_pages(db, source_id: str, chunks: list[dict], apply: bool) -> str:
    stored = stored_chunks(db, source_id)
    if not stored:
        raise SystemExit(f"No chunks are stored for source {source_id}.")
    if [(c["chunk_index"], c["content"]) for c in stored] != [(c["chunk_index"], c["content"]) for c in chunks]:
        raise SystemExit(
            f"This PDF does not match the stored manual ({len(chunks)} chunks here, {len(stored)} stored). "
            "Nothing was written."
        )
    unnumbered = sum(page["printed"] is None for chunk in chunks for page in chunk["pages"])
    found = f"{len(chunks)} chunks match. {unnumbered} page marks have no printed number and will show the PDF page."
    if not apply:
        return f"{found} Nothing written yet: run again with --apply."
    for row, chunk in zip(stored, chunks):
        db.table("chunks").update({"pages": chunk["pages"]}).eq("id", row["id"]).execute()
    return f"{found} Page numbers written."


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("source_id")
    parser.add_argument("pdf", type=pathlib.Path)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    print(add_pages(get_db(), args.source_id, chunk_pdf(args.pdf.read_bytes()), args.apply))


if __name__ == "__main__":
    main()
