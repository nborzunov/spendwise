import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

const { version } = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };

test("Settings opens the version page with the current version and changelog", async ({
  page,
  request,
}) => {
  await signIn(page, request, "version@example.com");
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("button", { name: `Version ${version}` }).click();
  await expect(page.getByRole("heading", { name: version, exact: true })).toBeVisible();
  const notes = page.getByRole("list", { name: `Changes in ${version}` });
  await expect(notes.getByRole("listitem").first()).not.toBeEmpty();
});
