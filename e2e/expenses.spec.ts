import { expect, test } from "@playwright/test";
import { addExpenseCategory, addTransaction, categoryButton, expectStatus, signIn } from "./helpers";

test("empty home still offers Add and does not hide Investments or the footer", async ({
  page,
  request,
}) => {
  await signIn(page, request, "empty-home@example.com");
  await expect(page.getByText("No Expense Categories yet.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add Expense Category" })).toBeVisible();
  await expect(page.getByText("Investment", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add Investment Category" })).toBeVisible();
  await expect(page.getByText("Closing", { exact: true })).toBeVisible();
});

test("a signed-in User can add an Expense to a Category and see used / cap", async ({
  page,
  request,
}) => {
  await signIn(page, request, "ledger@example.com");
  await addExpenseCategory(page, "Groceries", "400");
  await expect(categoryButton(page, "Groceries")).toContainText("0 / 400");

  await addTransaction(page, {
    amount: "12.5",
    description: "market",
    submit: "Add Expense",
  });
  await expect(categoryButton(page, "Groceries")).toContainText("12.5 / 400");

  await page.getByRole("button", { name: "Transactions" }).click();
  await expect(page.getByRole("button", { name: /market/ })).toBeVisible();
  await page.getByRole("button", { name: /market/ }).click();
  const edit = page.getByRole("form", { name: "Edit Transaction" });
  await edit.getByLabel("Description").fill("weekly shop");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: /weekly shop/ })).toBeVisible();

  await page.getByRole("button", { name: /weekly shop/ }).click();
  await page.getByRole("form", { name: "Edit Transaction" }).getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("No Transactions.")).toBeVisible();
});

test("a zero-amount Expense is refused and does not appear in this Month", async ({
  page,
  request,
}) => {
  await signIn(page, request, "zero@example.com");
  await addExpenseCategory(page, "Groceries", "400");
  await addTransaction(page, { amount: "0", description: "ghost", submit: "Add Expense" });
  await expect(expectStatus(page)).toContainText("greater than zero");
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Transactions" }).click();
  await expect(page.getByText("No Transactions.")).toBeVisible();
});
