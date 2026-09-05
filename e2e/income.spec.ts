import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const apiOrigin = "http://127.0.0.1:3100";

test("Income 3000 and Expenses 2000 show Remainder 1000; the User can edit and delete Income", async ({
  page,
  request,
}) => {
  await signIn(page, request, "income@example.com");
  await expect(page.getByRole("heading", { name: /this month/i })).toBeVisible();
  await expect(page.getByText("Remainder 0")).toBeVisible();

  await page.getByRole("textbox", { name: "Name" }).fill("Groceries");
  await page.getByLabel("Default Limit").fill("400");
  await page.getByRole("button", { name: "Add Category" }).click();
  await expect(page.getByRole("list", { name: "Expense Categories" }).getByLabel("Name")).toHaveValue(
    "Groceries",
  );

  const addIncome = page.getByRole("form", { name: "Add Income" });
  await addIncome.getByLabel("Amount").fill("3000");
  await addIncome.getByLabel("Description").fill("salary");
  await addIncome.getByRole("button", { name: "Add Income" }).click();
  await expect(page.getByText("Remainder 3000")).toBeVisible();

  const addExpense = page.getByRole("form", { name: "Add Expense" });
  await addExpense.getByLabel("Amount").fill("2000");
  await addExpense.getByLabel("Description").fill("rent");
  await addExpense.getByRole("button", { name: "Add Expense" }).click();
  await expect(page.getByText("Remainder 1000")).toBeVisible();

  const thisMonthIncome = page.getByRole("list", { name: "Income this month" });
  await expect(thisMonthIncome.getByLabel("Description")).toHaveValue("salary");
  await expect(thisMonthIncome.getByLabel("Amount")).toHaveValue("3000");
  await expect(thisMonthIncome.getByLabel("Category")).toHaveCount(0);

  await thisMonthIncome.getByLabel("Description").fill("bonus");
  await thisMonthIncome.getByLabel("Amount").fill("2500");
  await thisMonthIncome.getByRole("button", { name: "Save income" }).click();
  await expect(thisMonthIncome.getByLabel("Description")).toHaveValue("bonus");
  await expect(page.getByText("Remainder 500")).toBeVisible();

  await thisMonthIncome.getByRole("button", { name: "Delete income" }).click();
  await expect(thisMonthIncome.getByLabel("Description")).toHaveCount(0);
  await expect(page.getByText("Remainder -2000")).toBeVisible();
});

test("a zero-amount Income is refused and Remainder stays 0", async ({ page, request }) => {
  await signIn(page, request, "zero-income@example.com");

  const addIncome = page.getByRole("form", { name: "Add Income" });
  await addIncome.getByLabel("Amount").fill("0");
  await addIncome.getByLabel("Description").fill("ghost");
  await addIncome.getByRole("button", { name: "Add Income" }).click();

  await expect(page.getByRole("status").last()).toContainText("greater than zero");
  await expect(page.getByRole("list", { name: "Income this month" }).getByLabel("Description")).toHaveCount(
    0,
  );
  await expect(page.getByText("Remainder 0")).toBeVisible();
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
