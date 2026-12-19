// The player's identity on this phone, per environment [L-8, T-3]
import { IS_LIVE, store } from "./api";

export type Identity = { code: string; playerId: string; token: string; name: string };

/** TEST/LOCAL only: `?p=<base64url JSON identity>` makes this tab that player, so several players
 *  can be simulated in one browser (one tab each). Never stored, never on LIVE. */
const fromUrl: Identity | null = (() => {
  if (IS_LIVE) return null;
  const p = new URLSearchParams(location.search).get("p");
  if (!p) return null;
  try {
    const bin = atob(p.replace(/-/g, "+").replace(/_/g, "/"));
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))) as Identity;
  } catch {
    return null;
  }
})();

export const getIdentity = () => fromUrl ?? store.get<Identity>("player");
export const setIdentity = (id: Identity): void => {
  if (!fromUrl) store.set("player", id);
};
export const clearIdentity = (): void => {
  if (!fromUrl) store.remove("player");
};
