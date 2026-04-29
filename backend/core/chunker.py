import tiktoken
from pypdf import PdfReader
import io

CHUNK_SIZE = 512
CHUNK_OVERLAP = 64
ENCODING = tiktoken.get_encoding("cl100k_base")


def chunk_text(text: str) -> list[dict]:
    tokens = ENCODING.encode(text)
    chunks = []
    i = 0
    index = 0
    while i < len(tokens):
        chunk_tokens = tokens[i : i + CHUNK_SIZE]
        chunk_text = ENCODING.decode(chunk_tokens)
        chunks.append({"content": chunk_text, "chunk_index": index, "token_count": len(chunk_tokens)})
        i += CHUNK_SIZE - CHUNK_OVERLAP
        index += 1
    return chunks


def extract_pdf_text(file_bytes: bytes) -> str:
    reader = PdfReader(io.BytesIO(file_bytes))
    return "\n".join(page.extract_text() or "" for page in reader.pages)


def chunk_pdf(file_bytes: bytes) -> list[dict]:
    text = extract_pdf_text(file_bytes)
    return chunk_text(text)
