import type { User } from "@finance-tracker/domain";
import type { Context, Hono } from "jsr:@hono/hono";
import { getCookie } from "jsr:@hono/hono/cookie";
import type { Auth } from "./auth.ts";
import type { BooksStore } from "./books-store.ts";
import { InvalidTelegramError, telegramUserIdFromInitData } from "./telegram-auth.ts";

const SESSION_COOKIE = "session";

export function mountTelegramLink(
  app: Hono,
  options: {
    auth: Auth;
    store: BooksStore;
    botToken?: string;
    now: () => Date;
  },
): void {
  app.post("/telegram/link", linkVerifiedChat);

  async function linkVerifiedChat(context: Context) {
    const user = userFromCookie(context);
    if (!user || !options.botToken) {
      return context.json({ error: user ? "invalid telegram payload" : "signed out" }, 401);
    }
    const body = await readBody(context);
    try {
      const telegramUserId = telegramUserIdFromInitData(
        stringField(body, "initData"),
        options.botToken,
        options.now().getTime(),
      );
      await options.store.saveUser(user);
      await options.store.linkTelegram(telegramUserId, user.id);
      return context.json({ ok: true });
    } catch (error) {
      return refuseUnverifiedPayload(context, error);
    }
  }

  function userFromCookie(context: Context): User | undefined {
    const token = getCookie(context, SESSION_COOKIE);
    return token ? options.auth.userForSession(token) : undefined;
  }
}

function refuseUnverifiedPayload(
  context: { json: (body: { error: string }, status: 401) => Response },
  error: unknown,
) {
  if (error instanceof InvalidTelegramError) {
    return context.json({ error: "invalid telegram payload" }, 401);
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
