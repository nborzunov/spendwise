import { expect, test, type APIRequestContext } from "@playwright/test";

const apiOrigin = "http://127.0.0.1:3100";

async function lastCode(request: APIRequestContext, email: string): Promise<string> {
  const response = await request.get(`${apiOrigin}/__test__/inbox`, { params: { email } });
  expect(response.ok(), await response.text()).toBeTruthy();
  const body = (await response.json()) as { code: string };
  expect(body.code).toMatch(/^\d{6}$/);
  return body.code;
}

test("the shell is styled email sign-in without password, Google, or Telegram", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Personal finance tracker" })).toBeVisible();
  await expect(page.getByLabel("Email")).toBeVisible();
  await expect(page.getByRole("button", { name: "Send code" })).toBeVisible();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await expect(page.getByText(/google/i)).toHaveCount(0);
  await expect(page.getByText(/telegram/i)).toHaveCount(0);
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(244, 241, 234)");
});

test("a valid code signs the User in and keeps a session", async ({ page, request }) => {
  const email = "ada@example.com";
  await page.goto("/");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send code" }).click();
  await expect(page.getByRole("status")).toContainText("We sent a one-time code");
  await page.getByLabel("One-time code").fill(await lastCode(request, email));
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Email" })).toHaveCount(0);
  await page.reload();
  await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();
});

test("an invalid code does not sign them in", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Email").fill("sam@example.com");
  await page.getByRole("button", { name: "Send code" }).click();
  await expect(page.getByRole("status")).toContainText("We sent a one-time code");
  await page.getByLabel("One-time code").fill("000000");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("status")).toContainText("invalid or expired");
  await expect(page.getByText(/Signed in as/)).toHaveCount(0);
  await expect(page.getByLabel("Email")).toBeVisible();
});
