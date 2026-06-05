from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from calendar import monthrange

from finance_tracker.repositories import Repository
from finance_tracker.services.setup import resolve_month_income


@dataclass(slots=True)
class SavingsSnapshot:
    income_month: float
    mandatory_effective: float
    optional_actual: float
    monthly_savings: float
    daily_savings: float
    days_left_including_today: int


def compute_savings(repo: Repository, user_id: int, today: date) -> SavingsSnapshot | None:
    income = resolve_month_income(repo, user_id, today.year, today.month)
    if income is None:
        return None
    rows = repo.month_spend_by_category(user_id, today.year, today.month)
    mandatory_effective = 0.0
    optional_actual = 0.0
    for row in rows:
        if row["archived"]:
            continue
        if row["category_type"] == "saving":
            continue
        spent = float(row["spent"])
        planned = float(row["planned_amount"])
        if row["category_type"] == "mandatory":
            mandatory_effective += spent if int(row["tx_count"]) > 0 else planned
        else:
            optional_actual += spent
    monthly_savings = income - mandatory_effective - optional_actual
    days_in_month = monthrange(today.year, today.month)[1]
    days_left = max(1, days_in_month - today.day + 1)
    daily_savings = monthly_savings / days_left
    return SavingsSnapshot(
        income_month=income,
        mandatory_effective=mandatory_effective,
        optional_actual=optional_actual,
        monthly_savings=monthly_savings,
        daily_savings=daily_savings,
        days_left_including_today=days_left,
    )
