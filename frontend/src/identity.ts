// The player's identity on this phone, per environment [L-8, T-3]
import { store } from "./api";

export type Identity = { code: string; playerId: string; token: string; name: string };
export const getIdentity = () => store.get<Identity>("player");
export const setIdentity = (id: Identity) => store.set("player", id);
export const clearIdentity = () => store.remove("player");
