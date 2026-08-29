from datetime import date

import pytest

from finance_tracker.domain import LineKind
from finance_tracker.services.gemini_reader import parse_extract_payload
from finance_tracker.services.statement_files import StatementFileError, validate_statement_document
from finance_tracker.services.statement_reader import UnreadableStatementError


def test_csv_and_pdf_are_accepted() -> None:
    assert validate_statement_document("a.csv", "text/csv", 100) == "text/csv"
    assert validate_statement_document("a.pdf", "application/pdf", 100) == "application/pdf"


def test_wrong_type_is_rejected() -> None:
    with pytest.raises(StatementFileError, match="CSV or PDF"):
        validate_statement_document("photo.jpg", "image/jpeg", 100)


def test_oversize_is_rejected() -> None:
    with pytest.raises(StatementFileError, match="20 MB"):
        validate_statement_document("a.pdf", "application/pdf", 21 * 1024 * 1024)


def test_extract_payload_keeps_salary_and_expenses() -> None:
    lines = parse_extract_payload(
        {
            "lines": [
                {
                    "booking_date": "2026-05-03",
                    "amount": 12.5,
                    "description": "LIDL",
                    "raw_snippet": "LIDL -12.50",
                    "kind": "expense",
                    "bank_tx_id": "x1",
                },
                {
                    "booking_date": "2026-05-01",
                    "amount": 2500,
                    "description": "Payroll",
                    "raw_snippet": "salary",
                    "kind": "salary",
                    "bank_tx_id": None,
                },
            ]
        }
    )
    assert [line.kind for line in lines] == [LineKind.EXPENSE, LineKind.SALARY]
    assert lines[0].amount == 12.5
    assert lines[0].booking_date == date(2026, 5, 3)


def test_extract_payload_rejects_non_object() -> None:
    with pytest.raises(UnreadableStatementError):
        parse_extract_payload({"lines": "nope"})
