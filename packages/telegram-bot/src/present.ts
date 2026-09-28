import type {
  Expense,
  FeatureId,
  Income,
  Investment,
  LedgerSnapshot,
  Month,
} from "@finance-tracker/domain";

export function pickerCategories(
  snapshot: LedgerSnapshot,
  kind: "expense" | "investment",
): { id: string; name: string; archived: boolean }[] {
  const list = kind === "expense" ? snapshot.categories : snapshot.investmentCategories;
  return list.filter((category) => !category.archived);
}

export function editorCategories(
  snapshot: LedgerSnapshot,
  kind: "expense" | "investment",
): { id: string; name: string; archived: boolean }[] {
  const live = kind === "expense" ? snapshot.categories : snapshot.investmentCategories;
  const archived =
    kind === "expense" ? snapshot.archivedCategories : snapshot.archivedInvestmentCategories;
  const extra = archived.filter((category) => !live.some((entry) => entry.id === category.id));
  return [...live, ...extra];
}

export function featureOn(snapshot: LedgerSnapshot, id: FeatureId): boolean {
  return snapshot.features.find((feature) => feature.id === id)?.enabled !== false;
}

export function formatAmount(value: number): string {
  if (Number.isInteger(value)) {
    return String(value);
  }
  return value.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}

export function dateInTimezone(at: Date, timezone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}

export function monthTitle(month: Month): string {
  return new Date(Date.UTC(month.year, month.month - 1, 1)).toLocaleString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function previousMonths(month: Month, count: number): Month[] {
  const months: Month[] = [];
  let year = month.year;
  let index = month.month;
  for (let step = 0; step < count; step += 1) {
    index -= 1;
    if (index < 1) {
      index = 12;
      year -= 1;
    }
    months.push({ year, month: index });
  }
  return months;
}

export function categoryList(snapshot: LedgerSnapshot): string {
  const lines = ["Expense Categories"];
  const expenses = editorCategories(snapshot, "expense");
  if (expenses.length === 0) {
    lines.push("No Expense Categories yet.");
  }
  for (const category of expenses) {
    const limit = snapshot.limits.find((entry) => entry.categoryId === category.id);
    const name = category.archived ? `${category.name} (archived)` : category.name;
    lines.push(
      featureOn(snapshot, "limits") && limit
        ? `${name} ${formatAmount(limit.limit)}`
        : name,
    );
  }
  if (featureOn(snapshot, "investments")) {
    const investments = editorCategories(snapshot, "investment");
    lines.push("", "Investment Categories");
    if (investments.length === 0) {
      lines.push("No Investment Categories yet.");
    }
    for (const category of investments) {
      const target = snapshot.targets.find((entry) => entry.categoryId === category.id);
      const name = category.archived ? `${category.name} (archived)` : category.name;
      lines.push(target ? `${name} ${formatAmount(target.target)}` : name);
    }
  }
  return lines.join("\n");
}

export function transactionList(snapshot: LedgerSnapshot): string {
  const expenses = snapshot.expenses;
  const investments = featureOn(snapshot, "investments") ? snapshot.investments : [];
  const incomes = featureOn(snapshot, "income") ? snapshot.incomes : [];
  if (expenses.length + investments.length + incomes.length === 0) {
    return "Nothing is recorded yet.";
  }
  const lines = [monthTitle(snapshot.month), "", "Expenses"];
  lines.push(...(expenses.length ? expenses.map((expense) => transactionLine(snapshot, expense, "expense")) : ["None"]));
  if (featureOn(snapshot, "investments")) {
    lines.push("", "Investments");
    lines.push(
      ...(investments.length
        ? investments.map((investment) => transactionLine(snapshot, investment, "investment"))
        : ["None"]),
    );
  }
  if (featureOn(snapshot, "income")) {
    lines.push("", "Income");
    lines.push(...(incomes.length ? incomes.map((income) => incomeLine(income)) : ["None"]));
  }
  return lines.join("\n");
}

export function monthReport(snapshot: LedgerSnapshot, today: string): string {
  const lines = [
    `📊 <b>${escapeHtml(reportTitle(snapshot, today))}</b>`,
    `🗓️ <b>Period:</b> ${monthStart(snapshot.month)} - ${nextMonthStart(snapshot.month)}`,
    `💸 <b>Spendings:</b> ${formatAmount(totalAmount(snapshot.expenses))}`,
  ];
  if (featureOn(snapshot, "income") && snapshot.incomes.length > 0) {
    const savings = totalAmount(snapshot.incomes) - totalAmount(snapshot.expenses);
    lines.push(`🏦 <b>Monthly savings:</b> ${formatAmount(savings)}`);
    lines.push(`📅 <b>Daily savings:</b> ${formatAmount(savings / daysLeft(snapshot.month, today))}`);
  }
  if (featureOn(snapshot, "investments")) {
    lines.push(`📈 <b>Investments:</b> ${formatAmount(totalAmount(snapshot.investments))}`);
  }
  lines.push("");
  const limitsOn = featureOn(snapshot, "limits");
  lines.push(limitsOn ? "🧾 <b>Categories (actual/planned)</b>" : "🧾 <b>Categories</b>");
  if (snapshot.categories.length === 0) {
    lines.push("• No categories in this period");
  }
  for (const category of snapshot.categories) {
    lines.push(expenseCategoryLine(snapshot, category.name, category.id, limitsOn));
  }
  if (featureOn(snapshot, "investments") && snapshot.investmentCategories.length > 0) {
    lines.push("", "📈 <b>Investments (actual/target)</b>");
    for (const category of snapshot.investmentCategories) {
      lines.push(investmentCategoryLine(snapshot, category.name, category.id));
    }
  }
  return lines.join("\n");
}

export function todayReport(snapshot: LedgerSnapshot, today: string): string {
  const expenses = snapshot.expenses.filter((expense) => expense.date === today);
  const investments = featureOn(snapshot, "investments")
    ? snapshot.investments.filter((investment) => investment.date === today)
    : [];
  const incomes = featureOn(snapshot, "income")
    ? snapshot.incomes.filter((income) => income.date === today)
    : [];
  if (expenses.length + investments.length + incomes.length === 0) {
    return "Nothing is recorded yet today.";
  }
  const lines = ["Today", "", "Expenses"];
  lines.push(...(expenses.length ? expenses.map((expense) => transactionLine(snapshot, expense, "expense")) : ["None"]));
  if (featureOn(snapshot, "investments")) {
    lines.push("", "Investments");
    lines.push(
      ...(investments.length
        ? investments.map((investment) => transactionLine(snapshot, investment, "investment"))
        : ["None"]),
    );
  }
  if (featureOn(snapshot, "income")) {
    lines.push("", "Income");
    lines.push(...(incomes.length ? incomes.map((income) => incomeLine(income)) : ["None"]));
  }
  return lines.join("\n");
}

export function helpText(snapshot: LedgerSnapshot): string {
  const categoryParts = ["Expense Categories"];
  if (featureOn(snapshot, "limits")) {
    categoryParts.push("Limits");
  }
  if (featureOn(snapshot, "investments")) {
    categoryParts.push("Investment Categories and Targets");
  }
  const transactionParts = ["Expenses"];
  if (featureOn(snapshot, "investments")) {
    transactionParts.push("Investments");
  }
  if (featureOn(snapshot, "income")) {
    transactionParts.push("Income");
  }
  return [
    `Categories — list, add, and edit ${categoryParts.join(", ")}.`,
    `Transactions — add, list, and edit ${transactionParts.join(", ")}.`,
    "Reports — this Month, today, and a past Month.",
    "Sign in with the email code from the web app to link this chat.",
  ].join("\n");
}

export function transactionLine(
  snapshot: LedgerSnapshot,
  item: Expense | Investment,
  kind: "expense" | "investment",
): string {
  const name = categoryName(snapshot, kind, item.categoryId);
  return `${name} ${formatAmount(item.amount)} ${item.description}`.trim();
}

export function incomeLine(income: Income): string {
  return `Income ${formatAmount(income.amount)} ${income.description}`.trim();
}

export function categoryName(snapshot: LedgerSnapshot, kind: "expense" | "investment", id: string): string {
  return editorCategories(snapshot, kind).find((category) => category.id === id)?.name ?? "Category";
}

function reportTitle(snapshot: LedgerSnapshot, today: string): string {
  const [year, month] = today.split("-").map(Number);
  if (year === snapshot.month.year && month === snapshot.month.month) {
    return "Monthly Report";
  }
  return `Monthly Report — ${monthTitle(snapshot.month)}`;
}

function monthStart(month: Month): string {
  return `${month.year}-${String(month.month).padStart(2, "0")}-01`;
}

function nextMonthStart(month: Month): string {
  if (month.month === 12) {
    return monthStart({ year: month.year + 1, month: 1 });
  }
  return monthStart({ year: month.year, month: month.month + 1 });
}

function daysLeft(month: Month, today: string): number {
  const [year, mon, day] = today.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(month.year, month.month, 0)).getUTCDate();
  const dayOfMonth = year === month.year && mon === month.month ? day : daysInMonth;
  return Math.max(1, daysInMonth - dayOfMonth + 1);
}

function totalAmount(items: { amount: number }[]): number {
  return items.reduce((sum, item) => sum + item.amount, 0);
}

function expenseCategoryLine(
  snapshot: LedgerSnapshot,
  name: string,
  categoryId: string,
  limitsOn: boolean,
): string {
  const spent = snapshot.expenses
    .filter((expense) => expense.categoryId === categoryId)
    .reduce((sum, expense) => sum + expense.amount, 0);
  const label = escapeHtml(name);
  if (!limitsOn) {
    return `• ${label}: ${formatAmount(spent)}`;
  }
  const limit = snapshot.limits.find((entry) => entry.categoryId === categoryId);
  const planned = limit?.limit ?? 0;
  const overspent = spent > planned;
  const shown = overspent ? `🔴 ${label}` : label;
  const suffix = overspent ? ` (${overspentPercent(spent, planned)}% overspent)` : "";
  return `• ${shown}: ${formatAmount(spent)}/${formatAmount(planned)}${suffix}`;
}

function investmentCategoryLine(snapshot: LedgerSnapshot, name: string, categoryId: string): string {
  const invested = snapshot.investments
    .filter((investment) => investment.categoryId === categoryId)
    .reduce((sum, investment) => sum + investment.amount, 0);
  const target = snapshot.targets.find((entry) => entry.categoryId === categoryId);
  const label = escapeHtml(name);
  return target
    ? `• ${label}: ${formatAmount(invested)}/${formatAmount(target.target)}`
    : `• ${label}: ${formatAmount(invested)}`;
}

function overspentPercent(spent: number, planned: number): number {
  const ratio = planned > 0 ? ((spent - planned) / planned) * 100 : 100;
  return Math.round(ratio);
}

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
