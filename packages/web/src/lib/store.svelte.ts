import type { LedgerSnapshot, Month, User } from "@finance-tracker/domain";
import { addMonths } from "./format";
import {
  featureOn,
  liveCategories,
  visibleTx,
  type EditTarget,
  type Overlay,
  type Page,
  type Pick,
  type TxRow,
} from "./ledger";
import { loadLedger, sendMutation, type MutationRequest } from "./api";

export type TicketStore = ReturnType<typeof createTicketStore>;

export type TransactionInput = {
  amount: number;
  date: string;
  description: string;
  categoryId?: string;
};

export function createTicketStore(user: User, initial: LedgerSnapshot) {
  let snapshot = $state(initial);
  let page = $state<Page>("month");
  let overlay = $state<Overlay>(null);
  let categoryId = $state("");
  let categoryKind = $state<"expense" | "investment">("expense");
  let pick = $state<Pick | null>(null);
  let edit = $state<EditTarget | null>(null);
  let status = $state("");

  async function refresh(month: Month): Promise<void> {
    const next = await loadLedger(month);
    if (!next) {
      status = "Could not load this Month.";
      return;
    }
    snapshot = next;
    if (page === "category") {
      // A Category can change kind under us, so follow it rather than bouncing to the Month.
      // Archived Categories leave the Month list but still live on the snapshot, so stay put.
      if (
        next.categories.some((category) => category.id === categoryId) ||
        next.archivedCategories.some((category) => category.id === categoryId)
      ) {
        categoryKind = "expense";
      } else if (
        next.investmentCategories.some((category) => category.id === categoryId) ||
        next.archivedInvestmentCategories.some((category) => category.id === categoryId)
      ) {
        categoryKind = "investment";
      } else {
        page = "month";
      }
    }
  }

  async function mutate(
    url: string,
    request: MutationRequest,
    options?: { deferRefresh?: boolean },
  ): Promise<boolean> {
    status = "";
    const result = await sendMutation(url, request);
    if (!result.ok) {
      status = result.error;
      return false;
    }
    if (options?.deferRefresh) {
      return true;
    }
    overlay = null;
    edit = null;
    await refresh(snapshot.month);
    return true;
  }

  function editRow(): TxRow | undefined {
    if (!edit) {
      return undefined;
    }
    return visibleTx(snapshot).find((row) => row.kind === edit!.kind && row.id === edit!.id);
  }

  function pickStillValid(candidate: Pick): boolean {
    if (candidate.kind === "income") {
      return featureOn(snapshot, "income");
    }
    if (candidate.kind === "investment") {
      return (
        featureOn(snapshot, "investments") &&
        liveCategories(snapshot.investmentCategories).some((category) => category.id === candidate.id)
      );
    }
    return liveCategories(snapshot.categories).some((category) => category.id === candidate.id);
  }

  return {
    get user() {
      return user;
    },
    get snapshot() {
      return snapshot;
    },
    get month(): Month {
      return snapshot.month;
    },
    get page() {
      return page;
    },
    get overlay() {
      return overlay;
    },
    get categoryId() {
      return categoryId;
    },
    get categoryKind() {
      return categoryKind;
    },
    get pick() {
      return pick;
    },
    set pick(next: Pick | null) {
      pick = next;
    },
    get edit() {
      return edit;
    },
    get status() {
      return status;
    },

    go(next: Page): void {
      page = next;
      overlay = null;
      status = "";
    },
    openOverlay(next: Exclude<Overlay, null>): void {
      overlay = next;
      status = "";
    },
    closeOverlay(): void {
      overlay = null;
      status = "";
    },
    openAdd(nextPick?: Pick): void {
      overlay = "add";
      status = "";
      const chosen =
        nextPick ??
        (page === "category"
          ? categoryKind === "investment"
            ? { kind: "investment" as const, id: categoryId }
            : { kind: "expense" as const, id: categoryId }
          : undefined);
      // Archived Categories are not offered when adding, so do not preselect one.
      if (chosen && pickStillValid(chosen)) {
        pick = chosen;
      }
    },
    openEdit(target: EditTarget): void {
      edit = target;
      overlay = "edit";
      status = "";
    },
    openCategory(id: string, kind: "expense" | "investment"): void {
      page = "category";
      categoryId = id;
      categoryKind = kind;
      overlay = null;
      status = "";
    },
    async shiftMonth(delta: number): Promise<void> {
      await refresh(addMonths(snapshot.month, delta));
    },
    refresh,
    mutate,

    async reorderCategories(kind: "expense" | "investment", ids: string[]): Promise<void> {
      await mutate("/category-order", { method: "PUT", body: { kind, ids } });
    },

    async setCategoryArchived(archived: boolean): Promise<void> {
      await mutate(`/categories/${categoryId}/archived`, { method: "PATCH", body: { archived } });
    },

    async saveCategory(input: {
      name: string;
      cap: number;
      defaultCap: number;
      kind?: "expense" | "investment";
    }): Promise<void> {
      const month = snapshot.month;
      const limitsOn = featureOn(snapshot, "limits");
      const kind = input.kind ?? categoryKind;
      // A kind change lands on its own. Once it has, a later step failing still
      // leaves the server ahead of us, so reload rather than keep a stale snapshot.
      let moved = false;
      if (kind !== categoryKind) {
        if (
          !(await mutate(
            `/categories/${categoryId}/kind`,
            { method: "PATCH", body: { kind } },
            { deferRefresh: true },
          ))
        ) {
          return;
        }
        moved = true;
      }
      const named =
        kind === "investment"
          ? await mutate(
              `/investment-categories/${categoryId}`,
              { method: "PATCH", body: { name: input.name, defaultTarget: input.defaultCap } },
              { deferRefresh: true },
            )
          : await mutate(
              `/expense-categories/${categoryId}`,
              {
                method: "PATCH",
                body: limitsOn
                  ? { name: input.name, defaultLimit: input.defaultCap }
                  : { name: input.name },
              },
              { deferRefresh: true },
            );
      let capped = named;
      if (named && kind === "investment") {
        capped = await mutate(
          `/month-targets/${categoryId}`,
          { method: "PATCH", body: { target: input.cap, year: month.year, month: month.month } },
          { deferRefresh: true },
        );
      } else if (named && limitsOn) {
        capped = await mutate(
          `/month-limits/${categoryId}`,
          { method: "PATCH", body: { limit: input.cap, year: month.year, month: month.month } },
          { deferRefresh: true },
        );
      }
      if (capped) {
        overlay = null;
      }
      if (capped || moved) {
        await refresh(month);
      }
    },

    get editRow(): TxRow | undefined {
      return editRow();
    },

    ensurePick(): void {
      if (pick && pickStillValid(pick)) {
        return;
      }
      const firstExpense = liveCategories(snapshot.categories)[0];
      if (firstExpense) {
        pick = { kind: "expense", id: firstExpense.id };
        return;
      }
      const firstInvestment = featureOn(snapshot, "investments")
        ? liveCategories(snapshot.investmentCategories)[0]
        : undefined;
      if (firstInvestment) {
        pick = { kind: "investment", id: firstInvestment.id };
        return;
      }
      pick = featureOn(snapshot, "income") ? { kind: "income" } : null;
    },

    async addTransaction(input: TransactionInput): Promise<void> {
      if (!pick) {
        status = "Choose a Category or Income.";
        return;
      }
      if (pick.kind === "income") {
        await mutate("/incomes", { method: "POST", body: { ...input } });
        return;
      }
      await mutate(pick.kind === "investment" ? "/investments" : "/expenses", {
        method: "POST",
        body: { ...input, categoryId: pick.id },
      });
    },

    async saveEdit(input: TransactionInput): Promise<void> {
      const row = editRow();
      if (!row) {
        return;
      }
      if (row.kind === "income") {
        await mutate(`/incomes/${row.id}`, {
          method: "PATCH",
          body: { amount: input.amount, date: input.date, description: input.description },
        });
        return;
      }
      await mutate(row.kind === "investment" ? `/investments/${row.id}` : `/expenses/${row.id}`, {
        method: "PATCH",
        body: {
          amount: input.amount,
          date: input.date,
          description: input.description,
          categoryId: input.categoryId || row.categoryId,
        },
      });
    },

    async deleteEdit(): Promise<void> {
      const row = editRow();
      if (!row || row.id.startsWith("recurrent:")) {
        return;
      }
      const path =
        row.kind === "income"
          ? `/incomes/${row.id}`
          : row.kind === "investment"
            ? `/investments/${row.id}`
            : `/expenses/${row.id}`;
      await mutate(path, { method: "DELETE" });
    },

    async saveOpening(opening: number): Promise<void> {
      await mutate("/opening", { method: "PUT", body: { opening } });
    },

    async saveRecurrent(input: { amount: number; description: string }): Promise<void> {
      await mutate("/recurrent-income", { method: "PUT", body: { ...input } });
    },

    async stopRecurrent(): Promise<void> {
      await mutate("/recurrent-income", { method: "DELETE" });
    },

    async createCategory(kind: "expense" | "investment", input: { name: string; cap: number }): Promise<void> {
      const cap = Number.isFinite(input.cap) ? input.cap : 0;
      if (kind === "investment") {
        await mutate("/investment-categories", {
          method: "POST",
          body: { name: input.name, defaultTarget: cap },
        });
        return;
      }
      const body: Record<string, unknown> = { name: input.name };
      if (featureOn(snapshot, "limits")) {
        body.defaultLimit = cap;
      }
      await mutate("/expense-categories", { method: "POST", body });
    },
  };
}
