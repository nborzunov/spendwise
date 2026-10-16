import { expect } from "jsr:@std/expect";
import { InvalidAmountError } from "./expenses.ts";
import { incomeFrom } from "./income.ts";

const salary = {
  amount: 3000,
  date: "2026-09-04",
  description: "salary",
};

Deno.test("an Income records the amount received", () => {
  expect(incomeFrom("4", salary)).toEqual({
    id: "4",
    amount: 3000,
    date: "2026-09-04",
    description: "salary",
  });
});

Deno.test("a non-positive Income amount is refused", () => {
  expect(() => incomeFrom("4", { ...salary, amount: 0 })).toThrow(InvalidAmountError);
  expect(() => incomeFrom("4", { ...salary, amount: -1 })).toThrow(InvalidAmountError);
});
