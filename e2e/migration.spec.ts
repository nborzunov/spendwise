import { expect, test } from "@playwright/test";
import { categoryButton, signIn } from "./helpers";

test("the operator sees their old books after sign-in, with no import wizard", async ({
  page,
  request,
}) => {
  await signIn(page, request, "nico@example.com");
  await expect(categoryButton(page, "food")).toBeVisible();
  await expect(categoryButton(page, "food")).toContainText("80 / 300");
  await expect(page.getByText(/wizard|link telegram|import books/i)).toHaveCount(0);
});

test("another User still starts with empty books", async ({ page, request }) => {
  await signIn(page, request, "other-user@example.com");
  await expect(page.getByText("No Expense Categories yet.")).toBeVisible();
  await expect(categoryButton(page, "food")).toHaveCount(0);
});
