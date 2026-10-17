// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, expect, test, vi } from "vitest";
import type { User } from "@finance-tracker/domain";
import type { MonthView } from "../lib/month-view";
import { appVersion, releases } from "../lib/release";
import { createTicketStore } from "../lib/store.svelte";
import SettingsPage from "./SettingsPage.svelte";
import VersionPage from "./VersionPage.svelte";
import ArchivedOverlay from "./overlays/ArchivedOverlay.svelte";

afterEach(() => {
  vi.unstubAllGlobals();
});

const user: User = { id: "u1", email: "ada@example.com", timezone: "UTC" };

function snapshot(): MonthView {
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

test("Settings shows the signed-in email and a sign-out control", () => {
  const store = createTicketStore(user, snapshot());
  render(SettingsPage, { props: { store } });
  expect(screen.getByText("ada@example.com")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
});

test("Settings opens archived Categories in a dialog instead of listing them", async () => {
  const store = createTicketStore(user, {
    ...snapshot(),
    categories: [{ id: "c1", name: "food", defaultLimit: 300, archived: false }],
    archivedCategories: [{ id: "c2", name: "rent", defaultLimit: 900, archived: true }],
    archivedInvestmentCategories: [{ id: "i1", name: "Coins", defaultTarget: 100, archived: true }],
  });
  render(SettingsPage, { props: { store } });
  expect(screen.queryByText("ARCHIVED")).toBeNull();
  expect(screen.queryByRole("button", { name: "rent" })).toBeNull();
  expect(screen.queryByText("food")).toBeNull();
  await fireEvent.click(screen.getByRole("button", { name: "Archived" }));
  expect(store.overlay).toBe("archived");
});

test("Settings hides Archived when none are put aside", () => {
  const store = createTicketStore(user, snapshot());
  render(SettingsPage, { props: { store } });
  expect(screen.queryByRole("button", { name: "Archived" })).toBeNull();
});

test("the archived dialog opens a Category", async () => {
  const store = createTicketStore(user, {
    ...snapshot(),
    archivedCategories: [{ id: "c2", name: "rent", defaultLimit: 900, archived: true }],
    archivedInvestmentCategories: [{ id: "i1", name: "Coins", defaultTarget: 100, archived: true }],
  });
  store.openOverlay("archived");
  render(ArchivedOverlay, { props: { store } });
  expect(screen.getByText("ARCHIVED")).toBeInTheDocument();
  await fireEvent.click(screen.getByRole("button", { name: "rent" }));
  expect(store.page).toBe("category");
  expect(store.categoryId).toBe("c2");
  expect(store.categoryKind).toBe("expense");
  expect(store.overlay).toBeNull();
});

test("Sign out says so when the session cannot be cleared", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve(new Response(null, { status: 500 }))),
  );
  const store = createTicketStore(user, snapshot());
  render(SettingsPage, { props: { store } });
  await fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
  expect(await screen.findByRole("status")).toHaveTextContent("Could not sign out.");
});

test("the version page shows the current version and its changelog", () => {
  const store = createTicketStore(user, snapshot());
  store.go("version");
  render(VersionPage, { props: { store } });
  expect(screen.getByRole("heading", { name: appVersion })).toBeInTheDocument();
  const notes = screen.getByRole("list", { name: `Changes in ${appVersion}` });
  expect(notes).toHaveTextContent(releases[0].changes[0]);
});
