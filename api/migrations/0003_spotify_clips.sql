-- Music clips come from Spotify previews instead of uploaded mp3s (design.md §14, 19 Dec)
ALTER TABLE clips ADD COLUMN spotify_id TEXT;
ALTER TABLE clips ADD COLUMN preview_url TEXT;
CREATE UNIQUE INDEX clips_spotify_id ON clips(spotify_id);
