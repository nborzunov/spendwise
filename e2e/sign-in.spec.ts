import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("the shell is styled email sign-in without password, Google, or Telegram", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Personal finance tracker" })).toBeVisible();
  await expect(page.getByLabel("Email")).toBeVisible();
  await expect(page.getByRole("button", { name: "Send code" })).toBeVisible();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await expect(page.getByText(/google/i)).toHaveCount(0);
  await expect(page.getByText(/telegram/i)).toHaveCount(0);
  await expect(page.getByText(/wizard|link telegram/i)).toHaveCount(0);
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(244, 241, 234)");
});

test("a valid code signs the User in to a Month ticket and keeps a session", async ({
  page,
  request,
}) => {
  const email = "ada@example.com";
  await signIn(page, request, email);
  await expect(page.getByText("THIS MONTH")).toBeVisible();
  await expect(page.getByRole("button", { name: "Month", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Transactions" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Settings" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add", exact: true })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Email" })).toHaveCount(0);
  await page.reload();
  await expect(page.getByText("THIS MONTH")).toBeVisible();
});

test("an invalid code does not sign them in", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Email").fill("sam@example.com");
  await page.getByRole("button", { name: "Send code" }).click();
  await expect(page.getByRole("status")).toContainText("We sent a one-time code");
  await page.getByLabel("One-time code").fill("000000");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("status")).toContainText("invalid or expired");
  await expect(page.getByText("THIS MONTH")).toHaveCount(0);
  await expect(page.getByLabel("Email")).toBeVisible();
});
