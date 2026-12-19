-- Clip timing, per-song default answers, phone voting (design.md §14, 19 Dec)
ALTER TABLE questions ADD COLUMN clip_s INTEGER;   -- seconds of the clip to play (NULL = whole preview)
ALTER TABLE clips ADD COLUMN start_s REAL;          -- start offset inside the 30 s preview
ALTER TABLE clips ADD COLUMN play_s INTEGER;        -- per-song length override
ALTER TABLE clips ADD COLUMN answer TEXT;           -- default expected answer for "song → category"
CREATE TABLE votes (
  session     TEXT NOT NULL REFERENCES sessions(code) ON DELETE CASCADE,
  question_id TEXT NOT NULL,
  player_id   TEXT NOT NULL,
  group_no    INTEGER NOT NULL,                     -- the group voted for
  created_at  TEXT NOT NULL,
  PRIMARY KEY (session, question_id, player_id)
);
