from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from io import BytesIO
from zoneinfo import ZoneInfo, available_timezones

from telegram import BotCommand, InlineKeyboardButton, InlineKeyboardMarkup, Update, WebAppInfo
from telegram.error import Conflict, NetworkError, RetryAfter, TimedOut
from telegram.ext import (
    Application,
    CallbackQueryHandler,
    CommandHandler,
    ContextTypes,
    MessageHandler,
    filters,
)

from finance_tracker.config import Settings
from finance_tracker.db import db_session, init_db
from finance_tracker.domain import CategoryType, IncomeMode
from finance_tracker.repositories import Repository
from finance_tracker.services.categorizer import SimpleCategorizer, pick_category
from finance_tracker.services.gemini_reader import GeminiStatementReader
from finance_tracker.services.import_service import (
    BatchNotFoundError,
    DailyReadCapExceeded,
    ImportService,
    ImportSummary,
)
from finance_tracker.services.overspend import evaluate_overspend, rebuild_month_overspend_states
from finance_tracker.services.parser import (
    parse_category_line,
    parse_category_lines,
    parse_expense_input,
)
from finance_tracker.services.menu import get_menu_buttons
from finance_tracker.services.reports import (
    build_daily_report,
    build_monthly_report,
    build_weekly_report,
    render_report,
)
from finance_tracker.services.scheduler import is_monthly_send_time
from finance_tracker.services.setup import ensure_profile_completion, resolve_month_income
from finance_tracker.services.statement_files import StatementFileError, validate_statement_document
from finance_tracker.services.statement_reader import (
    EmptyStatementError,
    StatementReader,
    UnreadableStatementError,
)
from finance_tracker.webapp import start_web_site

logger = logging.getLogger(__name__)


def is_transient_telegram_error(error: BaseException | None) -> bool:
    return isinstance(error, (Conflict, NetworkError, RetryAfter, TimedOut))


_NOTABLE_CITIES: tuple[str, ...] = (
    "London", "Dublin", "Lisbon", "Reykjavik",
    "Berlin", "Paris", "Madrid", "Rome", "Amsterdam", "Brussels", "Vienna",
    "Stockholm", "Oslo", "Copenhagen", "Warsaw", "Prague", "Budapest", "Zurich",
    "Athens", "Helsinki", "Bucharest", "Sofia", "Riga", "Tallinn", "Vilnius",
    "Kyiv", "Istanbul", "Moscow", "Minsk",
    "Jerusalem", "Cairo", "Dubai", "Tehran", "Riyadh", "Baghdad", "Doha",
    "Baku", "Tbilisi", "Yerevan", "Karachi", "Tashkent", "Almaty",
    "Mumbai", "Kolkata", "Delhi", "Dhaka", "Kathmandu", "Colombo",
    "Bangkok", "Jakarta", "Singapore", "Kuala Lumpur", "Manila", "Hong Kong",
    "Shanghai", "Beijing", "Taipei", "Seoul", "Tokyo",
    "Sydney", "Melbourne", "Brisbane", "Perth", "Auckland", "Wellington", "Fiji",
    "Honolulu", "Anchorage",
    "Los Angeles", "Vancouver", "Denver", "Phoenix", "Chicago", "Mexico City",
    "New York", "Toronto", "Montreal", "Havana", "Bogota", "Lima",
    "Caracas", "Santiago", "Buenos Aires", "Sao Paulo", "Montevideo",
    "Johannesburg", "Nairobi", "Lagos", "Accra", "Casablanca", "Algiers", "Tunis",
)
_NOTABLE_CITY_RANK: dict[str, int] = {city: idx for idx, city in enumerate(_NOTABLE_CITIES)}


@dataclass
class PendingCategoryCreate:
    step: str
    name: str | None = None
    category_type: CategoryType | None = None


@dataclass
class PendingCategoryEdit:
    category_id: int
    field: str | None = None


@dataclass
class PendingTransactionCreate:
    step: str
    category_id: int | None = None
    amount: float | None = None
    description: str = ""
    tx_date: date | None = None
    categories_expanded: bool = False


@dataclass
class PendingTransactionEdit:
    transaction_id: int
    field: str | None = None
    categories_expanded: bool = False


@dataclass
class RuntimeState:
    pending_category_clarification: dict[int, tuple[float, date, str]] = field(default_factory=dict)
    pending_setting_input: dict[int, str] = field(default_factory=dict)
    pending_menu_input: dict[int, str] = field(default_factory=dict)
    pending_category_create: dict[int, PendingCategoryCreate] = field(default_factory=dict)
    pending_category_edit: dict[int, PendingCategoryEdit] = field(default_factory=dict)
    pending_transaction_create: dict[int, PendingTransactionCreate] = field(default_factory=dict)
    pending_transaction_edit: dict[int, PendingTransactionEdit] = field(default_factory=dict)
    pending_statement_file: set[int] = field(default_factory=set)
    import_reading: set[int] = field(default_factory=set)


class FinanceTrackerBot:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        init_db(settings.db_path)
        self.state = RuntimeState()
        self.categorizer = SimpleCategorizer()
        self.statement_reader = (
            GeminiStatementReader(settings.gemini_api_key, settings.gemini_model)
            if settings.gemini_api_key
            else None
        )
        self._http_runner = None
        self.app = (
            Application.builder()
            .token(settings.bot_token)
            .post_init(self._post_init)
            .post_shutdown(self._post_shutdown)
            .concurrent_updates(True)
            .build()
        )
        self._register_handlers()
        self.app.job_queue.run_repeating(self._scheduled_tick, interval=60, first=5)

    def _register_handlers(self) -> None:
        self.app.add_handler(CommandHandler("start", self.start))
        self.app.add_handler(CommandHandler("menu", self.menu))
        self.app.add_handler(CommandHandler("help", self.help_command))
        self.app.add_handler(CommandHandler("cancel", self.cancel))
        self.app.add_handler(CommandHandler("import", self.import_statement))
        self.app.add_handler(CommandHandler("add_transaction", self.add_transaction))
        self.app.add_handler(CommandHandler("add_category", self.add_category))
        self.app.add_handler(CommandHandler("report", self.report))
        self.app.add_handler(CommandHandler("timezone", self.set_timezone))
        self.app.add_handler(CommandHandler("income_mode", self.income_mode))
        self.app.add_handler(CommandHandler("income", self.set_income))
        self.app.add_handler(CommandHandler("category_add", self.category_add))
        self.app.add_handler(CommandHandler("category_edit", self.category_edit))
        self.app.add_handler(CommandHandler("category_list", self.category_list))
        self.app.add_handler(CommandHandler("category_archive", self.category_archive))
        self.app.add_handler(CommandHandler("category_unarchive", self.category_unarchive))
        self.app.add_handler(CommandHandler("transactions", self.transactions))
        self.app.add_handler(CommandHandler("transaction_edit", self.transaction_edit))
        self.app.add_handler(CallbackQueryHandler(self.handle_callback))
        self.app.add_handler(MessageHandler(filters.Document.ALL, self.handle_document))
        self.app.add_handler(
            MessageHandler(filters.TEXT & ~filters.COMMAND, self.handle_text_message)
        )
        self.app.add_error_handler(self._on_error)

    def run(self) -> None:
        self.app.run_polling(drop_pending_updates=True)

    async def _on_error(self, update: object, context: ContextTypes.DEFAULT_TYPE) -> None:
        error = context.error
        if is_transient_telegram_error(error):
            logger.warning("Telegram connection issue: %s", error)
            return
        logger.exception("Unhandled bot error", exc_info=error)
        message = getattr(update, "effective_message", None) if update is not None else None
        if message is None:
            return
        try:
            await message.reply_text(
                "Something went wrong. Nothing was changed by that action. Try again."
            )
        except Exception:
            logger.exception("Failed to send error reply")

    async def _post_init(self, app: Application) -> None:
        await app.bot.set_my_commands(
            [
                BotCommand("add_transaction", "Add transaction"),
                BotCommand("import", "Import a bank statement"),
                BotCommand("add_category", "Add category"),
                BotCommand("menu", "Open menu"),
                BotCommand("help", "Transaction format help"),
            ]
        )
        self._http_runner = await start_web_site(self.settings, self.statement_reader, app.bot)
        if self.settings.public_base_url:
            logger.info("Statement review Mini App at %s", self.settings.public_base_url)
        else:
            logger.warning(
                "No PUBLIC_BASE_URL or RAILWAY_PUBLIC_DOMAIN; Telegram will not show a Review button"
            )

    async def _post_shutdown(self, app: Application) -> None:
        if self._http_runner is not None:
            await self._http_runner.cleanup()
            self._http_runner = None

    async def cancel(self, update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        with db_session(self.settings.db_path) as conn:
            repo = Repository(conn)
            user_id = repo.upsert_user(update.effective_user.id, None)
        self._clear_pending_flows(user_id)
        await update.message.reply_text(
            "✅ Pending action cancelled.",
            reply_markup=self._menu_keyboard("main"),
        )

    async def menu(self, update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        await update.message.reply_text(
            "📱 <b>Main Menu</b>",
            parse_mode="HTML",
            reply_markup=self._menu_keyboard("main"),
        )

    async def add_transaction(self, update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        with db_session(self.settings.db_path) as conn:
            repo = Repository(conn)
            user = repo.get_user(update.effective_user.id)
            if not user:
                await update.message.reply_text("Run /start first.")
                return
            await self._start_transaction_create(update.message, repo, int(user["id"]), user)

    async def add_category(self, update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        with db_session(self.settings.db_path) as conn:
            repo = Repository(conn)
            user = repo.get_user(update.effective_user.id)
            if not user:
                await update.message.reply_text("Run /start first.")
                return
            await self._start_category_create(update.message, int(user["id"]))

    async def help_command(self, update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        await update.message.reply_text(
            "❓ <b>How to add transactions</b>\n\n"
            "Send expense as plain text:\n"
            "• <code>30 Groceries</code>\n"
            "• <code>5e Beer yesterday</code>\n"
            "• <code>1500 Rent 05.05</code>\n\n"
            "Supported date formats:\n"
            "• <code>today</code>, <code>yesterday</code>\n"
            "• weekday names (e.g. <code>sunday</code>)\n"
            "• <code>DD.MM</code> or <code>YYYY-MM-DD</code>\n\n"
            "Tips:\n"
            "• Income is configured in Settings, not as transaction text.\n"
            "• If category is unclear, use category name in text (e.g. <code>Food</code>).\n"
            "• Import a CSV, XLSX, or PDF statement with /import or Transactions → Import statement.",
            parse_mode="HTML",
            reply_markup=self._menu_keyboard("help"),
        )

    async def import_statement(self, update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        logger.info("Handling /import")
        message = update.effective_message
        if not message or not update.effective_user:
            return
        await self._start_import(message, update.effective_user.id)

    async def handle_document(self, update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        message = update.message
        if not message or not message.document:
            return
        document = message.document
        with db_session(self.settings.db_path) as conn:
            repo = Repository(conn)
            user = repo.get_user(update.effective_user.id)
            if not user:
                return
            user_id = int(user["id"])
        if user_id in self.state.import_reading:
            await message.reply_text("Already reading a statement. Wait for that to finish.")
            return
        if user_id not in self.state.pending_statement_file:
            return
        try:
            mime = validate_statement_document(
                document.file_name, document.mime_type, document.file_size
            )
        except StatementFileError as exc:
            await message.reply_text(exc.message)
            return
        if self.statement_reader is None:
            await message.reply_text("Statement import is not configured (missing GEMINI_API_KEY).")
            return
        self.state.pending_statement_file.discard(user_id)
        self.state.import_reading.add(user_id)
        await message.reply_text("Reading statement… this can take a minute for PDFs.")
        try:
            telegram_file = await context.bot.get_file(document.file_id)
            buffer = BytesIO()
            await telegram_file.download_to_memory(buffer)
            file_bytes = buffer.getvalue()
            summary = await asyncio.to_thread(
                self._propose_statement,
                user_id,
                file_bytes,
                document.file_name or "statement",
                mime,
            )
            await message.reply_text(
                self._format_import_summary(summary),
                parse_mode="HTML",
                reply_markup=self._import_review_keyboard(summary.batch_id),
            )
        except DailyReadCapExceeded:
            await message.reply_text("Daily statement limit reached. Try again tomorrow.")
        except EmptyStatementError:
            self.state.pending_statement_file.add(user_id)
            await message.reply_text("I could not find any statement lines in that file. Nothing was added.")
        except UnreadableStatementError:
            self.state.pending_statement_file.add(user_id)
            logger.exception("Statement import failed")
            await message.reply_text(
                "I could not read that statement. Nothing was added. Try another CSV, XLSX, or PDF export."
            )
        except StatementFileError as exc:
            self.state.pending_statement_file.add(user_id)
            await message.reply_text(exc.message)
        except Exception:
            self.state.pending_statement_file.add(user_id)
            logger.exception("Statement import failed unexpectedly")
            await message.reply_text(
                "Something went wrong while reading that statement. Nothing was added. Try again."
            )
        finally:
            self.state.import_reading.discard(user_id)

    def _propose_statement(
        self, user_id: int, file_bytes: bytes, filename: str, mime: str
    ) -> ImportSummary:
        with db_session(self.settings.db_path) as conn:
            repo = Repository(conn)
            service = self._import_service(repo)
            return service.propose(user_id, file_bytes, filename, mime)

    def _import_service(self, repo: Repository) -> ImportService:
        reader = self.statement_reader
        if reader is None:
            raise UnreadableStatementError("GEMINI_API_KEY is not configured")
        suggester = reader if hasattr(reader, "suggest_categories") else None
        return ImportService(repo, reader, category_suggester=suggester)

    def _prepare_import(self, telegram_user_id: int) -> tuple[int | None, str | None]:
        if self.statement_reader is None:
            return None, "Statement import is not configured (missing GEMINI_API_KEY)."
        with db_session(self.settings.db_path) as conn:
            repo = Repository(conn)
            user = repo.get_user(telegram_user_id)
            if not user:
                return None, "Run /start first."
            user_id = int(user["id"])
            status = ensure_profile_completion(repo, user_id, self._today_local(user))
            if not status.setup_completed:
                return (
                    user_id,
                    "Setup profile first: timezone, income mode, current month income, and at least one category.",
                )
            return user_id, None

    async def _start_import(self, target, telegram_user_id: int) -> None:
        try:
            user_id, error = await asyncio.to_thread(self._prepare_import, telegram_user_id)
        except Exception:
            logger.exception("Failed to start import")
            await target.reply_text("Something went wrong starting import. Try again.")
            return
        if error:
            await target.reply_text(error)
            return
        if user_id is None:
            return
        if user_id in self.state.pending_statement_file or user_id in self.state.import_reading:
            await target.reply_text(
                "Already waiting for a statement file. Send a CSV, XLSX, or PDF, or /cancel."
            )
            return
        self._clear_pending_flows(user_id)
        self.state.pending_statement_file.add(user_id)
        await target.reply_text(
            "Send a CSV, XLSX, or PDF bank statement in this chat.",
            reply_markup=self._cancel_prompt_keyboard(),
        )

    def _format_import_summary(self, summary: ImportSummary) -> str:
        text = (
            "📄 <b>Statement ready to review</b>\n"
            f"• New expenses: <b>{summary.new_count}</b>\n"
            f"• Need a decision: <b>{summary.need_decision_count}</b>\n"
            f"• Not expenses: <b>{summary.not_expense_count}</b>\n"
            f"• Already booked: <b>{summary.already_booked_count}</b>"
        )
        if not self.settings.public_base_url:
            text += (
                "\n\nReview is not available: this bot has no public HTTPS URL "
                "for the Mini App (set PUBLIC_BASE_URL or generate a Railway domain)."
            )
        return text

    def _import_review_keyboard(self, batch_id: int) -> InlineKeyboardMarkup:
        rows: list[list[InlineKeyboardButton]] = []
        if self.settings.public_base_url:
            rows.append(
                [
                    InlineKeyboardButton(
                        "Review",
                        web_app=WebAppInfo(url=f"{self.settings.public_base_url}/app/import/{batch_id}"),
                    )
                ]
            )
        rows.append(
            [InlineKeyboardButton("Cancel import", callback_data=f"import:cancel:{batch_id}")]
        )
        return InlineKeyboardMarkup(rows)

    async def start(self, update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        user_id = update.effective_user.id
        with db_session(self.settings.db_path) as conn:
            repo = Repository(conn)
            internal_id = repo.upsert_user(user_id, None)
            user = repo.get_user(user_id)
            if not user["timezone"]:
                repo.set_onboarding_stage(internal_id, "timezone")
                await update.message.reply_text(
                    "👋 <b>Welcome to Finance Tracker</b>\n\n"
                    "1) First choose your timezone.\n"
                    "2) Then choose income mode.\n"
                    "3) Set this month income.\n"
                    "4) Add categories.\n\n"
                    "Tap a timezone button to continue.",
                    parse_mode="HTML",
                    reply_markup=self._timezone_keyboard(0),
                )
                return
            await self._prompt_onboarding(repo, user_id, update, date.today())

    async def set_timezone(self, update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        if not context.args:
            await update.message.reply_text(
                "🌍 Choose your timezone:", reply_markup=self._timezone_keyboard(0)
            )
            return
        tz = context.args[0]
        try:
            ZoneInfo(tz)
        except Exception:
            await update.message.reply_text("Invalid timezone. Example: Europe/Berlin")
            return
        with db_session(self.settings.db_path) as conn:
            repo = Repository(conn)
            internal_id = repo.upsert_user(update.effective_user.id, tz)
            user = repo.get_user(update.effective_user.id)
            if user and str(user["onboarding_stage"]) != "done":
                repo.set_onboarding_stage(internal_id, "income_mode")
        await update.message.reply_text(
            "✅ Timezone saved.",
            reply_markup=self._menu_keyboard("settings_income_mode" if not user or str(user["onboarding_stage"]) != "done" else "settings"),
        )

    async def income_mode(self, update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        if not context.args:
            await update.message.reply_text("Usage: /income_mode fixed|confirmation")
            return
        mode_arg = context.args[0].lower()
        mode = self._parse_income_mode(mode_arg)
        if not mode:
            await update.message.reply_text("Use fixed or confirmation.")
            return
        with db_session(self.settings.db_path) as conn:
            repo = Repository(conn)
            user = repo.get_user(update.effective_user.id)
            if not user:
                internal_id = repo.upsert_user(update.effective_user.id, None)
                user = repo.get_user_by_id(internal_id)
            repo.upsert_income_setting(int(user["id"]), mode, None)
            repo.set_onboarding_stage(int(user["id"]), "income_amount")
        await update.message.reply_text(
            "✅ Income mode updated.\nSend this month income amount (example: 5000)."
        )

    async def set_income(self, update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        if not context.args:
            await update.message.reply_text("Usage: /income 5000")
            return
        try:
            amount = float(context.args[0].replace(",", "."))
        except ValueError:
            await update.message.reply_text("Income must be a number.")
            return
        today = date.today()
        with db_session(self.settings.db_path) as conn:
            repo = Repository(conn)
            user = repo.get_user(update.effective_user.id)
            if not user:
                internal_id = repo.upsert_user(update.effective_user.id, None)
                user = repo.get_user_by_id(internal_id)
            repo.upsert_monthly_income(int(user["id"]), today.year, today.month, amount)
            status = ensure_profile_completion(repo, int(user["id"]), today)
            if status.setup_completed:
                repo.set_onboarding_stage(int(user["id"]), "done")
        await update.message.reply_text("Income saved for current month.")

    async def category_add(self, update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        payload = " ".join(context.args)
        parsed = parse_category_line(payload)
        if not parsed:
            await update.message.reply_text("Usage: /category_add Food 300 [m]")
            return
        with db_session(self.settings.db_path) as conn:
            repo = Repository(conn)
            user = repo.get_user(update.effective_user.id)
            if not user:
                await update.message.reply_text("Run /start first.")
                return
            existing = repo.get_category_by_name(int(user["id"]), parsed.name)
            if existing:
                await update.message.reply_text("Category already exists.")
                return
            repo.add_category(int(user["id"]), parsed.name, parsed.planned_amount, parsed.category_type)
            ensure_profile_completion(repo, int(user["id"]), date.today())
        await update.message.reply_text("Category added.")

    async def category_edit(self, update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        payload = " ".join(context.args)
        parsed = parse_category_line(payload)
        if not parsed:
            await update.message.reply_text("Usage: /category_edit Food 300 [m]")
            return
        with db_session(self.settings.db_path) as conn:
            repo = Repository(conn)
            user = repo.get_user(update.effective_user.id)
            if not user:
                await update.message.reply_text("Run /start first.")
                return
            existing = repo.get_category_by_name(int(user["id"]), parsed.name)
            if not existing:
                await update.message.reply_text("Category not found.")
                return
            repo.update_category(
                int(existing["id"]), parsed.name, parsed.planned_amount, parsed.category_type
            )
        await update.message.reply_text("Category updated.")

    async def category_list(self, update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        with db_session(self.settings.db_path) as conn:
            repo = Repository(conn)
            user = repo.get_user(update.effective_user.id)
            if not user:
                await update.message.reply_text("Run /start first.")
                return
            rows = repo.list_categories(int(user["id"]), include_archived=True)
        if not rows:
            await update.message.reply_text("No categories yet.")
            return
        lines = ["Categories:"]
        for row in rows:
            suffix = " (archived)" if row["archived"] else ""
            type_short = {"mandatory": "m", "optional": "o", "saving": "s"}.get(
                str(row["category_type"]), "o"
            )
            lines.append(
                f"- {row['name']} {self._fmt_amount(float(row['planned_amount']))} {type_short}{suffix}"
            )
        await update.message.reply_text("\n".join(lines))

    async def category_archive(self, update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        await self._set_archive(update, context, True)

    async def category_unarchive(self, update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        await self._set_archive(update, context, False)

    async def _set_archive(
        self, update: Update, context: ContextTypes.DEFAULT_TYPE, archived: bool
    ) -> None:
        if not context.args:
            await update.message.reply_text("Usage: /category_archive name")
            return
        name = " ".join(context.args).strip().lower()
        with db_session(self.settings.db_path) as conn:
            repo = Repository(conn)
            user = repo.get_user(update.effective_user.id)
            if not user:
                await update.message.reply_text("Run /start first.")
                return
            category = repo.get_category_by_name(int(user["id"]), name)
            if not category:
                categories = repo.list_categories(int(user["id"]), include_archived=True)
                category = next((c for c in categories if str(c["name"]).lower() == name), None)
            if not category:
                await update.message.reply_text("Category not found.")
                return
            repo.archive_category(int(user["id"]), int(category["id"]), archived)
        await update.message.reply_text("Category updated.")

    async def transactions(self, update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        today = date.today()
        with db_session(self.settings.db_path) as conn:
            repo = Repository(conn)
            user = repo.get_user(update.effective_user.id)
            if not user:
                await update.message.reply_text("Run /start first.")
                return
            rows = repo.list_month_transactions(int(user["id"]), today.year, today.month)
        if not rows:
            await update.message.reply_text("No transactions this month.")
            return
        lines = ["Transactions (newest first):"]
        for row in rows:
            lines.append(
                f"- #{row['id']} {row['tx_date']} {self._fmt_amount(float(row['amount']))} {self.settings.default_currency} {row['category_name']} ({row['description']})"
            )
        await update.message.reply_text("\n".join(lines))

    async def transaction_edit(self, update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        if len(context.args) < 2:
            await update.message.reply_text(
                "Usage: /transaction_edit <id> <expense text>. Example: /transaction_edit 4 25 Groceries yesterday"
            )
            return
        try:
            tx_id = int(context.args[0])
        except ValueError:
            await update.message.reply_text("Transaction id must be number.")
            return
        raw = " ".join(context.args[1:])
        parsed = parse_expense_input(raw, date.today())
        if not parsed:
            await update.message.reply_text("Could not parse expense input.")
            return
        with db_session(self.settings.db_path) as conn:
            repo = Repository(conn)
            user = repo.get_user(update.effective_user.id)
            if not user:
                await update.message.reply_text("Run /start first.")
                return
            tx = repo.get_transaction(int(user["id"]), tx_id)
            if not tx:
                await update.message.reply_text("Transaction not found.")
                return
            category = self._pick_category(repo, int(user["id"]), parsed.description)
            if category is None:
                await update.message.reply_text("Could not categorize. Try adding category keywords.")
                return
            repo.update_transaction(
                int(user["id"]),
                tx_id,
                int(category["id"]),
                parsed.amount,
                parsed.tx_date,
                parsed.description,
                raw,
            )
            rebuild_month_overspend_states(repo, int(user["id"]), parsed.tx_date.year, parsed.tx_date.month)
        await update.message.reply_text("Transaction updated.")

    async def report(self, update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        if not context.args:
            await update.message.reply_text(
                "Choose report type:", reply_markup=self._menu_keyboard("reports")
            )
            return
        report_type = context.args[0].lower()
        with db_session(self.settings.db_path) as conn:
            repo = Repository(conn)
            user = repo.get_user(update.effective_user.id)
            if not user:
                await update.message.reply_text("Run /start first.")
                return
            timezone = user["timezone"]
            if not timezone:
                await update.message.reply_text("Set timezone first with /timezone.")
                return
            now = datetime.now(tz=ZoneInfo(timezone))
            if report_type == "daily":
                payload = build_daily_report(repo, int(user["id"]), now, timezone)
            # elif report_type == "weekly":
            #     payload = build_weekly_report(repo, int(user["id"]), now, timezone)
            elif report_type == "monthly":
                payload = build_monthly_report(repo, int(user["id"]), now, timezone)
            else:
                await update.message.reply_text("Unknown report type.")
                return
            await update.message.reply_text(
                render_report(payload, user["currency"]), parse_mode="HTML"
            )

    async def handle_text_message(self, update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        message = update.message.text.strip()
        user_tg_id = update.effective_user.id
        with db_session(self.settings.db_path) as conn:
            repo = Repository(conn)
            user_id = repo.upsert_user(user_tg_id, None)
            user = repo.get_user(user_tg_id)
            today = datetime.now(tz=ZoneInfo(user["timezone"])).date() if user["timezone"] else date.today()

            pending_setting = self.state.pending_setting_input.get(user_id)
            if pending_setting:
                handled = await self._handle_pending_setting_input(
                    update, repo, user_id, pending_setting, message
                )
                if handled:
                    return
            cat_create = self.state.pending_category_create.get(user_id)
            if cat_create:
                handled = await self._handle_category_create_text(
                    update, repo, user_id, cat_create, message
                )
                if handled:
                    return
            cat_edit = self.state.pending_category_edit.get(user_id)
            if cat_edit and cat_edit.field:
                handled = await self._handle_category_edit_text(
                    update, repo, user_id, cat_edit, message
                )
                if handled:
                    return
            tx_create = self.state.pending_transaction_create.get(user_id)
            if tx_create:
                handled = await self._handle_transaction_create_text(
                    update, repo, user_id, tx_create, message, today
                )
                if handled:
                    return
            tx_edit = self.state.pending_transaction_edit.get(user_id)
            if tx_edit and tx_edit.field:
                handled = await self._handle_transaction_edit_text(
                    update, repo, user_id, tx_edit, message, today
                )
                if handled:
                    return
            pending_menu = self.state.pending_menu_input.get(user_id)
            if pending_menu:
                handled = await self._handle_pending_menu_input(
                    update, repo, user_id, pending_menu, message
                )
                if handled:
                    return

            stage = str(user["onboarding_stage"])
            if stage != "done":
                handled = await self._handle_onboarding_text(update, repo, int(user["id"]), stage, message, today)
                if handled:
                    return

            status = ensure_profile_completion(repo, user_id, today)
            if not status.setup_completed:
                await update.message.reply_text(
                    "Setup profile first: timezone, income mode, current month income, and at least one category."
                )
                return

            parsed = parse_expense_input(message, today=today)
            if not parsed:
                await update.message.reply_text("Could not parse expense. Example: 30 Groceries yesterday")
                return
            category = self._pick_category(repo, user_id, parsed.description)
            if not category:
                categories = [r["name"] for r in repo.list_categories(user_id, include_archived=False)]
                await update.message.reply_text(
                    "Could not categorize this expense. Use one of: " + ", ".join(categories[:8])
                )
                return
            tx_id = repo.add_transaction(
                user_id=user_id,
                category_id=int(category["id"]),
                amount=parsed.amount,
                tx_date=parsed.tx_date,
                description=parsed.description,
                raw_text=message,
            )
            overspend = evaluate_overspend(repo, user_id, int(category["id"]), parsed.tx_date.year, parsed.tx_date.month)
            await update.message.reply_text(
                "✅ <b>Expense saved</b>\n"
                f"📂 Category: <b>{category['name']}</b>\n"
                f"💸 Amount: <b>{parsed.amount:.2f} {user['currency']}</b>\n"
                f"📅 Date: <b>{parsed.tx_date.isoformat()}</b>",
                parse_mode="HTML",
                reply_markup=self._expense_saved_keyboard(tx_id),
            )
            if overspend and overspend.first_crossed:
                await update.message.reply_text(
                    "🚨 <b>Overspent category</b>\n"
                    f"{category['name']}: +{overspend.overspent_amount:.2f} {user['currency']} over plan\n"
                    f"Planned: {overspend.planned_amount:.2f}, actual: {overspend.spent_amount:.2f}",
                    parse_mode="HTML",
                )

    async def _handle_onboarding_text(
        self,
        update: Update,
        repo: Repository,
        user_id: int,
        stage: str,
        message: str,
        today: date,
    ) -> bool:
        if stage == "timezone":
            await update.message.reply_text(
                "🌍 Choose timezone from buttons:", reply_markup=self._timezone_keyboard(0)
            )
            return True
        if stage == "income_mode":
            mode = self._parse_income_mode(message)
            if not mode:
                await update.message.reply_text(
                    "Choose income mode from buttons:",
                    reply_markup=self._menu_keyboard("settings_income_mode"),
                )
                return True
            repo.upsert_income_setting(user_id, mode, None)
            repo.set_onboarding_stage(user_id, "income_amount")
            await update.message.reply_text(
                "💰 <b>Income setup</b>\n"
                "Income is required to calculate daily and monthly savings.\n"
                "Send current month income amount (example: 5000).",
                parse_mode="HTML",
            )
            return True
        if stage == "income_amount":
            try:
                amount = float(message.replace(",", "."))
            except ValueError:
                await update.message.reply_text("Send income as a number, for example 5000.")
                return True
            setting = repo.get_income_setting(user_id)
            if setting and setting["mode"] == IncomeMode.FIXED.value:
                repo.upsert_income_setting(user_id, IncomeMode.FIXED, amount)
            repo.upsert_monthly_income(user_id, today.year, today.month, amount)
            repo.set_onboarding_stage(user_id, "categories")
            await update.message.reply_text(
                "📚 <b>Categories setup</b>\n"
                "One format only:\n"
                "• <code>CategoryName Amount m</code> for mandatory\n"
                "• <code>CategoryName Amount</code> for optional\n\n"
                "Every category needs planned monthly amount for overspend checks.\n\n"
                "Examples:\n"
                "<code>Housing 700 m</code>\n"
                "<code>Utilities 100 m</code>\n"
                "<code>Food 300</code>\n"
                "<code>Clothes 300</code>",
                parse_mode="HTML",
            )
            return True
        if stage == "categories":
            parsed_lines = parse_category_lines(message)
            if not parsed_lines:
                single = parse_category_line(message)
                if not single:
                    await update.message.reply_text("Use format: category amount [m].")
                    return True
                parsed_lines = [single]
            for entry in parsed_lines:
                existing = repo.get_category_by_name(user_id, entry.name)
                if existing:
                    repo.update_category(
                        int(existing["id"]),
                        entry.name,
                        entry.planned_amount,
                        entry.category_type,
                    )
                else:
                    repo.add_category(user_id, entry.name, entry.planned_amount, entry.category_type)
            status = ensure_profile_completion(repo, user_id, today)
            if status.setup_completed:
                repo.set_onboarding_stage(user_id, "done")
                await update.message.reply_text(
                    "🎉 <b>Setup complete</b>\n"
                    "Now send expenses like <code>30 Groceries yesterday</code>.\n"
                    "Use /report or the buttons below for reports.",
                    parse_mode="HTML",
                    reply_markup=self._menu_keyboard("main"),
                )
            else:
                await update.message.reply_text("Add at least one category and income for this month.")
            return True
        return False

    async def _handle_pending_setting_input(
        self,
        update: Update,
        repo: Repository,
        user_id: int,
        setting_key: str,
        message: str,
    ) -> bool:
        if setting_key == "currency":
            value = message.strip().upper()
            if len(value) != 3 or not value.isalpha():
                await update.message.reply_text("Currency must be a 3-letter code, for example EUR.")
                return True
            repo.set_currency(user_id, value)
            self.state.pending_setting_input.pop(user_id, None)
            await update.message.reply_text(
                f"✅ Currency updated to <b>{value}</b>.",
                parse_mode="HTML",
                reply_markup=self._menu_keyboard("settings"),
            )
            return True
        if setting_key == "report_time":
            parts = message.strip().split(":")
            if len(parts) != 2 or not parts[0].isdigit() or not parts[1].isdigit():
                await update.message.reply_text("Use HH:MM format, example 08:00.")
                return True
            hour = int(parts[0])
            minute = int(parts[1])
            if hour < 0 or hour > 23 or minute < 0 or minute > 59:
                await update.message.reply_text("Invalid time. Hour 00-23 and minute 00-59.")
                return True
            repo.set_report_time(user_id, hour, minute)
            self.state.pending_setting_input.pop(user_id, None)
            await update.message.reply_text(
                f"✅ Report time updated to <b>{hour:02d}:{minute:02d}</b>.",
                parse_mode="HTML",
                reply_markup=self._menu_keyboard("settings"),
            )
            return True
        if setting_key == "fixed_income":
            try:
                amount = float(message.replace(",", "."))
            except ValueError:
                await update.message.reply_text("Income must be a number, example 5000.")
                return True
            setting = repo.get_income_setting(user_id)
            mode = IncomeMode.FIXED if not setting else IncomeMode(setting["mode"])
            if mode != IncomeMode.FIXED:
                await update.message.reply_text(
                    "Switch to Fixed monthly income mode first.",
                    reply_markup=self._menu_keyboard("settings_income_mode"),
                )
                self.state.pending_setting_input.pop(user_id, None)
                return True
            repo.upsert_income_setting(user_id, IncomeMode.FIXED, amount)
            user = repo.get_user_by_id(user_id)
            if user:
                now = datetime.now(tz=ZoneInfo(user["timezone"])) if user["timezone"] else datetime.now()
                repo.upsert_monthly_income(user_id, now.year, now.month, amount)
            self.state.pending_setting_input.pop(user_id, None)
            await update.message.reply_text(
                f"✅ Fixed income updated to <b>{amount:.2f}</b>.",
                parse_mode="HTML",
                reply_markup=self._menu_keyboard("settings"),
            )
            return True
        self.state.pending_setting_input.pop(user_id, None)
        return False

    async def _handle_pending_menu_input(
        self,
        update: Update,
        repo: Repository,
        user_id: int,
        pending_key: str,
        message: str,
    ) -> bool:
        user = repo.get_user_by_id(user_id)
        if not user:
            self.state.pending_menu_input.pop(user_id, None)
            return False
        if pending_key in {"category_archive", "category_unarchive"}:
            name = message.strip().lower()
            all_categories = repo.list_categories(user_id, include_archived=True)
            category = next((row for row in all_categories if str(row["name"]).lower() == name), None)
            if not category:
                await update.message.reply_text("Category not found. Send exact category name.")
                return True
            should_archive = pending_key == "category_archive"
            repo.archive_category(user_id, int(category["id"]), should_archive)
            self.state.pending_menu_input.pop(user_id, None)
            await update.message.reply_text(
                "✅ Category archived." if should_archive else "✅ Category restored.",
                reply_markup=self._menu_keyboard("categories"),
            )
            return True
        self.state.pending_menu_input.pop(user_id, None)
        return False

    def _parse_income_mode(self, text: str) -> IncomeMode | None:
        lowered = text.strip().lower()
        if lowered in {"fixed", "static"}:
            return IncomeMode.FIXED
        if lowered in {"confirmation", "dynamic", "monthly_confirmation"}:
            return IncomeMode.MONTHLY_CONFIRMATION
        return None

    def _pick_category(self, repo: Repository, user_id: int, description: str):
        return pick_category(repo, user_id, description, self.categorizer)

    async def _prompt_onboarding(
        self,
        repo: Repository,
        telegram_user_id: int,
        update: Update,
        today: date,
    ) -> None:
        user = repo.get_user(telegram_user_id)
        if not user:
            await update.message.reply_text("Run /start again.")
            return
        status = ensure_profile_completion(repo, int(user["id"]), today)
        if status.setup_completed:
            repo.set_onboarding_stage(int(user["id"]), "done")
            await update.message.reply_text("Setup already complete.")
            return
        stage = str(user["onboarding_stage"])
        if stage == "income_mode":
            await update.message.reply_text(
                "Choose income mode:", reply_markup=self._menu_keyboard("settings_income_mode")
            )
        elif stage == "income_amount":
            await update.message.reply_text("Send current month income amount.")
        elif stage == "categories":
            await update.message.reply_text(
                "Add categories.\n"
                "Use one format: <code>CategoryName Amount [m]</code>\n"
                "Examples:\n<code>Housing 700 m</code>\n<code>Utilities 100 m</code>\n<code>Food 300</code>",
                parse_mode="HTML",
            )
        else:
            await update.message.reply_text("Continue setup.")

    async def _scheduled_tick(self, context: ContextTypes.DEFAULT_TYPE) -> None:
        try:
            await self._run_scheduled_tick(context)
        except Exception:
            logger.exception("Scheduled tick failed")

    async def _run_scheduled_tick(self, context: ContextTypes.DEFAULT_TYPE) -> None:
        logger.info("Scheduled tick starting")
        messages = await asyncio.to_thread(self._collect_scheduled_messages)
        for chat_id, text, parse_mode in messages:
            try:
                await context.bot.send_message(
                    chat_id=chat_id,
                    text=text,
                    parse_mode=parse_mode,
                )
            except Exception:
                logger.exception("Failed scheduled send to chat %s", chat_id)
        logger.info("Scheduled tick finished (%s messages)", len(messages))

    def _collect_scheduled_messages(self) -> list[tuple[int, str, str | None]]:
        now_utc = datetime.now(tz=ZoneInfo("UTC"))
        outgoing: list[tuple[int, str, str | None]] = []
        with db_session(self.settings.db_path) as conn:
            repo = Repository(conn)
            users = repo.list_users()
            for user in users:
                timezone = user["timezone"]
                if not timezone:
                    continue
                local_now = now_utc.astimezone(ZoneInfo(timezone))
                report_hour = int(user["report_hour"]) if "report_hour" in user.keys() else 8
                report_minute = int(user["report_minute"]) if "report_minute" in user.keys() else 0
                user_id = int(user["id"])
                chat_id = int(user["telegram_user_id"])
                status = ensure_profile_completion(repo, user_id, local_now.date())
                if not status.setup_completed:
                    continue
                setting = repo.get_income_setting(user_id)
                if (
                    setting
                    and setting["mode"] == IncomeMode.MONTHLY_CONFIRMATION.value
                    and resolve_month_income(repo, user_id, local_now.year, local_now.month) is None
                ):
                    outgoing.append(
                        (
                            chat_id,
                            "Set income for this month to unlock daily and monthly savings reports. Use /income <amount>.",
                            None,
                        )
                    )
                    continue
                if local_now.hour == report_hour and local_now.minute == report_minute:
                    daily = build_daily_report(repo, user_id, local_now, timezone)
                    outgoing.append((chat_id, render_report(daily, user["currency"]), "HTML"))
                if is_monthly_send_time(local_now, report_hour, report_minute):
                    monthly = build_monthly_report(repo, user_id, local_now, timezone)
                    outgoing.append((chat_id, render_report(monthly, user["currency"]), "HTML"))
        return outgoing

    async def handle_callback(self, update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        query = update.callback_query
        if not query:
            return
        await query.answer()
        data = query.data or ""
        if data.startswith("menu:"):
            menu_name = data.split(":", 1)[1]
            if menu_name == "settings":
                with db_session(self.settings.db_path) as conn:
                    repo = Repository(conn)
                    user = repo.get_user(query.from_user.id)
                    if user:
                        text = self._menu_title(menu_name) + "\n\n" + self._settings_summary(user)
                    else:
                        text = self._menu_title(menu_name)
                await query.edit_message_text(
                    text,
                    parse_mode="HTML",
                    reply_markup=self._menu_keyboard(menu_name),
                )
            else:
                await query.edit_message_text(
                    self._menu_title(menu_name),
                    parse_mode="HTML",
                    reply_markup=self._menu_keyboard(menu_name),
                )
            return
        if data.startswith("menu_action:"):
            action = data.split(":", 1)[1]
            if action == "cancel_pending":
                with db_session(self.settings.db_path) as conn:
                    repo = Repository(conn)
                    user_id = repo.upsert_user(query.from_user.id, None)
                self._clear_pending_flows(user_id)
                await query.message.reply_text(
                    "✅ Pending action cancelled.",
                    reply_markup=self._menu_keyboard("main"),
                )
                return
            await self._handle_menu_action(query, action)
            return
        if data.startswith("import:cancel:"):
            try:
                batch_id = int(data.rsplit(":", 1)[1])
            except ValueError:
                return
            with db_session(self.settings.db_path) as conn:
                repo = Repository(conn)
                user = repo.get_user(query.from_user.id)
                if not user:
                    return
                try:
                    ImportService(repo, self.statement_reader or StatementReader()).cancel_batch(
                        int(user["id"]), batch_id
                    )
                except BatchNotFoundError:
                    pass
            await query.edit_message_text("Import cancelled. Nothing was added.")
            return
        if data.startswith("debug_reset:"):
            choice = data.split(":", 1)[1]
            if choice == "confirm":
                with db_session(self.settings.db_path) as conn:
                    repo = Repository(conn)
                    user = repo.get_user(query.from_user.id)
                    if user:
                        user_id = int(user["id"])
                        repo.delete_user(user_id)
                        self._clear_pending_flows(user_id)
                await query.edit_message_text(
                    "🗑️ Your data has been deleted.\nRun /start to set up from scratch."
                )
                return
            await query.edit_message_text(
                "Reset cancelled.",
                reply_markup=self._menu_keyboard("settings"),
            )
            return
        if data.startswith("tz_page:"):
            page = int(data.split(":", 1)[1])
            await query.edit_message_reply_markup(reply_markup=self._timezone_keyboard(page))
            return
        if data.startswith("tz_set:"):
            timezone = data.split(":", 1)[1]
            with db_session(self.settings.db_path) as conn:
                repo = Repository(conn)
                user_id = repo.upsert_user(query.from_user.id, timezone)
                user = repo.get_user(query.from_user.id)
                if user and user["onboarding_stage"] == "timezone":
                    repo.set_onboarding_stage(user_id, "income_mode")
                    await query.edit_message_text(
                        f"✅ Timezone set to <b>{timezone}</b>\nChoose income mode:",
                        parse_mode="HTML",
                        reply_markup=self._menu_keyboard("settings_income_mode"),
                    )
                else:
                    await query.edit_message_text(
                        f"✅ Timezone updated to <b>{timezone}</b>.",
                        parse_mode="HTML",
                        reply_markup=self._menu_keyboard("settings"),
                    )
            return
        if data.startswith("settings:income_mode:"):
            mode_value = data.rsplit(":", 1)[1]
            mode = self._parse_income_mode(mode_value)
            if mode is None:
                return
            with db_session(self.settings.db_path) as conn:
                repo = Repository(conn)
                user = repo.get_user(query.from_user.id)
                if not user:
                    user_id = repo.upsert_user(query.from_user.id, None)
                    user = repo.get_user_by_id(user_id)
                internal_user_id = int(user["id"])
                repo.upsert_income_setting(internal_user_id, mode, None)
                if str(user["onboarding_stage"]) != "done":
                    repo.set_onboarding_stage(internal_user_id, "income_amount")
                if mode == IncomeMode.MONTHLY_CONFIRMATION:
                    now = datetime.now(tz=ZoneInfo(user["timezone"])) if user["timezone"] else datetime.now()
                    if repo.get_monthly_income(internal_user_id, now.year, now.month) is None:
                        repo.set_onboarding_stage(internal_user_id, "income_amount")
            if user and str(user["onboarding_stage"]) != "done":
                await query.edit_message_text(
                    "💼 <b>Income mode updated</b>\n"
                    "Send current month income amount now to continue setup.",
                    parse_mode="HTML",
                )
            else:
                await query.edit_message_text(
                    "💼 <b>Income mode updated</b>\n"
                    "Send current month income amount now to apply it.",
                    parse_mode="HTML",
                    reply_markup=self._menu_keyboard("settings"),
                )
            return
        if data.startswith("settings:week_day:"):
            weekday = int(data.rsplit(":", 1)[1])
            with db_session(self.settings.db_path) as conn:
                repo = Repository(conn)
                user = repo.get_user(query.from_user.id)
                if not user:
                    return
                repo.set_weekly_report_day(int(user["id"]), weekday)
            await query.edit_message_text(
                f"✅ Weekly report day updated to <b>{self._weekday_label(weekday)}</b>.",
                parse_mode="HTML",
                reply_markup=self._menu_keyboard("settings"),
            )
            return
        if data.startswith("report:"):
            payload_str = data.split(":", 1)[1]
            with db_session(self.settings.db_path) as conn:
                repo = Repository(conn)
                user = repo.get_user(query.from_user.id)
                if not user:
                    await query.message.reply_text("Run /start first.")
                    return
                timezone = user["timezone"]
                if not timezone:
                    await query.message.reply_text("Set timezone first.")
                    return
                now = datetime.now(tz=ZoneInfo(timezone))
                if payload_str == "daily":
                    payload = build_daily_report(repo, int(user["id"]), now, timezone)
                elif payload_str == "monthly":
                    payload = build_monthly_report(repo, int(user["id"]), now, timezone)
                elif payload_str.startswith("past:"):
                    ym = payload_str.split(":", 1)[1]
                    try:
                        year_s, month_s = ym.split("-", 1)
                        target_year = int(year_s)
                        target_month = int(month_s)
                    except ValueError:
                        return
                    payload = build_monthly_report(
                        repo, int(user["id"]), now, timezone,
                        target_year=target_year, target_month=target_month,
                    )
                else:
                    return
                await query.message.reply_text(
                    render_report(payload, user["currency"]), parse_mode="HTML"
                )
            return
        if data.startswith("edit_tx:"):
            tx_id_str = data.split(":", 1)[1]
            try:
                tx_id = int(tx_id_str)
            except ValueError:
                return
            with db_session(self.settings.db_path) as conn:
                repo = Repository(conn)
                user = repo.get_user(query.from_user.id)
                if not user:
                    await query.message.reply_text("Run /start first.")
                    return
                user_id = int(user["id"])
                self._clear_pending_flows(user_id)
                await self._show_transaction_edit_menu(query, repo, user_id, tx_id, edit_existing=False)
            return
        if data.startswith("cat_new:"):
            parts = data.split(":")
            await self._handle_category_create_callback(query, parts)
            return
        if data.startswith("cat_edit:"):
            parts = data.split(":")
            await self._handle_category_edit_callback(query, parts)
            return
        if data.startswith("tx_new:"):
            parts = data.split(":")
            with db_session(self.settings.db_path) as conn:
                repo = Repository(conn)
                user = repo.get_user(query.from_user.id)
                today = self._today_local(user)
            await self._handle_transaction_create_callback(query, parts, today)
            return
        if data.startswith("tx_edit:"):
            parts = data.split(":")
            with db_session(self.settings.db_path) as conn:
                repo = Repository(conn)
                user = repo.get_user(query.from_user.id)
                today = self._today_local(user)
            await self._handle_transaction_edit_callback(query, parts, today)
            return

    async def _handle_menu_action(self, query, action: str) -> None:
        with db_session(self.settings.db_path) as conn:
            repo = Repository(conn)
            user = repo.get_user(query.from_user.id)
            if not user:
                await query.message.reply_text("Run /start first.")
                return
            user_id = int(user["id"])
            if action == "category_list":
                rows = repo.list_categories(user_id, include_archived=True)
                if not rows:
                    await query.message.reply_text("No categories yet.")
                    return
                lines = ["📂 <b>Categories</b>"]
                for row in rows:
                    suffix = " (archived)" if row["archived"] else ""
                    kind = self._category_type_label(row["category_type"])
                    lines.append(
                        f"• {row['name']}: {self._fmt_amount(float(row['planned_amount']))} {user['currency']} [{kind}]{suffix}"
                    )
                await query.message.reply_text("\n".join(lines), parse_mode="HTML")
                return
            if action == "transactions_list":
                now = datetime.now(tz=ZoneInfo(user["timezone"])) if user["timezone"] else datetime.now()
                rows = repo.list_month_transactions(user_id, now.year, now.month)
                if not rows:
                    await query.message.reply_text("No transactions this month.")
                    return
                lines = ["💳 <b>Transactions (newest first)</b>"]
                for row in rows:
                    lines.append(
                        f"• #{row['id']} {row['tx_date']} {self._fmt_amount(float(row['amount']))} {user['currency']} {row['category_name']}"
                    )
                await query.message.reply_text("\n".join(lines), parse_mode="HTML")
                return
            if action == "settings_currency":
                self.state.pending_setting_input[user_id] = "currency"
                await query.message.reply_text(
                    "Send currency code (example: EUR or USD).",
                    reply_markup=self._cancel_prompt_keyboard(),
                )
                return
            if action == "settings_fixed_income":
                setting = repo.get_income_setting(user_id)
                if not setting or setting["mode"] != IncomeMode.FIXED.value:
                    await query.message.reply_text(
                        "Fixed income can be edited only in Fixed monthly income mode.\n"
                        "Switch mode in Settings -> Income mode."
                    )
                    return
                self.state.pending_setting_input[user_id] = "fixed_income"
                await query.message.reply_text(
                    "Send fixed monthly income amount (example: 5000).",
                    reply_markup=self._cancel_prompt_keyboard(),
                )
                return
            if action == "settings_report_time":
                self.state.pending_setting_input[user_id] = "report_time"
                await query.message.reply_text(
                    "Send report time as HH:MM (example: 08:00).",
                    reply_markup=self._cancel_prompt_keyboard(),
                )
                return
            if action == "settings_timezone":
                await query.message.reply_text(
                    "🌍 Choose timezone:", reply_markup=self._timezone_keyboard(0)
                )
                return
            if action == "debug_reset_data":
                await query.message.reply_text(
                    "⚠️ <b>Debug reset</b>\n"
                    "This will permanently delete all your data:\n"
                    "• categories\n"
                    "• transactions\n"
                    "• incomes\n"
                    "• settings\n\n"
                    "Are you sure?",
                    parse_mode="HTML",
                    reply_markup=self._debug_reset_keyboard(),
                )
                return
            if action == "category_add":
                await self._start_category_create(query.message, user_id)
                return
            if action == "category_edit":
                await self._start_category_edit_pick(query.message, repo, user_id)
                return
            if action == "category_archive":
                active_rows = [r for r in repo.list_categories(user_id, include_archived=False)]
                if not active_rows:
                    await query.message.reply_text("No active categories to archive.")
                    return
                self.state.pending_menu_input[user_id] = "category_archive"
                lines = ["🗃️ <b>Archive category</b>", "Active categories:"]
                for row in active_rows:
                    lines.append(f"• {row['name']}")
                lines.append("")
                lines.append("Send category name to archive.")
                await query.message.reply_text(
                    "\n".join(lines),
                    parse_mode="HTML",
                    reply_markup=self._cancel_prompt_keyboard(),
                )
                return
            if action == "category_unarchive":
                archived_rows = [r for r in repo.list_categories(user_id, include_archived=True) if r["archived"]]
                if not archived_rows:
                    await query.message.reply_text("No archived categories to restore.")
                    return
                self.state.pending_menu_input[user_id] = "category_unarchive"
                lines = ["♻️ <b>Unarchive category</b>", "Archived categories:"]
                for row in archived_rows:
                    lines.append(f"• {row['name']}")
                lines.append("")
                lines.append("Send category name to restore.")
                await query.message.reply_text(
                    "\n".join(lines),
                    parse_mode="HTML",
                    reply_markup=self._cancel_prompt_keyboard(),
                )
                return
            if action == "transaction_edit":
                await self._start_transaction_edit_pick(query.message, repo, user_id, user)
                return
            if action == "transaction_add":
                await self._start_transaction_create(query.message, repo, user_id, user)
                return
            if action == "transaction_import":
                await self._start_import(query.message, query.from_user.id)
                return
            if action == "past_months":
                await self._show_past_months_menu(query, repo, user_id, user)
                return

    async def _show_past_months_menu(self, query, repo: Repository, user_id: int, user) -> None:
        today = self._today_local(user)
        months = [
            (y, m) for (y, m) in repo.list_transaction_months(user_id)
            if (y, m) != (today.year, today.month)
        ]
        if not months:
            await query.message.reply_text(
                "No past months with transactions yet.",
                reply_markup=self._menu_keyboard("reports"),
            )
            return
        rows = []
        for y, m in months[:24]:
            label = date(y, m, 1).strftime("%B %Y")
            rows.append([
                InlineKeyboardButton(label, callback_data=f"report:past:{y:04d}-{m:02d}")
            ])
        rows.append([InlineKeyboardButton("⬅️ Back", callback_data="menu:reports")])
        await query.message.reply_text(
            "Pick month:",
            reply_markup=InlineKeyboardMarkup(rows),
        )

    def _clear_pending_flows(self, user_id: int) -> None:
        self.state.pending_menu_input.pop(user_id, None)
        self.state.pending_setting_input.pop(user_id, None)
        self.state.pending_category_create.pop(user_id, None)
        self.state.pending_category_edit.pop(user_id, None)
        self.state.pending_transaction_create.pop(user_id, None)
        self.state.pending_transaction_edit.pop(user_id, None)
        self.state.pending_statement_file.discard(user_id)

    def _user_currency(self, user) -> str:
        return str(user["currency"]) if user and user["currency"] else "EUR"

    def _today_local(self, user) -> date:
        if user and user["timezone"]:
            return datetime.now(tz=ZoneInfo(user["timezone"])).date()
        return date.today()

    def _parse_date_input(self, text: str, today: date) -> date | None:
        import re as _re

        cleaned = text.strip().lower()
        if not cleaned:
            return None
        if cleaned in {"today", "now"}:
            return today
        if cleaned == "yesterday":
            return today - timedelta(days=1)
        weekdays = {
            "monday": 0, "tuesday": 1, "wednesday": 2, "thursday": 3,
            "friday": 4, "saturday": 5, "sunday": 6,
        }
        if cleaned in weekdays:
            delta = (today.weekday() - weekdays[cleaned]) % 7
            return today - timedelta(days=delta)
        iso = _re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})", cleaned)
        if iso:
            try:
                return date(int(iso.group(1)), int(iso.group(2)), int(iso.group(3)))
            except ValueError:
                return None
        short = _re.fullmatch(r"(\d{1,2})[./-](\d{1,2})", cleaned)
        if short:
            d = int(short.group(1))
            m = int(short.group(2))
            try:
                candidate = date(today.year, m, d)
            except ValueError:
                return None
            if candidate > today:
                try:
                    candidate = date(today.year - 1, m, d)
                except ValueError:
                    return None
            return candidate
        return None

    def _parse_amount_input(self, text: str) -> float | None:
        cleaned = text.strip().replace(",", ".")
        try:
            value = float(cleaned)
        except ValueError:
            return None
        if value <= 0:
            return None
        return value

    def _validate_category_name(self, name: str) -> str | None:
        cleaned = " ".join(name.strip().split())
        if not cleaned or len(cleaned) < 2 or len(cleaned) > 40:
            return None
        return cleaned

    def _category_type_label(self, value: str) -> str:
        return {
            "mandatory": "mandatory",
            "optional": "optional",
            "saving": "investment",
        }.get(str(value), str(value))

    def _format_category_summary(self, row, currency: str) -> str:
        kind = self._category_type_label(row["category_type"])
        archived = " (archived)" if row["archived"] else ""
        amount = self._fmt_amount(float(row["planned_amount"]))
        return f"<b>{row['name']}</b>{archived} · {kind} · {amount} {currency}"

    def _format_transaction_summary_row(self, row, currency: str) -> str:
        desc = row["description"] if row["description"] else "—"
        cat_name = row["category_name"] if "category_name" in row.keys() else "?"
        return (
            f"<b>{cat_name}</b> · {self._fmt_amount(float(row['amount']))} {currency}\n"
            f"{row['tx_date']} · <i>{desc}</i>"
        )

    def _category_type_keyboard(self, callback_prefix: str) -> InlineKeyboardMarkup:
        return InlineKeyboardMarkup([
            [
                InlineKeyboardButton("🔒 Mandatory", callback_data=f"{callback_prefix}:m"),
                InlineKeyboardButton("✨ Optional", callback_data=f"{callback_prefix}:o"),
            ],
            [InlineKeyboardButton("📈 Investment", callback_data=f"{callback_prefix}:s")],
            [InlineKeyboardButton("❌ Cancel", callback_data="menu_action:cancel_pending")],
        ])

    def _category_pick_keyboard(self, categories, callback_prefix: str) -> InlineKeyboardMarkup:
        rows = []
        pair = []
        for row in categories:
            label = str(row["name"])
            if len(label) > 30:
                label = label[:29] + "…"
            pair.append(InlineKeyboardButton(label, callback_data=f"{callback_prefix}:{int(row['id'])}"))
            if len(pair) == 2:
                rows.append(pair)
                pair = []
        if pair:
            rows.append(pair)
        rows.append([InlineKeyboardButton("❌ Cancel", callback_data="menu_action:cancel_pending")])
        return InlineKeyboardMarkup(rows)

    def _category_edit_field_keyboard(self) -> InlineKeyboardMarkup:
        return InlineKeyboardMarkup([
            [InlineKeyboardButton("✏️ Change name", callback_data="cat_edit:field:name")],
            [InlineKeyboardButton("🔁 Change type", callback_data="cat_edit:field:type")],
            [InlineKeyboardButton("💰 Change limit", callback_data="cat_edit:field:limit")],
            [InlineKeyboardButton("✅ Done", callback_data="cat_edit:done")],
        ])

    def _tx_categories_keyboard(
        self, categories, expanded: bool, callback_prefix: str, more_callback: str
    ) -> InlineKeyboardMarkup:
        visible = categories if expanded else categories[:4]
        rows = []
        for row in visible:
            label = str(row["name"])
            if len(label) > 60:
                label = label[:59] + "…"
            rows.append([
                InlineKeyboardButton(label, callback_data=f"{callback_prefix}:{int(row['id'])}")
            ])
        if not expanded and len(categories) > 4:
            rows.append([
                InlineKeyboardButton(
                    f"➕ Show more ({len(categories) - 4})", callback_data=more_callback
                )
            ])
        rows.append([InlineKeyboardButton("❌ Cancel", callback_data="menu_action:cancel_pending")])
        return InlineKeyboardMarkup(rows)

    def _tx_create_details_keyboard(self) -> InlineKeyboardMarkup:
        return InlineKeyboardMarkup([
            [InlineKeyboardButton("💾 Save", callback_data="tx_new:save")],
            [
                InlineKeyboardButton("📝 Add description", callback_data="tx_new:desc"),
                InlineKeyboardButton("📅 Change date", callback_data="tx_new:date"),
            ],
            [InlineKeyboardButton("❌ Cancel", callback_data="menu_action:cancel_pending")],
        ])

    def _tx_edit_field_keyboard(self) -> InlineKeyboardMarkup:
        return InlineKeyboardMarkup([
            [InlineKeyboardButton("📂 Change category", callback_data="tx_edit:field:category")],
            [InlineKeyboardButton("💸 Change amount", callback_data="tx_edit:field:amount")],
            [InlineKeyboardButton("📝 Change description", callback_data="tx_edit:field:description")],
            [InlineKeyboardButton("📅 Change date", callback_data="tx_edit:field:date")],
            [InlineKeyboardButton("✅ Done", callback_data="tx_edit:done")],
        ])

    async def _start_category_create(self, target, user_id: int) -> None:
        self._clear_pending_flows(user_id)
        self.state.pending_category_create[user_id] = PendingCategoryCreate(step="name")
        await target.reply_text(
            "Category name?",
            reply_markup=self._cancel_prompt_keyboard(),
        )

    async def _handle_category_create_text(
        self, update: Update, repo: Repository, user_id: int,
        state: PendingCategoryCreate, message: str,
    ) -> bool:
        user = repo.get_user_by_id(user_id)
        currency = self._user_currency(user)
        if state.step == "name":
            name = self._validate_category_name(message)
            if not name:
                await update.message.reply_text("Invalid name. Try again.")
                return True
            existing = repo.get_category_by_name(user_id, name)
            if existing:
                await update.message.reply_text(
                    "Category with this name already exists. Send a different name."
                )
                return True
            state.name = name
            state.step = "type"
            await update.message.reply_text(
                f"Type for <b>{name}</b>?",
                parse_mode="HTML",
                reply_markup=self._category_type_keyboard("cat_new:type"),
            )
            return True
        if state.step == "type":
            text = message.strip().lower()
            if text in {"m", "mandatory"}:
                state.category_type = CategoryType.MANDATORY
            elif text in {"o", "optional"}:
                state.category_type = CategoryType.OPTIONAL
            elif text in {"s", "saving", "i", "investment"}:
                state.category_type = CategoryType.SAVING
            else:
                await update.message.reply_text(
                    "Use buttons or 'm'/'o'/'s'.",
                    reply_markup=self._category_type_keyboard("cat_new:type"),
                )
                return True
            state.step = "limit"
            await update.message.reply_text(
                f"Monthly limit for <b>{state.name}</b>?",
                parse_mode="HTML",
                reply_markup=self._cancel_prompt_keyboard(),
            )
            return True
        if state.step == "limit":
            amount = self._parse_amount_input(message)
            if amount is None:
                await update.message.reply_text("Limit must be a positive number.")
                return True
            assert state.name and state.category_type
            repo.add_category(user_id, state.name, amount, state.category_type)
            self.state.pending_category_create.pop(user_id, None)
            kind = self._category_type_label(state.category_type.value)
            await update.message.reply_text(
                f"✅ Added <b>{state.name}</b> · {kind} · "
                f"{self._fmt_amount(amount)} {currency}",
                parse_mode="HTML",
                reply_markup=self._menu_keyboard("categories"),
            )
            return True
        return False

    async def _handle_category_create_callback(self, query, parts: list[str]) -> None:
        with db_session(self.settings.db_path) as conn:
            repo = Repository(conn)
            user = repo.get_user(query.from_user.id)
            if not user:
                return
            user_id = int(user["id"])
            currency = self._user_currency(user)
            state = self.state.pending_category_create.get(user_id)
            if not state:
                await query.message.reply_text("This action expired. Start again from the menu.")
                return
            if len(parts) >= 3 and parts[1] == "type" and state.step == "type":
                kind = parts[2]
                if kind == "m":
                    state.category_type = CategoryType.MANDATORY
                elif kind == "o":
                    state.category_type = CategoryType.OPTIONAL
                elif kind == "s":
                    state.category_type = CategoryType.SAVING
                else:
                    return
                state.step = "limit"
                await query.edit_message_text(
                    f"Monthly limit for <b>{state.name}</b>?",
                    parse_mode="HTML",
                    reply_markup=self._cancel_prompt_keyboard(),
                )

    async def _start_category_edit_pick(
        self, target, repo: Repository, user_id: int
    ) -> None:
        rows = repo.list_categories(user_id, include_archived=False)
        if not rows:
            await target.reply_text("No active categories.")
            return
        self._clear_pending_flows(user_id)
        await target.reply_text(
            "Pick category:",
            reply_markup=self._category_pick_keyboard(rows, "cat_edit:pick"),
        )

    async def _show_category_edit_menu(
        self, query, repo: Repository, user_id: int, category_id: int, edit_existing: bool
    ) -> None:
        user = repo.get_user_by_id(user_id)
        category = repo.get_category_by_id(user_id, category_id)
        if not category:
            await query.message.reply_text("Category not found.")
            return
        state = self.state.pending_category_edit.get(user_id)
        if not state:
            state = PendingCategoryEdit(category_id=category_id)
        state.category_id = category_id
        state.field = None
        self.state.pending_category_edit[user_id] = state
        text = (
            self._format_category_summary(category, self._user_currency(user))
            + "\n\nChange what?"
        )
        if edit_existing:
            await query.edit_message_text(
                text, parse_mode="HTML", reply_markup=self._category_edit_field_keyboard()
            )
        else:
            await query.message.reply_text(
                text, parse_mode="HTML", reply_markup=self._category_edit_field_keyboard()
            )

    async def _handle_category_edit_callback(self, query, parts: list[str]) -> None:
        with db_session(self.settings.db_path) as conn:
            repo = Repository(conn)
            user = repo.get_user(query.from_user.id)
            if not user:
                return
            user_id = int(user["id"])
            currency = self._user_currency(user)
            if len(parts) >= 3 and parts[1] == "pick":
                category_id = int(parts[2])
                await self._show_category_edit_menu(query, repo, user_id, category_id, edit_existing=True)
                return
            state = self.state.pending_category_edit.get(user_id)
            if not state:
                await query.message.reply_text("This action expired. Start again from the menu.")
                return
            if len(parts) >= 3 and parts[1] == "field":
                field = parts[2]
                category = repo.get_category_by_id(user_id, state.category_id)
                if not category:
                    self.state.pending_category_edit.pop(user_id, None)
                    await query.message.reply_text("Category not found.")
                    return
                state.field = field
                if field == "name":
                    await query.edit_message_text(
                        f"New name for <b>{category['name']}</b>?",
                        parse_mode="HTML",
                        reply_markup=self._cancel_prompt_keyboard(),
                    )
                elif field == "type":
                    await query.edit_message_text(
                        f"New type for <b>{category['name']}</b>?",
                        parse_mode="HTML",
                        reply_markup=self._category_type_keyboard("cat_edit:type"),
                    )
                elif field == "limit":
                    await query.edit_message_text(
                        f"New limit for <b>{category['name']}</b>?",
                        parse_mode="HTML",
                        reply_markup=self._cancel_prompt_keyboard(),
                    )
                return
            if len(parts) >= 3 and parts[1] == "type" and state.field == "type":
                kind = parts[2]
                category = repo.get_category_by_id(user_id, state.category_id)
                if not category:
                    self.state.pending_category_edit.pop(user_id, None)
                    await query.message.reply_text("Category not found.")
                    return
                if kind == "m":
                    ctype = CategoryType.MANDATORY
                elif kind == "s":
                    ctype = CategoryType.SAVING
                else:
                    ctype = CategoryType.OPTIONAL
                repo.update_category(
                    int(category["id"]), str(category["name"]),
                    float(category["planned_amount"]), ctype,
                )
                await self._show_category_edit_menu(query, repo, user_id, state.category_id, edit_existing=True)
                return
            if parts[1] == "done":
                self.state.pending_category_edit.pop(user_id, None)
                await query.edit_message_text(
                    "✅ Done.",
                    reply_markup=self._menu_keyboard("categories"),
                )
                return

    async def _handle_category_edit_text(
        self, update: Update, repo: Repository, user_id: int,
        state: PendingCategoryEdit, message: str,
    ) -> bool:
        user = repo.get_user_by_id(user_id)
        currency = self._user_currency(user)
        category = repo.get_category_by_id(user_id, state.category_id)
        if not category:
            self.state.pending_category_edit.pop(user_id, None)
            await update.message.reply_text("Category not found.")
            return True
        ctype = CategoryType(category["category_type"])
        if state.field == "name":
            name = self._validate_category_name(message)
            if not name:
                await update.message.reply_text("Invalid name.")
                return True
            existing = repo.get_category_by_name(user_id, name)
            if existing and int(existing["id"]) != int(category["id"]):
                await update.message.reply_text("Name already used.")
                return True
            repo.update_category(int(category["id"]), name, float(category["planned_amount"]), ctype)
        elif state.field == "limit":
            amount = self._parse_amount_input(message)
            if amount is None:
                await update.message.reply_text("Limit must be a positive number.")
                return True
            repo.update_category(int(category["id"]), str(category["name"]), amount, ctype)
        elif state.field == "type":
            text = message.strip().lower()
            if text in {"m", "mandatory"}:
                new_type = CategoryType.MANDATORY
            elif text in {"o", "optional"}:
                new_type = CategoryType.OPTIONAL
            elif text in {"s", "saving", "i", "investment"}:
                new_type = CategoryType.SAVING
            else:
                await update.message.reply_text(
                    "Use buttons or 'm'/'o'/'s'.",
                    reply_markup=self._category_type_keyboard("cat_edit:type"),
                )
                return True
            repo.update_category(
                int(category["id"]), str(category["name"]),
                float(category["planned_amount"]), new_type,
            )
        else:
            return False
        state.field = None
        category = repo.get_category_by_id(user_id, state.category_id)
        await update.message.reply_text(
            self._format_category_summary(category, currency) + "\n\nChange what?",
            parse_mode="HTML",
            reply_markup=self._category_edit_field_keyboard(),
        )
        return True

    async def _start_transaction_create(
        self, target, repo: Repository, user_id: int, user
    ) -> None:
        today = self._today_local(user)
        since = today - timedelta(days=30)
        categories = repo.list_categories_by_popularity(user_id, since)
        if not categories:
            await target.reply_text("No active categories. Add one first.")
            return
        self._clear_pending_flows(user_id)
        state = PendingTransactionCreate(step="category", tx_date=today)
        self.state.pending_transaction_create[user_id] = state
        await target.reply_text(
            "Category:",
            reply_markup=self._tx_categories_keyboard(
                categories, expanded=False,
                callback_prefix="tx_new:cat", more_callback="tx_new:more",
            ),
        )

    async def _show_transaction_create_summary(
        self, target, repo: Repository, user, state: PendingTransactionCreate,
        edit_existing: bool, category_name: str,
    ) -> None:
        currency = self._user_currency(user)
        desc = state.description or "—"
        tx_date = state.tx_date or date.today()
        text = (
            f"<b>{category_name}</b> · {self._fmt_amount(state.amount or 0)} {currency}\n"
            f"{tx_date.isoformat()} · <i>{desc}</i>"
        )
        if edit_existing:
            await target.edit_message_text(
                text, parse_mode="HTML", reply_markup=self._tx_create_details_keyboard()
            )
        else:
            await target.reply_text(
                text, parse_mode="HTML", reply_markup=self._tx_create_details_keyboard()
            )

    async def _handle_transaction_create_text(
        self, update: Update, repo: Repository, user_id: int,
        state: PendingTransactionCreate, message: str, today: date,
    ) -> bool:
        user = repo.get_user_by_id(user_id)
        if state.step == "amount":
            amount = self._parse_amount_input(message)
            if amount is None:
                await update.message.reply_text("Amount must be a positive number.")
                return True
            state.amount = amount
            state.step = "details"
            category = repo.get_category_by_id(user_id, state.category_id) if state.category_id else None
            cat_name = str(category["name"]) if category else "?"
            await self._show_transaction_create_summary(
                update.message, repo, user, state, edit_existing=False, category_name=cat_name
            )
            return True
        if state.step == "description":
            state.description = message.strip()
            state.step = "details"
            category = repo.get_category_by_id(user_id, state.category_id) if state.category_id else None
            cat_name = str(category["name"]) if category else "?"
            await self._show_transaction_create_summary(
                update.message, repo, user, state, edit_existing=False, category_name=cat_name
            )
            return True
        if state.step == "date":
            parsed_date = self._parse_date_input(message, today)
            if not parsed_date:
                await update.message.reply_text("Bad date.")
                return True
            state.tx_date = parsed_date
            state.step = "details"
            category = repo.get_category_by_id(user_id, state.category_id) if state.category_id else None
            cat_name = str(category["name"]) if category else "?"
            await self._show_transaction_create_summary(
                update.message, repo, user, state, edit_existing=False, category_name=cat_name
            )
            return True
        if state.step == "category":
            since = today - timedelta(days=30)
            categories = repo.list_categories_by_popularity(user_id, since)
            await update.message.reply_text(
                "Use buttons.",
                reply_markup=self._tx_categories_keyboard(
                    categories, expanded=state.categories_expanded,
                    callback_prefix="tx_new:cat", more_callback="tx_new:more",
                ),
            )
            return True
        return False

    async def _handle_transaction_create_callback(
        self, query, parts: list[str], today: date
    ) -> None:
        with db_session(self.settings.db_path) as conn:
            repo = Repository(conn)
            user = repo.get_user(query.from_user.id)
            if not user:
                return
            user_id = int(user["id"])
            state = self.state.pending_transaction_create.get(user_id)
            if not state:
                await query.message.reply_text("This action expired. Start again from the menu.")
                return
            currency = self._user_currency(user)
            action = parts[1]
            if action == "more":
                state.categories_expanded = True
                since = today - timedelta(days=30)
                categories = repo.list_categories_by_popularity(user_id, since)
                await query.edit_message_reply_markup(
                    reply_markup=self._tx_categories_keyboard(
                        categories, expanded=True,
                        callback_prefix="tx_new:cat", more_callback="tx_new:more",
                    )
                )
                return
            if action == "cat" and len(parts) >= 3:
                cat_id = int(parts[2])
                category = repo.get_category_by_id(user_id, cat_id)
                if not category:
                    await query.message.reply_text("Category not found.")
                    return
                state.category_id = cat_id
                state.step = "amount"
                await query.edit_message_text(
                    f"Amount for <b>{category['name']}</b>?",
                    parse_mode="HTML",
                    reply_markup=self._cancel_prompt_keyboard(),
                )
                return
            if action == "desc":
                state.step = "description"
                await query.edit_message_text(
                    "Description?",
                    reply_markup=self._cancel_prompt_keyboard(),
                )
                return
            if action == "date":
                state.step = "date"
                await query.edit_message_text(
                    "Date?",
                    reply_markup=self._cancel_prompt_keyboard(),
                )
                return
            if action == "save":
                if state.amount is None or state.category_id is None:
                    await query.message.reply_text("Missing data.")
                    self.state.pending_transaction_create.pop(user_id, None)
                    return
                tx_date = state.tx_date or today
                raw_text = f"{state.amount} {state.description}".strip()
                tx_id = repo.add_transaction(
                    user_id=user_id,
                    category_id=state.category_id,
                    amount=state.amount,
                    tx_date=tx_date,
                    description=state.description,
                    raw_text=raw_text,
                )
                overspend = evaluate_overspend(
                    repo, user_id, state.category_id, tx_date.year, tx_date.month
                )
                category = repo.get_category_by_id(user_id, state.category_id)
                cat_name = str(category["name"]) if category else "?"
                desc = state.description or "—"
                self.state.pending_transaction_create.pop(user_id, None)
                await query.edit_message_text(
                    f"✅ <b>{cat_name}</b> · "
                    f"{self._fmt_amount(state.amount)} {currency}\n"
                    f"{tx_date.isoformat()} · <i>{desc}</i>",
                    parse_mode="HTML",
                    reply_markup=self._expense_saved_keyboard(tx_id),
                )
                if overspend and overspend.first_crossed:
                    await query.message.reply_text(
                        f"🚨 Over plan: {cat_name} +{overspend.overspent_amount:.2f} "
                        f"{currency} ({overspend.spent_amount:.2f}/"
                        f"{overspend.planned_amount:.2f})",
                    )
                return

    async def _start_transaction_edit_pick(
        self, target, repo: Repository, user_id: int, user
    ) -> None:
        today = self._today_local(user)
        rows = repo.list_month_transactions(user_id, today.year, today.month)
        if not rows:
            await target.reply_text("No transactions this month.")
            return
        self._clear_pending_flows(user_id)
        currency = self._user_currency(user)
        btn_rows = []
        for row in rows[:20]:
            label = (
                f"{row['tx_date']} · {self._fmt_amount(float(row['amount']))} "
                f"{currency} · {row['category_name']}"
            )
            if len(label) > 60:
                label = label[:59] + "…"
            btn_rows.append([
                InlineKeyboardButton(label, callback_data=f"tx_edit:pick:{int(row['id'])}")
            ])
        btn_rows.append([InlineKeyboardButton("❌ Cancel", callback_data="menu_action:cancel_pending")])
        await target.reply_text(
            "Pick transaction:",
            reply_markup=InlineKeyboardMarkup(btn_rows),
        )

    async def _show_transaction_edit_menu(
        self, query, repo: Repository, user_id: int,
        transaction_id: int, edit_existing: bool,
    ) -> None:
        user = repo.get_user_by_id(user_id)
        tx = repo.get_transaction(user_id, transaction_id)
        if not tx:
            await query.message.reply_text("Transaction not found.")
            return
        category = repo.get_category_by_id(user_id, int(tx["category_id"]))
        tx_dict = dict(tx)
        tx_dict["category_name"] = str(category["name"]) if category else "?"
        text = (
            self._format_transaction_summary_row(tx_dict, self._user_currency(user))
            + "\n\nChange what?"
        )
        state = self.state.pending_transaction_edit.get(user_id)
        if not state:
            state = PendingTransactionEdit(transaction_id=transaction_id)
        state.transaction_id = transaction_id
        state.field = None
        state.categories_expanded = False
        self.state.pending_transaction_edit[user_id] = state
        if edit_existing:
            await query.edit_message_text(
                text, parse_mode="HTML", reply_markup=self._tx_edit_field_keyboard()
            )
        else:
            await query.message.reply_text(
                text, parse_mode="HTML", reply_markup=self._tx_edit_field_keyboard()
            )

    async def _show_transaction_edit_menu_message(
        self, update: Update, repo: Repository, user_id: int, transaction_id: int
    ) -> None:
        user = repo.get_user_by_id(user_id)
        tx = repo.get_transaction(user_id, transaction_id)
        if not tx:
            return
        category = repo.get_category_by_id(user_id, int(tx["category_id"]))
        tx_dict = dict(tx)
        tx_dict["category_name"] = str(category["name"]) if category else "?"
        text = (
            self._format_transaction_summary_row(tx_dict, self._user_currency(user))
            + "\n\nChange what?"
        )
        await update.message.reply_text(
            text, parse_mode="HTML", reply_markup=self._tx_edit_field_keyboard()
        )

    async def _handle_transaction_edit_callback(
        self, query, parts: list[str], today: date
    ) -> None:
        with db_session(self.settings.db_path) as conn:
            repo = Repository(conn)
            user = repo.get_user(query.from_user.id)
            if not user:
                return
            user_id = int(user["id"])
            currency = self._user_currency(user)
            if len(parts) >= 3 and parts[1] == "pick":
                tx_id = int(parts[2])
                await self._show_transaction_edit_menu(query, repo, user_id, tx_id, edit_existing=True)
                return
            state = self.state.pending_transaction_edit.get(user_id)
            if not state:
                await query.message.reply_text("This action expired. Start again from the menu.")
                return
            action = parts[1]
            if action == "done":
                self.state.pending_transaction_edit.pop(user_id, None)
                await query.edit_message_text(
                    "✅ Done.",
                    reply_markup=self._menu_keyboard("transactions"),
                )
                return
            tx = repo.get_transaction(user_id, state.transaction_id)
            if not tx:
                self.state.pending_transaction_edit.pop(user_id, None)
                await query.message.reply_text("Transaction not found.")
                return
            if len(parts) >= 3 and action == "field":
                field = parts[2]
                state.field = field
                if field == "category":
                    since = today - timedelta(days=30)
                    categories = repo.list_categories_by_popularity(user_id, since)
                    state.categories_expanded = False
                    await query.edit_message_text(
                        "New category:",
                        reply_markup=self._tx_categories_keyboard(
                            categories, expanded=False,
                            callback_prefix="tx_edit:cat", more_callback="tx_edit:more",
                        ),
                    )
                elif field == "amount":
                    await query.edit_message_text(
                        f"New amount? (current: {self._fmt_amount(float(tx['amount']))} {currency})",
                        reply_markup=self._cancel_prompt_keyboard(),
                    )
                elif field == "description":
                    cur = str(tx["description"]) if tx["description"] else "—"
                    await query.edit_message_text(
                        f"New description? (current: {cur})",
                        reply_markup=self._cancel_prompt_keyboard(),
                    )
                elif field == "date":
                    await query.edit_message_text(
                        f"New date? (current: {tx['tx_date']})",
                        reply_markup=self._cancel_prompt_keyboard(),
                    )
                return
            if action == "more":
                state.categories_expanded = True
                since = today - timedelta(days=30)
                categories = repo.list_categories_by_popularity(user_id, since)
                await query.edit_message_reply_markup(
                    reply_markup=self._tx_categories_keyboard(
                        categories, expanded=True,
                        callback_prefix="tx_edit:cat", more_callback="tx_edit:more",
                    )
                )
                return
            if action == "cat" and state.field == "category" and len(parts) >= 3:
                cat_id = int(parts[2])
                category = repo.get_category_by_id(user_id, cat_id)
                if not category:
                    await query.message.reply_text("Category not found.")
                    return
                tx_date = date.fromisoformat(str(tx["tx_date"]))
                repo.update_transaction(
                    user_id, state.transaction_id, cat_id,
                    float(tx["amount"]), tx_date,
                    str(tx["description"] or ""), str(tx["raw_text"] or ""),
                )
                rebuild_month_overspend_states(repo, user_id, tx_date.year, tx_date.month)
                await self._show_transaction_edit_menu(
                    query, repo, user_id, state.transaction_id, edit_existing=True
                )
                return

    async def _handle_transaction_edit_text(
        self, update: Update, repo: Repository, user_id: int,
        state: PendingTransactionEdit, message: str, today: date,
    ) -> bool:
        tx = repo.get_transaction(user_id, state.transaction_id)
        if not tx:
            self.state.pending_transaction_edit.pop(user_id, None)
            await update.message.reply_text("Transaction not found.")
            return True
        tx_date = date.fromisoformat(str(tx["tx_date"]))
        if state.field == "amount":
            amount = self._parse_amount_input(message)
            if amount is None:
                await update.message.reply_text("Amount must be a positive number.")
                return True
            repo.update_transaction(
                user_id, state.transaction_id, int(tx["category_id"]),
                amount, tx_date,
                str(tx["description"] or ""), str(tx["raw_text"] or ""),
            )
            rebuild_month_overspend_states(repo, user_id, tx_date.year, tx_date.month)
        elif state.field == "description":
            repo.update_transaction(
                user_id, state.transaction_id, int(tx["category_id"]),
                float(tx["amount"]), tx_date,
                message.strip(), str(tx["raw_text"] or ""),
            )
        elif state.field == "date":
            new_date = self._parse_date_input(message, today)
            if not new_date:
                await update.message.reply_text("Bad date.")
                return True
            repo.update_transaction(
                user_id, state.transaction_id, int(tx["category_id"]),
                float(tx["amount"]), new_date,
                str(tx["description"] or ""), str(tx["raw_text"] or ""),
            )
            rebuild_month_overspend_states(repo, user_id, tx_date.year, tx_date.month)
            if new_date.year != tx_date.year or new_date.month != tx_date.month:
                rebuild_month_overspend_states(repo, user_id, new_date.year, new_date.month)
        else:
            return False
        state.field = None
        await self._show_transaction_edit_menu_message(update, repo, user_id, state.transaction_id)
        return True

    def _menu_keyboard(self, menu_name: str) -> InlineKeyboardMarkup:
        rows = []
        for row in get_menu_buttons(menu_name):
            rows.append([InlineKeyboardButton(label, callback_data=callback) for label, callback in row])
        return InlineKeyboardMarkup(rows)

    def _menu_title(self, menu_name: str) -> str:
        titles = {
            "main": "📱 <b>Main Menu</b>",
            "help": "❓ <b>Help</b>\nHow to add transactions and formats.",
            "categories": "📂 <b>Categories</b>",
            "transactions": "💳 <b>Transactions</b>",
            "reports": "📊 <b>Reports</b>",
            "settings": "⚙️ <b>Settings</b>",
            "settings_week_day": "📆 <b>Start of week day</b>",
            "settings_income_mode": "💼 <b>Income mode</b>",
        }
        return titles.get(menu_name, "📱 <b>Main Menu</b>")

    def _weekday_label(self, weekday: int) -> str:
        labels = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
        return labels[weekday] if 0 <= weekday <= 6 else "Sunday"

    def _settings_summary(self, user) -> str:
        income_mode_label = "Unknown"
        fixed_income_label = "Not set"
        with db_session(self.settings.db_path) as conn:
            repo = Repository(conn)
            setting = repo.get_income_setting(int(user["id"]))
            if setting:
                income_mode_label = (
                    "Fixed monthly income"
                    if setting["mode"] == IncomeMode.FIXED.value
                    else "Monthly confirmation income"
                )
                if setting["mode"] == IncomeMode.FIXED.value and setting["fixed_amount"] is not None:
                    fixed_income_label = f"{float(setting['fixed_amount']):.2f} {user['currency']}"
                elif setting["mode"] == IncomeMode.MONTHLY_CONFIRMATION.value:
                    fixed_income_label = "N/A in confirmation mode"
        report_hour = int(user["report_hour"]) if "report_hour" in user.keys() else 8
        report_minute = int(user["report_minute"]) if "report_minute" in user.keys() else 0
        timezone = user["timezone"] or "Not set"
        return (
            "Current settings:\n"
            f"• Currency: <b>{user['currency']}</b>\n"
            f"• Week day: <b>{self._weekday_label(int(user['weekly_report_day']))}</b>\n"
            f"• Income mode: <b>{income_mode_label}</b>\n"
            f"• Fixed income: <b>{fixed_income_label}</b>\n"
            f"• Report time: <b>{report_hour:02d}:{report_minute:02d}</b>\n"
            f"• Timezone: <b>{timezone}</b>"
        )

    def _expense_saved_keyboard(self, tx_id: int) -> InlineKeyboardMarkup:
        return InlineKeyboardMarkup(
            [[InlineKeyboardButton("✏️ Edit this expense", callback_data=f"edit_tx:{tx_id}")]]
        )

    def _timezone_keyboard(self, page: int) -> InlineKeyboardMarkup:
        groups = self._timezone_groups()
        page_size = 5
        default_tz = "Europe/Berlin"
        anchor_idx = next(
            (i for i, (rep_tz, _) in enumerate(groups) if rep_tz == default_tz),
            0,
        )
        anchor_start = anchor_idx - page_size // 2
        raw_start = anchor_start + page * page_size
        max_start = max(0, len(groups) - page_size)
        start = max(0, min(raw_start, max_start))
        end = min(start + page_size, len(groups))
        chunk = groups[start:end]

        rows = []
        for rep_tz, label in chunk:
            rows.append(
                [InlineKeyboardButton(label, callback_data=f"tz_set:{rep_tz}")]
            )
        nav = []
        if start > 0:
            nav.append(InlineKeyboardButton("⬅️ Prev", callback_data=f"tz_page:{page - 1}"))
        if end < len(groups):
            nav.append(InlineKeyboardButton("Next ➡️", callback_data=f"tz_page:{page + 1}"))
        if nav:
            rows.append(nav)
        rows.append([InlineKeyboardButton("⬅️ Back", callback_data="menu:settings")])
        return InlineKeyboardMarkup(rows)

    def _timezone_groups(self) -> list[tuple[str, str]]:
        allowed_prefixes = (
            "Africa/", "America/", "Antarctica/", "Arctic/",
            "Asia/", "Atlantic/", "Australia/",
            "Europe/", "Indian/", "Pacific/",
        )
        utc = ZoneInfo("UTC")
        now_utc = datetime.now(tz=utc)
        jan_probe = datetime(now_utc.year, 1, 15, 12, tzinfo=utc)
        jul_probe = datetime(now_utc.year, 7, 15, 12, tzinfo=utc)

        groups: dict[tuple[timedelta, timedelta], list[tuple[str, str, timedelta]]] = {}
        for tz_name in available_timezones():
            if tz_name == "UTC":
                groups.setdefault((timedelta(0), timedelta(0)), []).append(
                    (tz_name, "UTC", timedelta(0))
                )
                continue
            if not tz_name.startswith(allowed_prefixes):
                continue
            try:
                tz = ZoneInfo(tz_name)
                jan_off = jan_probe.astimezone(tz).utcoffset()
                jul_off = jul_probe.astimezone(tz).utcoffset()
                current_off = now_utc.astimezone(tz).utcoffset()
            except Exception:
                continue
            if jan_off is None or jul_off is None or current_off is None:
                continue
            city = tz_name.split("/")[-1].replace("_", " ")
            groups.setdefault((jan_off, jul_off), []).append((tz_name, city, current_off))

        result: list[tuple[timedelta, str, str]] = []
        for zones in groups.values():
            zones.sort(key=lambda z: (self._city_rank(z[1]), z[1]))
            seen: set[str] = set()
            cities: list[str] = []
            for _, city, _ in zones:
                if city in seen:
                    continue
                seen.add(city)
                cities.append(city)
            rep_tz = zones[0][0]
            current_off = zones[0][2]
            offset_str = self._format_offset(current_off)
            label = self._format_group_label(offset_str, cities)
            result.append((current_off, rep_tz, label))

        result.sort(key=lambda g: (g[0], g[2]))
        return [(rep_tz, label) for _, rep_tz, label in result]

    def _format_group_label(self, offset_str: str, cities: list[str]) -> str:
        prefix = f"({offset_str}) "
        max_total = 60
        budget = max_total - len(prefix)
        picked: list[str] = []
        used = 0
        for city in cities:
            extra = len(city) + (2 if picked else 0)
            if used + extra > budget:
                break
            picked.append(city)
            used += extra
        if not picked:
            picked = [cities[0][: max(1, budget - 1)] + "…"]
        return prefix + ", ".join(picked)

    def _city_rank(self, city: str) -> int:
        return _NOTABLE_CITY_RANK.get(city, len(_NOTABLE_CITY_RANK))

    def _format_offset(self, offset: timedelta) -> str:
        total_minutes = int(offset.total_seconds() // 60)
        sign = "+" if total_minutes >= 0 else "-"
        abs_minutes = abs(total_minutes)
        hours, minutes = divmod(abs_minutes, 60)
        return f"UTC{sign}{hours:02d}:{minutes:02d}"

    def _cancel_prompt_keyboard(self) -> InlineKeyboardMarkup:
        return InlineKeyboardMarkup(
            [[InlineKeyboardButton("❌ Cancel", callback_data="menu_action:cancel_pending")]]
        )

    def _fmt_amount(self, value: float) -> str:
        formatted = f"{value:.2f}"
        if formatted.endswith("00"):
            return formatted[:-3]
        if formatted.endswith("0"):
            return formatted[:-1]
        return formatted

    def _debug_reset_keyboard(self) -> InlineKeyboardMarkup:
        return InlineKeyboardMarkup(
            [
                [
                    InlineKeyboardButton("🗑️ Yes, delete my data", callback_data="debug_reset:confirm"),
                ],
                [
                    InlineKeyboardButton("Cancel", callback_data="debug_reset:cancel"),
                ],
            ]
        )
