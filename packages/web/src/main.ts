import type { User } from "@finance-tracker/domain";
import "./style.css";

const form = document.querySelector<HTMLFormElement>("#sign-in");
const codeField = document.querySelector<HTMLLabelElement>("#code-field");
const notice = document.querySelector<HTMLParagraphElement>("#status");
const signedIn = document.querySelector<HTMLParagraphElement>("#session");
const submit = form?.querySelector("button");

if (form && codeField && notice && signedIn && submit) {
  void restoreSession(form, signedIn);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void onSubmit(form, codeField, notice, signedIn, submit).catch(() => {
      notice.textContent = "Could not reach the tracker.";
    });
  });
}

async function restoreSession(form: HTMLFormElement, signedIn: HTMLParagraphElement): Promise<void> {
  try {
    const response = await fetch("/me", { credentials: "include" });
    if (!response.ok) {
      return;
    }
    const body = (await response.json()) as { user: User };
    showSignedIn(form, signedIn, body.user);
  } catch {
    return;
  }
}

async function onSubmit(
  form: HTMLFormElement,
  codeField: HTMLLabelElement,
  notice: HTMLParagraphElement,
  signedIn: HTMLParagraphElement,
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
  showSignedIn(form, signedIn, body.user);
}

function showSignedIn(form: HTMLFormElement, signedIn: HTMLParagraphElement, user: User): void {
  form.hidden = true;
  form.setAttribute("aria-hidden", "true");
  signedIn.hidden = false;
  signedIn.textContent = `Signed in as ${user.email}`;
}
