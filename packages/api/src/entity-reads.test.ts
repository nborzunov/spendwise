import { expect } from "jsr:@std/expect";
import { createApp } from "./app.ts";
import { createTestStore } from "./test-store.ts";

Deno.test("GET /months/:year/:month/summary returns Cash and Limit rows and materialises defaults", async () => {
  const { app, cookie } = await signedInApp("ada@example.com", "2026-09-04T10:00:00Z");
  const created = await app.request("/expense-categories", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ name: "Groceries", defaultLimit: 400 }),
  });
  const category = ((await created.json()) as { category: { id: string } }).category;
  await app.request("/expenses", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({
      categoryId: category.id,
      amount: 12,
      date: "2026-09-04",
      description: "market",
    }),
  });

  const summary = await app.request("/months/2026/9/summary", { headers: { cookie } });
  expect(summary.status).toBe(200);
  expect(await summary.json()).toEqual({
    month: { year: 2026, month: 9 },
    opening: 0,
    remainder: -12,
    closing: -12,
    canSetOpening: true,
    openingSet: false,
    limits: [{ categoryId: category.id, limit: 400, spent: 12, overspend: false }],
    targets: [],
  });
});

Deno.test("GET /expenses lists Month Expenses without materialising Limits", async () => {
  const store = await createTestStore();
  const mailer = recordingMailer();
  const app = createApp({
    mailer,
    store,
    now: () => new Date("2026-09-04T10:00:00Z"),
  });
  const cookie = await signInOn(app, mailer, "ada@example.com");
  const created = await app.request("/expense-categories", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ name: "Groceries", defaultLimit: 400 }),
  });
  const category = ((await created.json()) as { category: { id: string } }).category;
  await app.request("/expenses", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({
      categoryId: category.id,
      amount: 12,
      date: "2026-09-04",
      description: "market",
    }),
  });

  const listed = await app.request("/expenses?year=2026&month=9", { headers: { cookie } });
  expect(listed.status).toBe(200);
  expect(await listed.json()).toEqual({
    expenses: [
      {
        id: expect.any(String),
        categoryId: category.id,
        amount: 12,
        date: "2026-09-04",
        description: "market",
      },
    ],
  });

  const books = await store.loadBooks(
    ((await (await app.request("/me", { headers: { cookie } })).json()) as { user: { id: string } })
      .user.id,
  );
  expect(books?.limits).toEqual([]);
});

Deno.test("GET /ledger is gone after cutover", async () => {
  const { app, cookie } = await signedInApp("ada@example.com", "2026-09-04T10:00:00Z");
  expect((await app.request("/ledger", { headers: { cookie } })).status).toBe(404);
});

Deno.test("GET /expenses?categoryId filters to one Category", async () => {
  const { app, cookie } = await signedInApp("ada@example.com", "2026-09-04T10:00:00Z");
  const groceries = await createExpenseCategory(app, cookie, "Groceries");
  const transit = await createExpenseCategory(app, cookie, "Transit");
  await postExpense(app, cookie, groceries, "market", 12);
  await postExpense(app, cookie, transit, "tram", 3);

  const listed = await app.request(
    `/expenses?year=2026&month=9&categoryId=${groceries}`,
    { headers: { cookie } },
  );
  expect(listed.status).toBe(200);
  expect(await listed.json()).toEqual({
    expenses: [
      {
        id: expect.any(String),
        categoryId: groceries,
        amount: 12,
        date: "2026-09-04",
        description: "market",
      },
    ],
  });
});

Deno.test("GET /expenses/:id returns one Expense", async () => {
  const { app, cookie } = await signedInApp("ada@example.com", "2026-09-04T10:00:00Z");
  const groceries = await createExpenseCategory(app, cookie, "Groceries");
  const created = await postExpense(app, cookie, groceries, "market", 12);
  const id = ((await created.json()) as { expense: { id: string } }).expense.id;

  const got = await app.request(`/expenses/${id}`, { headers: { cookie } });
  expect(got.status).toBe(200);
  expect(await got.json()).toEqual({
    expense: {
      id,
      categoryId: groceries,
      amount: 12,
      date: "2026-09-04",
      description: "market",
    },
  });
});

async function createExpenseCategory(
  app: ReturnType<typeof createApp>,
  cookie: string,
  name: string,
): Promise<string> {
  const created = await app.request("/expense-categories", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ name, defaultLimit: 400 }),
  });
  return ((await created.json()) as { category: { id: string } }).category.id;
}

async function postExpense(
  app: ReturnType<typeof createApp>,
  cookie: string,
  categoryId: string,
  description: string,
  amount: number,
) {
  return await app.request("/expenses", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({
      categoryId,
      amount,
      date: "2026-09-04",
      description,
    }),
  });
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
  const before = mailer.sent.length;
  await app.request("/auth/email/request", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email }),
  });
  const code = mailer.sent[before]?.code ?? "";
  const verify = await app.request("/auth/email/verify", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, code, timezone: "UTC" }),
  });
  const header = (verify.headers.getSetCookie?.() ?? []).find((cookie) =>
    cookie.startsWith("session=")
  );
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
