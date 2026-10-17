import { expect } from "jsr:@std/expect";
import { createTestStore, resetTestDatabase, testDatabaseUrl } from "./test-store.ts";

Deno.test("TEST_DATABASE_URL is required for the Postgres test store", () => {
  expect(testDatabaseUrl().length).toBeGreaterThan(0);
  expect(testDatabaseUrl()).toMatch(/^postgres/);
});

Deno.test("a clean test store starts with no Users", async () => {
  const store = await createTestStore();
  expect(await store.loadUser("ada@example.com")).toBeUndefined();
});

Deno.test("reset clears Users saved in a prior test", async () => {
  const store = await createTestStore();
  await store.saveUser({ id: "reset-me", email: "reset@example.com", timezone: "UTC" });
  expect(await store.loadUser("reset@example.com")).toBeDefined();

  await resetTestDatabase();
  expect(await store.loadUser("reset@example.com")).toBeUndefined();
});
