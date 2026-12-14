-- Leaderboard overlay that the master can toggle at any time [F-4] (design.md §4)
ALTER TABLE sessions ADD COLUMN board INTEGER NOT NULL DEFAULT 0;
