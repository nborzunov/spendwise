import type { LedgerSnapshot, Month, User } from "@finance-tracker/domain";

export type LedgerResult = { ok: true; snapshot: LedgerSnapshot } | { ok: false; error: string };

export type LedgerClient = {
  me(telegramUserId: string): Promise<User | undefined>;
  ledger(telegramUserId: string, month?: Month): Promise<LedgerSnapshot | undefined>;
  send(
    telegramUserId: string,
    path: string,
    method: string,
    body?: Record<string, unknown>,
    idempotencyKey?: string,
  ): Promise<LedgerResult>;
};

export function createLedgerClient(options: {
  baseUrl: string;
  credential: string;
  fetchImpl?: typeof fetch;
}): LedgerClient {
  const fetchImpl = options.fetchImpl ?? fetch;

  async function request(telegramUserId: string, path: string, init?: RequestInit): Promise<Response> {
    const headers = new Headers(init?.headers);
    headers.set("authorization", `Bearer ${options.credential}`);
    headers.set("x-telegram-user-id", telegramUserId);
    if (init?.body) {
      headers.set("content-type", "application/json");
    }
    return await fetchImpl(new URL(path, options.baseUrl), { ...init, headers });
  }

  return {
    async me(telegramUserId) {
      const response = await request(telegramUserId, "/me");
      if (!response.ok) {
        return undefined;
      }
      const body = (await response.json()) as { user: User };
      return body.user;
    },
    async ledger(telegramUserId, month) {
      const query = month ? `?year=${month.year}&month=${month.month}` : "";
      const response = await request(telegramUserId, `/ledger${query}`);
      if (!response.ok) {
        return undefined;
      }
      return (await response.json()) as LedgerSnapshot;
    },
    async send(telegramUserId, path, method, body, idempotencyKey) {
      const response = await request(telegramUserId, path, {
        method,
        body: body ? JSON.stringify(body) : undefined,
        headers: idempotencyKey ? { "idempotency-key": idempotencyKey } : undefined,
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        return { ok: false, error: payload.error ?? "Could not save." };
      }
      // Commands return the changed row; the Month is reloaded so the bot shows saved books.
      const snapshot = await this.ledger(telegramUserId);
      if (!snapshot) {
        return { ok: false, error: "Could not save." };
      }
      return { ok: true, snapshot };
    },
  };
}
