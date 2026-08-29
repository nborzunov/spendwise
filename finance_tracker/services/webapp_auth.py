from __future__ import annotations

import hashlib
import hmac
import json
import time
from dataclasses import dataclass
from urllib.parse import parse_qsl


class InvalidInitDataError(Exception):
    """Telegram Mini App initData failed HMAC or freshness checks."""


@dataclass(slots=True)
class WebAppUser:
    telegram_user_id: int
    raw: dict


def validate_init_data(
    init_data: str,
    bot_token: str,
    *,
    max_age_seconds: int = 86_400,
    now_ts: int | None = None,
) -> WebAppUser:
    if not init_data or not bot_token:
        raise InvalidInitDataError("missing init data")
    parsed = dict(parse_qsl(init_data, keep_blank_values=True, strict_parsing=False))
    received_hash = parsed.pop("hash", "")
    if not received_hash:
        raise InvalidInitDataError("missing hash")
    data_check_string = "\n".join(f"{key}={value}" for key, value in sorted(parsed.items()))
    secret_key = hmac.new(b"WebAppData", bot_token.encode(), hashlib.sha256).digest()
    computed = hmac.new(secret_key, data_check_string.encode(), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(computed, received_hash):
        raise InvalidInitDataError("bad hash")
    auth_date_raw = parsed.get("auth_date", "")
    try:
        auth_date = int(auth_date_raw)
    except ValueError as exc:
        raise InvalidInitDataError("bad auth_date") from exc
    clock = now_ts if now_ts is not None else int(time.time())
    if clock - auth_date > max_age_seconds:
        raise InvalidInitDataError("expired")
    try:
        user_payload = json.loads(parsed.get("user") or "{}")
        telegram_user_id = int(user_payload["id"])
    except (KeyError, TypeError, ValueError, json.JSONDecodeError) as exc:
        raise InvalidInitDataError("missing user") from exc
    return WebAppUser(telegram_user_id=telegram_user_id, raw=parsed)
