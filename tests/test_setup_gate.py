from datetime import date

from finance_tracker.db import db_session, init_db
from finance_tracker.domain import IncomeMode
from finance_tracker.repositories import Repository
from finance_tracker.services.setup import ensure_profile_completion


def test_profile_incomplete_without_income_and_categories(tmp_path) -> None:
    db_path = tmp_path / "gate.db"
    init_db(db_path)
    with db_session(db_path) as conn:
        repo = Repository(conn)
        user_id = repo.upsert_user(telegram_user_id=222, timezone="Europe/Berlin")
        repo.upsert_income_setting(user_id, IncomeMode.MONTHLY_CONFIRMATION, None)
        status = ensure_profile_completion(repo, user_id, date(2026, 5, 10))
        assert status.setup_completed is False
