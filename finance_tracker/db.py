from __future__ import annotations

from contextlib import contextmanager
from typing import Any

import psycopg
from psycopg.rows import dict_row


POSTGRES_SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS users (
    id BIGSERIAL PRIMARY KEY,
    telegram_user_id BIGINT NOT NULL UNIQUE,
    timezone TEXT,
    currency TEXT NOT NULL DEFAULT 'EUR',
    weekly_report_day INTEGER NOT NULL DEFAULT 6,
    report_hour INTEGER NOT NULL DEFAULT 8,
    report_minute INTEGER NOT NULL DEFAULT 0,
    onboarding_stage TEXT NOT NULL DEFAULT 'income_mode',
    setup_completed BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS income_settings (
    user_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    mode TEXT NOT NULL CHECK(mode IN ('fixed', 'monthly_confirmation')),
    fixed_amount DOUBLE PRECISION,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS monthly_incomes (
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    year INTEGER NOT NULL,
    month INTEGER NOT NULL,
    amount DOUBLE PRECISION NOT NULL CHECK(amount >= 0),
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, year, month)
);

CREATE TABLE IF NOT EXISTS categories (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    planned_amount DOUBLE PRECISION NOT NULL CHECK(planned_amount >= 0),
    category_type TEXT NOT NULL CHECK(category_type IN ('mandatory', 'optional', 'saving')),
    archived BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(user_id, name)
);

CREATE TABLE IF NOT EXISTS transactions (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    category_id BIGINT NOT NULL REFERENCES categories(id),
    amount DOUBLE PRECISION NOT NULL CHECK(amount > 0),
    tx_date DATE NOT NULL,
    description TEXT NOT NULL,
    raw_text TEXT NOT NULL,
    bank_tx_id TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS category_aliases (
    id BIGSERIAL PRIMARY KEY,
    category_id BIGINT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
    alias TEXT NOT NULL,
    UNIQUE(category_id, alias)
);

CREATE TABLE IF NOT EXISTS overspend_states (
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    category_id BIGINT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
    year INTEGER NOT NULL,
    month INTEGER NOT NULL,
    crossed_once BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, category_id, year, month)
);

CREATE TABLE IF NOT EXISTS import_batches (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    source_filename TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('processing', 'ready', 'cancelled', 'completed')),
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS import_lines (
    id BIGSERIAL PRIMARY KEY,
    batch_id BIGINT NOT NULL REFERENCES import_batches(id) ON DELETE CASCADE,
    booking_date DATE NOT NULL,
    amount DOUBLE PRECISION NOT NULL,
    description TEXT NOT NULL,
    raw_snippet TEXT NOT NULL,
    bank_tx_id TEXT,
    kind TEXT NOT NULL CHECK(kind IN ('expense', 'credit', 'salary', 'transfer', 'other')),
    suggested_category_id BIGINT REFERENCES categories(id),
    included BOOLEAN NOT NULL,
    already_booked BOOLEAN NOT NULL DEFAULT FALSE,
    match_state TEXT NOT NULL CHECK(match_state IN ('none', 'suggested', 'linked', 'dismissed')),
    linked_transaction_id BIGINT REFERENCES transactions(id),
    edited_amount DOUBLE PRECISION,
    edited_date DATE,
    edited_description TEXT,
    edited_category_id BIGINT REFERENCES categories(id),
    committed_transaction_id BIGINT REFERENCES transactions(id),
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS statement_read_events (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    read_on DATE NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS statement_read_events_user_day
    ON statement_read_events (user_id, read_on);
"""


def _split_sql_statements(sql: str) -> list[str]:
    statements: list[str] = []
    current: list[str] = []
    in_single = False
    in_double = False
    for char in sql:
        if char == "'" and not in_double:
            in_single = not in_single
        elif char == '"' and not in_single:
            in_double = not in_double
        if char == ";" and not in_single and not in_double:
            statement = "".join(current).strip()
            if statement:
                statements.append(statement)
            current = []
            continue
        current.append(char)
    tail = "".join(current).strip()
    if tail:
        statements.append(tail)
    return statements


def _qmark_to_pg(query: str) -> str:
    result: list[str] = []
    in_single = False
    in_double = False
    for char in query:
        if char == "'" and not in_double:
            in_single = not in_single
            result.append(char)
            continue
        if char == '"' and not in_single:
            in_double = not in_double
            result.append(char)
            continue
        if char == "?" and not in_single and not in_double:
            result.append("%s")
        else:
            result.append(char)
    return "".join(result)


class PostgresCursorAdapter:
    def __init__(self, cursor: psycopg.Cursor[Any]) -> None:
        self.cursor = cursor

    def fetchone(self):
        return self.cursor.fetchone()

    def fetchall(self):
        return self.cursor.fetchall()

    def close(self) -> None:
        self.cursor.close()


class PostgresConnectionAdapter:
    def __init__(self, conn: psycopg.Connection[Any]) -> None:
        self.conn = conn

    def execute(self, query: str, params: tuple[Any, ...] = ()):
        cursor = self.conn.cursor(row_factory=dict_row)
        cursor.execute(_qmark_to_pg(query), params)
        return PostgresCursorAdapter(cursor)

    def commit(self) -> None:
        self.conn.commit()

    def rollback(self) -> None:
        self.conn.rollback()

    def close(self) -> None:
        self.conn.close()


def get_connection(db_path: str) -> PostgresConnectionAdapter:
    conn = psycopg.connect(db_path, connect_timeout=10)
    with conn.cursor() as cur:
        cur.execute("SET statement_timeout = '15000'")
    return PostgresConnectionAdapter(conn)


def init_db(db_path: str) -> None:
    conn = get_connection(db_path)
    try:
        for statement in _split_sql_statements(POSTGRES_SCHEMA_SQL):
            conn.execute(statement)
        conn.commit()
        _run_migrations(conn)
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def _run_migrations(conn: PostgresConnectionAdapter) -> None:
    conn.execute(
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS onboarding_stage TEXT NOT NULL DEFAULT 'income_mode'"
    )
    conn.execute(
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS report_hour INTEGER NOT NULL DEFAULT 8"
    )
    conn.execute(
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS report_minute INTEGER NOT NULL DEFAULT 0"
    )
    row = conn.execute(
        """
        SELECT con.conname
        FROM pg_constraint con
        JOIN pg_class rel ON rel.oid = con.conrelid
        WHERE rel.relname = 'categories' AND con.contype = 'c'
              AND pg_get_constraintdef(con.oid) ILIKE ?
        """,
        ("%category_type%",),
    ).fetchone()
    if row:
        conn.execute(f'ALTER TABLE categories DROP CONSTRAINT "{row["conname"]}"')
    conn.execute(
        "ALTER TABLE categories ADD CONSTRAINT categories_category_type_check "
        "CHECK (category_type IN ('mandatory', 'optional', 'saving'))"
    )
    conn.execute("ALTER TABLE transactions ADD COLUMN IF NOT EXISTS bank_tx_id TEXT")


@contextmanager
def db_session(db_path: str):
    conn = get_connection(db_path)
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()
