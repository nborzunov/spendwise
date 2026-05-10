from datetime import date, datetime
from zoneinfo import ZoneInfo

from finance_tracker.db import db_session
from finance_tracker.repositories import Repository
from finance_tracker.services.reports import build_weekly_report, weekly_window


def test_weekly_window_sunday_8_to_sunday_8() -> None:
    now = datetime(2026, 5, 10, 8, 0, tzinfo=ZoneInfo("Europe/Berlin"))
    start, end = weekly_window(now)
    assert start == datetime(2026, 5, 3, 8, 0, tzinfo=ZoneInfo("Europe/Berlin"))
    assert end == datetime(2026, 5, 10, 8, 0, tzinfo=ZoneInfo("Europe/Berlin"))


def test_weekly_report_has_rows_with_transactions(seeded_user: tuple) -> None:
    db_path, user_id = seeded_user
    with db_session(db_path) as conn:
        repo = Repository(conn)
        food = repo.get_category_by_name(user_id, "food")
        assert food is not None
        repo.add_transaction(user_id, int(food["id"]), 100, date(2026, 5, 8), "food", "100 food")
        payload = build_weekly_report(
            repo,
            user_id,
            datetime(2026, 5, 10, 8, 0, tzinfo=ZoneInfo("Europe/Berlin")),
            "Europe/Berlin",
        )
        assert any(row.category_name == "food" for row in payload.rows)
