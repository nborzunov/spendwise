from datetime import date

from finance_tracker.db import db_session
from finance_tracker.domain import CategoryType
from finance_tracker.repositories import Repository
from finance_tracker.services.savings import compute_savings


def test_spendings_count_actual_only(seeded_user: tuple) -> None:
    db_path, user_id = seeded_user
    with db_session(db_path) as conn:
        repo = Repository(conn)
        food = repo.get_category_by_name(user_id, "food")
        assert food is not None
        repo.add_transaction(user_id, int(food["id"]), 120, date(2026, 5, 5), "food", "120 food")
        snap = compute_savings(repo, user_id, date(2026, 5, 10))
        assert snap is not None
        # housing is mandatory with planned 700 but no txs — not counted
        assert snap.spendings_actual == 120
        assert snap.investments_total == 0
        assert snap.monthly_savings == 4880


def test_mandatory_actual_counts_when_present(seeded_user: tuple) -> None:
    db_path, user_id = seeded_user
    with db_session(db_path) as conn:
        repo = Repository(conn)
        housing = repo.get_category_by_name(user_id, "housing")
        assert housing is not None
        repo.add_transaction(user_id, int(housing["id"]), 950, date(2026, 5, 2), "rent", "950 rent")
        snap = compute_savings(repo, user_id, date(2026, 5, 10))
        assert snap is not None
        assert snap.spendings_actual == 950
        assert snap.monthly_savings == 4050


def test_investments_sum_saving_categories(seeded_user: tuple) -> None:
    db_path, user_id = seeded_user
    with db_session(db_path) as conn:
        repo = Repository(conn)
        repo.add_category(user_id, "stocks", 500, CategoryType.SAVING)
        repo.add_category(user_id, "etf", 300, CategoryType.SAVING)
        stocks = repo.get_category_by_name(user_id, "stocks")
        etf = repo.get_category_by_name(user_id, "etf")
        food = repo.get_category_by_name(user_id, "food")
        assert stocks is not None and etf is not None and food is not None
        repo.add_transaction(user_id, int(stocks["id"]), 200, date(2026, 5, 3), "buy", "200 stocks")
        repo.add_transaction(user_id, int(etf["id"]), 150, date(2026, 5, 4), "buy", "150 etf")
        repo.add_transaction(user_id, int(food["id"]), 80, date(2026, 5, 5), "food", "80 food")
        snap = compute_savings(repo, user_id, date(2026, 5, 10))
        assert snap is not None
        assert snap.spendings_actual == 80
        assert snap.investments_total == 350
        assert snap.monthly_savings == 4920
