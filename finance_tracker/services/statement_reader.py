from __future__ import annotations

from dataclasses import dataclass
from datetime import date

from finance_tracker.domain import LineKind


@dataclass(slots=True)
class StatementLine:
    booking_date: date
    amount: float
    description: str
    raw_snippet: str
    kind: LineKind
    bank_tx_id: str | None = None


class EmptyStatementError(Exception):
    """Reader returned no usable lines."""


class UnreadableStatementError(Exception):
    """File could not be turned into statement lines."""


class StatementReader:
    """Port: bytes in, normalized lines out. Production adapter calls Gemini."""

    def read(self, file_bytes: bytes, filename: str, mime: str) -> list[StatementLine]:
        raise NotImplementedError
