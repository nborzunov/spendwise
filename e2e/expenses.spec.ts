import { expect, test } from "@playwright/test";
import { addExpenseCategory, addTransaction, categoryButton, expectStatus, signIn } from "./helpers";

test("empty home still offers Add and does not hide Investments or the footer", async ({
  page,
  request,
}) => {
  await signIn(page, request, "empty-home@example.com");
  await expect(page.getByText("No Expense Categories yet.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add Expense Category" })).toBeVisible();
  await expect(page.getByText("Investment", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add Investment Category" })).toBeVisible();
  await expect(page.getByText("Closing", { exact: true })).toBeVisible();
  await expect(page.getByText("Opening is Cash in.")).toHaveCount(0);
  const paper = page.locator(".thermal");
  const rule = page.locator(".dash").first();
  const paperBox = await paper.boundingBox();
  const ruleBox = await rule.boundingBox();
  expect(paperBox && ruleBox).toBeTruthy();
  expect(ruleBox!.x).toBeGreaterThan(paperBox!.x + 8);
  expect(ruleBox!.x + ruleBox!.width).toBeLessThan(paperBox!.x + paperBox!.width - 8);
  const emptyInvest = page.getByText("No Investment Categories yet.");
  const emptyBox = await emptyInvest.boundingBox();
  const closingBox = await page.getByText("Closing", { exact: true }).boundingBox();
  expect(emptyBox && closingBox).toBeTruthy();
  expect(closingBox!.y).toBeGreaterThan(emptyBox!.y);
  expect(closingBox!.y - emptyBox!.y).toBeLessThan(160);
  const endBox = await page.locator(".ticket-end").boundingBox();
  expect(endBox).toBeTruthy();
  expect(endBox!.y).toBeGreaterThan(closingBox!.y);
  expect(paperBox!.y + paperBox!.height - (endBox!.y + endBox!.height)).toBeLessThan(48);
});

test("a signed-in User can add an Expense to a Category and see used / cap", async ({
  page,
  request,
}) => {
  await signIn(page, request, "ledger@example.com");
  await addExpenseCategory(page, "Groceries", "400");
  await expect(categoryButton(page, "Groceries")).toContainText("0 / 400");

  await addTransaction(page, {
    amount: "12.5",
    description: "market",
    submit: "Add Expense",
  });
  await expect(categoryButton(page, "Groceries")).toContainText("12.5 / 400");

  await page.getByRole("button", { name: "Transactions" }).click();
  await expect(page.getByRole("button", { name: /market/ })).toBeVisible();
  await page.getByRole("button", { name: /market/ }).click();
  const edit = page.getByRole("form", { name: "Edit Transaction" });
  await edit.getByLabel("Description").fill("weekly shop");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: /weekly shop/ })).toBeVisible();

  await page.getByRole("button", { name: /weekly shop/ }).click();
  const remove = page.getByRole("form", { name: "Edit Transaction" }).getByRole("button", { name: "Delete" });
  const save = page.getByRole("form", { name: "Edit Transaction" }).getByRole("button", { name: "Save" });
  const saveBox = await save.boundingBox();
  const deleteBox = await remove.boundingBox();
  expect(saveBox && deleteBox).toBeTruthy();
  expect(deleteBox!.y).toBeGreaterThan(saveBox!.y + saveBox!.height / 2);
  await remove.click();
  await expect(page.getByText("No Transactions.")).toBeVisible();
});

test("tapping Add again before the Expense saves records it once", async ({ page, request }) => {
  await signIn(page, request, "double-add@example.com");
  await addExpenseCategory(page, "Groceries", "400");

  let releaseSave = () => {};
  const saveHeld = new Promise<void>((resolve) => {
    releaseSave = resolve;
  });
  await page.route("**/expenses", async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    await saveHeld;
    await route.continue();
  });

  try {
    await page.getByRole("button", { name: "Add", exact: true }).click();
    const sheet = page.getByRole("form", { name: "Add Transaction" });
    await sheet.getByLabel("Amount").fill("12.5");
    await sheet.getByLabel("Description").fill("market");
    const add = sheet.getByRole("button", { name: "Add Expense", exact: true });
    await add.click();
    await add.click();
    releaseSave();

    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(categoryButton(page, "Groceries")).toContainText("12.5 / 400");
    await page.getByRole("button", { name: "Transactions" }).click();
    await expect(page.getByRole("button", { name: /market/ })).toHaveCount(1);
  } finally {
    releaseSave();
  }
});

test("Add Transaction does not leave an empty Investment block", async ({ page, request }) => {
  await signIn(page, request, "add-empty-invest@example.com");
  await addExpenseCategory(page, "Groceries", "400");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Groceries Expense" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Groceries Expense" })).toHaveAttribute("aria-current", "true");
  await expect(dialog.getByText("Chosen:")).toHaveCount(0);
  await expect(dialog.getByText("chosen")).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Income", exact: true })).toBeVisible();
  await expect(dialog.locator(".dash + .dash")).toHaveCount(0);
});

test("changing Category keeps the Amount that was just typed", async ({ page, request }) => {
  await signIn(page, request, "amount-keeps@example.com");
  await addExpenseCategory(page, "Groceries", "400");
  await addExpenseCategory(page, "Transit", "100");

  await page.getByRole("button", { name: "Add", exact: true }).click();
  const sheet = page.getByRole("form", { name: "Add Transaction" });
  await sheet.getByLabel("Amount").fill("12,5");
  await sheet.getByLabel("Description").fill("market");
  await page.getByRole("dialog").getByRole("button", { name: /^Transit/ }).click();

  await expect(sheet.getByLabel("Amount")).toHaveValue("12,5");
  await expect(sheet.getByLabel("Description")).toHaveValue("market");
  await sheet.getByRole("button", { name: "Add Expense", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(categoryButton(page, "Transit")).toContainText("12.5 / 100");
  await expect(categoryButton(page, "Groceries")).toContainText("0 / 400");
});

test("a signed-in User can move an Expense to another Category", async ({ page, request }) => {
  await signIn(page, request, "move-expense@example.com");
  await addExpenseCategory(page, "Groceries", "400");
  await addExpenseCategory(page, "Transit", "100");
  await addTransaction(page, {
    amount: "12.5",
    description: "market",
    pick: "Groceries",
    submit: "Add Expense",
  });
  await expect(categoryButton(page, "Groceries")).toContainText("12.5 / 400");
  await expect(categoryButton(page, "Transit")).toContainText("0 / 100");

  await page.getByRole("button", { name: "Transactions" }).click();
  await page.getByRole("button", { name: /market/ }).click();
  const edit = page.getByRole("dialog");
  await expect(edit.getByRole("button", { name: "Groceries Expense" })).toHaveAttribute(
    "aria-current",
    "true",
  );
  await edit.getByRole("button", { name: "Transit Expense" }).click();
  await expect(edit.getByRole("button", { name: "Transit Expense" })).toHaveAttribute(
    "aria-current",
    "true",
  );
  await expect(edit.getByRole("button", { name: "Groceries Expense" })).not.toHaveAttribute(
    "aria-current",
  );
  await edit.getByRole("form", { name: "Edit Transaction" }).getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.getByRole("button", { name: "Month", exact: true }).click();
  await expect(categoryButton(page, "Groceries")).toContainText("0 / 400");
  await expect(categoryButton(page, "Transit")).toContainText("12.5 / 100");

  await page.getByRole("button", { name: "Transactions" }).click();
  await page.getByRole("button", { name: /market/ }).click();
  const again = page.getByRole("dialog");
  await expect(again.getByRole("button", { name: "Transit Expense" })).toHaveAttribute(
    "aria-current",
    "true",
  );
  await expect(again.getByRole("button", { name: "Groceries Expense" })).not.toHaveAttribute(
    "aria-current",
  );
});

test("a refused edit does not move an Expense to another Category", async ({ page, request }) => {
  await signIn(page, request, "move-expense-refused@example.com");
  await addExpenseCategory(page, "Groceries", "400");
  await addExpenseCategory(page, "Transit", "100");
  await addTransaction(page, {
    amount: "12.5",
    description: "market",
    pick: "Groceries",
    submit: "Add Expense",
  });

  await page.getByRole("button", { name: "Transactions" }).click();
  await page.getByRole("button", { name: /market/ }).click();
  const edit = page.getByRole("dialog");
  await edit.getByRole("button", { name: "Transit Expense" }).click();
  await edit.getByRole("form", { name: "Edit Transaction" }).getByLabel("Amount").fill("0");
  await edit.getByRole("form", { name: "Edit Transaction" }).getByRole("button", { name: "Save" }).click();
  await expect(expectStatus(page)).toContainText("greater than zero");
  await edit.getByRole("button", { name: "Close" }).click();

  await page.getByRole("button", { name: "Month", exact: true }).click();
  await expect(categoryButton(page, "Groceries")).toContainText("12.5 / 400");
  await expect(categoryButton(page, "Transit")).toContainText("0 / 100");
});

test("a zero-amount Expense is refused and does not appear in this Month", async ({
  page,
  request,
}) => {
  await signIn(page, request, "zero@example.com");
  await addExpenseCategory(page, "Groceries", "400");
  await addTransaction(page, { amount: "0", description: "ghost", submit: "Add Expense" });
  await expect(expectStatus(page)).toContainText("greater than zero");
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Transactions" }).click();
  await expect(page.getByText("No Transactions.")).toBeVisible();
});
