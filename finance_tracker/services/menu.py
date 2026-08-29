from __future__ import annotations


MENU_BUTTONS: dict[str, list[list[tuple[str, str]]]] = {
    "main": [
        [("📂 Categories", "menu:categories")],
        [("💳 Transactions", "menu:transactions")],
        [("📊 Reports", "menu:reports")],
        [("⚙️ Settings", "menu:settings")],
        [("❓ Help", "menu:help")],
    ],
    "help": [
        [("💳 Transactions", "menu:transactions")],
        [("⬅️ Back", "menu:main")],
    ],
    "categories": [
        [("📋 List", "menu_action:category_list")],
        [("➕ Add", "menu_action:category_add"), ("✏️ Edit", "menu_action:category_edit")],
        [("🗃️ Archive", "menu_action:category_archive"), ("♻️ Unarchive", "menu_action:category_unarchive")],
        [("⬅️ Back", "menu:main")],
    ],
    "transactions": [
        [("➕ Add transaction", "menu_action:transaction_add")],
        [("📥 Import statement", "menu_action:transaction_import")],
        [("📋 List (This month)", "menu_action:transactions_list")],
        [("✏️ Edit transaction", "menu_action:transaction_edit")],
        [("⬅️ Back", "menu:main")],
    ],
    "reports": [
        # [("📈 Weekly", "report:weekly")],  # Weekly hidden for now.
        [("📅 Daily", "report:daily"), ("🗓️ Monthly", "report:monthly")],
        [("📜 Past months", "menu_action:past_months")],
        [("⬅️ Back", "menu:main")],
    ],
    "settings": [
        [("💱 Currency", "menu_action:settings_currency")],
        [("📆 Week day", "menu:settings_week_day")],
        [("💼 Income mode", "menu:settings_income_mode")],
        [("💰 Fixed income", "menu_action:settings_fixed_income")],
        [("⏰ Report time", "menu_action:settings_report_time")],
        [("🌍 Timezone", "menu_action:settings_timezone")],
        [("🧪 Debug: reset data", "menu_action:debug_reset_data")],
        [("⬅️ Back", "menu:main")],
    ],
    "settings_week_day": [
        [("Mon", "settings:week_day:0"), ("Tue", "settings:week_day:1"), ("Wed", "settings:week_day:2")],
        [("Thu", "settings:week_day:3"), ("Fri", "settings:week_day:4"), ("Sat", "settings:week_day:5")],
        [("Sun", "settings:week_day:6")],
        [("⬅️ Back", "menu:settings")],
    ],
    "settings_income_mode": [
        [("🔁 Fixed monthly income", "settings:income_mode:fixed")],
        [("📝 Monthly confirmation income", "settings:income_mode:confirmation")],
        [("⬅️ Back", "menu:settings")],
    ],
}


def get_menu_buttons(menu_name: str) -> list[list[tuple[str, str]]]:
    return MENU_BUTTONS.get(menu_name, MENU_BUTTONS["main"])
