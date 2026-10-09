import type { Books, User } from "@finance-tracker/domain";

export type BooksStore = {
  loadUser(email: string): Promise<User | undefined>;
  loadUserById(id: string): Promise<User | undefined>;
  saveUser(user: User): Promise<void>;
  loadBooks(userId: string): Promise<Books | undefined>;
  saveBooks(userId: string, books: Books, idempotencyKey?: string): Promise<void>;
  hasIdempotencyKey(userId: string, key: string): Promise<boolean>;
  linkTelegram(telegramUserId: string, userId: string): Promise<void>;
  userIdForTelegram(telegramUserId: string): Promise<string | undefined>;
};

export { memoryStore } from "./memory-store.ts";
export { postgresStore } from "./postgres-store.ts";
