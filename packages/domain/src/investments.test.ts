import { expect } from "jsr:@std/expect";
import { UnknownInvestmentCategoryError } from "./categories.ts";
import { InvalidAmountError } from "./expenses.ts";
import { investmentFrom } from "./investments.ts";

const etf = {
  categoryId: "1",
  amount: 200,
  date: "2026-09-04",
  description: "VWCE",
};

Deno.test("an Investment records the amount against a known Category", () => {
  expect(investmentFrom("4", etf, true)).toEqual({
    id: "4",
    categoryId: "1",
    amount: 200,
    date: "2026-09-04",
    description: "VWCE",
  });
});

Deno.test("an Investment in an unknown Category is refused", () => {
  expect(() => investmentFrom("4", etf, false)).toThrow(UnknownInvestmentCategoryError);
});

Deno.test("a non-positive Investment amount is refused", () => {
  expect(() => investmentFrom("4", { ...etf, amount: 0 }, true)).toThrow(InvalidAmountError);
  expect(() => investmentFrom("4", { ...etf, amount: -1 }, true)).toThrow(InvalidAmountError);
});
