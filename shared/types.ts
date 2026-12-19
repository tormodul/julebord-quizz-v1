// Types shared by the frontend and the API (design.md §3, §10).

export type Category = "basic" | "music" | "challenge";
export const CATEGORIES: Category[] = ["basic", "music", "challenge"];

export type QuestionType = "choice" | "text" | "number" | "song" | "songtext" | "challenge";
/** Which answer types each category allows [Q-3, Q-5, Q-7]. */
export const TYPES_BY_CATEGORY: Record<Category, QuestionType[]> = {
  basic: ["choice", "text", "number"],
  music: ["song", "songtext", "choice", "text"],
  challenge: ["challenge"],
};

/** Who submits: one slot, either, each phone its own answer (music), or "pass": one phone plays
 *  the song and the other answers, alternating A/B through the round [SP-3, Q-4]. */
export type AnswerSlot = "A" | "B" | "any" | "each" | "pass" | "solo"; // solo: every player answers alone, points to that player only
export const isSongType = (t: QuestionType) => t === "song" || t === "songtext";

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
  vote?: boolean; // text: at the reveal, everyone votes on the other groups' answers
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
  /** Songs: seconds of the clip to play (null = the whole 30 s preview). */
  clipS?: number | null;
  /** Set only inside a running round for "pass" questions: which phone plays the song. */
  plays?: "A" | "B";
};

export type QuestionBankExport = {
  format: "julebord-quiz/questions@1";
  exportedAt: string;
  questions: Question[];
};
