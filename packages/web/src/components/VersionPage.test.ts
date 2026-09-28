// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/svelte";
import { expect, test } from "vitest";
import type { LedgerSnapshot, User } from "@finance-tracker/domain";
import { appVersion, releases } from "../lib/release";
import { createTicketStore } from "../lib/store.svelte";
import SettingsPage from "./SettingsPage.svelte";
import VersionPage from "./VersionPage.svelte";

const user: User = { id: "u1", email: "ada@example.com", timezone: "UTC" };

function snapshot(): LedgerSnapshot {
  return {
    month: { year: 2026, month: 9 },
    categories: [],
    investmentCategories: [],
    archivedCategories: [],
    archivedInvestmentCategories: [],
    expenses: [],
    investments: [],
    incomes: [],
    recurrentIncome: null,
    opening: 0,
    remainder: 0,
    closing: 0,
    canSetOpening: false,
    openingSet: false,
    limits: [],
    targets: [],
    features: [],
  };
}

test("Settings opens the version page", async () => {
  const store = createTicketStore(user, snapshot());
  render(SettingsPage, { props: { store } });
  await fireEvent.click(screen.getByRole("button", { name: `Version ${appVersion}` }));
  expect(store.page).toBe("version");
});

test("the version page shows the current version and its changelog", () => {
  const store = createTicketStore(user, snapshot());
  store.go("version");
  render(VersionPage, { props: { store } });
  expect(screen.getByRole("heading", { name: appVersion })).toBeInTheDocument();
  const notes = screen.getByRole("list", { name: `Changes in ${appVersion}` });
  expect(notes).toHaveTextContent(releases[0].changes[0]);
});
