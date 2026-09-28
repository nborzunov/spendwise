import type { LedgerSnapshot, Month, User } from "@finance-tracker/domain";
import { loadLedger } from "./api";
import { createMutations } from "./mutations";
import { createScreen } from "./screen.svelte";

export type TicketStore = ReturnType<typeof createTicketStore>;

export type { TransactionInput } from "./mutations";

export function createTicketStore(user: User, initial: LedgerSnapshot) {
  let snapshot = $state(initial);
  let status = $state("");

  function clearStatus(): void {
    status = "";
  }

  function setStatus(message: string): void {
    status = message;
  }

  const screen = createScreen({
    snapshot: () => snapshot,
    refresh: (month) => refresh(month),
    clearStatus,
  });

  async function refresh(month: Month): Promise<void> {
    const next = await loadLedger(month);
    if (!next) {
      status = "Could not load this Month.";
      return;
    }
    snapshot = next;
    screen.followLoadedCategory();
  }

  const mutations = createMutations({
    snapshot: () => snapshot,
    refresh,
    clearStatus,
    setStatus,
    screen,
  });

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
      return screen.page;
    },
    get overlay() {
      return screen.overlay;
    },
    get categoryId() {
      return screen.categoryId;
    },
    get categoryKind() {
      return screen.categoryKind;
    },
    get pick() {
      return screen.pick;
    },
    set pick(next) {
      screen.pick = next;
    },
    get edit() {
      return screen.edit;
    },
    get status() {
      return status;
    },

    go: screen.go,
    openOverlay: screen.openOverlay,
    closeOverlay: screen.closeOverlay,
    openAdd: screen.openAdd,
    openEdit: screen.openEdit,
    openCategory: screen.openCategory,
    shiftMonth: screen.shiftMonth,
    refresh,
    ensurePick: screen.ensurePick,
    get editRow() {
      return screen.editRow;
    },

    mutate: mutations.mutate,
    reorderCategories: mutations.reorderCategories,
    setCategoryArchived: mutations.setCategoryArchived,
    saveCategory: mutations.saveCategory,
    addTransaction: mutations.addTransaction,
    saveEdit: mutations.saveEdit,
    deleteEdit: mutations.deleteEdit,
    saveOpening: mutations.saveOpening,
    saveRecurrent: mutations.saveRecurrent,
    stopRecurrent: mutations.stopRecurrent,
    createCategory: mutations.createCategory,
  };
}
