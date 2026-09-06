import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const apiOrigin = "http://127.0.0.1:3100";

test("Opening 2000 and Remainder 500 show Closing 2500; a past Month Transaction updates later Opening", async ({
  page,
  request,
}) => {
  await signIn(page, request, "cash@example.com");
  await expect(page.getByRole("heading", { name: /this month/i })).toBeVisible();
  await expect(page.getByText("Opening 0")).toBeVisible();
  await expect(page.getByText("Remainder 0")).toBeVisible();
  await expect(page.getByText("Closing 0")).toBeVisible();

  const setOpening = page.getByRole("form", { name: "Set Opening" });
  await setOpening.getByLabel("Opening").fill("2000");
  await setOpening.getByRole("button", { name: "Set Opening" }).click();
  await expect(page.getByText("Opening 2000")).toBeVisible();
  await expect(page.getByText("Closing 2000")).toBeVisible();

  await page.getByRole("textbox", { name: "Name" }).fill("Groceries");
  await page.getByLabel("Default Limit").fill("400");
  await page.getByRole("button", { name: "Add Category" }).click();

  const addInvestmentCategory = page.getByRole("form", { name: "New Investment Category" });
  await addInvestmentCategory.getByLabel("Investment category").fill("ETFs");
  await addInvestmentCategory.getByLabel("Default Target").fill("500");
  await addInvestmentCategory.getByRole("button", { name: "Save Investment Category" }).click();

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
  await expect(page.getByText("Opening 2000")).toBeVisible();
  await expect(page.getByText("Closing 2500")).toBeVisible();

  await addIncome.getByLabel("Amount").fill("100");
  await addIncome.getByLabel("Description").fill("side");
  await fillPreviousMonth(addIncome);
  await addIncome.getByRole("button", { name: "Add Income" }).click();
  await expect(page.getByText("Opening 2100")).toBeVisible();
  await expect(page.getByText("Remainder 500")).toBeVisible();
  await expect(page.getByText("Closing 2600")).toBeVisible();
  await expect(setOpening).toBeHidden();
});

test("a negative Opening is refused and Cash stays 0", async ({ page, request }) => {
  await signIn(page, request, "zero-opening@example.com");

  const setOpening = page.getByRole("form", { name: "Set Opening" });
  await setOpening.getByLabel("Opening").fill("-1");
  await setOpening.getByRole("button", { name: "Set Opening" }).click();

  await expect(page.getByRole("status").last()).toContainText("must not be negative");
  await expect(page.getByText("Opening 0")).toBeVisible();
  await expect(page.getByText("Closing 0")).toBeVisible();
});

test("skipping the first Opening leaves Cash at 0", async ({ page, request }) => {
  await signIn(page, request, "skip-opening@example.com");

  await page.getByRole("button", { name: "Skip" }).click();
  await expect(page.getByText("Opening 0")).toBeVisible();
  await expect(page.getByText("Closing 0")).toBeVisible();
  await expect(page.getByRole("form", { name: "Set Opening" })).toBeVisible();
});

async function fillPreviousMonth(form: ReturnType<Page["getByRole"]>): Promise<void> {
  const dateInput = form.getByLabel("Date");
  const current = await dateInput.inputValue();
  const [year, month] = current.split("-").map(Number);
  const previousMonth = month === 1 ? 12 : month - 1;
  const previousYear = month === 1 ? year - 1 : year;
  await dateInput.fill(
    `${previousYear}-${String(previousMonth).padStart(2, "0")}-01`,
  );
}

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
