export type ChatButton = { label: string; data?: string; url?: string };

export type ChatReply = {
  chatId: number;
  text: string;
  buttons: ChatButton[][];
  parseMode?: "HTML";
};

export function reply(
  chatId: number,
  text: string,
  buttons: ChatButton[][],
  parseMode?: "HTML",
): ChatReply {
  return parseMode ? { chatId, text, buttons, parseMode } : { chatId, text, buttons };
}

export function button(label: string, data: string): ChatButton {
  return { label, data };
}
