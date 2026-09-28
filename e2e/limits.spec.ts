import { expect, test } from "@playwright/test";
import { addExpenseCategory, addTransaction, categoryButton, expectStatus, monthCommand, openCategoryEdit, signIn } from "./helpers";

test("Groceries Limit 400 and spend 450 shows used / cap with no overspend word", async ({
  page,
  request,
}) => {
  await signIn(page, request, "limits@example.com");
  await addExpenseCategory(page, "Groceries", "400");
  await addTransaction(page, { amount: "450", description: "market", submit: "Add Expense" });
  await expect(categoryButton(page, "Groceries")).toContainText("450 / 400");
  await expect(page.getByText("overspend")).toHaveCount(0);

  const edit = await openCategoryEdit(page, "Groceries");
  await expect(edit.getByLabel("This Month's Limit")).toHaveValue("400");
  await expect(edit.getByLabel("Default Limit")).toHaveValue("400");
  await edit.getByLabel("This Month's Limit").fill("500");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await monthCommand(page).click();
  await expect(categoryButton(page, "Groceries")).toContainText("450 / 500");
  await expect(page.getByText("overspend")).toHaveCount(0);

  await expect((await openCategoryEdit(page, "Groceries")).getByLabel("Default Limit")).toHaveValue(
    "400",
  );
});

test("a negative Limit is refused and no Category is created", async ({ page, request }) => {
  await signIn(page, request, "bad-limit@example.com");
  await page.getByRole("button", { name: "Add Expense Category" }).click();
  const sheet = page.getByRole("form", { name: "New Expense Category" });
  await sheet.getByLabel("Name").fill("Groceries");
  await sheet.getByLabel("Default Limit").fill("-1");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(expectStatus(page)).toContainText("limit must not be negative");
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await expect(page.getByText("No Expense Categories yet.")).toBeVisible();
});
