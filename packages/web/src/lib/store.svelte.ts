import type { Feature, Month, User } from "@finance-tracker/domain";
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
import { seedEntityCaches } from "./queries";
import { createScreen } from "./screen.svelte";

export type TicketStore = ReturnType<typeof createTicketStore>;

export function createTicketStore(user: User, initial: MonthView, queryClient: QueryClient) {
  let month = $state(initial.month);
  let status = $state("");

  function clearStatus(): void {
    status = "";
  }

  function setStatus(message: string): void {
    status = message;
  }

  seedEntityCaches(queryClient, initial);

  const screen = createScreen({
    month: () => month,
    view: () => viewFromQueryCache(queryClient, month),
    refresh: (next) => refresh(next),
    clearStatus,
  });

  async function refresh(next: Month): Promise<void> {
    // Load the next Month's keys before flipping store.month so query-bound screens
    // do not flash empty lists for the new key.
    await refetchAfterMutation(queryClient, next, {
      categories: true,
      allTransactions: true,
    });
    if (viewFromQueryCache(queryClient, next)) {
      month = next;
      screen.followLoadedCategory();
      return;
    }
    const loaded = await loadMonthView(next, user.timezone);
    if (!loaded) {
      status = "Could not load this Month.";
      return;
    }
    seedEntityCaches(queryClient, loaded);
    month = loaded.month;
    screen.followLoadedCategory();
  }

  const mutations = createMutations({
    month: () => month,
    features: () => queryClient.getQueryData<Feature[]>(queryKeys.features()) ?? [],
    clearStatus,
    setStatus,
    screen,
    afterMutation: async (options) => {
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
      if (!viewFromQueryCache(queryClient, month)) {
        await refresh(month);
        return;
      }
      screen.followLoadedCategory();
    },
  });

  return {
    get user() {
      return user;
    },
    get month(): Month {
      return month;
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

    /** Re-seed entity caches after persist restore so a stale IndexedDB cache cannot win. */
    seedFromNetwork(view: MonthView): void {
      seedEntityCaches(queryClient, view);
      month = view.month;
      screen.followLoadedCategory();
    },

    /** Point at a Month already present in the query cache (offline persist restore). */
    adoptCachedMonth(next: Month): void {
      month = next;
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
