import hashlib
import hmac
from urllib.parse import urlencode

import pytest

from finance_tracker.services.webapp_auth import InvalidInitDataError, validate_init_data


def _signed_init_data(token: str, user_id: int = 1001, auth_date: int = 1_700_000_000) -> str:
    fields = {
        "auth_date": str(auth_date),
        "query_id": "AAE",
        "user": '{"id":%d,"first_name":"Ada"}' % user_id,
    }
    data_check_string = "\n".join(f"{key}={value}" for key, value in sorted(fields.items()))
    secret_key = hmac.new(b"WebAppData", token.encode(), hashlib.sha256).digest()
    fields["hash"] = hmac.new(secret_key, data_check_string.encode(), hashlib.sha256).hexdigest()
    return urlencode(fields)


def test_valid_init_data_returns_telegram_user() -> None:
    token = "123:abc"
    parsed = validate_init_data(_signed_init_data(token), token, now_ts=1_700_000_100)
    assert parsed.telegram_user_id == 1001


def test_wrong_token_is_rejected() -> None:
    with pytest.raises(InvalidInitDataError):
        validate_init_data(_signed_init_data("123:abc"), "other-token", now_ts=1_700_000_100)
