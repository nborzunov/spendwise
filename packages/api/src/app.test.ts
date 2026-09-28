import { expect } from "jsr:@std/expect";
import { createApp } from "./app.ts";
import { memoryStore } from "./books-store.ts";

Deno.test("api answers health and can import domain", async () => {
  const domain = await import("@finance-tracker/domain");
  expect(typeof domain).toBe("object");
  const { createApp } = await import("./app.ts");
  const response = await createApp().request("/health");
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ ok: true });
  expect((await createApp().request("/__test__/inbox?email=ada@example.com")).status).toBe(404);
});

Deno.test("user can request a one-time code to an email address", async () => {
  const mailer = recordingMailer();
  const { response } = await requestCode(createApp({ mailer }), mailer, "ada@example.com");
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ ok: true, sent: true });
  expect(mailer.sent).toEqual([{ to: "ada@example.com", code: expect.stringMatching(/^\d{6}$/) }]);
});

Deno.test("a valid code signs them in and keeps a session", async () => {
  const mailer = recordingMailer();
  const app = createApp({ mailer });
  const { code } = await requestCode(app, mailer, "ada@example.com");
  const verify = await app.request("/auth/email/verify", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "ada@example.com", code }),
  });
  expect(verify.status).toBe(200);
  const body = (await verify.json()) as { user: { email: string; timezone: string } };
  expect(body.user.email).toBe("ada@example.com");

  const cookie = sessionCookie(verify);
  expect(cookie).toMatch(/^session=/);
  const me = await app.request("/me", { headers: { cookie } });
  expect(me.status).toBe(200);
  expect(await me.json()).toEqual({ user: body.user });
});

Deno.test("an Expense survives a process restart when the store is shared", async () => {
  const store = memoryStore();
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
  const listed = await restarted.request("/ledger", { headers: { cookie } });
  expect(listed.status).toBe(200);
  expect(await listed.json()).toMatchObject({
    expenses: [expect.objectContaining({ amount: 12, description: "lidl" })],
    categories: [expect.objectContaining({ name: "Groceries" })],
  });
});

Deno.test("a session survives a process restart", async () => {
  const mailer = recordingMailer();
  const sessionSecret = "test-session-secret";
  const first = createApp({ mailer, sessionSecret });
  const { code } = await requestCode(first, mailer, "ada@example.com");
  const verify = await first.request("/auth/email/verify", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "ada@example.com", code, timezone: "Europe/Berlin" }),
  });
  const cookie = sessionCookie(verify);
  const body = (await verify.json()) as { user: { id: string; email: string; timezone: string } };

  const restarted = createApp({ mailer: recordingMailer(), sessionSecret });
  const me = await restarted.request("/me", { headers: { cookie } });
  expect(me.status).toBe(200);
  expect(await me.json()).toEqual({ user: body.user });
});

Deno.test("signing out tells the browser to drop the session cookie", async () => {
  const mailer = recordingMailer();
  const app = createApp({ mailer });
  const cookie = await signInOn(app, mailer, "ada@example.com");
  const out = await app.request("/auth/sign-out", { method: "POST", headers: { cookie } });
  expect(out.status).toBe(200);
  expect(await out.json()).toEqual({ ok: true });
  const cleared = (out.headers.getSetCookie?.() ?? []).find((header) => header.startsWith("session="));
  expect(cleared).toMatch(/Max-Age=0/i);
  expect(cleared).toMatch(/Path=\//);
  expect((await app.request("/me")).status).toBe(401);
});

Deno.test("an invalid code does not sign them in", async () => {
  const mailer = recordingMailer();
  const app = createApp({ mailer });
  await requestCode(app, mailer, "ada@example.com");
  const invalid = await app.request("/auth/email/verify", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "ada@example.com", code: "nope" }),
  });
  expect(invalid.status).toBe(401);
  expect(sessionCookie(invalid)).toBe("");
  expect((await app.request("/me")).status).toBe(401);
});

Deno.test("a fifth wrong guess burns the code", async () => {
  const mailer = recordingMailer();
  const app = createApp({ mailer });
  const { code } = await requestCode(app, mailer, "ada@example.com");
  for (let i = 0; i < 5; i += 1) {
    const wrong = await app.request("/auth/email/verify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "ada@example.com", code: "nope" }),
    });
    expect(wrong.status).toBe(401);
  }
  const late = await app.request("/auth/email/verify", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "ada@example.com", code }),
  });
  expect(late.status).toBe(401);
  expect(sessionCookie(late)).toBe("");
});

Deno.test("a second request within a minute does not send another code", async () => {
  const mailer = recordingMailer();
  const app = createApp({ mailer });
  await requestCode(app, mailer, "ada@example.com");
  const second = await requestCode(app, mailer, "ada@example.com");
  expect(second.response.status).toBe(200);
  expect(await second.response.json()).toEqual({ ok: true, sent: false });
  expect(mailer.sent).toHaveLength(1);
});

Deno.test("a request a minute later sends a new code", async () => {
  const mailer = recordingMailer();
  let now = new Date("2026-09-04T10:00:00Z");
  const app = createApp({ mailer, now: () => now });
  const first = await requestCode(app, mailer, "ada@example.com");
  now = new Date("2026-09-04T10:01:00Z");
  const second = await requestCode(app, mailer, "ada@example.com");
  expect(second.response.status).toBe(200);
  expect(await second.response.json()).toEqual({ ok: true, sent: true });
  expect(mailer.sent).toHaveLength(2);
  expect(second.code).not.toBe(first.code);
});

Deno.test("an expired code does not sign them in", async () => {
  const mailer = recordingMailer();
  let now = new Date("2026-09-04T10:00:00Z");
  const app = createApp({ mailer, now: () => now });
  const { code } = await requestCode(app, mailer, "ada@example.com");
  now = new Date("2026-09-04T10:11:00Z");
  const expired = await app.request("/auth/email/verify", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "ada@example.com", code }),
  });
  expect(expired.status).toBe(401);
  expect(sessionCookie(expired)).toBe("");
});

Deno.test("timezone defaults on signup", async () => {
  const mailer = recordingMailer();
  const app = createApp({ mailer });
  const { code } = await requestCode(app, mailer, "ada@example.com");
  const verify = await app.request("/auth/email/verify", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "ada@example.com", code }),
  });
  expect(verify.status).toBe(200);
  expect(((await verify.json()) as { user: { timezone: string } }).user.timezone).toBe("UTC");
});

Deno.test("signup can take the User timezone from the client", async () => {
  const mailer = recordingMailer();
  const app = createApp({ mailer });
  const { code } = await requestCode(app, mailer, "ada@example.com");
  const verify = await app.request("/auth/email/verify", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: "ada@example.com",
      code,
      timezone: "Europe/Berlin",
    }),
  });
  expect(((await verify.json()) as { user: { timezone: string } }).user.timezone).toBe(
    "Europe/Berlin",
  );
});

Deno.test("a signed-in User can create an Expense Category, add an Expense, and see it in this Month", async () => {
  const { app, cookie } = await signedInApp("ada@example.com", "2026-09-04T10:00:00Z");
  expect((await app.request("/ledger")).status).toBe(401);

  const created = await app.request("/expense-categories", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ name: "Groceries" }),
  });
  expect(created.status).toBe(200);
  const category = ((await created.json()) as { categories: { id: string; name: string }[] })
    .categories[0];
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
  const ledger = (await added.json()) as {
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

  const listed = await app.request("/ledger", { headers: { cookie } });
  expect(listed.status).toBe(200);
  expect(await listed.json()).toEqual(ledger);
});

Deno.test("GET /ledger accepts a named Month", async () => {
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

  const current = await app.request("/ledger", { headers: { cookie } });
  expect(((await current.json()) as { expenses: { description: string }[] }).expenses).toEqual([
    expect.objectContaining({ description: "bread" }),
  ]);

  const september = await app.request("/ledger?year=2026&month=9", { headers: { cookie } });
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
  const category = ((await created.json()) as { categories: { id: string; defaultLimit: number }[] })
    .categories[0];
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
  expect(((await spent.json()) as { limits: { overspend: boolean; spent: number; limit: number }[] }).limits).toEqual(
    [{ categoryId: category.id, limit: 400, spent: 450, overspend: true }],
  );

  const overridden = await app.request(`/month-limits/${category.id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ limit: 500 }),
  });
  const body = (await overridden.json()) as {
    categories: { defaultLimit: number }[];
    limits: { limit: number; overspend: boolean }[];
  };
  expect(overridden.status).toBe(200);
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
  const category = ((await created.json()) as { investmentCategories: { id: string }[] })
    .investmentCategories[0];

  const overridden = await app.request(`/month-targets/${category.id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ target: 200, year: 2026, month: 9 }),
  });
  expect(overridden.status).toBe(200);

  const september = await app.request("/ledger?year=2026&month=9", { headers: { cookie } });
  expect(
    ((await september.json()) as { targets: { target: number }[] }).targets[0]?.target,
  ).toBe(200);
  const october = await app.request("/ledger", { headers: { cookie } });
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
  const listed = await app.request("/ledger", { headers: { cookie } });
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
  const expenseId = ((await created.json()) as { expenses: { id: string }[] }).expenses[0].id;

  const renamed = await app.request(`/expense-categories/${groceries}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ name: "Food" }),
  });
  expect(renamed.status).toBe(200);
  expect(((await renamed.json()) as { categories: { name: string }[] }).categories.map((c) => c.name)).toEqual(
    ["Food", "Transit"],
  );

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
  expect(((await edited.json()) as { expenses: { description: string; amount: number }[] }).expenses).toEqual([
    expect.objectContaining({ description: "tram", amount: 3.2, categoryId: transit }),
  ]);

  const deleted = await app.request(`/expenses/${expenseId}`, {
    method: "DELETE",
    headers: { cookie },
  });
  expect(deleted.status).toBe(200);
  expect(((await deleted.json()) as { expenses: unknown[] }).expenses).toEqual([]);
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
  const listed = await app.request("/ledger", { headers: { cookie } });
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
  const ledger = (await added.json()) as {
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

  const listed = await app.request("/ledger", { headers: { cookie } });
  expect(listed.status).toBe(200);
  expect(await listed.json()).toEqual(ledger);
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
  const incomeId = ((await created.json()) as { incomes: { id: string }[] }).incomes[0].id;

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
  const editedBody = (await edited.json()) as {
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
  const afterDelete = (await deleted.json()) as { incomes: unknown[]; remainder: number };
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
  const listed = await app.request("/ledger", { headers: { cookie } });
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
  const ledger = (await saved.json()) as {
    remainder: number;
    recurrentIncome: { amount: number; description: string } | null;
    incomes: { amount: number; date: string; description: string }[];
  };
  expect(ledger.recurrentIncome).toEqual({ amount: 3000, description: "salary" });
  expect(ledger.incomes).toEqual([
    { id: expect.any(String), amount: 3000, date: "2026-09-01", description: "salary" },
  ]);
  expect(ledger.remainder).toBe(3000);

  const listed = await app.request("/ledger", { headers: { cookie } });
  expect(listed.status).toBe(200);
  expect(await listed.json()).toEqual(ledger);

  const changed = await app.request("/recurrent-income", {
    method: "PUT",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ amount: 3500, description: "pay" }),
  });
  expect(changed.status).toBe(200);
  expect(await changed.json()).toMatchObject({
    recurrentIncome: { amount: 3500, description: "pay" },
    remainder: 3500,
  });

  const stopped = await app.request("/recurrent-income", {
    method: "DELETE",
    headers: { cookie },
  });
  expect(stopped.status).toBe(200);
  expect(await stopped.json()).toMatchObject({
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
  const listed = await app.request("/ledger", { headers: { cookie } });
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
  const ledger = (await added.json()) as {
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

  const listed = await app.request("/ledger", { headers: { cookie } });
  expect(listed.status).toBe(200);
  expect(await listed.json()).toEqual(ledger);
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
  const investmentId = ((await created.json()) as { investments: { id: string }[] }).investments[0]
    .id;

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
  const editedBody = (await edited.json()) as {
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
  const afterDelete = (await deleted.json()) as { investments: unknown[]; remainder: number };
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
  const listed = await app.request("/ledger", { headers: { cookie } });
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
  const listed = await app.request("/ledger", { headers: { cookie } });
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
  expect(await opened.json()).toMatchObject({ opening: 2000, remainder: 0, closing: 2000 });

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
  const ledger = (await invested.json()) as {
    opening: number;
    remainder: number;
    closing: number;
  };
  expect(ledger).toMatchObject({ opening: 2000, remainder: 500, closing: 2500 });

  const listed = await app.request("/ledger", { headers: { cookie } });
  expect(listed.status).toBe(200);
  expect(await listed.json()).toEqual(ledger);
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
  const listed = await app.request("/ledger", { headers: { cookie } });
  expect(await listed.json()).toMatchObject({ opening: 0, closing: 0 });
});

Deno.test("a signed-in User can turn Limits off so overspend does not apply", async () => {
  const { app, cookie } = await signedInApp("ada@example.com", "2026-09-04T10:00:00Z");
  const created = await app.request("/expense-categories", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ name: "Groceries", defaultLimit: 400 }),
  });
  const groceries =
    (
      (await created.json()) as { categories: { id: string; name: string }[] }
    ).categories.find((category) => category.name === "Groceries")?.id ?? "";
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
  const listed = await app.request("/ledger", { headers: { cookie } });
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
  expect(await off.json()).toMatchObject({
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

Deno.test("the operator's old books appear on their signed-in User, and other Users start empty", async () => {
  const mailer = recordingMailer();
  const app = createApp({
    mailer,
    now: () => new Date("2026-09-04T10:00:00Z"),
    operator: {
      email: "nico@example.com",
      books: {
        expenseCategories: [
          { name: "food", defaultLimit: 300 },
          { name: "housing", defaultLimit: 700 },
        ],
        investmentCategories: [{ name: "stocks", defaultTarget: 500 }],
        expenses: [
          { categoryName: "food", amount: 80, date: "2026-09-05", description: "lidl" },
        ],
        investments: [
          { categoryName: "stocks", amount: 200, date: "2026-09-03", description: "buy" },
        ],
        incomes: [{ amount: 5000, date: "2026-05-01", description: "income" }],
        recurrentIncome: { amount: 5000, description: "income" },
      },
    },
  });
  const cookie = await signInOn(app, mailer, "nico@example.com");
  const listed = await app.request("/ledger", { headers: { cookie } });
  expect(listed.status).toBe(200);
  const body = (await listed.json()) as {
    categories: { name: string; defaultLimit: number }[];
    investmentCategories: { name: string; defaultTarget: number }[];
    expenses: { amount: number; description: string }[];
    investments: { amount: number; description: string }[];
    incomes: { amount: number; description: string }[];
    recurrentIncome: { amount: number; description: string } | null;
    opening: number;
  };
  expect(body.categories.map((category) => category.name)).toEqual(["food", "housing"]);
  expect(body.investmentCategories).toEqual([
    expect.objectContaining({ name: "stocks", defaultTarget: 500 }),
  ]);
  expect(body.expenses).toEqual([expect.objectContaining({ amount: 80, description: "lidl" })]);
  expect(body.investments).toEqual([expect.objectContaining({ amount: 200, description: "buy" })]);
  expect(body.recurrentIncome).toEqual({ amount: 5000, description: "income" });
  expect(body.incomes).toEqual([
    expect.objectContaining({ amount: 5000, description: "income", date: "2026-09-01" }),
  ]);
  expect(body.opening).toBe(5000);

  const again = await app.request("/ledger", { headers: { cookie } });
  expect(((await again.json()) as { expenses: unknown[] }).expenses).toHaveLength(1);

  const other = await signInOn(app, mailer, "ada@example.com");
  const empty = await app.request("/ledger", { headers: { cookie: other } });
  expect(await empty.json()).toMatchObject({
    categories: [],
    expenses: [],
    investments: [],
    incomes: [],
  });
});

Deno.test("a failed operator copy is retried instead of leaving the User empty", async () => {
  const mailer = recordingMailer();
  const app = createApp({
    mailer,
    now: () => new Date("2026-09-04T10:00:00Z"),
    operator: {
      email: "nico@example.com",
      books: { expenseCategories: [{ name: "   " }] },
    },
  });
  const cookie = await signInOn(app, mailer, "nico@example.com");
  const first = await app.request("/ledger", { headers: { cookie } });
  expect(first.status).toBe(500);
  const second = await app.request("/ledger", { headers: { cookie } });
  expect(second.status).toBe(500);
});

Deno.test("Auth is not a Feature and cannot be turned off", async () => {
  const { app, cookie } = await signedInApp("ada@example.com", "2026-09-04T10:00:00Z");
  const refused = await app.request("/features/auth", {
    method: "PATCH",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ enabled: false }),
  });
  expect(refused.status).toBe(404);
  expect(await refused.json()).toEqual({ error: "unknown feature" });
  const listed = await app.request("/ledger", { headers: { cookie } });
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
  expect(
    ((await reordered.json()) as { categories: { name: string }[] }).categories.map((c) => c.name),
  ).toEqual(["Travel", "Groceries", "Rent"]);

  const listed = await app.request("/ledger", { headers: { cookie } });
  expect(
    ((await listed.json()) as { categories: { name: string }[] }).categories.map((c) => c.name),
  ).toEqual(["Travel", "Groceries", "Rent"]);
});

Deno.test("reordering with an unknown Category or an unknown kind is refused", async () => {
  const { app, cookie } = await signedInApp("ada@example.com", "2026-09-04T10:00:00Z");
  const groceries = await createCategory(app, cookie, "Groceries");

  const unknownCategory = await app.request("/category-order", {
    method: "PUT",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ kind: "expense", ids: [groceries, "nope"] }),
  });
  expect(unknownCategory.status).toBe(404);
  expect(await unknownCategory.json()).toEqual({ error: "unknown expense category" });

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
  expect(await changed.json()).toMatchObject({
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
  expect(await archived.json()).toMatchObject({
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

async function signedInApp(email: string, now: string) {
  const mailer = recordingMailer();
  const app = createApp({ mailer, now: () => new Date(now) });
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
  const body = (await response.json()) as { categories: { id: string; name: string }[] };
  return body.categories.find((category) => category.name === name)?.id ?? "";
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
  const body = (await response.json()) as { investmentCategories: { id: string; name: string }[] };
  return body.investmentCategories.find((category) => category.name === name)?.id ?? "";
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
