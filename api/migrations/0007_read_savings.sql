-- Fewer D1 row reads (25 Dec 2026: ~10M rows/day hit the free-tier limit).
-- Leaderboard join: groups ⋈ answers / adjustments on (session, round, group_no)
CREATE INDEX IF NOT EXISTS answers_round_group ON answers(session, round, group_no);
CREATE INDEX IF NOT EXISTS groups_round_group ON groups(session, round, group_no);
CREATE INDEX IF NOT EXISTS adjustments_session ON adjustments(session);
-- player auth: WHERE session = ? AND token_hash = ?
CREATE INDEX IF NOT EXISTS players_token ON players(session, token_hash);
-- leaderboard computed once per session version, not once per phone per poll
ALTER TABLE sessions ADD COLUMN board_json TEXT;
ALTER TABLE sessions ADD COLUMN board_version INTEGER;
