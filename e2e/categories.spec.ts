import { expect, test, type Page } from "@playwright/test";
import {
  addExpenseCategory,
  addInvestmentCategory,
  addTransaction,
  categoryButton,
  monthCommand,
  openCategoryEdit,
  signIn,
} from "./helpers";

async function categoryOrder(page: Page): Promise<string[]> {
  return page.locator("button.line.row > span:first-child").allTextContents();
}

test("a Category opens its own Transactions, and Edit renames it", async ({ page, request }) => {
  await signIn(page, request, "category-page@example.com");
  await addExpenseCategory(page, "Groceries", "400");
  await addExpenseCategory(page, "Transit", "100");
  await addTransaction(page, { amount: "12.5", description: "market", pick: "Groceries", submit: "Add Expense" });
  await addTransaction(page, { amount: "3", description: "tram", pick: "Transit", submit: "Add Expense" });

  await categoryButton(page, "Groceries").click();
  await expect(page.getByRole("heading", { name: "Groceries" })).toBeVisible();
  await expect(page.getByRole("button", { name: /market/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /tram/ })).toHaveCount(0);

  await page.getByRole("button", { name: "Edit Category" }).click();
  const edit = page.getByRole("form", { name: "Edit Category" });
  await edit.getByLabel("Name").fill("Food");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Food" })).toBeVisible();

  await monthCommand(page).click();
  await expect(categoryButton(page, "Food")).toContainText("12.5 / 400");
});

test("an overspent Category is bold and an untouched one is dimmed", async ({ page, request }) => {
  await signIn(page, request, "category-tone@example.com");
  await addExpenseCategory(page, "Groceries", "400");
  await addExpenseCategory(page, "Transit", "100");
  await addTransaction(page, { amount: "450", description: "market", pick: "Groceries", submit: "Add Expense" });

  await expect(categoryButton(page, "Groceries")).toHaveClass(/over/);
  await expect(categoryButton(page, "Groceries")).not.toHaveClass(/idle/);
  await expect(categoryButton(page, "Transit")).toHaveClass(/idle/);
  await expect(page.getByText("overspend")).toHaveCount(0);
});

test("a chosen Category order sticks across a reload", async ({ page, request }) => {
  await signIn(page, request, "category-order@example.com");
  await addExpenseCategory(page, "Groceries", "400");
  await addExpenseCategory(page, "Rent", "900");
  await addExpenseCategory(page, "Travel", "100");
  expect(await categoryOrder(page)).toEqual(["Groceries", "Rent", "Travel"]);

  await page.getByRole("button", { name: "Reorder Expense Categories" }).click();
  await expect(categoryButton(page, "Groceries")).toHaveCount(0);
  await page.getByRole("button", { name: "Move Travel up" }).click();
  // Travel was last (Up only); after a successful save it is middle (Up and Down).
  // "Move Rent up" is visible both before and after, so it does not wait for the mutation.
  await expect(page.getByRole("button", { name: "Move Travel down" })).toBeVisible();

  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect.poll(async () => categoryOrder(page)).toEqual(["Groceries", "Travel", "Rent"]);

  await page.reload();
  await expect(categoryButton(page, "Groceries")).toBeVisible();
  await expect.poll(async () => categoryOrder(page)).toEqual(["Groceries", "Travel", "Rent"]);
});

test("a single Category has nothing to reorder", async ({ page, request }) => {
  await signIn(page, request, "category-lone@example.com");
  await addExpenseCategory(page, "Groceries", "400");
  await expect(page.getByRole("button", { name: "Reorder Expense Categories" })).toHaveCount(0);
});

test("turning an Expense Category into an Investment takes its Transactions along", async ({
  page,
  request,
}) => {
  await signIn(page, request, "category-kind@example.com");
  await addExpenseCategory(page, "Crypto", "400");
  await addTransaction(page, { amount: "250", description: "btc", submit: "Add Expense" });
  await expect(categoryButton(page, "Crypto")).toContainText("250 / 400");

  const edit = await openCategoryEdit(page, "Crypto");
  await edit.getByRole("button", { name: "Investment" }).click();
  await expect(edit.getByLabel("Default Target")).toHaveValue("400");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await expect(page.getByText("INVESTMENT")).toBeVisible();
  await expect(page.getByRole("button", { name: /btc/ })).toBeVisible();

  await monthCommand(page).click();
  await expect(page.getByText("No Expense Categories yet.")).toBeVisible();
  await expect(categoryButton(page, "Crypto")).toContainText("250 / 400");
});

test("a kind change that would collide with an existing name is refused", async ({
  page,
  request,
}) => {
  await signIn(page, request, "category-kind-clash@example.com");
  await addExpenseCategory(page, "Travel", "400");
  await addInvestmentCategory(page, "travel", "200");

  const edit = await openCategoryEdit(page, "Travel");
  await edit.getByRole("button", { name: "Investment" }).click();
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status")).toContainText("already exists");

  await page.getByRole("button", { name: "Close" }).click();
  await monthCommand(page).click();
  await expect(categoryButton(page, "Travel")).toContainText("0 / 400");
  await expect(categoryButton(page, "travel")).toContainText("0 / 200");
});

test("archiving a Category takes it off this Month until it is restored from Settings", async ({
  page,
  request,
}) => {
  await signIn(page, request, "category-archive@example.com");
  await addExpenseCategory(page, "Gym", "50");
  await addExpenseCategory(page, "Groceries", "400");

  await categoryButton(page, "Gym").click();
  await page.getByRole("button", { name: "Archive" }).click();

  await monthCommand(page).click();
  await expect(categoryButton(page, "Groceries")).toBeVisible();
  await expect(categoryButton(page, "Gym")).toHaveCount(0);
  await expect(page.getByText("Archived")).toHaveCount(0);

  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByText("ARCHIVED", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Gym", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Archived", exact: true }).click();
  const archived = page.getByRole("dialog");
  await expect(archived.getByText("ARCHIVED")).toBeVisible();
  await archived.getByRole("button", { name: "Gym", exact: true }).click();
  await page.getByRole("button", { name: "Restore" }).click();

  await monthCommand(page).click();
  await expect(categoryButton(page, "Gym")).toBeVisible();
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("button", { name: "Archived", exact: true })).toHaveCount(0);
});

test("an archived Category with spending stays on this Month with its name struck", async ({
  page,
  request,
}) => {
  await signIn(page, request, "category-archive-spend@example.com");
  await addExpenseCategory(page, "Gym", "50");
  await addTransaction(page, { amount: "12", description: "day pass", pick: "Gym", submit: "Add Expense" });

  await categoryButton(page, "Gym").click();
  await page.getByRole("button", { name: "Archive" }).click();

  await monthCommand(page).click();
  await expect(categoryButton(page, "Gym")).toBeVisible();
  await expect(categoryButton(page, "Gym").locator(".struck")).toHaveCSS(
    "text-decoration-line",
    "line-through",
  );
});
