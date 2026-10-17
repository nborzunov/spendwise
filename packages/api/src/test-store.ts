import type { BooksStore } from "./books-store.ts";
import type { Database } from "./database.ts";
import { postgresStore } from "./postgres-store.ts";
// @ts-types="npm:@types/pg"
import { Pool } from "npm:pg";

const TABLES = [
  "idempotency_keys",
  "expenses",
  "investments",
  "incomes",
  "recurrent_segments",
  "month_limits",
  "month_targets",
  "openings",
  "disabled_features",
  "expense_categories",
  "investment_categories",
  "telegram_links",
  "users",
] as const;

let shared: (BooksStore & Database) | undefined;
let resetPool: Pool | undefined;
let chain: Promise<unknown> = Promise.resolve();

function exclusive<T>(run: () => Promise<T>): Promise<T> {
  const next = chain.then(run, run);
  chain = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

export function testDatabaseUrl(): string {
  const url = Deno.env.get("TEST_DATABASE_URL")?.trim();
  if (!url) {
    throw new Error(
      "TEST_DATABASE_URL is required. Start the test database (docker compose up db-test -d) and set TEST_DATABASE_URL.",
    );
  }
  return url;
}

/** Postgres-backed store with tables wiped. Safe to call at the start of each test. */
export function createTestStore(): Promise<BooksStore & Database> {
  return exclusive(async () => {
    await ensureShared();
    await truncate();
    return shared as BooksStore & Database;
  });
}

export function resetTestDatabase(): Promise<void> {
  return exclusive(async () => {
    await ensureShared();
    await truncate();
  });
}

async function truncate(): Promise<void> {
  const client = await (resetPool as Pool).connect();
  try {
    await client.query("BEGIN");
    await client.query("DROP TABLE IF EXISTS books CASCADE");
    for (const table of TABLES) {
      await client.query(`DELETE FROM ${table}`);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function ensureShared(): Promise<void> {
  if (shared && resetPool) {
    return;
  }
  const url = testDatabaseUrl();
  shared = postgresStore(url);
  resetPool = new Pool({ connectionString: url, allowExitOnIdle: true });
  await shared.loadUser("schema-warmup@invalid");
}
