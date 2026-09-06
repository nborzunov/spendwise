import type {
  Expense,
  ExpenseCategory,
  Feature,
  FeatureId,
  Income,
  Investment,
  InvestmentCategory,
  LedgerSnapshot,
  Month,
  MonthLimit,
  MonthTarget,
  RecurrentIncome,
  User,
} from "@finance-tracker/domain";
import "./style.css";

const form = document.querySelector<HTMLFormElement>("#sign-in");
const codeField = document.querySelector<HTMLLabelElement>("#code-field");
const notice = document.querySelector<HTMLParagraphElement>("#status");
const signedIn = document.querySelector<HTMLParagraphElement>("#session");
const submit = form?.querySelector("button");
const ledgerSection = document.querySelector<HTMLElement>("#ledger");
const thisMonth = document.querySelector<HTMLHeadingElement>("#this-month");
const opening = document.querySelector<HTMLParagraphElement>("#opening");
const remainder = document.querySelector<HTMLParagraphElement>("#remainder");
const closing = document.querySelector<HTMLParagraphElement>("#closing");
const setOpeningForm = document.querySelector<HTMLFormElement>("#set-opening");
const skipOpening = document.querySelector<HTMLButtonElement>("#skip-opening");
const ledgerStatus = document.querySelector<HTMLParagraphElement>("#ledger-status");
const expensesList = document.querySelector<HTMLUListElement>("#expenses");
const investmentsList = document.querySelector<HTMLUListElement>("#investments");
const incomesList = document.querySelector<HTMLUListElement>("#incomes");
const limitsList = document.querySelector<HTMLUListElement>("#limits");
const targetsList = document.querySelector<HTMLUListElement>("#targets");
const categoriesList = document.querySelector<HTMLUListElement>("#categories");
const investmentCategoriesList = document.querySelector<HTMLUListElement>("#investment-categories");
const addExpenseForm = document.querySelector<HTMLFormElement>("#add-expense");
const addInvestmentForm = document.querySelector<HTMLFormElement>("#add-investment");
const addIncomeForm = document.querySelector<HTMLFormElement>("#add-income");
const addCategoryForm = document.querySelector<HTMLFormElement>("#add-category");
const addInvestmentCategoryForm = document.querySelector<HTMLFormElement>("#add-investment-category");
const cashFeature = document.querySelector<HTMLElement>("#cash-feature");
const incomeFeature = document.querySelector<HTMLElement>("#income-feature");
const investmentsFeature = document.querySelector<HTMLElement>("#investments-feature");
const investmentCategoriesFeature = document.querySelector<HTMLElement>("#investment-categories-feature");
const defaultLimitField = document.querySelector<HTMLLabelElement>("#default-limit-field");
const featuresList = document.querySelector<HTMLUListElement>("#features");

if (
  form &&
  codeField &&
  notice &&
  signedIn &&
  submit &&
  ledgerSection &&
  thisMonth &&
  opening &&
  remainder &&
  closing &&
  setOpeningForm &&
  skipOpening &&
  ledgerStatus &&
  expensesList &&
  investmentsList &&
  incomesList &&
  limitsList &&
  targetsList &&
  categoriesList &&
  investmentCategoriesList &&
  addExpenseForm &&
  addInvestmentForm &&
  addIncomeForm &&
  addCategoryForm &&
  addInvestmentCategoryForm &&
  cashFeature &&
  incomeFeature &&
  investmentsFeature &&
  investmentCategoriesFeature &&
  defaultLimitField &&
  featuresList
) {
  const view: LedgerView = {
    form,
    signedIn,
    ledgerSection,
    thisMonth,
    opening,
    remainder,
    closing,
    setOpeningForm,
    ledgerStatus,
    expensesList,
    investmentsList,
    incomesList,
    limitsList,
    targetsList,
    categoriesList,
    investmentCategoriesList,
    addExpenseForm,
    addInvestmentForm,
    addIncomeForm,
    cashFeature,
    incomeFeature,
    investmentsFeature,
    investmentCategoriesFeature,
    defaultLimitField,
    featuresList,
    timezone: "UTC",
  };
  void restoreSession(view);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void onSubmit(form, codeField, notice, view, submit).catch(() => {
      notice.textContent = "Could not reach the tracker.";
    });
  });
  addCategoryForm.addEventListener("submit", (event) => {
    event.preventDefault();
    void onAddCategory(addCategoryForm, view).catch(() => {
      view.ledgerStatus.textContent = "Could not reach the tracker.";
    });
  });
  addInvestmentCategoryForm.addEventListener("submit", (event) => {
    event.preventDefault();
    void onAddInvestmentCategory(addInvestmentCategoryForm, view).catch(() => {
      view.ledgerStatus.textContent = "Could not reach the tracker.";
    });
  });
  addExpenseForm.addEventListener("submit", (event) => {
    event.preventDefault();
    void onAddExpense(addExpenseForm, view).catch(() => {
      view.ledgerStatus.textContent = "Could not reach the tracker.";
    });
  });
  addInvestmentForm.addEventListener("submit", (event) => {
    event.preventDefault();
    void onAddInvestment(addInvestmentForm, view).catch(() => {
      view.ledgerStatus.textContent = "Could not reach the tracker.";
    });
  });
  addIncomeForm.addEventListener("submit", (event) => {
    event.preventDefault();
    void onAddIncome(addIncomeForm, view).catch(() => {
      view.ledgerStatus.textContent = "Could not reach the tracker.";
    });
  });
  setOpeningForm.addEventListener("submit", (event) => {
    event.preventDefault();
    void onSetOpening(setOpeningForm, view).catch(() => {
      view.ledgerStatus.textContent = "Could not reach the tracker.";
    });
  });
  skipOpening.addEventListener("click", () => {
    void onSkipOpening(view).catch(() => {
      view.ledgerStatus.textContent = "Could not reach the tracker.";
    });
  });
}

type LedgerView = {
  form: HTMLFormElement;
  signedIn: HTMLParagraphElement;
  ledgerSection: HTMLElement;
  thisMonth: HTMLHeadingElement;
  opening: HTMLParagraphElement;
  remainder: HTMLParagraphElement;
  closing: HTMLParagraphElement;
  setOpeningForm: HTMLFormElement;
  ledgerStatus: HTMLParagraphElement;
  expensesList: HTMLUListElement;
  investmentsList: HTMLUListElement;
  incomesList: HTMLUListElement;
  limitsList: HTMLUListElement;
  targetsList: HTMLUListElement;
  categoriesList: HTMLUListElement;
  investmentCategoriesList: HTMLUListElement;
  addExpenseForm: HTMLFormElement;
  addInvestmentForm: HTMLFormElement;
  addIncomeForm: HTMLFormElement;
  cashFeature: HTMLElement;
  incomeFeature: HTMLElement;
  investmentsFeature: HTMLElement;
  investmentCategoriesFeature: HTMLElement;
  defaultLimitField: HTMLLabelElement;
  featuresList: HTMLUListElement;
  timezone: string;
};

async function restoreSession(view: LedgerView): Promise<void> {
  try {
    const response = await fetch("/me", { credentials: "include" });
    if (!response.ok) {
      return;
    }
    const body = (await response.json()) as { user: User };
    await showSignedIn(view, body.user);
  } catch {
    return;
  }
}

async function onSubmit(
  form: HTMLFormElement,
  codeField: HTMLLabelElement,
  notice: HTMLParagraphElement,
  view: LedgerView,
  submit: HTMLButtonElement,
): Promise<void> {
  const data = new FormData(form);
  const email = String(data.get("email") ?? "");
  notice.textContent = "";
  if (form.dataset.step !== "code") {
    const response = await fetch("/auth/email/request", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email }),
    });
    if (!response.ok) {
      notice.textContent = "Could not send a code to that email.";
      return;
    }
    form.dataset.step = "code";
    codeField.hidden = false;
    const codeInput = codeField.querySelector("input");
    if (codeInput) {
      codeInput.required = true;
    }
    submit.textContent = "Sign in";
    notice.textContent = "We sent a one-time code to your email.";
    return;
  }
  const response = await fetch("/auth/email/verify", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email,
      code: String(data.get("code") ?? ""),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    }),
  });
  if (!response.ok) {
    notice.textContent = "That code is invalid or expired.";
    return;
  }
  const body = (await response.json()) as { user: User };
  await showSignedIn(view, body.user);
}

async function showSignedIn(view: LedgerView, user: User): Promise<void> {
  view.form.hidden = true;
  view.form.setAttribute("aria-hidden", "true");
  view.signedIn.hidden = false;
  view.signedIn.textContent = `Signed in as ${user.email}`;
  view.ledgerSection.hidden = false;
  view.timezone = user.timezone;
  fillDefaultDate(view.addExpenseForm, user.timezone);
  fillDefaultDate(view.addInvestmentForm, user.timezone);
  fillDefaultDate(view.addIncomeForm, user.timezone);
  await refreshLedger(view);
}

async function onAddCategory(form: HTMLFormElement, view: LedgerView): Promise<void> {
  const data = new FormData(form);
  if (
    await mutate(
      "/expense-categories",
      { method: "POST", body: categoryBody(data) },
      view,
    )
  ) {
    form.reset();
  }
}

async function onAddInvestmentCategory(form: HTMLFormElement, view: LedgerView): Promise<void> {
  const data = new FormData(form);
  if (
    await mutate(
      "/investment-categories",
      { method: "POST", body: investmentCategoryBody(data) },
      view,
    )
  ) {
    form.reset();
  }
}

async function onAddExpense(form: HTMLFormElement, view: LedgerView): Promise<void> {
  if (await mutate("/expenses", { method: "POST", body: expenseBody(new FormData(form)) }, view)) {
    resetKeepingDate(form, view.timezone);
  }
}

async function onAddInvestment(form: HTMLFormElement, view: LedgerView): Promise<void> {
  if (await mutate("/investments", { method: "POST", body: investmentBody(new FormData(form)) }, view)) {
    resetKeepingDate(form, view.timezone);
  }
}

async function onAddIncome(form: HTMLFormElement, view: LedgerView): Promise<void> {
  if (await mutate("/incomes", { method: "POST", body: incomeBody(new FormData(form)) }, view)) {
    resetKeepingDate(form, view.timezone);
  }
}

async function onSetOpening(form: HTMLFormElement, view: LedgerView): Promise<void> {
  await mutate(
    "/opening",
    { method: "PUT", body: { opening: Number(new FormData(form).get("opening")) } },
    view,
  );
}

async function onSkipOpening(view: LedgerView): Promise<void> {
  await mutate("/opening", { method: "PUT", body: { opening: 0 } }, view);
}

function categoryBody(data: FormData): Record<string, unknown> {
  const defaultLimit = data.get("defaultLimit");
  return {
    name: String(data.get("name") ?? ""),
    ...(defaultLimit === null ? {} : { defaultLimit: Number(defaultLimit) }),
  };
}

function investmentCategoryBody(data: FormData): Record<string, unknown> {
  return {
    name: String(data.get("name") ?? ""),
    defaultTarget: Number(data.get("defaultTarget")),
  };
}

function expenseBody(data: FormData): Record<string, unknown> {
  return {
    categoryId: String(data.get("categoryId") ?? ""),
    amount: Number(data.get("amount")),
    date: String(data.get("date") ?? ""),
    description: String(data.get("description") ?? ""),
  };
}

function investmentBody(data: FormData): Record<string, unknown> {
  return {
    categoryId: String(data.get("categoryId") ?? ""),
    amount: Number(data.get("amount")),
    date: String(data.get("date") ?? ""),
    description: String(data.get("description") ?? ""),
  };
}

function incomeBody(data: FormData): Record<string, unknown> {
  return {
    amount: Number(data.get("amount")),
    date: String(data.get("date") ?? ""),
    description: String(data.get("description") ?? ""),
  };
}

async function refreshLedger(view: LedgerView): Promise<void> {
  const response = await fetch("/ledger", { credentials: "include" });
  if (!response.ok) {
    view.ledgerStatus.textContent = "Could not load this Month.";
    return;
  }
  renderLedger(view, (await response.json()) as LedgerSnapshot);
}

async function mutate(
  url: string,
  request: { method: string; body?: Record<string, unknown> },
  view: LedgerView,
): Promise<boolean> {
  view.ledgerStatus.textContent = "";
  const response = await fetch(url, {
    method: request.method,
    credentials: "include",
    headers: request.body ? { "content-type": "application/json" } : undefined,
    body: request.body ? JSON.stringify(request.body) : undefined,
  });
  if (!response.ok) {
    const payload = (await response.json().catch(() => ({}))) as { error?: string };
    view.ledgerStatus.textContent = payload.error ?? "Could not save.";
    return false;
  }
  renderLedger(view, (await response.json()) as LedgerSnapshot);
  return true;
}

function renderLedger(view: LedgerView, snapshot: LedgerSnapshot): void {
  const limitsOn = featureOn(snapshot, "limits");
  const incomeOn = featureOn(snapshot, "income");
  const investmentsOn = featureOn(snapshot, "investments");
  const cashOn = featureOn(snapshot, "cash");

  view.thisMonth.textContent = `This Month — ${formatMonth(snapshot.month)}`;
  view.cashFeature.hidden = !cashOn;
  if (cashOn) {
    view.opening.textContent = `Opening ${snapshot.opening}`;
    view.closing.textContent = `Closing ${snapshot.closing}`;
    view.setOpeningForm.hidden = !snapshot.canSetOpening;
    const openingInput = view.setOpeningForm.querySelector<HTMLInputElement>('input[name="opening"]');
    if (openingInput && snapshot.canSetOpening) {
      openingInput.value = String(snapshot.opening);
    }
  }
  if (incomeOn) {
    view.remainder.hidden = false;
    view.remainder.textContent = `Remainder ${snapshot.remainder}`;
  } else {
    view.remainder.hidden = true;
    view.remainder.textContent = "";
  }
  view.incomeFeature.hidden = !incomeOn;
  view.limitsList.hidden = !limitsOn;
  view.targetsList.hidden = !investmentsOn;
  view.investmentsFeature.hidden = !investmentsOn;
  view.investmentCategoriesFeature.hidden = !investmentsOn;
  view.defaultLimitField.hidden = !limitsOn;
  const defaultLimitInput = view.defaultLimitField.querySelector("input");
  if (defaultLimitInput) {
    defaultLimitInput.required = limitsOn;
  }
  view.limitsList.replaceChildren(
    ...snapshot.limits.map((entry) => limitItem(entry, snapshot.categories, view)),
  );
  view.targetsList.replaceChildren(
    ...snapshot.targets.map((entry) => targetItem(entry, snapshot.investmentCategories)),
  );
  view.incomesList.replaceChildren(...snapshot.incomes.map((income) => incomeItem(income, view)));
  view.investmentsList.replaceChildren(
    ...snapshot.investments.map((investment) =>
      investmentItem(investment, snapshot.investmentCategories, view),
    ),
  );
  view.expensesList.replaceChildren(
    ...snapshot.expenses.map((expense) => expenseItem(expense, snapshot.categories, view)),
  );
  view.categoriesList.replaceChildren(
    ...snapshot.categories.map((category) => categoryItem(category, limitsOn, view)),
  );
  view.investmentCategoriesList.replaceChildren(
    ...snapshot.investmentCategories.map((category) => investmentCategoryItem(category, view)),
  );
  view.featuresList.replaceChildren(
    ...snapshot.features.map((feature) => featureItem(feature, snapshot.recurrentIncome, view)),
  );
  fillCategorySelect(view.addExpenseForm, snapshot.categories);
  fillCategorySelect(view.addInvestmentForm, snapshot.investmentCategories);
}

function featureOn(snapshot: LedgerSnapshot, id: FeatureId): boolean {
  return snapshot.features.find((feature) => feature.id === id)?.enabled !== false;
}

function featureItem(
  feature: Feature,
  recurrentIncome: RecurrentIncome | null,
  view: LedgerView,
): HTMLLIElement {
  const item = document.createElement("li");
  const row = document.createElement("label");
  const toggle = document.createElement("input");
  toggle.type = "checkbox";
  toggle.checked = feature.enabled;
  toggle.addEventListener("change", () => {
    void mutate(
      `/features/${feature.id}`,
      { method: "PATCH", body: { enabled: toggle.checked } },
      view,
    )
      .then((ok) => {
        if (!ok) {
          toggle.checked = feature.enabled;
        }
      })
      .catch(() => {
        toggle.checked = feature.enabled;
      });
  });
  row.append(feature.name, toggle);
  item.append(row);
  if (feature.id === "recurrentIncome" && feature.enabled) {
    item.append(recurrentIncomeForm(recurrentIncome, view));
  }
  return item;
}

function recurrentIncomeForm(
  recurrent: RecurrentIncome | null,
  view: LedgerView,
): HTMLFormElement {
  const form = document.createElement("form");
  form.setAttribute("aria-label", "Recurrent Income");
  form.append(
    labeled("Amount", numberInput("amount", recurrent?.amount ?? 0)),
    labeled("Description", textInput("description", recurrent?.description ?? "")),
  );
  const save = document.createElement("button");
  save.type = "submit";
  save.textContent = "Save recurrent Income";
  form.append(save);
  if (recurrent) {
    const stop = document.createElement("button");
    stop.type = "button";
    stop.textContent = "Stop recurrent Income";
    stop.addEventListener("click", () => {
      void mutate("/recurrent-income", { method: "DELETE" }, view).catch(() => {
        view.ledgerStatus.textContent = "Could not reach the tracker.";
      });
    });
    form.append(stop);
  }
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const data = new FormData(form);
    void mutate(
      "/recurrent-income",
      {
        method: "PUT",
        body: {
          amount: Number(data.get("amount")),
          description: String(data.get("description") ?? ""),
        },
      },
      view,
    ).catch(() => {
      view.ledgerStatus.textContent = "Could not reach the tracker.";
    });
  });
  return form;
}

function limitItem(entry: MonthLimit, categories: ExpenseCategory[], view: LedgerView): HTMLLIElement {
  const item = document.createElement("li");
  const category = categories.find((candidate) => candidate.id === entry.categoryId);
  const row = document.createElement("form");
  const name = document.createElement("p");
  name.textContent = category?.name ?? "Category";
  row.append(
    name,
    labeled("This Month's Limit", numberInput("limit", entry.limit)),
    spentLine(entry.spent),
  );
  if (entry.overspend) {
    const flag = document.createElement("p");
    flag.textContent = "overspend";
    row.append(flag);
  }
  const save = document.createElement("button");
  save.type = "submit";
  save.textContent = "Save this Month's Limit";
  row.append(save);
  row.addEventListener("submit", (event) => {
    event.preventDefault();
    void mutate(
      `/month-limits/${entry.categoryId}`,
      { method: "PATCH", body: { limit: Number(new FormData(row).get("limit")) } },
      view,
    );
  });
  item.append(row);
  return item;
}

function fillCategorySelect(
  form: HTMLFormElement,
  categories: { id: string; name: string }[],
): void {
  const select = form.querySelector("select");
  if (!select) {
    return;
  }
  const previous = select.value;
  select.replaceChildren(
    ...categories.map((category) => {
      const option = document.createElement("option");
      option.value = category.id;
      option.textContent = category.name;
      return option;
    }),
  );
  if (Array.from(select.options).some((option) => option.value === previous)) {
    select.value = previous;
  }
}

function targetItem(entry: MonthTarget, categories: InvestmentCategory[]): HTMLLIElement {
  const item = document.createElement("li");
  const category = categories.find((candidate) => candidate.id === entry.categoryId);
  const name = document.createElement("p");
  name.textContent = category?.name ?? "Category";
  const target = document.createElement("p");
  target.textContent = `Target ${entry.target}`;
  item.append(name, target, investedLine(entry.invested));
  if (entry.success) {
    const flag = document.createElement("p");
    flag.textContent = "success";
    item.append(flag);
  }
  return item;
}

function spentLine(spent: number): HTMLParagraphElement {
  const line = document.createElement("p");
  line.textContent = `Spent ${spent}`;
  return line;
}

function investedLine(invested: number): HTMLParagraphElement {
  const line = document.createElement("p");
  line.textContent = `Invested ${invested}`;
  return line;
}

function expenseItem(
  expense: Expense,
  categories: ExpenseCategory[],
  view: LedgerView,
): HTMLLIElement {
  const item = document.createElement("li");
  const row = document.createElement("form");
  row.append(
    labeled("Category", categorySelect(expense.categoryId, categories)),
    labeled("Amount", numberInput("amount", expense.amount)),
    labeled("Date", dateInput(expense.date)),
    labeled("Description", textInput("description", expense.description)),
  );
  const save = document.createElement("button");
  save.type = "submit";
  save.textContent = "Save expense";
  const remove = document.createElement("button");
  remove.type = "button";
  remove.textContent = "Delete expense";
  row.append(save, remove);
  row.addEventListener("submit", (event) => {
    event.preventDefault();
    void mutate(
      `/expenses/${expense.id}`,
      { method: "PATCH", body: expenseBody(new FormData(row)) },
      view,
    );
  });
  remove.addEventListener("click", () => {
    void mutate(`/expenses/${expense.id}`, { method: "DELETE" }, view);
  });
  item.append(row);
  return item;
}

function investmentItem(
  investment: Investment,
  categories: InvestmentCategory[],
  view: LedgerView,
): HTMLLIElement {
  const item = document.createElement("li");
  const row = document.createElement("form");
  row.append(
    labeled("Category", categorySelect(investment.categoryId, categories)),
    labeled("Amount", numberInput("amount", investment.amount)),
    labeled("Date", dateInput(investment.date)),
    labeled("Description", textInput("description", investment.description)),
  );
  const save = document.createElement("button");
  save.type = "submit";
  save.textContent = "Save investment";
  const remove = document.createElement("button");
  remove.type = "button";
  remove.textContent = "Delete investment";
  row.append(save, remove);
  row.addEventListener("submit", (event) => {
    event.preventDefault();
    void mutate(
      `/investments/${investment.id}`,
      { method: "PATCH", body: investmentBody(new FormData(row)) },
      view,
    );
  });
  remove.addEventListener("click", () => {
    void mutate(`/investments/${investment.id}`, { method: "DELETE" }, view);
  });
  item.append(row);
  return item;
}

function incomeItem(income: Income, view: LedgerView): HTMLLIElement {
  const item = document.createElement("li");
  const row = document.createElement("form");
  row.append(
    labeled("Amount", numberInput("amount", income.amount)),
    labeled("Date", dateInput(income.date)),
    labeled("Description", textInput("description", income.description)),
  );
  if (income.id.startsWith("recurrent:")) {
    row.querySelectorAll("input").forEach((input) => {
      input.disabled = true;
    });
    item.append(row);
    return item;
  }
  const save = document.createElement("button");
  save.type = "submit";
  save.textContent = "Save income";
  const remove = document.createElement("button");
  remove.type = "button";
  remove.textContent = "Delete income";
  row.append(save, remove);
  row.addEventListener("submit", (event) => {
    event.preventDefault();
    void mutate(`/incomes/${income.id}`, { method: "PATCH", body: incomeBody(new FormData(row)) }, view);
  });
  remove.addEventListener("click", () => {
    void mutate(`/incomes/${income.id}`, { method: "DELETE" }, view);
  });
  item.append(row);
  return item;
}

function categoryItem(category: ExpenseCategory, limitsOn: boolean, view: LedgerView): HTMLLIElement {
  const item = document.createElement("li");
  const row = document.createElement("form");
  row.append(labeled("Name", textInput("name", category.name)));
  if (limitsOn) {
    row.append(labeled("Default Limit", numberInput("defaultLimit", category.defaultLimit)));
  }
  const save = document.createElement("button");
  save.type = "submit";
  save.textContent = "Save category";
  row.append(save);
  row.addEventListener("submit", (event) => {
    event.preventDefault();
    const data = new FormData(row);
    void mutate(
      `/expense-categories/${category.id}`,
      { method: "PATCH", body: categoryBody(data) },
      view,
    );
  });
  item.append(row);
  return item;
}

function investmentCategoryItem(category: InvestmentCategory, view: LedgerView): HTMLLIElement {
  const item = document.createElement("li");
  const row = document.createElement("form");
  row.append(
    labeled("Investment category", textInput("name", category.name)),
    labeled("Default Target", numberInput("defaultTarget", category.defaultTarget)),
  );
  const save = document.createElement("button");
  save.type = "submit";
  save.textContent = "Save investment category";
  row.append(save);
  row.addEventListener("submit", (event) => {
    event.preventDefault();
    const data = new FormData(row);
    void mutate(
      `/investment-categories/${category.id}`,
      { method: "PATCH", body: investmentCategoryBody(data) },
      view,
    );
  });
  item.append(row);
  return item;
}

function categorySelect(
  selected: string,
  categories: { id: string; name: string }[],
): HTMLSelectElement {
  const select = document.createElement("select");
  select.name = "categoryId";
  select.required = true;
  for (const category of categories) {
    const option = document.createElement("option");
    option.value = category.id;
    option.textContent = category.name;
    option.selected = category.id === selected;
    select.append(option);
  }
  return select;
}

function labeled(text: string, control: HTMLElement): HTMLLabelElement {
  const label = document.createElement("label");
  label.append(text, control);
  return label;
}

function textInput(name: string, value: string): HTMLInputElement {
  const input = document.createElement("input");
  input.type = "text";
  input.name = name;
  input.value = value;
  return input;
}

function numberInput(name: string, value: number): HTMLInputElement {
  const input = document.createElement("input");
  input.type = "number";
  input.name = name;
  input.step = "0.01";
  input.required = true;
  input.value = String(value);
  return input;
}

function dateInput(value: string): HTMLInputElement {
  const input = document.createElement("input");
  input.type = "date";
  input.name = "date";
  input.required = true;
  input.value = value;
  return input;
}

function fillDefaultDate(form: HTMLFormElement, timezone: string): void {
  const dateInput = form.querySelector<HTMLInputElement>('input[name="date"]');
  if (dateInput && !dateInput.value) {
    dateInput.value = todayStamp(timezone);
  }
}

function resetKeepingDate(form: HTMLFormElement, timezone: string): void {
  const date = String(new FormData(form).get("date") ?? todayStamp(timezone));
  form.reset();
  const dateInput = form.querySelector<HTMLInputElement>('input[name="date"]');
  if (dateInput) {
    dateInput.value = date;
  }
}

function formatMonth(month: Month): string {
  return new Date(Date.UTC(month.year, month.month - 1, 1)).toLocaleString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function todayStamp(timezone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}
