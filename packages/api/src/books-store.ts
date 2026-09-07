import type { Books, User } from "@finance-tracker/domain";
import { Pool } from "pg";

export type BooksStore = {
  loadUser(email: string): Promise<User | undefined>;
  saveUser(user: User): Promise<void>;
  loadBooks(userId: string): Promise<Books | undefined>;
  saveBooks(userId: string, books: Books): Promise<void>;
};

export function memoryStore(): BooksStore {
  const users = new Map<string, User>();
  const books = new Map<string, Books>();
  return {
    async loadUser(email) {
      const user = users.get(email);
      return user ? { ...user } : undefined;
    },
    async saveUser(user) {
      users.set(user.email, { ...user });
    },
    async loadBooks(userId) {
      const stored = books.get(userId);
      return stored ? structuredClone(stored) : undefined;
    },
    async saveBooks(userId, state) {
      books.set(userId, structuredClone(state));
    },
  };
}

export function postgresStore(url: string): BooksStore {
  const pool = new Pool({ connectionString: url });
  const ready = (async () => {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        timezone TEXT NOT NULL
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS books (
        user_id TEXT PRIMARY KEY REFERENCES users (id),
        state JSONB NOT NULL
      )
    `);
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
      const result = await (await db()).query<{ state: Books }>(
        "SELECT state FROM books WHERE user_id = $1",
        [userId],
      );
      return result.rows[0]?.state;
    },
    async saveBooks(userId, state) {
      await (
        await db()
      ).query(
        `INSERT INTO books (user_id, state) VALUES ($1, $2::jsonb)
         ON CONFLICT (user_id) DO UPDATE SET state = EXCLUDED.state`,
        [userId, JSON.stringify(state)],
      );
    },
  };
}
