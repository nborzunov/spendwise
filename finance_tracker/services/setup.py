from __future__ import annotations

from dataclasses import dataclass
from datetime import date

from finance_tracker.domain import IncomeMode
from finance_tracker.repositories import Repository
from finance_tracker.services.parser import ParsedCategoryLine


@dataclass(slots=True)
class ProfileStatus:
    has_income_for_month: bool
    has_categories: bool
    setup_completed: bool


def ensure_profile_completion(
    repo: Repository,
    user_id: int,
    current_date: date,
) -> ProfileStatus:
    categories = repo.list_categories(user_id, include_archived=False)
    has_categories = len(categories) > 0
    income = resolve_month_income(repo, user_id, current_date.year, current_date.month)
    has_income = income is not None
    setup_completed = has_categories and has_income
    repo.set_setup_completed(user_id, setup_completed)
    return ProfileStatus(
        has_income_for_month=has_income,
        has_categories=has_categories,
        setup_completed=setup_completed,
    )


def resolve_month_income(repo: Repository, user_id: int, year: int, month: int) -> float | None:
    month_income = repo.get_monthly_income(user_id, year, month)
    if month_income is not None:
        return month_income
    setting = repo.get_income_setting(user_id)
    if not setting:
        return None
    if setting["mode"] == IncomeMode.FIXED.value and setting["fixed_amount"] is not None:
        return float(setting["fixed_amount"])
    return None


def save_category_batch(
    repo: Repository,
    user_id: int,
    lines: list[ParsedCategoryLine],
) -> int:
    created = 0
    for entry in lines:
        existing = repo.get_category_by_name(user_id, entry.name)
        if existing:
            repo.update_category(
                int(existing["id"]),
                entry.name,
                entry.planned_amount,
                entry.category_type,
            )
        else:
            repo.add_category(user_id, entry.name, entry.planned_amount, entry.category_type)
            created += 1
    return created
