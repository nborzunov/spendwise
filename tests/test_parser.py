from datetime import date

from finance_tracker.services.parser import parse_category_line, parse_expense_input


def test_parse_category_line_with_mandatory() -> None:
    parsed = parse_category_line("housing 700 m")
    assert parsed is not None
    assert parsed.name == "housing"
    assert parsed.planned_amount == 700
    assert parsed.category_type.value == "mandatory"


def test_parse_expense_with_yesterday() -> None:
    parsed = parse_expense_input("30e groceries yesterday", today=date(2026, 5, 10))
    assert parsed is not None
    assert parsed.amount == 30
    assert parsed.description == "groceries"
    assert parsed.tx_date == date(2026, 5, 9)


def test_income_like_message_rejected() -> None:
    assert parse_expense_input("+5000 salary", today=date(2026, 5, 10)) is None
