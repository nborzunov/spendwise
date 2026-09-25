import type { Month } from "@finance-tracker/domain";

export type Kind = "expense" | "investment" | "income";

export function money(value: number): string {
  return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

export function formatMonth(month: Month): string {
  return new Date(Date.UTC(month.year, month.month - 1, 1)).toLocaleString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function sameMonth(left: Month, right: Month): boolean {
  return left.year === right.year && left.month === right.month;
}

export function addMonths(month: Month, delta: number): Month {
  const date = new Date(Date.UTC(month.year, month.month - 1 + delta, 1));
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 };
}

export function monthInTimezone(at: Date, timezone: string): Month {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "numeric",
  }).formatToParts(at);
  return {
    year: Number(parts.find((part) => part.type === "year")?.value),
    month: Number(parts.find((part) => part.type === "month")?.value),
  };
}

export function todayStamp(timezone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export function defaultDate(month: Month, timezone: string): string {
  const today = todayStamp(timezone);
  const [year, monthNumber] = today.split("-").map(Number);
  if (year === month.year && monthNumber === month.month) {
    return today;
  }
  return `${month.year}-${String(month.month).padStart(2, "0")}-01`;
}

export function kindLabel(kind: Kind): string {
  if (kind === "income") {
    return "Income";
  }
  return kind === "investment" ? "Investment" : "Expense";
}
