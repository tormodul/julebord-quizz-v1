-- Julebord Quiz: the full schema (design.md §3)

-- One row per quiz run [S-1..S-4]
CREATE TABLE sessions (
  code          TEXT PRIMARY KEY,               -- 5 chars, no look-alikes [S-2]
  status        TEXT NOT NULL DEFAULT 'lobby',  -- lobby | live | finished
  round         INTEGER NOT NULL DEFAULT 0,     -- 0 basic, 1 music, 2 challenge
  q_index       INTEGER NOT NULL DEFAULT 0,
  phase         TEXT NOT NULL DEFAULT 'lobby',  -- lobby|groups|intro|open|locked|reveal|leaderboard|podium
  paused        INTEGER NOT NULL DEFAULT 0,
  ends_at       TEXT,                           -- question time limit
  timer_ends_at TEXT,                           -- challenge timer
  poll_ms       INTEGER NOT NULL DEFAULT 2000,
  version       INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL
);

CREATE TABLE players (
  id         TEXT PRIMARY KEY,
  session    TEXT NOT NULL REFERENCES sessions(code) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  name_key   TEXT NOT NULL,                     -- lowercased name, uniqueness [L-9]
  token_hash TEXT NOT NULL,
  is_bot     INTEGER NOT NULL DEFAULT 0,
  last_seen  TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (session, name_key)
);
CREATE INDEX players_session ON players(session);

-- Groups per round (reshuffled every round) [GR-1..GR-10]
CREATE TABLE groups (
  session   TEXT NOT NULL REFERENCES sessions(code) ON DELETE CASCADE,
  round     INTEGER NOT NULL,
  player_id TEXT NOT NULL,
  group_no  INTEGER NOT NULL,
  slot      TEXT NOT NULL,                      -- A | B | C | AB (solo)
  PRIMARY KEY (session, round, player_id)
);

-- Question bank, global per environment [S-6, QM-1]
CREATE TABLE questions (
  id           TEXT PRIMARY KEY,
  category     TEXT NOT NULL,                   -- basic | music | challenge
  sort         INTEGER NOT NULL DEFAULT 0,
  active       INTEGER NOT NULL DEFAULT 1,
  type         TEXT NOT NULL,                   -- choice | text | number | song | challenge
  shared_json  TEXT NOT NULL,                   -- {text, image?}
  part_a_json  TEXT,                            -- NULL = shared
  part_b_json  TEXT,
  answer_slot  TEXT NOT NULL DEFAULT 'any',     -- A | B | any | each
  options_json TEXT,
  answer_json  TEXT,                            -- PRIVATE {correct, aliases[]}
  points       REAL NOT NULL DEFAULT 1,
  time_limit_s INTEGER,
  updated_at   TEXT NOT NULL
);

CREATE TABLE session_skips (
  session     TEXT NOT NULL REFERENCES sessions(code) ON DELETE CASCADE,
  question_id TEXT NOT NULL,
  PRIMARY KEY (session, question_id)
);

-- Music clips; metadata PRIVATE until reveal [Q-4b, Q-6]
CREATE TABLE clips (
  id          TEXT PRIMARY KEY,                 -- random 16 chars = asset file name
  title       TEXT NOT NULL,
  artist      TEXT NOT NULL,
  spotify_url TEXT,
  cover_url   TEXT,
  duration_s  REAL
);

-- Manual song per phone [Q-4e]
CREATE TABLE clip_assignments (
  session     TEXT NOT NULL REFERENCES sessions(code) ON DELETE CASCADE,
  question_id TEXT NOT NULL,
  round       INTEGER NOT NULL,
  group_no    INTEGER NOT NULL,
  slot        TEXT NOT NULL,
  clip_id     TEXT NOT NULL,
  PRIMARY KEY (session, question_id, group_no, slot)
);

-- One answer per group (slot '*') or per phone (music: 'A'/'B') [SP-4, Q-4]
CREATE TABLE answers (
  session     TEXT NOT NULL REFERENCES sessions(code) ON DELETE CASCADE,
  question_id TEXT NOT NULL,
  round       INTEGER NOT NULL,
  group_no    INTEGER NOT NULL,
  slot        TEXT NOT NULL,
  value_json  TEXT,
  by_player   TEXT,
  updated_at  TEXT NOT NULL,
  points      REAL,                             -- NULL = not scored
  auto        INTEGER,                          -- 1 = auto-scorer, 0 = manual
  PRIMARY KEY (session, question_id, group_no, slot)
);

-- Bonus / penalty [SC-6]
CREATE TABLE adjustments (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  session    TEXT NOT NULL REFERENCES sessions(code) ON DELETE CASCADE,
  player_id  TEXT,
  round      INTEGER,
  group_no   INTEGER,
  points     REAL NOT NULL,
  note       TEXT,
  created_at TEXT NOT NULL
);

-- Wrong-PIN throttle [A-3]
CREATE TABLE pin_failures (
  ip     TEXT NOT NULL,
  minute TEXT NOT NULL,
  count  INTEGER NOT NULL,
  PRIMARY KEY (ip, minute)
);
