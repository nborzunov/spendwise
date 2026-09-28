import type { LedgerSnapshot, User } from "@finance-tracker/domain";
import type { LedgerClient } from "./ledger.ts";
import {
  categoryList,
  dateInTimezone,
  featureOn,
  helpText,
  monthReport,
  monthTitle,
  previousMonths,
  todayReport,
  transactionList,
} from "./present.ts";
import { signInReply } from "./sign-in.ts";

export type ChatButton = { label: string; data?: string; url?: string };

export type ChatReply = {
  chatId: number;
  text: string;
  buttons: ChatButton[][];
  parseMode?: "HTML";
};

export function reply(
  chatId: number,
  text: string,
  buttons: ChatButton[][],
  parseMode?: "HTML",
): ChatReply {
  return parseMode ? { chatId, text, buttons, parseMode } : { chatId, text, buttons };
}

export function button(label: string, data: string): ChatButton {
  return { label, data };
}

export function isListOrReport(data: string): boolean {
  return data === "cat:list" || data === "tx:list" || data.startsWith("report:");
}

export function menuReply(chatId: number, data: string, snapshot: LedgerSnapshot): ChatReply {
  if (data === "menu:categories") {
    return reply(chatId, "Categories", categoryMenu());
  }
  if (data === "menu:transactions") {
    return reply(chatId, "Transactions", transactionMenu(snapshot));
  }
  if (data === "menu:reports") {
    return reply(chatId, "Reports", reportMenu());
  }
  if (data === "menu:help") {
    return helpReply(chatId, snapshot);
  }
  return reply(chatId, "Ledger", mainMenu());
}

export function helpReply(chatId: number, snapshot: LedgerSnapshot): ChatReply {
  return reply(chatId, helpText(snapshot), [[button("Back", "menu:main")]]);
}

export async function listOrReport(
  chatId: number,
  userId: string,
  data: string,
  user: User,
  snapshot: LedgerSnapshot,
  client: LedgerClient,
  now: () => Date,
  signInUrl: string,
): Promise<ChatReply> {
  if (data === "cat:list") {
    return categoryListReply(chatId, snapshot);
  }
  if (data === "tx:list") {
    return transactionListReply(chatId, snapshot);
  }
  return await reportReply(chatId, userId, data, user, snapshot, client, now, signInUrl);
}

function categoryListReply(chatId: number, snapshot: LedgerSnapshot): ChatReply {
  return reply(chatId, categoryList(snapshot), [[button("Back", "menu:categories")]]);
}

function transactionListReply(chatId: number, snapshot: LedgerSnapshot): ChatReply {
  return reply(chatId, transactionList(snapshot), [[button("Back", "menu:transactions")]]);
}

async function reportReply(
  chatId: number,
  userId: string,
  data: string,
  user: User,
  snapshot: LedgerSnapshot,
  client: LedgerClient,
  now: () => Date,
  signInUrl: string,
): Promise<ChatReply> {
  const today = dateInTimezone(now(), user.timezone);
  if (data === "report:month") {
    return reply(chatId, monthReport(snapshot, today), [[button("Back", "menu:reports")]], "HTML");
  }
  if (data === "report:today") {
    return reply(chatId, todayReport(snapshot, today), [[button("Back", "menu:reports")]]);
  }
  if (data === "report:past") {
    const months = previousMonths(snapshot.month, 6);
    return reply(chatId, "Which Month?", [
      ...months.map((month) => [button(monthTitle(month), `report:${month.year}-${month.month}`)]),
      [button("Back", "menu:reports")],
    ]);
  }
  const [year, month] = data.slice("report:".length).split("-").map(Number);
  const past = await client.ledger(userId, { year, month });
  if (!past) {
    return signInReply(chatId, signInUrl);
  }
  return reply(chatId, monthReport(past, today), [[button("Back", "menu:reports")]], "HTML");
}

export function mainMenu(): ChatButton[][] {
  return [
    [button("Categories", "menu:categories")],
    [button("Transactions", "menu:transactions")],
    [button("Reports", "menu:reports")],
    [button("Help", "menu:help")],
  ];
}

export function categoryMenu(): ChatButton[][] {
  return [
    [button("List", "cat:list")],
    [button("Add", "cat:add"), button("Edit", "cat:edit")],
    [button("Back", "menu:main")],
  ];
}

export function transactionMenu(snapshot: LedgerSnapshot): ChatButton[][] {
  const rows: ChatButton[][] = [[button("Add expense", "tx:add:expense")]];
  if (featureOn(snapshot, "investments")) {
    rows.push([button("Add investment", "tx:add:investment")]);
  }
  if (featureOn(snapshot, "income")) {
    rows.push([button("Add income", "tx:add:income")]);
  }
  rows.push([button("List this month", "tx:list")]);
  rows.push([button("Edit", "tx:edit")]);
  if (featureOn(snapshot, "recurrentIncome")) {
    rows.push([button("Repeating income", "income:recurrent")]);
    rows.push([button("Clear repeating income", "income:clear")]);
  }
  rows.push([button("Back", "menu:main")]);
  return rows;
}

export function reportMenu(): ChatButton[][] {
  return [
    [button("This month", "report:month"), button("Today", "report:today")],
    [button("Past months", "report:past")],
    [button("Back", "menu:main")],
  ];
}
