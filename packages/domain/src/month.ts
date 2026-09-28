export type Month = {
  year: number;
  month: number;
};

export function monthInTimezone(at: Date, timezone: string): Month {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "numeric",
  }).formatToParts(at);
  const year = Number(parts.find((part) => part.type === "year")?.value);
  const month = Number(parts.find((part) => part.type === "month")?.value);
  return { year, month };
}

export function sameMonth(left: Month, right: Month): boolean {
  return left.year === right.year && left.month === right.month;
}

export function monthKey(month: Month): string {
  return `${month.year}-${String(month.month).padStart(2, "0")}`;
}

export function inMonth(date: string, month: Month): boolean {
  const [year, monthNumber] = date.split("-").map(Number);
  return year === month.year && monthNumber === month.month;
}

export function beforeMonth(date: string, month: Month): boolean {
  const [year, monthNumber] = date.split("-").map(Number);
  return (
    year < month.year || (year === month.year && monthNumber < month.month)
  );
}

export function monthOnOrAfter(month: Month, start: Month): boolean {
  return (
    month.year > start.year ||
    (month.year === start.year && month.month >= start.month)
  );
}

export function monthsBefore(start: Month, month: Month): Month[] {
  const months: Month[] = [];
  let year = start.year;
  let monthNumber = start.month;
  while (
    year < month.year ||
    (year === month.year && monthNumber < month.month)
  ) {
    months.push({ year, month: monthNumber });
    monthNumber += 1;
    if (monthNumber > 12) {
      monthNumber = 1;
      year += 1;
    }
  }
  return months;
}
