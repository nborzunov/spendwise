from __future__ import annotations

import os
from dataclasses import dataclass


@dataclass(slots=True)
class Settings:
    bot_token: str
    db_path: str = "finance_tracker.db"
    default_currency: str = "EUR"
    default_weekly_report_day: int = 6

    @classmethod
    def from_env(cls) -> "Settings":
        token = os.getenv("BOT_TOKEN", "")
        if not token:
            raise ValueError("BOT_TOKEN is required")
        return cls(
            bot_token=token,
            db_path=os.getenv("DB_PATH", "finance_tracker.db"),
            default_currency=os.getenv("DEFAULT_CURRENCY", "EUR"),
            default_weekly_report_day=int(os.getenv("DEFAULT_WEEKLY_REPORT_DAY", "6")),
        )
