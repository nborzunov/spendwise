from __future__ import annotations

from dataclasses import dataclass
from datetime import date

from finance_tracker.repositories import Repository


@dataclass(slots=True)
class OverspendResult:
    first_crossed: bool
    overspent_amount: float
    planned_amount: float
    spent_amount: float


def evaluate_overspend(
    repo: Repository,
    user_id: int,
    category_id: int,
    year: int,
    month: int,
) -> OverspendResult | None:
    rows = repo.month_spend_by_category(user_id, year, month)
    target = next((row for row in rows if int(row["category_id"]) == category_id), None)
    if not target:
        return None
    if target["category_type"] == "saving":
        return None
    planned = float(target["planned_amount"])
    spent = float(target["spent"])
    overspent = max(0.0, spent - planned)
    crossed = overspent > 0
    already_crossed = repo.get_overspend_state(user_id, category_id, year, month)
    first_crossed = crossed and not already_crossed
    repo.set_overspend_state(user_id, category_id, year, month, crossed)
    return OverspendResult(
        first_crossed=first_crossed,
        overspent_amount=overspent,
        planned_amount=planned,
        spent_amount=spent,
    )


def rebuild_month_overspend_states(repo: Repository, user_id: int, year: int, month: int) -> None:
    rows = repo.month_spend_by_category(user_id, year, month)
    for row in rows:
        if row["category_type"] == "saving":
            continue
        category_id = int(row["category_id"])
        planned = float(row["planned_amount"])
        spent = float(row["spent"])
        repo.set_overspend_state(user_id, category_id, year, month, spent > planned)
