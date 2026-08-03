from __future__ import annotations

from calendar import monthrange
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from finance_tracker.repositories import Repository
from finance_tracker.services.savings import compute_savings


def _fmt_amount(value: float) -> str:
    formatted = f"{value:.2f}"
    if formatted.endswith("00"):
        return formatted[:-3]
    if formatted.endswith("0"):
        return formatted[:-1]
    return formatted


@dataclass(slots=True)
class CategoryReportRow:
    category_name: str
    category_type: str
    planned: float
    spent: float
    tx_count: int
    overspent: bool


@dataclass(slots=True)
class ReportPayload:
    title: str
    period_start: datetime
    period_end: datetime
    income_month: float | None
    monthly_savings: float | None
    daily_savings: float | None
    spendings_actual: float | None
    investments_total: float | None
    rows: list[CategoryReportRow]
    overspent_rows: list[CategoryReportRow]
    spent_change_vs_prev_month: float | None = None
    saved_change_vs_prev_month: float | None = None


def weekly_window(now: datetime) -> tuple[datetime, datetime]:
    days_since_sunday = (now.weekday() + 1) % 7
    current_sunday = (now - timedelta(days=days_since_sunday)).date()
    end_dt = datetime.combine(current_sunday, time(hour=8), tzinfo=now.tzinfo)
    if now < end_dt:
        end_dt = end_dt - timedelta(days=7)
    start_dt = end_dt - timedelta(days=7)
    return start_dt, end_dt


def period_rows(
    repo: Repository,
    user_id: int,
    period_start_date: date,
    period_end_date_exclusive: date,
) -> list[CategoryReportRow]:
    raw = repo.period_spend_by_category(user_id, period_start_date, period_end_date_exclusive)
    rows: list[CategoryReportRow] = []
    for row in raw:
        planned = float(row["planned_amount"])
        spent = float(row["spent"])
        tx_count = int(row["tx_count"])
        category_type = str(row["category_type"])
        overspent = spent > planned and category_type != "saving"
        if row["archived"]:
            continue
        rows.append(
            CategoryReportRow(
                category_name=str(row["name"]),
                category_type=category_type,
                planned=planned,
                spent=spent,
                tx_count=tx_count,
                overspent=overspent,
            )
        )
    return rows


def build_weekly_report(repo: Repository, user_id: int, now: datetime, timezone: str) -> ReportPayload:
    tz = ZoneInfo(timezone)
    local_now = now.astimezone(tz)
    start_dt, end_dt = weekly_window(local_now)
    rows = period_rows(repo, user_id, start_dt.date(), end_dt.date() + timedelta(days=1))
    savings = compute_savings(repo, user_id, local_now.date())
    return ReportPayload(
        title="Weekly Report",
        period_start=start_dt,
        period_end=end_dt,
        income_month=savings.income_month if savings else None,
        monthly_savings=savings.monthly_savings if savings else None,
        daily_savings=savings.daily_savings if savings else None,
        spendings_actual=savings.spendings_actual if savings else None,
        investments_total=savings.investments_total if savings else None,
        rows=rows,
        overspent_rows=[r for r in rows if r.overspent],
    )


def build_daily_report(repo: Repository, user_id: int, now: datetime, timezone: str) -> ReportPayload:
    tz = ZoneInfo(timezone)
    local_now = now.astimezone(tz)
    d = local_now.date()
    current_month_start = date(d.year, d.month, 1)
    if d.month == 12:
        next_month_start = date(d.year + 1, 1, 1)
    else:
        next_month_start = date(d.year, d.month + 1, 1)
    month_start_dt = datetime.combine(current_month_start, time.min, tzinfo=tz)
    month_end_dt = datetime.combine(next_month_start, time.min, tzinfo=tz)
    rows = period_rows(repo, user_id, current_month_start, next_month_start)
    savings = compute_savings(repo, user_id, local_now.date())
    return ReportPayload(
        title="Daily Report",
        period_start=month_start_dt,
        period_end=month_end_dt,
        income_month=savings.income_month if savings else None,
        monthly_savings=savings.monthly_savings if savings else None,
        daily_savings=savings.daily_savings if savings else None,
        spendings_actual=savings.spendings_actual if savings else None,
        investments_total=savings.investments_total if savings else None,
        rows=rows,
        overspent_rows=[r for r in rows if r.overspent],
    )


def build_monthly_report(
    repo: Repository,
    user_id: int,
    now: datetime,
    timezone: str,
    target_year: int | None = None,
    target_month: int | None = None,
) -> ReportPayload:
    tz = ZoneInfo(timezone)
    local_now = now.astimezone(tz)
    year = target_year if target_year is not None else local_now.year
    month = target_month if target_month is not None else local_now.month
    is_past = (year, month) != (local_now.year, local_now.month)

    current_month_start = date(year, month, 1)
    if month == 12:
        next_month_start = date(year + 1, 1, 1)
        prev_month_start = date(year, 11, 1)
    elif month == 1:
        next_month_start = date(year, 2, 1)
        prev_month_start = date(year - 1, 12, 1)
    else:
        next_month_start = date(year, month + 1, 1)
        prev_month_start = date(year, month - 1, 1)

    rows = period_rows(repo, user_id, current_month_start, next_month_start)
    if is_past:
        ref_date = date(year, month, monthrange(year, month)[1])
        title = f"Monthly Report — {current_month_start.strftime('%B %Y')}"
    else:
        ref_date = local_now.date()
        title = "Monthly Report"
    savings = compute_savings(repo, user_id, ref_date)
    prev_rows = period_rows(repo, user_id, prev_month_start, current_month_start)
    spent_current = sum(r.spent for r in rows if r.category_type != "saving")
    spent_prev = sum(r.spent for r in prev_rows if r.category_type != "saving")
    prev_end_date = current_month_start - timedelta(days=1)
    prev_savings = compute_savings(repo, user_id, prev_end_date)
    return ReportPayload(
        title=title,
        period_start=datetime.combine(current_month_start, time.min, tzinfo=tz),
        period_end=datetime.combine(next_month_start, time.min, tzinfo=tz),
        income_month=savings.income_month if savings else None,
        monthly_savings=savings.monthly_savings if savings else None,
        daily_savings=savings.daily_savings if savings else None,
        spendings_actual=savings.spendings_actual if savings else None,
        investments_total=savings.investments_total if savings else None,
        rows=rows,
        overspent_rows=[r for r in rows if r.overspent],
        spent_change_vs_prev_month=spent_current - spent_prev,
        saved_change_vs_prev_month=(
            (savings.monthly_savings if savings else 0.0)
            - (prev_savings.monthly_savings if prev_savings else 0.0)
        ),
    )


def render_report(payload: ReportPayload, currency: str) -> str:
    lines = [f"📊 <b>{payload.title}</b>"]
    lines.append(
        f"🗓️ <b>Period:</b> {payload.period_start.strftime('%Y-%m-%d')} - {payload.period_end.strftime('%Y-%m-%d')}"
    )
    if payload.spendings_actual is not None:
        lines.append(
            f"💸 <b>Spendings:</b> {_fmt_amount(payload.spendings_actual)} {currency}"
        )
    if payload.monthly_savings is not None and payload.daily_savings is not None:
        lines.append(f"🏦 <b>Monthly savings:</b> {_fmt_amount(payload.monthly_savings)} {currency}")
        lines.append(f"📅 <b>Daily savings:</b> {_fmt_amount(payload.daily_savings)} {currency}")
    if payload.investments_total is not None:
        lines.append(
            f"📈 <b>Investments:</b> {_fmt_amount(payload.investments_total)} {currency}"
        )
    spending_rows = [r for r in payload.rows if r.category_type != "saving"]
    investment_rows = [r for r in payload.rows if r.category_type == "saving"]

    lines.append("")
    lines.append("🧾 <b>Categories (actual/planned)</b>")
    if not spending_rows:
        lines.append("• No categories in this period")
    for row in spending_rows:
        name = row.category_name
        if row.tx_count == 0:
            name = f"<s>{name}</s>"
        suffix = ""
        if row.overspent:
            overspent_pct = (
                ((row.spent - row.planned) / row.planned) * 100.0
                if row.planned > 0
                else 100.0
            )
            suffix = f" ({overspent_pct:.0f}% overspent)"
            name = f"🔴 {name}"
        lines.append(
            f"• {name}: {_fmt_amount(row.spent)}/{_fmt_amount(row.planned)} {currency}{suffix}"
        )

    if investment_rows:
        lines.append("")
        lines.append("📈 <b>Investments (actual/target)</b>")
        for row in investment_rows:
            name = row.category_name
            if row.tx_count == 0:
                name = f"<s>{name}</s>"
            lines.append(
                f"• {name}: {_fmt_amount(row.spent)}/{_fmt_amount(row.planned)} {currency}"
            )
    if payload.spent_change_vs_prev_month is not None:
        lines.append(
            f"↕️ <b>Spent vs previous month:</b> {payload.spent_change_vs_prev_month:+.2f}".replace(
                ".00", ""
            )
            + f" {currency}"
        )
    if payload.saved_change_vs_prev_month is not None:
        lines.append(
            f"↕️ <b>Saved vs previous month:</b> {payload.saved_change_vs_prev_month:+.2f}".replace(
                ".00", ""
            )
            + f" {currency}"
        )
    return "\n".join(lines)
