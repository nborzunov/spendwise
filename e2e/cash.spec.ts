import { expect, test } from "@playwright/test";
import {
  addExpenseCategory,
  addInvestmentCategory,
  addTransaction,
  categoryButton,
  expectStatus,
  monthCommand,
  previousMonthDate,
  signIn,
} from "./helpers";

test("Opening is under Cash; Closing is on the footer; Remainder is not", async ({
  page,
  request,
}) => {
  await signIn(page, request, "cash@example.com");
  await expect(page.getByText("Closing", { exact: true })).toBeVisible();
  await expect(page.getByText("Remainder")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Set Opening" })).toHaveCount(0);

  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("button", { name: "Cash ON", exact: true })).toBeVisible();
  await expect(page.getByText("Opening is optional.")).toBeVisible();
  await page.getByRole("button", { name: "Set Opening" }).click();
  const opening = page.getByRole("form", { name: "Set Opening" });
  await opening.getByLabel("Opening").fill("2000");
  await opening.getByRole("button", { name: "Save" }).click();
  await monthCommand(page).click();
  await expect(page.getByText("Closing", { exact: true })).toBeVisible();
  await expect(page.getByText("2,000")).toBeVisible();

  await addExpenseCategory(page, "Groceries", "400");
  await addInvestmentCategory(page, "ETFs", "500");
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
  await expect(page.getByText("3,000 / 2,000")).toBeVisible();
  await expect(page.getByText("1,000").first()).toBeVisible();
  await expect(page.getByText("2,500")).toBeVisible();
  await expect(page.getByText("Remainder")).toHaveCount(0);

  const past = await previousMonthDate(page);
  await addTransaction(page, {
    amount: "100",
    description: "side",
    pick: "Income",
    date: past,
    submit: "Add Income",
  });
  await expect(page.getByText("2,600")).toBeVisible();

  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("button", { name: "Set Opening" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Opening/ })).toHaveCount(0);
});

test("a negative Opening is refused and Cash stays 0", async ({ page, request }) => {
  await signIn(page, request, "zero-opening@example.com");
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Set Opening" }).click();
  const opening = page.getByRole("form", { name: "Set Opening" });
  await opening.getByLabel("Opening").fill("-1");
  await opening.getByRole("button", { name: "Save" }).click();
  await expect(expectStatus(page)).toContainText("must not be negative");
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await monthCommand(page).click();
  await expect(page.getByText("Closing", { exact: true })).toBeVisible();
  await expect(page.getByText("0", { exact: true }).last()).toBeVisible();
});

test("Not now leaves Opening unset at 0", async ({ page, request }) => {
  await signIn(page, request, "skip-opening@example.com");
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Set Opening" }).click();
  await page.getByRole("form", { name: "Set Opening" }).getByRole("button", { name: "Not now" }).click();
  await expect(page.getByRole("button", { name: "Set Opening" })).toBeVisible();
  await monthCommand(page).click();
  await expect(page.getByText("Closing", { exact: true })).toBeVisible();
});

test("prev/next shows that Month's Transactions, not the previous title with the same numbers", async ({
  page,
  request,
}) => {
  await signIn(page, request, "month-nav@example.com");
  await addExpenseCategory(page, "Groceries", "400");
  await addTransaction(page, { amount: "12.5", description: "bread", submit: "Add Expense" });
  await expect(categoryButton(page, "Groceries")).toContainText("12.5 / 400");

  const past = await previousMonthDate(page);
  await addTransaction(page, {
    amount: "40",
    description: "market",
    date: past,
    submit: "Add Expense",
  });
  await expect(categoryButton(page, "Groceries")).toContainText("12.5 / 400");

  await page.getByRole("button", { name: "previous Month" }).click();
  await expect(page.getByText("THIS MONTH")).toHaveCount(0);
  await expect(categoryButton(page, "Groceries")).toContainText("40 / 400");
  await page.getByRole("button", { name: "Transactions" }).click();
  await expect(page.getByRole("button", { name: /market/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /bread/ })).toHaveCount(0);

  await page.getByRole("button", { name: "next Month" }).click();
  await monthCommand(page).click();
  await expect(page.getByText("THIS MONTH")).toBeVisible();
  await expect(categoryButton(page, "Groceries")).toContainText("12.5 / 400");
});
