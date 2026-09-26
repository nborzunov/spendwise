import type { User } from "@finance-tracker/domain";
import { mount } from "svelte";
import Ticket from "./components/Ticket.svelte";
import { loadLedger } from "./lib/api";
import { createTicketStore } from "./lib/store.svelte";

const form = document.querySelector<HTMLFormElement>("#sign-in");
const heading = document.querySelector<HTMLHeadingElement>("h1");
const codeField = document.querySelector<HTMLLabelElement>("#code-field");
const notice = document.querySelector<HTMLParagraphElement>("#status");
const submit = form?.querySelector<HTMLButtonElement>("button[type='submit']");
const resend = document.querySelector<HTMLButtonElement>("#resend-code");
const app = document.querySelector<HTMLElement>("#app");

if (form && heading && codeField && notice && submit && resend && app) {
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void onSubmit(form, heading, codeField, notice, submit, resend, app).catch(() => {
      notice.textContent = "Could not reach the tracker.";
    });
  });
  resend.addEventListener("click", () => {
    void onResend(form, notice).catch(() => {
      notice.textContent = "Could not reach the tracker.";
    });
  });
  void restoreSession(heading, form, app, notice);
}

async function restoreSession(
  heading: HTMLHeadingElement,
  form: HTMLFormElement,
  app: HTMLElement,
  notice: HTMLParagraphElement,
): Promise<void> {
  try {
    const response = await fetch("/me", { credentials: "include" });
    if (!response.ok) {
      return;
    }
    const body = (await response.json()) as { user: User };
    if (await finishInTelegram(notice)) {
      return;
    }
    await enterTicket(heading, form, app, body.user);
  } catch {
    notice.textContent = "";
  }
}

async function onSubmit(
  form: HTMLFormElement,
  heading: HTMLHeadingElement,
  codeField: HTMLLabelElement,
  notice: HTMLParagraphElement,
  submit: HTMLButtonElement,
  resend: HTMLButtonElement,
  app: HTMLElement,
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
    resend.hidden = false;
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
  if (await finishInTelegram(notice)) {
    return;
  }
  await enterTicket(heading, form, app, body.user);
}

async function finishInTelegram(notice: HTMLParagraphElement): Promise<boolean> {
  const initData = telegramInitData();
  if (!initData) {
    return false;
  }
  const linked = await fetch("/telegram/link", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ initData }),
  });
  if (!linked.ok) {
    notice.textContent = "That sign-in could not be confirmed.";
    return true;
  }
  telegramWebApp()?.close?.();
  return true;
}

function telegramInitData(): string {
  return telegramWebApp()?.initData ?? "";
}

function telegramWebApp(): { initData?: string; close?: () => void } | undefined {
  const webApp = (window as Window & { Telegram?: { WebApp?: { initData?: string; close?: () => void } } })
    .Telegram?.WebApp;
  return webApp;
}

async function onResend(form: HTMLFormElement, notice: HTMLParagraphElement): Promise<void> {
  const email = String(new FormData(form).get("email") ?? "");
  notice.textContent = "";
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
  const body = (await response.json()) as { sent?: boolean };
  notice.textContent = body.sent
    ? "We sent a new one-time code to your email."
    : "Wait a minute before requesting another code.";
}

async function enterTicket(
  heading: HTMLHeadingElement,
  form: HTMLFormElement,
  app: HTMLElement,
  user: User,
): Promise<void> {
  heading.hidden = true;
  form.hidden = true;
  form.setAttribute("aria-hidden", "true");
  app.hidden = false;
  document.body.classList.add("ticket");
  const snapshot = await loadLedger();
  if (!snapshot) {
    app.replaceChildren(statusLine("Could not load this Month."));
    return;
  }
  const store = createTicketStore(user, snapshot);
  mount(Ticket, { target: app, props: { store } });
}

function statusLine(text: string): HTMLParagraphElement {
  const line = document.createElement("p");
  line.className = "notice";
  line.setAttribute("role", "status");
  line.textContent = text;
  return line;
}
