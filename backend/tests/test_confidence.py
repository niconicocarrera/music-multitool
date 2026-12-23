from core.confidence import HIGH_TIER_WEIGHT, USER_TIER_BASE, score_from_chunks, tier_base_score


def test_no_chunks_scores_zero():
    assert score_from_chunks([]) == 0


def test_score_is_the_rounded_average_of_source_scores():
    assert score_from_chunks([{"confidence_score": s} for s in (90, 90, 50)]) == 77


def test_tier_defaults_and_stored_score():
    assert tier_base_score("high") == HIGH_TIER_WEIGHT
    assert tier_base_score("user") == USER_TIER_BASE
    assert tier_base_score("user", 0) == 0
