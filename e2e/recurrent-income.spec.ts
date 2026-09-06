import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const apiOrigin = "http://127.0.0.1:3100";

test("a recurrent Income of 3000 shows in this Month without Add Income; the User can stop it", async ({
  page,
  request,
}) => {
  await signIn(page, request, "recurrent@example.com");

  const recurrence = page.getByRole("form", { name: "Recurrent Income" });
  await recurrence.getByLabel("Amount").fill("3000");
  await recurrence.getByLabel("Description").fill("salary");
  await recurrence.getByRole("button", { name: "Save recurrent Income" }).click();

  await expect(page.getByText("Remainder 3000")).toBeVisible();
  const thisMonthIncome = page.getByRole("list", { name: "Income this month" });
  await expect(thisMonthIncome.getByLabel("Description")).toHaveValue("salary");
  await expect(thisMonthIncome.getByLabel("Amount")).toHaveValue("3000");

  await recurrence.getByLabel("Amount").fill("3500");
  await recurrence.getByRole("button", { name: "Save recurrent Income" }).click();
  await expect(page.getByText("Remainder 3500")).toBeVisible();

  await recurrence.getByRole("button", { name: "Stop recurrent Income" }).click();
  await expect(page.getByText("Remainder 0")).toBeVisible();
  await expect(thisMonthIncome.getByLabel("Description")).toHaveCount(0);

  const addIncome = page.getByRole("form", { name: "Add Income" });
  await addIncome.getByLabel("Amount").fill("200");
  await addIncome.getByLabel("Description").fill("gift");
  await addIncome.getByRole("button", { name: "Add Income" }).click();
  await expect(page.getByText("Remainder 200")).toBeVisible();
  await expect(thisMonthIncome.getByLabel("Description")).toHaveValue("gift");
});

test("turning Recurrent Income off hides scheduled Income; one-off Income stays", async ({
  page,
  request,
}) => {
  await signIn(page, request, "recurrent-off@example.com");

  const recurrence = page.getByRole("form", { name: "Recurrent Income" });
  await recurrence.getByLabel("Amount").fill("3000");
  await recurrence.getByLabel("Description").fill("salary");
  await recurrence.getByRole("button", { name: "Save recurrent Income" }).click();

  const addIncome = page.getByRole("form", { name: "Add Income" });
  await addIncome.getByLabel("Amount").fill("200");
  await addIncome.getByLabel("Description").fill("gift");
  await addIncome.getByRole("button", { name: "Add Income" }).click();
  await expect(page.getByText("Remainder 3200")).toBeVisible();

  await page.getByRole("list", { name: "Features" }).getByRole("checkbox", { name: "Recurrent Income" }).uncheck();
  await expect(page.getByRole("form", { name: "Recurrent Income" })).toBeHidden();
  await expect(page.getByText("Remainder 200")).toBeVisible();
  await expect(page.getByRole("list", { name: "Income this month" }).getByLabel("Description")).toHaveValue(
    "gift",
  );
  await expect(page.getByRole("form", { name: "Add Income" })).toBeVisible();

  await page.getByRole("list", { name: "Features" }).getByRole("checkbox", { name: "Recurrent Income" }).check();
  await expect(page.getByRole("form", { name: "Recurrent Income" }).getByLabel("Amount")).toHaveValue("3000");
  await expect(page.getByText("Remainder 3200")).toBeVisible();
});

test("a zero-amount recurrent Income is refused and Remainder stays 0", async ({ page, request }) => {
  await signIn(page, request, "zero-recurrent@example.com");

  const recurrence = page.getByRole("form", { name: "Recurrent Income" });
  await recurrence.getByLabel("Amount").fill("0");
  await recurrence.getByLabel("Description").fill("ghost");
  await recurrence.getByRole("button", { name: "Save recurrent Income" }).click();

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
