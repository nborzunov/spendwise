from __future__ import annotations

from datetime import datetime, timedelta


def is_weekly_send_time(now: datetime, weekly_report_day: int, hour: int, minute: int) -> bool:
    return now.weekday() == weekly_report_day and now.hour == hour and now.minute == minute


def is_monthly_send_time(now: datetime, hour: int, minute: int) -> bool:
    tomorrow = now + timedelta(days=1)
    return tomorrow.month != now.month and now.hour == hour and now.minute == minute
