from __future__ import annotations

TELEGRAM_DOWNLOAD_LIMIT = 20 * 1024 * 1024
XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


class StatementFileError(Exception):
    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


def validate_statement_document(
    filename: str | None,
    mime: str | None,
    file_size: int | None,
) -> str:
    if file_size is not None and file_size > TELEGRAM_DOWNLOAD_LIMIT:
        raise StatementFileError(
            "That file is larger than Telegram will give the bot (20 MB). Export a smaller statement."
        )
    name = (filename or "").lower()
    mime_lower = (mime or "").split(";")[0].strip().lower()
    is_csv = name.endswith(".csv") or mime_lower in {"text/csv", "application/csv"}
    is_xlsx = name.endswith(".xlsx") or mime_lower == XLSX_MIME
    is_pdf = name.endswith(".pdf") or mime_lower == "application/pdf"
    if name.endswith(".csv"):
        is_xlsx = False
        is_pdf = False
    if name.endswith(".xlsx"):
        is_csv = False
        is_pdf = False
    if name.endswith(".pdf"):
        is_csv = False
        is_xlsx = False
    if is_csv:
        return "text/csv"
    if is_xlsx:
        return XLSX_MIME
    if is_pdf:
        return "application/pdf"
    raise StatementFileError("Please send a CSV, XLSX, or PDF bank statement.")
