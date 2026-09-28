# Personal finance tracker

A personal ledger: each person records money movements, compares living spend to monthly Limits, compares investing to monthly Targets, and sees Cash at Month boundaries.

## Language

**User**:
A person who owns their own books. Their calendar Month uses their timezone.
_Avoid_: Telegram user, account

**Income**:
A Transaction that records money received. It may repeat on a schedule at the same amount. It does not belong to a Category.
_Avoid_: income setting, monthly_incomes, income category

**Category**:
A named grouping of either Expenses or Investments. An Expense Category has a default Limit; an Investment Category has a default Target. A Category is one kind or the other, not both. Income is not grouped here.
_Avoid_: envelope, budget, assigned money, income category

**Archived Category**:
A Category the User has put aside. It leaves Months it has no Transactions in, and it is not offered when adding a Transaction. Its name stays reserved. It can be brought back from Settings, or from a Month that still holds its Transactions, where the name is struck through.
_Avoid_: delete, hide, disable

**Limit**:
The amount of Expense a User is comfortable posting to an Expense Category in one Month. Each Month holds its own copy, taken from the Category default when that Month is first used. Exceeding it is overspend. It is not cash sitting in the Category.
_Avoid_: assigned money, envelope, budget, planned_amount, target

**Target**:
The amount of Investment a User is encouraged to post to an Investment Category in one Month. Each Month holds its own copy, taken from the Category default when that Month is first used. Zero is fine; meeting or exceeding it is success, not overspend.
_Avoid_: limit, goal, assigned money

**Expense**:
A Transaction that spends money on living costs. It belongs to a Category and counts against that Category’s Limit.
_Avoid_: purchase

**Investment**:
A Transaction that buys an asset (crypto, ETFs, and the like). It belongs to an Investment Category and counts toward that Category’s Target. It is not an Expense.
_Avoid_: saving, savings

**Month**:
The calendar month for which Limits, Targets, Remainder, Opening, and Closing are computed.
_Avoid_: period, envelope month

**Cash**:
The stock of money on hand. Increased by Income, decreased by Expense and Investment. Not net worth: assets are not valued.
_Avoid_: account, main account, bank balance

**Opening**:
Cash at the start of a Month. The User's first Opening is Cash on that Month's first day, or 0 if they skip it. Every later Opening is the previous Month's Closing.
_Avoid_: starting balance, account balance

**Closing**:
Cash at the end of a Month. Equal to Opening plus Remainder.
_Avoid_: ending balance, account balance

**Remainder**:
Income for a month minus Expenses minus Investments. It is not a Transaction. It is the change in Cash across the Month.
_Avoid_: savings, monthly_savings (the old formula subtracted only Expenses)

**Transaction**:
A dated money movement in a User’s books. Income, Expense, and Investment are Transactions.
_Avoid_: posting, entry

**Feature**:
A named optional capability that is on by default. The User can turn it off or change its options. Features ship with the app. User, Expense, Expense Category, and Month are always on and are not Features.
_Avoid_: plugin, marketplace, core plugin
