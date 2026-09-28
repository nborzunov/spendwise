import type { LedgerSnapshot, Month } from "@finance-tracker/domain";

export type MutationResult = { ok: true } | { ok: false; error: string };

export type MutationRequest = {
  method: string;
  body?: Record<string, unknown>;
};

const UNREACHABLE = "Could not reach the tracker.";
const FALLBACK_ERROR = "Could not save.";

export async function requestSignOut(): Promise<boolean> {
  const response = await fetch("/auth/sign-out", {
    method: "POST",
    credentials: "include",
  }).catch(() => null);
  return response?.ok === true;
}

export async function loadLedger(month?: Month): Promise<LedgerSnapshot | undefined> {
  const query = month ? `?year=${month.year}&month=${month.month}` : "";
  const response = await fetch(`/ledger${query}`, { credentials: "include" }).catch(() => null);
  if (!response?.ok) {
    return undefined;
  }
  return (await response.json()) as LedgerSnapshot;
}

export async function sendMutation(
  url: string,
  request: MutationRequest,
): Promise<MutationResult> {
  const response = await fetch(url, {
    method: request.method,
    credentials: "include",
    headers: request.body ? { "content-type": "application/json" } : undefined,
    body: request.body ? JSON.stringify(request.body) : undefined,
  }).catch(() => null);
  if (!response) {
    return { ok: false, error: UNREACHABLE };
  }
  if (!response.ok) {
    const payload = (await response.json().catch(() => ({}))) as { error?: string };
    return { ok: false, error: payload.error ?? FALLBACK_ERROR };
  }
  return { ok: true };
}
