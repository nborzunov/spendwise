from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime
from enum import Enum


class IncomeMode(str, Enum):
    FIXED = "fixed"
    MONTHLY_CONFIRMATION = "monthly_confirmation"


class CategoryType(str, Enum):
    MANDATORY = "mandatory"
    OPTIONAL = "optional"
    SAVING = "saving"


class LineKind(str, Enum):
    EXPENSE = "expense"
    CREDIT = "credit"
    SALARY = "salary"
    TRANSFER = "transfer"
    OTHER = "other"


class BatchStatus(str, Enum):
    PROCESSING = "processing"
    READY = "ready"
    CANCELLED = "cancelled"
    COMPLETED = "completed"


class MatchState(str, Enum):
    NONE = "none"
    SUGGESTED = "suggested"
    LINKED = "linked"
    DISMISSED = "dismissed"


@dataclass(slots=True)
class User:
    id: int
    telegram_user_id: int
    timezone: str | None
    currency: str
    weekly_report_day: int
    setup_completed: bool
    created_at: datetime
    updated_at: datetime


@dataclass(slots=True)
class IncomeSetting:
    user_id: int
    mode: IncomeMode
    fixed_amount: float | None
    updated_at: datetime


@dataclass(slots=True)
class MonthlyIncome:
    user_id: int
    year: int
    month: int
    amount: float
    created_at: datetime
    updated_at: datetime


@dataclass(slots=True)
class Category:
    id: int
    user_id: int
    name: str
    planned_amount: float
    category_type: CategoryType
    archived: bool
    created_at: datetime
    updated_at: datetime


@dataclass(slots=True)
class Transaction:
    id: int
    user_id: int
    category_id: int
    amount: float
    tx_date: date
    description: str
    raw_text: str
    created_at: datetime
    updated_at: datetime
    bank_tx_id: str | None = None


@dataclass(slots=True)
class OverspendState:
    user_id: int
    category_id: int
    year: int
    month: int
    crossed_once: bool
    updated_at: datetime
