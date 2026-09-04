import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import type { User } from "@finance-tracker/domain";
import type { Mailer } from "./mailer";

const CODE_LIFETIME_MS = 10 * 60 * 1000;
export const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;
const DEFAULT_TIMEZONE = "UTC";

export type Auth = {
  requestCode(email: string): Promise<void>;
  verifyCode(email: string, code: string, timezone?: string): { user: User; token: string };
  userForSession(token: string): User | undefined;
};

export function createAuth(options: {
  mailer: Mailer;
  now?: () => Date;
  sessionSecret: string;
}): Auth {
  const now = options.now ?? (() => new Date());
  const codes = new Map<string, { hash: Buffer; expiresAt: number }>();
  const usersByEmail = new Map<string, User>();

  return {
    async requestCode(email) {
      const normalized = normalizeEmail(email);
      const code = randomInt(0, 1_000_000).toString().padStart(6, "0");
      codes.set(normalized, {
        hash: hashCode(normalized, code),
        expiresAt: now().getTime() + CODE_LIFETIME_MS,
      });
      await options.mailer.sendSignInCode({ to: normalized, code });
    },

    verifyCode(email, code, timezone = DEFAULT_TIMEZONE) {
      const normalized = normalizeEmail(email);
      const pending = codes.get(normalized);
      if (!pending || pending.expiresAt <= now().getTime() || !codeMatches(pending.hash, normalized, code)) {
        throw new InvalidCodeError();
      }
      codes.delete(normalized);
      const user = usersByEmail.get(normalized) ?? createUser(normalized, timezone);
      usersByEmail.set(normalized, user);
      const token = signSession(user, now().getTime() + SESSION_MAX_AGE_SECONDS * 1000, options.sessionSecret);
      return { user, token };
    },

    userForSession(token) {
      return readSession(token, options.sessionSecret, now().getTime());
    },
  };
}

export class InvalidCodeError extends Error {
  constructor() {
    super("invalid or expired code");
    this.name = "InvalidCodeError";
  }
}

export class InvalidEmailError extends Error {
  constructor() {
    super("invalid email");
    this.name = "InvalidEmailError";
  }
}

function normalizeEmail(email: string): string {
  const normalized = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    throw new InvalidEmailError();
  }
  return normalized;
}

function createUser(email: string, timezone: string): User {
  return {
    id: randomBytes(16).toString("hex"),
    email,
    timezone: resolveTimezone(timezone),
  };
}

function resolveTimezone(value: string): string {
  const timezone = value.trim() || DEFAULT_TIMEZONE;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: timezone });
    return timezone;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

function hashCode(email: string, code: string): Buffer {
  return createHash("sha256").update(`${email}:${code}`).digest();
}

function codeMatches(stored: Buffer, email: string, code: string): boolean {
  const actual = hashCode(email, code);
  return stored.length === actual.length && timingSafeEqual(stored, actual);
}

function signSession(user: User, expiresAt: number, secret: string): string {
  const payload = Buffer.from(JSON.stringify({ ...user, exp: expiresAt }), "utf8").toString("base64url");
  return `${payload}.${hmac(payload, secret)}`;
}

function readSession(token: string, secret: string, nowMs: number): User | undefined {
  const dot = token.lastIndexOf(".");
  if (dot <= 0) {
    return undefined;
  }
  const payload = token.slice(0, dot);
  const digest = token.slice(dot + 1);
  const expected = hmac(payload, secret);
  const actual = Buffer.from(digest);
  const wanted = Buffer.from(expected);
  if (actual.length !== wanted.length || !timingSafeEqual(actual, wanted)) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      id?: unknown;
      email?: unknown;
      timezone?: unknown;
      exp?: unknown;
    };
    if (
      typeof parsed.id !== "string" ||
      typeof parsed.email !== "string" ||
      typeof parsed.timezone !== "string" ||
      typeof parsed.exp !== "number" ||
      parsed.exp <= nowMs
    ) {
      return undefined;
    }
    return { id: parsed.id, email: parsed.email, timezone: parsed.timezone };
  } catch {
    return undefined;
  }
}

function hmac(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}
