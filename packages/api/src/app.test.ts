import { expect, test } from "vitest";

test("api answers health and can import domain", async () => {
  await expect(import("@finance-tracker/domain")).resolves.toBeTypeOf("object");
  const { createApp } = await import("./app");
  const response = await createApp().request("/health");
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ ok: true });
});
