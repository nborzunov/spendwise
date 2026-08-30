from __future__ import annotations

import json
import logging
import re
from datetime import date

from finance_tracker.domain import LineKind
from finance_tracker.services.spreadsheet import spreadsheet_to_text
from finance_tracker.services.statement_reader import (
    StatementLine,
    StatementReader,
    UnreadableStatementError,
)

logger = logging.getLogger(__name__)

DEFAULT_GEMINI_MODEL = "gemini-2.0-flash"

_KIND_MAP = {
    "expense": LineKind.EXPENSE,
    "debit": LineKind.EXPENSE,
    "card": LineKind.EXPENSE,
    "credit": LineKind.CREDIT,
    "refund": LineKind.CREDIT,
    "salary": LineKind.SALARY,
    "payroll": LineKind.SALARY,
    "wage": LineKind.SALARY,
    "wages": LineKind.SALARY,
    "transfer": LineKind.TRANSFER,
    "other": LineKind.OTHER,
}

EXTRACT_PROMPT = """Extract every line from this bank statement.
Return JSON with a "lines" array. Include credits, salary, transfers, and expenses.
Do not drop rows. Do not invent rows.
Each line:
- booking_date: YYYY-MM-DD
- amount: positive number (magnitude only)
- description: merchant or narrative
- raw_snippet: a short original fragment
- kind: expense | credit | salary | transfer | other
- bank_tx_id: bank id if printed, else null
kind=expense for outgoing card spend and direct debits.
kind=salary for payroll.
kind=transfer for account transfers.
kind=credit for refunds and other incoming amounts that are not salary.
If the file is not a statement or has no lines, return {"lines": []}."""

CATEGORY_PROMPT = """Pick a category for each expense.
You may only use the provided category names. Never invent a name.
Return JSON {"choices": [{"index": 0, "category": "food or null"}]}
Use null when none of the names fit."""

_FENCE_RE = re.compile(r"^```(?:json)?\s*|\s*```$", re.IGNORECASE)


def parse_extract_payload(payload: dict) -> list[StatementLine]:
    raw_lines = payload.get("lines")
    if not isinstance(raw_lines, list):
        raise UnreadableStatementError("statement extract was not a list of lines")
    parsed: list[StatementLine] = []
    for item in raw_lines:
        if not isinstance(item, dict):
            continue
        try:
            booking_date = date.fromisoformat(str(item.get("booking_date", ""))[:10])
            amount = abs(float(item.get("amount")))
        except (TypeError, ValueError):
            continue
        if amount <= 0:
            continue
        kind_key = str(item.get("kind") or "other").strip().lower()
        kind = _KIND_MAP.get(kind_key, LineKind.OTHER)
        bank_tx_id = item.get("bank_tx_id")
        if bank_tx_id is not None:
            bank_tx_id = str(bank_tx_id).strip() or None
        description = str(item.get("description") or "statement line").strip() or "statement line"
        raw_snippet = str(item.get("raw_snippet") or description).strip()
        parsed.append(
            StatementLine(
                booking_date=booking_date,
                amount=amount,
                description=description,
                raw_snippet=raw_snippet,
                kind=kind,
                bank_tx_id=bank_tx_id,
            )
        )
    return parsed


def parse_model_json(text: str) -> dict:
    cleaned = _FENCE_RE.sub("", (text or "").strip()).strip()
    if not cleaned:
        raise UnreadableStatementError("model did not return JSON")
    try:
        payload = json.loads(cleaned)
    except json.JSONDecodeError:
        start = cleaned.find("{")
        end = cleaned.rfind("}")
        if start == -1 or end <= start:
            raise UnreadableStatementError("model did not return JSON")
        payload = json.loads(cleaned[start : end + 1])
    if not isinstance(payload, dict):
        raise UnreadableStatementError("model JSON was not an object")
    return payload


def response_text(response) -> str:
    try:
        text = getattr(response, "text", None)
        if text:
            return str(text)
    except Exception:
        logger.warning(
            "Gemini response.text unavailable; prompt_feedback=%s",
            getattr(response, "prompt_feedback", None),
        )
    chunks: list[str] = []
    for candidate in getattr(response, "candidates", None) or []:
        content = getattr(candidate, "content", None)
        for part in getattr(content, "parts", None) or []:
            part_text = getattr(part, "text", None)
            if part_text:
                chunks.append(str(part_text))
    return "".join(chunks)


class GeminiStatementReader(StatementReader):
    def __init__(self, api_key: str, model: str = DEFAULT_GEMINI_MODEL, client=None) -> None:
        if not api_key and client is None:
            raise UnreadableStatementError("GEMINI_API_KEY is not configured")
        self.api_key = api_key
        self.model = model
        self._client = client

    def _client_or_create(self):
        if self._client is not None:
            return self._client
        from google import genai

        self._client = genai.Client(api_key=self.api_key)
        return self._client

    def read(self, file_bytes: bytes, filename: str, mime: str) -> list[StatementLine]:
        if not file_bytes:
            return []
        try:
            if mime == "application/pdf":
                payload = self._generate_json(EXTRACT_PROMPT, file_bytes=file_bytes, mime=mime)
            else:
                try:
                    table_text = spreadsheet_to_text(file_bytes, mime, filename)
                except ValueError as exc:
                    raise UnreadableStatementError("could not open this spreadsheet") from exc
                if not table_text.strip():
                    return []
                prompt = EXTRACT_PROMPT + "\n\nStatement file contents:\n" + table_text
                payload = self._generate_json(prompt)
        except UnreadableStatementError:
            raise
        except Exception as exc:
            logger.exception("Gemini statement extract failed")
            raise UnreadableStatementError("could not read this statement") from exc
        return parse_extract_payload(payload)

    def suggest_categories(
        self, descriptions: list[str], category_names: list[str]
    ) -> list[str | None]:
        if not descriptions or not category_names:
            return [None] * len(descriptions)
        prompt = (
            CATEGORY_PROMPT
            + "\nAllowed categories: "
            + ", ".join(category_names)
            + "\nExpenses:\n"
            + "\n".join(f"{index}: {text}" for index, text in enumerate(descriptions))
        )
        try:
            payload = self._generate_json(prompt)
        except Exception:
            logger.exception("Gemini category suggestion failed")
            return [None] * len(descriptions)
        allowed = {name.lower(): name for name in category_names}
        choices = payload.get("choices") if isinstance(payload, dict) else None
        result: list[str | None] = [None] * len(descriptions)
        if not isinstance(choices, list):
            return result
        for item in choices:
            if not isinstance(item, dict):
                continue
            try:
                index = int(item.get("index"))
            except (TypeError, ValueError):
                continue
            if index < 0 or index >= len(descriptions):
                continue
            raw_name = item.get("category")
            if not raw_name or str(raw_name).lower() in {"null", "none"}:
                continue
            mapped = allowed.get(str(raw_name).strip().lower())
            result[index] = mapped
        return result

    def _generate_json(
        self,
        prompt: str,
        *,
        file_bytes: bytes | None = None,
        mime: str | None = None,
    ) -> dict:
        from google.genai import types

        client = self._client_or_create()
        contents: list = []
        if file_bytes is not None and mime:
            contents.append(types.Part.from_bytes(data=file_bytes, mime_type=mime))
        contents.append(prompt)
        config_kwargs: dict = {"response_mime_type": "application/json"}
        afc = getattr(types, "AutomaticFunctionCallingConfig", None)
        if afc is not None:
            config_kwargs["automatic_function_calling"] = afc(disable=True)
        response = client.models.generate_content(
            model=self.model,
            contents=contents,
            config=types.GenerateContentConfig(**config_kwargs),
        )
        text = response_text(response)
        try:
            return parse_model_json(text)
        except UnreadableStatementError:
            logger.warning("Gemini JSON parse failed; snippet=%r", (text or "")[:500])
            raise
