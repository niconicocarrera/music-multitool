from collections.abc import Iterator

from fastembed import TextEmbedding

# Downloads ~120MB on first run, cached locally after that
_model: TextEmbedding | None = None

def get_model() -> TextEmbedding:
    global _model
    if _model is None:
        _model = TextEmbedding("BAAI/bge-small-en-v1.5")
    return _model


def embed(text: str) -> list[float]:
    model = get_model()
    result = list(model.embed([text]))
    return result[0].tolist()


def embed_batches(texts: list[str], size: int = 16) -> Iterator[list[list[float]]]:
    """A few at a time, so a long manual can show progress and be stopped."""
    model = get_model()
    for i in range(0, len(texts), size):
        yield [v.tolist() for v in model.embed(texts[i : i + size])]
