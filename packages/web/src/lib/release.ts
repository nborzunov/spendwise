declare const __APP_VERSION__: string;

export const appVersion = __APP_VERSION__;

export type Release = {
  version: string;
  date: string;
  changes: string[];
};

/** Newest release first. Its version matches `version` in the root package.json. */
export const releases: Release[] = [
  {
    version: "1.1.0",
    date: "2026-09-28",
    changes: [
      "Open a Category to see its Transactions, and edit it from there.",
      "Show an overspent Category in bold and an untouched one dimmed.",
      "Put Categories in your own order.",
      "Turn an Expense Category into an Investment Category, or back.",
      "Archive a Category you no longer use.",
    ],
  },
  {
    version: "1.0.0",
    date: "2026-09-27",
    changes: [
      "Sign in with an email one-time code.",
      "Keep Expense Categories and Expenses for the Month.",
      "Set a Limit and see overspend.",
      "Record Income and see Remainder.",
      "Record Investments and compare them to a Target.",
      "Set Opening and see Closing Cash.",
      "Turn Features on or off.",
      "Repeat Income on a schedule.",
      "Move an Expense or Investment to another Category.",
      "Open this version and changelog from Settings.",
    ],
  },
];

export function formatReleaseDate(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}
