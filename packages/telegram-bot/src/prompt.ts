export type Kind = "expense" | "investment";
export type EntryKind = Kind | "income";
export type Editing = "none" | "description" | "date";

export type Prompt =
  | { type: "category-name"; kind: Kind }
  | { type: "category-amount"; kind: Kind; name: string }
  | { type: "category-rename"; kind: Kind; id: string }
  | { type: "category-default"; kind: Kind; id: string }
  | { type: "category-month"; kind: Kind; id: string }
  | { type: "tx-amount"; kind: Kind; categoryId: string }
  | {
      type: "tx-summary";
      kind: Kind;
      categoryId: string;
      amount: number;
      description: string;
      date: string;
      editing: Editing;
    }
  | { type: "typed-category"; amount: number; description: string; date: string }
  | { type: "income-amount" }
  | { type: "income-summary"; amount: number; description: string; date: string; editing: Editing }
  | { type: "edit-amount"; kind: EntryKind; id: string }
  | { type: "edit-description"; kind: EntryKind; id: string }
  | { type: "edit-date"; kind: EntryKind; id: string }
  | { type: "recurrent-amount" }
  | { type: "recurrent-description"; amount: number };

export type PromptStore = {
  current(chatId: number): Prompt | undefined;
  ask(chatId: number, prompt: Prompt): void;
  clear(chatId: number): void;
};

export function createPrompts(): PromptStore {
  const prompts = new Map<number, Prompt>();
  return {
    current(chatId) {
      return prompts.get(chatId);
    },
    ask(chatId, prompt) {
      prompts.set(chatId, prompt);
    },
    clear(chatId) {
      prompts.delete(chatId);
    },
  };
}
