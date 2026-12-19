// Spotify track lookup without API keys: the public embed page carries title, artists,
// cover and a 30 s preview mp3 (design.md §14, 19 Dec 2026).
import { HttpError } from "./util";

export type TrackInfo = { spotifyId: string; title: string; artist: string; coverUrl: string | null; previewUrl: string; durationS: number | null };

/** Accepts a track URL, a spotify:track: URI or a bare 22-char id. */
export function parseTrackId(raw: string): string | null {
  const s = raw.trim();
  const m = s.match(/track[/:]([A-Za-z0-9]{22})/) ?? s.match(/^([A-Za-z0-9]{22})$/);
  return m ? m[1] : null;
}

export async function fetchTrack(id: string): Promise<TrackInfo> {
  const res = await fetch(`https://open.spotify.com/embed/track/${id}`, {
    headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15", "Accept-Language": "en" },
  });
  if (!res.ok) throw new HttpError(502, "spotify_unreachable", `Spotify svarte ${res.status}`);
  const html = await res.text();
  const m = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
  if (!m) throw new HttpError(502, "spotify_format", "Fant ikke låtdata hos Spotify");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const e: any = JSON.parse(m[1])?.props?.pageProps?.state?.data?.entity;
  if (!e?.name) throw new HttpError(404, "track_not_found");
  const previewUrl = e.audioPreview?.url;
  if (!previewUrl) throw new HttpError(422, "no_preview", `«${e.name}» har ingen forhåndslytting hos Spotify`);
  const images: { url: string; maxWidth?: number }[] = e.visualIdentity?.image ?? e.coverArt?.sources ?? [];
  return {
    spotifyId: id,
    title: String(e.name),
    artist: (e.artists ?? []).map((a: { name: string }) => a.name).join(", "),
    coverUrl: images.sort((a, b) => (b.maxWidth ?? 0) - (a.maxWidth ?? 0))[0]?.url ?? null,
    previewUrl,
    durationS: e.duration ? Math.round(e.duration / 1000) : null,
  };
}
