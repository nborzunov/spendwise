from __future__ import annotations

from datetime import date
from typing import Any

from finance_tracker.db import PostgresConnectionAdapter
from finance_tracker.domain import CategoryType, IncomeMode


class Repository:
    def __init__(self, conn: PostgresConnectionAdapter) -> None:
        self.conn = conn

    def upsert_user(self, telegram_user_id: int, timezone: str | None) -> int:
        self.conn.execute(
            """
            INSERT INTO users (telegram_user_id, timezone)
            VALUES (?, ?)
            ON CONFLICT(telegram_user_id) DO UPDATE SET
              timezone = COALESCE(excluded.timezone, users.timezone),
              updated_at = CURRENT_TIMESTAMP
            """,
            (telegram_user_id, timezone),
        )
        row = self.conn.execute(
            "SELECT id FROM users WHERE telegram_user_id = ?", (telegram_user_id,)
        ).fetchone()
        return int(row["id"])

    def get_user(self, telegram_user_id: int) -> dict[str, Any] | None:
        return self.conn.execute(
            "SELECT * FROM users WHERE telegram_user_id = ?", (telegram_user_id,)
        ).fetchone()

    def get_user_by_id(self, user_id: int) -> dict[str, Any] | None:
        return self.conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()

    def list_users(self) -> list[dict[str, Any]]:
        return self.conn.execute("SELECT * FROM users").fetchall()

    def delete_user(self, user_id: int) -> None:
        self.conn.execute("DELETE FROM users WHERE id = ?", (user_id,))

    def set_setup_completed(self, user_id: int, completed: bool) -> None:
        self.conn.execute(
            "UPDATE users SET setup_completed = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
            (completed, user_id),
        )

    def set_onboarding_stage(self, user_id: int, stage: str) -> None:
        self.conn.execute(
            "UPDATE users SET onboarding_stage = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
            (stage, user_id),
        )

    def set_weekly_report_day(self, user_id: int, weekday: int) -> None:
        self.conn.execute(
            "UPDATE users SET weekly_report_day = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
            (weekday, user_id),
        )

    def set_currency(self, user_id: int, currency: str) -> None:
        self.conn.execute(
            "UPDATE users SET currency = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
            (currency.upper(), user_id),
        )

    def set_report_time(self, user_id: int, hour: int, minute: int) -> None:
        self.conn.execute(
            """
            UPDATE users
            SET report_hour = ?, report_minute = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
            """,
            (hour, minute, user_id),
        )

    def upsert_income_setting(
        self, user_id: int, mode: IncomeMode, fixed_amount: float | None
    ) -> None:
        self.conn.execute(
            """
            INSERT INTO income_settings (user_id, mode, fixed_amount)
            VALUES (?, ?, ?)
            ON CONFLICT(user_id) DO UPDATE SET
              mode = excluded.mode,
              fixed_amount = excluded.fixed_amount,
              updated_at = CURRENT_TIMESTAMP
            """,
            (user_id, mode.value, fixed_amount),
        )

    def get_income_setting(self, user_id: int) -> dict[str, Any] | None:
        return self.conn.execute(
            "SELECT * FROM income_settings WHERE user_id = ?", (user_id,)
        ).fetchone()

    def upsert_monthly_income(self, user_id: int, year: int, month: int, amount: float) -> None:
        self.conn.execute(
            """
            INSERT INTO monthly_incomes (user_id, year, month, amount)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(user_id, year, month) DO UPDATE SET
              amount = excluded.amount,
              updated_at = CURRENT_TIMESTAMP
            """,
            (user_id, year, month, amount),
        )

    def get_monthly_income(self, user_id: int, year: int, month: int) -> float | None:
        row = self.conn.execute(
            "SELECT amount FROM monthly_incomes WHERE user_id = ? AND year = ? AND month = ?",
            (user_id, year, month),
        ).fetchone()
        return float(row["amount"]) if row else None

    def add_category(
        self,
        user_id: int,
        name: str,
        planned_amount: float,
        category_type: CategoryType,
    ) -> int:
        normalized_name = " ".join(name.strip().split())
        row = self.conn.execute(
            """
            INSERT INTO categories (user_id, name, planned_amount, category_type)
            VALUES (?, ?, ?, ?)
            RETURNING id
            """,
            (user_id, normalized_name, planned_amount, category_type.value),
        ).fetchone()
        return int(row["id"])

    def update_category(
        self,
        category_id: int,
        name: str,
        planned_amount: float,
        category_type: CategoryType,
    ) -> None:
        normalized_name = " ".join(name.strip().split())
        self.conn.execute(
            """
            UPDATE categories
            SET name = ?, planned_amount = ?, category_type = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
            """,
            (normalized_name, planned_amount, category_type.value, category_id),
        )

    def get_category_by_name(self, user_id: int, name: str) -> dict[str, Any] | None:
        return self.conn.execute(
            """
            SELECT * FROM categories
            WHERE user_id = ? AND LOWER(name) = LOWER(?) AND archived = FALSE
            """,
            (user_id, name.strip()),
        ).fetchone()

    def get_category_by_id(self, user_id: int, category_id: int) -> dict[str, Any] | None:
        return self.conn.execute(
            "SELECT * FROM categories WHERE id = ? AND user_id = ?",
            (category_id, user_id),
        ).fetchone()

    def list_categories(self, user_id: int, include_archived: bool = False) -> list[dict[str, Any]]:
        if include_archived:
            return self.conn.execute(
                """
                SELECT * FROM categories WHERE user_id = ?
                ORDER BY created_at ASC, id ASC
                """,
                (user_id,),
            ).fetchall()
        return self.conn.execute(
            """
            SELECT * FROM categories WHERE user_id = ? AND archived = FALSE
            ORDER BY created_at ASC, id ASC
            """,
            (user_id,),
        ).fetchall()

    def list_categories_by_popularity(
        self, user_id: int, since: date, include_archived: bool = False
    ) -> list[dict[str, Any]]:
        archived_clause = "" if include_archived else "AND c.archived = FALSE"
        return self.conn.execute(
            f"""
            SELECT c.*, COALESCE(COUNT(t.id), 0) AS tx_count
            FROM categories c
            LEFT JOIN transactions t
              ON t.category_id = c.id
             AND t.user_id = c.user_id
             AND t.tx_date >= ?
            WHERE c.user_id = ? {archived_clause}
            GROUP BY c.id, c.user_id, c.name, c.planned_amount, c.category_type,
                     c.archived, c.created_at, c.updated_at
            ORDER BY tx_count DESC, c.created_at ASC, c.id ASC
            """,
            (since.isoformat(), user_id),
        ).fetchall()

    def archive_category(self, user_id: int, category_id: int, archived: bool) -> None:
        self.conn.execute(
            """
            UPDATE categories
            SET archived = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ? AND user_id = ?
            """,
            (archived, category_id, user_id),
        )

    def add_alias(self, category_id: int, alias: str) -> None:
        self.conn.execute(
            "INSERT OR IGNORE INTO category_aliases (category_id, alias) VALUES (?, ?)",
            (category_id, alias.strip().lower()),
        )

    def find_category_by_alias(self, user_id: int, alias: str) -> dict[str, Any] | None:
        return self.conn.execute(
            """
            SELECT c.*
            FROM categories c
            JOIN category_aliases a ON a.category_id = c.id
            WHERE c.user_id = ? AND c.archived = FALSE AND a.alias = ?
            LIMIT 1
            """,
            (user_id, alias.strip().lower()),
        ).fetchone()

    def add_transaction(
        self,
        user_id: int,
        category_id: int,
        amount: float,
        tx_date: date,
        description: str,
        raw_text: str,
        bank_tx_id: str | None = None,
    ) -> int:
        row = self.conn.execute(
            """
            INSERT INTO transactions
                (user_id, category_id, amount, tx_date, description, raw_text, bank_tx_id)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            RETURNING id
            """,
            (user_id, category_id, amount, tx_date.isoformat(), description, raw_text, bank_tx_id),
        ).fetchone()
        return int(row["id"])

    def update_transaction(
        self,
        user_id: int,
        transaction_id: int,
        category_id: int,
        amount: float,
        tx_date: date,
        description: str,
        raw_text: str,
    ) -> None:
        self.conn.execute(
            """
            UPDATE transactions
            SET category_id = ?, amount = ?, tx_date = ?, description = ?, raw_text = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ? AND user_id = ?
            """,
            (category_id, amount, tx_date.isoformat(), description, raw_text, transaction_id, user_id),
        )

    def get_transaction(self, user_id: int, transaction_id: int) -> dict[str, Any] | None:
        return self.conn.execute(
            "SELECT * FROM transactions WHERE id = ? AND user_id = ?",
            (transaction_id, user_id),
        ).fetchone()

    def list_month_transactions(self, user_id: int, year: int, month: int) -> list[dict[str, Any]]:
        start = f"{year:04d}-{month:02d}-01"
        end_month = month + 1
        end_year = year
        if end_month == 13:
            end_month = 1
            end_year += 1
        end = f"{end_year:04d}-{end_month:02d}-01"
        return self.conn.execute(
            """
            SELECT t.*, c.name AS category_name
            FROM transactions t
            JOIN categories c ON c.id = t.category_id
            WHERE t.user_id = ? AND t.tx_date >= ? AND t.tx_date < ?
            ORDER BY t.tx_date DESC, t.id DESC
            """,
            (user_id, start, end),
        ).fetchall()

    def period_spend_by_category(
        self, user_id: int, start_date: date, end_date_exclusive: date
    ) -> list[dict[str, Any]]:
        return self.conn.execute(
            """
            SELECT c.id AS category_id, c.name, c.category_type, c.planned_amount, c.archived,
                   COALESCE(SUM(t.amount), 0) AS spent,
                   COUNT(t.id) AS tx_count
            FROM categories c
            LEFT JOIN transactions t
              ON t.category_id = c.id
             AND t.user_id = c.user_id
             AND t.tx_date >= ?
             AND t.tx_date < ?
            WHERE c.user_id = ?
            GROUP BY c.id, c.name, c.category_type, c.planned_amount, c.archived
            ORDER BY c.created_at ASC, c.id ASC
            """,
            (start_date.isoformat(), end_date_exclusive.isoformat(), user_id),
        ).fetchall()

    def list_transaction_months(self, user_id: int) -> list[tuple[int, int]]:
        rows = self.conn.execute(
            """
            SELECT DISTINCT EXTRACT(YEAR FROM tx_date)::int AS year,
                            EXTRACT(MONTH FROM tx_date)::int AS month
            FROM transactions
            WHERE user_id = ?
            ORDER BY year DESC, month DESC
            """,
            (user_id,),
        ).fetchall()
        return [(int(r["year"]), int(r["month"])) for r in rows]

    def month_spend_by_category(self, user_id: int, year: int, month: int) -> list[dict[str, Any]]:
        start = date(year, month, 1)
        end_month = month + 1
        end_year = year
        if end_month == 13:
            end_month = 1
            end_year += 1
        end = date(end_year, end_month, 1)
        return self.period_spend_by_category(user_id, start, end)

    def set_overspend_state(
        self, user_id: int, category_id: int, year: int, month: int, crossed_once: bool
    ) -> None:
        self.conn.execute(
            """
            INSERT INTO overspend_states (user_id, category_id, year, month, crossed_once)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(user_id, category_id, year, month) DO UPDATE SET
              crossed_once = excluded.crossed_once,
              updated_at = CURRENT_TIMESTAMP
            """,
            (user_id, category_id, year, month, crossed_once),
        )

    def get_overspend_state(
        self, user_id: int, category_id: int, year: int, month: int
    ) -> bool:
        row = self.conn.execute(
            """
            SELECT crossed_once FROM overspend_states
            WHERE user_id = ? AND category_id = ? AND year = ? AND month = ?
            """,
            (user_id, category_id, year, month),
        ).fetchone()
        return bool(row["crossed_once"]) if row else False

    def find_transaction_by_bank_tx_id(self, user_id: int, bank_tx_id: str) -> dict[str, Any] | None:
        return self.conn.execute(
            """
            SELECT * FROM transactions
            WHERE user_id = ? AND bank_tx_id = ?
            ORDER BY id ASC
            LIMIT 1
            """,
            (user_id, bank_tx_id),
        ).fetchone()

    def find_possible_matches(
        self,
        user_id: int,
        tx_date: date,
        amount: float,
        *,
        exclude_ids: tuple[int, ...] = (),
        date_slop_days: int = 1,
        amount_slop: float = 1.0,
    ) -> list[dict[str, Any]]:
        start = date.fromordinal(tx_date.toordinal() - date_slop_days)
        end = date.fromordinal(tx_date.toordinal() + date_slop_days)
        query = """
            SELECT * FROM transactions
            WHERE user_id = ?
              AND tx_date >= ?
              AND tx_date <= ?
              AND ABS(amount - ?) <= ?
        """
        params: list[Any] = [user_id, start.isoformat(), end.isoformat(), amount, amount_slop]
        if exclude_ids:
            placeholders = ", ".join("?" for _ in exclude_ids)
            query += f" AND id NOT IN ({placeholders})"
            params.extend(exclude_ids)
        query += " ORDER BY ABS(amount - ?), tx_date ASC, id ASC"
        params.append(amount)
        return self.conn.execute(query, tuple(params)).fetchall()

    def create_import_batch(self, user_id: int, source_filename: str, status: str) -> int:
        row = self.conn.execute(
            """
            INSERT INTO import_batches (user_id, source_filename, status)
            VALUES (?, ?, ?)
            RETURNING id
            """,
            (user_id, source_filename, status),
        ).fetchone()
        return int(row["id"])

    def set_import_batch_status(self, batch_id: int, status: str) -> None:
        self.conn.execute(
            """
            UPDATE import_batches
            SET status = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
            """,
            (status, batch_id),
        )

    def get_import_batch(self, user_id: int, batch_id: int) -> dict[str, Any] | None:
        return self.conn.execute(
            "SELECT * FROM import_batches WHERE id = ? AND user_id = ?",
            (batch_id, user_id),
        ).fetchone()

    def add_import_line(
        self,
        batch_id: int,
        booking_date: date,
        amount: float,
        description: str,
        raw_snippet: str,
        kind: str,
        included: bool,
        *,
        bank_tx_id: str | None = None,
        suggested_category_id: int | None = None,
        already_booked: bool = False,
        match_state: str = "none",
        linked_transaction_id: int | None = None,
    ) -> int:
        row = self.conn.execute(
            """
            INSERT INTO import_lines (
                batch_id, booking_date, amount, description, raw_snippet, bank_tx_id,
                kind, suggested_category_id, included, already_booked, match_state,
                linked_transaction_id
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            RETURNING id
            """,
            (
                batch_id,
                booking_date.isoformat(),
                amount,
                description,
                raw_snippet,
                bank_tx_id,
                kind,
                suggested_category_id,
                included,
                already_booked,
                match_state,
                linked_transaction_id,
            ),
        ).fetchone()
        return int(row["id"])

    def list_import_lines(self, batch_id: int) -> list[dict[str, Any]]:
        return self.conn.execute(
            """
            SELECT * FROM import_lines
            WHERE batch_id = ?
            ORDER BY id ASC
            """,
            (batch_id,),
        ).fetchall()

    def get_import_line(self, user_id: int, batch_id: int, line_id: int) -> dict[str, Any] | None:
        return self.conn.execute(
            """
            SELECT l.*
            FROM import_lines l
            JOIN import_batches b ON b.id = l.batch_id
            WHERE l.id = ? AND l.batch_id = ? AND b.user_id = ?
            """,
            (line_id, batch_id, user_id),
        ).fetchone()

    def update_import_line(self, line_id: int, **fields: Any) -> None:
        if not fields:
            return
        assignments = ", ".join(f"{column} = ?" for column in fields)
        values = tuple(fields.values()) + (line_id,)
        self.conn.execute(
            f"UPDATE import_lines SET {assignments}, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
            values,
        )

    def count_statement_reads(self, user_id: int, read_on: date) -> int:
        row = self.conn.execute(
            """
            SELECT COUNT(*) AS n FROM statement_read_events
            WHERE user_id = ? AND read_on = ?
            """,
            (user_id, read_on.isoformat()),
        ).fetchone()
        return int(row["n"]) if row else 0

    def record_statement_read(self, user_id: int, read_on: date) -> None:
        self.conn.execute(
            "INSERT INTO statement_read_events (user_id, read_on) VALUES (?, ?)",
            (user_id, read_on.isoformat()),
        )
