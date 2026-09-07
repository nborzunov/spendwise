import { randomBytes } from "node:crypto";
import { expect, test } from "vitest";
import { postgresStore } from "./books-store";

const url = process.env.TEST_DATABASE_URL;

test.skipIf(!url)("postgres store round-trips a User and books", async () => {
  const store = postgresStore(url as string);
  const user = {
    id: randomBytes(16).toString("hex"),
    email: `ada-${randomBytes(8).toString("hex")}@example.com`,
    timezone: "Europe/Berlin",
  };
  await store.saveUser(user);
  expect(await store.loadUser(user.email)).toEqual(user);

  const books = {
    categories: [{ id: "1", name: "Groceries", defaultLimit: 400 }],
    investmentCategories: [],
    expenses: [
      {
        id: "2",
        categoryId: "1",
        amount: 12,
        date: "2026-09-04",
        description: "lidl",
      },
    ],
    investments: [],
    incomes: [],
    recurrent: [],
    limits: [],
    targets: [],
    disabledFeatures: [],
  };
  await store.saveBooks(user.id, books);
  expect(await store.loadBooks(user.id)).toEqual(books);
});
