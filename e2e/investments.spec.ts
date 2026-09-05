import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const apiOrigin = "http://127.0.0.1:3100";

test("Income 3000, Expenses 2000, and Investments 500 show Remainder 500; Target 500 is success, not overspend", async ({
  page,
  request,
}) => {
  await signIn(page, request, "investments@example.com");
  await expect(page.getByRole("heading", { name: /this month/i })).toBeVisible();
  await expect(page.getByText("Remainder 0")).toBeVisible();

  await page.getByRole("textbox", { name: "Name" }).fill("Groceries");
  await page.getByLabel("Default Limit").fill("400");
  await page.getByRole("button", { name: "Add Category" }).click();

  const addInvestmentCategory = page.getByRole("form", { name: "New Investment Category" });
  await addInvestmentCategory.getByLabel("Investment category").fill("ETFs");
  await addInvestmentCategory.getByLabel("Default Target").fill("500");
  await addInvestmentCategory.getByRole("button", { name: "Save Investment Category" }).click();
  await expect(
    page.getByRole("list", { name: "Investment Categories" }).getByLabel("Investment category"),
  ).toHaveValue("ETFs");
  await expect(
    page.getByRole("list", { name: "Investment Categories" }).getByLabel("Default Target"),
  ).toHaveValue("500");

  const addIncome = page.getByRole("form", { name: "Add Income" });
  await addIncome.getByLabel("Amount").fill("3000");
  await addIncome.getByLabel("Description").fill("salary");
  await addIncome.getByRole("button", { name: "Add Income" }).click();

  const addExpense = page.getByRole("form", { name: "Add Expense" });
  await addExpense.getByLabel("Amount").fill("2000");
  await addExpense.getByLabel("Description").fill("rent");
  await addExpense.getByRole("button", { name: "Add Expense" }).click();

  const addInvestment = page.getByRole("form", { name: "Add Investment", exact: true });
  await addInvestment.getByLabel("Amount").fill("500");
  await addInvestment.getByLabel("Description").fill("index");
  await addInvestment.getByRole("button", { name: "Add Investment", exact: true }).click();
  await expect(page.getByText("Remainder 500")).toBeVisible();

  const thisMonthTargets = page.getByRole("list", { name: "Targets this month" });
  await expect(thisMonthTargets).toContainText("success");
  await expect(thisMonthTargets).not.toContainText("overspend");
  await expect(thisMonthTargets.getByLabel("This Month's Target")).toHaveValue("500");

  const thisMonthInvestments = page.getByRole("list", { name: "Investments this month" });
  await expect(thisMonthInvestments.getByLabel("Description")).toHaveValue("index");
  await expect(thisMonthInvestments.getByLabel("Amount")).toHaveValue("500");
  await expect(thisMonthInvestments.getByLabel("Category").locator("option:checked")).toHaveText(
    "ETFs",
  );

  await thisMonthInvestments.getByLabel("Description").fill("vanguard");
  await thisMonthInvestments.getByLabel("Amount").fill("200");
  await thisMonthInvestments.getByRole("button", { name: "Save investment" }).click();
  await expect(thisMonthInvestments.getByLabel("Description")).toHaveValue("vanguard");
  await expect(page.getByText("Remainder 800")).toBeVisible();
  await expect(thisMonthTargets).not.toContainText("success");

  await thisMonthInvestments.getByRole("button", { name: "Delete investment" }).click();
  await expect(thisMonthInvestments.getByLabel("Description")).toHaveCount(0);
  await expect(page.getByText("Remainder 1000")).toBeVisible();
});

test("a zero-amount Investment is refused and Remainder stays 0", async ({ page, request }) => {
  await signIn(page, request, "zero-investment@example.com");

  const addInvestmentCategory = page.getByRole("form", { name: "New Investment Category" });
  await addInvestmentCategory.getByLabel("Investment category").fill("ETFs");
  await addInvestmentCategory.getByLabel("Default Target").fill("500");
  await addInvestmentCategory.getByRole("button", { name: "Save Investment Category" }).click();

  const addInvestment = page.getByRole("form", { name: "Add Investment", exact: true });
  await addInvestment.getByLabel("Amount").fill("0");
  await addInvestment.getByLabel("Description").fill("ghost");
  await addInvestment.getByRole("button", { name: "Add Investment", exact: true }).click();

  await expect(page.getByRole("status").last()).toContainText("greater than zero");
  await expect(
    page.getByRole("list", { name: "Investments this month" }).getByLabel("Description"),
  ).toHaveCount(0);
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
