import { expect, type APIRequestContext, type Page } from "@playwright/test";

const apiOrigin = "http://127.0.0.1:3100";

export async function signIn(page: Page, request: APIRequestContext, email: string): Promise<void> {
  await page.goto("/");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send code" }).click();
  await expect(page.getByRole("status")).toContainText("We sent a one-time code");
  const inbox = await request.get(`${apiOrigin}/__test__/inbox`, { params: { email } });
  expect(inbox.ok(), await inbox.text()).toBeTruthy();
  const body = (await inbox.json()) as { code: string };
  await page.getByLabel("One-time code").fill(body.code);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: /20\d{2}/ })).toBeVisible();
}

export async function addExpenseCategory(
  page: Page,
  name: string,
  defaultLimit?: string,
): Promise<void> {
  await page.getByRole("button", { name: "Add Expense Category" }).click();
  const sheet = page.getByRole("form", { name: "New Expense Category" });
  await sheet.getByLabel("Name").fill(name);
  if (defaultLimit !== undefined) {
    await sheet.getByLabel("Default Limit").fill(defaultLimit);
  }
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: new RegExp(`^${name} `) })).toBeVisible();
}

export async function addInvestmentCategory(
  page: Page,
  name: string,
  defaultTarget: string,
): Promise<void> {
  await page.getByRole("button", { name: "Add Investment Category" }).click();
  const sheet = page.getByRole("form", { name: "New Investment Category" });
  await sheet.getByLabel("Name").fill(name);
  await sheet.getByLabel("Default Target").fill(defaultTarget);
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: new RegExp(`^${name} `) })).toBeVisible();
}

export async function addTransaction(
  page: Page,
  input: { amount: string; description: string; pick?: string; date?: string; submit: string },
): Promise<void> {
  await page.getByRole("button", { name: "Add", exact: true }).click();
  if (input.pick) {
    await page
      .getByRole("dialog")
      .getByRole("button", { name: new RegExp(`^\\*?\\s*${input.pick}`) })
      .click();
  }
  const sheet = page.getByRole("form", { name: "Add Transaction" });
  await sheet.getByLabel("Amount").fill(input.amount);
  if (input.date) {
    await sheet.getByLabel("Date").fill(input.date);
  }
  await sheet.getByLabel("Description").fill(input.description);
  await sheet.getByRole("button", { name: input.submit, exact: true }).click();
  if (input.amount !== "0") {
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
}

export function categoryButton(page: Page, name: string) {
  return page.getByRole("button", { name: new RegExp(`^${name} \\d`) });
}

export async function openCategoryEdit(page: Page, name: string) {
  await categoryButton(page, name).click();
  await page.getByRole("button", { name: "Edit Category" }).click();
  return page.getByRole("form", { name: "Edit Category" });
}

export function expectStatus(page: Page) {
  return page.getByRole("dialog").getByRole("status");
}

export function monthCommand(page: Page) {
  return page.getByRole("button", { name: "Month", exact: true });
}

export async function previousMonthDate(page: Page): Promise<string> {
  await page.getByRole("button", { name: "Add", exact: true }).click();
  const current = await page.getByRole("form", { name: "Add Transaction" }).getByLabel("Date").inputValue();
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  const [year, month] = current.split("-").map(Number);
  const previousMonth = month === 1 ? 12 : month - 1;
  const previousYear = month === 1 ? year - 1 : year;
  return `${previousYear}-${String(previousMonth).padStart(2, "0")}-01`;
}

export function featureButton(page: Page, name: string, enabled: "ON" | "OFF") {
  return page.getByRole("button", { name: `${name} ${enabled}`, exact: true });
}
