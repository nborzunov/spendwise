from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date, datetime, timedelta

from finance_tracker.domain import CategoryType


CATEGORY_LINE_RE = re.compile(
    r"^\s*(?P<name>[a-zA-Z][\w\s-]{1,40}?)\s+"
    r"(?P<amount>\d+(?:[.,]\d{1,2})?)\s*"
    r"(?P<type>[mso])?\s*$",
    re.IGNORECASE,
)

AMOUNT_RE = re.compile(r"(?P<amount>\d+(?:[.,]\d{1,2})?)\s*(?:€|e|eur)?\b", re.IGNORECASE)


@dataclass(slots=True)
class ParsedCategoryLine:
    name: str
    planned_amount: float
    category_type: CategoryType


@dataclass(slots=True)
class ParsedExpenseInput:
    amount: float
    description: str
    tx_date: date


def parse_category_line(line: str) -> ParsedCategoryLine | None:
    match = CATEGORY_LINE_RE.match(line)
    if not match:
        return None
    amount = float(match.group("amount").replace(",", "."))
    kind = (match.group("type") or "").strip().lower()
    if kind == "m":
        category_type = CategoryType.MANDATORY
    elif kind == "s":
        category_type = CategoryType.SAVING
    else:
        category_type = CategoryType.OPTIONAL
    return ParsedCategoryLine(
        name=match.group("name").strip(),
        planned_amount=amount,
        category_type=category_type,
    )


def parse_category_lines(text: str) -> list[ParsedCategoryLine]:
    parsed: list[ParsedCategoryLine] = []
    for line in [x.strip() for x in text.splitlines() if x.strip()]:
        entry = parse_category_line(line)
        if entry:
            parsed.append(entry)
    return parsed


def parse_expense_input(text: str, today: date | None = None) -> ParsedExpenseInput | None:
    today = today or date.today()
    message = text.strip()
    if message.lower().startswith(("income", "salary", "+")):
        return None
    amount_match = AMOUNT_RE.search(message)
    if not amount_match:
        return None
    amount = float(amount_match.group("amount").replace(",", "."))
    remaining = (message[: amount_match.start()] + " " + message[amount_match.end() :]).strip()
    tx_date, remaining = _extract_date(remaining, today)
    description = " ".join(remaining.split())
    if not description:
        description = "expense"
    return ParsedExpenseInput(amount=amount, description=description.lower(), tx_date=tx_date)


def _extract_date(text: str, today: date) -> tuple[date, str]:
    lowered = text.lower()
    if "yesterday" in lowered:
        return today - timedelta(days=1), _remove_token(text, "yesterday")
    if "today" in lowered:
        return today, _remove_token(text, "today")

    weekdays = {
        "monday": 0,
        "tuesday": 1,
        "wednesday": 2,
        "thursday": 3,
        "friday": 4,
        "saturday": 5,
        "sunday": 6,
    }
    for label, index in weekdays.items():
        if label in lowered:
            return _most_recent_weekday(today, index), _remove_token(text, label)

    iso = re.search(r"\b(\d{4})-(\d{2})-(\d{2})\b", text)
    if iso:
        dt = date(int(iso.group(1)), int(iso.group(2)), int(iso.group(3)))
        return dt, text.replace(iso.group(0), " ")

    short = re.search(r"\b(\d{1,2})[./-](\d{1,2})\b", text)
    if short:
        day = int(short.group(1))
        month = int(short.group(2))
        year = today.year
        candidate = date(year, month, day)
        if candidate > today:
            candidate = date(year - 1, month, day)
        return candidate, text.replace(short.group(0), " ")

    return today, text


def _most_recent_weekday(today: date, target_weekday: int) -> date:
    delta = (today.weekday() - target_weekday) % 7
    return today - timedelta(days=delta)


def _remove_token(text: str, token: str) -> str:
    return re.sub(rf"\b{re.escape(token)}\b", " ", text, flags=re.IGNORECASE)
