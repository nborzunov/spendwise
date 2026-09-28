import type { Expense, Income, Investment, LedgerSnapshot, User } from "@finance-tracker/domain";
import { createLedgerClient, type LedgerClient } from "./ledger.ts";
import {
  categoryList,
  categoryName,
  dateInTimezone,
  editorCategories,
  featureOn,
  formatAmount,
  helpText,
  incomeLine,
  monthReport,
  monthTitle,
  pickerCategories,
  previousMonths,
  todayReport,
  transactionLine,
  transactionList,
} from "./present.ts";

export type ChatButton = { label: string; data?: string; url?: string };

export type ChatReply = {
  chatId: number;
  text: string;
  buttons: ChatButton[][];
  parseMode?: "HTML";
};

export type TelegramUpdate = {
  update_id: number;
  message?: {
    text?: string;
    chat: { id: number; type: string };
    from?: { id: number };
    photo?: unknown[];
    document?: unknown;
  };
  callback_query?: {
    id: string;
    from: { id: number };
    data?: string;
    message?: { chat: { id: number; type: string } };
  };
};

type Kind = "expense" | "investment";
type EntryKind = Kind | "income";
type Editing = "none" | "description" | "date";

type Prompt =
  | { type: "category-name"; kind: Kind }
  | { type: "category-amount"; kind: Kind; name: string }
  | { type: "category-rename"; kind: Kind; id: string }
  | { type: "category-default"; kind: Kind; id: string }
  | { type: "category-month"; kind: Kind; id: string }
  | { type: "tx-amount"; kind: Kind; categoryId: string }
  | {
      type: "tx-summary";
      kind: Kind;
      categoryId: string;
      amount: number;
      description: string;
      date: string;
      editing: Editing;
    }
  | { type: "typed-category"; amount: number; description: string; date: string }
  | { type: "income-amount" }
  | { type: "income-summary"; amount: number; description: string; date: string; editing: Editing }
  | { type: "edit-amount"; kind: EntryKind; id: string }
  | { type: "edit-description"; kind: EntryKind; id: string }
  | { type: "edit-date"; kind: EntryKind; id: string }
  | { type: "recurrent-amount" }
  | { type: "recurrent-description"; amount: number };

type Event = {
  userId: number;
  chatId: number;
  text?: string;
  data?: string;
  file: boolean;
};

const SIGN_IN_TEXT = "Sign in to use your ledger.";

export function createBot(options: {
  apiBase: string;
  credential: string;
  signInUrl: string;
  fetchImpl?: typeof fetch;
  now?: () => Date;
  client?: LedgerClient;
}) {
  const now = options.now ?? (() => new Date());
  const client =
    options.client ??
    createLedgerClient({
      baseUrl: options.apiBase,
      credential: options.credential,
      fetchImpl: options.fetchImpl,
    });
  const prompts = new Map<number, Prompt>();

  return {
    async handle(update: TelegramUpdate): Promise<ChatReply[]> {
      const event = readEvent(update);
      if (!event) {
        return [];
      }
      const user = await client.me(String(event.userId));
      if (!user) {
        prompts.delete(event.userId);
        return [signIn(event.chatId, options.signInUrl)];
      }
      const snapshot = await client.ledger(String(event.userId));
      if (!snapshot) {
        prompts.delete(event.userId);
        return [signIn(event.chatId, options.signInUrl)];
      }
      if (event.file) {
        return [reply(event.chatId, "Files are not accepted.", [])];
      }
      const commandName = command(event.text);
      if (commandName === "/cancel" || event.data === "cancel") {
        prompts.delete(event.userId);
        return [reply(event.chatId, "Cancelled.", mainMenu())];
      }
      if (event.data?.startsWith("menu:")) {
        prompts.delete(event.userId);
        return [menuReply(event.chatId, event.data, snapshot)];
      }
      if (event.data) {
        return [await onData(event, user, snapshot)];
      }
      if (commandName === "/start" || commandName === "/menu") {
        prompts.delete(event.userId);
        return [reply(event.chatId, "Ledger", mainMenu())];
      }
      if (commandName === "/help") {
        return [reply(event.chatId, helpText(snapshot), [[button("Back", "menu:main")]])];
      }
      const prompt = prompts.get(event.userId);
      if (prompt && event.text !== undefined) {
        return [await onPrompt(event, user, snapshot, prompt)];
      }
      if (event.text) {
        const typed = parseTypedExpense(event.text);
        if (typed) {
          return [await onTyped(event, user, snapshot, typed)];
        }
      }
      return [reply(event.chatId, "Ledger", mainMenu())];
    },
  };

  async function onData(event: Event, user: User, snapshot: LedgerSnapshot): Promise<ChatReply> {
    const data = event.data ?? "";
    const today = dateInTimezone(now(), user.timezone);
    if (data === "cat:list") {
      return reply(event.chatId, categoryList(snapshot), [[button("Back", "menu:categories")]]);
    }
    if (data === "cat:add") {
      if (!featureOn(snapshot, "investments")) {
        prompts.set(event.userId, { type: "category-name", kind: "expense" });
        return reply(event.chatId, "Name for the Expense Category?", cancelOnly());
      }
      return reply(event.chatId, "Expense or Investment?", [
        [button("Expense", "cat:kind:expense"), button("Investment", "cat:kind:investment")],
        [button("Cancel", "cancel")],
      ]);
    }
    if (data === "cat:kind:expense" || data === "cat:kind:investment") {
      const kind: Kind = data.endsWith("investment") ? "investment" : "expense";
      prompts.set(event.userId, { type: "category-name", kind });
      const label = kind === "expense" ? "Expense Category" : "Investment Category";
      return reply(event.chatId, `Name for the ${label}?`, cancelOnly());
    }
    if (data === "cat:edit") {
      return reply(event.chatId, "Which Category?", [...categoryButtons(snapshot, "cat"), [button("Back", "menu:categories")]]);
    }
    if (data.startsWith("cat:expense:") || data.startsWith("cat:investment:")) {
      const kind: Kind = data.startsWith("cat:investment:") ? "investment" : "expense";
      const id = data.split(":")[2] ?? "";
      return categoryEditor(event.chatId, snapshot, kind, id);
    }
    if (data.startsWith("catfield:")) {
      const [, field, kindName, id] = data.split(":");
      const kind: Kind = kindName === "investment" ? "investment" : "expense";
      if (field === "name") {
        prompts.set(event.userId, { type: "category-rename", kind, id });
        return reply(event.chatId, "New name?", cancelOnly());
      }
      if (field === "default") {
        prompts.set(event.userId, { type: "category-default", kind, id });
        return reply(event.chatId, kind === "expense" ? "Default Limit?" : "Default Target?", cancelOnly());
      }
      if (field === "archive") {
        const current = editorCategories(snapshot, kind).find((category) => category.id === id);
        const saved = await client.send(String(event.userId), `/categories/${id}/archived`, "PATCH", {
          archived: !current?.archived,
        });
        if (!saved.ok) {
          return reply(event.chatId, saved.error, categoryMenu());
        }
        return categoryEditor(event.chatId, saved.snapshot, kind, id);
      }
      prompts.set(event.userId, { type: "category-month", kind, id });
      return reply(
        event.chatId,
        kind === "expense" ? "Limit for this Month?" : "Target for this Month?",
        cancelOnly(),
      );
    }
    if (data === "tx:add:expense" || data === "tx:add:investment") {
      const kind: Kind = data.endsWith("investment") ? "investment" : "expense";
      const categories = pickerCategories(snapshot, kind);
      if (categories.length === 0) {
        const name = kind === "expense" ? "Expense Category" : "Investment Category";
        return reply(event.chatId, `Add an ${name} first.`, transactionMenu(snapshot));
      }
      return reply(event.chatId, "Which Category?", [
        ...categories.map((category) => [button(category.name, `txcat:${kind}:${category.id}`)]),
        [button("Cancel", "cancel")],
      ]);
    }
    if (data.startsWith("txcat:")) {
      const [, kindName, categoryId] = data.split(":");
      const kind: Kind = kindName === "investment" ? "investment" : "expense";
      prompts.set(event.userId, { type: "tx-amount", kind, categoryId: categoryId ?? "" });
      return reply(event.chatId, "Amount?", cancelOnly());
    }
    if (data === "tx:add:income") {
      prompts.set(event.userId, { type: "income-amount" });
      return reply(event.chatId, "Amount?", cancelOnly());
    }
    if (data === "tx:list") {
      return reply(event.chatId, transactionList(snapshot), [[button("Back", "menu:transactions")]]);
    }
    if (data === "tx:edit") {
      const rows = editRows(snapshot);
      if (rows.length === 0) {
        return reply(event.chatId, "Nothing is recorded yet.", transactionMenu(snapshot));
      }
      return reply(event.chatId, "Which one?", [...rows, [button("Cancel", "cancel")]]);
    }
    if (data.startsWith("edit:")) {
      const [, kindName, id] = data.split(":");
      return editMenu(event.chatId, snapshot, kindName as EntryKind, id ?? "");
    }
    if (data.startsWith("editfield:")) {
      const [, field, kindName, id] = data.split(":");
      const kind = kindName as EntryKind;
      if (field === "category") {
        const categories = pickerCategories(
          snapshot,
          kind === "investment" ? "investment" : "expense",
        );
        return reply(event.chatId, "Which Category?", [
          ...categories.map((category) => [button(category.name, `setcat:${kind}:${id}:${category.id}`)]),
          [button("Cancel", "cancel")],
        ]);
      }
      const type = field === "amount" ? "edit-amount" : field === "date" ? "edit-date" : "edit-description";
      prompts.set(event.userId, { type, kind, id: id ?? "" });
      const question = field === "amount" ? "Amount?" : field === "date" ? "Date?" : "Description?";
      return reply(event.chatId, question, cancelOnly());
    }
    if (data.startsWith("setcat:")) {
      const [, kindName, id, categoryId] = data.split(":");
      const kind = kindName === "investment" ? "investment" : "expense";
      const saved = await replaceEntry(String(event.userId), snapshot, kind, id ?? "", { categoryId });
      if (!saved.ok) {
        return reply(event.chatId, saved.error, []);
      }
      return editMenu(event.chatId, saved.snapshot, kind, id ?? "");
    }
    if (data === "summary:description" || data === "summary:date" || data === "summary:save") {
      return await onSummaryAction(event, snapshot, data, today);
    }
    if (data.startsWith("typed:")) {
      const categoryId = data.slice("typed:".length);
      const prompt = prompts.get(event.userId);
      if (prompt?.type !== "typed-category") {
        return reply(event.chatId, "Ledger", mainMenu());
      }
      prompts.delete(event.userId);
      return await saveExpense(event, snapshot, {
        categoryId,
        amount: prompt.amount,
        description: prompt.description,
        date: prompt.date,
      });
    }
    if (data === "income:recurrent") {
      prompts.set(event.userId, { type: "recurrent-amount" });
      return reply(event.chatId, "Amount for the repeating Income?", cancelOnly());
    }
    if (data === "income:clear") {
      const saved = await client.send(String(event.userId), "/recurrent-income", "DELETE");
      if (!saved.ok) {
        return reply(event.chatId, saved.error, transactionMenu(snapshot));
      }
      return reply(event.chatId, "Repeating Income cleared.", transactionMenu(saved.snapshot));
    }
    if (data === "report:month") {
      return reply(event.chatId, monthReport(snapshot, today), [[button("Back", "menu:reports")]], "HTML");
    }
    if (data === "report:today") {
      return reply(event.chatId, todayReport(snapshot, today), [[button("Back", "menu:reports")]]);
    }
    if (data === "report:past") {
      const months = previousMonths(snapshot.month, 6);
      return reply(event.chatId, "Which Month?", [
        ...months.map((month) => [button(monthTitle(month), `report:${month.year}-${month.month}`)]),
        [button("Back", "menu:reports")],
      ]);
    }
    if (data.startsWith("report:")) {
      const [year, month] = data.slice("report:".length).split("-").map(Number);
      const past = await client.ledger(String(event.userId), { year, month });
      if (!past) {
        return signIn(event.chatId, options.signInUrl);
      }
      return reply(event.chatId, monthReport(past, today), [[button("Back", "menu:reports")]], "HTML");
    }
    return reply(event.chatId, "Ledger", mainMenu());
  }

  async function onSummaryAction(
    event: Event,
    snapshot: LedgerSnapshot,
    data: string,
    today: string,
  ): Promise<ChatReply> {
    const prompt = prompts.get(event.userId);
    if (prompt?.type !== "tx-summary" && prompt?.type !== "income-summary") {
      return reply(event.chatId, "Ledger", mainMenu());
    }
    if (data === "summary:description") {
      prompts.set(event.userId, { ...prompt, editing: "description" });
      return reply(event.chatId, "Description?", cancelOnly());
    }
    if (data === "summary:date") {
      prompts.set(event.userId, { ...prompt, editing: "date" });
      return reply(event.chatId, "Date?", cancelOnly());
    }
    prompts.delete(event.userId);
    if (prompt.type === "income-summary") {
      const saved = await client.send(String(event.userId), "/incomes", "POST", {
        amount: prompt.amount,
        date: prompt.date || today,
        description: prompt.description,
      });
      if (!saved.ok) {
        return reply(event.chatId, saved.error, transactionMenu(snapshot));
      }
      return reply(event.chatId, "Saved.", transactionMenu(saved.snapshot));
    }
    return await saveExpense(event, snapshot, {
      kind: prompt.kind,
      categoryId: prompt.categoryId,
      amount: prompt.amount,
      description: prompt.description,
      date: prompt.date,
    });
  }

  async function onPrompt(
    event: Event,
    user: User,
    snapshot: LedgerSnapshot,
    prompt: Prompt,
  ): Promise<ChatReply> {
    const text = event.text ?? "";
    const today = dateInTimezone(now(), user.timezone);
    if (prompt.type === "category-name") {
      if (!text.trim()) {
        return reply(event.chatId, "A name is required.", cancelOnly());
      }
      const askAmount =
        (prompt.kind === "expense" && featureOn(snapshot, "limits")) || prompt.kind === "investment";
      if (!askAmount) {
        prompts.delete(event.userId);
        return await createCategory(event, prompt.kind, text.trim(), undefined);
      }
      prompts.set(event.userId, { type: "category-amount", kind: prompt.kind, name: text.trim() });
      return reply(
        event.chatId,
        prompt.kind === "expense" ? "Default Limit?" : "Default Target?",
        cancelOnly(),
      );
    }
    if (prompt.type === "category-amount") {
      const amount = parseAmount(text, true);
      if (amount === undefined) {
        const label = prompt.kind === "expense" ? "Limit" : "Target";
        return reply(event.chatId, `Enter a ${label} that is zero or more.`, cancelOnly());
      }
      prompts.delete(event.userId);
      return await createCategory(event, prompt.kind, prompt.name, amount);
    }
    if (prompt.type === "category-rename") {
      if (!text.trim()) {
        return reply(event.chatId, "A name is required.", cancelOnly());
      }
      prompts.delete(event.userId);
      const path = prompt.kind === "expense" ? `/expense-categories/${prompt.id}` : `/investment-categories/${prompt.id}`;
      const saved = await client.send(String(event.userId), path, "PATCH", { name: text.trim() });
      if (!saved.ok) {
        return reply(event.chatId, saved.error, categoryMenu());
      }
      return reply(event.chatId, `Renamed to ${text.trim()}.`, categoryMenu());
    }
    if (prompt.type === "category-default" || prompt.type === "category-month") {
      const amount = parseAmount(text, true);
      if (amount === undefined) {
        const label = prompt.kind === "expense" ? "Limit" : "Target";
        return reply(event.chatId, `Enter a ${label} that is zero or more.`, cancelOnly());
      }
      prompts.delete(event.userId);
      if (prompt.type === "category-month") {
        const path = prompt.kind === "expense" ? `/month-limits/${prompt.id}` : `/month-targets/${prompt.id}`;
        const field = prompt.kind === "expense" ? "limit" : "target";
        const saved = await client.send(String(event.userId), path, "PATCH", {
          [field]: amount,
          year: snapshot.month.year,
          month: snapshot.month.month,
        });
        if (!saved.ok) {
          return reply(event.chatId, saved.error, categoryMenu());
        }
        const label = prompt.kind === "expense" ? "Limit" : "Target";
        return reply(event.chatId, `This Month's ${label} is ${formatAmount(amount)}.`, categoryMenu());
      }
      const current = categoryName(snapshot, prompt.kind, prompt.id);
      const path = prompt.kind === "expense" ? `/expense-categories/${prompt.id}` : `/investment-categories/${prompt.id}`;
      const body =
        prompt.kind === "expense"
          ? { name: current, defaultLimit: amount }
          : { name: current, defaultTarget: amount };
      const saved = await client.send(String(event.userId), path, "PATCH", body);
      if (!saved.ok) {
        return reply(event.chatId, saved.error, categoryMenu());
      }
      const label = prompt.kind === "expense" ? "Limit" : "Target";
      return reply(event.chatId, `Default ${label} is ${formatAmount(amount)}.`, categoryMenu());
    }
    if (prompt.type === "tx-amount") {
      const amount = parseAmount(text, false);
      if (amount === undefined) {
        return reply(event.chatId, "Enter an amount greater than zero.", cancelOnly());
      }
      const next: Prompt = {
        type: "tx-summary",
        kind: prompt.kind,
        categoryId: prompt.categoryId,
        amount,
        description: "",
        date: today,
        editing: "none",
      };
      prompts.set(event.userId, next);
      return summaryReply(event.chatId, snapshot, next);
    }
    if (prompt.type === "tx-summary") {
      if (prompt.editing === "date") {
        const date = parseDate(text);
        if (!date) {
          return reply(event.chatId, "Use a date like 2025-06-15.", cancelOnly());
        }
        const next = { ...prompt, date, editing: "none" as const };
        prompts.set(event.userId, next);
        return summaryReply(event.chatId, snapshot, next);
      }
      const next = { ...prompt, description: text.trim(), editing: "none" as const };
      prompts.set(event.userId, next);
      return summaryReply(event.chatId, snapshot, next);
    }
    if (prompt.type === "income-summary") {
      if (prompt.editing === "date") {
        const date = parseDate(text);
        if (!date) {
          return reply(event.chatId, "Use a date like 2025-06-15.", cancelOnly());
        }
        const next = { ...prompt, date, editing: "none" as const };
        prompts.set(event.userId, next);
        return incomeSummary(event.chatId, next);
      }
      const next = { ...prompt, description: text.trim(), editing: "none" as const };
      prompts.set(event.userId, next);
      return incomeSummary(event.chatId, next);
    }
    if (prompt.type === "income-amount") {
      const amount = parseAmount(text, false);
      if (amount === undefined) {
        return reply(event.chatId, "Enter an amount greater than zero.", cancelOnly());
      }
      const next: Prompt = { type: "income-summary", amount, description: "", date: today, editing: "none" };
      prompts.set(event.userId, next);
      return incomeSummary(event.chatId, next);
    }
    if (prompt.type === "edit-amount" || prompt.type === "edit-description" || prompt.type === "edit-date") {
      return await onEditText(event, snapshot, prompt, text);
    }
    if (prompt.type === "recurrent-amount") {
      const amount = parseAmount(text, false);
      if (amount === undefined) {
        return reply(event.chatId, "Enter an amount greater than zero.", cancelOnly());
      }
      prompts.set(event.userId, { type: "recurrent-description", amount });
      return reply(event.chatId, "Description?", cancelOnly());
    }
    if (prompt.type === "recurrent-description") {
      prompts.delete(event.userId);
      const saved = await client.send(String(event.userId), "/recurrent-income", "PUT", {
        amount: prompt.amount,
        description: text.trim(),
      });
      if (!saved.ok) {
        return reply(event.chatId, saved.error, transactionMenu(snapshot));
      }
      return reply(
        event.chatId,
        `Repeating Income set to ${formatAmount(prompt.amount)}.`,
        transactionMenu(saved.snapshot),
      );
    }
    return reply(event.chatId, "Ledger", mainMenu());
  }

  async function onEditText(
    event: Event,
    snapshot: LedgerSnapshot,
    prompt: Extract<Prompt, { type: "edit-amount" | "edit-description" | "edit-date" }>,
    text: string,
  ): Promise<ChatReply> {
    const patch: { amount?: number; description?: string; date?: string } = {};
    if (prompt.type === "edit-amount") {
      const amount = parseAmount(text, false);
      if (amount === undefined) {
        return reply(event.chatId, "Enter an amount greater than zero.", cancelOnly());
      }
      patch.amount = amount;
    } else if (prompt.type === "edit-date") {
      const date = parseDate(text);
      if (!date) {
        return reply(event.chatId, "Use a date like 2025-06-15.", cancelOnly());
      }
      patch.date = date;
    } else {
      patch.description = text.trim();
    }
    prompts.delete(event.userId);
    const saved = await replaceEntry(String(event.userId), snapshot, prompt.kind, prompt.id, patch);
    if (!saved.ok) {
      return reply(event.chatId, saved.error, transactionMenu(snapshot));
    }
    const note =
      prompt.kind === "expense" && patch.amount !== undefined
        ? overspendNote(snapshot, saved.snapshot, entryCategoryId(snapshot, prompt.kind, prompt.id))
        : "";
    const menu = editMenu(event.chatId, saved.snapshot, prompt.kind, prompt.id);
    return reply(event.chatId, `${menu.text}${note}`, menu.buttons);
  }

  async function onTyped(
    event: Event,
    user: User,
    snapshot: LedgerSnapshot,
    typed: { amount: number; description: string },
  ): Promise<ChatReply> {
    const today = dateInTimezone(now(), user.timezone);
    const live = pickerCategories(snapshot, "expense");
    if (live.length === 0) {
      return reply(event.chatId, "Add an Expense Category first.", mainMenu());
    }
    const matches = live.filter((category) => nameMatches(category.name, typed.description));
    const match = matches.length === 1 ? matches[0] : undefined;
    if (match) {
      return await saveExpense(event, snapshot, {
        categoryId: match.id,
        amount: typed.amount,
        description: typed.description || match.name,
        date: today,
      });
    }
    prompts.set(event.userId, {
      type: "typed-category",
      amount: typed.amount,
      description: typed.description,
      date: today,
    });
    return reply(event.chatId, "Which Category?", [
      ...live.map((category) => [button(category.name, `typed:${category.id}`)]),
      [button("Cancel", "cancel")],
    ]);
  }

  async function createCategory(
    event: Event,
    kind: Kind,
    name: string,
    amount: number | undefined,
  ): Promise<ChatReply> {
    const path = kind === "expense" ? "/expense-categories" : "/investment-categories";
    const body =
      kind === "expense"
        ? { name, ...(amount === undefined ? {} : { defaultLimit: amount }) }
        : { name, ...(amount === undefined ? {} : { defaultTarget: amount }) };
    const saved = await client.send(String(event.userId), path, "POST", body);
    if (!saved.ok) {
      return reply(event.chatId, saved.error, categoryMenu());
    }
    return reply(event.chatId, `Added ${name}.`, categoryMenu());
  }

  async function saveExpense(
    event: Event,
    before: LedgerSnapshot,
    input: { categoryId: string; amount: number; description: string; date: string; kind?: Kind },
  ): Promise<ChatReply> {
    const kind = input.kind ?? "expense";
    const path = kind === "investment" ? "/investments" : "/expenses";
    const saved = await client.send(String(event.userId), path, "POST", {
      categoryId: input.categoryId,
      amount: input.amount,
      date: input.date,
      description: input.description,
    });
    if (!saved.ok) {
      return reply(event.chatId, saved.error, transactionMenu(before));
    }
    const note = kind === "expense" ? overspendNote(before, saved.snapshot, input.categoryId) : "";
    return reply(event.chatId, `Saved.${note}`, transactionMenu(saved.snapshot));
  }

  async function replaceEntry(
    telegramUserId: string,
    snapshot: LedgerSnapshot,
    kind: EntryKind,
    id: string,
    patch: { categoryId?: string; amount?: number; description?: string; date?: string },
  ) {
    if (kind === "income") {
      const current = snapshot.incomes.find((income) => income.id === id);
      if (!current) {
        return { ok: false as const, error: "unknown income" };
      }
      return await client.send(telegramUserId, `/incomes/${id}`, "PATCH", {
        amount: patch.amount ?? current.amount,
        date: patch.date ?? current.date,
        description: patch.description ?? current.description,
      });
    }
    const current = findEntry(snapshot, kind, id);
    if (!current || !("categoryId" in current)) {
      return { ok: false as const, error: "unknown transaction" };
    }
    const path = kind === "investment" ? `/investments/${id}` : `/expenses/${id}`;
    return await client.send(telegramUserId, path, "PATCH", {
      categoryId: patch.categoryId ?? current.categoryId,
      amount: patch.amount ?? current.amount,
      date: patch.date ?? current.date,
      description: patch.description ?? current.description,
    });
  }

  function summaryReply(
    chatId: number,
    snapshot: LedgerSnapshot,
    prompt: Extract<Prompt, { type: "tx-summary" }>,
  ): ChatReply {
    const name = categoryName(snapshot, prompt.kind, prompt.categoryId);
    const text = [name, formatAmount(prompt.amount), prompt.description || "—", prompt.date].join("\n");
    return reply(chatId, text, summaryButtons());
  }

  function incomeSummary(chatId: number, prompt: Extract<Prompt, { type: "income-summary" }>): ChatReply {
    const text = ["Income", formatAmount(prompt.amount), prompt.description || "—", prompt.date].join("\n");
    return reply(chatId, text, summaryButtons());
  }
}

function menuReply(chatId: number, data: string, snapshot: LedgerSnapshot): ChatReply {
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
    return reply(chatId, helpText(snapshot), [[button("Back", "menu:main")]]);
  }
  return reply(chatId, "Ledger", mainMenu());
}

function mainMenu(): ChatButton[][] {
  return [
    [button("Categories", "menu:categories")],
    [button("Transactions", "menu:transactions")],
    [button("Reports", "menu:reports")],
    [button("Help", "menu:help")],
  ];
}

function categoryMenu(): ChatButton[][] {
  return [
    [button("List", "cat:list")],
    [button("Add", "cat:add"), button("Edit", "cat:edit")],
    [button("Back", "menu:main")],
  ];
}

function transactionMenu(snapshot: LedgerSnapshot): ChatButton[][] {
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

function reportMenu(): ChatButton[][] {
  return [
    [button("This month", "report:month"), button("Today", "report:today")],
    [button("Past months", "report:past")],
    [button("Back", "menu:main")],
  ];
}

function summaryButtons(): ChatButton[][] {
  return [
    [button("Save", "summary:save")],
    [button("Description", "summary:description"), button("Date", "summary:date")],
    [button("Cancel", "cancel")],
  ];
}

function cancelOnly(): ChatButton[][] {
  return [[button("Cancel", "cancel")]];
}

function categoryButtons(snapshot: LedgerSnapshot, prefix: string): ChatButton[][] {
  const rows = editorCategories(snapshot, "expense").map((category) => [
    button(
      category.archived ? `${category.name} (archived)` : category.name,
      `${prefix}:expense:${category.id}`,
    ),
  ]);
  if (featureOn(snapshot, "investments")) {
    rows.push(
      ...editorCategories(snapshot, "investment").map((category) => [
        button(
          category.archived ? `${category.name} (archived)` : category.name,
          `${prefix}:investment:${category.id}`,
        ),
      ]),
    );
  }
  return rows;
}

function categoryEditor(chatId: number, snapshot: LedgerSnapshot, kind: Kind, id: string): ChatReply {
  const category = editorCategories(snapshot, kind).find((entry) => entry.id === id);
  const name = category?.name ?? "Category";
  const rows = [[button("Rename", `catfield:name:${kind}:${id}`)]];
  const showCap = kind === "investment" || featureOn(snapshot, "limits");
  if (showCap) {
    rows.push([button("Change default", `catfield:default:${kind}:${id}`)]);
    rows.push([button("Change this month", `catfield:month:${kind}:${id}`)]);
  }
  rows.push([button(category?.archived ? "Restore" : "Archive", `catfield:archive:${kind}:${id}`)]);
  rows.push([button("Back", "menu:categories")]);
  return reply(chatId, name, rows);
}

function editRows(snapshot: LedgerSnapshot): ChatButton[][] {
  const rows = snapshot.expenses.map((expense) => [
    button(transactionLine(snapshot, expense, "expense"), `edit:expense:${expense.id}`),
  ]);
  if (featureOn(snapshot, "investments")) {
    rows.push(
      ...snapshot.investments.map((investment) => [
        button(transactionLine(snapshot, investment, "investment"), `edit:investment:${investment.id}`),
      ]),
    );
  }
  if (featureOn(snapshot, "income")) {
    rows.push(
      ...snapshot.incomes
        .filter((income) => !income.id.startsWith("recurrent:"))
        .map((income) => [button(incomeLine(income), `edit:income:${income.id}`)]),
    );
  }
  return rows;
}

function editMenu(chatId: number, snapshot: LedgerSnapshot, kind: EntryKind, id: string): ChatReply {
  const rows = [[button("Amount", `editfield:amount:${kind}:${id}`)]];
  if (kind !== "income") {
    rows.push([button("Category", `editfield:category:${kind}:${id}`)]);
  }
  rows.push([button("Description", `editfield:description:${kind}:${id}`)]);
  rows.push([button("Date", `editfield:date:${kind}:${id}`)]);
  rows.push([button("Done", "menu:transactions")]);
  const current = findEntry(snapshot, kind, id);
  const text = !current
    ? "Edit"
    : "categoryId" in current
      ? transactionLine(snapshot, current, kind === "investment" ? "investment" : "expense")
      : incomeLine(current);
  return reply(chatId, text, rows);
}

function findEntry(snapshot: LedgerSnapshot, kind: EntryKind, id: string): Expense | Investment | Income | undefined {
  if (kind === "income") {
    return snapshot.incomes.find((income) => income.id === id);
  }
  const items = kind === "investment" ? snapshot.investments : snapshot.expenses;
  return items.find((item) => item.id === id);
}

function entryCategoryId(snapshot: LedgerSnapshot, kind: EntryKind, id: string): string {
  const entry = findEntry(snapshot, kind, id);
  return entry && "categoryId" in entry ? entry.categoryId : "";
}

function overspendNote(before: LedgerSnapshot, after: LedgerSnapshot, categoryId: string): string {
  const was = before.limits.find((entry) => entry.categoryId === categoryId)?.overspend === true;
  const now = after.limits.find((entry) => entry.categoryId === categoryId)?.overspend === true;
  if (!now || was) {
    return "";
  }
  const name = categoryName(after, "expense", categoryId);
  return `\n${name} is over the Limit.`;
}

function signIn(chatId: number, url: string): ChatReply {
  return reply(chatId, SIGN_IN_TEXT, [[{ label: "Sign in", url }]]);
}

function reply(
  chatId: number,
  text: string,
  buttons: ChatButton[][],
  parseMode?: "HTML",
): ChatReply {
  return parseMode ? { chatId, text, buttons, parseMode } : { chatId, text, buttons };
}

function button(label: string, data: string): ChatButton {
  return { label, data };
}

function readEvent(update: TelegramUpdate): Event | undefined {
  if (update.callback_query) {
    const chat = update.callback_query.message?.chat;
    if (chat?.type !== "private" || chat?.id !== update.callback_query.from.id) {
      return undefined;
    }
    return {
      userId: update.callback_query.from.id,
      chatId: chat.id,
      data: update.callback_query.data,
      file: false,
    };
  }
  const message = update.message;
  if (!message?.from || message.chat.type !== "private" || message.from.id !== message.chat.id) {
    return undefined;
  }
  return {
    userId: message.from.id,
    chatId: message.chat.id,
    text: message.text?.trim(),
    file: Boolean(message.photo?.length || message.document),
  };
}

function command(text: string | undefined): string | undefined {
  if (!text?.startsWith("/")) {
    return undefined;
  }
  return text.split(/[\s@]/)[0];
}

function parseAmount(text: string, allowZero: boolean): number | undefined {
  const match = text.trim().match(/^(\d+(?:[.,]\d{1,2})?)$/);
  if (!match) {
    return undefined;
  }
  const value = Number(match[1].replace(",", "."));
  if (!Number.isFinite(value) || value < 0 || (!allowZero && value === 0)) {
    return undefined;
  }
  return value;
}

function parseDate(text: string): string | undefined {
  const match = text.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    return undefined;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return undefined;
  }
  return `${match[1]}-${match[2]}-${match[3]}`;
}

function parseTypedExpense(text: string): { amount: number; description: string } | undefined {
  const match = text.match(/(\d+(?:[.,]\d{1,2})?)/);
  if (!match || match.index === undefined) {
    return undefined;
  }
  const amount = Number(match[1].replace(",", "."));
  if (!Number.isFinite(amount) || amount <= 0) {
    return undefined;
  }
  const description = `${text.slice(0, match.index)} ${text.slice(match.index + match[1].length)}`.replace(/\s+/g, " ").trim();
  return { amount, description };
}

function nameMatches(categoryName: string, description: string): boolean {
  const name = categoryName.trim().toLowerCase();
  const text = description.trim().toLowerCase();
  if (!name || !text) {
    return false;
  }
  return text === name || text.includes(name);
}
