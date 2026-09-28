import { createBot, type ChatButton, type ChatReply, type TelegramUpdate } from "./bot.ts";

const token = required("BOT_TOKEN");
const credential = required("BOT_CREDENTIAL");
const apiBase = Deno.env.get("API_ORIGIN") ?? "http://127.0.0.1:3000";
const signInUrl = Deno.env.get("WEB_ORIGIN") ?? "http://127.0.0.1:5173/";
const bot = createBot({ apiBase, credential, signInUrl });

let offset = 0;
while (true) {
  const updates = await getUpdates(token, offset);
  for (const update of updates) {
    offset = update.update_id + 1;
    if (update.callback_query?.id) {
      await telegram(token, "answerCallbackQuery", { callback_query_id: update.callback_query.id });
    }
    for (const message of await bot.handle(update)) {
      await sendMessage(token, message);
    }
  }
}

async function getUpdates(botToken: string, nextOffset: number): Promise<TelegramUpdate[]> {
  const response = await fetch(
    `https://api.telegram.org/bot${botToken}/getUpdates?timeout=25&offset=${nextOffset}`,
  );
  if (!response.ok) {
    await delay(1000);
    return [];
  }
  const body = (await response.json()) as { result?: TelegramUpdate[] };
  return body.result ?? [];
}

async function sendMessage(botToken: string, message: ChatReply): Promise<void> {
  await telegram(botToken, "sendMessage", {
    chat_id: message.chatId,
    text: message.text,
    parse_mode: message.parseMode,
    reply_markup: message.buttons.length ? { inline_keyboard: message.buttons.map(toRow) } : undefined,
  });
}

function toRow(row: ChatButton[]) {
  return row.map((button) =>
    button.url
      ? { text: button.label, web_app: { url: button.url } }
      : { text: button.label, callback_data: button.data },
  );
}

async function telegram(botToken: string, method: string, body: Record<string, unknown>): Promise<void> {
  await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function required(name: string): string {
  const value = Deno.env.get(name);
  if (!value) {
    throw new Error(`${name} is required`);
  }
  return value;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
