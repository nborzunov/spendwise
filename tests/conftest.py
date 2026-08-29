import os

import pytest

from finance_tracker.db import db_session, init_db
from finance_tracker.domain import CategoryType, IncomeMode
from finance_tracker.repositories import Repository


_TABLES_TO_TRUNCATE = (
    "import_lines",
    "import_batches",
    "statement_read_events",
    "overspend_states",
    "category_aliases",
    "transactions",
    "categories",
    "monthly_incomes",
    "income_settings",
    "users",
)


def _require_test_database_url() -> str:
    url = os.environ.get("TEST_DATABASE_URL")
    if not url:
        pytest.skip("TEST_DATABASE_URL is not set; skipping DB-backed tests")
    return url


@pytest.fixture()
def db_path() -> str:
    url = _require_test_database_url()
    init_db(url)
    with db_session(url) as conn:
        conn.execute(
            f"TRUNCATE TABLE {', '.join(_TABLES_TO_TRUNCATE)} RESTART IDENTITY CASCADE"
        )
    return url


@pytest.fixture()
def seeded_user(db_path: str) -> tuple[str, int]:
    with db_session(db_path) as conn:
        repo = Repository(conn)
        user_id = repo.upsert_user(telegram_user_id=1001, timezone="Europe/Berlin")
        repo.upsert_income_setting(user_id, IncomeMode.FIXED, 5000)
        repo.upsert_monthly_income(user_id, 2026, 5, 5000)
        repo.add_category(user_id, "housing", 700, CategoryType.MANDATORY)
        repo.add_category(user_id, "food", 300, CategoryType.OPTIONAL)
        repo.add_category(user_id, "clothes", 300, CategoryType.OPTIONAL)
    return db_path, user_id
