import { createLedgerClient, type LedgerClient } from "./ledger.ts";
import {
  helpReply,
  isListOrReport,
  listOrReport,
  mainMenu,
  menuReply,
  reply,
  type ChatReply,
} from "./menus.ts";
import { createPosting, parseTypedExpense } from "./posting.ts";
import { createPrompts } from "./prompt.ts";
import { signInReply } from "./sign-in.ts";
import { commandName, readUpdate, type TelegramUpdate } from "./updates.ts";

export type { ChatButton, ChatReply } from "./menus.ts";
export type { TelegramUpdate } from "./updates.ts";

export function createBot(options: {
  apiBase: string;
  credential: string;
  signInUrl: string;
  fetchImpl?: typeof fetch;
  now?: () => Date;
  client?: LedgerClient;
}) {
  const now = options.now ?? (() => new Date());
  const inner =
    options.client ??
    createLedgerClient({
      baseUrl: options.apiBase,
      credential: options.credential,
      fetchImpl: options.fetchImpl,
      now,
    });
  let idempotencyKey: string | undefined;
  const client: LedgerClient = {
    me: (telegramUserId) => inner.me(telegramUserId),
    ledger: (telegramUserId, month) => inner.ledger(telegramUserId, month),
    send: (telegramUserId, path, method, body) =>
      inner.send(telegramUserId, path, method, body, idempotencyKey),
  };
  const prompts = createPrompts();
  const posting = createPosting({ client, prompts, now });

  return {
    async handle(update: TelegramUpdate): Promise<ChatReply[]> {
      idempotencyKey = `telegram:${update.update_id}`;
      try {
        return await replyTo(update);
      } finally {
        idempotencyKey = undefined;
      }
    },
  };

  async function replyTo(update: TelegramUpdate): Promise<ChatReply[]> {
    const event = readUpdate(update);
    if (!event) {
      return [];
    }
    const user = await client.me(String(event.userId));
    if (!user) {
      prompts.clear(event.chatId);
      return [signInReply(event.chatId, options.signInUrl)];
    }
    const snapshot = await client.ledger(String(event.userId));
    if (!snapshot) {
      prompts.clear(event.chatId);
      return [signInReply(event.chatId, options.signInUrl)];
    }
    if (event.file) {
      return [reply(event.chatId, "Files are not accepted.", [])];
    }
    const command = commandName(event.text);
    if (command === "/cancel" || event.data === "cancel") {
      prompts.clear(event.chatId);
      return [reply(event.chatId, "Cancelled.", mainMenu())];
    }
    if (event.data?.startsWith("menu:")) {
      prompts.clear(event.chatId);
      return [menuReply(event.chatId, event.data, snapshot)];
    }
    if (event.data && isListOrReport(event.data)) {
      return [
        await listOrReport(
          event.chatId,
          String(event.userId),
          event.data,
          user,
          snapshot,
          client,
          now,
          options.signInUrl,
        ),
      ];
    }
    if (event.data) {
      return [await posting.onButton(event, user, snapshot)];
    }
    if (command === "/start" || command === "/menu") {
      prompts.clear(event.chatId);
      return [reply(event.chatId, "Ledger", mainMenu())];
    }
    if (command === "/help") {
      return [helpReply(event.chatId, snapshot)];
    }
    const prompt = prompts.current(event.chatId);
    if (prompt && event.text !== undefined) {
      return [await posting.onPrompt(event, user, snapshot, prompt)];
    }
    if (event.text) {
      const typed = parseTypedExpense(event.text);
      if (typed) {
        return [await posting.onTyped(event, user, snapshot, typed)];
      }
    }
    return [reply(event.chatId, "Ledger", mainMenu())];
  }
}
