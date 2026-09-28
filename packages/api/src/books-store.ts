import type { Books, FeatureId, User } from "@finance-tracker/domain";
// @ts-types="npm:@types/pg"
import { Pool, type PoolClient } from "npm:pg";

export type BooksStore = {
  loadUser(email: string): Promise<User | undefined>;
  loadUserById(id: string): Promise<User | undefined>;
  saveUser(user: User): Promise<void>;
  loadBooks(userId: string): Promise<Books | undefined>;
  saveBooks(userId: string, books: Books): Promise<void>;
  linkTelegram(telegramUserId: string, userId: string): Promise<void>;
  userIdForTelegram(telegramUserId: string): Promise<string | undefined>;
};

export function memoryStore(): BooksStore {
  const users = new Map<string, User>();
  const usersById = new Map<string, User>();
  const books = new Map<string, Books>();
  const telegramLinks = new Map<string, string>();
  return {
    async loadUser(email) {
      const user = users.get(email);
      return user ? { ...user } : undefined;
    },
    async loadUserById(id) {
      const user = usersById.get(id);
      return user ? { ...user } : undefined;
    },
    async saveUser(user) {
      users.set(user.email, { ...user });
      usersById.set(user.id, { ...user });
    },
    async loadBooks(userId) {
      const stored = books.get(userId);
      return stored ? structuredClone(stored) : undefined;
    },
    async saveBooks(userId, state) {
      books.set(userId, structuredClone(state));
    },
    async linkTelegram(telegramUserId, userId) {
      telegramLinks.set(telegramUserId, userId);
    },
    async userIdForTelegram(telegramUserId) {
      return telegramLinks.get(telegramUserId);
    },
  };
}

export function postgresStore(url: string): BooksStore {
  const pool = new Pool({ connectionString: url, allowExitOnIdle: true });
  const ready = (async () => {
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
    await migrateJsonBooks(pool);
  })();

  async function db() {
    await ready;
    return pool;
  }

  return {
    async loadUser(email) {
      const result = await (await db()).query<User>(
        "SELECT id, email, timezone FROM users WHERE email = $1",
        [email],
      );
      return result.rows[0];
    },
    async loadUserById(id) {
      const result = await (await db()).query<User>(
        "SELECT id, email, timezone FROM users WHERE id = $1",
        [id],
      );
      return result.rows[0];
    },
    async saveUser(user) {
      await (
        await db()
      ).query(
        `INSERT INTO users (id, email, timezone) VALUES ($1, $2, $3)
         ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email, timezone = EXCLUDED.timezone`,
        [user.id, user.email, user.timezone],
      );
    },
    async loadBooks(userId) {
      return readBooks(await db(), userId);
    },
    async saveBooks(userId, books) {
      const client = await (await db()).connect();
      try {
        await client.query("BEGIN");
        await writeBooks(client, userId, books);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },
    async linkTelegram(telegramUserId, userId) {
      await (
        await db()
      ).query(
        `INSERT INTO telegram_links (telegram_user_id, user_id) VALUES ($1, $2)
         ON CONFLICT (telegram_user_id) DO UPDATE SET user_id = EXCLUDED.user_id`,
        [telegramUserId, userId],
      );
    },
    async userIdForTelegram(telegramUserId) {
      const result = await (
        await db()
      ).query<{ user_id: string }>("SELECT user_id FROM telegram_links WHERE telegram_user_id = $1", [
        telegramUserId,
      ]);
      return result.rows[0]?.user_id;
    },
  };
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

async function readBooks(pool: Pool, userId: string): Promise<Books | undefined> {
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
  }>("SELECT year, month, category_id, amount FROM month_limits WHERE user_id = $1", [userId]);
  const targets = await pool.query<{
    year: number;
    month: number;
    category_id: string;
    amount: number;
  }>("SELECT year, month, category_id, amount FROM month_targets WHERE user_id = $1", [userId]);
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
