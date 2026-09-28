import type { Ledger, User } from "@finance-tracker/domain";
import type { Context, Hono } from "jsr:@hono/hono";
import { deleteCookie, getCookie, setCookie } from "jsr:@hono/hono/cookie";
import { InvalidCodeError, InvalidEmailError, SESSION_MAX_AGE_SECONDS, type Auth } from "./auth.ts";
import type { BooksStore } from "./books-store.ts";
import { copyOperatorBooks, type OperatorBooks } from "./operator-books.ts";
import { bearerMatches } from "./telegram-auth.ts";

const SESSION_COOKIE = "session";

export type SignIn = {
  mount(app: Hono): void;
  sessionUser(context: Context): Promise<User | undefined>;
};

export function createSignIn(options: {
  auth: Auth;
  store: BooksStore;
  ledger: Ledger;
  secureCookie?: boolean;
  operator?: { email: string; books: OperatorBooks };
  botCredential?: string;
}): SignIn {
  const operatorEmail = options.operator?.email.trim().toLowerCase();
  const copied = new Set<string>();
  const loaded = new Set<string>();

  function mount(app: Hono): void {
    app.post("/auth/email/request", requestCode);
    app.post("/auth/email/verify", verifyCode);
    app.post("/auth/sign-out", signOut);
    app.get("/me", currentUser);
  }

  async function requestCode(context: Context) {
    try {
      const sent = await options.auth.requestCode(stringField(await readBody(context), "email"));
      return context.json({ ok: true, sent });
    } catch (error) {
      return authFailure(context, error);
    }
  }

  async function verifyCode(context: Context) {
    const body = await readBody(context);
    try {
      const { user, token } = await options.auth.verifyCode(
        stringField(body, "email"),
        stringField(body, "code"),
        stringField(body, "timezone") || undefined,
      );
      setCookie(context, SESSION_COOKIE, token, sessionCookieOptions());
      return context.json({ user });
    } catch (error) {
      return authFailure(context, error);
    }
  }

  function signOut(context: Context) {
    clearSession(context);
    return context.json({ ok: true });
  }

  async function currentUser(context: Context) {
    const user = await sessionUser(context);
    if (!user) {
      return context.json({ error: "signed out" }, 401);
    }
    return context.json({ user });
  }

  async function sessionUser(context: Context): Promise<User | undefined> {
    const user = userFromCookie(context) ?? (await userForLinkedChat(context));
    if (!user) {
      return undefined;
    }
    await options.store.saveUser(user);
    await loadStoredBooks(user);
    await copyOperatorBooksOnce(user);
    return user;
  }

  function userFromCookie(context: Context): User | undefined {
    const token = getCookie(context, SESSION_COOKIE);
    return token ? options.auth.userForSession(token) : undefined;
  }

  async function userForLinkedChat(context: Context): Promise<User | undefined> {
    if (!options.botCredential || !bearerMatches(context.req.header("authorization"), options.botCredential)) {
      return undefined;
    }
    const telegramUserId = context.req.header("x-telegram-user-id")?.trim() ?? "";
    if (!telegramUserId) {
      return undefined;
    }
    const userId = await options.store.userIdForTelegram(telegramUserId);
    if (!userId) {
      return undefined;
    }
    return options.store.loadUserById(userId);
  }

  async function copyOperatorBooksOnce(user: User): Promise<void> {
    if (!operatorEmail || user.email !== operatorEmail || copied.has(user.id)) {
      return;
    }
    const books = options.ledger.exportBooks(user);
    if (books.categories.length === 0 && books.investmentCategories.length === 0) {
      copyOperatorBooks(options.ledger, user, options.operator?.books ?? {});
    }
    copied.add(user.id);
    await options.store.saveBooks(user.id, options.ledger.exportBooks(user));
  }

  async function loadStoredBooks(user: User): Promise<void> {
    if (loaded.has(user.id)) {
      return;
    }
    const stored = await options.store.loadBooks(user.id);
    if (stored) {
      options.ledger.importBooks(user, stored);
    }
    loaded.add(user.id);
  }

  function sessionCookieOptions() {
    return {
      httpOnly: true,
      path: "/",
      sameSite: "Lax" as const,
      secure: options.secureCookie ?? false,
      maxAge: SESSION_MAX_AGE_SECONDS,
    };
  }

  function clearSession(context: Context): void {
    const { maxAge: _maxAge, ...kept } = sessionCookieOptions();
    deleteCookie(context, SESSION_COOKIE, kept);
  }

  return { mount, sessionUser };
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
