from __future__ import annotations

import os
from dataclasses import dataclass


@dataclass(slots=True)
class Settings:
    bot_token: str
    db_connection_string: str = "sqlite:///finance_tracker.db"
    default_currency: str = "EUR"
    default_weekly_report_day: int = 6

    @property
    def db_path(self) -> str:
        # Backward-compatible alias used across the bot code.
        return self.db_connection_string

    @classmethod
    def from_env(cls) -> "Settings":
        token = os.getenv("BOT_TOKEN", "")
        if not token:
            raise ValueError("BOT_TOKEN is required")
        connection_string = (
            os.getenv("DB_CONNECTION_STRING")
            or os.getenv("DATABASE_URL")
            or "sqlite:///finance_tracker.db"
        )
        return cls(
            bot_token=token,
            db_connection_string=connection_string,
            default_currency=os.getenv("DEFAULT_CURRENCY", "EUR"),
            default_weekly_report_day=int(os.getenv("DEFAULT_WEEKLY_REPORT_DAY", "6")),
        )
