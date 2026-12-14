// Grouping per round (design.md §5) [GR-1..GR-7, GR-10]
import type { Slot } from "../../shared/types";
import { HttpError } from "./util";

export type GroupMember = { playerId: string; groupNo: number; slot: Slot };
type History = { pairs: Set<string>; wasC: Set<string> };

const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Group sizes: pairs, plus one trio if the count is odd (7 → 2,2,3). 1 player → solo. */
export function groupSizes(n: number): number[] {
  if (n <= 0) return [];
  if (n === 1) return [1];
  const sizes = Array(Math.floor(n / 2)).fill(2);
  if (n % 2) sizes[sizes.length - 1] = 3;
  return sizes;
}

function score(groups: string[][], h: History): number {
  let s = 0;
  for (const g of groups) {
    for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) if (h.pairs.has(pairKey(g[i], g[j]))) s += 10;
    if (g.length === 3 && h.wasC.has(g[2])) s += 5; // g[2] becomes C
  }
  return s;
}

/** Best of `tries` random groupings: fewest repeated pairs, then fewest repeated Cs. */
export function makeGroups(playerIds: string[], h: History, tries = 500): GroupMember[] {
  const sizes = groupSizes(playerIds.length);
  let best: string[][] = [];
  let bestScore = Infinity;
  for (let t = 0; t < tries && bestScore > 0; t++) {
    const order = shuffle(playerIds);
    const groups: string[][] = [];
    let k = 0;
    for (const size of sizes) {
      const g = order.slice(k, k + size);
      k += size;
      // in a trio, put someone who hasn't been C yet in the C seat when possible
      if (g.length === 3) {
        const fresh = g.findIndex((p) => !h.wasC.has(p));
        if (fresh >= 0) g.push(...g.splice(fresh, 1));
      }
      groups.push(g);
    }
    const s = score(groups, h);
    if (s < bestScore) [best, bestScore] = [groups, s];
  }
  return best.flatMap((g, i) =>
    g.map((playerId, idx): GroupMember => ({
      playerId,
      groupNo: i + 1,
      slot: g.length === 1 ? "AB" : (["A", "B", "C"][idx] as Slot),
    })),
  );
}

/** History from earlier rounds of this session. */
export async function loadHistory(env: Env, code: string, beforeRound: number): Promise<History> {
  const { results } = await env.DB.prepare(
    "SELECT round, group_no, player_id, slot FROM groups WHERE session = ? AND round < ?",
  )
    .bind(code, beforeRound)
    .all<{ round: number; group_no: number; player_id: string; slot: Slot }>();
  const h: History = { pairs: new Set(), wasC: new Set() };
  const byGroup = new Map<string, string[]>();
  for (const r of results) {
    if (r.slot === "C") h.wasC.add(r.player_id);
    const k = `${r.round}:${r.group_no}`;
    byGroup.set(k, [...(byGroup.get(k) ?? []), r.player_id]);
  }
  for (const g of byGroup.values())
    for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) h.pairs.add(pairKey(g[i], g[j]));
  return h;
}

const ACTIVE_WINDOW_MS = 2 * 60_000;

/** Shuffle and store this round's groups (players seen in the last 2 min, or bots). */
export async function shuffleGroups(env: Env, code: string, round: number): Promise<GroupMember[]> {
  const since = new Date(Date.now() - ACTIVE_WINDOW_MS).toISOString();
  const { results } = await env.DB.prepare(
    "SELECT id FROM players WHERE session = ? AND (is_bot = 1 OR last_seen >= ?) ORDER BY created_at",
  )
    .bind(code, since)
    .all<{ id: string }>();
  const members = makeGroups(
    results.map((r) => r.id),
    await loadHistory(env, code, round),
  );
  await saveGroups(env, code, round, members);
  return members;
}

/** Replace this round's groups (also used for the master's manual edits) [GR-2, GR-7]. */
export async function saveGroups(env: Env, code: string, round: number, members: GroupMember[]) {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM groups WHERE session = ? AND round = ?").bind(code, round),
    ...members.map((m) =>
      env.DB.prepare("INSERT INTO groups (session, round, player_id, group_no, slot) VALUES (?, ?, ?, ?, ?)").bind(
        code,
        round,
        m.playerId,
        m.groupNo,
        m.slot,
      ),
    ),
  ]);
}

/** Validates a manual grouping from the master: known players, sensible slots. */
export async function setGroups(env: Env, code: string, round: number, input: unknown) {
  if (!Array.isArray(input)) throw new HttpError(400, "groups_must_be_list");
  const { results } = await env.DB.prepare("SELECT id FROM players WHERE session = ?").bind(code).all<{ id: string }>();
  const known = new Set(results.map((r) => r.id));
  const seen = new Set<string>();
  const members: GroupMember[] = [];
  (input as unknown[]).forEach((g, gi) => {
    if (!Array.isArray(g) || g.length < 1 || g.length > 3) throw new HttpError(400, "group_size", `group ${gi + 1} must have 1–3 players`);
    g.forEach((pid, idx) => {
      if (typeof pid !== "string" || !known.has(pid)) throw new HttpError(400, "unknown_player");
      if (seen.has(pid)) throw new HttpError(400, "player_twice");
      seen.add(pid);
      members.push({ playerId: pid, groupNo: gi + 1, slot: g.length === 1 ? "AB" : (["A", "B", "C"][idx] as Slot) });
    });
  });
  await saveGroups(env, code, round, members);
  return members;
}
