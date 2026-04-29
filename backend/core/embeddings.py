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


def embed_batch(texts: list[str]) -> list[list[float]]:
    model = get_model()
    return [v.tolist() for v in model.embed(texts)]
