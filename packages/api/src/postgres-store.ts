import type {
  Books,
  Expense,
  ExpenseCategory,
  FeatureId,
  Income,
  Investment,
  InvestmentCategory,
  MonthAmount,
  RecurrentSegment,
  User,
} from "@finance-tracker/domain";
import { emptyBooks } from "@finance-tracker/domain";
// @ts-types="npm:@types/pg"
import { Pool, type PoolClient } from "npm:pg";
import type { BooksStore } from "./books-store.ts";
import type { Database, IdempotencyRecord, Tx } from "./database.ts";

export function postgresStore(url: string): BooksStore & Database {
  const pool = new Pool({ connectionString: url, allowExitOnIdle: true });
  const ready = (async () => {
    await ensureTables(pool);
    await migrateJsonBooks(pool);
  })();

  async function db(): Promise<Pool> {
    await ready;
    return pool;
  }

  async function transaction<T>(run: (tx: Tx) => Promise<T>): Promise<T> {
    const client = await (await db()).connect();
    try {
      await client.query("BEGIN");
      const result = await run(makeTx(client));
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async function loadUser(email: string): Promise<User | undefined> {
    const result = await (await db()).query<User>(
      "SELECT id, email, timezone FROM users WHERE email = $1",
      [email],
    );
    return result.rows[0];
  }

  async function loadUserById(id: string): Promise<User | undefined> {
    const result = await (await db()).query<User>(
      "SELECT id, email, timezone FROM users WHERE id = $1",
      [id],
    );
    return result.rows[0];
  }

  async function saveUser(user: User): Promise<void> {
    await (
      await db()
    ).query(
      `INSERT INTO users (id, email, timezone) VALUES ($1, $2, $3)
       ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email, timezone = EXCLUDED.timezone`,
      [user.id, user.email, user.timezone],
    );
  }

  async function loadBooks(userId: string): Promise<Books | undefined> {
    return readBooks(await db(), userId);
  }

  async function linkTelegram(telegramUserId: string, userId: string): Promise<void> {
    await (
      await db()
    ).query(
      `INSERT INTO telegram_links (telegram_user_id, user_id) VALUES ($1, $2)
       ON CONFLICT (telegram_user_id) DO UPDATE SET user_id = EXCLUDED.user_id`,
      [telegramUserId, userId],
    );
  }

  async function userIdForTelegram(telegramUserId: string): Promise<string | undefined> {
    const result = await (
      await db()
    ).query<{ user_id: string }>("SELECT user_id FROM telegram_links WHERE telegram_user_id = $1", [
      telegramUserId,
    ]);
    return result.rows[0]?.user_id;
  }

  return {
    transaction,
    loadUser,
    loadUserById,
    saveUser,
    loadBooks,
    linkTelegram,
    userIdForTelegram,
  };
}

async function categoryExistsIn(
  client: PoolClient,
  table: "expense_categories" | "investment_categories",
  userId: string,
  categoryId: string,
): Promise<boolean> {
  const result = await client.query(
    `SELECT 1 FROM ${table} WHERE user_id = $1 AND id = $2`,
    [userId, categoryId],
  );
  return (result.rowCount ?? 0) > 0;
}

function makeTx(client: PoolClient): Tx {
  return {
    expenses: {
      async categoryExists(userId, categoryId) {
        return categoryExistsIn(client, "expense_categories", userId, categoryId);
      },
      async find(userId, id) {
        const result = await client.query<{
          id: string;
          category_id: string;
          amount: number;
          date: string;
          description: string;
        }>(
          "SELECT id, category_id, amount, date, description FROM expenses WHERE user_id = $1 AND id = $2",
          [userId, id],
        );
        const row = result.rows[0];
        return row ? expenseFromRow(row) : undefined;
      },
      async listForCategory(userId, categoryId) {
        const result = await client.query<{
          id: string;
          category_id: string;
          amount: number;
          date: string;
          description: string;
        }>(
          "SELECT id, category_id, amount, date, description FROM expenses WHERE user_id = $1 AND category_id = $2",
          [userId, categoryId],
        );
        return result.rows.map(expenseFromRow);
      },
      async insert(userId, expense) {
        await client.query(
          `INSERT INTO expenses (user_id, id, category_id, amount, date, description)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [userId, expense.id, expense.categoryId, expense.amount, expense.date, expense.description],
        );
      },
      async update(userId, expense) {
        await client.query(
          `UPDATE expenses
           SET category_id = $3, amount = $4, date = $5, description = $6
           WHERE user_id = $1 AND id = $2`,
          [userId, expense.id, expense.categoryId, expense.amount, expense.date, expense.description],
        );
      },
      async remove(userId, id) {
        await client.query("DELETE FROM expenses WHERE user_id = $1 AND id = $2", [userId, id]);
      },
    },
    incomes: {
      async find(userId, id) {
        const result = await client.query<{
          id: string;
          amount: number;
          date: string;
          description: string;
        }>("SELECT id, amount, date, description FROM incomes WHERE user_id = $1 AND id = $2", [
          userId,
          id,
        ]);
        const row = result.rows[0];
        return row ? incomeFromRow(row) : undefined;
      },
      async insert(userId, income) {
        await client.query(
          "INSERT INTO incomes (user_id, id, amount, date, description) VALUES ($1, $2, $3, $4, $5)",
          [userId, income.id, income.amount, income.date, income.description],
        );
      },
      async update(userId, income) {
        await client.query(
          `UPDATE incomes SET amount = $3, date = $4, description = $5 WHERE user_id = $1 AND id = $2`,
          [userId, income.id, income.amount, income.date, income.description],
        );
      },
      async remove(userId, id) {
        await client.query("DELETE FROM incomes WHERE user_id = $1 AND id = $2", [userId, id]);
      },
    },
    recurrent: {
      async load(userId) {
        const result = await client.query<{
          amount: number;
          description: string;
          start_year: number;
          start_month: number;
          end_year: number | null;
          end_month: number | null;
        }>(
          `SELECT amount, description, start_year, start_month, end_year, end_month
           FROM recurrent_segments WHERE user_id = $1 ORDER BY ord`,
          [userId],
        );
        return result.rows.map((row): RecurrentSegment => {
          const segment: RecurrentSegment = {
            amount: row.amount,
            description: row.description,
            start: { year: row.start_year, month: row.start_month },
          };
          if (row.end_year !== null && row.end_month !== null) {
            segment.end = { year: row.end_year, month: row.end_month };
          }
          return segment;
        });
      },
      async save(userId, segments) {
        await client.query("DELETE FROM recurrent_segments WHERE user_id = $1", [userId]);
        for (const [ord, segment] of segments.entries()) {
          await client.query(
            `INSERT INTO recurrent_segments
               (user_id, ord, amount, description, start_year, start_month, end_year, end_month)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
            [
              userId,
              ord,
              segment.amount,
              segment.description,
              segment.start.year,
              segment.start.month,
              segment.end?.year ?? null,
              segment.end?.month ?? null,
            ],
          );
        }
      },
    },
    investments: {
      async categoryExists(userId, categoryId) {
        return categoryExistsIn(client, "investment_categories", userId, categoryId);
      },
      async find(userId, id) {
        const result = await client.query<{
          id: string;
          category_id: string;
          amount: number;
          date: string;
          description: string;
        }>(
          "SELECT id, category_id, amount, date, description FROM investments WHERE user_id = $1 AND id = $2",
          [userId, id],
        );
        const row = result.rows[0];
        return row ? investmentFromRow(row) : undefined;
      },
      async listForCategory(userId, categoryId) {
        const result = await client.query<{
          id: string;
          category_id: string;
          amount: number;
          date: string;
          description: string;
        }>(
          "SELECT id, category_id, amount, date, description FROM investments WHERE user_id = $1 AND category_id = $2",
          [userId, categoryId],
        );
        return result.rows.map(investmentFromRow);
      },
      async insert(userId, investment) {
        await client.query(
          `INSERT INTO investments (user_id, id, category_id, amount, date, description)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            userId,
            investment.id,
            investment.categoryId,
            investment.amount,
            investment.date,
            investment.description,
          ],
        );
      },
      async update(userId, investment) {
        await client.query(
          `UPDATE investments
           SET category_id = $3, amount = $4, date = $5, description = $6
           WHERE user_id = $1 AND id = $2`,
          [
            userId,
            investment.id,
            investment.categoryId,
            investment.amount,
            investment.date,
            investment.description,
          ],
        );
      },
      async remove(userId, id) {
        await client.query("DELETE FROM investments WHERE user_id = $1 AND id = $2", [userId, id]);
      },
    },
    categories: {
      async listExpense(userId) {
        return await readExpenseCategories(client, userId);
      },
      async listInvestment(userId) {
        return await readInvestmentCategories(client, userId);
      },
      async upsertExpense(userId, category) {
        await client.query(
          `INSERT INTO expense_categories (user_id, id, name, default_limit, ord, archived)
           VALUES (
             $1, $2, $3, $4,
             (SELECT COUNT(*)::int FROM expense_categories WHERE user_id = $1),
             $5
           )
           ON CONFLICT (user_id, id) DO UPDATE SET
             name = EXCLUDED.name,
             default_limit = EXCLUDED.default_limit,
             archived = EXCLUDED.archived`,
          [userId, category.id, category.name, category.defaultLimit, category.archived === true],
        );
      },
      async upsertInvestment(userId, category) {
        await client.query(
          `INSERT INTO investment_categories (user_id, id, name, default_target, ord, archived)
           VALUES (
             $1, $2, $3, $4,
             (SELECT COUNT(*)::int FROM investment_categories WHERE user_id = $1),
             $5
           )
           ON CONFLICT (user_id, id) DO UPDATE SET
             name = EXCLUDED.name,
             default_target = EXCLUDED.default_target,
             archived = EXCLUDED.archived`,
          [userId, category.id, category.name, category.defaultTarget, category.archived === true],
        );
      },
      async replaceExpense(userId, categories) {
        await writeExpenseCategories(client, userId, categories);
      },
      async replaceInvestment(userId, categories) {
        await writeInvestmentCategories(client, userId, categories);
      },
      async removeExpense(userId, id) {
        await client.query("DELETE FROM expense_categories WHERE user_id = $1 AND id = $2", [
          userId,
          id,
        ]);
      },
      async removeInvestment(userId, id) {
        await client.query("DELETE FROM investment_categories WHERE user_id = $1 AND id = $2", [
          userId,
          id,
        ]);
      },
    },
    snapshot: {
      async load(userId) {
        return (await readBooks(client, userId)) ?? emptyBooks();
      },
    },
    limits: {
      async listLimits(userId) {
        return await readMonthAmounts(client, "month_limits", userId);
      },
      async listTargets(userId) {
        return await readMonthAmounts(client, "month_targets", userId);
      },
      async listLimitsForCategory(userId, categoryId) {
        return await readMonthAmounts(client, "month_limits", userId, categoryId);
      },
      async listTargetsForCategory(userId, categoryId) {
        return await readMonthAmounts(client, "month_targets", userId, categoryId);
      },
      async upsertLimit(userId, entry) {
        await client.query(
          `INSERT INTO month_limits (user_id, year, month, category_id, amount)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (user_id, year, month, category_id) DO UPDATE SET amount = EXCLUDED.amount`,
          [userId, entry.month.year, entry.month.month, entry.categoryId, entry.amount],
        );
      },
      async upsertTarget(userId, entry) {
        await client.query(
          `INSERT INTO month_targets (user_id, year, month, category_id, amount)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (user_id, year, month, category_id) DO UPDATE SET amount = EXCLUDED.amount`,
          [userId, entry.month.year, entry.month.month, entry.categoryId, entry.amount],
        );
      },
      async removeLimitsForCategory(userId, categoryId) {
        await client.query("DELETE FROM month_limits WHERE user_id = $1 AND category_id = $2", [
          userId,
          categoryId,
        ]);
      },
      async removeTargetsForCategory(userId, categoryId) {
        await client.query("DELETE FROM month_targets WHERE user_id = $1 AND category_id = $2", [
          userId,
          categoryId,
        ]);
      },
    },
    cash: {
      async saveOpening(userId, opening) {
        await client.query(
          `INSERT INTO openings (user_id, amount) VALUES ($1, $2)
           ON CONFLICT (user_id) DO UPDATE SET amount = EXCLUDED.amount`,
          [userId, opening],
        );
      },
    },
    features: {
      async loadDisabled(userId) {
        const result = await client.query<{ feature_id: FeatureId }>(
          "SELECT feature_id FROM disabled_features WHERE user_id = $1",
          [userId],
        );
        return result.rows.map((row) => row.feature_id);
      },
      async saveDisabled(userId, disabled) {
        await client.query("DELETE FROM disabled_features WHERE user_id = $1", [userId]);
        for (const featureId of disabled) {
          await client.query("INSERT INTO disabled_features (user_id, feature_id) VALUES ($1, $2)", [
            userId,
            featureId,
          ]);
        }
      },
    },
    idempotency: {
      async find(userId, key) {
        const result = await client.query<{ row_id: string | null; kind: string | null }>(
          "SELECT row_id, kind FROM idempotency_keys WHERE user_id = $1 AND key = $2",
          [userId, key],
        );
        const row = result.rows[0];
        return row ? ({ rowId: row.row_id, kind: row.kind } satisfies IdempotencyRecord) : undefined;
      },
      async save(userId, key, kind, rowId) {
        await client.query(
          `INSERT INTO idempotency_keys (user_id, key, kind, row_id) VALUES ($1, $2, $3, $4)
           ON CONFLICT (user_id, key) DO NOTHING`,
          [userId, key, kind, rowId],
        );
      },
    },
    ids: {
      async next(userId) {
        const result = await client.query<{ next_id: string }>(
          `SELECT COALESCE(MAX(id::bigint), 0) + 1 AS next_id FROM (
             SELECT id FROM expense_categories WHERE user_id = $1 AND id ~ '^[0-9]+$'
             UNION ALL
             SELECT id FROM investment_categories WHERE user_id = $1 AND id ~ '^[0-9]+$'
             UNION ALL
             SELECT id FROM expenses WHERE user_id = $1 AND id ~ '^[0-9]+$'
             UNION ALL
             SELECT id FROM investments WHERE user_id = $1 AND id ~ '^[0-9]+$'
             UNION ALL
             SELECT id FROM incomes WHERE user_id = $1 AND id ~ '^[0-9]+$'
           ) ids`,
          [userId],
        );
        return String(result.rows[0]?.next_id ?? "1");
      },
    },
  };
}

function expenseFromRow(row: {
  id: string;
  category_id: string;
  amount: number;
  date: string;
  description: string;
}): Expense {
  return {
    id: row.id,
    categoryId: row.category_id,
    amount: row.amount,
    date: row.date,
    description: row.description,
  };
}

function incomeFromRow(row: {
  id: string;
  amount: number;
  date: string;
  description: string;
}): Income {
  return {
    id: row.id,
    amount: row.amount,
    date: row.date,
    description: row.description,
  };
}

function investmentFromRow(row: {
  id: string;
  category_id: string;
  amount: number;
  date: string;
  description: string;
}): Investment {
  return {
    id: row.id,
    categoryId: row.category_id,
    amount: row.amount,
    date: row.date,
    description: row.description,
  };
}

async function ensureTables(pool: Pool): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      timezone TEXT NOT NULL
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS telegram_links (
      telegram_user_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users (id)
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS idempotency_keys (
      user_id TEXT NOT NULL REFERENCES users (id),
      key TEXT NOT NULL,
      PRIMARY KEY (user_id, key)
    )
  `);
  await pool.query("ALTER TABLE idempotency_keys ADD COLUMN IF NOT EXISTS kind TEXT");
  await pool.query("ALTER TABLE idempotency_keys ADD COLUMN IF NOT EXISTS row_id TEXT");
  await pool.query(`
    CREATE TABLE IF NOT EXISTS expense_categories (
      user_id TEXT NOT NULL REFERENCES users (id),
      id TEXT NOT NULL,
      name TEXT NOT NULL,
      default_limit DOUBLE PRECISION NOT NULL,
      PRIMARY KEY (user_id, id)
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS investment_categories (
      user_id TEXT NOT NULL REFERENCES users (id),
      id TEXT NOT NULL,
      name TEXT NOT NULL,
      default_target DOUBLE PRECISION NOT NULL,
      PRIMARY KEY (user_id, id)
    )
  `);
  // Categories are ordered by the User. Rows written before ordering existed have a NULL
  // ord and fall back to insertion order, which the next save replaces with real positions.
  await pool.query("ALTER TABLE expense_categories ADD COLUMN IF NOT EXISTS ord INT");
  await pool.query("ALTER TABLE investment_categories ADD COLUMN IF NOT EXISTS ord INT");
  await pool.query(
    "ALTER TABLE expense_categories ADD COLUMN IF NOT EXISTS archived BOOLEAN NOT NULL DEFAULT FALSE",
  );
  await pool.query(
    "ALTER TABLE investment_categories ADD COLUMN IF NOT EXISTS archived BOOLEAN NOT NULL DEFAULT FALSE",
  );
  await pool.query(`
    CREATE TABLE IF NOT EXISTS expenses (
      user_id TEXT NOT NULL,
      id TEXT NOT NULL,
      category_id TEXT NOT NULL,
      amount DOUBLE PRECISION NOT NULL,
      date TEXT NOT NULL,
      description TEXT NOT NULL,
      PRIMARY KEY (user_id, id),
      FOREIGN KEY (user_id, category_id) REFERENCES expense_categories (user_id, id)
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS investments (
      user_id TEXT NOT NULL,
      id TEXT NOT NULL,
      category_id TEXT NOT NULL,
      amount DOUBLE PRECISION NOT NULL,
      date TEXT NOT NULL,
      description TEXT NOT NULL,
      PRIMARY KEY (user_id, id),
      FOREIGN KEY (user_id, category_id) REFERENCES investment_categories (user_id, id)
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS incomes (
      user_id TEXT NOT NULL,
      id TEXT NOT NULL,
      amount DOUBLE PRECISION NOT NULL,
      date TEXT NOT NULL,
      description TEXT NOT NULL,
      PRIMARY KEY (user_id, id)
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS recurrent_segments (
      user_id TEXT NOT NULL REFERENCES users (id),
      ord INT NOT NULL,
      amount DOUBLE PRECISION NOT NULL,
      description TEXT NOT NULL,
      start_year INT NOT NULL,
      start_month INT NOT NULL,
      end_year INT,
      end_month INT,
      PRIMARY KEY (user_id, ord)
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS month_limits (
      user_id TEXT NOT NULL,
      year INT NOT NULL,
      month INT NOT NULL,
      category_id TEXT NOT NULL,
      amount DOUBLE PRECISION NOT NULL,
      PRIMARY KEY (user_id, year, month, category_id),
      FOREIGN KEY (user_id, category_id) REFERENCES expense_categories (user_id, id)
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS month_targets (
      user_id TEXT NOT NULL,
      year INT NOT NULL,
      month INT NOT NULL,
      category_id TEXT NOT NULL,
      amount DOUBLE PRECISION NOT NULL,
      PRIMARY KEY (user_id, year, month, category_id),
      FOREIGN KEY (user_id, category_id) REFERENCES investment_categories (user_id, id)
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS openings (
      user_id TEXT PRIMARY KEY REFERENCES users (id),
      amount DOUBLE PRECISION NOT NULL
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS disabled_features (
      user_id TEXT NOT NULL REFERENCES users (id),
      feature_id TEXT NOT NULL,
      PRIMARY KEY (user_id, feature_id)
    )
  `);
}

async function migrateJsonBooks(pool: Pool): Promise<void> {
  const existing = await pool.query<{ name: string | null }>(
    "SELECT to_regclass('public.books') AS name",
  );
  if (!existing.rows[0]?.name) {
    return;
  }
  const blobs = await pool.query<{ user_id: string; state: Books }>(
    "SELECT user_id, state FROM books",
  );
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const row of blobs.rows) {
      await writeBooks(client, row.user_id, row.state);
    }
    await client.query("DROP TABLE books");
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function writeBooks(client: PoolClient, userId: string, books: Books): Promise<void> {
  await client.query("DELETE FROM expenses WHERE user_id = $1", [userId]);
  await client.query("DELETE FROM investments WHERE user_id = $1", [userId]);
  await client.query("DELETE FROM incomes WHERE user_id = $1", [userId]);
  await client.query("DELETE FROM month_limits WHERE user_id = $1", [userId]);
  await client.query("DELETE FROM month_targets WHERE user_id = $1", [userId]);
  await client.query("DELETE FROM recurrent_segments WHERE user_id = $1", [userId]);
  await client.query("DELETE FROM openings WHERE user_id = $1", [userId]);
  await client.query("DELETE FROM disabled_features WHERE user_id = $1", [userId]);
  await client.query("DELETE FROM expense_categories WHERE user_id = $1", [userId]);
  await client.query("DELETE FROM investment_categories WHERE user_id = $1", [userId]);

  for (const [ord, category] of books.categories.entries()) {
    await client.query(
      `INSERT INTO expense_categories (user_id, id, name, default_limit, ord, archived)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [userId, category.id, category.name, category.defaultLimit, ord, category.archived === true],
    );
  }
  for (const [ord, category] of books.investmentCategories.entries()) {
    await client.query(
      `INSERT INTO investment_categories (user_id, id, name, default_target, ord, archived)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [userId, category.id, category.name, category.defaultTarget, ord, category.archived === true],
    );
  }
  for (const expense of books.expenses) {
    await client.query(
      `INSERT INTO expenses (user_id, id, category_id, amount, date, description)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [userId, expense.id, expense.categoryId, expense.amount, expense.date, expense.description],
    );
  }
  for (const investment of books.investments) {
    await client.query(
      `INSERT INTO investments (user_id, id, category_id, amount, date, description)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        userId,
        investment.id,
        investment.categoryId,
        investment.amount,
        investment.date,
        investment.description,
      ],
    );
  }
  for (const income of books.incomes) {
    await client.query(
      "INSERT INTO incomes (user_id, id, amount, date, description) VALUES ($1, $2, $3, $4, $5)",
      [userId, income.id, income.amount, income.date, income.description],
    );
  }
  for (const [ord, segment] of books.recurrent.entries()) {
    await client.query(
      `INSERT INTO recurrent_segments
         (user_id, ord, amount, description, start_year, start_month, end_year, end_month)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        userId,
        ord,
        segment.amount,
        segment.description,
        segment.start.year,
        segment.start.month,
        segment.end?.year ?? null,
        segment.end?.month ?? null,
      ],
    );
  }
  for (const limit of books.limits) {
    await client.query(
      `INSERT INTO month_limits (user_id, year, month, category_id, amount)
       VALUES ($1, $2, $3, $4, $5)`,
      [userId, limit.month.year, limit.month.month, limit.categoryId, limit.amount],
    );
  }
  for (const target of books.targets) {
    await client.query(
      `INSERT INTO month_targets (user_id, year, month, category_id, amount)
       VALUES ($1, $2, $3, $4, $5)`,
      [userId, target.month.year, target.month.month, target.categoryId, target.amount],
    );
  }
  if (books.opening !== undefined) {
    await client.query("INSERT INTO openings (user_id, amount) VALUES ($1, $2)", [
      userId,
      books.opening,
    ]);
  }
  for (const featureId of books.disabledFeatures) {
    await client.query("INSERT INTO disabled_features (user_id, feature_id) VALUES ($1, $2)", [
      userId,
      featureId,
    ]);
  }
}

async function writeExpenseCategories(
  client: PoolClient,
  userId: string,
  categories: ExpenseCategory[],
): Promise<void> {
  const ids = categories.map((category) => category.id);
  for (const [ord, category] of categories.entries()) {
    await client.query(
      `INSERT INTO expense_categories (user_id, id, name, default_limit, ord, archived)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (user_id, id) DO UPDATE SET
         name = EXCLUDED.name,
         default_limit = EXCLUDED.default_limit,
         ord = EXCLUDED.ord,
         archived = EXCLUDED.archived`,
      [userId, category.id, category.name, category.defaultLimit, ord, category.archived === true],
    );
  }
  if (ids.length === 0) {
    await client.query("DELETE FROM expense_categories WHERE user_id = $1", [userId]);
  } else {
    await client.query(
      "DELETE FROM expense_categories WHERE user_id = $1 AND NOT (id = ANY($2::text[]))",
      [userId, ids],
    );
  }
}

async function writeInvestmentCategories(
  client: PoolClient,
  userId: string,
  categories: InvestmentCategory[],
): Promise<void> {
  const ids = categories.map((category) => category.id);
  for (const [ord, category] of categories.entries()) {
    await client.query(
      `INSERT INTO investment_categories (user_id, id, name, default_target, ord, archived)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (user_id, id) DO UPDATE SET
         name = EXCLUDED.name,
         default_target = EXCLUDED.default_target,
         ord = EXCLUDED.ord,
         archived = EXCLUDED.archived`,
      [userId, category.id, category.name, category.defaultTarget, ord, category.archived === true],
    );
  }
  if (ids.length === 0) {
    await client.query("DELETE FROM investment_categories WHERE user_id = $1", [userId]);
  } else {
    await client.query(
      "DELETE FROM investment_categories WHERE user_id = $1 AND NOT (id = ANY($2::text[]))",
      [userId, ids],
    );
  }
}

async function readMonthAmounts(
  client: PoolClient,
  table: "month_limits" | "month_targets",
  userId: string,
  categoryId?: string,
): Promise<MonthAmount[]> {
  const result = categoryId
    ? await client.query<{
        year: number;
        month: number;
        category_id: string;
        amount: number;
      }>(
        `SELECT year, month, category_id, amount FROM ${table}
         WHERE user_id = $1 AND category_id = $2
         ORDER BY year, month, category_id`,
        [userId, categoryId],
      )
    : await client.query<{
        year: number;
        month: number;
        category_id: string;
        amount: number;
      }>(
        `SELECT year, month, category_id, amount FROM ${table}
         WHERE user_id = $1
         ORDER BY year, month, category_id`,
        [userId],
      );
  return result.rows.map((row) => ({
    month: { year: row.year, month: row.month },
    categoryId: row.category_id,
    amount: row.amount,
  }));
}

async function readExpenseCategories(client: PoolClient, userId: string): Promise<ExpenseCategory[]> {
  const categories = await client.query<{
    id: string;
    name: string;
    default_limit: number;
    archived: boolean;
  }>(
    `SELECT id, name, default_limit, archived FROM expense_categories WHERE user_id = $1
     ORDER BY ord NULLS LAST, length(id), id`,
    [userId],
  );
  return categories.rows.map((row) => ({
    id: row.id,
    name: row.name,
    defaultLimit: row.default_limit,
    archived: row.archived === true,
  }));
}

async function readInvestmentCategories(
  client: PoolClient,
  userId: string,
): Promise<InvestmentCategory[]> {
  const investmentCategories = await client.query<{
    id: string;
    name: string;
    default_target: number;
    archived: boolean;
  }>(
    `SELECT id, name, default_target, archived FROM investment_categories WHERE user_id = $1
     ORDER BY ord NULLS LAST, length(id), id`,
    [userId],
  );
  return investmentCategories.rows.map((row) => ({
    id: row.id,
    name: row.name,
    defaultTarget: row.default_target,
    archived: row.archived === true,
  }));
}

type Queryable = Pick<Pool, "query">;

async function readBooks(pool: Queryable, userId: string): Promise<Books | undefined> {
  const categories = await pool.query<{
    id: string;
    name: string;
    default_limit: number;
    archived: boolean;
  }>(
    `SELECT id, name, default_limit, archived FROM expense_categories WHERE user_id = $1
     ORDER BY ord NULLS LAST, length(id), id`,
    [userId],
  );
  const investmentCategories = await pool.query<{
    id: string;
    name: string;
    default_target: number;
    archived: boolean;
  }>(
    `SELECT id, name, default_target, archived FROM investment_categories WHERE user_id = $1
     ORDER BY ord NULLS LAST, length(id), id`,
    [userId],
  );
  const expenses = await pool.query<{
    id: string;
    category_id: string;
    amount: number;
    date: string;
    description: string;
  }>("SELECT id, category_id, amount, date, description FROM expenses WHERE user_id = $1", [userId]);
  const investments = await pool.query<{
    id: string;
    category_id: string;
    amount: number;
    date: string;
    description: string;
  }>(
    "SELECT id, category_id, amount, date, description FROM investments WHERE user_id = $1",
    [userId],
  );
  const incomes = await pool.query<{
    id: string;
    amount: number;
    date: string;
    description: string;
  }>("SELECT id, amount, date, description FROM incomes WHERE user_id = $1", [userId]);
  const recurrent = await pool.query<{
    amount: number;
    description: string;
    start_year: number;
    start_month: number;
    end_year: number | null;
    end_month: number | null;
  }>(
    `SELECT amount, description, start_year, start_month, end_year, end_month
     FROM recurrent_segments WHERE user_id = $1 ORDER BY ord`,
    [userId],
  );
  const limits = await pool.query<{
    year: number;
    month: number;
    category_id: string;
    amount: number;
  }>(
    `SELECT year, month, category_id, amount FROM month_limits WHERE user_id = $1
     ORDER BY year, month, category_id`,
    [userId],
  );
  const targets = await pool.query<{
    year: number;
    month: number;
    category_id: string;
    amount: number;
  }>(
    `SELECT year, month, category_id, amount FROM month_targets WHERE user_id = $1
     ORDER BY year, month, category_id`,
    [userId],
  );
  const opening = await pool.query<{ amount: number }>(
    "SELECT amount FROM openings WHERE user_id = $1",
    [userId],
  );
  const disabled = await pool.query<{ feature_id: FeatureId }>(
    "SELECT feature_id FROM disabled_features WHERE user_id = $1",
    [userId],
  );

  const books: Books = {
    categories: categories.rows.map((row) => ({
      id: row.id,
      name: row.name,
      defaultLimit: row.default_limit,
      archived: row.archived === true,
    })),
    investmentCategories: investmentCategories.rows.map((row) => ({
      id: row.id,
      name: row.name,
      defaultTarget: row.default_target,
      archived: row.archived === true,
    })),
    expenses: expenses.rows.map((row) => ({
      id: row.id,
      categoryId: row.category_id,
      amount: row.amount,
      date: row.date,
      description: row.description,
    })),
    investments: investments.rows.map((row) => ({
      id: row.id,
      categoryId: row.category_id,
      amount: row.amount,
      date: row.date,
      description: row.description,
    })),
    incomes: incomes.rows.map((row) => ({
      id: row.id,
      amount: row.amount,
      date: row.date,
      description: row.description,
    })),
    recurrent: recurrent.rows.map((row) => ({
      amount: row.amount,
      description: row.description,
      start: { year: row.start_year, month: row.start_month },
      end:
        row.end_year === null || row.end_month === null
          ? undefined
          : { year: row.end_year, month: row.end_month },
    })),
    limits: limits.rows.map((row) => ({
      month: { year: row.year, month: row.month },
      categoryId: row.category_id,
      amount: row.amount,
    })),
    targets: targets.rows.map((row) => ({
      month: { year: row.year, month: row.month },
      categoryId: row.category_id,
      amount: row.amount,
    })),
    opening: opening.rows[0]?.amount,
    disabledFeatures: disabled.rows.map((row) => row.feature_id),
  };

  if (
    books.categories.length === 0 &&
    books.investmentCategories.length === 0 &&
    books.expenses.length === 0 &&
    books.investments.length === 0 &&
    books.incomes.length === 0 &&
    books.recurrent.length === 0 &&
    books.limits.length === 0 &&
    books.targets.length === 0 &&
    books.opening === undefined &&
    books.disabledFeatures.length === 0
  ) {
    return undefined;
  }
  return books;
}
