import type { Books, User } from "@finance-tracker/domain";
import type { BooksStore } from "./books-store.ts";

export function memoryStore(): BooksStore {
  const users = new Map<string, User>();
  const usersById = new Map<string, User>();
  const books = new Map<string, Books>();
  const telegramLinks = new Map<string, string>();

  async function loadUser(email: string): Promise<User | undefined> {
    const user = users.get(email);
    return user ? { ...user } : undefined;
  }

  async function loadUserById(id: string): Promise<User | undefined> {
    const user = usersById.get(id);
    return user ? { ...user } : undefined;
  }

  async function saveUser(user: User): Promise<void> {
    users.set(user.email, { ...user });
    usersById.set(user.id, { ...user });
  }

  async function loadBooks(userId: string): Promise<Books | undefined> {
    const stored = books.get(userId);
    return stored ? structuredClone(stored) : undefined;
  }

  async function saveBooks(userId: string, state: Books): Promise<void> {
    books.set(userId, structuredClone(state));
  }

  async function linkTelegram(telegramUserId: string, userId: string): Promise<void> {
    telegramLinks.set(telegramUserId, userId);
  }

  async function userIdForTelegram(telegramUserId: string): Promise<string | undefined> {
    return telegramLinks.get(telegramUserId);
  }

  return {
    loadUser,
    loadUserById,
    saveUser,
    loadBooks,
    saveBooks,
    linkTelegram,
    userIdForTelegram,
  };
}
