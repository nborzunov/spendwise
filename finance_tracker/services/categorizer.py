from __future__ import annotations

from dataclasses import dataclass


@dataclass(slots=True)
class CategoryCandidate:
    category_id: int
    category_name: str
    score: float


class SimpleCategorizer:
    def classify(
        self,
        description: str,
        categories: list[tuple[int, str]],
    ) -> CategoryCandidate | None:
        description_words = set(description.lower().split())
        description_lower = description.lower()
        best: CategoryCandidate | None = None
        for category_id, category_name in categories:
            category_name_lower = category_name.lower()
            name_words = set(category_name_lower.split())
            overlap = len(description_words.intersection(name_words))
            score = overlap / max(1, len(name_words))
            if category_name_lower in description_lower:
                score = max(score, 0.85)
            if not best or score > best.score:
                best = CategoryCandidate(category_id, category_name, score)
        return best
