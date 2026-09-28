import type { Expense, Income, Investment, LedgerSnapshot, User } from "@finance-tracker/domain";
import type { LedgerClient } from "./ledger.ts";
import { button, categoryMenu, mainMenu, reply, transactionMenu, type ChatReply } from "./menus.ts";
import {
  categoryName,
  dateInTimezone,
  editorCategories,
  featureOn,
  formatAmount,
  incomeLine,
  pickerCategories,
  transactionLine,
} from "./present.ts";
import type { EntryKind, Kind, Prompt, PromptStore } from "./prompt.ts";
import type { ChatEvent } from "./updates.ts";

export function createPosting(options: {
  client: LedgerClient;
  prompts: PromptStore;
  now: () => Date;
}) {
  const { client, prompts, now } = options;

  return { onButton, onPrompt, onTyped };

  async function onButton(event: ChatEvent, user: User, snapshot: LedgerSnapshot): Promise<ChatReply> {
    const data = event.data ?? "";
    if (data.startsWith("cat")) {
      return await categoryButton(event, snapshot);
    }
    if (data === "tx:edit" || data.startsWith("edit") || data.startsWith("setcat:")) {
      return await editButton(event, snapshot);
    }
    if (data === "tx:add:income") {
      return beginIncome(event);
    }
    if (data.startsWith("tx")) {
      return transactionButton(event, snapshot);
    }
    if (data.startsWith("summary:")) {
      return await summaryButton(event, user, snapshot);
    }
    if (data.startsWith("typed:")) {
      return await chooseTypedCategory(event, snapshot);
    }
    if (data.startsWith("income:")) {
      return await repeatingButton(event, snapshot);
    }
    return reply(event.chatId, "Ledger", mainMenu());
  }

  async function categoryButton(event: ChatEvent, snapshot: LedgerSnapshot): Promise<ChatReply> {
    const data = event.data ?? "";
    if (data === "cat:add") {
      if (!featureOn(snapshot, "investments")) {
        prompts.ask(event.chatId, { type: "category-name", kind: "expense" });
        return reply(event.chatId, "Name for the Expense Category?", cancelOnly());
      }
      return reply(event.chatId, "Expense or Investment?", [
        [button("Expense", "cat:kind:expense"), button("Investment", "cat:kind:investment")],
        [button("Cancel", "cancel")],
      ]);
    }
    if (data === "cat:kind:expense" || data === "cat:kind:investment") {
      const kind: Kind = data.endsWith("investment") ? "investment" : "expense";
      prompts.ask(event.chatId, { type: "category-name", kind });
      const label = kind === "expense" ? "Expense Category" : "Investment Category";
      return reply(event.chatId, `Name for the ${label}?`, cancelOnly());
    }
    if (data === "cat:edit") {
      return reply(event.chatId, "Which Category?", [
        ...categoryButtons(snapshot, "cat"),
        [button("Back", "menu:categories")],
      ]);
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
        prompts.ask(event.chatId, { type: "category-rename", kind, id });
        return reply(event.chatId, "New name?", cancelOnly());
      }
      if (field === "default") {
        prompts.ask(event.chatId, { type: "category-default", kind, id });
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
      prompts.ask(event.chatId, { type: "category-month", kind, id });
      return reply(
        event.chatId,
        kind === "expense" ? "Limit for this Month?" : "Target for this Month?",
        cancelOnly(),
      );
    }
    return reply(event.chatId, "Ledger", mainMenu());
  }

  function transactionButton(event: ChatEvent, snapshot: LedgerSnapshot): ChatReply {
    const data = event.data ?? "";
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
      prompts.ask(event.chatId, { type: "tx-amount", kind, categoryId: categoryId ?? "" });
      return reply(event.chatId, "Amount?", cancelOnly());
    }
    return reply(event.chatId, "Ledger", mainMenu());
  }

  function beginIncome(event: ChatEvent): ChatReply {
    prompts.ask(event.chatId, { type: "income-amount" });
    return reply(event.chatId, "Amount?", cancelOnly());
  }

  async function editButton(event: ChatEvent, snapshot: LedgerSnapshot): Promise<ChatReply> {
    const data = event.data ?? "";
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
        const categories = pickerCategories(snapshot, kind === "investment" ? "investment" : "expense");
        return reply(event.chatId, "Which Category?", [
          ...categories.map((category) => [button(category.name, `setcat:${kind}:${id}:${category.id}`)]),
          [button("Cancel", "cancel")],
        ]);
      }
      const type = field === "amount" ? "edit-amount" : field === "date" ? "edit-date" : "edit-description";
      prompts.ask(event.chatId, { type, kind, id: id ?? "" });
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
    return reply(event.chatId, "Ledger", mainMenu());
  }

  async function summaryButton(event: ChatEvent, user: User, snapshot: LedgerSnapshot): Promise<ChatReply> {
    const data = event.data ?? "";
    const prompt = prompts.current(event.chatId);
    if (prompt?.type !== "tx-summary" && prompt?.type !== "income-summary") {
      return reply(event.chatId, "Ledger", mainMenu());
    }
    const editing = summaryEdit(event.chatId, prompt, data);
    if (editing) {
      return editing;
    }
    prompts.clear(event.chatId);
    if (prompt.type === "income-summary") {
      return await saveIncome(event, snapshot, prompt, todayFor(user));
    }
    return await saveExpense(event, snapshot, {
      kind: prompt.kind,
      categoryId: prompt.categoryId,
      amount: prompt.amount,
      description: prompt.description,
      date: prompt.date,
    });
  }

  async function chooseTypedCategory(event: ChatEvent, snapshot: LedgerSnapshot): Promise<ChatReply> {
    const data = event.data ?? "";
    if (data.startsWith("typed:")) {
      const categoryId = data.slice("typed:".length);
      const prompt = prompts.current(event.chatId);
      if (prompt?.type !== "typed-category") {
        return reply(event.chatId, "Ledger", mainMenu());
      }
      prompts.clear(event.chatId);
      return await saveExpense(event, snapshot, {
        categoryId,
        amount: prompt.amount,
        description: prompt.description,
        date: prompt.date,
      });
    }
    return reply(event.chatId, "Ledger", mainMenu());
  }

  async function repeatingButton(event: ChatEvent, snapshot: LedgerSnapshot): Promise<ChatReply> {
    const data = event.data ?? "";
    if (data === "income:recurrent") {
      prompts.ask(event.chatId, { type: "recurrent-amount" });
      return reply(event.chatId, "Amount for the repeating Income?", cancelOnly());
    }
    if (data === "income:clear") {
      const saved = await client.send(String(event.userId), "/recurrent-income", "DELETE");
      if (!saved.ok) {
        return reply(event.chatId, saved.error, transactionMenu(snapshot));
      }
      return reply(event.chatId, "Repeating Income cleared.", transactionMenu(saved.snapshot));
    }
    return reply(event.chatId, "Ledger", mainMenu());
  }

  function summaryEdit(
    chatId: number,
    prompt: Extract<Prompt, { type: "tx-summary" | "income-summary" }>,
    data: string,
  ): ChatReply | undefined {
    if (data === "summary:description") {
      prompts.ask(chatId, { ...prompt, editing: "description" });
      return reply(chatId, "Description?", cancelOnly());
    }
    if (data === "summary:date") {
      prompts.ask(chatId, { ...prompt, editing: "date" });
      return reply(chatId, "Date?", cancelOnly());
    }
    return undefined;
  }

  async function saveIncome(
    event: ChatEvent,
    snapshot: LedgerSnapshot,
    prompt: Extract<Prompt, { type: "income-summary" }>,
    today: string,
  ): Promise<ChatReply> {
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

  async function onPrompt(
    event: ChatEvent,
    user: User,
    snapshot: LedgerSnapshot,
    prompt: Prompt,
  ): Promise<ChatReply> {
    const text = event.text ?? "";
    if (
      prompt.type === "category-name" ||
      prompt.type === "category-amount" ||
      prompt.type === "category-rename" ||
      prompt.type === "category-default" ||
      prompt.type === "category-month"
    ) {
      return await categoryAnswer(event, snapshot, prompt, text);
    }
    if (prompt.type === "tx-amount" || prompt.type === "tx-summary") {
      return transactionAnswer(event, snapshot, prompt, text, todayFor(user));
    }
    if (prompt.type === "income-amount" || prompt.type === "income-summary") {
      return incomeAnswer(event, prompt, text, todayFor(user));
    }
    if (prompt.type === "edit-amount" || prompt.type === "edit-description" || prompt.type === "edit-date") {
      return await onEditText(event, snapshot, prompt, text);
    }
    if (prompt.type === "recurrent-amount" || prompt.type === "recurrent-description") {
      return await repeatingAnswer(event, snapshot, prompt, text);
    }
    return reply(event.chatId, "Ledger", mainMenu());
  }

  async function categoryAnswer(
    event: ChatEvent,
    snapshot: LedgerSnapshot,
    prompt: Extract<
      Prompt,
      {
        type: "category-name" | "category-amount" | "category-rename" | "category-default" | "category-month";
      }
    >,
    text: string,
  ): Promise<ChatReply> {
    if (prompt.type === "category-name") {
      if (!text.trim()) {
        return reply(event.chatId, "A name is required.", cancelOnly());
      }
      const askAmount =
        (prompt.kind === "expense" && featureOn(snapshot, "limits")) || prompt.kind === "investment";
      if (!askAmount) {
        prompts.clear(event.chatId);
        return await createCategory(event, prompt.kind, text.trim(), undefined);
      }
      prompts.ask(event.chatId, { type: "category-amount", kind: prompt.kind, name: text.trim() });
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
      prompts.clear(event.chatId);
      return await createCategory(event, prompt.kind, prompt.name, amount);
    }
    if (prompt.type === "category-rename") {
      if (!text.trim()) {
        return reply(event.chatId, "A name is required.", cancelOnly());
      }
      prompts.clear(event.chatId);
      const path =
        prompt.kind === "expense" ? `/expense-categories/${prompt.id}` : `/investment-categories/${prompt.id}`;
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
      prompts.clear(event.chatId);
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
      const path =
        prompt.kind === "expense" ? `/expense-categories/${prompt.id}` : `/investment-categories/${prompt.id}`;
      const body =
        prompt.kind === "expense" ? { name: current, defaultLimit: amount } : { name: current, defaultTarget: amount };
      const saved = await client.send(String(event.userId), path, "PATCH", body);
      if (!saved.ok) {
        return reply(event.chatId, saved.error, categoryMenu());
      }
      const label = prompt.kind === "expense" ? "Limit" : "Target";
      return reply(event.chatId, `Default ${label} is ${formatAmount(amount)}.`, categoryMenu());
    }
    return reply(event.chatId, "Ledger", mainMenu());
  }

  function transactionAnswer(
    event: ChatEvent,
    snapshot: LedgerSnapshot,
    prompt: Extract<Prompt, { type: "tx-amount" | "tx-summary" }>,
    text: string,
    today: string,
  ): ChatReply {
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
      prompts.ask(event.chatId, next);
      return summaryReply(event.chatId, snapshot, next);
    }
    if (prompt.type === "tx-summary") {
      if (prompt.editing === "date") {
        const date = parseDate(text);
        if (!date) {
          return reply(event.chatId, "Use a date like 2025-06-15.", cancelOnly());
        }
        const next = { ...prompt, date, editing: "none" as const };
        prompts.ask(event.chatId, next);
        return summaryReply(event.chatId, snapshot, next);
      }
      const next = { ...prompt, description: text.trim(), editing: "none" as const };
      prompts.ask(event.chatId, next);
      return summaryReply(event.chatId, snapshot, next);
    }
    return reply(event.chatId, "Ledger", mainMenu());
  }

  function incomeAnswer(
    event: ChatEvent,
    prompt: Extract<Prompt, { type: "income-amount" | "income-summary" }>,
    text: string,
    today: string,
  ): ChatReply {
    if (prompt.type === "income-summary") {
      if (prompt.editing === "date") {
        const date = parseDate(text);
        if (!date) {
          return reply(event.chatId, "Use a date like 2025-06-15.", cancelOnly());
        }
        const next = { ...prompt, date, editing: "none" as const };
        prompts.ask(event.chatId, next);
        return incomeSummary(event.chatId, next);
      }
      const next = { ...prompt, description: text.trim(), editing: "none" as const };
      prompts.ask(event.chatId, next);
      return incomeSummary(event.chatId, next);
    }
    if (prompt.type === "income-amount") {
      const amount = parseAmount(text, false);
      if (amount === undefined) {
        return reply(event.chatId, "Enter an amount greater than zero.", cancelOnly());
      }
      const next: Prompt = {
        type: "income-summary",
        amount,
        description: "",
        date: today,
        editing: "none",
      };
      prompts.ask(event.chatId, next);
      return incomeSummary(event.chatId, next);
    }
    return reply(event.chatId, "Ledger", mainMenu());
  }

  async function repeatingAnswer(
    event: ChatEvent,
    snapshot: LedgerSnapshot,
    prompt: Extract<Prompt, { type: "recurrent-amount" | "recurrent-description" }>,
    text: string,
  ): Promise<ChatReply> {
    if (prompt.type === "recurrent-amount") {
      const amount = parseAmount(text, false);
      if (amount === undefined) {
        return reply(event.chatId, "Enter an amount greater than zero.", cancelOnly());
      }
      prompts.ask(event.chatId, { type: "recurrent-description", amount });
      return reply(event.chatId, "Description?", cancelOnly());
    }
    if (prompt.type === "recurrent-description") {
      prompts.clear(event.chatId);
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
    event: ChatEvent,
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
    prompts.clear(event.chatId);
    const saved = await replaceEntry(String(event.userId), snapshot, prompt.kind, prompt.id, patch);
    if (!saved.ok) {
      return reply(event.chatId, saved.error, transactionMenu(snapshot));
    }
    const note =
      prompt.kind === "expense" && patch.amount !== undefined
        ? newlyOverLimitNote(snapshot, saved.snapshot, entryCategoryId(snapshot, prompt.kind, prompt.id))
        : "";
    const menu = editMenu(event.chatId, saved.snapshot, prompt.kind, prompt.id);
    return reply(event.chatId, `${menu.text}${note}`, menu.buttons);
  }

  async function onTyped(
    event: ChatEvent,
    user: User,
    snapshot: LedgerSnapshot,
    typed: { amount: number; description: string },
  ): Promise<ChatReply> {
    const today = todayFor(user);
    const live = pickerCategories(snapshot, "expense");
    if (live.length === 0) {
      return reply(event.chatId, "Add an Expense Category first.", mainMenu());
    }
    const match = soleCategoryMatch(live, typed.description);
    if (match) {
      return await postMatchedExpense(event, snapshot, match, typed, today);
    }
    return askWhichCategory(event, live, typed, today);
  }

  function postMatchedExpense(
    event: ChatEvent,
    snapshot: LedgerSnapshot,
    match: { id: string; name: string },
    typed: { amount: number; description: string },
    today: string,
  ): Promise<ChatReply> {
    return saveExpense(event, snapshot, {
      categoryId: match.id,
      amount: typed.amount,
      description: typed.description || match.name,
      date: today,
    });
  }

  function askWhichCategory(
    event: ChatEvent,
    live: { id: string; name: string }[],
    typed: { amount: number; description: string },
    today: string,
  ): ChatReply {
    prompts.ask(event.chatId, {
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

  function todayFor(user: User): string {
    return dateInTimezone(now(), user.timezone);
  }

  async function createCategory(
    event: ChatEvent,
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
    event: ChatEvent,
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
    const note = kind === "expense" ? newlyOverLimitNote(before, saved.snapshot, input.categoryId) : "";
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

export function parseTypedExpense(text: string): { amount: number; description: string } | undefined {
  const match = text.match(/(\d+(?:[.,]\d{1,2})?)/);
  if (!match || match.index === undefined) {
    return undefined;
  }
  const amount = Number(match[1].replace(",", "."));
  if (!Number.isFinite(amount) || amount <= 0) {
    return undefined;
  }
  const description = `${text.slice(0, match.index)} ${text.slice(match.index + match[1].length)}`
    .replace(/\s+/g, " ")
    .trim();
  return { amount, description };
}

function categoryButtons(snapshot: LedgerSnapshot, prefix: string): ChatReply["buttons"] {
  const rows = editorCategories(snapshot, "expense").map((category) => [
    button(category.archived ? `${category.name} (archived)` : category.name, `${prefix}:expense:${category.id}`),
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

function editRows(snapshot: LedgerSnapshot): ChatReply["buttons"] {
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

function findEntry(
  snapshot: LedgerSnapshot,
  kind: EntryKind,
  id: string,
): Expense | Investment | Income | undefined {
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

function newlyOverLimitNote(before: LedgerSnapshot, after: LedgerSnapshot, categoryId: string): string {
  const was = before.limits.find((entry) => entry.categoryId === categoryId)?.overspend === true;
  const nowOver = after.limits.find((entry) => entry.categoryId === categoryId)?.overspend === true;
  if (!nowOver || was) {
    return "";
  }
  const name = categoryName(after, "expense", categoryId);
  return `\n${name} is over the Limit.`;
}

function summaryButtons(): ChatReply["buttons"] {
  return [
    [button("Save", "summary:save")],
    [button("Description", "summary:description"), button("Date", "summary:date")],
    [button("Cancel", "cancel")],
  ];
}

function cancelOnly(): ChatReply["buttons"] {
  return [[button("Cancel", "cancel")]];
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

function soleCategoryMatch(
  categories: { id: string; name: string }[],
  description: string,
): { id: string; name: string } | undefined {
  const matches = categories.filter((category) => nameMatches(category.name, description));
  return matches.length === 1 ? matches[0] : undefined;
}

function nameMatches(categoryNameText: string, description: string): boolean {
  const name = categoryNameText.trim().toLowerCase();
  const text = description.trim().toLowerCase();
  if (!name || !text) {
    return false;
  }
  return text === name || text.includes(name);
}
