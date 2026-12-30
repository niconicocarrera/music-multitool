import threading
from collections.abc import Iterator

from fastembed import TextEmbedding

# Downloads ~120MB on first run, cached locally after that
_model: TextEmbedding | None = None
_one_at_a_time = threading.Lock()  # each search running at once keeps its own memory, and there is one processor

def get_model() -> TextEmbedding:
    global _model
    if _model is None:
        _model = TextEmbedding("BAAI/bge-small-en-v1.5")
    return _model


def embed(text: str) -> list[float]:
    return next(embed_batches([text]))[0]


def embed_batches(texts: list[str], size: int = 16) -> Iterator[list[list[float]]]:
    """A few at a time, so a long manual can show progress and be stopped."""
    for i in range(0, len(texts), size):
        with _one_at_a_time:
            batch = [v.tolist() for v in get_model().embed(texts[i : i + size])]
        yield batch
