HIGH_TIER_WEIGHT = 90
USER_TIER_BASE = 50


def score_from_chunks(chunks_with_sources: list[dict]) -> int:
    """
    Weighted average confidence score from retrieved chunks.
    Each chunk carries its source tier and the source's stored confidence_score.
    """
    if not chunks_with_sources:
        return 0
    total = sum(c["confidence_score"] for c in chunks_with_sources)
    return round(total / len(chunks_with_sources))


def tier_base_score(tier: str, stored_score: int | None = None) -> int:
    if tier == "high":
        return stored_score if stored_score is not None else HIGH_TIER_WEIGHT
    return stored_score if stored_score is not None else USER_TIER_BASE


CACHE_THRESHOLD = 75
LOW_CONFIDENCE_THRESHOLD = 55
