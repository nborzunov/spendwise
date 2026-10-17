import { describe, expect, it } from "vitest";
import { emptyMonthView } from "./month-view";

describe("emptyMonthView", () => {
  it("gives a blank current Month so the shell can mount while offline", () => {
    const view = emptyMonthView("UTC");
    expect(view.categories).toEqual([]);
    expect(view.expenses).toEqual([]);
    expect(view.opening).toBe(0);
    expect(view.month.year).toBeGreaterThanOrEqual(2020);
    expect(view.month.month).toBeGreaterThanOrEqual(1);
    expect(view.month.month).toBeLessThanOrEqual(12);
  });
});
