import { expect, test } from "@playwright/test";
import { addExpenseCategory, addInvestmentCategory, addTransaction, categoryButton, expectStatus, monthCommand, signIn } from "./helpers";

test("Investments are not Spent; Closing still moves with them; no success word", async ({
  page,
  request,
}) => {
  await signIn(page, request, "investments@example.com");
  await addExpenseCategory(page, "Groceries", "400");
  await addInvestmentCategory(page, "ETFs", "500");
  await expect(categoryButton(page, "ETFs")).toContainText("0 / 500");

  await addTransaction(page, {
    amount: "3000",
    description: "salary",
    pick: "Income",
    submit: "Add Income",
  });
  await addTransaction(page, {
    amount: "2000",
    description: "rent",
    pick: "Groceries",
    submit: "Add Expense",
  });
  await addTransaction(page, {
    amount: "500",
    description: "index",
    pick: "ETFs",
    submit: "Add Investment",
  });

  await expect(categoryButton(page, "ETFs")).toContainText("500 / 500");
  await expect(page.getByText("success")).toHaveCount(0);
  await expect(page.getByText("3,000 / 2,000")).toBeVisible();
  await expect(page.getByText("1,000").first()).toBeVisible();
  await expect(page.getByText("Closing", { exact: true })).toBeVisible();
  await expect(page.getByText("500", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Transactions" }).click();
  await page.getByRole("button", { name: /index/ }).click();
  const edit = page.getByRole("form", { name: "Edit Transaction" });
  await edit.getByLabel("Description").fill("vanguard");
  await edit.getByLabel("Amount").fill("200");
  await edit.getByRole("button", { name: "Save" }).click();
  await monthCommand(page).click();
  await expect(page.getByText("3,000 / 2,000")).toBeVisible();
  await expect(page.getByText("800")).toBeVisible();
  await expect(categoryButton(page, "ETFs")).toContainText("200 / 500");

  await page.getByRole("button", { name: "Transactions" }).click();
  await page.getByRole("button", { name: /vanguard/ }).click();
  await page.getByRole("form", { name: "Edit Transaction" }).getByRole("button", { name: "Delete" }).click();
  await monthCommand(page).click();
  await expect(page.getByText("1,000").first()).toBeVisible();
  await expect(categoryButton(page, "ETFs")).toContainText("0 / 500");
});

test("a signed-in User can move an Investment to another Category", async ({ page, request }) => {
  await signIn(page, request, "move-investment@example.com");
  await addInvestmentCategory(page, "ETFs", "500");
  await addInvestmentCategory(page, "Crypto", "200");
  await addTransaction(page, {
    amount: "40",
    description: "buy",
    pick: "ETFs",
    submit: "Add Investment",
  });
  await expect(categoryButton(page, "ETFs")).toContainText("40 / 500");
  await expect(categoryButton(page, "Crypto")).toContainText("0 / 200");

  await page.getByRole("button", { name: "Transactions" }).click();
  await page.getByRole("button", { name: /buy/ }).click();
  const edit = page.getByRole("dialog");
  await expect(edit.getByRole("button", { name: "ETFs Investment" })).toHaveAttribute(
    "aria-current",
    "true",
  );
  await expect(edit.getByRole("button", { name: /Expense/ })).toHaveCount(0);
  await edit.getByRole("button", { name: "Crypto Investment" }).click();
  await edit.getByRole("form", { name: "Edit Transaction" }).getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await monthCommand(page).click();
  await expect(categoryButton(page, "ETFs")).toContainText("0 / 500");
  await expect(categoryButton(page, "Crypto")).toContainText("40 / 200");
});

test("a zero-amount Investment is refused and does not appear in this Month", async ({
  page,
  request,
}) => {
  await signIn(page, request, "zero-investment@example.com");
  await addInvestmentCategory(page, "ETFs", "500");
  await addTransaction(page, {
    amount: "0",
    description: "ghost",
    pick: "ETFs",
    submit: "Add Investment",
  });
  await expect(expectStatus(page)).toContainText("greater than zero");
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await expect(categoryButton(page, "ETFs")).toContainText("0 / 500");
  await page.getByRole("button", { name: "Transactions" }).click();
  await expect(page.getByText("No Transactions.")).toBeVisible();
});
