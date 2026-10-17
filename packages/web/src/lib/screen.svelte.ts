import type { Month } from "@finance-tracker/domain";
import type { MonthView } from "./month-view";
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

export function createScreen(deps: {
  month: () => Month;
  view: () => MonthView | undefined;
  refresh: (month: Month) => Promise<void>;
  clearStatus: () => void;
}) {
  let page = $state<Page>("month");
  let overlay = $state<Overlay>(null);
  let categoryId = $state("");
  let categoryKind = $state<"expense" | "investment">("expense");
  let pick = $state<Pick | null>(null);
  let edit = $state<EditTarget | null>(null);

  function editRow(): TxRow | undefined {
    const target = edit;
    const view = deps.view();
    if (!target || !view) {
      return undefined;
    }
    return visibleTx(view).find((row) => row.kind === target.kind && row.id === target.id);
  }

  function pickStillValid(candidate: Pick): boolean {
    const view = deps.view();
    if (!view) {
      return false;
    }
    if (candidate.kind === "income") {
      return featureOn(view.features, "income");
    }
    if (candidate.kind === "investment") {
      return (
        featureOn(view.features, "investments") &&
        liveCategories(view.investmentCategories).some((category) => category.id === candidate.id)
      );
    }
    return liveCategories(view.categories).some((category) => category.id === candidate.id);
  }

  return {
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
    get editRow(): TxRow | undefined {
      return editRow();
    },

    go(next: Page): void {
      page = next;
      overlay = null;
      deps.clearStatus();
    },
    openOverlay(next: Exclude<Overlay, null>): void {
      overlay = next;
      deps.clearStatus();
    },
    closeOverlay(): void {
      overlay = null;
      deps.clearStatus();
    },
    openAdd(nextPick?: Pick): void {
      overlay = "add";
      deps.clearStatus();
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
      deps.clearStatus();
    },
    openCategory(id: string, kind: "expense" | "investment"): void {
      page = "category";
      categoryId = id;
      categoryKind = kind;
      overlay = null;
      deps.clearStatus();
    },
    async shiftMonth(delta: number): Promise<void> {
      await deps.refresh(addMonths(deps.month(), delta));
    },
    ensurePick(): void {
      if (pick && pickStillValid(pick)) {
        return;
      }
      const view = deps.view();
      if (!view) {
        pick = null;
        return;
      }
      const firstExpense = liveCategories(view.categories)[0];
      if (firstExpense) {
        pick = { kind: "expense", id: firstExpense.id };
        return;
      }
      const firstInvestment = featureOn(view.features, "investments")
        ? liveCategories(view.investmentCategories)[0]
        : undefined;
      if (firstInvestment) {
        pick = { kind: "investment", id: firstInvestment.id };
        return;
      }
      pick = featureOn(view.features, "income") ? { kind: "income" } : null;
    },

    dismissEdit(): void {
      overlay = null;
      edit = null;
    },
    dismissOverlay(): void {
      overlay = null;
    },
    followLoadedCategory(): void {
      if (page !== "category") {
        return;
      }
      const next = deps.view();
      if (!next) {
        page = "month";
        return;
      }
      // A Category can change kind under us, so follow it rather than bouncing to the Month.
      // Archived Categories leave the Month list but still live in category queries, so stay put.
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
    },
  };
}

export type Screen = ReturnType<typeof createScreen>;
