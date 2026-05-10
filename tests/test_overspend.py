from datetime import date

from finance_tracker.db import db_session
from finance_tracker.repositories import Repository
from finance_tracker.services.overspend import evaluate_overspend, rebuild_month_overspend_states


def test_first_crossing_only_once(seeded_user: tuple) -> None:
    db_path, user_id = seeded_user
    with db_session(db_path) as conn:
        repo = Repository(conn)
        food = repo.get_category_by_name(user_id, "food")
        assert food is not None
        food_id = int(food["id"])
        repo.add_transaction(user_id, food_id, 200, date(2026, 5, 1), "food", "200 food")
        first = evaluate_overspend(repo, user_id, food_id, 2026, 5)
        assert first is not None
        assert not first.first_crossed
        repo.add_transaction(user_id, food_id, 150, date(2026, 5, 2), "food", "150 food")
        second = evaluate_overspend(repo, user_id, food_id, 2026, 5)
        assert second is not None
        assert second.first_crossed
        third = evaluate_overspend(repo, user_id, food_id, 2026, 5)
        assert third is not None
        assert not third.first_crossed


def test_rebuild_clears_when_spend_under_limit(seeded_user: tuple) -> None:
    db_path, user_id = seeded_user
    with db_session(db_path) as conn:
        repo = Repository(conn)
        food = repo.get_category_by_name(user_id, "food")
        assert food is not None
        food_id = int(food["id"])
        tx_id = repo.add_transaction(user_id, food_id, 350, date(2026, 5, 1), "food", "350 food")
        crossed = evaluate_overspend(repo, user_id, food_id, 2026, 5)
        assert crossed and crossed.first_crossed
        repo.update_transaction(
            user_id,
            tx_id,
            food_id,
            100,
            date(2026, 5, 1),
            "food",
            "100 food",
        )
        rebuild_month_overspend_states(repo, user_id, 2026, 5)
        assert repo.get_overspend_state(user_id, food_id, 2026, 5) is False
