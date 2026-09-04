import { Hono } from "hono";
import { cors } from "hono/cors";
import { getCookie, setCookie } from "hono/cookie";
import {
  createAuth,
  InvalidCodeError,
  InvalidEmailError,
  SESSION_MAX_AGE_SECONDS,
} from "./auth";
import type { Mailer, MemoryMailer } from "./mailer";

const SESSION_COOKIE = "session";
const DEV_SESSION_SECRET = "dev-insecure-session-secret";

export type AppOptions = {
  mailer?: Mailer;
  now?: () => Date;
  secureCookie?: boolean;
  corsOrigin?: string;
  sessionSecret?: string;
  testInbox?: MemoryMailer;
};

export function createApp(options: AppOptions = {}): Hono {
  const auth = createAuth({
    mailer: options.mailer ?? { async sendSignInCode() {} },
    now: options.now,
    sessionSecret: options.sessionSecret ?? DEV_SESSION_SECRET,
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

  app.post("/auth/email/request", async (context) => {
    try {
      await auth.requestCode(stringField(await readBody(context), "email"));
    } catch (error) {
      return authFailure(context, error);
    }
    return context.json({ ok: true });
  });

  app.post("/auth/email/verify", async (context) => {
    const body = await readBody(context);
    try {
      const { user, token } = auth.verifyCode(
        stringField(body, "email"),
        stringField(body, "code"),
        stringField(body, "timezone") || undefined,
      );
      setCookie(context, SESSION_COOKIE, token, {
        httpOnly: true,
        path: "/",
        sameSite: "Lax",
        secure: options.secureCookie ?? false,
        maxAge: SESSION_MAX_AGE_SECONDS,
      });
      return context.json({ user });
    } catch (error) {
      return authFailure(context, error);
    }
  });

  app.get("/me", (context) => {
    const token = getCookie(context, SESSION_COOKIE);
    const user = token ? auth.userForSession(token) : undefined;
    if (!user) {
      return context.json({ error: "signed out" }, 401);
    }
    return context.json({ user });
  });

  return app;
}

function authFailure(context: { json: (body: { error: string }, status: 400 | 401) => Response }, error: unknown) {
  if (error instanceof InvalidEmailError) {
    return context.json({ error: error.message }, 400);
  }
  if (error instanceof InvalidCodeError) {
    return context.json({ error: error.message }, 401);
  }
  throw error;
}

async function readBody(context: { req: { json: () => Promise<unknown> } }): Promise<Record<string, unknown>> {
  const body = await context.req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return {};
  }
  return body as Record<string, unknown>;
}

function stringField(body: Record<string, unknown>, key: string): string {
  const value = body[key];
  return typeof value === "string" ? value : "";
}
