from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from calendar import monthrange

from finance_tracker.repositories import Repository
from finance_tracker.services.setup import resolve_month_income


@dataclass(slots=True)
class SavingsSnapshot:
    income_month: float
    spendings_actual: float
    investments_total: float
    monthly_savings: float
    daily_savings: float
    days_left_including_today: int


def compute_savings(repo: Repository, user_id: int, today: date) -> SavingsSnapshot | None:
    income = resolve_month_income(repo, user_id, today.year, today.month)
    if income is None:
        return None
    rows = repo.month_spend_by_category(user_id, today.year, today.month)
    spendings_actual = 0.0
    investments_total = 0.0
    for row in rows:
        if row["archived"]:
            continue
        spent = float(row["spent"])
        if row["category_type"] == "saving":
            investments_total += spent
        else:
            spendings_actual += spent
    monthly_savings = income - spendings_actual
    days_in_month = monthrange(today.year, today.month)[1]
    days_left = max(1, days_in_month - today.day + 1)
    daily_savings = monthly_savings / days_left
    return SavingsSnapshot(
        income_month=income,
        spendings_actual=spendings_actual,
        investments_total=investments_total,
        monthly_savings=monthly_savings,
        daily_savings=daily_savings,
        days_left_including_today=days_left,
    )
