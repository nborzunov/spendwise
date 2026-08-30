from __future__ import annotations

import os
from dataclasses import dataclass


def resolve_public_base_url(*candidates: str) -> str:
    for raw in candidates:
        value = (raw or "").strip().rstrip("/")
        if not value:
            continue
        if value.startswith(("http://", "https://")):
            return value
        return f"https://{value}"
    return ""


@dataclass(slots=True)
class Settings:
    bot_token: str
    db_connection_string: str
    default_currency: str = "EUR"
    default_weekly_report_day: int = 6
    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.6-flash"
    http_port: int = 8080
    public_base_url: str = ""

    @property
    def db_path(self) -> str:
        return self.db_connection_string

    @classmethod
    def from_env(cls) -> "Settings":
        token = os.getenv("BOT_TOKEN", "")
        if not token:
            raise ValueError("BOT_TOKEN is required")
        connection_string = (
            os.getenv("DATABASE_URL")
            or os.getenv("DB_CONNECTION_STRING")
            or ""
        )
        if not connection_string:
            raise ValueError("DATABASE_URL (or DB_CONNECTION_STRING) is required")
        return cls(
            bot_token=token,
            db_connection_string=connection_string,
            default_currency=os.getenv("DEFAULT_CURRENCY", "EUR"),
            default_weekly_report_day=int(os.getenv("DEFAULT_WEEKLY_REPORT_DAY", "6")),
            gemini_api_key=os.getenv("GEMINI_API_KEY", ""),
            gemini_model=os.getenv("GEMINI_MODEL", "gemini-3.6-flash"),
            http_port=int(os.getenv("PORT") or os.getenv("HTTP_PORT") or "8080"),
            public_base_url=resolve_public_base_url(
                os.getenv("PUBLIC_BASE_URL", ""),
                os.getenv("RAILWAY_PUBLIC_DOMAIN", ""),
            ),
        )
