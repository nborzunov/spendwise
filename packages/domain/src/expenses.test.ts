import { expect } from "jsr:@std/expect";
import { UnknownCategoryError } from "./categories.ts";
import { expenseFrom, InvalidAmountError } from "./expenses.ts";

const market = {
  categoryId: "1",
  amount: 12.5,
  date: "2026-09-04",
  description: "market",
};

Deno.test("an Expense records the amount against a known Category", () => {
  expect(expenseFrom("4", market, true)).toEqual({
    id: "4",
    categoryId: "1",
    amount: 12.5,
    date: "2026-09-04",
    description: "market",
  });
});

Deno.test("an Expense in an unknown Category is refused", () => {
  expect(() => expenseFrom("4", market, false)).toThrow(UnknownCategoryError);
});

Deno.test("a non-positive Expense amount is refused", () => {
  expect(() => expenseFrom("4", { ...market, amount: 0 }, true)).toThrow(InvalidAmountError);
  expect(() => expenseFrom("4", { ...market, amount: -1 }, true)).toThrow(InvalidAmountError);
});
