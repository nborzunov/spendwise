export type TelegramUpdate = {
  update_id: number;
  message?: {
    text?: string;
    chat: { id: number; type: string };
    from?: { id: number };
    photo?: unknown[];
    document?: unknown;
  };
  callback_query?: {
    id: string;
    from: { id: number };
    data?: string;
    message?: { chat: { id: number; type: string } };
  };
};

export type ChatEvent = {
  userId: number;
  chatId: number;
  text?: string;
  data?: string;
  file: boolean;
};

export function readUpdate(update: TelegramUpdate): ChatEvent | undefined {
  if (update.callback_query) {
    const chat = update.callback_query.message?.chat;
    if (chat?.type !== "private" || chat?.id !== update.callback_query.from.id) {
      return undefined;
    }
    return {
      userId: update.callback_query.from.id,
      chatId: chat.id,
      data: update.callback_query.data,
      file: false,
    };
  }
  const message = update.message;
  if (!message?.from || message.chat.type !== "private" || message.from.id !== message.chat.id) {
    return undefined;
  }
  return {
    userId: message.from.id,
    chatId: message.chat.id,
    text: message.text?.trim(),
    file: Boolean(message.photo?.length || message.document),
  };
}

export function commandName(text: string | undefined): string | undefined {
  if (!text?.startsWith("/")) {
    return undefined;
  }
  return text.split(/[\s@]/)[0];
}
