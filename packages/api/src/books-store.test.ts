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
    disabledFeatures: ["cash"],
  };
  await store.saveBooks(user.id, books);
  expect(await store.loadBooks(user.id)).toEqual(books);
});

test.skipIf(!url)("postgres store migrates a JSON books blob into rows", async () => {
  const { Pool } = await import("pg");
  const pool = new Pool({ connectionString: url });
  const user = {
    id: randomBytes(16).toString("hex"),
    email: `ada-${randomBytes(8).toString("hex")}@example.com`,
    timezone: "UTC",
  };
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
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        timezone TEXT NOT NULL
      )
    `);
    await pool.query(
      `INSERT INTO users (id, email, timezone) VALUES ($1, $2, $3)`,
      [user.id, user.email, user.timezone],
    );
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

  const store = postgresStore(url as string);
  expect(await store.loadBooks(user.id)).toEqual(books);

  const check = new Pool({ connectionString: url });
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

test.skipIf(!url)("postgres store keeps an Expense as its own row", async () => {
  const { Pool } = await import("pg");
  const store = postgresStore(url as string);
  const user = {
    id: randomBytes(16).toString("hex"),
    email: `ada-${randomBytes(8).toString("hex")}@example.com`,
    timezone: "UTC",
  };
  await store.saveUser(user);
  await store.saveBooks(user.id, {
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
  });

  const pool = new Pool({ connectionString: url });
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

test.skipIf(!url)("postgres store reclassifies a Crypto Expense Category as Investment", async () => {
  const seed = postgresStore(url as string);
  const user = {
    id: randomBytes(16).toString("hex"),
    email: `ada-${randomBytes(8).toString("hex")}@example.com`,
    timezone: "UTC",
  };
  await seed.saveUser(user);
  await seed.saveBooks(user.id, {
    categories: [{ id: "1", name: "Crypto", defaultLimit: 500 }],
    investmentCategories: [{ id: "3", name: "ETFs", defaultTarget: 1500 }],
    expenses: [
      {
        id: "2",
        categoryId: "1",
        amount: 150,
        date: "2026-05-13",
        description: "btc",
      },
    ],
    investments: [],
    incomes: [],
    recurrent: [],
    limits: [{ month: { year: 2026, month: 5 }, categoryId: "1", amount: 500 }],
    targets: [],
    disabledFeatures: [],
  });

  const store = postgresStore(url as string);
  const books = await store.loadBooks(user.id);
  expect(books?.categories).toEqual([]);
  expect(books?.investmentCategories).toHaveLength(2);
  expect(books?.investmentCategories).toEqual(
    expect.arrayContaining([
      { id: "3", name: "ETFs", defaultTarget: 1500 },
      { id: "1", name: "Crypto", defaultTarget: 500 },
    ]),
  );
  expect(books?.expenses).toEqual([]);
  expect(books?.investments).toEqual([
    {
      id: "2",
      categoryId: "1",
      amount: 150,
      date: "2026-05-13",
      description: "btc",
    },
  ]);
  expect(books?.limits).toEqual([]);
  expect(books?.targets).toEqual([
    { month: { year: 2026, month: 5 }, categoryId: "1", amount: 500 },
  ]);
});
