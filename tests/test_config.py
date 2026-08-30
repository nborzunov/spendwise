from finance_tracker.config import resolve_public_base_url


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
