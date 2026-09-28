import type { ChatReply } from "./menus.ts";

const SIGN_IN_TEXT = "Sign in to use your ledger.";

export function signInReply(chatId: number, url: string): ChatReply {
  return {
    chatId,
    text: SIGN_IN_TEXT,
    buttons: [[{ label: "Sign in", url }]],
  };
}
