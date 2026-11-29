import re
import math
from typing import Any, Optional, TypeVar

TOKEN_PATTERN = re.compile(r"\w+")
RANKING_TRACE_LIMIT = 50

T = TypeVar("T")


def cosine_similarity(left_vector: list[float], right_vector: list[float]) -> float:
    dot_product = sum(
        current_number_left * current_number_right 
        for current_number_left, current_number_right
        in zip(left_vector, right_vector)
    )
    normalized_left_vector = math.sqrt(
        sum(current_number * current_number for current_number in left_vector)
    )
    normalized_right_vector = math.sqrt(
        sum(current_number * current_number for current_number in right_vector)
    )
    if normalized_left_vector == 0.0 or normalized_right_vector == 0.0:
        return 0.0
    return dot_product / (normalized_left_vector * normalized_right_vector)


def tokenize(text: str) -> list[str]:
    return TOKEN_PATTERN.findall(text.lower())


def reciprocal_rank_scores(rankings: list[list[T]], rank_constant: int = 60) -> list[tuple[T, float]]:
    scores: dict[int, float] = {}
    items: dict[int, T] = {}

    for current_ranking in rankings:
        for position, current_item in enumerate(current_ranking, start = 1):
            key = id(current_item)
            items[key] = current_item
            scores[key] = scores.get(key, 0.0) + 1.0 / (rank_constant + position)

    return [(items[current_key], scores[current_key]) for current_key in sorted(scores, key = scores.get, reverse = True)]


def reciprocal_rank_fusion(rankings: list[list[T]], rank_constant: int = 60) -> list[T]:
    return [current_item for current_item, _ in reciprocal_rank_scores(rankings, rank_constant)]


def relative_score_fusion(rankings: list[list[tuple[T, float]]], weights: list[float]) -> list[tuple[T, float]]:
    scores: dict[int, float] = {}
    items: dict[int, T] = {}

    for current_ranking, current_weight in zip(rankings, weights):
        if not current_ranking:
            continue
        values = [current_score for _, current_score in current_ranking]
        low, high = min(values), max(values)
        for current_item, current_score in current_ranking:
            key = id(current_item)
            items[key] = current_item
            normalised = (current_score - low) / (high - low) if high > low else 1.0
            scores[key] = scores.get(key, 0.0) + current_weight * normalised

    return [(items[current_key], scores[current_key]) for current_key in sorted(scores, key = scores.get, reverse = True)]


def describe_entry(entry: Any, score: Optional[float] = None, **extra: Any) -> dict[str, Any]:
    metadata = entry.metadata
    described: dict[str, Any] = {
        "id": entry.message.id,
        "title": entry.message.name,
        "chunk": metadata.source.chunk_index if metadata is not None else None
    }
    if score is not None:
        described["score"] = round(score, 4)
    return {**described, **extra}
