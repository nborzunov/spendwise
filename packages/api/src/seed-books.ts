import type { Books } from "@finance-tracker/domain";
import type { BooksStore } from "./books-store.ts";
import type { Database } from "./database.ts";

export async function seedBooks(
  db: BooksStore & Database,
  userId: string,
  books: Books,
): Promise<void> {
  if (!(await db.loadUserById(userId))) {
    await db.saveUser({ id: userId, email: `${userId}@test.local`, timezone: "UTC" });
  }
  await db.transaction(async (tx) => {
    await tx.categories.replaceExpense(userId, books.categories);
    await tx.categories.replaceInvestment(userId, books.investmentCategories);
    for (const expense of books.expenses) {
      await tx.expenses.insert(userId, expense);
    }
    for (const investment of books.investments) {
      await tx.investments.insert(userId, investment);
    }
    for (const income of books.incomes) {
      await tx.incomes.insert(userId, income);
    }
    await tx.recurrent.save(userId, books.recurrent);
    for (const limit of books.limits) {
      await tx.limits.upsertLimit(userId, limit);
    }
    for (const target of books.targets) {
      await tx.limits.upsertTarget(userId, target);
    }
    if (books.opening != null) {
      await tx.cash.saveOpening(userId, books.opening);
    }
    await tx.features.saveDisabled(userId, books.disabledFeatures);
  });
}
