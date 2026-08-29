from datetime import date, datetime
from zoneinfo import ZoneInfo

import pytest

from finance_tracker.db import db_session
from finance_tracker.domain import LineKind, MatchState
from finance_tracker.repositories import Repository
from finance_tracker.services.import_service import (
    BatchNotFoundError,
    DailyReadCapExceeded,
    ImportService,
    LineEdit,
)
from finance_tracker.services.statement_reader import (
    EmptyStatementError,
    StatementLine,
    UnreadableStatementError,
)

from tests.fakes import FakeStatementReader


def _service(repo: Repository, lines: list[StatementLine], **kwargs) -> ImportService:
    return ImportService(repo, FakeStatementReader(lines), **kwargs)


def _lidl_and_salary() -> list[StatementLine]:
    return [
        StatementLine(
            booking_date=date(2026, 5, 3),
            amount=12.5,
            description="LIDL extra food",
            raw_snippet="03.05 LIDL extra food -12,50",
            kind=LineKind.EXPENSE,
            bank_tx_id="bank-1",
        ),
        StatementLine(
            booking_date=date(2026, 5, 1),
            amount=2500.0,
            description="ACME payroll",
            raw_snippet="01.05 ACME payroll +2500,00",
            kind=LineKind.SALARY,
            bank_tx_id="bank-2",
        ),
    ]


def test_propose_persists_every_line_including_non_expenses(seeded_user: tuple) -> None:
    db_path, user_id = seeded_user
    with db_session(db_path) as conn:
        repo = Repository(conn)
        service = _service(repo, _lidl_and_salary())
        summary = service.propose(user_id, b"csv", "may.csv", "text/csv")
        batch = service.get_batch(user_id, summary.batch_id)
        assert batch.user_id == user_id
        assert batch.source_filename == "may.csv"
        assert batch.status == "ready"
        assert [line.description for line in batch.lines] == ["LIDL extra food", "ACME payroll"]
        assert [line.kind for line in batch.lines] == [LineKind.EXPENSE, LineKind.SALARY]
        assert batch.lines[0].included is True
        assert batch.lines[1].included is False
        assert summary.new_count == 1
        assert summary.not_expense_count == 1


def test_commit_creates_checked_expenses_and_skips_salary(seeded_user: tuple) -> None:
    db_path, user_id = seeded_user
    with db_session(db_path) as conn:
        repo = Repository(conn)
        income_before = repo.get_income_setting(user_id)
        month_income_before = repo.get_monthly_income(user_id, 2026, 5)
        service = _service(repo, _lidl_and_salary())
        summary = service.propose(user_id, b"csv", "may.csv", "text/csv")
        result = service.commit(user_id, summary.batch_id)
        txs = repo.list_month_transactions(user_id, 2026, 5)
        assert len(result.created_transaction_ids) == 1
        assert len(txs) == 1
        assert float(txs[0]["amount"]) == 12.5
        assert txs[0]["description"] == "LIDL extra food"
        assert txs[0]["category_name"] == "food"
        assert txs[0]["bank_tx_id"] == "bank-1"
        assert repo.get_income_setting(user_id) == income_before
        assert repo.get_monthly_income(user_id, 2026, 5) == month_income_before


def test_commit_does_not_write_unchecked_credits(seeded_user: tuple) -> None:
    db_path, user_id = seeded_user
    lines = [
        StatementLine(
            booking_date=date(2026, 5, 4),
            amount=20.0,
            description="Refund",
            raw_snippet="refund +20",
            kind=LineKind.CREDIT,
        ),
        StatementLine(
            booking_date=date(2026, 5, 4),
            amount=100.0,
            description="Transfer to savings",
            raw_snippet="xfer -100",
            kind=LineKind.TRANSFER,
        ),
    ]
    with db_session(db_path) as conn:
        repo = Repository(conn)
        service = _service(repo, lines)
        summary = service.propose(user_id, b"x", "x.csv", "text/csv")
        result = service.commit(user_id, summary.batch_id)
        assert result.created_transaction_ids == []
        assert repo.list_month_transactions(user_id, 2026, 5) == []


def test_commit_fires_overspend_on_first_crossing(seeded_user: tuple) -> None:
    db_path, user_id = seeded_user
    lines = [
        StatementLine(
            booking_date=date(2026, 5, 10),
            amount=350.0,
            description="weekly food shop",
            raw_snippet="food 350",
            kind=LineKind.EXPENSE,
        )
    ]
    with db_session(db_path) as conn:
        repo = Repository(conn)
        service = _service(repo, lines)
        summary = service.propose(user_id, b"x", "x.csv", "text/csv")
        result = service.commit(user_id, summary.batch_id)
        assert len(result.created_transaction_ids) == 1
        assert len(result.overspend_alerts) == 1
        alert = result.overspend_alerts[0]
        assert alert.first_crossed is True
        assert alert.category_name == "food"
        assert alert.overspent_amount == 50.0


def test_edits_apply_before_commit(seeded_user: tuple) -> None:
    db_path, user_id = seeded_user
    with db_session(db_path) as conn:
        repo = Repository(conn)
        clothes = repo.get_category_by_name(user_id, "clothes")
        assert clothes is not None
        service = _service(repo, _lidl_and_salary())
        summary = service.propose(user_id, b"x", "x.csv", "text/csv")
        batch = service.get_batch(user_id, summary.batch_id)
        expense = batch.lines[0]
        service.update_line(
            user_id,
            summary.batch_id,
            expense.id,
            LineEdit(
                category_id=int(clothes["id"]),
                amount=13.0,
                tx_date=date(2026, 5, 4),
                description="lidl bread",
            ),
        )
        service.commit(user_id, summary.batch_id)
        txs = repo.list_month_transactions(user_id, 2026, 5)
        assert float(txs[0]["amount"]) == 13.0
        assert txs[0]["tx_date"] == date(2026, 5, 4) or str(txs[0]["tx_date"]) == "2026-05-04"
        assert txs[0]["description"] == "lidl bread"
        assert txs[0]["category_name"] == "clothes"


def test_checked_credit_without_category_is_not_a_transaction(seeded_user: tuple) -> None:
    db_path, user_id = seeded_user
    lines = [
        StatementLine(
            booking_date=date(2026, 5, 4),
            amount=20.0,
            description="Refund",
            raw_snippet="refund +20",
            kind=LineKind.CREDIT,
        )
    ]
    with db_session(db_path) as conn:
        repo = Repository(conn)
        service = _service(repo, lines)
        summary = service.propose(user_id, b"x", "x.csv", "text/csv")
        batch = service.get_batch(user_id, summary.batch_id)
        service.update_line(
            user_id, summary.batch_id, batch.lines[0].id, LineEdit(included=True)
        )
        result = service.commit(user_id, summary.batch_id)
        assert result.created_transaction_ids == []
        assert result.skipped_ineligible == 1


def test_partial_commit_leaves_remaining_lines(seeded_user: tuple) -> None:
    db_path, user_id = seeded_user
    lines = [
        StatementLine(
            booking_date=date(2026, 5, 3),
            amount=12.5,
            description="food market",
            raw_snippet="food 12.5",
            kind=LineKind.EXPENSE,
            bank_tx_id="a",
        ),
        StatementLine(
            booking_date=date(2026, 5, 4),
            amount=8.0,
            description="food bakery",
            raw_snippet="food 8",
            kind=LineKind.EXPENSE,
            bank_tx_id="b",
        ),
    ]
    with db_session(db_path) as conn:
        repo = Repository(conn)
        service = _service(repo, lines)
        summary = service.propose(user_id, b"x", "x.csv", "text/csv")
        batch = service.get_batch(user_id, summary.batch_id)
        service.update_line(
            user_id, summary.batch_id, batch.lines[1].id, LineEdit(included=False)
        )
        result = service.commit(user_id, summary.batch_id)
        assert len(result.created_transaction_ids) == 1
        assert result.batch_status == "ready"
        leftover = service.get_batch(user_id, summary.batch_id)
        assert leftover.lines[1].committed_transaction_id is None
        assert leftover.lines[1].included is False


def test_match_hint_is_never_auto_linked(seeded_user: tuple) -> None:
    db_path, user_id = seeded_user
    with db_session(db_path) as conn:
        repo = Repository(conn)
        food = repo.get_category_by_name(user_id, "food")
        assert food is not None
        existing_id = repo.add_transaction(
            user_id, int(food["id"]), 12.0, date(2026, 5, 2), "lidl", "12 food"
        )
        service = _service(repo, _lidl_and_salary())
        summary = service.propose(user_id, b"x", "x.csv", "text/csv")
        batch = service.get_batch(user_id, summary.batch_id)
        expense = batch.lines[0]
        assert expense.match_state == MatchState.SUGGESTED
        assert expense.suggested_match is not None
        assert expense.suggested_match.transaction_id == existing_id
        result = service.commit(user_id, summary.batch_id)
        assert result.created_transaction_ids == []
        assert result.skipped_undecided_matches == 1
        assert len(repo.list_month_transactions(user_id, 2026, 5)) == 1


def test_dismiss_match_allows_creating_new_expense(seeded_user: tuple) -> None:
    db_path, user_id = seeded_user
    with db_session(db_path) as conn:
        repo = Repository(conn)
        food = repo.get_category_by_name(user_id, "food")
        assert food is not None
        repo.add_transaction(user_id, int(food["id"]), 12.0, date(2026, 5, 2), "lidl", "12 food")
        service = _service(repo, _lidl_and_salary())
        summary = service.propose(user_id, b"x", "x.csv", "text/csv")
        batch = service.get_batch(user_id, summary.batch_id)
        service.dismiss_match(user_id, summary.batch_id, batch.lines[0].id)
        result = service.commit(user_id, summary.batch_id)
        assert len(result.created_transaction_ids) == 1
        assert len(repo.list_month_transactions(user_id, 2026, 5)) == 2


def test_link_match_does_not_create_a_second_transaction(seeded_user: tuple) -> None:
    db_path, user_id = seeded_user
    with db_session(db_path) as conn:
        repo = Repository(conn)
        food = repo.get_category_by_name(user_id, "food")
        assert food is not None
        existing_id = repo.add_transaction(
            user_id, int(food["id"]), 12.0, date(2026, 5, 2), "lidl", "12 food"
        )
        service = _service(repo, _lidl_and_salary())
        summary = service.propose(user_id, b"x", "x.csv", "text/csv")
        batch = service.get_batch(user_id, summary.batch_id)
        service.link_match(user_id, summary.batch_id, batch.lines[0].id, existing_id)
        result = service.commit(user_id, summary.batch_id)
        assert result.created_transaction_ids == []
        txs = repo.list_month_transactions(user_id, 2026, 5)
        assert len(txs) == 1
        assert int(txs[0]["id"]) == existing_id


def test_repeated_bank_tx_id_starts_already_booked(seeded_user: tuple) -> None:
    db_path, user_id = seeded_user
    with db_session(db_path) as conn:
        repo = Repository(conn)
        service = _service(repo, _lidl_and_salary())
        first = service.propose(user_id, b"x", "x.csv", "text/csv")
        service.commit(user_id, first.batch_id)
        second = service.propose(user_id, b"x", "june.csv", "text/csv")
        batch = service.get_batch(user_id, second.batch_id)
        assert batch.lines[0].already_booked is True
        assert batch.lines[0].included is False
        result = service.commit(user_id, second.batch_id)
        assert result.created_transaction_ids == []
        assert len(repo.list_month_transactions(user_id, 2026, 5)) == 1


def test_sixth_read_is_rejected_before_reader_runs(seeded_user: tuple) -> None:
    db_path, user_id = seeded_user
    lines = [
        StatementLine(
            booking_date=date(2026, 5, 3),
            amount=5.0,
            description="food snack",
            raw_snippet="5 food",
            kind=LineKind.EXPENSE,
        )
    ]
    now = datetime(2026, 5, 10, 12, 0, tzinfo=ZoneInfo("Europe/Berlin"))
    with db_session(db_path) as conn:
        repo = Repository(conn)
        reader = FakeStatementReader(lines)
        service = ImportService(repo, reader, daily_read_cap=5)
        for index in range(5):
            service.propose(user_id, b"x", f"{index}.csv", "text/csv", now=now)
        assert len(reader.calls) == 5
        with pytest.raises(DailyReadCapExceeded):
            service.propose(user_id, b"x", "sixth.csv", "text/csv", now=now)
        assert len(reader.calls) == 5
        assert repo.list_month_transactions(user_id, 2026, 5) == []


def test_empty_statement_creates_no_transactions(seeded_user: tuple) -> None:
    db_path, user_id = seeded_user
    with db_session(db_path) as conn:
        repo = Repository(conn)
        service = _service(repo, [])
        with pytest.raises(EmptyStatementError):
            service.propose(user_id, b"", "empty.csv", "text/csv")
        assert repo.list_month_transactions(user_id, 2026, 5) == []


def test_unreadable_statement_creates_no_transactions(seeded_user: tuple) -> None:
    db_path, user_id = seeded_user
    with db_session(db_path) as conn:
        repo = Repository(conn)
        reader = FakeStatementReader(error=UnreadableStatementError("bad pdf"))
        service = ImportService(repo, reader)
        with pytest.raises(UnreadableStatementError):
            service.propose(user_id, b"%PDF", "bad.pdf", "application/pdf")
        assert repo.list_month_transactions(user_id, 2026, 5) == []
        assert len(reader.calls) == 1


def test_unreadable_read_does_not_consume_daily_cap(seeded_user: tuple) -> None:
    db_path, user_id = seeded_user
    now = datetime(2026, 5, 10, 12, 0, tzinfo=ZoneInfo("Europe/Berlin"))
    with db_session(db_path) as conn:
        repo = Repository(conn)
        reader = FakeStatementReader(error=UnreadableStatementError("bad pdf"))
        service = ImportService(repo, reader, daily_read_cap=1)
        with pytest.raises(UnreadableStatementError):
            service.propose(user_id, b"%PDF", "bad.pdf", "application/pdf", now=now)
        reader.error = None
        reader.lines = _lidl_and_salary()
        summary = service.propose(user_id, b"x", "ok.csv", "text/csv", now=now)
        assert summary.new_count == 1


def test_commit_one_line_leaves_the_other(seeded_user: tuple) -> None:
    db_path, user_id = seeded_user
    lines = [
        StatementLine(
            booking_date=date(2026, 5, 3),
            amount=12.5,
            description="food market",
            raw_snippet="food 12.5",
            kind=LineKind.EXPENSE,
            bank_tx_id="a",
        ),
        StatementLine(
            booking_date=date(2026, 5, 4),
            amount=8.0,
            description="food bakery",
            raw_snippet="food 8",
            kind=LineKind.EXPENSE,
            bank_tx_id="b",
        ),
    ]
    with db_session(db_path) as conn:
        repo = Repository(conn)
        service = _service(repo, lines)
        summary = service.propose(user_id, b"x", "x.csv", "text/csv")
        batch = service.get_batch(user_id, summary.batch_id)
        result = service.commit(user_id, summary.batch_id, line_ids=[batch.lines[0].id])
        assert len(result.created_transaction_ids) == 1
        leftover = service.get_batch(user_id, summary.batch_id)
        assert leftover.lines[0].committed_transaction_id is not None
        assert leftover.lines[1].committed_transaction_id is None


def test_propose_does_not_create_categories(seeded_user: tuple) -> None:
    db_path, user_id = seeded_user
    lines = [
        StatementLine(
            booking_date=date(2026, 5, 3),
            amount=9.0,
            description="unknown merchant xyz",
            raw_snippet="xyz 9",
            kind=LineKind.EXPENSE,
        )
    ]
    with db_session(db_path) as conn:
        repo = Repository(conn)
        before = [row["name"] for row in repo.list_categories(user_id, include_archived=True)]
        service = _service(repo, lines)
        summary = service.propose(user_id, b"x", "x.csv", "text/csv")
        batch = service.get_batch(user_id, summary.batch_id)
        after = [row["name"] for row in repo.list_categories(user_id, include_archived=True)]
        assert after == before
        assert batch.lines[0].category_id is None


def test_other_user_cannot_load_batch(seeded_user: tuple) -> None:
    db_path, user_id = seeded_user
    with db_session(db_path) as conn:
        repo = Repository(conn)
        other_id = repo.upsert_user(telegram_user_id=2002, timezone="Europe/Berlin")
        service = _service(repo, _lidl_and_salary())
        summary = service.propose(user_id, b"x", "x.csv", "text/csv")
        with pytest.raises(BatchNotFoundError):
            service.get_batch(other_id, summary.batch_id)
        with pytest.raises(BatchNotFoundError):
            service.commit(other_id, summary.batch_id)


def test_suggester_cannot_invent_a_category(seeded_user: tuple) -> None:
    db_path, user_id = seeded_user

    class InventingSuggester:
        def suggest_categories(self, descriptions: list[str], category_names: list[str]) -> list[str | None]:
            return ["brand-new-from-model"] * len(descriptions)

    lines = [
        StatementLine(
            booking_date=date(2026, 5, 3),
            amount=9.0,
            description="unknown merchant xyz",
            raw_snippet="xyz 9",
            kind=LineKind.EXPENSE,
        )
    ]
    with db_session(db_path) as conn:
        repo = Repository(conn)
        before = [row["name"] for row in repo.list_categories(user_id, include_archived=True)]
        service = ImportService(
            repo, FakeStatementReader(lines), category_suggester=InventingSuggester()
        )
        summary = service.propose(user_id, b"x", "x.csv", "text/csv")
        batch = service.get_batch(user_id, summary.batch_id)
        after = [row["name"] for row in repo.list_categories(user_id, include_archived=True)]
        assert after == before
        assert batch.lines[0].category_id is None
        assert "brand-new-from-model" not in after
