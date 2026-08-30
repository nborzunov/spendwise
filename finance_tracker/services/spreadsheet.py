from __future__ import annotations

from io import BytesIO

XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
_MAX_CHARS = 400_000


def decode_text_file(file_bytes: bytes) -> str:
    if file_bytes.startswith((b"\xff\xfe\x00\x00", b"\x00\x00\xfe\xff")):
        return file_bytes.decode("utf-32")
    if file_bytes.startswith((b"\xff\xfe", b"\xfe\xff")):
        return file_bytes.decode("utf-16")
    for encoding in ("utf-8-sig", "utf-8", "cp1252", "latin-1"):
        try:
            return file_bytes.decode(encoding)
        except UnicodeDecodeError:
            continue
    return file_bytes.decode("utf-8", errors="replace")


def spreadsheet_to_text(file_bytes: bytes, mime: str, filename: str = "") -> str:
    name = (filename or "").lower()
    if mime == XLSX_MIME or name.endswith(".xlsx"):
        text = _xlsx_to_csv_text(file_bytes)
    else:
        text = decode_text_file(file_bytes)
    text = text.strip()
    if len(text) > _MAX_CHARS:
        text = text[:_MAX_CHARS] + "\n...[truncated]"
    return text


def _xlsx_to_csv_text(file_bytes: bytes) -> str:
    from openpyxl import load_workbook

    try:
        workbook = load_workbook(BytesIO(file_bytes), read_only=True, data_only=True)
    except Exception as exc:
        raise ValueError("could not open xlsx") from exc
    chunks: list[str] = []
    try:
        for sheet in workbook.worksheets:
            rows: list[str] = []
            for row in sheet.iter_rows(values_only=True):
                if row is None or all(cell is None or str(cell).strip() == "" for cell in row):
                    continue
                rows.append(",".join(_csv_cell(cell) for cell in row))
            if rows:
                chunks.append(f"# Sheet: {sheet.title}\n" + "\n".join(rows))
    finally:
        workbook.close()
    return "\n\n".join(chunks)


def _csv_cell(value: object) -> str:
    if value is None:
        return ""
    text = str(value)
    if any(char in text for char in ",\"\n"):
        return '"' + text.replace('"', '""') + '"'
    return text
