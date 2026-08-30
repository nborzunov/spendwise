from finance_tracker.config import resolve_public_base_url
from finance_tracker.db import get_connection


def test_explicit_https_url_wins() -> None:
    assert (
        resolve_public_base_url("https://app.example/", "other.up.railway.app")
        == "https://app.example"
    )


def test_railway_domain_gets_https() -> None:
    assert (
        resolve_public_base_url("", "spendwise.up.railway.app")
        == "https://spendwise.up.railway.app"
    )


def test_missing_origin_is_empty() -> None:
    assert resolve_public_base_url("", "  ") == ""


def test_db_connect_uses_timeout(monkeypatch) -> None:
    seen: dict = {}

    def fake_connect(dsn, **kwargs):
        seen.update(kwargs)
        raise RuntimeError("stop")

    monkeypatch.setattr("finance_tracker.db.psycopg.connect", fake_connect)
    try:
        get_connection("postgresql://unused")
    except RuntimeError:
        pass
    assert seen.get("connect_timeout") == 10
