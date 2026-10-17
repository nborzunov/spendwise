import { expect } from "jsr:@std/expect";
import { createApp } from "./app.ts";
import { createTestStore } from "./test-store.ts";

Deno.test("a User can request a one-time code to their email", async () => {
  const mailer = recordingMailer();
  const { response } = await requestCode(createApp({ mailer, store: await createTestStore() }), mailer, "ada@example.com");
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ ok: true, sent: true });
  expect(mailer.sent).toEqual([{ to: "ada@example.com", code: expect.stringMatching(/^\d{6}$/) }]);
});

Deno.test("a valid code signs them in and keeps a session", async () => {
  const mailer = recordingMailer();
  const app = createApp({ mailer, store: await createTestStore() });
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

Deno.test("a session survives a process restart", async () => {
  const mailer = recordingMailer();
  const sessionSecret = "test-session-secret";
  const store = await createTestStore();
  const first = createApp({ mailer, sessionSecret, store });
  const { code } = await requestCode(first, mailer, "ada@example.com");
  const verify = await first.request("/auth/email/verify", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "ada@example.com", code, timezone: "Europe/Berlin" }),
  });
  const cookie = sessionCookie(verify);
  const body = (await verify.json()) as { user: { id: string; email: string; timezone: string } };

  const restarted = createApp({ mailer: recordingMailer(), sessionSecret, store });
  const me = await restarted.request("/me", { headers: { cookie } });
  expect(me.status).toBe(200);
  expect(await me.json()).toEqual({ user: body.user });
});

Deno.test("signing out tells the browser to drop the session cookie", async () => {
  const mailer = recordingMailer();
  const app = createApp({ mailer, store: await createTestStore() });
  const cookie = await signInOn(app, mailer, "ada@example.com");
  const out = await app.request("/auth/sign-out", { method: "POST", headers: { cookie } });
  expect(out.status).toBe(200);
  expect(await out.json()).toEqual({ ok: true });
  const cleared = (out.headers.getSetCookie?.() ?? []).find((header) => header.startsWith("session="));
  expect(cleared).toMatch(/Max-Age=0/i);
  expect(cleared).toMatch(/Path=\//);
  expect((await app.request("/me")).status).toBe(401);
});

Deno.test("an invalid code leaves the User signed out", async () => {
  const mailer = recordingMailer();
  const app = createApp({ mailer, store: await createTestStore() });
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
  const app = createApp({ mailer, store: await createTestStore() });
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

Deno.test("a second request within a minute sends no extra code", async () => {
  const mailer = recordingMailer();
  const app = createApp({ mailer, store: await createTestStore() });
  await requestCode(app, mailer, "ada@example.com");
  const second = await requestCode(app, mailer, "ada@example.com");
  expect(second.response.status).toBe(200);
  expect(await second.response.json()).toEqual({ ok: true, sent: false });
  expect(mailer.sent).toHaveLength(1);
});

Deno.test("a request a minute later sends a new code", async () => {
  const mailer = recordingMailer();
  let now = new Date("2026-09-04T10:00:00Z");
  const app = createApp({ mailer, now: () => now, store: await createTestStore() });
  const first = await requestCode(app, mailer, "ada@example.com");
  now = new Date("2026-09-04T10:01:00Z");
  const second = await requestCode(app, mailer, "ada@example.com");
  expect(second.response.status).toBe(200);
  expect(await second.response.json()).toEqual({ ok: true, sent: true });
  expect(mailer.sent).toHaveLength(2);
  expect(second.code).not.toBe(first.code);
});

Deno.test("an expired code leaves the User signed out", async () => {
  const mailer = recordingMailer();
  let now = new Date("2026-09-04T10:00:00Z");
  const app = createApp({ mailer, now: () => now, store: await createTestStore() });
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
  const app = createApp({ mailer, store: await createTestStore() });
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
  const app = createApp({ mailer, store: await createTestStore() });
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

Deno.test("the operator's old books appear on their signed-in User", async () => {
  const mailer = recordingMailer();
  const app = createApp({ mailer,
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
    }, store: await createTestStore() });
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
});

Deno.test("another User starts with empty books", async () => {
  const mailer = recordingMailer();
  const app = createApp({ mailer,
    now: () => new Date("2026-09-04T10:00:00Z"),
    operator: {
      email: "nico@example.com",
      books: {
        expenseCategories: [{ name: "food", defaultLimit: 300 }],
      },
    }, store: await createTestStore() });
  await signInOn(app, mailer, "nico@example.com");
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
  const app = createApp({ mailer,
    now: () => new Date("2026-09-04T10:00:00Z"),
    operator: {
      email: "nico@example.com",
      books: { expenseCategories: [{ name: "   " }] },
    }, store: await createTestStore() });
  const cookie = await signInOn(app, mailer, "nico@example.com");
  const first = await app.request("/ledger", { headers: { cookie } });
  expect(first.status).toBe(500);
  const second = await app.request("/ledger", { headers: { cookie } });
  expect(second.status).toBe(500);
});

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
