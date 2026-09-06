import { expect, test } from "@playwright/test";
import { addExpenseCategory, addTransaction, expectStatus, monthCommand, signIn } from "./helpers";

test("Income 3000 and Expenses 2000 show Saved 1000; Remainder is not on the ticket", async ({
  page,
  request,
}) => {
  await signIn(page, request, "income@example.com");
  await expect(page.getByText("Remainder")).toHaveCount(0);
  await addExpenseCategory(page, "Groceries", "400");

  await addTransaction(page, {
    amount: "3000",
    description: "salary",
    pick: "Income",
    submit: "Add Income",
  });
  await expect(page.getByText("Income / Spent")).toBeVisible();
  await expect(page.getByText("3,000 / 0")).toBeVisible();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await expect(page.getByText("3,000", { exact: true }).last()).toBeVisible();

  await addTransaction(page, {
    amount: "2000",
    description: "rent",
    pick: "Groceries",
    submit: "Add Expense",
  });
  await expect(page.getByText("3,000 / 2,000")).toBeVisible();
  await expect(page.getByText("1,000").first()).toBeVisible();
  await expect(page.getByText("Remainder")).toHaveCount(0);

  await page.getByRole("button", { name: "Transactions" }).click();
  await page.getByRole("button", { name: /salary/ }).click();
  const edit = page.getByRole("form", { name: "Edit Transaction" });
  await edit.getByLabel("Description").fill("bonus");
  await edit.getByLabel("Amount").fill("2500");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: /bonus/ })).toBeVisible();
  await monthCommand(page).click();
  await expect(page.getByText("2,500 / 2,000")).toBeVisible();
  await expect(page.getByText("500", { exact: true }).first()).toBeVisible();

  await page.getByRole("button", { name: "Transactions" }).click();
  await page.getByRole("button", { name: /bonus/ }).click();
  await page.getByRole("form", { name: "Edit Transaction" }).getByRole("button", { name: "Delete" }).click();
  await monthCommand(page).click();
  await expect(page.getByText("0 / 2,000")).toBeVisible();
});

test("a zero-amount Income is refused and Saved stays 0", async ({ page, request }) => {
  await signIn(page, request, "zero-income@example.com");
  await addTransaction(page, {
    amount: "0",
    description: "ghost",
    pick: "Income",
    submit: "Add Income",
  });
  await expect(expectStatus(page)).toContainText("greater than zero");
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await expect(page.getByText("0 / 0")).toBeVisible();
  await page.getByRole("button", { name: "Transactions" }).click();
  await expect(page.getByText("No Transactions.")).toBeVisible();
});
