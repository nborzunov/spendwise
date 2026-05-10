from __future__ import annotations

import sqlite3
from dataclasses import dataclass, field
from datetime import date, datetime
from zoneinfo import ZoneInfo

from telegram import BotCommand, InlineKeyboardButton, InlineKeyboardMarkup, Update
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
from finance_tracker.services.categorizer import SimpleCategorizer
from finance_tracker.services.overspend import evaluate_overspend, rebuild_month_overspend_states
from finance_tracker.services.parser import parse_category_line, parse_category_lines, parse_expense_input
from finance_tracker.services.menu import get_menu_buttons
from finance_tracker.services.reports import (
    build_daily_report,
    build_monthly_report,
    build_weekly_report,
    render_report,
)
from finance_tracker.services.scheduler import is_monthly_send_time, is_weekly_send_time
from finance_tracker.services.setup import ensure_profile_completion, resolve_month_income


@dataclass
class RuntimeState:
    pending_category_clarification: dict[int, tuple[float, date, str]] = field(default_factory=dict)
    pending_setting_input: dict[int, str] = field(default_factory=dict)
    pending_menu_input: dict[int, str] = field(default_factory=dict)


class FinanceTrackerBot:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        init_db(settings.db_path)
        self.state = RuntimeState()
        self.categorizer = SimpleCategorizer()
        self.app = Application.builder().token(settings.bot_token).post_init(self._post_init).build()
        self._register_handlers()
        self.app.job_queue.run_repeating(self._scheduled_tick, interval=60, first=5)

    def _register_handlers(self) -> None:
        self.app.add_handler(CommandHandler("start", self.start))
        self.app.add_handler(CommandHandler("menu", self.menu))
        self.app.add_handler(CommandHandler("help", self.help_command))
        self.app.add_handler(CommandHandler("cancel", self.cancel))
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
        self.app.add_handler(
            MessageHandler(filters.TEXT & ~filters.COMMAND, self.handle_text_message)
        )

    def run(self) -> None:
        self.app.run_polling(drop_pending_updates=False)

    async def _post_init(self, app: Application) -> None:
        await app.bot.set_my_commands(
            [
                BotCommand("menu", "Open menu"),
                BotCommand("help", "Transaction format help"),
            ]
        )

    async def cancel(self, update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        with db_session(self.settings.db_path) as conn:
            repo = Repository(conn)
            user_id = repo.upsert_user(update.effective_user.id, None)
        self.state.pending_setting_input.pop(user_id, None)
        self.state.pending_menu_input.pop(user_id, None)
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
            "• If category is unclear, use category name in text (e.g. <code>Food</code>).",
            parse_mode="HTML",
            reply_markup=self._menu_keyboard("help"),
        )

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
            mandatory = "m" if row["category_type"] == "mandatory" else "o"
            lines.append(f"- {row['name']} {self._fmt_amount(float(row['planned_amount']))} {mandatory}{suffix}")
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
                try:
                    repo.add_category(user_id, entry.name, entry.planned_amount, entry.category_type)
                except sqlite3.IntegrityError:
                    existing = repo.get_category_by_name(user_id, entry.name)
                    if existing:
                        repo.update_category(
                            int(existing["id"]),
                            entry.name,
                            entry.planned_amount,
                            entry.category_type,
                        )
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
        if pending_key == "category_add":
            parsed = parse_category_line(message)
            if not parsed:
                await update.message.reply_text(
                    "Invalid format. Example: Food 300 or Housing 700 m"
                )
                return True
            existing = repo.get_category_by_name(user_id, parsed.name)
            if existing:
                await update.message.reply_text("Category already exists. Use Edit category.")
                return True
            try:
                repo.add_category(user_id, parsed.name, parsed.planned_amount, parsed.category_type)
            except sqlite3.IntegrityError:
                await update.message.reply_text("Category already exists. Use Edit category.")
                return True
            self.state.pending_menu_input.pop(user_id, None)
            await update.message.reply_text(
                f"✅ Category added: {parsed.name} ({parsed.planned_amount:.2f} {user['currency']})",
                reply_markup=self._menu_keyboard("categories"),
            )
            return True
        if pending_key == "category_edit":
            parsed = parse_category_line(message)
            if not parsed:
                await update.message.reply_text(
                    "Invalid format. Example: Food 350 or Housing 700 m"
                )
                return True
            existing = repo.get_category_by_name(user_id, parsed.name)
            if not existing:
                await update.message.reply_text("Category not found. Use exact existing category name.")
                return True
            repo.update_category(int(existing["id"]), parsed.name, parsed.planned_amount, parsed.category_type)
            self.state.pending_menu_input.pop(user_id, None)
            await update.message.reply_text(
                "✅ Category updated.",
                reply_markup=self._menu_keyboard("categories"),
            )
            return True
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
        if pending_key == "transaction_edit":
            parts = message.strip().split(maxsplit=1)
            tx_token = parts[0].lstrip("#") if parts else ""
            if len(parts) != 2 or not tx_token.isdigit():
                await update.message.reply_text(
                    "Format: id amount description date. Example: 4 25 Groceries yesterday"
                )
                return True
            tx_id = int(tx_token)
            parsed = parse_expense_input(parts[1], date.today())
            if not parsed:
                await update.message.reply_text("Could not parse transaction data.")
                return True
            tx = repo.get_transaction(user_id, tx_id)
            if not tx:
                await update.message.reply_text("Transaction not found.")
                return True
            category = self._pick_category(repo, user_id, parsed.description)
            if not category:
                await update.message.reply_text("Could not categorize this transaction.")
                return True
            repo.update_transaction(
                user_id,
                tx_id,
                int(category["id"]),
                parsed.amount,
                parsed.tx_date,
                parsed.description,
                parts[1],
            )
            rebuild_month_overspend_states(repo, user_id, parsed.tx_date.year, parsed.tx_date.month)
            self.state.pending_menu_input.pop(user_id, None)
            await update.message.reply_text(
                "✅ Transaction updated.",
                reply_markup=self._menu_keyboard("transactions"),
            )
            return True
        if pending_key == "transaction_add":
            parsed = parse_expense_input(message, date.today())
            if not parsed:
                await update.message.reply_text(
                    "Could not parse expense. Examples: 30 Groceries, 5e Beer yesterday"
                )
                return True
            category = self._pick_category(repo, user_id, parsed.description)
            if not category:
                await update.message.reply_text(
                    "Could not categorize this expense. Include category name in text."
                )
                return True
            tx_id = repo.add_transaction(
                user_id=user_id,
                category_id=int(category["id"]),
                amount=parsed.amount,
                tx_date=parsed.tx_date,
                description=parsed.description,
                raw_text=message,
            )
            overspend = evaluate_overspend(
                repo, user_id, int(category["id"]), parsed.tx_date.year, parsed.tx_date.month
            )
            self.state.pending_menu_input.pop(user_id, None)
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
        alias_match = repo.find_category_by_alias(user_id, description)
        if alias_match:
            return alias_match
        description_lower = description.lower()
        categories = repo.list_categories(user_id, include_archived=False)
        named_match = next((c for c in categories if str(c["name"]).lower() in description_lower), None)
        if named_match:
            return named_match
        candidates = [(int(row["id"]), str(row["name"])) for row in categories]
        if not candidates:
            return None
        picked = self.categorizer.classify(description, candidates)
        if not picked or picked.score < 0.34:
            return None
        return repo.get_category_by_id(user_id, picked.category_id)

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
        now_utc = datetime.now(tz=ZoneInfo("UTC"))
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
                status = ensure_profile_completion(repo, user_id, local_now.date())
                if not status.setup_completed:
                    continue
                setting = repo.get_income_setting(user_id)
                if (
                    setting
                    and setting["mode"] == IncomeMode.MONTHLY_CONFIRMATION.value
                    and resolve_month_income(repo, user_id, local_now.year, local_now.month) is None
                ):
                    await context.bot.send_message(
                        chat_id=int(user["telegram_user_id"]),
                        text="Set income for this month to unlock daily and monthly savings reports. Use /income <amount>.",
                    )
                    continue
                if local_now.hour == report_hour and local_now.minute == report_minute:
                    daily = build_daily_report(repo, user_id, local_now, timezone)
                    await context.bot.send_message(
                        chat_id=int(user["telegram_user_id"]),
                        text=render_report(daily, user["currency"]),
                        parse_mode="HTML",
                    )
                # Weekly report scheduler is disabled for now.
                # if is_weekly_send_time(
                #     local_now, int(user["weekly_report_day"]), report_hour, report_minute
                # ):
                #     weekly = build_weekly_report(repo, user_id, local_now, timezone)
                #     await context.bot.send_message(
                #         chat_id=int(user["telegram_user_id"]),
                #         text=render_report(weekly, user["currency"]),
                #         parse_mode="HTML",
                #     )
                if is_monthly_send_time(local_now, report_hour, report_minute):
                    monthly = build_monthly_report(repo, user_id, local_now, timezone)
                    await context.bot.send_message(
                        chat_id=int(user["telegram_user_id"]),
                        text=render_report(monthly, user["currency"]),
                        parse_mode="HTML",
                    )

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
                self.state.pending_setting_input.pop(user_id, None)
                self.state.pending_menu_input.pop(user_id, None)
                await query.message.reply_text(
                    "✅ Pending action cancelled.",
                    reply_markup=self._menu_keyboard("main"),
                )
                return
            await self._handle_menu_action(query, action)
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
                        self.state.pending_setting_input.pop(user_id, None)
                        self.state.pending_menu_input.pop(user_id, None)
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
            report_type = data.split(":", 1)[1]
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
                if report_type == "daily":
                    payload = build_daily_report(repo, int(user["id"]), now, timezone)
                # elif report_type == "weekly":
                #     payload = build_weekly_report(repo, int(user["id"]), now, timezone)
                elif report_type == "monthly":
                    payload = build_monthly_report(repo, int(user["id"]), now, timezone)
                else:
                    return
                await query.message.reply_text(
                    render_report(payload, user["currency"]), parse_mode="HTML"
                )
            return
        if data.startswith("edit_tx:"):
            tx_id = int(data.split(":", 1)[1])
            await query.message.reply_text(
                "✏️ Edit this expense with:\n"
                f"/transaction_edit {tx_id} <amount description date>\n"
                f"Example: /transaction_edit {tx_id} 25 Groceries yesterday"
            )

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
                    kind = "mandatory" if row["category_type"] == "mandatory" else "optional"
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
                self.state.pending_menu_input[user_id] = "category_add"
                await query.message.reply_text(
                    "➕ Add category\n"
                    "Send one line in format:\n"
                    "CategoryName Amount [m]\n\n"
                    "Examples:\n"
                    "Food 300\n"
                    "Housing 700 m\n"
                    "Utilities 100 m",
                    reply_markup=self._cancel_prompt_keyboard(),
                )
                return
            if action == "category_edit":
                active_rows = [r for r in repo.list_categories(user_id, include_archived=False)]
                if not active_rows:
                    await query.message.reply_text("No active categories to edit.")
                    return
                self.state.pending_menu_input[user_id] = "category_edit"
                lines = ["✏️ <b>Edit category</b>", "Active categories:"]
                for row in active_rows:
                    kind = "mandatory" if row["category_type"] == "mandatory" else "optional"
                    lines.append(
                        f"• {row['name']} ({kind}, {self._fmt_amount(float(row['planned_amount']))} {user['currency']})"
                    )
                lines.append("")
                lines.append("Send updated line in format:")
                lines.append("Food 350")
                lines.append("Housing 700 m")
                await query.message.reply_text(
                    "\n".join(lines),
                    parse_mode="HTML",
                    reply_markup=self._cancel_prompt_keyboard(),
                )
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
                now = datetime.now(tz=ZoneInfo(user["timezone"])) if user["timezone"] else datetime.now()
                rows = repo.list_month_transactions(user_id, now.year, now.month)
                self.state.pending_menu_input[user_id] = "transaction_edit"
                lines = ["✏️ <b>Edit transaction</b>", "This month transactions:"]
                if rows:
                    for row in rows[:20]:
                        lines.append(
                            f"• #{row['id']} {row['tx_date']} {self._fmt_amount(float(row['amount']))} {user['currency']} {row['category_name']}"
                        )
                else:
                    lines.append("• No transactions this month yet.")
                lines.append("")
                lines.append("Send edit as:")
                lines.append("<code>&lt;id&gt; &lt;amount description date&gt;</code>")
                lines.append("Example: 4 25 Groceries yesterday")
                await query.message.reply_text(
                    "\n".join(lines),
                    parse_mode="HTML",
                    reply_markup=self._cancel_prompt_keyboard(),
                )
                return
            if action == "transaction_add":
                self.state.pending_menu_input[user_id] = "transaction_add"
                await query.message.reply_text(
                    "➕ <b>Add transaction</b>\n"
                    "Send expense as plain text, for example:\n"
                    "• <code>30 Groceries</code>\n"
                    "• <code>5e Beer yesterday</code>\n"
                    "• <code>1500 Rent 05.05</code>",
                    parse_mode="HTML",
                    reply_markup=self._cancel_prompt_keyboard(),
                )
                return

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
        timezones = [
            "UTC",
            "Europe/London",
            "Europe/Berlin",
            "Europe/Paris",
            "Europe/Warsaw",
            "Europe/Kiev",
            "Europe/Moscow",
            "Asia/Tbilisi",
            "Asia/Dubai",
            "Asia/Almaty",
            "Asia/Bangkok",
            "Asia/Singapore",
            "Asia/Tokyo",
            "Australia/Sydney",
            "America/New_York",
            "America/Chicago",
            "America/Denver",
            "America/Los_Angeles",
            "America/Sao_Paulo",
        ]
        page_size = 6
        page_count = max(1, (len(timezones) + page_size - 1) // page_size)
        safe_page = max(0, min(page, page_count - 1))
        start = safe_page * page_size
        chunk = timezones[start : start + page_size]

        rows = []
        for tz in chunk:
            rows.append(
                [InlineKeyboardButton(self._timezone_label(tz), callback_data=f"tz_set:{tz}")]
            )
        nav = []
        if safe_page > 0:
            nav.append(InlineKeyboardButton("⬅️ Prev", callback_data=f"tz_page:{safe_page - 1}"))
        if safe_page < page_count - 1:
            nav.append(InlineKeyboardButton("Next ➡️", callback_data=f"tz_page:{safe_page + 1}"))
        if nav:
            rows.append(nav)
        rows.append([InlineKeyboardButton("⬅️ Back", callback_data="menu:settings")])
        return InlineKeyboardMarkup(rows)

    def _timezone_label(self, timezone: str) -> str:
        now = datetime.now(tz=ZoneInfo(timezone))
        offset = now.utcoffset()
        if offset is None:
            return timezone
        total_minutes = int(offset.total_seconds() // 60)
        sign = "+" if total_minutes >= 0 else "-"
        abs_minutes = abs(total_minutes)
        hours = abs_minutes // 60
        minutes = abs_minutes % 60
        return f"{timezone} (UTC{sign}{hours:02d}:{minutes:02d})"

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
