import type { Books, User } from "@finance-tracker/domain";

export type BooksStore = {
  loadUser(email: string): Promise<User | undefined>;
  loadUserById(id: string): Promise<User | undefined>;
  saveUser(user: User): Promise<void>;
  loadBooks(userId: string): Promise<Books | undefined>;
  linkTelegram(telegramUserId: string, userId: string): Promise<void>;
  userIdForTelegram(telegramUserId: string): Promise<string | undefined>;
};

export { fakeDatabase } from "./fake-database.ts";
export { postgresStore } from "./postgres-store.ts";
