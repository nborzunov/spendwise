import { expect, test } from "@playwright/test";
import { addTransaction, expectStatus, featureButton, monthCommand, signIn } from "./helpers";

test("a recurrent Income of 3000 counts in this Month and is read-only on Transactions", async ({
  page,
  request,
}) => {
  await signIn(page, request, "recurrent@example.com");
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Add Recurrent Income" }).click();
  const sheet = page.getByRole("form", { name: "Recurrent Income" });
  await sheet.getByLabel("Amount").fill("3000");
  await sheet.getByLabel("Description").fill("salary");
  await sheet.getByRole("button", { name: "Save" }).click();

  await monthCommand(page).click();
  await expect(page.getByText("3,000 / 0")).toBeVisible();
  await expect(page.getByText("3,000", { exact: true }).first()).toBeVisible();

  await page.getByRole("button", { name: "Transactions" }).click();
  await expect(page.getByText("salary")).toBeVisible();
  await expect(page.getByRole("button", { name: /salary/ })).toHaveCount(0);

  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("button", { name: /salary/ }).click();
  const edit = page.getByRole("form", { name: "Recurrent Income" });
  await edit.getByLabel("Amount").fill("3500");
  await edit.getByRole("button", { name: "Save" }).click();
  await monthCommand(page).click();
  await expect(page.getByText("3,500 / 0")).toBeVisible();

  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("button", { name: /salary/ }).click();
  await page.getByRole("form", { name: "Recurrent Income" }).getByRole("button", { name: "Stop" }).click();
  await monthCommand(page).click();
  await expect(page.getByText("0 / 0")).toBeVisible();

  await addTransaction(page, {
    amount: "200",
    description: "gift",
    pick: "Income",
    submit: "Add Income",
  });
  await expect(page.getByText("200 / 0")).toBeVisible();
});

test("turning Recurrent Income off hides scheduled Income; one-off Income stays", async ({
  page,
  request,
}) => {
  await signIn(page, request, "recurrent-off@example.com");
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Add Recurrent Income" }).click();
  const sheet = page.getByRole("form", { name: "Recurrent Income" });
  await sheet.getByLabel("Amount").fill("3000");
  await sheet.getByLabel("Description").fill("salary");
  await sheet.getByRole("button", { name: "Save" }).click();

  await monthCommand(page).click();
  await addTransaction(page, {
    amount: "200",
    description: "gift",
    pick: "Income",
    submit: "Add Income",
  });
  await expect(page.getByText("3,200 / 0")).toBeVisible();

  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("form", { name: "Recurrent Income" })).toHaveCount(0);
  await featureButton(page, "Recurrent Income", "ON").click();
  await expect(page.getByRole("button", { name: "Add Recurrent Income" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /salary/ })).toHaveCount(0);
  await monthCommand(page).click();
  await expect(page.getByText("200 / 0")).toBeVisible();

  await page.getByRole("button", { name: "Settings" }).click();
  await featureButton(page, "Recurrent Income", "OFF").click();
  await expect(page.getByRole("button", { name: /salary/ })).toBeVisible();
  await monthCommand(page).click();
  await expect(page.getByText("3,200 / 0")).toBeVisible();
});

test("a zero-amount recurrent Income is refused", async ({ page, request }) => {
  await signIn(page, request, "zero-recurrent@example.com");
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Add Recurrent Income" }).click();
  const sheet = page.getByRole("form", { name: "Recurrent Income" });
  await sheet.getByLabel("Amount").fill("0");
  await sheet.getByLabel("Description").fill("ghost");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(expectStatus(page)).toContainText("greater than zero");
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await monthCommand(page).click();
  await expect(page.getByText("0 / 0")).toBeVisible();
});
