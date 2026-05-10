from datetime import date

from finance_tracker.db import db_session
from finance_tracker.repositories import Repository
from finance_tracker.services.savings import compute_savings


def test_mandatory_uses_planned_if_no_tx(seeded_user: tuple) -> None:
    db_path, user_id = seeded_user
    with db_session(db_path) as conn:
        repo = Repository(conn)
        food = repo.get_category_by_name(user_id, "food")
        assert food is not None
        repo.add_transaction(user_id, int(food["id"]), 120, date(2026, 5, 5), "food", "120 food")
        snap = compute_savings(repo, user_id, date(2026, 5, 10))
        assert snap is not None
        assert snap.mandatory_effective == 700
        assert snap.optional_actual == 120
        assert snap.monthly_savings == 4180


def test_mandatory_uses_actual_if_exists(seeded_user: tuple) -> None:
    db_path, user_id = seeded_user
    with db_session(db_path) as conn:
        repo = Repository(conn)
        housing = repo.get_category_by_name(user_id, "housing")
        assert housing is not None
        repo.add_transaction(user_id, int(housing["id"]), 950, date(2026, 5, 2), "rent", "950 rent")
        snap = compute_savings(repo, user_id, date(2026, 5, 10))
        assert snap is not None
        assert snap.mandatory_effective == 950
