from datetime import date
from io import BytesIO
from types import SimpleNamespace

import pytest
from openpyxl import Workbook

from finance_tracker.domain import LineKind
from finance_tracker.services.gemini_reader import (
    GeminiStatementReader,
    parse_extract_payload,
    parse_model_json,
)
from finance_tracker.services.spreadsheet import spreadsheet_to_text
from finance_tracker.services.statement_files import (
    XLSX_MIME,
    StatementFileError,
    validate_statement_document,
)
from finance_tracker.services.statement_reader import UnreadableStatementError


def test_csv_pdf_and_xlsx_are_accepted() -> None:
    assert validate_statement_document("a.csv", "text/csv", 100) == "text/csv"
    assert validate_statement_document("a.pdf", "application/pdf", 100) == "application/pdf"
    assert validate_statement_document("a.xlsx", XLSX_MIME, 100) == XLSX_MIME
    assert (
        validate_statement_document("export.xlsx", "application/octet-stream", 100) == XLSX_MIME
    )


def test_wrong_type_is_rejected() -> None:
    with pytest.raises(StatementFileError, match="CSV, XLSX, or PDF"):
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


def test_parse_model_json_strips_fences() -> None:
    payload = parse_model_json('```json\n{"lines": []}\n```')
    assert payload == {"lines": []}


def test_csv_decodes_windows_encoding() -> None:
    body = "Datum;Betrag;Text\n03.05.2026;12,50;Café".encode("cp1252")
    text = spreadsheet_to_text(body, "text/csv", "n26.csv")
    assert "Café" in text
    assert "12,50" in text


def test_xlsx_converts_to_csv_text() -> None:
    workbook = Workbook()
    sheet = workbook.active
    assert sheet is not None
    sheet.title = "Movements"
    sheet.append(["Date", "Amount", "Description"])
    sheet.append(["2026-05-03", 12.5, "LIDL extra food"])
    buffer = BytesIO()
    workbook.save(buffer)
    text = spreadsheet_to_text(buffer.getvalue(), XLSX_MIME, "stmt.xlsx")
    assert "LIDL extra food" in text
    assert "12.5" in text


class _FakeModels:
    def __init__(self, owner: "_FakeGemini") -> None:
        self.owner = owner

    def generate_content(self, model, contents, config=None):
        self.owner.calls.append(contents)
        return SimpleNamespace(
            text='{"lines":[{"booking_date":"2026-05-03","amount":12.5,"description":"LIDL","raw_snippet":"LIDL","kind":"expense","bank_tx_id":null}]}'
        )


class _FakeGemini:
    def __init__(self) -> None:
        self.calls: list = []
        self.models = _FakeModels(self)


def test_csv_is_sent_to_gemini_as_text_not_a_csv_part() -> None:
    fake = _FakeGemini()
    reader = GeminiStatementReader(api_key="unused", client=fake)
    csv_body = b"Date,Amount,Description\n2026-05-03,12.50,LIDL extra food\n"
    lines = reader.read(csv_body, "may.csv", "text/csv")
    assert len(lines) == 1
    assert lines[0].description == "LIDL"
    contents = fake.calls[0]
    assert all(isinstance(part, str) for part in contents)
    assert "LIDL extra food" in contents[-1]
