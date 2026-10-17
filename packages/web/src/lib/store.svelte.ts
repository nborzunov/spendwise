import type { Month, User } from "@finance-tracker/domain";
import type { QueryClient } from "@tanstack/svelte-query";
import { loadMonthView } from "./api";
import {
  patchMutationIntoCache,
  refetchAfterMutation,
  removeTransactionFromCache,
  viewFromQueryCache,
} from "./cache";
import { createMutations } from "./mutations";
import type { MonthView } from "./month-view";
import { queryKeys } from "./query-keys";
import { createScreen } from "./screen.svelte";

export type TicketStore = ReturnType<typeof createTicketStore>;

export function createTicketStore(
  user: User,
  initial: MonthView,
  queryClient?: QueryClient,
) {
  let snapshot = $state(initial);
  let status = $state("");

  function clearStatus(): void {
    status = "";
  }

  function setStatus(message: string): void {
    status = message;
  }

  function seedCache(view: MonthView): void {
    if (!queryClient) {
      return;
    }
    const month = view.month;
    queryClient.setQueryData(queryKeys.monthView(month), view);
    queryClient.setQueryData(queryKeys.summary(month), {
      month: view.month,
      opening: view.opening,
      remainder: view.remainder,
      closing: view.closing,
      canSetOpening: view.canSetOpening,
      openingSet: view.openingSet,
      limits: view.limits,
      targets: view.targets,
    });
    queryClient.setQueryData(queryKeys.expenseCategories(), [
      ...view.categories,
      ...view.archivedCategories.filter(
        (category) => !view.categories.some((entry) => entry.id === category.id),
      ),
    ]);
    queryClient.setQueryData(queryKeys.investmentCategories(), [
      ...view.investmentCategories,
      ...view.archivedInvestmentCategories.filter(
        (category) => !view.investmentCategories.some((entry) => entry.id === category.id),
      ),
    ]);
    queryClient.setQueryData(queryKeys.expenses(month), view.expenses);
    queryClient.setQueryData(queryKeys.investments(month), view.investments);
    queryClient.setQueryData(queryKeys.incomes(month), view.incomes);
    queryClient.setQueryData(queryKeys.features(), view.features);
    queryClient.setQueryData(queryKeys.recurrentIncome(), view.recurrentIncome);
  }

  seedCache(initial);

  const screen = createScreen({
    snapshot: () => snapshot,
    refresh: (month) => refresh(month),
    clearStatus,
  });

  function applyCacheToSnapshot(month: Month): boolean {
    if (!queryClient) {
      return false;
    }
    const next = viewFromQueryCache(queryClient, month);
    if (!next) {
      return false;
    }
    snapshot = next;
    queryClient.setQueryData(queryKeys.monthView(month), next);
    screen.followLoadedCategory();
    return true;
  }

  async function refresh(month: Month): Promise<void> {
    if (queryClient) {
      await refetchAfterMutation(queryClient, month, {
        categories: true,
        allTransactions: true,
      });
      if (applyCacheToSnapshot(month)) {
        return;
      }
    }
    const next = await loadMonthView(month, user.timezone);
    if (!next) {
      status = "Could not load this Month.";
      return;
    }
    snapshot = next;
    seedCache(next);
    screen.followLoadedCategory();
  }

  const mutations = createMutations({
    snapshot: () => snapshot,
    clearStatus,
    setStatus,
    screen,
    afterMutation: async (options) => {
      const month = snapshot.month;
      if (queryClient) {
        if (options?.body !== undefined) {
          patchMutationIntoCache(queryClient, month, options.body as Record<string, unknown>);
        }
        if (options?.deleted) {
          removeTransactionFromCache(
            queryClient,
            month,
            options.deleted.kind,
            options.deleted.id,
            options.deleted.categoryId,
          );
        }
        await refetchAfterMutation(queryClient, month, {
          categories: options?.reloadCategories,
          allTransactions: options?.reloadAllTransactions,
        });
        if (applyCacheToSnapshot(month)) {
          return;
        }
      }
      await refresh(month);
    },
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

    /** Re-apply a just-fetched Month after persist restore so a stale IndexedDB cache cannot win. */
    replaceView(view: MonthView): void {
      snapshot = view;
      seedCache(view);
      screen.followLoadedCategory();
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
