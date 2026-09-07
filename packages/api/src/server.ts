import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { createApp } from "./app";
import { postgresStore } from "./books-store";
import { mailerFromEnv, memoryMailer } from "./mailer";
import type { OperatorBooks } from "./operator-books";

const port = Number(process.env.PORT ?? 3000);
const e2eInbox = process.env.E2E_MAILER === "1" && process.env.NODE_ENV !== "production";
const webRoot = process.env.WEB_ROOT ?? "packages/web/dist";

if (process.env.NODE_ENV === "production") {
  if (!process.env.RESEND_API_KEY || !process.env.MAIL_FROM) {
    throw new Error("RESEND_API_KEY and MAIL_FROM are required in production");
  }
  if (!process.env.SESSION_SECRET) {
    throw new Error("SESSION_SECRET is required in production");
  }
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required in production");
  }
}

const testInbox = e2eInbox ? memoryMailer() : undefined;
const app = createApp({
  mailer: testInbox ?? mailerFromEnv(),
  testInbox,
  corsOrigin: process.env.APP_ORIGIN,
  secureCookie: process.env.NODE_ENV === "production",
  sessionSecret: process.env.SESSION_SECRET,
  operator: operatorFromEnv(),
  store: process.env.DATABASE_URL ? postgresStore(process.env.DATABASE_URL) : undefined,
});

if (existsSync(join(webRoot, "index.html"))) {
  app.use("*", serveStatic({ root: webRoot }));
  app.get("*", (context) => context.html(readFileSync(join(webRoot, "index.html"), "utf8")));
}

serve({
  fetch: app.fetch,
  port,
});
console.log(`api listening on ${port}`);

function operatorFromEnv(env: NodeJS.ProcessEnv = process.env): { email: string; books: OperatorBooks } | undefined {
  const email = env.OPERATOR_EMAIL?.trim().toLowerCase();
  if (!email) {
    return undefined;
  }
  const raw = env.OPERATOR_BOOKS ?? (env.OPERATOR_BOOKS_PATH ? readFileSync(env.OPERATOR_BOOKS_PATH, "utf8") : "");
  if (!raw) {
    return undefined;
  }
  return { email, books: JSON.parse(raw) as OperatorBooks };
}
