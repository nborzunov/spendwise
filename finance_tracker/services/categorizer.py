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


def pick_category(repo, user_id: int, description: str, categorizer: SimpleCategorizer | None = None):
    alias_match = repo.find_category_by_alias(user_id, description)
    if alias_match:
        return alias_match
    description_lower = description.lower()
    categories = repo.list_categories(user_id, include_archived=False)
    named_match = next((c for c in categories if str(c["name"]).lower() in description_lower), None)
    if named_match:
        return named_match
    candidates = [(int(row["id"]), str(row["name"])) for row in categories]
    if not candidates:
        return None
    engine = categorizer or SimpleCategorizer()
    picked = engine.classify(description, candidates)
    if not picked or picked.score < 0.34:
        return None
    return repo.get_category_by_id(user_id, picked.category_id)
