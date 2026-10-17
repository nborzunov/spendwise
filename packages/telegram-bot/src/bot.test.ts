import { expect } from "jsr:@std/expect";
import { createApp } from "../../api/src/app.ts";
import { createTestStore } from "../../api/src/test-store.ts";
import { createBot, type ChatReply, type TelegramUpdate } from "./bot.ts";

const BOT_TOKEN = "123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw";
const BOT_CREDENTIAL = "bot-credential-test";
const SIGN_IN_URL = "http://127.0.0.1:4173/";
const ADA_INIT =
  "auth_date=1750000000&query_id=AAE&user=%7B%22id%22%3A4242%2C%22first_name%22%3A%22Ada%22%7D&hash=5409be8d1b23780f78986063a22e6368735cdef859a68c78576bce201c33a5d8";
const OTHER_INIT =
  "auth_date=1750000000&query_id=AAE&user=%7B%22id%22%3A7777%2C%22first_name%22%3A%22Ada%22%7D&hash=cf43fd53d4edbf901cb065e9b5e7d8f9e4d64fa985f5e2dfa5c1ecac0e5598de";
const NOW = () => new Date("2025-06-15T15:06:40Z");

Deno.test("an unlinked chat is sent to sign-in and nowhere else", async () => {
  const { bot } = await session({ link: false });
  const start = await say(bot, 4242, "/start");
  expect(start.text).toBe("Sign in to use your ledger.");
  expect(webUrls(start)).toEqual([SIGN_IN_URL]);
  const typed = await say(bot, 4242, "12 groceries");
  expect(webUrls(typed)).toEqual([SIGN_IN_URL]);
  const photo = await bot.handle(message(4242, { photo: [{}] }));
  expect(webUrls(photo[0])).toEqual([SIGN_IN_URL]);
});

Deno.test("a group chat gets no reply", async () => {
  const { bot } = await session({ link: false });
  const group = await bot.handle({
    update_id: 1,
    message: { chat: { id: -5, type: "group" }, from: { id: 4242 }, text: "/start" },
  });
  expect(group).toEqual([]);
});

Deno.test("a linked chat offers Categories, Transactions, reports, and help", async () => {
  const { bot } = await session();
  const menu = await say(bot, 4242, "/start");
  expect(labels(menu)).toEqual(["Categories", "Transactions", "Reports", "Help"]);
  expect(webUrls(menu)).toEqual([]);
  expect(menu.text.toLowerCase()).not.toContain("settings");
  expect(labels(menu).join(" ").toLowerCase()).not.toContain("import");
  const transactions = await tap(bot, 4242, menu, "Transactions");
  expect(labels(transactions)).toContain("Add expense");
  expect(labels(transactions)).toContain("List this month");
  expect(labels(transactions).join(" ").toLowerCase()).not.toContain("import");
  expect(labels(transactions).join(" ").toLowerCase()).not.toContain("settings");
  const help = await say(bot, 4242, "/help");
  expect(help.text).toMatch(/categor/i);
  expect(help.text).toMatch(/transaction/i);
  expect(help.text).toMatch(/report/i);
  expect(help.text).toMatch(/sign in/i);
  expect(help.text).not.toMatch(/settings/i);
  expect(help.text).not.toMatch(/import/i);
  expect(webUrls(help)).toEqual([]);
});

Deno.test("a linked chat can add, list, and change Categories", async () => {
  const { app, bot } = await session();
  let menu = await say(bot, 4242, "/start");
  let reply = await tap(bot, 4242, menu, "Categories");
  reply = await tap(bot, 4242, reply, "Add");
  reply = await tap(bot, 4242, reply, "Expense");
  reply = await say(bot, 4242, "   ");
  expect(reply.text).toBe("A name is required.");
  reply = await say(bot, 4242, "Groceries");
  reply = await say(bot, 4242, "nope");
  expect(reply.text).toBe("Enter a Limit that is zero or more.");
  reply = await say(bot, 4242, "400");
  expect(reply.text).toBe("Added Groceries.");

  reply = await tap(bot, 4242, reply, "Add");
  reply = await tap(bot, 4242, reply, "Expense");
  reply = await say(bot, 4242, "Groceries");
  reply = await say(bot, 4242, "10");
  expect(reply.text).toBe("an expense category with that name already exists");

  reply = await tap(bot, 4242, reply, "Add");
  reply = await tap(bot, 4242, reply, "Investment");
  reply = await say(bot, 4242, "Stocks");
  reply = await say(bot, 4242, "100");
  expect(reply.text).toBe("Added Stocks.");

  const listed = await tap(bot, 4242, reply, "List");
  expect(listed.text).toContain("Groceries 400");
  expect(listed.text).toContain("Stocks 100");

  reply = await tap(bot, 4242, await say(bot, 4242, "/menu"), "Categories");
  reply = await tap(bot, 4242, reply, "Edit");
  reply = await tap(bot, 4242, reply, "Groceries");
  reply = await tap(bot, 4242, reply, "Rename");
  reply = await say(bot, 4242, "Food");
  expect(reply.text).toBe("Renamed to Food.");
  reply = await tap(bot, 4242, reply, "Edit");
  reply = await tap(bot, 4242, reply, "Food");
  reply = await tap(bot, 4242, reply, "Change default");
  reply = await say(bot, 4242, "250");
  expect(reply.text).toBe("Default Limit is 250.");
  reply = await tap(bot, 4242, reply, "Edit");
  reply = await tap(bot, 4242, reply, "Food");
  reply = await tap(bot, 4242, reply, "Change this month");
  reply = await say(bot, 4242, "50");
  expect(reply.text).toBe("This Month's Limit is 50.");

  reply = await tap(bot, 4242, reply, "Edit");
  reply = await tap(bot, 4242, reply, "Food");
  reply = await tap(bot, 4242, reply, "Archive");
  expect(labels(reply)).toContain("Restore");
  reply = await tap(bot, 4242, reply, "Back");
  const archivedList = await tap(bot, 4242, reply, "List");
  expect(archivedList.text).toContain("Food (archived)");
  reply = await tap(bot, 4242, archivedList, "Back");
  reply = await tap(bot, 4242, reply, "Edit");
  reply = await tap(bot, 4242, reply, "Food (archived)");
  reply = await tap(bot, 4242, reply, "Restore");
  expect(labels(reply)).toContain("Archive");

  const june = await ledger(app, "4242");
  expect(june.categories).toEqual([expect.objectContaining({ name: "Food", defaultLimit: 250 })]);
  expect(june.limits).toEqual([expect.objectContaining({ limit: 50 })]);
  expect(june.investmentCategories).toEqual([expect.objectContaining({ name: "Stocks", defaultTarget: 100 })]);
  const july = await ledger(app, "4242", "2025", "7");
  expect(july.categories).toEqual([expect.objectContaining({ name: "Food", defaultLimit: 250 })]);
  expect(july.limits).toEqual([expect.objectContaining({ limit: 250 })]);
  menu = reply;
});

Deno.test("an Expense is added by choosing a Category, then the amount, description, and date", async () => {
  const { app, bot, cookie } = await session();
  await addExpenseCategory(bot, "Groceries", "400");
  let reply = await tap(bot, 4242, await say(bot, 4242, "/menu"), "Transactions");
  reply = await tap(bot, 4242, reply, "Add expense");
  reply = await tap(bot, 4242, reply, "Groceries");
  reply = await say(bot, 4242, "12");
  expect(reply.text).toContain("Groceries");
  expect(reply.text).toContain("12");
  expect(reply.text).toContain("2025-06-15");
  reply = await tap(bot, 4242, reply, "Description");
  reply = await say(bot, 4242, "lidl");
  expect(reply.text).toContain("lidl");
  reply = await tap(bot, 4242, reply, "Date");
  reply = await say(bot, 4242, "yesterday");
  expect(reply.text).toBe("Use a date like 2025-06-15.");
  reply = await say(bot, 4242, "2025-06-10");
  expect(reply.text).toContain("2025-06-10");
  reply = await tap(bot, 4242, reply, "Save");
  expect(reply.text).toBe("Saved.");
  expect(webUrls(reply)).toEqual([]);

  const fromChat = await ledger(app, "4242");
  expect(fromChat.expenses).toEqual([
    expect.objectContaining({ amount: 12, description: "lidl", date: "2025-06-10" }),
  ]);
  const fromWeb = await app.request("/expenses?year=2025&month=6", { headers: { cookie } });
  expect(await fromWeb.json()).toMatchObject({
    expenses: [expect.objectContaining({ amount: 12, description: "lidl" })],
  });
});

Deno.test("a typed Expense posts when the Category name matches", async () => {
  const { app, bot } = await session();
  await addExpenseCategory(bot, "Groceries", "400");
  const posted = await say(bot, 4242, "12 Groceries");
  expect(posted.text).toContain("Saved.");
  expect(labels(posted)).not.toContain("Groceries");
  expect((await ledger(app, "4242")).expenses).toEqual([
    expect.objectContaining({ amount: 12, description: "Groceries" }),
  ]);
});

Deno.test("a typed Expense delivered again records one Expense", async () => {
  const { bot, now, store } = await session();
  await addExpenseCategory(bot, "Groceries", "400");
  const update: TelegramUpdate = {
    update_id: 77,
    message: { chat: { id: 4242, type: "private" }, from: { id: 4242 }, text: "12 Groceries" },
  };
  const posted = await bot.handle(update);
  expect(posted[0]?.text).toContain("Saved.");

  const restartedApp = createApp({ mailer: recordingMailer(),
    now,
    store, botToken: BOT_TOKEN,
    botCredential: BOT_CREDENTIAL });
  const restarted = createBot({
    apiBase: "http://ledger.test/",
    credential: BOT_CREDENTIAL,
    signInUrl: SIGN_IN_URL,
    fetchImpl: appFetch(restartedApp),
    now,
  });
  await restarted.handle(update);

  expect((await ledger(restartedApp, "4242")).expenses).toEqual([
    expect.objectContaining({ amount: 12, description: "Groceries" }),
  ]);
});

Deno.test("a typed Expense asks which Category when the name does not match", async () => {
  const { app, bot } = await session();
  await addExpenseCategory(bot, "Groceries", "400");
  const asked = await say(bot, 4242, "9 coffee");
  expect(asked.text).toBe("Which Category?");
  expect(labels(asked)).toContain("Groceries");
  const chosen = await tap(bot, 4242, asked, "Groceries");
  expect(chosen.text).toContain("Saved.");
  expect((await ledger(app, "4242")).expenses).toEqual([
    expect.objectContaining({ amount: 9, description: "coffee" }),
  ]);
});

Deno.test("the first Expense that puts a Category over its Limit says so", async () => {
  const { bot } = await session();
  await addExpenseCategory(bot, "Groceries", "10");
  const saved = await say(bot, 4242, "12 Groceries");
  expect(saved.text).toBe("Saved.\nGroceries is over the Limit.");
});

Deno.test("a later Expense on a Category already over its Limit stays quiet", async () => {
  const { bot } = await session();
  await addExpenseCategory(bot, "Groceries", "10");
  await say(bot, 4242, "12 Groceries");
  const again = await say(bot, 4242, "1 Groceries");
  expect(again.text).toBe("Saved.");
});

Deno.test("an empty Month says that nothing is recorded yet", async () => {
  const { bot } = await session();
  const empty = await tap(bot, 4242, await say(bot, 4242, "/menu"), "Transactions");
  const listed = await tap(bot, 4242, empty, "List this month");
  expect(listed.text).toBe("Nothing is recorded yet.");
});

Deno.test("a filled Month lists Expenses, Investments, and Income", async () => {
  const { app, bot, cookie } = await session();
  await addExpenseCategory(bot, "Groceries", "400");
  await addInvestmentCategory(bot, "Stocks", "100");
  let reply = await tap(bot, 4242, await say(bot, 4242, "/menu"), "Transactions");
  reply = await tap(bot, 4242, reply, "Add investment");
  reply = await tap(bot, 4242, reply, "Stocks");
  reply = await say(bot, 4242, "40");
  reply = await tap(bot, 4242, reply, "Save");
  expect(reply.text).toContain("Saved.");

  reply = await tap(bot, 4242, reply, "Add income");
  reply = await say(bot, 4242, "1000");
  expect(reply.text).toContain("2025-06-15");
  reply = await tap(bot, 4242, reply, "Description");
  reply = await say(bot, 4242, "salary");
  reply = await tap(bot, 4242, reply, "Save");

  await app.request("/expenses", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({
      categoryId: (await ledger(app, "4242")).categories[0].id,
      amount: 12,
      date: "2025-06-15",
      description: "market",
    }),
  });

  const month = await tap(bot, 4242, await tap(bot, 4242, await say(bot, 4242, "/menu"), "Transactions"), "List this month");
  expect(month.text).toContain("Groceries 12 market");
  expect(month.text).toContain("Stocks 40");
  expect(month.text).toContain("Income 1000 salary");
});

Deno.test("an Expense, an Investment, and an Income can be edited from the chat", async () => {
  const { app, bot } = await session();
  await addExpenseCategory(bot, "Groceries", "400");
  await addExpenseCategory(bot, "Transport", "100");
  await addInvestmentCategory(bot, "Stocks", "100");
  await say(bot, 4242, "12 Groceries");
  let reply = await tap(bot, 4242, await say(bot, 4242, "/menu"), "Transactions");
  reply = await tap(bot, 4242, reply, "Add investment");
  reply = await tap(bot, 4242, reply, "Stocks");
  reply = await say(bot, 4242, "40");
  await tap(bot, 4242, reply, "Save");
  reply = await tap(bot, 4242, await say(bot, 4242, "/menu"), "Transactions");
  reply = await tap(bot, 4242, reply, "Add income");
  reply = await say(bot, 4242, "1000");
  reply = await tap(bot, 4242, reply, "Description");
  reply = await say(bot, 4242, "salary");
  await tap(bot, 4242, reply, "Save");

  reply = await tap(bot, 4242, await say(bot, 4242, "/menu"), "Transactions");
  reply = await tap(bot, 4242, reply, "Edit");
  reply = await tap(bot, 4242, reply, "Groceries 12 Groceries");
  reply = await tap(bot, 4242, reply, "Amount");
  reply = await say(bot, 4242, "15");
  reply = await tap(bot, 4242, reply, "Category");
  reply = await tap(bot, 4242, reply, "Transport");
  reply = await tap(bot, 4242, reply, "Description");
  await say(bot, 4242, "bus");

  reply = await tap(bot, 4242, await say(bot, 4242, "/menu"), "Transactions");
  reply = await tap(bot, 4242, reply, "Edit");
  reply = await tap(bot, 4242, reply, "Stocks 40");
  reply = await tap(bot, 4242, reply, "Amount");
  await say(bot, 4242, "45");

  reply = await tap(bot, 4242, await say(bot, 4242, "/menu"), "Transactions");
  reply = await tap(bot, 4242, reply, "Edit");
  reply = await tap(bot, 4242, reply, "Income 1000 salary");
  reply = await tap(bot, 4242, reply, "Amount");
  await say(bot, 4242, "900");

  const body = await ledger(app, "4242");
  const transport = body.categories.find((category) => category.name === "Transport");
  expect(body.expenses).toEqual([
    expect.objectContaining({ amount: 15, description: "bus", categoryId: transport?.id, date: "2025-06-15" }),
  ]);
  expect(body.investments).toEqual([expect.objectContaining({ amount: 45 })]);
  expect(body.incomes.filter((income) => !income.id.startsWith("recurrent:"))).toEqual([
    expect.objectContaining({ amount: 900, description: "salary" }),
  ]);
});

Deno.test("a repeating Income can be set and cleared from the chat", async () => {
  const { app, bot } = await session();
  let reply = await tap(bot, 4242, await say(bot, 4242, "/menu"), "Transactions");
  reply = await tap(bot, 4242, reply, "Repeating income");
  reply = await say(bot, 4242, "3000");
  reply = await say(bot, 4242, "salary");
  expect(reply.text).toBe("Repeating Income set to 3000.");
  expect((await ledger(app, "4242")).recurrentIncome).toEqual({ amount: 3000, description: "salary" });
  reply = await tap(bot, 4242, reply, "Clear repeating income");
  expect(reply.text).toBe("Repeating Income cleared.");
  expect((await ledger(app, "4242")).recurrentIncome).toBeNull();
});

Deno.test("a Month report, today, and a past Month are chat replies", async () => {
  const { app, bot } = await session();
  await addExpenseCategory(bot, "Groceries", "400");
  await addExpenseCategory(bot, "Housing", "300");
  await addExpenseCategory(bot, "R&D", "10");
  await addInvestmentCategory(bot, "Stocks", "100");
  const body = await ledger(app, "4242");
  await postExpense(app, body.categories[0].id, 12, "2025-06-15", "lidl");
  await postExpense(app, body.categories[0].id, 80, "2025-06-14", "old");
  await postExpense(app, body.categories[0].id, 7, "2025-05-10", "may");
  await postExpense(app, body.categories[1].id, 370, "2025-06-15", "rent");
  const investment = body.investmentCategories[0].id;
  await app.request("/investments", {
    method: "POST",
    headers: { "content-type": "application/json", ...botHeaders("4242") },
    body: JSON.stringify({ categoryId: investment, amount: 40, date: "2025-06-15", description: "buy" }),
  });
  await app.request("/incomes", {
    method: "POST",
    headers: { "content-type": "application/json", ...botHeaders("4242") },
    body: JSON.stringify({ amount: 1000, date: "2025-06-15", description: "salary" }),
  });

  const reports = await tap(bot, 4242, await say(bot, 4242, "/menu"), "Reports");
  const month = await tap(bot, 4242, reports, "This month");
  expect(month.parseMode).toBe("HTML");
  expect(month.text).toBe(
    [
      "📊 <b>Monthly Report</b>",
      "🗓️ <b>Period:</b> 2025-06-01 - 2025-07-01",
      "💸 <b>Spendings:</b> 462",
      "🏦 <b>Monthly savings:</b> 538",
      "📅 <b>Daily savings:</b> 33.63",
      "📈 <b>Investments:</b> 40",
      "",
      "🧾 <b>Categories (actual/planned)</b>",
      "• Groceries: 92/400",
      "• 🔴 Housing: 370/300 (23% overspent)",
      "• R&amp;D: 0/10",
      "",
      "📈 <b>Investments (actual/target)</b>",
      "• Stocks: 40/100",
    ].join("\n"),
  );
  expect(webUrls(month)).toEqual([]);

  const today = await tap(bot, 4242, await tap(bot, 4242, await say(bot, 4242, "/menu"), "Reports"), "Today");
  expect(today.text).toContain("Groceries 12 lidl");
  expect(today.text).toContain("Stocks 40 buy");
  expect(today.text).toContain("Income 1000 salary");
  expect(today.text).not.toContain("80");
  expect(today.text).not.toContain("old");

  const past = await tap(bot, 4242, await tap(bot, 4242, await say(bot, 4242, "/menu"), "Reports"), "Past months");
  expect(labels(past)).toContain("May 2025");
  const may = await tap(bot, 4242, past, "May 2025");
  expect(may.parseMode).toBe("HTML");
  expect(may.text).toBe(
    [
      "📊 <b>Monthly Report — May 2025</b>",
      "🗓️ <b>Period:</b> 2025-05-01 - 2025-06-01",
      "💸 <b>Spendings:</b> 7",
      "📈 <b>Investments:</b> 0",
      "",
      "🧾 <b>Categories (actual/planned)</b>",
      "• Groceries: 7/400",
      "• Housing: 0/300",
      "• R&amp;D: 0/10",
      "",
      "📈 <b>Investments (actual/target)</b>",
      "• Stocks: 0/100",
    ].join("\n"),
  );
  expect(may.text).not.toContain("lidl");
});

Deno.test("cancel drops a half-entered Expense", async () => {
  const { app, bot } = await session();
  await addExpenseCategory(bot, "Groceries", "400");
  let reply = await tap(bot, 4242, await say(bot, 4242, "/menu"), "Transactions");
  reply = await tap(bot, 4242, reply, "Add expense");
  reply = await tap(bot, 4242, reply, "Groceries");
  reply = await say(bot, 4242, "/cancel");
  expect(reply.text).toBe("Cancelled.");
  await say(bot, 4242, "12");
  expect((await ledger(app, "4242")).expenses).toEqual([]);
});

Deno.test("a file is refused", async () => {
  const { bot } = await session();
  const file = (await bot.handle(message(4242, { document: { file_id: "stmt" } })))[0];
  expect(file.text).toBe("Files are not accepted.");
  expect(webUrls(file)).toEqual([]);
});

Deno.test("the Expense date defaults to today in the User's timezone", async () => {
  const { app, bot } = await session({ now: () => new Date("2025-06-15T22:30:00Z") });
  await addExpenseCategory(bot, "Groceries", "400");
  let reply = await tap(bot, 4242, await say(bot, 4242, "/menu"), "Transactions");
  reply = await tap(bot, 4242, reply, "Add expense");
  reply = await tap(bot, 4242, reply, "Groceries");
  reply = await say(bot, 4242, "12");
  expect(reply.text).toContain("2025-06-16");
  await tap(bot, 4242, reply, "Save");
  expect((await ledger(app, "4242")).expenses).toEqual([
    expect.objectContaining({ date: "2025-06-16", amount: 12 }),
  ]);
});

Deno.test("another chat keeps its own books", async () => {
  const mailer = recordingMailer();
  const app = createApp({
    mailer,
    now: NOW,
    botToken: BOT_TOKEN,
    botCredential: BOT_CREDENTIAL,
    store: await createTestStore(),
  });
  await link(app, mailer, "ada@example.com", ADA_INIT);
  await link(app, mailer, "bob@example.com", OTHER_INIT);
  const bot = createBot({
    apiBase: "http://ledger.test/",
    credential: BOT_CREDENTIAL,
    signInUrl: SIGN_IN_URL,
    fetchImpl: appFetch(app),
    now: NOW,
  });
  await addExpenseCategory(bot, "Groceries", "400");
  let reply = await say(bot, 7777, "/menu");
  reply = await tap(bot, 7777, reply, "Categories");
  reply = await tap(bot, 7777, reply, "Add");
  reply = await tap(bot, 7777, reply, "Expense");
  reply = await say(bot, 7777, "Rent");
  await say(bot, 7777, "20");
  expect((await ledger(app, "4242")).categories.map((category) => category.name)).toEqual(["Groceries"]);
  expect((await ledger(app, "7777")).categories.map((category) => category.name)).toEqual(["Rent"]);
});

Deno.test("a disabled Feature is absent from the chat", async () => {
  const { app, bot, cookie } = await session();
  await addExpenseCategory(bot, "Groceries", "400");
  await addInvestmentCategory(bot, "Stocks", "100");
  await disable(app, cookie, "investments");
  await disable(app, cookie, "income");
  await disable(app, cookie, "limits");
  await disable(app, cookie, "cash");
  await disable(app, cookie, "recurrentIncome");

  const transactions = await tap(bot, 4242, await say(bot, 4242, "/menu"), "Transactions");
  const names = labels(transactions).join(" ");
  expect(names).not.toContain("Add investment");
  expect(names).not.toContain("Add income");
  expect(names).not.toContain("Repeating income");
  const categories = await tap(bot, 4242, await say(bot, 4242, "/menu"), "Categories");
  const listed = await tap(bot, 4242, categories, "List");
  expect(listed.text).toContain("Groceries");
  expect(listed.text).not.toContain("400");
  expect(listed.text).not.toContain("Stocks");
  const help = await say(bot, 4242, "/help");
  expect(help.text).not.toMatch(/investment/i);
  const report = await tap(
    bot,
    4242,
    await tap(bot, 4242, await say(bot, 4242, "/menu"), "Reports"),
    "This month",
  );
  expect(report.parseMode).toBe("HTML");
  expect(report.text).not.toContain("Investments");
  expect(report.text).not.toContain("Income");
  expect(report.text).not.toContain("savings");
  expect(report.text).not.toContain("Closing");
  expect(report.text).toContain("• Groceries: 0");
  expect(report.text).not.toContain("actual/planned");
  expect(report.text).not.toContain("Groceries: 0/");
});

type LedgerBody = {
  categories: { id: string; name: string; defaultLimit: number }[];
  investmentCategories: { id: string; name: string; defaultTarget: number }[];
  expenses: { amount: number; description: string; date: string; categoryId: string }[];
  investments: { amount: number; description: string; categoryId: string }[];
  incomes: { id: string; amount: number; description: string }[];
  limits: { limit: number }[];
  recurrentIncome: { amount: number; description: string } | null;
};

async function session(options: { link?: boolean; now?: () => Date } = {}) {
  const now = options.now ?? NOW;
  const mailer = recordingMailer();
  const store = await createTestStore();
  const app = createApp({ mailer, now, store, botToken: BOT_TOKEN, botCredential: BOT_CREDENTIAL });
  const cookie =
    options.link === false ? "" : await link(app, mailer, "ada@example.com", ADA_INIT);
  const bot = createBot({
    apiBase: "http://ledger.test/",
    credential: BOT_CREDENTIAL,
    signInUrl: SIGN_IN_URL,
    fetchImpl: appFetch(app),
    now,
  });
  return { app, bot, cookie, now, store };
}

async function link(
  app: ReturnType<typeof createApp>,
  mailer: ReturnType<typeof recordingMailer>,
  email: string,
  initData: string,
) {
  const requested = await app.request("/auth/email/request", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email }),
  });
  expect(requested.status).toBe(200);
  const code = mailer.sent.at(-1)?.code ?? "";
  const verify = await app.request("/auth/email/verify", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, code, timezone: "Europe/Berlin" }),
  });
  const cookie = sessionCookie(verify);
  const linked = await app.request("/telegram/link", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ initData }),
  });
  expect(linked.status).toBe(200);
  return cookie;
}

async function addExpenseCategory(bot: ReturnType<typeof createBot>, name: string, limit: string) {
  let reply = await tap(bot, 4242, await say(bot, 4242, "/menu"), "Categories");
  reply = await tap(bot, 4242, reply, "Add");
  reply = await tap(bot, 4242, reply, "Expense");
  reply = await say(bot, 4242, name);
  await say(bot, 4242, limit);
}

async function addInvestmentCategory(bot: ReturnType<typeof createBot>, name: string, target: string) {
  let reply = await tap(bot, 4242, await say(bot, 4242, "/menu"), "Categories");
  reply = await tap(bot, 4242, reply, "Add");
  reply = await tap(bot, 4242, reply, "Investment");
  reply = await say(bot, 4242, name);
  await say(bot, 4242, target);
}

async function ledger(app: ReturnType<typeof createApp>, telegramUserId: string, year?: string, month?: string) {
  const y = year ?? "2025";
  const m = month ?? "6";
  const headers = botHeaders(telegramUserId);
  const responses = await Promise.all([
    app.request("/expense-categories", { headers }),
    app.request("/investment-categories", { headers }),
    app.request(`/expenses?year=${y}&month=${m}`, { headers }),
    app.request(`/investments?year=${y}&month=${m}`, { headers }),
    app.request(`/incomes?year=${y}&month=${m}`, { headers }),
    app.request(`/months/${y}/${m}/summary`, { headers }),
    app.request("/recurrent-income", { headers }),
  ]);
  for (const response of responses) {
    expect(response.status).toBe(200);
  }
  const [
    categoriesBody,
    investmentCategoriesBody,
    expensesBody,
    investmentsBody,
    incomesBody,
    summaryBody,
    recurrentBody,
  ] = await Promise.all(responses.map((response) => response.json())) as [
    { categories: LedgerBody["categories"] },
    { categories: LedgerBody["investmentCategories"] },
    { expenses: LedgerBody["expenses"] },
    { investments: LedgerBody["investments"] },
    { incomes: LedgerBody["incomes"] },
    { limits: LedgerBody["limits"] },
    { recurrentIncome: LedgerBody["recurrentIncome"] },
  ];
  return {
    categories: categoriesBody.categories,
    investmentCategories: investmentCategoriesBody.categories,
    expenses: expensesBody.expenses,
    investments: investmentsBody.investments,
    incomes: incomesBody.incomes,
    limits: summaryBody.limits,
    recurrentIncome: recurrentBody.recurrentIncome,
  } satisfies LedgerBody;
}

async function postExpense(
  app: ReturnType<typeof createApp>,
  categoryId: string,
  amount: number,
  date: string,
  description: string,
) {
  const response = await app.request("/expenses", {
    method: "POST",
    headers: { "content-type": "application/json", ...botHeaders("4242") },
    body: JSON.stringify({ categoryId, amount, date, description }),
  });
  expect(response.status).toBe(200);
}

async function disable(app: ReturnType<typeof createApp>, cookie: string, id: string) {
  const response = await app.request(`/features/${id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ enabled: false }),
  });
  expect(response.status).toBe(200);
}

function botHeaders(telegramUserId: string): Record<string, string> {
  return { authorization: `Bearer ${BOT_CREDENTIAL}`, "x-telegram-user-id": telegramUserId };
}

async function say(bot: ReturnType<typeof createBot>, userId: number, text: string) {
  const replies = await bot.handle(message(userId, { text }));
  return one(replies);
}

async function tap(bot: ReturnType<typeof createBot>, userId: number, reply: ChatReply, label: string) {
  const button = reply.buttons.flat().find((item) => item.label === label);
  if (!button?.data) {
    throw new Error(`missing ${label}: ${labels(reply).join(", ")}`);
  }
  return one(await bot.handle(callback(userId, button.data)));
}

let nextUpdateId = 1;

function message(userId: number, extra: Record<string, unknown>): TelegramUpdate {
  return {
    update_id: nextUpdateId++,
    message: { chat: { id: userId, type: "private" }, from: { id: userId }, ...extra },
  };
}

function callback(userId: number, data: string): TelegramUpdate {
  return {
    update_id: nextUpdateId++,
    callback_query: {
      id: "cb",
      from: { id: userId },
      data,
      message: { chat: { id: userId, type: "private" } },
    },
  };
}

function one(replies: ChatReply[]): ChatReply {
  const reply = replies[0];
  if (!reply) {
    throw new Error("no reply");
  }
  return reply;
}

function labels(reply: ChatReply): string[] {
  return reply.buttons.flat().map((button) => button.label);
}

function webUrls(reply: ChatReply | undefined): string[] {
  return reply?.buttons.flat().flatMap((button) => (button.url ? [button.url] : [])) ?? [];
}

function appFetch(app: ReturnType<typeof createApp>): typeof fetch {
  return async (input, init) => {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(raw);
    return await app.request(`${url.pathname}${url.search}`, init);
  };
}

function sessionCookie(response: Response): string {
  const header = (response.headers.getSetCookie?.() ?? []).find((cookie) => cookie.startsWith("session="));
  return header?.split(";")[0] ?? "";
}

function recordingMailer() {
  const sent: { to: string; code: string }[] = [];
  return {
    sent,
    async sendSignInCode(message: { to: string; code: string }) {
      sent.push(message);
    },
  };
}
