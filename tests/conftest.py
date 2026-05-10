from pathlib import Path

import pytest

from finance_tracker.db import db_session, init_db
from finance_tracker.domain import CategoryType, IncomeMode
from finance_tracker.repositories import Repository


@pytest.fixture()
def db_path(tmp_path: Path) -> Path:
    path = tmp_path / "test.db"
    init_db(path)
    return path


@pytest.fixture()
def seeded_user(db_path: Path) -> tuple[Path, int]:
    with db_session(db_path) as conn:
        repo = Repository(conn)
        user_id = repo.upsert_user(telegram_user_id=1001, timezone="Europe/Berlin")
        repo.upsert_income_setting(user_id, IncomeMode.FIXED, 5000)
        repo.upsert_monthly_income(user_id, 2026, 5, 5000)
        repo.add_category(user_id, "housing", 700, CategoryType.MANDATORY)
        repo.add_category(user_id, "food", 300, CategoryType.OPTIONAL)
        repo.add_category(user_id, "clothes", 300, CategoryType.OPTIONAL)
    return db_path, user_id
