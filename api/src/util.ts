// Small helpers: responses, CORS, ids, hashing, time.

export class HttpError extends Error {
  constructor(public status: number, public code: string, message?: string) {
    super(message ?? code);
  }
}

export const nowIso = () => new Date().toISOString();

export function corsHeaders(req: Request, env: Env): Record<string, string> {
  const origin = req.headers.get("Origin") ?? "";
  const allowed = env.ALLOWED_ORIGINS.split(",").map((s) => s.trim());
  return allowed.includes(origin)
    ? {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
        "Access-Control-Max-Age": "86400",
        Vary: "Origin",
      }
    : { Vary: "Origin" };
}

export const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });

export async function readJson<T = Record<string, unknown>>(req: Request, maxBytes = 256_000): Promise<T> {
  const text = await req.text();
  if (text.length > maxBytes) throw new HttpError(413, "too_large");
  try {
    return (text ? JSON.parse(text) : {}) as T;
  } catch {
    throw new HttpError(400, "bad_json");
  }
}

/** Random string from an alphabet, using crypto randomness without modulo bias. */
export function randomString(len: number, alphabet: string): string {
  const out: string[] = [];
  const limit = 256 - (256 % alphabet.length);
  while (out.length < len) {
    for (const b of crypto.getRandomValues(new Uint8Array(len * 2))) {
      if (b < limit && out.length < len) out.push(alphabet[b % alphabet.length]);
    }
  }
  return out.join("");
}

// Join codes: no look-alikes (no 0/O, 1/I/L) [S-2]
export const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 5;
export const newCode = () => randomString(CODE_LENGTH, CODE_ALPHABET);
export const normalizeCode = (raw: string) => (raw ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
export const isValidCode = (c: string) =>
  c.length === CODE_LENGTH && [...c].every((ch) => CODE_ALPHABET.includes(ch));

const ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
export const newId = (len = 12) => randomString(len, ID_ALPHABET);
export const newToken = () => randomString(40, ID_ALPHABET + "ABCDEFGHIJKLMNOPQRSTUVWXYZ"); // ~238 bits

export async function sha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Constant-time comparison via hashing both sides. */
export async function sameSecret(got: string, expected: string | undefined): Promise<boolean> {
  if (!expected || !got) return false;
  const [a, b] = await Promise.all([sha256Hex(got), sha256Hex(expected)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export const bearer = (req: Request) => (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();

export function cleanName(raw: unknown): string {
  return String(raw ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
