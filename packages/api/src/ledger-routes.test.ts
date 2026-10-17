import { categoriesInMonth } from "@finance-tracker/domain";
import { expect } from "jsr:@std/expect";
import { createApp } from "./app.ts";
import { createTestStore } from "./test-store.ts";

Deno.test("an Expense survives a process restart when the store is shared", async () => {
  const store = await createTestStore();
  const sessionSecret = "test-session-secret";
  const mailer = recordingMailer();
  const now = () => new Date("2026-09-04T10:00:00Z");
  const first = createApp({ mailer, sessionSecret, store, now });
  const cookie = await signInOn(first, mailer, "ada@example.com");
  const categoryId = await createCategory(first, cookie, "Groceries");
  const posted = await first.request("/expenses", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({
      categoryId,
      amount: 12,
      date: "2026-09-04",
      description: "lidl",
    }),
  });
  expect(posted.status).toBe(200);

  const restarted = createApp({ mailer: recordingMailer(), sessionSecret, store, now });
  const listed = await readMonth(restarted, { cookie });
  expect(listed.status).toBe(200);
  expect(await listed.json()).toMatchObject({
    expenses: [expect.objectContaining({ amount: 12, description: "lidl" })],
    categories: [expect.objectContaining({ name: "Groceries" })],
  });
});

Deno.test("two Expenses saved at the same time both remain after a restart", async () => {
  const store = await createTestStore();
  const sessionSecret = "test-session-secret";
  const mailer = recordingMailer();
  const now = () => new Date("2026-09-04T10:00:00Z");
  const app = createApp({ mailer, sessionSecret, store, now });
  const cookie = await signInOn(app, mailer, "ada@example.com");
  const categoryId = await createCategory(app, cookie, "Groceries");
  const expense = (amount: number, description: string) =>
    app.request("/expenses", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ categoryId, amount, date: "2026-09-04", description }),
    });

  const [first, second] = await Promise.all([expense(12, "lidl"), expense(4, "bread")]);
  expect(first.status).toBe(200);
  expect(second.status).toBe(200);

  const restarted = createApp({ mailer: recordingMailer(), sessionSecret, store, now });
  const listed = await readMonth(restarted, { cookie });
  expect(listed.status).toBe(200);
  const body = (await listed.json()) as { expenses: { amount: number; description: string }[] };
  // Concurrent inserts do not promise list order — only that both rows survive.
  expect(
    body.expenses.map((row) => [row.amount, row.description]).sort((a, b) =>
      String(a[1]).localeCompare(String(b[1]))
    ),
  ).toEqual([
    [4, "bread"],
    [12, "lidl"],
  ]);
});

Deno.test("a signed-in User can create an Expense Category, add an Expense, and see it in this Month", async () => {
  const { app, cookie } = await signedInApp("ada@example.com", "2026-09-04T10:00:00Z");
  expect((await readMonth(app, {})).status).toBe(401);

  const created = await app.request("/expense-categories", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ name: "Groceries" }),
  });
  expect(created.status).toBe(200);
  const category = ((await created.json()) as { category: { id: string; name: string } }).category;
  expect(category).toEqual({
    id: expect.any(String),
    name: "Groceries",
    defaultLimit: 0,
    archived: false,
  });

  const added = await app.request("/expenses", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({
      categoryId: category.id,
      amount: 12.5,
      date: "2026-09-04",
      description: "market",
    }),
  });
  expect(added.status).toBe(200);
  expect(await added.json()).toEqual({
    expense: {
      id: expect.any(String),
      categoryId: category.id,
      amount: 12.5,
      date: "2026-09-04",
      description: "market",
    },
  });

  const listed = await readMonth(app, { cookie });
  expect(listed.status).toBe(200);
  const ledger = (await listed.json()) as {
    month: { year: number; month: number };
    expenses: { amount: number; description: string; categoryId: string }[];
  };
  expect(ledger.month).toEqual({ year: 2026, month: 9 });
  expect(ledger.expenses).toEqual([
    {
      id: expect.any(String),
      categoryId: category.id,
      amount: 12.5,
      date: "2026-09-04",
      description: "market",
    },
  ]);
});

Deno.test("a signed-in User can read a named Month", async () => {
  const { app, cookie } = await signedInApp("ada@example.com", "2026-10-04T10:00:00Z");
  const groceries = await createCategory(app, cookie, "Groceries");
  await app.request("/expenses", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({
      categoryId: groceries,
      amount: 40,
      date: "2026-09-04",
      description: "market",
    }),
  });
  await app.request("/expenses", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({
      categoryId: groceries,
      amount: 12,
      date: "2026-10-04",
      description: "bread",
    }),
  });

  const current = await readMonth(app, { cookie }, 2026, 10);
  expect(((await current.json()) as { expenses: { description: string }[] }).expenses).toEqual([
    expect.objectContaining({ description: "bread" }),
  ]);

  const september = await readMonth(app, { cookie }, 2026, 9);
  expect(september.status).toBe(200);
  const named = (await september.json()) as {
    month: { year: number; month: number };
    expenses: { description: string }[];
  };
  expect(named.month).toEqual({ year: 2026, month: 9 });
  expect(named.expenses).toEqual([expect.objectContaining({ description: "market" })]);
});

Deno.test("a signed-in User can set a default Limit, override this Month's Limit, and see overspend", async () => {
  const { app, cookie } = await signedInApp("ada@example.com", "2026-09-04T10:00:00Z");
  const created = await app.request("/expense-categories", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ name: "Groceries", defaultLimit: 400 }),
  });
  expect(created.status).toBe(200);
  const category = ((await created.json()) as { category: { id: string; defaultLimit: number } })
    .category;
  expect(category.defaultLimit).toBe(400);

  const spent = await app.request("/expenses", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({
      categoryId: category.id,
      amount: 450,
      date: "2026-09-04",
      description: "market",
    }),
  });
  expect(spent.status).toBe(200);
  const afterSpend = await readMonth(app, { cookie });
  expect(
    ((await afterSpend.json()) as { limits: { overspend: boolean; spent: number; limit: number }[] }).limits,
  ).toEqual([{ categoryId: category.id, limit: 400, spent: 450, overspend: true }]);

  const overridden = await app.request(`/month-limits/${category.id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ limit: 500 }),
  });
  expect(overridden.status).toBe(200);
  expect(await overridden.json()).toEqual({});
  const afterOverride = await readMonth(app, { cookie });
  const body = (await afterOverride.json()) as {
    categories: { defaultLimit: number }[];
    limits: { limit: number; overspend: boolean }[];
  };
  expect(body.categories[0]?.defaultLimit).toBe(400);
  expect(body.limits).toEqual([{ categoryId: category.id, limit: 500, spent: 450, overspend: false }]);
});

Deno.test("a signed-in User can override this Month's Target for a named Month", async () => {
  const { app, cookie } = await signedInApp("ada@example.com", "2026-10-04T10:00:00Z");
  const created = await app.request("/investment-categories", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ name: "ETFs", defaultTarget: 500 }),
  });
  const category = ((await created.json()) as { category: { id: string } }).category;

  const overridden = await app.request(`/month-targets/${category.id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ target: 200, year: 2026, month: 9 }),
  });
  expect(overridden.status).toBe(200);

  const september = await readMonth(app, { cookie }, 2026, 9);
  expect(
    ((await september.json()) as { targets: { target: number }[] }).targets[0]?.target,
  ).toBe(200);
  const october = await readMonth(app, { cookie }, 2026, 10);
  expect(((await october.json()) as { targets: { target: number }[] }).targets[0]?.target).toBe(500);
});

Deno.test("a negative Limit is refused", async () => {
  const { app, cookie } = await signedInApp("ada@example.com", "2026-09-04T10:00:00Z");
  const refused = await app.request("/expense-categories", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ name: "Groceries", defaultLimit: -1 }),
  });
  expect(refused.status).toBe(400);
  const listed = await readMonth(app, { cookie });
  expect(((await listed.json()) as { categories: unknown[] }).categories).toEqual([]);
});

Deno.test("a signed-in User can edit Categories and Expenses and delete an Expense", async () => {
  const { app, cookie } = await signedInApp("ada@example.com", "2026-09-04T10:00:00Z");
  const groceries = await createCategory(app, cookie, "Groceries");
  const transit = await createCategory(app, cookie, "Transit");
  const created = await app.request("/expenses", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({
      categoryId: groceries,
      amount: 12.5,
      date: "2026-09-04",
      description: "market",
    }),
  });
  const expenseId = ((await created.json()) as { expense: { id: string } }).expense.id;

  const renamed = await app.request(`/expense-categories/${groceries}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ name: "Food" }),
  });
  expect(renamed.status).toBe(200);
  expect(await renamed.json()).toEqual({
    category: expect.objectContaining({ id: groceries, name: "Food" }),
  });
  const afterRename = await readMonth(app, { cookie });
  expect(
    ((await afterRename.json()) as { categories: { name: string }[] }).categories.map((c) => c.name),
  ).toEqual(["Food", "Transit"]);

  const edited = await app.request(`/expenses/${expenseId}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({
      categoryId: transit,
      amount: 3.2,
      date: "2026-09-05",
      description: "tram",
    }),
  });
  expect(edited.status).toBe(200);
  expect(await edited.json()).toEqual({
    expense: expect.objectContaining({ description: "tram", amount: 3.2, categoryId: transit }),
  });
  const afterEdit = await readMonth(app, { cookie });
  expect(((await afterEdit.json()) as { expenses: { description: string; amount: number }[] }).expenses).toEqual([
    expect.objectContaining({ description: "tram", amount: 3.2, categoryId: transit }),
  ]);

  const deleted = await app.request(`/expenses/${expenseId}`, {
    method: "DELETE",
    headers: { cookie },
  });
  expect(deleted.status).toBe(200);
  expect(await deleted.json()).toEqual({});
  const afterDelete = await readMonth(app, { cookie });
  expect(((await afterDelete.json()) as { expenses: unknown[] }).expenses).toEqual([]);
});

Deno.test("a zero-amount Expense is refused and does not appear in this Month", async () => {
  const { app, cookie } = await signedInApp("ada@example.com", "2026-09-04T10:00:00Z");
  const groceries = await createCategory(app, cookie, "Groceries");
  const refused = await app.request("/expenses", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({
      categoryId: groceries,
      amount: 0,
      date: "2026-09-04",
      description: "zero",
    }),
  });
  expect(refused.status).toBe(400);
  const listed = await readMonth(app, { cookie });
  expect(((await listed.json()) as { expenses: unknown[] }).expenses).toEqual([]);
});

Deno.test("a signed-in User can add Income and see Remainder in this Month", async () => {
  const { app, cookie } = await signedInApp("ada@example.com", "2026-09-04T10:00:00Z");
  const groceries = await createCategory(app, cookie, "Groceries");
  await app.request("/expenses", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({
      categoryId: groceries,
      amount: 2000,
      date: "2026-09-04",
      description: "rent",
    }),
  });

  const added = await app.request("/incomes", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({
      amount: 3000,
      date: "2026-09-04",
      description: "salary",
    }),
  });
  expect(added.status).toBe(200);
  expect(await added.json()).toEqual({
    income: {
      id: expect.any(String),
      amount: 3000,
      date: "2026-09-04",
      description: "salary",
    },
  });

  const listed = await readMonth(app, { cookie });
  expect(listed.status).toBe(200);
  const ledger = (await listed.json()) as {
    remainder: number;
    incomes: { amount: number; description: string; categoryId?: string }[];
  };
  expect(ledger.incomes).toEqual([
    {
      id: expect.any(String),
      amount: 3000,
      date: "2026-09-04",
      description: "salary",
    },
  ]);
  expect(ledger.incomes[0]).not.toHaveProperty("categoryId");
  expect(ledger.remainder).toBe(1000);
});

Deno.test("a signed-in User can edit and delete Income", async () => {
  const { app, cookie } = await signedInApp("ada@example.com", "2026-09-04T10:00:00Z");
  const created = await app.request("/incomes", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({
      amount: 3000,
      date: "2026-09-04",
      description: "salary",
    }),
  });
  const incomeId = ((await created.json()) as { income: { id: string } }).income.id;

  const edited = await app.request(`/incomes/${incomeId}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({
      amount: 2500,
      date: "2026-09-05",
      description: "bonus",
    }),
  });
  expect(edited.status).toBe(200);
  expect(await edited.json()).toEqual({
    income: expect.objectContaining({ description: "bonus", amount: 2500 }),
  });
  const afterEdit = await readMonth(app, { cookie });
  const editedBody = (await afterEdit.json()) as {
    incomes: { description: string; amount: number }[];
    remainder: number;
  };
  expect(editedBody.incomes).toEqual([expect.objectContaining({ description: "bonus", amount: 2500 })]);
  expect(editedBody.remainder).toBe(2500);

  const deleted = await app.request(`/incomes/${incomeId}`, {
    method: "DELETE",
    headers: { cookie },
  });
  expect(deleted.status).toBe(200);
  expect(await deleted.json()).toEqual({});
  const afterDeleteResponse = await readMonth(app, { cookie });
  const afterDelete = (await afterDeleteResponse.json()) as { incomes: unknown[]; remainder: number };
  expect(afterDelete.incomes).toEqual([]);
  expect(afterDelete.remainder).toBe(0);
});

Deno.test("a zero-amount Income is refused and does not appear in this Month", async () => {
  const { app, cookie } = await signedInApp("ada@example.com", "2026-09-04T10:00:00Z");
  const refused = await app.request("/incomes", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({
      amount: 0,
      date: "2026-09-04",
      description: "zero",
    }),
  });
  expect(refused.status).toBe(400);
  const listed = await readMonth(app, { cookie });
  const body = (await listed.json()) as { incomes: unknown[]; remainder: number };
  expect(body.incomes).toEqual([]);
  expect(body.remainder).toBe(0);
});

Deno.test("a signed-in User can set, change, and stop a recurrent Income", async () => {
  const { app, cookie } = await signedInApp("ada@example.com", "2026-09-04T10:00:00Z");
  const saved = await app.request("/recurrent-income", {
    method: "PUT",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ amount: 3000, description: "salary" }),
  });
  expect(saved.status).toBe(200);
  expect(await saved.json()).toEqual({ income: { amount: 3000, description: "salary" } });

  const listed = await readMonth(app, { cookie });
  expect(listed.status).toBe(200);
  const ledger = (await listed.json()) as {
    remainder: number;
    recurrentIncome: { amount: number; description: string } | null;
    incomes: { amount: number; date: string; description: string }[];
  };
  expect(ledger.recurrentIncome).toEqual({ amount: 3000, description: "salary" });
  expect(ledger.incomes).toEqual([
    { id: expect.any(String), amount: 3000, date: "2026-09-01", description: "salary" },
  ]);
  expect(ledger.remainder).toBe(3000);

  const changed = await app.request("/recurrent-income", {
    method: "PUT",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ amount: 3500, description: "pay" }),
  });
  expect(changed.status).toBe(200);
  expect(await changed.json()).toEqual({ income: { amount: 3500, description: "pay" } });
  const afterChange = await readMonth(app, { cookie });
  expect(await afterChange.json()).toMatchObject({
    recurrentIncome: { amount: 3500, description: "pay" },
    remainder: 3500,
  });

  const stopped = await app.request("/recurrent-income", {
    method: "DELETE",
    headers: { cookie },
  });
  expect(stopped.status).toBe(200);
  expect(await stopped.json()).toEqual({});
  const afterStop = await readMonth(app, { cookie });
  expect(await afterStop.json()).toMatchObject({
    recurrentIncome: null,
    remainder: 0,
    incomes: [],
  });
});

Deno.test("a zero-amount recurrent Income is refused and does not appear in this Month", async () => {
  const { app, cookie } = await signedInApp("ada@example.com", "2026-09-04T10:00:00Z");
  const refused = await app.request("/recurrent-income", {
    method: "PUT",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ amount: 0, description: "zero" }),
  });
  expect(refused.status).toBe(400);
  const listed = await readMonth(app, { cookie });
  const body = (await listed.json()) as {
    incomes: unknown[];
    remainder: number;
    recurrentIncome: unknown;
  };
  expect(body.recurrentIncome).toBeNull();
  expect(body.incomes).toEqual([]);
  expect(body.remainder).toBe(0);
});

Deno.test("a signed-in User can add an Investment and see Remainder subtract it", async () => {
  const { app, cookie } = await signedInApp("ada@example.com", "2026-09-04T10:00:00Z");
  const groceries = await createCategory(app, cookie, "Groceries");
  const etfs = await createInvestmentCategory(app, cookie, "ETFs", 500);
  await app.request("/incomes", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({
      amount: 3000,
      date: "2026-09-04",
      description: "salary",
    }),
  });
  await app.request("/expenses", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({
      categoryId: groceries,
      amount: 2000,
      date: "2026-09-04",
      description: "rent",
    }),
  });

  const added = await app.request("/investments", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({
      categoryId: etfs,
      amount: 500,
      date: "2026-09-04",
      description: "index",
    }),
  });
  expect(added.status).toBe(200);
  expect(await added.json()).toEqual({
    investment: {
      id: expect.any(String),
      categoryId: etfs,
      amount: 500,
      date: "2026-09-04",
      description: "index",
    },
  });

  const listed = await readMonth(app, { cookie });
  expect(listed.status).toBe(200);
  const ledger = (await listed.json()) as {
    remainder: number;
    investments: { amount: number; description: string; categoryId: string }[];
    targets: { success: boolean; invested: number; target: number; overspend?: boolean }[];
  };
  expect(ledger.investments).toEqual([
    {
      id: expect.any(String),
      categoryId: etfs,
      amount: 500,
      date: "2026-09-04",
      description: "index",
    },
  ]);
  expect(ledger.remainder).toBe(500);
  expect(ledger.targets).toEqual([
    { categoryId: etfs, target: 500, invested: 500, success: true },
  ]);
  expect(ledger.targets[0]).not.toHaveProperty("overspend");
});

Deno.test("a signed-in User can edit and delete an Investment", async () => {
  const { app, cookie } = await signedInApp("ada@example.com", "2026-09-04T10:00:00Z");
  const etfs = await createInvestmentCategory(app, cookie, "ETFs");
  const crypto = await createInvestmentCategory(app, cookie, "Crypto");
  const created = await app.request("/investments", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({
      categoryId: etfs,
      amount: 500,
      date: "2026-09-04",
      description: "index",
    }),
  });
  const investmentId = ((await created.json()) as { investment: { id: string } }).investment.id;

  const edited = await app.request(`/investments/${investmentId}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({
      categoryId: crypto,
      amount: 200,
      date: "2026-09-05",
      description: "btc",
    }),
  });
  expect(edited.status).toBe(200);
  expect(await edited.json()).toEqual({
    investment: expect.objectContaining({ description: "btc", amount: 200, categoryId: crypto }),
  });
  const afterEdit = await readMonth(app, { cookie });
  const editedBody = (await afterEdit.json()) as {
    investments: { description: string; amount: number; categoryId: string }[];
    remainder: number;
  };
  expect(editedBody.investments).toEqual([
    expect.objectContaining({ description: "btc", amount: 200, categoryId: crypto }),
  ]);
  expect(editedBody.remainder).toBe(-200);

  const deleted = await app.request(`/investments/${investmentId}`, {
    method: "DELETE",
    headers: { cookie },
  });
  expect(deleted.status).toBe(200);
  expect(await deleted.json()).toEqual({});
  const afterDeleteResponse = await readMonth(app, { cookie });
  const afterDelete = (await afterDeleteResponse.json()) as {
    investments: unknown[];
    remainder: number;
  };
  expect(afterDelete.investments).toEqual([]);
  expect(afterDelete.remainder).toBe(0);
});

Deno.test("a zero-amount Investment is refused and does not appear in this Month", async () => {
  const { app, cookie } = await signedInApp("ada@example.com", "2026-09-04T10:00:00Z");
  const etfs = await createInvestmentCategory(app, cookie, "ETFs");
  const refused = await app.request("/investments", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({
      categoryId: etfs,
      amount: 0,
      date: "2026-09-04",
      description: "zero",
    }),
  });
  expect(refused.status).toBe(400);
  const listed = await readMonth(app, { cookie });
  const body = (await listed.json()) as { investments: unknown[]; remainder: number };
  expect(body.investments).toEqual([]);
  expect(body.remainder).toBe(0);
});

Deno.test("a negative Target is refused", async () => {
  const { app, cookie } = await signedInApp("ada@example.com", "2026-09-04T10:00:00Z");
  const refused = await app.request("/investment-categories", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ name: "ETFs", defaultTarget: -1 }),
  });
  expect(refused.status).toBe(400);
  expect(await refused.json()).toEqual({ error: "target must not be negative" });
  const listed = await readMonth(app, { cookie });
  expect(((await listed.json()) as { investmentCategories: unknown[] }).investmentCategories).toEqual(
    [],
  );
});

Deno.test("a signed-in User can set the first Opening and see Closing", async () => {
  const { app, cookie } = await signedInApp("ada@example.com", "2026-09-04T10:00:00Z");
  const groceries = await createCategory(app, cookie, "Groceries");
  const etfs = await createInvestmentCategory(app, cookie, "ETFs", 500);

  const opened = await app.request("/opening", {
    method: "PUT",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ opening: 2000 }),
  });
  expect(opened.status).toBe(200);
  expect(await opened.json()).toEqual({});
  const afterOpen = await readMonth(app, { cookie });
  expect(await afterOpen.json()).toMatchObject({ opening: 2000, remainder: 0, closing: 2000 });

  await app.request("/incomes", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({
      amount: 3000,
      date: "2026-09-04",
      description: "salary",
    }),
  });
  await app.request("/expenses", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({
      categoryId: groceries,
      amount: 2000,
      date: "2026-09-04",
      description: "rent",
    }),
  });
  const invested = await app.request("/investments", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({
      categoryId: etfs,
      amount: 500,
      date: "2026-09-04",
      description: "index",
    }),
  });
  expect(invested.status).toBe(200);

  const listed = await readMonth(app, { cookie });
  expect(listed.status).toBe(200);
  expect(await listed.json()).toMatchObject({ opening: 2000, remainder: 500, closing: 2500 });
});

Deno.test("a negative Opening is refused and Cash stays 0", async () => {
  const { app, cookie } = await signedInApp("ada@example.com", "2026-09-04T10:00:00Z");
  const refused = await app.request("/opening", {
    method: "PUT",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ opening: -1 }),
  });
  expect(refused.status).toBe(400);
  expect(await refused.json()).toEqual({ error: "opening must not be negative" });
  const listed = await readMonth(app, { cookie });
  expect(await listed.json()).toMatchObject({ opening: 0, closing: 0 });
});

Deno.test("a signed-in User can turn Limits off so overspend does not apply", async () => {
  const { app, cookie } = await signedInApp("ada@example.com", "2026-09-04T10:00:00Z");
  const created = await app.request("/expense-categories", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ name: "Groceries", defaultLimit: 400 }),
  });
  const groceries = ((await created.json()) as { category: { id: string } }).category.id;
  await app.request("/expenses", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({
      categoryId: groceries,
      amount: 450,
      date: "2026-09-04",
      description: "market",
    }),
  });
  const listed = await readMonth(app, { cookie });
  expect(await listed.json()).toMatchObject({
    limits: [{ categoryId: groceries, limit: 400, spent: 450, overspend: true }],
    features: [
      { id: "limits", name: "Limits", enabled: true },
      { id: "income", name: "Income", enabled: true },
      { id: "investments", name: "Investments", enabled: true },
      { id: "cash", name: "Cash", enabled: true },
      { id: "recurrentIncome", name: "Recurrent Income", enabled: true },
    ],
  });

  const off = await app.request("/features/limits", {
    method: "PATCH",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ enabled: false }),
  });
  expect(off.status).toBe(200);
  expect(await off.json()).toEqual({});
  const afterOff = await readMonth(app, { cookie });
  expect(await afterOff.json()).toMatchObject({
    limits: [],
    features: [
      { id: "limits", name: "Limits", enabled: false },
      { id: "income", name: "Income", enabled: true },
      { id: "investments", name: "Investments", enabled: true },
      { id: "cash", name: "Cash", enabled: true },
      { id: "recurrentIncome", name: "Recurrent Income", enabled: true },
    ],
  });
});

Deno.test("sign-in stays on, so it is not a Feature", async () => {
  const { app, cookie } = await signedInApp("ada@example.com", "2026-09-04T10:00:00Z");
  const refused = await app.request("/features/auth", {
    method: "PATCH",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ enabled: false }),
  });
  expect(refused.status).toBe(404);
  expect(await refused.json()).toEqual({ error: "unknown feature" });
  const listed = await readMonth(app, { cookie });
  expect(await listed.json()).toMatchObject({
    features: [
      { id: "limits", name: "Limits", enabled: true },
      { id: "income", name: "Income", enabled: true },
      { id: "investments", name: "Investments", enabled: true },
      { id: "cash", name: "Cash", enabled: true },
      { id: "recurrentIncome", name: "Recurrent Income", enabled: true },
    ],
  });
});

Deno.test("a signed-in User can put their Categories in their own order", async () => {
  const { app, cookie } = await signedInApp("ada@example.com", "2026-09-04T10:00:00Z");
  const groceries = await createCategory(app, cookie, "Groceries");
  const rent = await createCategory(app, cookie, "Rent");
  const travel = await createCategory(app, cookie, "Travel");

  const reordered = await app.request("/category-order", {
    method: "PUT",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ kind: "expense", ids: [travel, groceries, rent] }),
  });
  expect(reordered.status).toBe(200);
  expect(await reordered.json()).toEqual({});

  const listed = await readMonth(app, { cookie });
  expect(
    ((await listed.json()) as { categories: { name: string }[] }).categories.map((c) => c.name),
  ).toEqual(["Travel", "Groceries", "Rent"]);
});

Deno.test("reordering with an unknown Category is refused", async () => {
  const { app, cookie } = await signedInApp("ada@example.com", "2026-09-04T10:00:00Z");
  const groceries = await createCategory(app, cookie, "Groceries");

  const unknownCategory = await app.request("/category-order", {
    method: "PUT",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ kind: "expense", ids: [groceries, "nope"] }),
  });
  expect(unknownCategory.status).toBe(404);
  expect(await unknownCategory.json()).toEqual({ error: "unknown expense category" });
});

Deno.test("reordering with an unknown kind is refused", async () => {
  const { app, cookie } = await signedInApp("ada@example.com", "2026-09-04T10:00:00Z");
  const groceries = await createCategory(app, cookie, "Groceries");

  const unknownKind = await app.request("/category-order", {
    method: "PUT",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ kind: "income", ids: [groceries] }),
  });
  expect(unknownKind.status).toBe(400);
  expect(await unknownKind.json()).toEqual({ error: "category kind must be expense or investment" });
});

Deno.test("a signed-in User can turn an Expense Category into an Investment Category", async () => {
  const { app, cookie } = await signedInApp("ada@example.com", "2026-09-04T10:00:00Z");
  const crypto = await createCategory(app, cookie, "Crypto");
  await app.request("/expenses", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ categoryId: crypto, amount: 250, date: "2026-09-04", description: "btc" }),
  });

  const changed = await app.request(`/categories/${crypto}/kind`, {
    method: "PATCH",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ kind: "investment" }),
  });
  expect(changed.status).toBe(200);
  expect(await changed.json()).toEqual({});
  const listed = await readMonth(app, { cookie });
  expect(await listed.json()).toMatchObject({
    categories: [],
    investmentCategories: [{ id: crypto, name: "Crypto", defaultTarget: 0 }],
    expenses: [],
    investments: [{ categoryId: crypto, amount: 250, description: "btc" }],
  });
});

Deno.test("changing the kind of an unknown Category is refused", async () => {
  const { app, cookie } = await signedInApp("ada@example.com", "2026-09-04T10:00:00Z");
  const refused = await app.request("/categories/nope/kind", {
    method: "PATCH",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ kind: "investment" }),
  });
  expect(refused.status).toBe(404);
  expect(await refused.json()).toEqual({ error: "unknown expense category" });
});

Deno.test("a signed-in User can archive a Category so it leaves this Month's list", async () => {
  const { app, cookie } = await signedInApp("ada@example.com", "2026-09-04T10:00:00Z");
  const gym = await createCategory(app, cookie, "Gym");
  await createCategory(app, cookie, "Groceries");

  const archived = await app.request(`/categories/${gym}/archived`, {
    method: "PATCH",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ archived: true }),
  });
  expect(archived.status).toBe(200);
  expect(await archived.json()).toEqual({});
  const listed = await readMonth(app, { cookie });
  expect(await listed.json()).toMatchObject({
    categories: [{ name: "Groceries", archived: false }],
    archivedCategories: [{ id: gym, name: "Gym", archived: true }],
  });
});

Deno.test("archiving an unknown Category is refused", async () => {
  const { app, cookie } = await signedInApp("ada@example.com", "2026-09-04T10:00:00Z");
  const refused = await app.request("/categories/nope/archived", {
    method: "PATCH",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ archived: true }),
  });
  expect(refused.status).toBe(404);
  expect(await refused.json()).toEqual({ error: "unknown expense category" });
});


async function readMonth(
  app: ReturnType<typeof createApp>,
  headers: HeadersInit,
  year?: number,
  month?: number,
) {
  const y = year ?? 2026;
  const m = month ?? 9;
  // Default month matches common test clocks; callers pass year/month for named Months.
  const [categories, investmentCategories, expenses, investments, incomes, summary, features, recurrent] =
    await Promise.all([
      app.request("/expense-categories", { headers }),
      app.request("/investment-categories", { headers }),
      app.request(`/expenses?year=${y}&month=${m}`, { headers }),
      app.request(`/investments?year=${y}&month=${m}`, { headers }),
      app.request(`/incomes?year=${y}&month=${m}`, { headers }),
      app.request(`/months/${y}/${m}/summary`, { headers }),
      app.request("/features", { headers }),
      app.request("/recurrent-income", { headers }),
    ]);
  const status = summary.status;
  if (status !== 200) {
    return { status, json: async () => await summary.json() };
  }
  const [
    categoriesBody,
    investmentCategoriesBody,
    expensesBody,
    investmentsBody,
    incomesBody,
    summaryBody,
    featuresBody,
    recurrentBody,
  ] = await Promise.all([
    categories.json(),
    investmentCategories.json(),
    expenses.json(),
    investments.json(),
    incomes.json(),
    summary.json(),
    features.json(),
    recurrent.json(),
  ]) as [
    { categories: unknown[] },
    { categories: unknown[] },
    { expenses: unknown[] },
    { investments: unknown[] },
    { incomes: unknown[] },
    Record<string, unknown>,
    { features: unknown[] },
    { recurrentIncome: unknown },
  ];
  const expenseRows = categoriesBody.categories as { id: string; archived: boolean }[];
  const investmentRows = investmentCategoriesBody.categories as { id: string; archived: boolean }[];
  const expenseTx = expensesBody.expenses as { categoryId: string }[];
  const investmentTx = investmentsBody.investments as { categoryId: string }[];
  const body = {
    ...summaryBody,
    categories: categoriesInMonth(expenseRows, expenseTx),
    investmentCategories: categoriesInMonth(investmentRows, investmentTx),
    archivedCategories: expenseRows.filter((category) => category.archived),
    archivedInvestmentCategories: investmentRows.filter((category) => category.archived),
    expenses: expensesBody.expenses,
    investments: investmentsBody.investments,
    incomes: incomesBody.incomes,
    features: featuresBody.features,
    recurrentIncome: recurrentBody.recurrentIncome,
  };
  return { status, json: async () => body };
}

async function signedInApp(email: string, now: string) {
  const mailer = recordingMailer();
  const app = createApp({ mailer, now: () => new Date(now), store: await createTestStore() });
  return { app, cookie: await signInOn(app, mailer, email) };
}

async function signInOn(
  app: ReturnType<typeof createApp>,
  mailer: ReturnType<typeof recordingMailer>,
  email: string,
) {
  const { code } = await requestCode(app, mailer, email);
  const verify = await app.request("/auth/email/verify", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, code, timezone: "UTC" }),
  });
  return sessionCookie(verify);
}

async function createCategory(
  app: ReturnType<typeof createApp>,
  cookie: string,
  name: string,
): Promise<string> {
  const response = await app.request("/expense-categories", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ name }),
  });
  const body = (await response.json()) as { category: { id: string; name: string } };
  return body.category?.name === name ? body.category.id : "";
}

async function createInvestmentCategory(
  app: ReturnType<typeof createApp>,
  cookie: string,
  name: string,
  defaultTarget = 0,
): Promise<string> {
  const response = await app.request("/investment-categories", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ name, defaultTarget }),
  });
  const body = (await response.json()) as { category: { id: string; name: string } };
  return body.category?.name === name ? body.category.id : "";
}

async function requestCode(
  app: ReturnType<typeof createApp>,
  mailer: ReturnType<typeof recordingMailer>,
  email: string,
) {
  const before = mailer.sent.length;
  const response = await app.request("/auth/email/request", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email }),
  });
  return { response, code: mailer.sent[before]?.code ?? "" };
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
