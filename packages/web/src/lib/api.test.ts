import { afterEach, describe, expect, it, vi } from "vitest";
import { loadMonthView, requestSignOut, sendMutation } from "./api";

afterEach(() => {
  vi.restoreAllMocks();
});

function mockFetch(impl: (url: string, init?: RequestInit) => Promise<Response> | Response) {
  const spy = vi.fn((url: string, init?: RequestInit) => Promise.resolve().then(() => impl(url, init)));
  vi.stubGlobal("fetch", spy);
  return spy;
}

describe("requestSignOut", () => {
  it("posts to the sign-out route with the session cookie", async () => {
    const spy = mockFetch(() => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    expect(await requestSignOut()).toBe(true);
    expect(spy).toHaveBeenCalledWith("/auth/sign-out", {
      method: "POST",
      credentials: "include",
    });
  });

  it("returns false when the tracker refuses or cannot be reached", async () => {
    mockFetch(() => new Response(null, { status: 500 }));
    expect(await requestSignOut()).toBe(false);
    mockFetch(() => Promise.reject(new Error("offline")));
    expect(await requestSignOut()).toBe(false);
  });
});

describe("loadMonthView", () => {
  it("loads entity GETs and summary for the Month", async () => {
    const month = { year: 2026, month: 9 };
    const spy = mockFetch((url) => {
      if (url.includes("/summary")) {
        return new Response(
          JSON.stringify({
            month,
            opening: 0,
            remainder: 0,
            closing: 0,
            canSetOpening: true,
            openingSet: false,
            limits: [],
            targets: [],
          }),
          { status: 200 },
        );
      }
      if (url.includes("/expense-categories")) {
        return new Response(JSON.stringify({ categories: [] }), { status: 200 });
      }
      if (url.includes("/investment-categories")) {
        return new Response(JSON.stringify({ categories: [] }), { status: 200 });
      }
      if (url.includes("/expenses")) {
        return new Response(JSON.stringify({ expenses: [] }), { status: 200 });
      }
      if (url.includes("/investments")) {
        return new Response(JSON.stringify({ investments: [] }), { status: 200 });
      }
      if (url.includes("/incomes")) {
        return new Response(JSON.stringify({ incomes: [] }), { status: 200 });
      }
      if (url.includes("/features")) {
        return new Response(JSON.stringify({ features: [] }), { status: 200 });
      }
      if (url.includes("/recurrent-income")) {
        return new Response(JSON.stringify({ recurrentIncome: null }), { status: 200 });
      }
      return new Response("nope", { status: 404 });
    });
    const result = await loadMonthView(month);
    expect(result?.month).toEqual(month);
    expect(spy).toHaveBeenCalledWith("/months/2026/9/summary", { credentials: "include" });
    expect(spy).not.toHaveBeenCalledWith("/ledger", expect.anything());
  });

  it("returns undefined when a required response is not ok", async () => {
    mockFetch(() => new Response("nope", { status: 401 }));
    expect(await loadMonthView({ year: 2026, month: 9 })).toBeUndefined();
  });

  it("returns undefined when the network is unreachable", async () => {
    mockFetch(() => Promise.reject(new Error("offline")));
    expect(await loadMonthView({ year: 2026, month: 9 })).toBeUndefined();
  });
});

describe("sendMutation", () => {
  it("sends JSON with credentials and reports success on 2xx", async () => {
    const spy = mockFetch(() => new Response("{}", { status: 200 }));
    const result = await sendMutation("/expenses", { method: "POST", body: { amount: 5 } });
    expect(result).toEqual({ ok: true, body: {} });
    expect(spy).toHaveBeenCalledWith("/expenses", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ amount: 5 }),
    });
  });

  it("omits the JSON header and body when there is no body", async () => {
    const spy = mockFetch(() => new Response("{}", { status: 200 }));
    await sendMutation("/recurrent-income", { method: "DELETE" });
    expect(spy).toHaveBeenCalledWith("/recurrent-income", {
      method: "DELETE",
      credentials: "include",
      headers: undefined,
      body: undefined,
    });
  });

  it("surfaces the server error message on a non-ok response", async () => {
    mockFetch(() => new Response(JSON.stringify({ error: "That Category is gone." }), { status: 400 }));
    const result = await sendMutation("/expenses", { method: "POST", body: {} });
    expect(result).toEqual({ ok: false, error: "That Category is gone." });
  });

  it("falls back to a generic message when the error body is unparseable", async () => {
    mockFetch(() => new Response("<html>", { status: 500 }));
    const result = await sendMutation("/expenses", { method: "POST", body: {} });
    expect(result).toEqual({ ok: false, error: "Could not save." });
  });

  it("reports unreachable when the network fails", async () => {
    mockFetch(() => Promise.reject(new Error("offline")));
    const result = await sendMutation("/expenses", { method: "POST", body: {} });
    expect(result).toEqual({ ok: false, error: "Could not reach the tracker." });
  });
});
