import { createHmac } from "node:crypto";
import { expect, test, type APIRequestContext, type BrowserContext, type Page } from "@playwright/test";
import { signIn } from "./helpers";

const BOT_TOKEN = "123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw";

test("opened from Telegram, a code links the chat and closes without the Month ticket", async ({
  browser,
  request,
}) => {
  const context = await browser.newContext();
  await stubTelegramScript(context);
  const page = await context.newPage();
  await openFromTelegram(page, 4242);
  await expect(page.getByText(/telegram/i)).toHaveCount(0);
  await expect(page.getByLabel("Email")).toBeVisible();
  await submitCode(page, request, "telegram-ada@example.com");
  await expect.poll(() => closed(page)).toBe(true);
  await expect(page.getByText("THIS MONTH")).toHaveCount(0);
  const ledger = await request.get("http://127.0.0.1:3100/features", { headers: botHeaders("4242") });
  expect(ledger.ok()).toBeTruthy();
  await context.close();
});

test("an existing session opened from Telegram links and closes without the Month ticket", async ({
  browser,
  request,
}) => {
  const context = await browser.newContext();
  await stubTelegramScript(context);
  const page = await context.newPage();
  await signIn(page, request, "telegram-session@example.com");
  const mini = await context.newPage();
  await openFromTelegram(mini, 4242);
  await expect.poll(() => closed(mini)).toBe(true);
  await expect(mini.getByText("THIS MONTH")).toHaveCount(0);
  await expect(mini.getByText(/telegram/i)).toHaveCount(0);
  const ledger = await request.get("http://127.0.0.1:3100/features", { headers: botHeaders("4242") });
  expect(ledger.ok()).toBeTruthy();
  await context.close();
});

test("a bad code inside Telegram stays on the form and links nothing", async ({ browser, request }) => {
  const context = await browser.newContext();
  await stubTelegramScript(context);
  const page = await context.newPage();
  await openFromTelegram(page, 7777);
  await page.getByLabel("Email").fill("telegram-bad@example.com");
  await page.getByRole("button", { name: "Send code" }).click();
  await expect(page.getByRole("status")).toContainText("We sent a one-time code");
  await page.getByLabel("One-time code").fill("000000");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("status")).toContainText("invalid or expired");
  await expect(page.getByLabel("Email")).toBeVisible();
  await expect(page.getByText("THIS MONTH")).toHaveCount(0);
  expect(await closed(page)).toBe(false);
  const ledger = await request.get("http://127.0.0.1:3100/features", { headers: botHeaders("7777") });
  expect(ledger.status()).toBe(401);
  await context.close();
});

async function submitCode(page: Page, request: APIRequestContext, email: string) {
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send code" }).click();
  await expect(page.getByRole("status")).toContainText("We sent a one-time code");
  const inbox = await request.get("http://127.0.0.1:3100/__test__/inbox", { params: { email } });
  expect(inbox.ok()).toBeTruthy();
  const body = (await inbox.json()) as { code: string };
  await page.getByLabel("One-time code").fill(body.code);
  await page.getByRole("button", { name: "Sign in" }).click();
}

function botHeaders(telegramUserId: string): Record<string, string> {
  return {
    authorization: "Bearer bot-credential-test",
    "x-telegram-user-id": telegramUserId,
  };
}

function closed(page: Page): Promise<boolean> {
  return page.evaluate(() =>
    Boolean((window as Window & { __telegramClosed?: boolean }).__telegramClosed),
  );
}

function signedInitData(userId: number): string {
  const user = JSON.stringify({ id: userId, first_name: "Ada" });
  const fields: Record<string, string> = {
    auth_date: String(Math.floor(Date.now() / 1000)),
    query_id: "AAE",
    user,
  };
  const dataCheck = Object.keys(fields)
    .sort()
    .map((key) => `${key}=${fields[key]}`)
    .join("\n");
  const secret = createHmac("sha256", "WebAppData").update(BOT_TOKEN).digest();
  const hash = createHmac("sha256", secret).update(dataCheck).digest("hex");
  return `auth_date=${fields.auth_date}&query_id=AAE&user=${encodeURIComponent(user)}&hash=${hash}`;
}

async function stubTelegramScript(context: BrowserContext) {
  await context.route("https://telegram.org/js/telegram-web-app.js", (route) =>
    route.fulfill({ status: 200, contentType: "application/javascript", body: "" }),
  );
}

async function openFromTelegram(page: Page, userId: number) {
  await page.addInitScript(installTelegram, signedInitData(userId));
  await page.goto("/");
}

function installTelegram(initData: string) {
  const view = window as Window & {
    Telegram?: { WebApp: { initData: string; close: () => void } };
    __telegramClosed?: boolean;
  };
  view.Telegram = {
    WebApp: {
      initData,
      close() {
        view.__telegramClosed = true;
      },
    },
  };
}
