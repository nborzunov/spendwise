import { expect, test } from "@playwright/test";
import {
  addExpenseCategory,
  addInvestmentCategory,
  addTransaction,
  categoryButton,
  featureButton,
  monthCommand,
  signIn,
} from "./helpers";

test("Settings lists Features; turning one off hides its ticket chrome", async ({
  page,
  request,
}) => {
  await signIn(page, request, "features@example.com");
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(featureButton(page, "Limits", "ON")).toBeVisible();
  await expect(featureButton(page, "Income", "ON")).toBeVisible();
  await expect(featureButton(page, "Investments", "ON")).toBeVisible();
  await expect(featureButton(page, "Cash", "ON")).toBeVisible();
  await expect(featureButton(page, "Recurrent Income", "ON")).toBeVisible();
  await expect(page.getByRole("button", { name: /Auth/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Expense Categor/ })).toHaveCount(0);

  await monthCommand(page).click();
  await addExpenseCategory(page, "Groceries", "400");
  await addTransaction(page, { amount: "450", description: "market", submit: "Add Expense" });
  await expect(categoryButton(page, "Groceries")).toContainText("450 / 400");
  await expect(page.getByText("overspend")).toHaveCount(0);

  await page.getByRole("button", { name: "Settings" }).click();
  await featureButton(page, "Limits", "ON").click();
  await monthCommand(page).click();
  await expect(categoryButton(page, "Groceries")).toContainText("450");
  await expect(categoryButton(page, "Groceries")).not.toContainText("/");
  await expect(page.getByText("overspend")).toHaveCount(0);

  await page.getByRole("button", { name: "Settings" }).click();
  await featureButton(page, "Cash", "ON").click();
  await expect(page.getByRole("button", { name: "Set Opening" })).toHaveCount(0);
  await monthCommand(page).click();
  await expect(page.getByText("Closing", { exact: true })).toHaveCount(0);

  await page.getByRole("button", { name: "Settings" }).click();
  await featureButton(page, "Investments", "ON").click();
  await monthCommand(page).click();
  await expect(page.getByText("Investment", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add Investment Category" })).toHaveCount(0);
});

test("turning Income off hides Saved; Expenses stay; Closing drops hidden Income", async ({
  page,
  request,
}) => {
  await signIn(page, request, "features-income@example.com");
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
  await expect(page.getByText("Closing", { exact: true })).toBeVisible();
  await expect(page.getByText("500", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Settings" }).click();
  await featureButton(page, "Income", "ON").click();
  await monthCommand(page).click();
  await expect(page.getByText("Income / Spent")).toHaveCount(0);
  await expect(page.getByText("Saved", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Remainder")).toHaveCount(0);
  await expect(page.getByText("Spent")).toBeVisible();
  await expect(page.getByText("2,000", { exact: true })).toBeVisible();
  await expect(categoryButton(page, "Groceries")).toBeVisible();
  await expect(page.getByText("Closing", { exact: true })).toBeVisible();
  await expect(page.getByText("-2,500")).toBeVisible();

  await page.getByRole("button", { name: "Settings" }).click();
  await featureButton(page, "Income", "OFF").click();
  await featureButton(page, "Investments", "ON").click();
  await monthCommand(page).click();
  await expect(page.getByText("Investment", { exact: true })).toHaveCount(0);
  await expect(page.getByText("3,000 / 2,000")).toBeVisible();
  await expect(page.getByText("1,000").first()).toBeVisible();
});

test("a failed Feature toggle does not leave the switch off", async ({ page, request }) => {
  await signIn(page, request, "features-fail@example.com");
  await page.route("**/features/**", (route) =>
    route.fulfill({
      status: 500,
      contentType: "application/json",
      body: JSON.stringify({ error: "Could not save." }),
    }),
  );
  await page.getByRole("button", { name: "Settings" }).click();
  await featureButton(page, "Limits", "ON").click();
  await expect(featureButton(page, "Limits", "ON")).toBeVisible();
  await expect(page.getByRole("status")).toContainText("Could not save");
});
