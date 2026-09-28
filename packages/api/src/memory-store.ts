import type { Books, User } from "@finance-tracker/domain";
import type { BooksStore } from "./books-store.ts";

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
