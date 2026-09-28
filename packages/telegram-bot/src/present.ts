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

export function monthReport(snapshot: LedgerSnapshot): string {
  const lines = [monthTitle(snapshot.month), "", "Expenses"];
  if (snapshot.categories.length === 0) {
    lines.push("No Expense Categories yet.");
  }
  for (const category of snapshot.categories) {
    const limit = snapshot.limits.find((entry) => entry.categoryId === category.id);
    const spent = limit?.spent ?? 0;
    lines.push(
      featureOn(snapshot, "limits") && limit
        ? `${category.name} ${formatAmount(spent)} / ${formatAmount(limit.limit)}`
        : `${category.name} ${formatAmount(spent)}`,
    );
  }
  if (featureOn(snapshot, "investments")) {
    lines.push("", "Investments");
    if (snapshot.investmentCategories.length === 0) {
      lines.push("No Investment Categories yet.");
    }
    for (const category of snapshot.investmentCategories) {
      const target = snapshot.targets.find((entry) => entry.categoryId === category.id);
      const invested = target?.invested ?? 0;
      lines.push(
        target
          ? `${category.name} ${formatAmount(invested)} / ${formatAmount(target.target)}`
          : `${category.name} ${formatAmount(invested)}`,
      );
    }
  }
  if (featureOn(snapshot, "income")) {
    const total = snapshot.incomes.reduce((sum, income) => sum + income.amount, 0);
    lines.push("", `Income ${formatAmount(total)}`);
  }
  lines.push(`Remainder ${formatAmount(snapshot.remainder)}`);
  if (featureOn(snapshot, "cash")) {
    lines.push(`Closing ${formatAmount(snapshot.closing)}`);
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
