import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const apiOrigin = "http://127.0.0.1:3100";

test("a signed-in User can add an Expense to a Category and see it in this Month", async ({
  page,
  request,
}) => {
  await signIn(page, request, "ledger@example.com");
  await expect(page.getByRole("heading", { name: /this month/i })).toBeVisible();

  await page.getByRole("textbox", { name: "Name" }).fill("Groceries");
  await page.getByLabel("Default Limit").fill("400");
  await page.getByRole("button", { name: "Add Category" }).click();
  const categories = page.getByRole("list", { name: "Expense Categories" });
  await expect(categories.getByLabel("Name")).toHaveValue("Groceries");
  await categories.getByLabel("Name").fill("Food");
  await categories.getByRole("button", { name: "Save category" }).click();
  await expect(categories.getByLabel("Name")).toHaveValue("Food");

  await page.getByRole("form", { name: "Add Expense" }).getByLabel("Amount").fill("12.5");
  await page.getByRole("form", { name: "Add Expense" }).getByLabel("Description").fill("market");
  await page.getByRole("button", { name: "Add Expense" }).click();

  const thisMonth = page.getByRole("list", { name: "Expenses this month" });
  await expect(thisMonth.getByLabel("Description")).toHaveValue("market");
  await expect(thisMonth.getByLabel("Amount")).toHaveValue("12.5");
  await expect(thisMonth.getByLabel("Category").locator("option:checked")).toHaveText("Food");

  await thisMonth.getByLabel("Description").fill("weekly shop");
  await thisMonth.getByRole("button", { name: "Save expense" }).click();
  await expect(thisMonth.getByLabel("Description")).toHaveValue("weekly shop");

  await thisMonth.getByRole("button", { name: "Delete expense" }).click();
  await expect(thisMonth.getByLabel("Description")).toHaveCount(0);
});

test("a zero-amount Expense is refused and does not appear in this Month", async ({
  page,
  request,
}) => {
  await signIn(page, request, "zero@example.com");
  await page.getByRole("textbox", { name: "Name" }).fill("Groceries");
  await page.getByLabel("Default Limit").fill("400");
  await page.getByRole("button", { name: "Add Category" }).click();
  await expect(page.getByRole("list", { name: "Expense Categories" }).getByLabel("Name")).toHaveValue(
    "Groceries",
  );

  await page.getByRole("form", { name: "Add Expense" }).getByLabel("Amount").fill("0");
  await page.getByRole("form", { name: "Add Expense" }).getByLabel("Description").fill("ghost");
  await page.getByRole("button", { name: "Add Expense" }).click();

  await expect(page.getByRole("status").last()).toContainText("greater than zero");
  await expect(page.getByRole("list", { name: "Expenses this month" }).getByLabel("Description")).toHaveCount(
    0,
  );
});

async function signIn(page: Page, request: APIRequestContext, email: string): Promise<void> {
  await page.goto("/");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send code" }).click();
  await expect(page.getByRole("status")).toContainText("We sent a one-time code");
  const inbox = await request.get(`${apiOrigin}/__test__/inbox`, { params: { email } });
  expect(inbox.ok(), await inbox.text()).toBeTruthy();
  const body = (await inbox.json()) as { code: string };
  await page.getByLabel("One-time code").fill(body.code);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();
}
