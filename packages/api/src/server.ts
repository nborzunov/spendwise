import { serveStatic } from "jsr:@hono/hono/deno";
import { createApp } from "./app.ts";
import { postgresStore } from "./postgres-store.ts";
import { mailerFromEnv, memoryMailer } from "./mailer.ts";
import type { OperatorBooks } from "./operator-books.ts";

const port = Number(Deno.env.get("PORT") ?? 3000);
const nodeEnv = Deno.env.get("NODE_ENV");
const e2eInbox = Deno.env.get("E2E_MAILER") === "1" && nodeEnv !== "production";
const webRoot = Deno.env.get("WEB_ROOT") ?? "packages/web/dist";

if (nodeEnv === "production") {
  if (!Deno.env.get("RESEND_API_KEY") || !Deno.env.get("MAIL_FROM")) {
    throw new Error("RESEND_API_KEY and MAIL_FROM are required in production");
  }
  if (!Deno.env.get("SESSION_SECRET")) {
    throw new Error("SESSION_SECRET is required in production");
  }
  if (!Deno.env.get("DATABASE_URL")) {
    throw new Error("DATABASE_URL is required in production");
  }
  if (!Deno.env.get("BOT_TOKEN") || !Deno.env.get("BOT_CREDENTIAL")) {
    throw new Error("BOT_TOKEN and BOT_CREDENTIAL are required in production");
  }
}

const testInbox = e2eInbox ? memoryMailer() : undefined;
const databaseUrl = Deno.env.get("DATABASE_URL");
const app = createApp({
  mailer: testInbox ?? mailerFromEnv(),
  testInbox,
  corsOrigin: Deno.env.get("APP_ORIGIN"),
  secureCookie: nodeEnv === "production",
  sessionSecret: Deno.env.get("SESSION_SECRET"),
  botToken: Deno.env.get("BOT_TOKEN"),
  botCredential: Deno.env.get("BOT_CREDENTIAL"),
  operator: await operatorFromEnv(),
  store: databaseUrl ? postgresStore(databaseUrl) : undefined,
});

const indexPath = `${webRoot}/index.html`;
if (await exists(indexPath)) {
  app.use("*", serveStatic({ root: webRoot }));
  app.get("*", async (context) => context.html(await Deno.readTextFile(indexPath)));
}

Deno.serve({ port }, app.fetch);
console.log(`api listening on ${port}`);

async function exists(path: string): Promise<boolean> {
  try {
    await Deno.stat(path);
    return true;
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) {
      return false;
    }
    throw error;
  }
}

async function operatorFromEnv(): Promise<{ email: string; books: OperatorBooks } | undefined> {
  const email = Deno.env.get("OPERATOR_EMAIL")?.trim().toLowerCase();
  if (!email) {
    return undefined;
  }
  const booksPath = Deno.env.get("OPERATOR_BOOKS_PATH");
  const raw = Deno.env.get("OPERATOR_BOOKS") ?? (booksPath ? await Deno.readTextFile(booksPath) : "");
  if (!raw) {
    return undefined;
  }
  return { email, books: JSON.parse(raw) as OperatorBooks };
}
