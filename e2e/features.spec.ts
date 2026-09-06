import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const apiOrigin = "http://127.0.0.1:3100";

test("Settings lists Features; turning Limits off hides overspend and it does not apply", async ({
  page,
  request,
}) => {
  await signIn(page, request, "features@example.com");

  const features = page.getByRole("list", { name: "Features" });
  await expect(features.getByRole("checkbox", { name: "Limits" })).toBeChecked();
  await expect(features.getByRole("checkbox", { name: "Income", exact: true })).toBeChecked();
  await expect(features.getByRole("checkbox", { name: "Investments" })).toBeChecked();
  await expect(features.getByRole("checkbox", { name: "Cash" })).toBeChecked();
  await expect(features.getByRole("checkbox", { name: "Recurrent Income" })).toBeChecked();
  await expect(features.getByRole("checkbox", { name: "Auth" })).toHaveCount(0);
  await expect(features.getByRole("checkbox", { name: "Expense Categories" })).toHaveCount(0);

  await page.getByRole("textbox", { name: "Name" }).fill("Groceries");
  await page.getByLabel("Default Limit").fill("400");
  await page.getByRole("button", { name: "Add Category" }).click();
  await page.getByRole("form", { name: "Add Expense" }).getByLabel("Amount").fill("450");
  await page.getByRole("form", { name: "Add Expense" }).getByLabel("Description").fill("market");
  await page.getByRole("button", { name: "Add Expense" }).click();
  await expect(page.getByRole("list", { name: "Limits this month" })).toContainText("overspend");

  await features.getByRole("checkbox", { name: "Limits" }).uncheck();
  await expect(page.getByRole("list", { name: "Limits this month" })).toBeHidden();
  await expect(page.getByText("overspend")).toHaveCount(0);
  await expect(page.getByLabel("Default Limit")).toBeHidden();
  await expect(page.getByRole("list", { name: "Expense Categories" })).toBeVisible();
  await expect(page.getByRole("form", { name: "Add Expense" })).toBeVisible();

  await features.getByRole("checkbox", { name: "Cash" }).uncheck();
  await expect(page.getByText("Opening 0")).toBeHidden();
  await expect(page.getByRole("form", { name: "Set Opening" })).toBeHidden();

  await features.getByRole("checkbox", { name: "Investments" }).uncheck();
  await expect(page.getByRole("form", { name: "Add Investment", exact: true })).toBeHidden();
  await expect(page.getByRole("list", { name: "Investment Categories" })).toBeHidden();

  await features.getByRole("checkbox", { name: "Recurrent Income" }).uncheck();
  await expect(features.getByRole("checkbox", { name: "Recurrent Income" })).not.toBeChecked();
});

test("turning Income off hides Remainder; Expenses stay", async ({ page, request }) => {
  await signIn(page, request, "features-income@example.com");

  await page.getByRole("textbox", { name: "Name" }).fill("Groceries");
  await page.getByLabel("Default Limit").fill("400");
  await page.getByRole("button", { name: "Add Category" }).click();

  const addIncome = page.getByRole("form", { name: "Add Income" });
  await addIncome.getByLabel("Amount").fill("3000");
  await addIncome.getByLabel("Description").fill("salary");
  await addIncome.getByRole("button", { name: "Add Income" }).click();
  await expect(page.getByText("Remainder 3000")).toBeVisible();

  await page
    .getByRole("list", { name: "Features" })
    .getByRole("checkbox", { name: "Income", exact: true })
    .uncheck();
  await expect(page.getByText("Remainder 3000")).toHaveCount(0);
  await expect(page.getByRole("form", { name: "Add Income" })).toBeHidden();
  await expect(page.getByRole("form", { name: "Add Expense" })).toBeVisible();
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

  const limits = page.getByRole("list", { name: "Features" }).getByRole("checkbox", { name: "Limits" });
  await limits.uncheck();
  await expect(limits).toBeChecked();
  await expect(page.getByRole("status").last()).toContainText("Could not save");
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
