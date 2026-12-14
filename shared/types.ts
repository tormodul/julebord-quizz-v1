// Types shared by the frontend and the API (design.md §3, §10).

export type Category = "basic" | "music" | "challenge";
export const CATEGORIES: Category[] = ["basic", "music", "challenge"];

export type QuestionType = "choice" | "text" | "number" | "song" | "challenge";
/** Which answer types each category allows [Q-3, Q-5, Q-7]. */
export const TYPES_BY_CATEGORY: Record<Category, QuestionType[]> = {
  basic: ["choice", "text", "number"],
  music: ["song", "choice", "text"],
  challenge: ["challenge"],
};

/** Who submits: one slot, either, or each phone its own answer (music) [SP-3, Q-4]. */
export type AnswerSlot = "A" | "B" | "any" | "each";

export type Slot = "A" | "B" | "C" | "AB";

/** A piece of a question shown to someone: shared, or one slot's part [SP-1, SP-2]. */
export type Part = {
  text?: string;
  image?: string; // URL
  showsOptions?: boolean; // this phone shows the answer options
};

/** Private answer: never sent to players or the screen before reveal [QM-2]. */
export type Answer = {
  correct?: number | string; // choice: option index · number: value · text: model answer
  aliases?: string[];
  note?: string; // judging note for text/challenges
};

export type Question = {
  id: string;
  category: Category;
  sort: number;
  active: boolean;
  type: QuestionType;
  shared: Part; // everyone, including the presenter screen
  partA: Part | null; // null = shared question
  partB: Part | null;
  answerSlot: AnswerSlot;
  options: string[] | null; // choice
  answer: Answer | null;
  points: number;
  timeLimitS: number | null;
};

export type QuestionBankExport = {
  format: "julebord-quiz/questions@1";
  exportedAt: string;
  questions: Question[];
};
