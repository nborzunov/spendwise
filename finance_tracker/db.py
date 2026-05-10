from __future__ import annotations

import sqlite3
from contextlib import contextmanager
from pathlib import Path
from urllib.parse import urlparse
from typing import Any

import psycopg
from psycopg.rows import dict_row


SQLITE_SCHEMA_SQL = """
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    telegram_user_id INTEGER NOT NULL UNIQUE,
    timezone TEXT,
    currency TEXT NOT NULL DEFAULT 'EUR',
    weekly_report_day INTEGER NOT NULL DEFAULT 6,
    report_hour INTEGER NOT NULL DEFAULT 8,
    report_minute INTEGER NOT NULL DEFAULT 0,
    onboarding_stage TEXT NOT NULL DEFAULT 'income_mode',
    setup_completed INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS income_settings (
    user_id INTEGER PRIMARY KEY,
    mode TEXT NOT NULL CHECK(mode IN ('fixed', 'monthly_confirmation')),
    fixed_amount REAL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS monthly_incomes (
    user_id INTEGER NOT NULL,
    year INTEGER NOT NULL,
    month INTEGER NOT NULL,
    amount REAL NOT NULL CHECK(amount >= 0),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, year, month),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    planned_amount REAL NOT NULL CHECK(planned_amount >= 0),
    category_type TEXT NOT NULL CHECK(category_type IN ('mandatory', 'optional')),
    archived INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(user_id, name),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    category_id INTEGER NOT NULL,
    amount REAL NOT NULL CHECK(amount > 0),
    tx_date TEXT NOT NULL,
    description TEXT NOT NULL,
    raw_text TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY(category_id) REFERENCES categories(id)
);

CREATE TABLE IF NOT EXISTS category_aliases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category_id INTEGER NOT NULL,
    alias TEXT NOT NULL,
    UNIQUE(category_id, alias),
    FOREIGN KEY(category_id) REFERENCES categories(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS overspend_states (
    user_id INTEGER NOT NULL,
    category_id INTEGER NOT NULL,
    year INTEGER NOT NULL,
    month INTEGER NOT NULL,
    crossed_once INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, category_id, year, month),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY(category_id) REFERENCES categories(id) ON DELETE CASCADE
);
"""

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
    category_type TEXT NOT NULL CHECK(category_type IN ('mandatory', 'optional')),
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
"""


def _is_postgres_connection(connection_string: str | Path) -> bool:
    raw = str(connection_string)
    return raw.startswith("postgresql://") or raw.startswith("postgres://")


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


def _resolve_sqlite_target(connection_string: str | Path) -> tuple[str, bool]:
    raw = str(connection_string)
    if raw.startswith("file:"):
        return raw, True
    if raw.startswith("sqlite:///"):
        parsed = urlparse(raw)
        target = parsed.path or ""
        if target.startswith("//"):
            target = target[1:]
        if not target:
            raise ValueError("Invalid sqlite connection string")
        return target, False
    if raw.startswith("sqlite://"):
        raise ValueError(
            "Unsupported sqlite URL format. Use sqlite:///relative.db or sqlite:////absolute/path.db"
        )
    return raw, False


def get_connection(db_path: str | Path) -> sqlite3.Connection:
    if _is_postgres_connection(db_path):
        conn = psycopg.connect(str(db_path))
        return PostgresConnectionAdapter(conn)  # type: ignore[return-value]

    target, use_uri = _resolve_sqlite_target(db_path)
    conn = sqlite3.connect(target, uri=use_uri)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def init_db(db_path: str | Path) -> None:
    conn = get_connection(db_path)
    try:
        if _is_postgres_connection(db_path):
            for statement in _split_sql_statements(POSTGRES_SCHEMA_SQL):
                conn.execute(statement)
            # Commit base schema first so any later migration rollback
            # doesn't undo table creation.
            conn.commit()
        else:
            conn.executescript(SQLITE_SCHEMA_SQL)
        _run_migrations(conn)
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def _run_migrations(conn) -> None:
    if isinstance(conn, PostgresConnectionAdapter):
        conn.execute(
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS onboarding_stage TEXT NOT NULL DEFAULT 'income_mode'"
        )
        conn.execute(
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS report_hour INTEGER NOT NULL DEFAULT 8"
        )
        conn.execute(
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS report_minute INTEGER NOT NULL DEFAULT 0"
        )
        return

    try:
        columns = {
            row["name"] for row in conn.execute("PRAGMA table_info(users)").fetchall()
        }
        if "onboarding_stage" not in columns:
            conn.execute(
                "ALTER TABLE users ADD COLUMN onboarding_stage TEXT NOT NULL DEFAULT 'income_mode'"
            )
        if "report_hour" not in columns:
            conn.execute("ALTER TABLE users ADD COLUMN report_hour INTEGER NOT NULL DEFAULT 8")
        if "report_minute" not in columns:
            conn.execute("ALTER TABLE users ADD COLUMN report_minute INTEGER NOT NULL DEFAULT 0")
        return
    except Exception:
        # SQLite path should not fail here; bubble up to surface real issues.
        raise


@contextmanager
def db_session(db_path: str | Path):
    conn = get_connection(db_path)
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()
