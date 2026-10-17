import { randomBytes } from "node:crypto";
import { expect } from "jsr:@std/expect";
import type { FeatureId } from "@finance-tracker/domain";
// @ts-types="npm:@types/pg"
import { Pool } from "npm:pg";
import { postgresStore } from "./postgres-store.ts";
import { createTestStore, resetTestDatabase, testDatabaseUrl } from "./test-store.ts";
import { seedBooks } from "./seed-books.ts";

Deno.test("a User's email and timezone come back as saved", async () => {
    const store = await createTestStore();
    const user = {
      id: randomBytes(16).toString("hex"),
      email: `ada-${randomBytes(8).toString("hex")}@example.com`,
      timezone: "Europe/Berlin",
    };
    await store.saveUser(user);
    expect(await store.loadUser(user.email)).toEqual(user);
});

Deno.test("Categories, Transactions, Limits, Targets, Opening, and disabled Features come back unchanged", async () => {
    const store = await createTestStore();
    const user = {
      id: randomBytes(16).toString("hex"),
      email: `ada-${randomBytes(8).toString("hex")}@example.com`,
      timezone: "Europe/Berlin",
    };
    await store.saveUser(user);

    const books = {
      categories: [{ id: "1", name: "Groceries", defaultLimit: 400, archived: false }],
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
      recurrent: [
        {
          amount: 3000,
          description: "salary",
          start: { year: 2026, month: 1 },
        },
      ],
      limits: [{ month: { year: 2026, month: 9 }, categoryId: "1", amount: 350 }],
      targets: [],
      opening: 1200,
      disabledFeatures: ["cash"] as FeatureId[],
    };
    await seedBooks(store, user.id, books);
    expect(await store.loadBooks(user.id)).toEqual(books);
});

Deno.test("an older JSON books blob migrates into rows", async () => {
  await resetTestDatabase();
  const pool = new Pool({ connectionString: testDatabaseUrl() });
  const user = {
    id: randomBytes(16).toString("hex"),
    email: `ada-${randomBytes(8).toString("hex")}@example.com`,
    timezone: "UTC",
  };
  const books = {
    categories: [{ id: "1", name: "Groceries", defaultLimit: 400, archived: false }],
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
  try {
    await pool.query(`INSERT INTO users (id, email, timezone) VALUES ($1, $2, $3)`, [
      user.id,
      user.email,
      user.timezone,
    ]);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS books (
        user_id TEXT PRIMARY KEY REFERENCES users (id),
        state JSONB NOT NULL
      )
    `);
    await pool.query("INSERT INTO books (user_id, state) VALUES ($1, $2::jsonb)", [
      user.id,
      JSON.stringify(books),
    ]);
  } finally {
    await pool.end();
  }

  // Fresh store instance so migrateJsonBooks runs against the blob.
  const store = postgresStore(testDatabaseUrl());
  expect(await store.loadBooks(user.id)).toEqual(books);

  const check = new Pool({ connectionString: testDatabaseUrl() });
  try {
    const expenses = await check.query<{ amount: number; description: string }>(
      "SELECT amount, description FROM expenses WHERE user_id = $1 AND id = $2",
      [user.id, "2"],
    );
    expect(expenses.rows).toEqual([{ amount: 12, description: "lidl" }]);
    const blobs = await check.query("SELECT to_regclass('public.books') AS name");
    expect(blobs.rows[0]?.name).toBeNull();
  } finally {
    await check.end();
  }
});

Deno.test("Category order survives a save", async () => {
    const store = await createTestStore();
    const user = {
      id: randomBytes(16).toString("hex"),
      email: `ada-${randomBytes(8).toString("hex")}@example.com`,
      timezone: "UTC",
    };
    await store.saveUser(user);
    const books = {
      categories: [
        { id: "3", name: "Travel", defaultLimit: 0, archived: false },
        { id: "1", name: "Groceries", defaultLimit: 400, archived: false },
        { id: "2", name: "Rent", defaultLimit: 900, archived: false },
      ],
      investmentCategories: [
        { id: "5", name: "Crypto", defaultTarget: 100, archived: false },
        { id: "4", name: "ETFs", defaultTarget: 200, archived: false },
      ],
      expenses: [],
      investments: [],
      incomes: [],
      recurrent: [],
      limits: [],
      targets: [],
      disabledFeatures: [],
    };
    await seedBooks(store, user.id, books);

    const reloaded = await store.loadBooks(user.id);
    expect(reloaded?.categories.map((category) => category.name)).toEqual([
      "Travel",
      "Groceries",
      "Rent",
    ]);
    expect(reloaded?.investmentCategories.map((category) => category.name)).toEqual([
      "Crypto",
      "ETFs",
    ]);
});

Deno.test("an archived Category survives a save", async () => {
    const store = await createTestStore();
    const user = {
      id: randomBytes(16).toString("hex"),
      email: `ada-${randomBytes(8).toString("hex")}@example.com`,
      timezone: "UTC",
    };
    await store.saveUser(user);
    await seedBooks(store, user.id, {
      categories: [
        { id: "1", name: "Gym", defaultLimit: 50, archived: true },
        { id: "2", name: "Groceries", defaultLimit: 400, archived: false },
      ],
      investmentCategories: [],
      expenses: [],
      investments: [],
      incomes: [],
      recurrent: [],
      limits: [],
      targets: [],
      disabledFeatures: [],
    });

    expect(await store.loadBooks(user.id)).toMatchObject({
      categories: [
        { id: "1", name: "Gym", archived: true },
        { id: "2", name: "Groceries", archived: false },
      ],
    });
});

Deno.test("Categories written before ordering come back in insertion order", async () => {
    const store = await createTestStore();
    const user = {
      id: randomBytes(16).toString("hex"),
      email: `ada-${randomBytes(8).toString("hex")}@example.com`,
      timezone: "UTC",
    };
    await store.saveUser(user);

    const pool = new Pool({ connectionString: testDatabaseUrl() });
    try {
      for (const [id, name] of [
        ["10", "Travel"],
        ["2", "Rent"],
        ["1", "Groceries"],
      ]) {
        await pool.query(
          "INSERT INTO expense_categories (user_id, id, name, default_limit) VALUES ($1, $2, $3, 0)",
          [user.id, id, name],
        );
      }
    } finally {
      await pool.end();
    }

    const reloaded = await store.loadBooks(user.id);
    expect(reloaded?.categories.map((category) => category.name)).toEqual([
      "Groceries",
      "Rent",
      "Travel",
    ]);
});

Deno.test("an Expense stays its own stored row", async () => {
    const store = await createTestStore();
    const user = {
      id: randomBytes(16).toString("hex"),
      email: `ada-${randomBytes(8).toString("hex")}@example.com`,
      timezone: "UTC",
    };
    await store.saveUser(user);
    await seedBooks(store, user.id, {
      categories: [{ id: "1", name: "Groceries", defaultLimit: 400, archived: false }],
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
    });

    const pool = new Pool({ connectionString: testDatabaseUrl() });
    try {
      const expenses = await pool.query<{ amount: number; description: string }>(
        "SELECT amount, description FROM expenses WHERE user_id = $1 AND id = $2",
        [user.id, "2"],
      );
      expect(expenses.rows).toEqual([{ amount: 12, description: "lidl" }]);
      const blobs = await pool.query("SELECT to_regclass('public.books') AS name");
      expect(blobs.rows[0]?.name).toBeNull();
    } finally {
      await pool.end();
    }
});

Deno.test("inserting an Expense through a transaction shows in loadBooks without rewriting other tables", async () => {
    const store = await createTestStore();
    const user = {
      id: randomBytes(16).toString("hex"),
      email: `ada-${randomBytes(8).toString("hex")}@example.com`,
      timezone: "UTC",
    };
    await store.saveUser(user);
    await seedBooks(store, user.id, {
      categories: [{ id: "1", name: "Groceries", defaultLimit: 400, archived: false }],
      investmentCategories: [],
      expenses: [],
      investments: [],
      incomes: [],
      recurrent: [
        {
          amount: 3000,
          description: "salary",
          start: { year: 2026, month: 1 },
        },
      ],
      limits: [{ month: { year: 2026, month: 9 }, categoryId: "1", amount: 350 }],
      targets: [],
      opening: 1200,
      disabledFeatures: ["cash"] as FeatureId[],
    });

    const expense = await store.transaction(async (tx) => {
      const id = await tx.ids.next(user.id);
      const row = {
        id,
        categoryId: "1",
        amount: 12,
        date: "2026-09-04",
        description: "lidl",
      };
      await tx.expenses.insert(user.id, row);
      return row;
    });

    const loaded = await store.loadBooks(user.id);
    expect(loaded?.expenses).toEqual([expense]);
    expect(loaded?.recurrent).toEqual([
      {
        amount: 3000,
        description: "salary",
        start: { year: 2026, month: 1 },
      },
    ]);
    expect(loaded?.limits).toEqual([
      { month: { year: 2026, month: 9 }, categoryId: "1", amount: 350 },
    ]);
    expect(loaded?.opening).toBe(1200);
    expect(loaded?.disabledFeatures).toEqual(["cash"]);
});

Deno.test("upserting a Category then inserting an Expense shows both in loadBooks", async () => {
    const store = await createTestStore();
    const user = {
      id: randomBytes(16).toString("hex"),
      email: `ada-${randomBytes(8).toString("hex")}@example.com`,
      timezone: "UTC",
    };
    await store.saveUser(user);

    await store.transaction(async (tx) => {
      await tx.categories.upsertExpense(user.id, {
        id: "1",
        name: "Groceries",
        defaultLimit: 400,
        archived: false,
      });
      await tx.expenses.insert(user.id, {
        id: "2",
        categoryId: "1",
        amount: 12,
        date: "2026-09-04",
        description: "lidl",
      });
    });

    expect(await store.loadBooks(user.id)).toMatchObject({
      categories: [{ id: "1", name: "Groceries", defaultLimit: 400, archived: false }],
      expenses: [
        {
          id: "2",
          categoryId: "1",
          amount: 12,
          date: "2026-09-04",
          description: "lidl",
        },
      ],
    });
});

Deno.test("idempotency save with a row id is found again", async () => {
    const store = await createTestStore();
    const user = {
      id: randomBytes(16).toString("hex"),
      email: `ada-${randomBytes(8).toString("hex")}@example.com`,
      timezone: "UTC",
    };
    await store.saveUser(user);

    await store.transaction(async (tx) => {
      await tx.idempotency.save(user.id, "key-1", "expense", "42");
    });

    const found = await store.transaction(async (tx) =>
      tx.idempotency.find(user.id, "key-1"),
    );
    expect(found).toEqual({ rowId: "42", kind: "expense" });
});
