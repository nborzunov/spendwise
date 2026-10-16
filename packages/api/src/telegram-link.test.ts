import { expect } from "jsr:@std/expect";
import { createApp } from "./app.ts";
import { fakeDatabase } from "./fake-database.ts";
import { postgresStore } from "./postgres-store.ts";

const BOT_TOKEN = "123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw";
const BOT_CREDENTIAL = "bot-credential-test";
const ADA_INIT =
  "auth_date=1750000000&query_id=AAE&user=%7B%22id%22%3A4242%2C%22first_name%22%3A%22Ada%22%7D&hash=5409be8d1b23780f78986063a22e6368735cdef859a68c78576bce201c33a5d8";
const OTHER_INIT =
  "auth_date=1750000000&query_id=AAE&user=%7B%22id%22%3A7777%2C%22first_name%22%3A%22Ada%22%7D&hash=cf43fd53d4edbf901cb065e9b5e7d8f9e4d64fa985f5e2dfa5c1ecac0e5598de";
const FORGED_INIT =
  "auth_date=1750000000&query_id=AAE&user=%7B%22id%22%3A4242%2C%22first_name%22%3A%22Ada%22%7D&hash=5409be8d1b23780f78986063a22e6368735cdef859a68c78576bce201c33a5d0";
const TAMPERED_INIT =
  "auth_date=1750000000&query_id=AAE&user=%7B%22id%22%3A9999%2C%22first_name%22%3A%22Ada%22%7D&hash=5409be8d1b23780f78986063a22e6368735cdef859a68c78576bce201c33a5d8";

const now = () => new Date(1750000000 * 1000);

Deno.test("a signed-in User can link a verified chat, and that chat reaches the same ledger", async () => {
  const { app, cookie } = await signedIn("ada@example.com");
  const categoryId = await createCategory(app, cookie, "Groceries");
  const linked = await link(app, cookie, ADA_INIT);
  expect(linked.status).toBe(200);
  expect(await linked.json()).toEqual({ ok: true });

  const posted = await app.request("/expenses", {
    method: "POST",
    headers: { "content-type": "application/json", ...bot("4242") },
    body: JSON.stringify({
      categoryId,
      amount: 12,
      date: "2025-06-15",
      description: "lidl",
    }),
  });
  expect(posted.status).toBe(200);

  const listed = await app.request("/ledger", { headers: { cookie } });
  expect(await listed.json()).toMatchObject({
    expenses: [expect.objectContaining({ amount: 12, description: "lidl" })],
  });

  const fromChat = await app.request("/ledger", { headers: bot("4242") });
  expect(await fromChat.json()).toMatchObject({
    expenses: [expect.objectContaining({ amount: 12, description: "lidl" })],
  });
});

Deno.test("a forged Telegram payload links nothing", async () => {
  const { app, cookie } = await signedIn("ada@example.com");
  const forged = await link(app, cookie, FORGED_INIT);
  expect(forged.status).toBe(401);
  expect((await app.request("/ledger", { headers: bot("4242") })).status).toBe(401);
  expect((await app.request("/me", { headers: { cookie } })).status).toBe(200);
});

Deno.test("a tampered Telegram payload links nothing", async () => {
  const { app, cookie } = await signedIn("ada@example.com");
  const tampered = await link(app, cookie, TAMPERED_INIT);
  expect(tampered.status).toBe(401);
  expect((await app.request("/ledger", { headers: bot("9999") })).status).toBe(401);
  expect((await app.request("/me", { headers: { cookie } })).status).toBe(200);
});

Deno.test("a supplied chat id does not replace the verified User", async () => {
  const { app, cookie } = await signedIn("ada@example.com");
  const supplied = await link(app, cookie, ADA_INIT, { telegramUserId: "9999" });
  expect(supplied.status).toBe(200);
  expect((await app.request("/ledger", { headers: bot("4242") })).status).toBe(200);
  expect((await app.request("/ledger", { headers: bot("9999") })).status).toBe(401);
});

Deno.test("a day-old Telegram payload links nothing", async () => {
  const mailer = recordingMailer();
  const app = createApp({
    mailer,
    now: () => new Date((1750000000 + 86_400 + 60) * 1000),
    botToken: BOT_TOKEN,
    botCredential: BOT_CREDENTIAL,
  });
  const cookie = await signIn(app, mailer, "ada@example.com");
  const stale = await link(app, cookie, ADA_INIT);
  expect(stale.status).toBe(401);
  expect((await app.request("/ledger", { headers: bot("4242") })).status).toBe(401);
});

Deno.test("linking the same User again stays quiet", async () => {
  const mailer = recordingMailer();
  const app = createApp({ mailer, now, botToken: BOT_TOKEN, botCredential: BOT_CREDENTIAL });
  const ada = await signIn(app, mailer, "ada@example.com");
  await createCategory(app, ada, "Groceries");
  expect((await link(app, ada, ADA_INIT)).status).toBe(200);
  expect((await link(app, ada, ADA_INIT)).status).toBe(200);
  const adaLedger = await app.request("/ledger", { headers: bot("4242") });
  expect(await adaLedger.json()).toMatchObject({
    categories: [expect.objectContaining({ name: "Groceries" })],
  });
});

Deno.test("signing in as someone else moves the chat", async () => {
  const mailer = recordingMailer();
  const app = createApp({ mailer, now, botToken: BOT_TOKEN, botCredential: BOT_CREDENTIAL });
  const ada = await signIn(app, mailer, "ada@example.com");
  await createCategory(app, ada, "Groceries");
  expect((await link(app, ada, ADA_INIT)).status).toBe(200);

  const bob = await signIn(app, mailer, "bob@example.com");
  await createCategory(app, bob, "Rent");
  expect((await link(app, bob, ADA_INIT)).status).toBe(200);
  const moved = await app.request("/ledger", { headers: bot("4242") });
  expect(await moved.json()).toMatchObject({
    categories: [expect.objectContaining({ name: "Rent" })],
  });
  const adaStill = await app.request("/ledger", { headers: { cookie: ada } });
  expect(await adaStill.json()).toMatchObject({
    categories: [expect.objectContaining({ name: "Groceries" })],
  });
});

Deno.test("another chat keeps its own books", async () => {
  const mailer = recordingMailer();
  const app = createApp({ mailer, now, botToken: BOT_TOKEN, botCredential: BOT_CREDENTIAL });
  const ada = await signIn(app, mailer, "ada@example.com");
  const bob = await signIn(app, mailer, "bob@example.com");
  await createCategory(app, ada, "Groceries");
  await createCategory(app, bob, "Rent");
  await link(app, ada, ADA_INIT);
  await link(app, bob, OTHER_INIT);

  const adaLedger = await app.request("/ledger", { headers: bot("4242") });
  const bobLedger = await app.request("/ledger", { headers: bot("7777") });
  expect(await adaLedger.json()).toMatchObject({
    categories: [expect.objectContaining({ name: "Groceries" })],
  });
  expect(await bobLedger.json()).toMatchObject({
    categories: [expect.objectContaining({ name: "Rent" })],
  });
});

Deno.test("an unlinked chat id is rejected", async () => {
  const mailer = recordingMailer();
  const app = createApp({ mailer, now, botToken: BOT_TOKEN, botCredential: BOT_CREDENTIAL });
  const ada = await signIn(app, mailer, "ada@example.com");
  await link(app, ada, ADA_INIT);

  expect((await app.request("/ledger", { headers: bot("1") })).status).toBe(401);
});

Deno.test("an id without the bot credential is rejected", async () => {
  const mailer = recordingMailer();
  const app = createApp({ mailer, now, botToken: BOT_TOKEN, botCredential: BOT_CREDENTIAL });
  const ada = await signIn(app, mailer, "ada@example.com");
  await link(app, ada, ADA_INIT);

  expect(
    (
      await app.request("/ledger", {
        headers: { authorization: "Bearer wrong-credential", "x-telegram-user-id": "4242" },
      })
    ).status,
  ).toBe(401);
  expect((await app.request("/ledger", { headers: { "x-telegram-user-id": "4242" } })).status).toBe(401);
});

Deno.test("a linked chat still reaches the ledger after the API restarts", async () => {
  const store = fakeDatabase();
  const mailer = recordingMailer();
  const first = createApp({
    mailer,
    now,
    store,
    sessionSecret: "test-session-secret",
    botToken: BOT_TOKEN,
    botCredential: BOT_CREDENTIAL,
  });
  const cookie = await signIn(first, mailer, "ada@example.com");
  await createCategory(first, cookie, "Groceries");
  expect((await link(first, cookie, ADA_INIT)).status).toBe(200);

  const restarted = createApp({
    mailer: recordingMailer(),
    now,
    store,
    sessionSecret: "test-session-secret",
    botToken: BOT_TOKEN,
    botCredential: BOT_CREDENTIAL,
  });
  const listed = await restarted.request("/ledger", { headers: bot("4242") });
  expect(listed.status).toBe(200);
  expect(await listed.json()).toMatchObject({
    categories: [expect.objectContaining({ name: "Groceries" })],
  });
});

Deno.test({
  name: "a linked chat still reaches the ledger after the API restarts on Postgres",
  ignore: !Deno.env.get("TEST_DATABASE_URL"),
  fn: async () => {
    const store = postgresStore(Deno.env.get("TEST_DATABASE_URL") as string);
    const mailer = recordingMailer();
    const email = `ada-${crypto.randomUUID()}@example.com`;
    const first = createApp({
      mailer,
      now,
      store,
      sessionSecret: "test-session-secret",
      botToken: BOT_TOKEN,
      botCredential: BOT_CREDENTIAL,
    });
    const cookie = await signIn(first, mailer, email);
    await createCategory(first, cookie, "Groceries");
    expect((await link(first, cookie, ADA_INIT)).status).toBe(200);

    const restarted = createApp({
      mailer: recordingMailer(),
      now,
      store,
      sessionSecret: "test-session-secret",
      botToken: BOT_TOKEN,
      botCredential: BOT_CREDENTIAL,
    });
    const listed = await restarted.request("/ledger", { headers: bot("4242") });
    expect(listed.status).toBe(200);
    expect(await listed.json()).toMatchObject({
      categories: [expect.objectContaining({ name: "Groceries" })],
    });
  },
});

function bot(telegramUserId: string): Record<string, string> {
  return {
    authorization: `Bearer ${BOT_CREDENTIAL}`,
    "x-telegram-user-id": telegramUserId,
  };
}

async function signedIn(email: string) {
  const mailer = recordingMailer();
  const app = createApp({ mailer, now, botToken: BOT_TOKEN, botCredential: BOT_CREDENTIAL });
  return { app, cookie: await signIn(app, mailer, email) };
}

async function signIn(
  app: ReturnType<typeof createApp>,
  mailer: ReturnType<typeof recordingMailer>,
  email: string,
) {
  const response = await app.request("/auth/email/request", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email }),
  });
  expect(response.status).toBe(200);
  const code = mailer.sent.at(-1)?.code ?? "";
  const verify = await app.request("/auth/email/verify", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, code, timezone: "Europe/Berlin" }),
  });
  return sessionCookie(verify);
}

async function link(
  app: ReturnType<typeof createApp>,
  cookie: string,
  initData: string,
  extra: Record<string, string> = {},
) {
  return await app.request("/telegram/link", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ initData, ...extra }),
  });
}

async function createCategory(app: ReturnType<typeof createApp>, cookie: string, name: string) {
  const response = await app.request("/expense-categories", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ name, defaultLimit: 400 }),
  });
  const body = (await response.json()) as { category: { id: string; name: string } };
  return body.category?.name === name ? body.category.id : "";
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
