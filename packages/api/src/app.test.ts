import { expect } from "jsr:@std/expect";

Deno.test("api answers health and can import domain", async () => {
  const domain = await import("@finance-tracker/domain");
  expect(typeof domain).toBe("object");
  const { createApp } = await import("./app.ts");
  const response = await createApp().request("/health");
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ ok: true });
  expect((await createApp().request("/__test__/inbox?email=ada@example.com")).status).toBe(404);
});
