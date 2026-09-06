import type {
  Expense,
  Feature,
  FeatureId,
  Income,
  Investment,
  LedgerSnapshot,
  Month,
  RecurrentIncome,
  User,
} from "@finance-tracker/domain";

type Page = "month" | "transactions" | "settings" | "category";
type Overlay =
  | "add"
  | "edit"
  | "opening"
  | "new-expense-cat"
  | "new-investment-cat"
  | "recurrent"
  | null;
type Kind = "expense" | "investment" | "income";
type Pick =
  | { kind: "expense"; id: string }
  | { kind: "investment"; id: string }
  | { kind: "income" };
type EditTarget = { kind: Kind; id: string };
type TxRow = {
  id: string;
  kind: Kind;
  categoryId: string;
  date: string;
  description: string;
  amount: number;
  mark: string;
};

export function bindTicket(app: HTMLElement, user: User, snapshot: LedgerSnapshot): void {
  const state = {
    user,
    snapshot,
    page: "month" as Page,
    overlay: null as Overlay,
    categoryId: "",
    categoryKind: "expense" as "expense" | "investment",
    pick: null as Pick | null,
    edit: null as EditTarget | null,
    status: "",
  };

  function render(): void {
    const page = document.createElement("div");
    page.className = "thermal-page";
    const ticket = document.createElement("article");
    ticket.className = "thermal";
    ticket.append(...pageBody());
    page.append(ticket);
    const nodes: HTMLElement[] = [page];
    if (state.overlay) {
      nodes.push(overlayNode());
    }
    app.replaceChildren(...nodes);
  }

  function pageBody(): HTMLElement[] {
    if (state.page === "transactions") {
      return transactionsPage();
    }
    if (state.page === "settings") {
      return settingsPage();
    }
    if (state.page === "category") {
      return categoryPage();
    }
    return monthPage();
  }

  function monthPage(): HTMLElement[] {
    const current = state.snapshot;
    const limitsOn = featureOn(current, "limits");
    const investmentsOn = featureOn(current, "investments");
    const nodes: HTMLElement[] = [
      nav("month"),
      ...monthHead(),
      dash(),
      sectionHead("Expense", () => openOverlay("new-expense-cat"), "Add Expense Category"),
    ];
    if (current.categories.length === 0) {
      nodes.push(emptyLine("No Expense Categories yet."));
    } else {
      for (const category of current.categories) {
        const cap = current.limits.find((entry) => entry.categoryId === category.id);
        const amount =
          limitsOn && cap ? `${money(cap.spent)} / ${money(cap.limit)}` : money(spentIn(current, category.id));
        nodes.push(categoryRow(category.name, amount, () => openCategory(category.id, "expense")));
      }
    }
    if (investmentsOn) {
      nodes.push(
        dash(),
        sectionHead("Investment", () => openOverlay("new-investment-cat"), "Add Investment Category"),
      );
      if (current.investmentCategories.length === 0) {
        nodes.push(emptyLine("No Investment Categories yet."));
      } else {
        for (const category of current.investmentCategories) {
          const cap = current.targets.find((entry) => entry.categoryId === category.id);
          const amount = cap
            ? `${money(cap.invested)} / ${money(cap.target)}`
            : money(investedIn(current, category.id));
          nodes.push(categoryRow(category.name, amount, () => openCategory(category.id, "investment")));
        }
      }
    }
    nodes.push(...footer());
    if (state.status && !state.overlay) {
      nodes.push(statusLine(state.status));
    }
    return nodes;
  }

  function transactionsPage(): HTMLElement[] {
    const rows = monthLedgerRows();
    const nodes: HTMLElement[] = [nav("transactions"), ...monthHead("TRANSACTIONS"), dash()];
    if (rows.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty";
      empty.append(paragraph("No Transactions."), cmd("Add", () => openAdd()));
      nodes.push(empty);
    } else {
      nodes.push(...rows.map((row) => txLine(row)));
    }
    nodes.push(...footer());
    if (state.status && !state.overlay) {
      nodes.push(statusLine(state.status));
    }
    return nodes;
  }

  function categoryPage(): HTMLElement[] {
    const current = state.snapshot;
    const investment = state.categoryKind === "investment";
    const category = investment
      ? current.investmentCategories.find((entry) => entry.id === state.categoryId)
      : current.categories.find((entry) => entry.id === state.categoryId);
    if (!category) {
      state.page = "month";
      return monthPage();
    }
    const capValue = investment
      ? (current.targets.find((entry) => entry.categoryId === category.id)?.target ?? 0)
      : (current.limits.find((entry) => entry.categoryId === category.id)?.limit ?? 0);
    const used = investment ? investedIn(current, category.id) : spentIn(current, category.id);
    const showCap = investment || featureOn(current, "limits");
    const capLabel = investment ? "This Month's Target" : "This Month's Limit";
    const defaultLabel = investment ? "Default Target" : "Default Limit";
    const rows = visibleTx().filter((row) => row.categoryId === category.id);
    const sheet = document.createElement("form");
    sheet.addEventListener("submit", (event) => {
      event.preventDefault();
      void onSaveCategory(sheet);
    });
    sheet.append(labeled("Name", textInput("name", category.name)));
    if (showCap) {
      sheet.append(
        labeled(capLabel, numberInput("cap", capValue)),
        labeled(
          defaultLabel,
          numberInput("defaultCap", "defaultTarget" in category ? category.defaultTarget : category.defaultLimit),
        ),
        muted(`${capLabel} is this Month's copy. ${defaultLabel} is for later Months.`),
      );
    }
    const save = cmd("Save", () => sheet.requestSubmit());
    sheet.append(save);
    const nodes: HTMLElement[] = [
      nav("month"),
      brand(investment ? "INVESTMENT" : "EXPENSE"),
      heading(category.name),
      mutedCenter(`${formatMonth(current.month)} · ${money(used)} / ${money(capValue)}`),
      dash(),
      sheet,
      dash(),
    ];
    if (rows.length === 0) {
      nodes.push(emptyLine("No Transactions."));
    } else {
      nodes.push(...rows.map((row) => txLine(row)));
    }
    nodes.push(dash(), cmd("Add", () => openAdd(categoryPick(category.id, state.categoryKind))));
    if (state.status && !state.overlay) {
      nodes.push(statusLine(state.status));
    }
    return nodes;
  }

  function settingsPage(): HTMLElement[] {
    const nodes: HTMLElement[] = [nav("settings"), brand("FEATURES"), dash()];
    for (const feature of state.snapshot.features) {
      nodes.push(featureRow(feature));
      if (feature.id === "cash" && feature.enabled) {
        nodes.push(cashSettings());
      }
      if (feature.id === "recurrentIncome" && feature.enabled) {
        nodes.push(recurrentSettings(state.snapshot.recurrentIncome));
      }
    }
    if (state.status && !state.overlay) {
      nodes.push(statusLine(state.status));
    }
    return nodes;
  }

  function cashSettings(): HTMLElement {
    const wrap = document.createElement("div");
    wrap.className = "under";
    if (!state.snapshot.canSetOpening) {
      return wrap;
    }
    if (state.snapshot.openingSet) {
      wrap.append(categoryRow("Opening", money(state.snapshot.opening), () => openOverlay("opening")));
      return wrap;
    }
    const line = document.createElement("p");
    line.append(cmd("Set Opening", () => openOverlay("opening")));
    wrap.append(muted("Opening is optional."), line);
    return wrap;
  }

  function recurrentSettings(recurrent: RecurrentIncome | null): HTMLElement {
    const wrap = document.createElement("div");
    wrap.className = "under";
    if (!recurrent) {
      wrap.append(paragraphWith(cmd("Add", () => openOverlay("recurrent"), false, "Add Recurrent Income")));
      return wrap;
    }
    wrap.append(
      categoryRow(recurrent.description, money(recurrent.amount), () => openOverlay("recurrent")),
    );
    return wrap;
  }

  function overlayNode(): HTMLElement {
    const backdrop = document.createElement("div");
    backdrop.className = "overlay";
    backdrop.addEventListener("click", (event) => {
      if (event.target === backdrop) {
        closeOverlay();
      }
    });
    const sheet = document.createElement("article");
    sheet.className = "thermal";
    sheet.setAttribute("role", "dialog");
    sheet.setAttribute("aria-modal", "true");
    sheet.append(...overlayBody());
    backdrop.append(sheet);
    return backdrop;
  }

  function overlayBody(): HTMLElement[] {
    if (state.overlay === "add") {
      return addOverlay();
    }
    if (state.overlay === "edit") {
      return editOverlay();
    }
    if (state.overlay === "opening") {
      return openingOverlay();
    }
    if (state.overlay === "recurrent") {
      return recurrentOverlay();
    }
    if (state.overlay === "new-investment-cat") {
      return newCatOverlay("investment");
    }
    return newCatOverlay("expense");
  }

  function overlayTitle(text: string): HTMLElement {
    const row = document.createElement("p");
    row.className = "line";
    row.append(span(text), cmd("Close", () => closeOverlay()));
    return row;
  }

  function addOverlay(): HTMLElement[] {
    const current = state.snapshot;
    ensurePick();
    const nodes: HTMLElement[] = [overlayTitle("ADD"), dash(), pickSummary()];
    if (current.categories.length === 0) {
      nodes.push(emptyLine("No Expense Categories."));
    } else {
      for (const category of current.categories) {
        nodes.push(pickButton(category.name, "Expense", { kind: "expense", id: category.id }));
      }
    }
    if (featureOn(current, "investments")) {
      nodes.push(dash());
      for (const category of current.investmentCategories) {
        nodes.push(pickButton(category.name, "Investment", { kind: "investment", id: category.id }));
      }
    }
    if (featureOn(current, "income")) {
      nodes.push(dash(), pickButton("Income", "", { kind: "income" }));
    }
    const sheet = document.createElement("form");
    sheet.setAttribute("aria-label", "Add Transaction");
    sheet.append(
      labeled("Amount", numberInput("amount", "")),
      labeled("Date", dateInput(defaultDate(current.month, state.user.timezone))),
      labeled("Description", textInput("description", "")),
    );
    sheet.append(dash(), cmd(addSubmitLabel(), () => sheet.requestSubmit()));
    sheet.addEventListener("submit", (event) => {
      event.preventDefault();
      void onSaveAdd(sheet);
    });
    nodes.push(dash(), sheet);
    if (state.status) {
      nodes.push(statusLine(state.status));
    }
    return nodes;
  }

  function editOverlay(): HTMLElement[] {
    const row = findEdit();
    if (!row) {
      return [overlayTitle("EDIT"), dash(), emptyLine("That Transaction is gone.")];
    }
    const sheet = document.createElement("form");
    sheet.setAttribute("aria-label", "Edit Transaction");
    sheet.append(
      labeled("Amount", numberInput("amount", row.amount)),
      labeled("Date", dateInput(row.date)),
      labeled("Description", textInput("description", row.description)),
    );
    sheet.append(
      dash(),
      cmd("Save", () => sheet.requestSubmit()),
      cmd("Delete", () => {
        void onDeleteEdit();
      }),
    );
    sheet.addEventListener("submit", (event) => {
      event.preventDefault();
      void onSaveEdit(sheet);
    });
    const nodes: HTMLElement[] = [
      overlayTitle(`EDIT ${kindLabel(row.kind).toUpperCase()}`),
      dash(),
      sheet,
    ];
    if (state.status) {
      nodes.push(statusLine(state.status));
    }
    return nodes;
  }

  function openingOverlay(): HTMLElement[] {
    const set = state.snapshot.openingSet;
    const sheet = document.createElement("form");
    sheet.setAttribute("aria-label", "Set Opening");
    sheet.append(labeled("Opening", numberInput("opening", set ? state.snapshot.opening : "")));
    sheet.append(dash(), cmd("Save", () => sheet.requestSubmit()));
    if (!set) {
      sheet.append(cmd("Not now", () => closeOverlay()));
    }
    sheet.addEventListener("submit", (event) => {
      event.preventDefault();
      void onSaveOpening(sheet);
    });
    const nodes: HTMLElement[] = [
      overlayTitle("OPENING"),
      dash(),
      muted(
        set
          ? "Cash at the start of this Month."
          : "Optional. Cash at the start of this Month. Close or Not now to leave it unset (0).",
      ),
      sheet,
    ];
    if (state.status) {
      nodes.push(statusLine(state.status));
    }
    return nodes;
  }

  function recurrentOverlay(): HTMLElement[] {
    const recurrent = state.snapshot.recurrentIncome;
    const sheet = document.createElement("form");
    sheet.setAttribute("aria-label", "Recurrent Income");
    sheet.append(
      labeled("Amount", numberInput("amount", recurrent?.amount ?? "")),
      labeled("Description", textInput("description", recurrent?.description ?? "")),
    );
    sheet.append(dash(), cmd("Save", () => sheet.requestSubmit()));
    if (recurrent) {
      sheet.append(
        cmd("Stop", () => {
          void mutate("/recurrent-income", { method: "DELETE" });
        }),
      );
    }
    sheet.addEventListener("submit", (event) => {
      event.preventDefault();
      void onSaveRecurrent(sheet);
    });
    const nodes: HTMLElement[] = [overlayTitle("RECURRENT INCOME"), dash(), sheet];
    if (state.status) {
      nodes.push(statusLine(state.status));
    }
    return nodes;
  }

  function newCatOverlay(kind: "expense" | "investment"): HTMLElement[] {
    const title = kind === "expense" ? "NEW EXPENSE CATEGORY" : "NEW INVESTMENT CATEGORY";
    const cap = kind === "expense" ? "Default Limit" : "Default Target";
    const showCap = kind === "investment" || featureOn(state.snapshot, "limits");
    const sheet = document.createElement("form");
    sheet.setAttribute(
      "aria-label",
      kind === "expense" ? "New Expense Category" : "New Investment Category",
    );
    sheet.append(labeled("Name", textInput("name", "")));
    if (showCap) {
      sheet.append(labeled(cap, numberInput("cap", 0)), muted(`${cap} becomes this Month's copy.`));
    }
    sheet.append(dash(), cmd("Save", () => sheet.requestSubmit()));
    sheet.addEventListener("submit", (event) => {
      event.preventDefault();
      void onSaveCat(kind, sheet);
    });
    const nodes: HTMLElement[] = [overlayTitle(title), dash(), sheet];
    if (state.status) {
      nodes.push(statusLine(state.status));
    }
    return nodes;
  }

  function nav(page: Page): HTMLElement {
    const row = document.createElement("p");
    row.className = "nav";
    row.append(
      cmd("Month", () => go("month"), page === "month"),
      cmd("Transactions", () => go("transactions"), page === "transactions"),
      cmd("Settings", () => go("settings"), page === "settings"),
      cmd("Add", () => openAdd()),
    );
    return row;
  }

  function monthHead(title?: string): HTMLElement[] {
    const current = sameMonth(state.snapshot.month, monthInTimezone(new Date(), state.user.timezone));
    const navRow = document.createElement("p");
    navRow.className = "month-nav";
    navRow.append(
      cmd("<", () => {
        void shiftMonth(-1);
      }, false, "previous Month"),
      cmd(">", () => {
        void shiftMonth(1);
      }, false, "next Month"),
    );
    return [
      brand(title ?? (current ? "THIS MONTH" : "MONTH")),
      heading(formatMonth(state.snapshot.month)),
      navRow,
    ];
  }

  function footer(): HTMLElement[] {
    const current = state.snapshot;
    const incomeOn = featureOn(current, "income");
    const cashOn = featureOn(current, "cash");
    const spent = current.expenses.reduce((sum, expense) => sum + expense.amount, 0);
    const incomeTotal = current.incomes.reduce((sum, income) => sum + income.amount, 0);
    const lines: HTMLElement[] = [];
    if (incomeOn) {
      lines.push(
        totalLine("Income / Spent", `${money(incomeTotal)} / ${money(spent)}`),
        totalLine("Saved", money(incomeTotal - spent)),
      );
    } else {
      lines.push(totalLine("Spent", money(spent)));
    }
    if (cashOn) {
      lines.push(totalLine("Closing", money(current.closing), true));
    }
    const nodes: HTMLElement[] = [double()];
    if (incomeOn && cashOn) {
      nodes.push(
        muted(
          featureOn(current, "investments")
            ? "Opening is Cash in. Saved is living only. Closing also moves with Investments."
            : "Opening is Cash in. Saved is living only.",
        ),
      );
    }
    const foot = document.createElement("div");
    foot.className = "foot";
    foot.append(...lines);
    nodes.push(foot);
    return nodes;
  }

  function featureRow(feature: Feature): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "line choice";
    button.append(span(feature.name), span(feature.enabled ? "ON" : "OFF"));
    button.addEventListener("click", () => {
      void mutate(`/features/${feature.id}`, { method: "PATCH", body: { enabled: !feature.enabled } });
    });
    return button;
  }

  function pickButton(name: string, kind: string, pick: Pick): HTMLButtonElement {
    const on = pickEquals(state.pick, pick);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "line choice";
    if (on) {
      button.setAttribute("aria-current", "true");
    }
    button.append(span(on ? `* ${name}` : name), span(on ? "chosen" : kind));
    button.addEventListener("click", () => {
      state.pick = pick;
      render();
    });
    return button;
  }

  function pickSummary(): HTMLElement {
    const pick = state.pick;
    if (!pick) {
      return muted("Choose a Category or Income.");
    }
    if (pick.kind === "income") {
      return chosenLine("Chosen: Income");
    }
    const category =
      pick.kind === "investment"
        ? state.snapshot.investmentCategories.find((entry) => entry.id === pick.id)
        : state.snapshot.categories.find((entry) => entry.id === pick.id);
    const kind = pick.kind === "investment" ? "Investment" : "Expense";
    return chosenLine(`Chosen: ${category?.name ?? "Category"} (${kind})`);
  }

  function addSubmitLabel(): string {
    if (state.pick?.kind === "income") {
      return "Add Income";
    }
    if (state.pick?.kind === "investment") {
      return "Add Investment";
    }
    return "Add Expense";
  }

  function ensurePick(): void {
    if (state.pick && pickStillValid(state.pick)) {
      return;
    }
    const firstExpense = state.snapshot.categories[0];
    if (firstExpense) {
      state.pick = { kind: "expense", id: firstExpense.id };
      return;
    }
    const firstInvestment = featureOn(state.snapshot, "investments")
      ? state.snapshot.investmentCategories[0]
      : undefined;
    if (firstInvestment) {
      state.pick = { kind: "investment", id: firstInvestment.id };
      return;
    }
    state.pick = featureOn(state.snapshot, "income") ? { kind: "income" } : null;
  }

  function pickStillValid(pick: Pick): boolean {
    if (pick.kind === "income") {
      return featureOn(state.snapshot, "income");
    }
    if (pick.kind === "investment") {
      return (
        featureOn(state.snapshot, "investments") &&
        state.snapshot.investmentCategories.some((category) => category.id === pick.id)
      );
    }
    return state.snapshot.categories.some((category) => category.id === pick.id);
  }

  function monthLedgerRows(): TxRow[] {
    return visibleTx().sort(
      (left, right) => right.date.localeCompare(left.date) || right.id.localeCompare(left.id),
    );
  }

  function visibleTx(): TxRow[] {
    const current = state.snapshot;
    return [
      ...current.expenses.map((expense) =>
        toRow("expense", expense, categoryName(current.categories, expense.categoryId)),
      ),
      ...current.investments.map((investment) =>
        toRow(
          "investment",
          investment,
          categoryName(current.investmentCategories, investment.categoryId),
        ),
      ),
      ...current.incomes.map((income) => toRow("income", income, "Income")),
    ];
  }

  function txLine(row: TxRow): HTMLElement {
    const cells = [span(row.date.slice(8)), span(row.description), mutedSpan(row.mark), span(money(row.amount))];
    if (row.id.startsWith("recurrent:")) {
      const line = document.createElement("p");
      line.className = "sku";
      line.append(...cells);
      return line;
    }
    const button = document.createElement("button");
    button.type = "button";
    button.className = "sku row";
    button.append(...cells);
    button.addEventListener("click", () => {
      state.edit = { kind: row.kind, id: row.id };
      state.overlay = "edit";
      state.status = "";
      render();
    });
    return button;
  }

  function findEdit(): TxRow | undefined {
    if (!state.edit) {
      return undefined;
    }
    return visibleTx().find((row) => row.kind === state.edit?.kind && row.id === state.edit.id);
  }

  function go(page: Page): void {
    state.page = page;
    state.overlay = null;
    state.status = "";
    render();
  }

  function openOverlay(overlay: Overlay): void {
    state.overlay = overlay;
    state.status = "";
    render();
  }

  function closeOverlay(): void {
    state.overlay = null;
    state.status = "";
    render();
  }

  function openAdd(pick?: Pick): void {
    state.overlay = "add";
    state.status = "";
    if (pick) {
      state.pick = pick;
    } else if (state.page === "category") {
      state.pick = categoryPick(state.categoryId, state.categoryKind);
    }
    render();
  }

  function openCategory(id: string, kind: "expense" | "investment"): void {
    state.page = "category";
    state.categoryId = id;
    state.categoryKind = kind;
    state.overlay = null;
    state.status = "";
    render();
  }

  async function shiftMonth(delta: number): Promise<void> {
    await refresh(addMonths(state.snapshot.month, delta));
  }

  async function onSaveAdd(sheet: HTMLFormElement): Promise<void> {
    const pick = state.pick;
    if (!pick) {
      state.status = "Choose a Category or Income.";
      render();
      return;
    }
    const data = new FormData(sheet);
    const body = {
      amount: Number(data.get("amount")),
      date: String(data.get("date") ?? ""),
      description: String(data.get("description") ?? ""),
    };
    if (pick.kind === "income") {
      await mutate("/incomes", { method: "POST", body });
      return;
    }
    await mutate(pick.kind === "investment" ? "/investments" : "/expenses", {
      method: "POST",
      body: { ...body, categoryId: pick.id },
    });
  }

  async function onSaveEdit(sheet: HTMLFormElement): Promise<void> {
    const row = findEdit();
    if (!row) {
      return;
    }
    const data = new FormData(sheet);
    const body = {
      amount: Number(data.get("amount")),
      date: String(data.get("date") ?? ""),
      description: String(data.get("description") ?? ""),
    };
    if (row.kind === "income") {
      await mutate(`/incomes/${row.id}`, { method: "PATCH", body });
      return;
    }
    await mutate(row.kind === "investment" ? `/investments/${row.id}` : `/expenses/${row.id}`, {
      method: "PATCH",
      body: { ...body, categoryId: row.categoryId },
    });
  }

  async function onDeleteEdit(): Promise<void> {
    const row = findEdit();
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
  }

  async function onSaveOpening(sheet: HTMLFormElement): Promise<void> {
    await mutate("/opening", {
      method: "PUT",
      body: { opening: Number(new FormData(sheet).get("opening")) },
    });
  }

  async function onSaveRecurrent(sheet: HTMLFormElement): Promise<void> {
    const data = new FormData(sheet);
    await mutate("/recurrent-income", {
      method: "PUT",
      body: {
        amount: Number(data.get("amount")),
        description: String(data.get("description") ?? ""),
      },
    });
  }

  async function onSaveCat(kind: "expense" | "investment", sheet: HTMLFormElement): Promise<void> {
    const data = new FormData(sheet);
    const name = String(data.get("name") ?? "");
    const cap = Number(data.get("cap") ?? 0);
    if (kind === "investment") {
      await mutate("/investment-categories", {
        method: "POST",
        body: { name, defaultTarget: Number.isFinite(cap) ? cap : 0 },
      });
      return;
    }
    const body: Record<string, unknown> = { name };
    if (featureOn(state.snapshot, "limits")) {
      body.defaultLimit = Number.isFinite(cap) ? cap : 0;
    }
    await mutate("/expense-categories", { method: "POST", body });
  }

  async function onSaveCategory(sheet: HTMLFormElement): Promise<void> {
    const data = new FormData(sheet);
    const name = String(data.get("name") ?? "");
    const month = state.snapshot.month;
    const limitsOn = featureOn(state.snapshot, "limits");
    if (state.categoryKind === "investment") {
      const ok = await mutate(
        `/investment-categories/${state.categoryId}`,
        { method: "PATCH", body: { name, defaultTarget: Number(data.get("defaultCap") ?? 0) } },
        { deferRefresh: true },
      );
      if (!ok) {
        return;
      }
      await mutate(
        `/month-targets/${state.categoryId}`,
        {
          method: "PATCH",
          body: { target: Number(data.get("cap") ?? 0), year: month.year, month: month.month },
        },
        { deferRefresh: true },
      );
      await refresh(month);
      return;
    }
    const body: Record<string, unknown> = { name };
    if (limitsOn) {
      body.defaultLimit = Number(data.get("defaultCap") ?? 0);
    }
    const ok = await mutate(`/expense-categories/${state.categoryId}`, { method: "PATCH", body }, { deferRefresh: true });
    if (!ok) {
      return;
    }
    if (limitsOn) {
      await mutate(
        `/month-limits/${state.categoryId}`,
        { method: "PATCH", body: { limit: Number(data.get("cap") ?? 0), year: month.year, month: month.month } },
        { deferRefresh: true },
      );
    }
    await refresh(month);
  }

  async function mutate(
    url: string,
    request: { method: string; body?: Record<string, unknown> },
    options?: { deferRefresh?: boolean },
  ): Promise<boolean> {
    state.status = "";
    const response = await fetch(url, {
      method: request.method,
      credentials: "include",
      headers: request.body ? { "content-type": "application/json" } : undefined,
      body: request.body ? JSON.stringify(request.body) : undefined,
    }).catch(() => null);
    if (!response) {
      state.status = "Could not reach the tracker.";
      render();
      return false;
    }
    if (!response.ok) {
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      state.status = payload.error ?? "Could not save.";
      render();
      return false;
    }
    if (options?.deferRefresh) {
      return true;
    }
    state.overlay = null;
    state.edit = null;
    await refresh(state.snapshot.month);
    return true;
  }

  async function refresh(month: Month): Promise<void> {
    const next = await loadLedger(month);
    if (!next) {
      state.status = "Could not load this Month.";
      render();
      return;
    }
    state.snapshot = next;
    if (state.page === "category") {
      const exists =
        state.categoryKind === "investment"
          ? next.investmentCategories.some((category) => category.id === state.categoryId)
          : next.categories.some((category) => category.id === state.categoryId);
      if (!exists) {
        state.page = "month";
      }
    }
    render();
  }

  render();
}

export async function loadLedger(month?: Month): Promise<LedgerSnapshot | undefined> {
  const query = month ? `?year=${month.year}&month=${month.month}` : "";
  const response = await fetch(`/ledger${query}`, { credentials: "include" }).catch(() => null);
  if (!response?.ok) {
    return undefined;
  }
  return (await response.json()) as LedgerSnapshot;
}

export function statusLine(text: string): HTMLParagraphElement {
  const line = document.createElement("p");
  line.className = "notice";
  line.setAttribute("role", "status");
  line.textContent = text;
  return line;
}

function toRow(kind: Kind, item: Expense | Investment | Income, mark: string): TxRow {
  return {
    id: item.id,
    kind,
    categoryId: "categoryId" in item ? item.categoryId : "",
    date: item.date,
    description: item.description,
    amount: item.amount,
    mark,
  };
}

function categoryPick(id: string, kind: "expense" | "investment"): Pick {
  return kind === "investment" ? { kind: "investment", id } : { kind: "expense", id };
}

function featureOn(snapshot: LedgerSnapshot, id: FeatureId): boolean {
  return snapshot.features.find((feature) => feature.id === id)?.enabled !== false;
}

function spentIn(snapshot: LedgerSnapshot, categoryId: string): number {
  return snapshot.expenses
    .filter((expense) => expense.categoryId === categoryId)
    .reduce((sum, expense) => sum + expense.amount, 0);
}

function investedIn(snapshot: LedgerSnapshot, categoryId: string): number {
  return snapshot.investments
    .filter((investment) => investment.categoryId === categoryId)
    .reduce((sum, investment) => sum + investment.amount, 0);
}

function categoryName(categories: { id: string; name: string }[], id: string): string {
  return categories.find((category) => category.id === id)?.name ?? "Category";
}

function pickEquals(left: Pick | null, right: Pick): boolean {
  if (!left || left.kind !== right.kind) {
    return false;
  }
  if (left.kind === "income" || right.kind === "income") {
    return true;
  }
  return left.id === right.id;
}

function money(value: number): string {
  return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function formatMonth(month: Month): string {
  return new Date(Date.UTC(month.year, month.month - 1, 1)).toLocaleString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function sameMonth(left: Month, right: Month): boolean {
  return left.year === right.year && left.month === right.month;
}

function addMonths(month: Month, delta: number): Month {
  const date = new Date(Date.UTC(month.year, month.month - 1 + delta, 1));
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 };
}

function monthInTimezone(at: Date, timezone: string): Month {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "numeric",
  }).formatToParts(at);
  return {
    year: Number(parts.find((part) => part.type === "year")?.value),
    month: Number(parts.find((part) => part.type === "month")?.value),
  };
}

function todayStamp(timezone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function defaultDate(month: Month, timezone: string): string {
  const today = todayStamp(timezone);
  const [year, monthNumber] = today.split("-").map(Number);
  if (year === month.year && monthNumber === month.month) {
    return today;
  }
  return `${month.year}-${String(month.month).padStart(2, "0")}-01`;
}

function kindLabel(kind: Kind): string {
  if (kind === "income") {
    return "Income";
  }
  return kind === "investment" ? "Investment" : "Expense";
}

function cmd(label: string, onClick: () => void, current = false, ariaLabel?: string): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "cmd";
  button.textContent = label;
  if (ariaLabel) {
    button.setAttribute("aria-label", ariaLabel);
  }
  if (current) {
    button.setAttribute("aria-current", "page");
  }
  button.addEventListener("click", onClick);
  return button;
}

function sectionHead(label: string, onAdd: () => void, addLabel: string): HTMLElement {
  const row = document.createElement("p");
  row.className = "line";
  const name = document.createElement("span");
  name.className = "muted";
  name.textContent = label;
  row.append(name, cmd("Add", onAdd, false, addLabel));
  return row;
}

function categoryRow(name: string, amount: string, onClick: () => void): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "line row";
  button.append(span(name), span(amount));
  button.addEventListener("click", onClick);
  return button;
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

function numberInput(name: string, value: number | ""): HTMLInputElement {
  const input = document.createElement("input");
  input.type = "number";
  input.name = name;
  input.step = "0.01";
  input.value = value === "" ? "" : String(value);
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

function dash(): HTMLParagraphElement {
  const line = document.createElement("p");
  line.className = "dash";
  line.textContent = "--------------------------------";
  return line;
}

function double(): HTMLParagraphElement {
  const line = document.createElement("p");
  line.className = "dash";
  line.textContent = "================================";
  return line;
}

function brand(text: string): HTMLParagraphElement {
  const line = document.createElement("p");
  line.className = "brand";
  line.textContent = text;
  return line;
}

function heading(text: string): HTMLHeadingElement {
  const title = document.createElement("h1");
  title.textContent = text;
  return title;
}

function muted(text: string): HTMLParagraphElement {
  const line = document.createElement("p");
  line.className = "muted";
  line.textContent = text;
  return line;
}

function mutedCenter(text: string): HTMLParagraphElement {
  const line = muted(text);
  line.style.textAlign = "center";
  return line;
}

function emptyLine(text: string): HTMLParagraphElement {
  const line = document.createElement("p");
  line.className = "empty";
  line.textContent = text;
  return line;
}

function chosenLine(text: string): HTMLParagraphElement {
  const line = document.createElement("p");
  line.className = "chosen";
  line.textContent = text;
  return line;
}

function totalLine(label: string, amount: string, strong = false): HTMLParagraphElement {
  const line = document.createElement("p");
  line.className = strong ? "line total" : "line";
  line.append(span(label), span(amount));
  return line;
}

function paragraph(text: string): HTMLParagraphElement {
  const line = document.createElement("p");
  line.textContent = text;
  return line;
}

function paragraphWith(...children: HTMLElement[]): HTMLParagraphElement {
  const line = document.createElement("p");
  line.append(...children);
  return line;
}

function span(text: string): HTMLSpanElement {
  const node = document.createElement("span");
  node.textContent = text;
  return node;
}

function mutedSpan(text: string): HTMLSpanElement {
  const node = span(text);
  node.className = "muted";
  return node;
}
