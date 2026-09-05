import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const apiOrigin = "http://127.0.0.1:3100";

test("Groceries Limit 400 and spend 450 shows overspend; overriding this Month does not change the default", async ({
  page,
  request,
}) => {
  await signIn(page, request, "limits@example.com");

  await page.getByRole("textbox", { name: "Name" }).fill("Groceries");
  await page.getByLabel("Default Limit").fill("400");
  await page.getByRole("button", { name: "Add Category" }).click();
  await expect(page.getByRole("list", { name: "Expense Categories" }).getByLabel("Default Limit")).toHaveValue(
    "400",
  );

  await page.getByRole("form", { name: "Add Expense" }).getByLabel("Amount").fill("450");
  await page.getByRole("form", { name: "Add Expense" }).getByLabel("Description").fill("market");
  await page.getByRole("button", { name: "Add Expense" }).click();

  const thisMonthLimits = page.getByRole("list", { name: "Limits this month" });
  await expect(thisMonthLimits).toContainText("overspend");
  await expect(thisMonthLimits.getByLabel("This Month's Limit")).toHaveValue("400");

  await thisMonthLimits.getByLabel("This Month's Limit").fill("500");
  await thisMonthLimits.getByRole("button", { name: "Save this Month's Limit" }).click();
  await expect(thisMonthLimits).not.toContainText("overspend");
  await expect(thisMonthLimits.getByLabel("This Month's Limit")).toHaveValue("500");
  await expect(page.getByRole("list", { name: "Expense Categories" }).getByLabel("Default Limit")).toHaveValue(
    "400",
  );
});

test("a negative Limit is refused and no Category is created", async ({ page, request }) => {
  await signIn(page, request, "bad-limit@example.com");

  await page.getByRole("textbox", { name: "Name" }).fill("Groceries");
  await page.getByLabel("Default Limit").fill("-1");
  await page.getByRole("button", { name: "Add Category" }).click();

  await expect(page.getByRole("status").last()).toContainText("limit must not be negative");
  await expect(page.getByRole("list", { name: "Expense Categories" }).getByLabel("Name")).toHaveCount(0);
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
