import type { Month } from "@finance-tracker/domain";
import type { MonthView } from "./month-view";
import { sendMutation, type MutationRequest } from "./api";
import { featureOn } from "./ledger";
import type { Screen } from "./screen.svelte";

type TransactionInput = {
  amount: number;
  date: string;
  description: string;
  categoryId?: string;
};

export function createMutations(deps: {
  snapshot: () => MonthView;
  refresh: (month: Month) => Promise<void>;
  clearStatus: () => void;
  setStatus: (message: string) => void;
  screen: Screen;
}) {
  async function mutate(
    url: string,
    request: MutationRequest,
    options?: { deferRefresh?: boolean },
  ): Promise<boolean> {
    deps.clearStatus();
    const result = await sendMutation(url, request);
    if (!result.ok) {
      deps.setStatus(result.error);
      return false;
    }
    if (options?.deferRefresh) {
      return true;
    }
    deps.screen.dismissEdit();
    await deps.refresh(deps.snapshot().month);
    return true;
  }

  async function recordKindChange(
    categoryId: string,
    kind: "expense" | "investment",
  ): Promise<"unchanged" | "moved" | "failed"> {
    if (kind === deps.screen.categoryKind) {
      return "unchanged";
    }
    const ok = await mutate(
      `/categories/${categoryId}/kind`,
      { method: "PATCH", body: { kind } },
      { deferRefresh: true },
    );
    return ok ? "moved" : "failed";
  }

  async function recordCategoryName(
    categoryId: string,
    kind: "expense" | "investment",
    input: { name: string; defaultCap: number },
  ): Promise<boolean> {
    if (kind === "investment") {
      return mutate(
        `/investment-categories/${categoryId}`,
        { method: "PATCH", body: { name: input.name, defaultTarget: input.defaultCap } },
        { deferRefresh: true },
      );
    }
    const limitsOn = featureOn(deps.snapshot(), "limits");
    return mutate(
      `/expense-categories/${categoryId}`,
      {
        method: "PATCH",
        body: limitsOn
          ? { name: input.name, defaultLimit: input.defaultCap }
          : { name: input.name },
      },
      { deferRefresh: true },
    );
  }

  async function recordMonthCap(
    categoryId: string,
    kind: "expense" | "investment",
    cap: number,
    month: Month,
  ): Promise<boolean> {
    if (kind === "investment") {
      return mutate(
        `/month-targets/${categoryId}`,
        { method: "PATCH", body: { target: cap, year: month.year, month: month.month } },
        { deferRefresh: true },
      );
    }
    if (!featureOn(deps.snapshot(), "limits")) {
      return true;
    }
    return mutate(
      `/month-limits/${categoryId}`,
      { method: "PATCH", body: { limit: cap, year: month.year, month: month.month } },
      { deferRefresh: true },
    );
  }

  async function finishCategorySave(capped: boolean, moved: boolean, month: Month): Promise<void> {
    if (capped) {
      deps.screen.dismissOverlay();
    }
    // A kind change lands on its own. Once it has, a later step failing still
    // leaves the server ahead of us, so reload rather than keep a stale snapshot.
    if (capped || moved) {
      await deps.refresh(month);
    }
  }

  let adding = false;
  let creating = false;

  return {
    mutate,

    async reorderCategories(kind: "expense" | "investment", ids: string[]): Promise<void> {
      await mutate("/category-order", { method: "PUT", body: { kind, ids } });
    },

    async setCategoryArchived(archived: boolean): Promise<void> {
      await mutate(`/categories/${deps.screen.categoryId}/archived`, {
        method: "PATCH",
        body: { archived },
      });
    },

    async saveCategory(input: {
      name: string;
      cap: number;
      defaultCap: number;
      kind?: "expense" | "investment";
    }): Promise<void> {
      const month = deps.snapshot().month;
      const kind = input.kind ?? deps.screen.categoryKind;
      const categoryId = deps.screen.categoryId;
      const kindChange = await recordKindChange(categoryId, kind);
      if (kindChange === "failed") {
        return;
      }
      const named = await recordCategoryName(categoryId, kind, input);
      const capped = named && (await recordMonthCap(categoryId, kind, input.cap, month));
      await finishCategorySave(Boolean(capped), kindChange === "moved", month);
    },

    async addTransaction(input: TransactionInput): Promise<void> {
      if (adding) {
        return;
      }
      const pick = deps.screen.pick;
      if (!pick) {
        deps.setStatus("Choose a Category or Income.");
        return;
      }
      adding = true;
      try {
        if (pick.kind === "income") {
          await mutate("/incomes", { method: "POST", body: { ...input } });
          return;
        }
        await mutate(pick.kind === "investment" ? "/investments" : "/expenses", {
          method: "POST",
          body: { ...input, categoryId: pick.id },
        });
      } finally {
        adding = false;
      }
    },

    async saveEdit(input: TransactionInput): Promise<void> {
      const row = deps.screen.editRow;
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
      const row = deps.screen.editRow;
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

    async createCategory(
      kind: "expense" | "investment",
      input: { name: string; cap: number },
    ): Promise<void> {
      if (creating) {
        return;
      }
      creating = true;
      try {
        const cap = Number.isFinite(input.cap) ? input.cap : 0;
        if (kind === "investment") {
          await mutate("/investment-categories", {
            method: "POST",
            body: { name: input.name, defaultTarget: cap },
          });
          return;
        }
        const body: Record<string, unknown> = { name: input.name };
        if (featureOn(deps.snapshot(), "limits")) {
          body.defaultLimit = cap;
        }
        await mutate("/expense-categories", { method: "POST", body });
      } finally {
        creating = false;
      }
    },
  };
}
