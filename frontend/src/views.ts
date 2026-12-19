// Shapes of the API views (mirrors api/src/flow.ts)
import type { AnswerSlot, Category, Part, Question, QuestionType, Slot } from "../../shared/types";

export type Phase = "lobby" | "groups" | "intro" | "open" | "locked" | "reveal" | "leaderboard" | "podium";

export type SessionSummary = {
  code: string;
  status: "lobby" | "live" | "finished";
  phase: Phase;
  round: number;
  category: Category;
  rounds: number;
  paused: boolean;
  board: boolean;
  endsAt: string | null;
  timerEndsAt: string | null;
  pollMs: number;
  version: number;
  serverNow: string;
};

export type QuestionView = {
  id: string;
  type: QuestionType;
  category: Category;
  number: number;
  count: number;
  shared: Part;
  split: boolean;
  part: Part | null;
  options: string[] | null;
  canAnswer: boolean;
  answerSlot: AnswerSlot;
  plays?: "A" | "B" | null;
  vote?: boolean;
  revealText?: string | null;
  points: number;
  timeLimitS: number | null;
  correct?: number | string | null;
  note?: string | null;
};

export type AnswerValue = { choice?: number; text?: string; number?: number; artist?: string; title?: string };
export type BoardEntry = { name: string; points: number; rank: number; me?: boolean };

export type PlayerView = {
  session: SessionSummary;
  me: { id: string; name: string; points: number; rank: number | null; of: number };
  group: { no: number; slot: Slot; mates: { name: string; slot: Slot }[] } | null;
  players?: string[];
  leaderboard?: BoardEntry[];
  question?: QuestionView;
  answer?: { slot: string; value: AnswerValue | null; points?: number | null } | null;
  clip?: { plays?: boolean; available: boolean; key?: string | null; startS?: number; lengthS?: number | null };
  vote?: { options: { key: string; text: string }[]; mine: string | null };
  song?: { title: string; artist: string; spotifyUrl?: string; coverUrl?: string; answer?: string | null } | null;
  groupPoints?: number;
};

// ---------------------------------------------------------------- master (mirrors masterView in api/src/flow.ts)

export type MasterAnswer = { groupNo: number; slot: string; value: AnswerValue | null; points: number | null; auto: number | null; updatedAt: string };
export type MasterView = {
  session: SessionSummary;
  qIndex: number;
  roundQuestions: Question[];
  question: Question | null;
  players: { id: string; name: string; isBot: boolean; lastSeen: string | null }[];
  groups: { no: number; members: { id: string; name: string; slot: Slot; isBot: boolean }[] }[];
  answers: MasterAnswer[];
  leaderboard: { id: string; name: string; isBot: boolean; points: number; rank: number }[];
  assignments: Assignment[];
  votes: VoteEntry[] | null;
  chugs: Record<string, number>;
};
export type VoteEntry = { groupNo: number; key: string; text: string; votes: number };
export type Assignment = { questionId: string; round: number; groupNo: number; slot: "A" | "B" | "P"; clipId: string; answer: string | null; title: string; artist: string };
export type Clip = { id: string; title: string; artist: string; spotifyId: string | null; spotifyUrl: string | null; coverUrl: string | null; durationS: number | null; startS: number | null; playS: number | null; answer: string | null };
export type SessionListItem = { code: string; status: string; phase: string; round: number; created_at: string; players: number };
