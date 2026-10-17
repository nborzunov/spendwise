import { expect } from "jsr:@std/expect";
import { createTestStore } from "./test-store.ts";

Deno.test("health answers that the API is up", async () => {
  const domain = await import("@finance-tracker/domain");
  expect(typeof domain).toBe("object");
  const { createApp } = await import("./app.ts");
  const response = await createApp({ store: await createTestStore() }).request("/health");
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ ok: true });
});

Deno.test("the test inbox stays closed unless one is wired", async () => {
  const { createApp } = await import("./app.ts");
  expect(
    (await createApp({ store: await createTestStore() }).request("/__test__/inbox?email=ada@example.com"))
      .status,
  ).toBe(404);
});
