from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime
from typing import Protocol
from zoneinfo import ZoneInfo

from finance_tracker.domain import BatchStatus, LineKind, MatchState
from finance_tracker.repositories import Repository
from finance_tracker.services.categorizer import pick_category
from finance_tracker.services.overspend import OverspendResult, evaluate_overspend
from finance_tracker.services.statement_reader import (
    EmptyStatementError,
    StatementLine,
    StatementReader,
)

DAILY_READ_CAP = 5
AMOUNT_SLOP = 1.0
DATE_SLOP_DAYS = 1


class CategorySuggester(Protocol):
    def suggest_categories(
        self, descriptions: list[str], category_names: list[str]
    ) -> list[str | None]:
        ...


class DailyReadCapExceeded(Exception):
    """User has already used today's statement-read allowance."""


class BatchNotFoundError(Exception):
    """Batch does not exist or is not owned by this user."""


class LineNotFoundError(Exception):
    """Import line does not exist on this user's batch."""


class BatchNotEditableError(Exception):
    """Batch is cancelled or otherwise not open for review."""


@dataclass(slots=True)
class LineEdit:
    included: bool | None = None
    category_id: int | None = None
    amount: float | None = None
    tx_date: date | None = None
    description: str | None = None


@dataclass(slots=True)
class MatchHint:
    transaction_id: int
    amount: float
    tx_date: date
    description: str


@dataclass(slots=True)
class ImportLineView:
    id: int
    booking_date: date
    amount: float
    description: str
    raw_snippet: str
    kind: LineKind
    bank_tx_id: str | None
    included: bool
    already_booked: bool
    match_state: MatchState
    linked_transaction_id: int | None
    suggested_category_id: int | None
    category_id: int | None
    category_name: str | None
    committed_transaction_id: int | None
    suggested_match: MatchHint | None


@dataclass(slots=True)
class ImportBatchView:
    id: int
    user_id: int
    source_filename: str
    status: str
    lines: list[ImportLineView]


@dataclass(slots=True)
class ImportSummary:
    batch_id: int
    new_count: int
    need_decision_count: int
    not_expense_count: int
    already_booked_count: int


@dataclass(slots=True)
class OverspendAlert:
    category_id: int
    category_name: str
    first_crossed: bool
    overspent_amount: float
    planned_amount: float
    spent_amount: float


@dataclass(slots=True)
class CommitResult:
    created_transaction_ids: list[int]
    skipped_unchecked: int
    skipped_undecided_matches: int
    skipped_ineligible: int
    overspend_alerts: list[OverspendAlert]
    remaining_line_count: int
    batch_status: str


def _as_date(value: date | datetime | str) -> date:
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    return date.fromisoformat(str(value)[:10])


def _effective_amount(row: dict) -> float:
    if row["edited_amount"] is not None:
        return float(row["edited_amount"])
    return float(row["amount"])


def _effective_date(row: dict) -> date:
    if row["edited_date"] is not None:
        return _as_date(row["edited_date"])
    return _as_date(row["booking_date"])


def _effective_description(row: dict) -> str:
    if row["edited_description"] is not None:
        return str(row["edited_description"])
    return str(row["description"])


def _effective_category_id(row: dict) -> int | None:
    if row["edited_category_id"] is not None:
        return int(row["edited_category_id"])
    if row["suggested_category_id"] is not None:
        return int(row["suggested_category_id"])
    return None


class ImportService:
    def __init__(
        self,
        repo: Repository,
        reader: StatementReader,
        *,
        daily_read_cap: int = DAILY_READ_CAP,
        category_suggester: CategorySuggester | None = None,
    ) -> None:
        self.repo = repo
        self.reader = reader
        self.daily_read_cap = daily_read_cap
        self.category_suggester = category_suggester

    def propose(
        self,
        user_id: int,
        file_bytes: bytes,
        filename: str,
        mime: str,
        *,
        now: datetime | None = None,
    ) -> ImportSummary:
        local_day = self._local_day(user_id, now)
        if self.repo.count_statement_reads(user_id, local_day) >= self.daily_read_cap:
            raise DailyReadCapExceeded()
        lines = self.reader.read(file_bytes, filename, mime)
        self.repo.record_statement_read(user_id, local_day)
        if not lines:
            raise EmptyStatementError()
        batch_id = self.repo.create_import_batch(user_id, filename, BatchStatus.PROCESSING.value)
        claimed_match_ids: list[int] = []
        categories = self._suggest_categories(user_id, lines)
        for line, category_id in zip(lines, categories):
            self._persist_line(user_id, batch_id, line, claimed_match_ids, category_id)
        self.repo.set_import_batch_status(batch_id, BatchStatus.READY.value)
        return self._summarize(user_id, batch_id)

    def get_batch(self, user_id: int, batch_id: int) -> ImportBatchView:
        batch = self.repo.get_import_batch(user_id, batch_id)
        if not batch:
            raise BatchNotFoundError()
        rows = self.repo.list_import_lines(batch_id)
        return ImportBatchView(
            id=int(batch["id"]),
            user_id=int(batch["user_id"]),
            source_filename=str(batch["source_filename"]),
            status=str(batch["status"]),
            lines=[self._to_line_view(user_id, row) for row in rows],
        )

    def update_line(self, user_id: int, batch_id: int, line_id: int, edit: LineEdit) -> None:
        row = self._require_editable_line(user_id, batch_id, line_id)
        fields: dict = {}
        if edit.included is not None:
            fields["included"] = edit.included
        if edit.amount is not None:
            fields["edited_amount"] = edit.amount
        if edit.tx_date is not None:
            fields["edited_date"] = edit.tx_date.isoformat()
        if edit.description is not None:
            fields["edited_description"] = edit.description
        if edit.category_id is not None:
            category = self.repo.get_category_by_id(user_id, edit.category_id)
            if not category or category["archived"]:
                raise LineNotFoundError()
            fields["edited_category_id"] = edit.category_id
        if fields:
            self.repo.update_import_line(int(row["id"]), **fields)

    def link_match(self, user_id: int, batch_id: int, line_id: int, transaction_id: int) -> None:
        row = self._require_editable_line(user_id, batch_id, line_id)
        tx = self.repo.get_transaction(user_id, transaction_id)
        if not tx:
            raise LineNotFoundError()
        self.repo.update_import_line(
            int(row["id"]),
            match_state=MatchState.LINKED.value,
            linked_transaction_id=transaction_id,
            included=False,
        )

    def dismiss_match(self, user_id: int, batch_id: int, line_id: int) -> None:
        row = self._require_editable_line(user_id, batch_id, line_id)
        self.repo.update_import_line(
            int(row["id"]),
            match_state=MatchState.DISMISSED.value,
            linked_transaction_id=None,
        )

    def cancel_batch(self, user_id: int, batch_id: int) -> None:
        batch = self.repo.get_import_batch(user_id, batch_id)
        if not batch:
            raise BatchNotFoundError()
        self.repo.set_import_batch_status(batch_id, BatchStatus.CANCELLED.value)

    def commit(
        self,
        user_id: int,
        batch_id: int,
        line_ids: list[int] | None = None,
    ) -> CommitResult:
        batch = self.repo.get_import_batch(user_id, batch_id)
        if not batch:
            raise BatchNotFoundError()
        if str(batch["status"]) not in {BatchStatus.READY.value, BatchStatus.PROCESSING.value}:
            raise BatchNotEditableError()
        created: list[int] = []
        skipped_unchecked = 0
        skipped_undecided = 0
        skipped_ineligible = 0
        alerts: list[OverspendAlert] = []
        remaining = 0
        only_ids = set(line_ids) if line_ids is not None else None
        for row in self.repo.list_import_lines(batch_id):
            if only_ids is not None and int(row["id"]) not in only_ids:
                if row["committed_transaction_id"] is None and str(row["match_state"]) != MatchState.LINKED.value:
                    remaining += 1
                continue
            if row["committed_transaction_id"] is not None:
                continue
            if str(row["match_state"]) == MatchState.LINKED.value:
                continue
            if str(row["match_state"]) == MatchState.SUGGESTED.value:
                skipped_undecided += 1
                remaining += 1
                continue
            if not row["included"]:
                skipped_unchecked += 1
                remaining += 1
                continue
            result = self._commit_line(user_id, row)
            if result is None:
                skipped_ineligible += 1
                remaining += 1
                continue
            tx_id, overspend = result
            created.append(tx_id)
            if overspend and overspend.first_crossed:
                category = self.repo.get_category_by_id(user_id, _effective_category_id(row) or 0)
                alerts.append(
                    OverspendAlert(
                        category_id=int(category["id"]) if category else 0,
                        category_name=str(category["name"]) if category else "",
                        first_crossed=True,
                        overspent_amount=overspend.overspent_amount,
                        planned_amount=overspend.planned_amount,
                        spent_amount=overspend.spent_amount,
                    )
                )
        status = BatchStatus.READY.value
        if remaining == 0:
            status = BatchStatus.COMPLETED.value
            self.repo.set_import_batch_status(batch_id, status)
        return CommitResult(
            created_transaction_ids=created,
            skipped_unchecked=skipped_unchecked,
            skipped_undecided_matches=skipped_undecided,
            skipped_ineligible=skipped_ineligible,
            overspend_alerts=alerts,
            remaining_line_count=remaining,
            batch_status=status,
        )

    def _commit_line(
        self, user_id: int, row: dict
    ) -> tuple[int, OverspendResult | None] | None:
        amount = _effective_amount(row)
        tx_date = _effective_date(row)
        description = _effective_description(row)
        category_id = _effective_category_id(row)
        if amount <= 0 or category_id is None:
            return None
        category = self.repo.get_category_by_id(user_id, category_id)
        if not category or category["archived"]:
            return None
        raw = str(row["raw_snippet"] or description)
        bank_tx_id = str(row["bank_tx_id"]) if row["bank_tx_id"] else None
        tx_id = self.repo.add_transaction(
            user_id=user_id,
            category_id=category_id,
            amount=amount,
            tx_date=tx_date,
            description=description,
            raw_text=raw,
            bank_tx_id=bank_tx_id,
        )
        self.repo.update_import_line(
            int(row["id"]),
            committed_transaction_id=tx_id,
            included=False,
        )
        overspend = evaluate_overspend(self.repo, user_id, category_id, tx_date.year, tx_date.month)
        return tx_id, overspend

    def _suggest_categories(self, user_id: int, lines: list[StatementLine]) -> list[int | None]:
        ids: list[int | None] = []
        missing: list[int] = []
        for index, line in enumerate(lines):
            if line.kind != LineKind.EXPENSE:
                ids.append(None)
                continue
            category = pick_category(self.repo, user_id, line.description)
            if category:
                ids.append(int(category["id"]))
            else:
                ids.append(None)
                missing.append(index)
        if missing and self.category_suggester:
            catalog = self.repo.list_categories(user_id, include_archived=False)
            names = [str(row["name"]) for row in catalog]
            by_name = {str(row["name"]).lower(): int(row["id"]) for row in catalog}
            guessed = self.category_suggester.suggest_categories(
                [lines[index].description for index in missing], names
            )
            for index, name in zip(missing, guessed):
                if not name:
                    continue
                category_id = by_name.get(name.lower())
                if category_id is not None:
                    ids[index] = category_id
        return ids

    def _persist_line(
        self,
        user_id: int,
        batch_id: int,
        line: StatementLine,
        claimed_match_ids: list[int],
        suggested_category_id: int | None,
    ) -> None:
        already_booked = False
        if line.bank_tx_id:
            existing = self.repo.find_transaction_by_bank_tx_id(user_id, line.bank_tx_id)
            already_booked = existing is not None
        is_expense = line.kind == LineKind.EXPENSE
        included = is_expense and not already_booked
        if already_booked:
            suggested_category_id = None
        match_state = MatchState.NONE.value
        linked_id = None
        if is_expense and not already_booked:
            matches = self.repo.find_possible_matches(
                user_id,
                line.booking_date,
                line.amount,
                exclude_ids=tuple(claimed_match_ids),
                date_slop_days=DATE_SLOP_DAYS,
                amount_slop=AMOUNT_SLOP,
            )
            if matches:
                match_state = MatchState.SUGGESTED.value
                linked_id = int(matches[0]["id"])
                claimed_match_ids.append(linked_id)
        self.repo.add_import_line(
            batch_id,
            line.booking_date,
            line.amount,
            line.description,
            line.raw_snippet,
            line.kind.value,
            included,
            bank_tx_id=line.bank_tx_id,
            suggested_category_id=suggested_category_id,
            already_booked=already_booked,
            match_state=match_state,
            linked_transaction_id=linked_id,
        )

    def _summarize(self, user_id: int, batch_id: int) -> ImportSummary:
        view = self.get_batch(user_id, batch_id)
        new_count = 0
        need_decision = 0
        not_expense = 0
        already_booked = 0
        for line in view.lines:
            if line.already_booked:
                already_booked += 1
            elif line.match_state == MatchState.SUGGESTED:
                need_decision += 1
            elif line.kind != LineKind.EXPENSE:
                not_expense += 1
            elif line.included:
                new_count += 1
            else:
                not_expense += 1
        return ImportSummary(
            batch_id=batch_id,
            new_count=new_count,
            need_decision_count=need_decision,
            not_expense_count=not_expense,
            already_booked_count=already_booked,
        )

    def _to_line_view(self, user_id: int, row: dict) -> ImportLineView:
        category_id = _effective_category_id(row)
        category_name = None
        if category_id is not None:
            category = self.repo.get_category_by_id(user_id, category_id)
            if category:
                category_name = str(category["name"])
        match_state = MatchState(str(row["match_state"]))
        suggested_match = None
        linked_id = int(row["linked_transaction_id"]) if row["linked_transaction_id"] else None
        if match_state == MatchState.SUGGESTED and linked_id is not None:
            tx = self.repo.get_transaction(user_id, linked_id)
            if tx:
                suggested_match = MatchHint(
                    transaction_id=int(tx["id"]),
                    amount=float(tx["amount"]),
                    tx_date=_as_date(tx["tx_date"]),
                    description=str(tx["description"]),
                )
        return ImportLineView(
            id=int(row["id"]),
            booking_date=_effective_date(row),
            amount=_effective_amount(row),
            description=_effective_description(row),
            raw_snippet=str(row["raw_snippet"]),
            kind=LineKind(str(row["kind"])),
            bank_tx_id=str(row["bank_tx_id"]) if row["bank_tx_id"] else None,
            included=bool(row["included"]),
            already_booked=bool(row["already_booked"]),
            match_state=match_state,
            linked_transaction_id=linked_id if match_state == MatchState.LINKED else None,
            suggested_category_id=(
                int(row["suggested_category_id"]) if row["suggested_category_id"] else None
            ),
            category_id=category_id,
            category_name=category_name,
            committed_transaction_id=(
                int(row["committed_transaction_id"]) if row["committed_transaction_id"] else None
            ),
            suggested_match=suggested_match,
        )

    def _require_editable_line(self, user_id: int, batch_id: int, line_id: int) -> dict:
        batch = self.repo.get_import_batch(user_id, batch_id)
        if not batch:
            raise BatchNotFoundError()
        if str(batch["status"]) not in {BatchStatus.READY.value, BatchStatus.PROCESSING.value}:
            raise BatchNotEditableError()
        row = self.repo.get_import_line(user_id, batch_id, line_id)
        if not row:
            raise LineNotFoundError()
        return row

    def _local_day(self, user_id: int, now: datetime | None) -> date:
        user = self.repo.get_user_by_id(user_id)
        timezone_name = str(user["timezone"]) if user and user["timezone"] else "UTC"
        clock = now or datetime.now(tz=ZoneInfo(timezone_name))
        if clock.tzinfo is None:
            clock = clock.replace(tzinfo=ZoneInfo("UTC"))
        return clock.astimezone(ZoneInfo(timezone_name)).date()
