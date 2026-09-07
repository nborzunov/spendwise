from __future__ import annotations

import json
import os
import sys
from typing import Any

from finance_tracker.db import db_session
from finance_tracker.domain import CategoryType, IncomeMode
from finance_tracker.repositories import Repository

SAVING = CategoryType.SAVING.value


def dump_operator_books(repo: Repository, user_id: int) -> dict[str, Any]:
    categories = repo.list_categories(user_id, include_archived=True)
    expense_categories: list[dict[str, Any]] = []
    investment_categories: list[dict[str, Any]] = []
    for category in categories:
        if category["category_type"] == SAVING:
            investment_categories.append(
                {"name": category["name"], "defaultTarget": float(category["planned_amount"])}
            )
        else:
            expense_categories.append(
                {"name": category["name"], "defaultLimit": float(category["planned_amount"])}
            )

    expenses: list[dict[str, Any]] = []
    investments: list[dict[str, Any]] = []
    rows = repo.conn.execute(
        """
        SELECT t.amount, t.tx_date, t.description, c.name AS category_name, c.category_type
        FROM transactions t
        JOIN categories c ON c.id = t.category_id
        WHERE t.user_id = ?
        ORDER BY t.id ASC
        """,
        (user_id,),
    ).fetchall()
    for row in rows:
        item = {
            "categoryName": row["category_name"],
            "amount": float(row["amount"]),
            "date": _as_date(row["tx_date"]),
            "description": row["description"],
        }
        if row["category_type"] == SAVING:
            investments.append(item)
        else:
            expenses.append(item)

    incomes: list[dict[str, Any]] = []
    for row in repo.conn.execute(
        """
        SELECT year, month, amount
        FROM monthly_incomes
        WHERE user_id = ?
        ORDER BY year ASC, month ASC
        """,
        (user_id,),
    ).fetchall():
        incomes.append(
            {
                "amount": float(row["amount"]),
                "date": f"{int(row['year']):04d}-{int(row['month']):02d}-01",
                "description": "income",
            }
        )

    setting = repo.get_income_setting(user_id)
    recurrent = None
    if (
        setting
        and setting["mode"] == IncomeMode.FIXED.value
        and setting["fixed_amount"] is not None
    ):
        recurrent = {"amount": float(setting["fixed_amount"]), "description": "income"}

    return {
        "expenseCategories": expense_categories,
        "investmentCategories": investment_categories,
        "expenses": expenses,
        "investments": investments,
        "incomes": incomes,
        "recurrentIncome": recurrent,
    }


def _as_date(value: Any) -> str:
    if hasattr(value, "isoformat"):
        return str(value.isoformat())[:10]
    return str(value)[:10]


def main() -> None:
    from dotenv import load_dotenv

    load_dotenv()
    url = os.getenv("DATABASE_URL") or os.getenv("DB_CONNECTION_STRING") or ""
    if not url:
        raise SystemExit("DATABASE_URL is required")
    telegram_id = os.getenv("OPERATOR_TELEGRAM_USER_ID", "").strip()
    with db_session(url) as conn:
        repo = Repository(conn)
        if telegram_id:
            user = repo.get_user(int(telegram_id))
        else:
            users = repo.list_users()
            if len(users) != 1:
                raise SystemExit("set OPERATOR_TELEGRAM_USER_ID to pick the operator")
            user = users[0]
        if not user:
            raise SystemExit("operator user not found")
        json.dump(dump_operator_books(repo, int(user["id"])), sys.stdout, indent=2)
        sys.stdout.write("\n")


if __name__ == "__main__":
    main()
