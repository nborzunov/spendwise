import { Hono } from "jsr:@hono/hono";
import { cors } from "jsr:@hono/hono/cors";
import { createAuth } from "./auth.ts";
import { fakeDatabase, type BooksStore } from "./books-store.ts";
import type { Database } from "./database.ts";
import { mountLedgerRoutes } from "./ledger-routes.ts";
import type { Mailer, MemoryMailer } from "./mailer.ts";
import type { OperatorBooks } from "./operator-books.ts";
import { createSignIn } from "./sign-in.ts";
import { mountTelegramLink } from "./telegram-link.ts";

const DEV_SESSION_SECRET = "dev-insecure-session-secret";

export type AppStore = BooksStore & Database;

export type AppOptions = {
  mailer?: Mailer;
  now?: () => Date;
  secureCookie?: boolean;
  corsOrigin?: string;
  sessionSecret?: string;
  testInbox?: MemoryMailer;
  operator?: { email: string; books: OperatorBooks };
  store?: AppStore;
  botToken?: string;
  botCredential?: string;
};

export function createApp(options: AppOptions = {}): Hono {
  const store = options.store ?? fakeDatabase();
  const auth = createAuth({
    mailer: options.mailer ?? { async sendSignInCode() {} },
    now: options.now,
    sessionSecret: options.sessionSecret ?? DEV_SESSION_SECRET,
    store,
  });
  const signIn = createSignIn({
    auth,
    store,
    secureCookie: options.secureCookie,
    operator: options.operator,
    botCredential: options.botCredential,
    now: options.now,
  });
  const app = new Hono();

  if (options.corsOrigin) {
    app.use(
      "*",
      cors({
        origin: options.corsOrigin,
        credentials: true,
      }),
    );
  }

  app.get("/health", (context) => context.json({ ok: true }));

  if (options.testInbox) {
    app.get("/__test__/inbox", (context) => {
      const email = context.req.query("email") ?? "";
      const code = options.testInbox?.lastCode(email);
      if (!code) {
        return context.json({ error: "empty" }, 404);
      }
      return context.json({ code });
    });
  }

  signIn.mount(app);
  mountTelegramLink(app, {
    auth,
    store,
    botToken: options.botToken,
    now: options.now ?? (() => new Date()),
  });
  mountLedgerRoutes(app, {
    store,
    sessionUser: signIn.sessionUser,
    now: options.now,
  });

  return app;
}
