from __future__ import annotations

from finance_tracker.services.statement_reader import StatementLine, StatementReader


class FakeStatementReader(StatementReader):
    def __init__(
        self,
        lines: list[StatementLine] | None = None,
        error: Exception | None = None,
    ) -> None:
        self.lines = list(lines or [])
        self.error = error
        self.calls: list[tuple[bytes, str, str]] = []

    def read(self, file_bytes: bytes, filename: str, mime: str) -> list[StatementLine]:
        self.calls.append((file_bytes, filename, mime))
        if self.error is not None:
            raise self.error
        return list(self.lines)
