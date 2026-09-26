import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const MAX_AGE_SECONDS = 24 * 60 * 60;

export class InvalidTelegramError extends Error {
  constructor() {
    super("invalid telegram payload");
    this.name = "InvalidTelegramError";
  }
}

export function telegramUserIdFromInitData(initData: string, botToken: string, nowMs: number): string {
  if (!initData || !botToken) {
    throw new InvalidTelegramError();
  }
  const params = new URLSearchParams(initData);
  const received = params.get("hash") ?? "";
  params.delete("hash");
  const dataCheck = [...params.entries()]
    .sort((left, right) => (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");
  const secret = createHmac("sha256", "WebAppData").update(botToken).digest();
  const computed = createHmac("sha256", secret).update(dataCheck).digest("hex");
  if (!sameText(computed, received)) {
    throw new InvalidTelegramError();
  }
  const authDate = Number(params.get("auth_date"));
  if (!Number.isInteger(authDate) || nowMs / 1000 - authDate > MAX_AGE_SECONDS) {
    throw new InvalidTelegramError();
  }
  try {
    const parsed = JSON.parse(params.get("user") ?? "") as { id?: unknown };
    if (typeof parsed.id === "number" && Number.isSafeInteger(parsed.id)) {
      return String(parsed.id);
    }
    if (typeof parsed.id === "string" && /^\d+$/.test(parsed.id)) {
      return parsed.id;
    }
  } catch (error) {
    if (error instanceof InvalidTelegramError) {
      throw error;
    }
  }
  throw new InvalidTelegramError();
}

export function bearerMatches(header: string | undefined, credential: string): boolean {
  if (!credential || !header?.startsWith("Bearer ")) {
    return false;
  }
  const presented = header.slice("Bearer ".length);
  return sameText(presented, credential);
}

function sameText(left: string, right: string): boolean {
  const actual = createHash("sha256").update(left).digest();
  const expected = createHash("sha256").update(right).digest();
  return timingSafeEqual(actual, expected);
}
