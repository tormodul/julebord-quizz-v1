// All Norwegian UI text in one place [D-5] + category look [D-3, Q-1]
import type { Category } from "../../shared/types";

// Which edition the site shows. "julebord" = the boys' party (19 Dec 2026); "familie" = family Christmas (25 + 26 Dec 2026).
// The questions are switched separately: api/seed/familie-2026.mjs (active question set per environment).
export const EDITION: "julebord" | "familie" = "familie";
const FAMILY = EDITION === "familie";

export const EVENT_START_UTC = FAMILY
  ? Date.UTC(2026, 11, 26, 17, 0, 0) // 26 Dec 2026 18:00 Oslo (family v3)
  : Date.UTC(2026, 11, 19, 17, 0, 0); // 19 Dec 2026 18:00 Oslo [L-2]
/** Front-page / lobby photo; the family edition has none (decorative emojis instead). */
export const SHOW_HERO = !FAMILY;
export const SLOT_C_TRACK = "2xApGjvGHM3xrawfnArFzD"; // the slot-C song [GR-8]

export const CATEGORY: Record<Category, { name: string; emoji: string; color: string; rule: string }> = {
  basic: { name: "Basic", emoji: "🎯", color: "#E8C468", rule: "Vanlige spørsmål, men dere har hver deres halvdel. Snakk sammen!" },
  music: { name: "Musikk", emoji: "🎵", color: "#D63B3B", rule: "Hver mobil spiller sin egen hemmelige låt. Gjett artist og tittel!" },
  challenge: { name: "Utfordringer", emoji: "🔥", color: "#C98A4B", rule: "Gjør oppgaven sammen. Quizmasteren dømmer." },
};

export const ROASTS = [
  "Selv bamsen hadde klart den 🧸",
  FAMILY ? "Auda. Den var vanskeligere enn å pakke inn en sykkel 🎁" : "Auda. Den svir mer enn akevitten 🥃",
  "Pinlig! Men julepysjen sitter i hvert fall 🎄",
  "Nissen noterer dette på den slemme lista 📜",
  "Rudolf er skuffet, og nesen hans lyser ikke lenger 🦌",
  "Det var… et valg 😬",
  "Kanskje neste gang, champ 🏆",
];
export const CHEERS = ["Rått! 🔥", "Julegeni! 🎄", "Sånn skal det gjøres! 💪", "Bamsen er stolt 🧸", "Ho ho HO! 🎅"];
export const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)];

export const t = {
  title: FAMILY ? "Familiequiz 2026" : "Julebordquiz 2026",
  heroAlt: "Gutta i julepysj med bamser",
  units: ["dager", "timer", "min", "sek"],
  itsTime: FAMILY ? "Det er quiztid! 🎄" : "Det er julebord! 🎄",
  code: "Kode",
  name: "Navn",
  join: "Bli med 🎅",
  joining: "Blir med…",
  continueAs: (n: string) => `Fortsett som ${n} →`,
  errors: {
    unknown_code: "Feil kode, spør quizmasteren 🤔",
    session_finished: "Den quizen er over 🎁",
    name_taken: "Navnet er tatt, prøv et annet (kallenavn?)",
    name_required: "Skriv navnet ditt",
    name_too_long: "Litt kortere navn, takk",
    network: "Fikk ikke kontakt. Sjekk nettet og prøv igjen 📶",
  } as Record<string, string>,
  lobbyTitle: "Du er med! 🎉",
  lobbyWait: "Venter på at quizmasteren starter…",
  findGroup: "Finn gruppen din 👋",
  youAre: (slot: string) => `Du er ${slot}`,
  noGroup: "Quizmasteren setter deg i en gruppe straks ⏳",
  partnerAnswers: "Makkeren din svarer. Snakk sammen! 🗣️",
  saved: "✓ Svar levert",
  saving: "Lagrer…",
  savedOffline: "Lagret på mobilen, sender når nettet er tilbake 📶",
  locked: "Svarene er låst 🔒",
  paused: FAMILY ? "☕ Pause" : "🍺 Pause",
  pausedSub: FAMILY ? "Ta en pepperkake. Vi fortsetter straks." : "Ta en slurk. Vi fortsetter straks.",
  leaderboard: "Stillingen 🏆",
  podium: "Vinnerne 🏆",
  you: "deg",
  points: (p: number) => `${p} p`,
  question: (n: number, of: number) => `Spm ${n}/${of}`,
  typeHere: "Skriv svaret her…",
  numberHere: "Skriv et tall…",
  artist: "Artist",
  songTitle: "Tittel",
  slotCTitle: "Du er DJ 🎧",
  slotCSub: "De andre jobber. Du har ansvaret for stemningen.",
  slotCQuiet: "Hysj, de lytter 🤫",
  challengeTitle: "Utfordring! 🔥",
  challengeJudge: "Quizmasteren dømmer. Gi alt!",
  right: "Riktig!",
  wrong: "Feil",
  partial: "Delvis riktig",
  notScored: "Quizmasteren vurderer… 🧐",
  correctWas: "Riktig svar:",
  youGot: (p: number) => `+${p} p til gruppa`,
  waitingForNext: "Venter på neste spørsmål…",
  rejoin: "Bytt spiller",
  rejoinConfirm: "Logge ut og bli med på nytt?",
  thanks: "Takk for i kveld! 🎄",
};
