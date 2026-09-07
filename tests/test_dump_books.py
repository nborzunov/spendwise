from datetime import date

from finance_tracker.db import db_session
from finance_tracker.domain import CategoryType, IncomeMode
from finance_tracker.dump_books import dump_operator_books
from finance_tracker.repositories import Repository


def test_dump_maps_bot_rows_to_operator_books(db_path: str) -> None:
    with db_session(db_path) as conn:
        repo = Repository(conn)
        user_id = repo.upsert_user(telegram_user_id=42, timezone="Europe/Berlin")
        repo.upsert_income_setting(user_id, IncomeMode.FIXED, 5000)
        repo.upsert_monthly_income(user_id, 2026, 5, 5000)
        food = repo.add_category(user_id, "food", 300, CategoryType.OPTIONAL)
        housing = repo.add_category(user_id, "housing", 700, CategoryType.MANDATORY)
        stocks = repo.add_category(user_id, "stocks", 500, CategoryType.SAVING)
        repo.add_transaction(user_id, food, 80, date(2026, 9, 5), "lidl", "80 food")
        repo.add_transaction(user_id, stocks, 200, date(2026, 9, 3), "buy", "200 stocks")
        books = dump_operator_books(repo, user_id)

    assert books == {
        "expenseCategories": [
            {"name": "food", "defaultLimit": 300},
            {"name": "housing", "defaultLimit": 700},
        ],
        "investmentCategories": [{"name": "stocks", "defaultTarget": 500}],
        "expenses": [
            {"categoryName": "food", "amount": 80, "date": "2026-09-05", "description": "lidl"},
        ],
        "investments": [
            {
                "categoryName": "stocks",
                "amount": 200,
                "date": "2026-09-03",
                "description": "buy",
            },
        ],
        "incomes": [{"amount": 5000, "date": "2026-05-01", "description": "income"}],
        "recurrentIncome": {"amount": 5000, "description": "income"},
    }
