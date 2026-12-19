# Design: Julebord Quiz 🎄

> Spec-driven development, step 3 of 4: [`spec.md`](spec.md) → [`requirement.md`](requirement.md) → **design.md** → `task.md`.
> This file says **how** we build what `requirement.md` asks for. Requirement IDs are in brackets, e.g. [GR-3].
> Event: **Sat 19 Dec 2026**. Built on the stack that ran Julia 25 (`../Quiz game`) without problems.

---

## 1. Decisions at a glance

| Topic | Decision | Why |
|---|---|---|
| Frontend | **Vite + React 19 + TypeScript + Tailwind CSS 4**, static, on **GitHub Pages** | The same as Julia 25 and ro-chant. Free, and you already know the deploy |
| Backend | **Cloudflare Worker + D1** (SQLite) | Proven in Julia 25. Free tier. Questions and answers stay server-side [QM-2] |
| Live sync | **Polling every 2 s** (paused while the tab is hidden), with a server-tunable interval | Robust on bad Wi-Fi, as proven in Julia 25. Meets ≤ 3 s [F-1, NF-2]. Budget in §8 |
| Routing | **Hash routes**: `#/` landing, `#/play`, `#/master`, `#/screen` | No 404 tricks needed on GitHub Pages |
| Music clips | **Your own mp3s**, processed by a script (cut, strip tags, random ID), served by the Worker as private assets, **played with the Web Audio API** | The only way to hide the song [Q-4a/b]. Web Audio shows nothing on the lock screen |
| Slot-C song | **Spotify embed iframe** for track `2xApGjvGHM3xrawfnArFzD` | It doesn't need hiding, and needs no API key [GR-8] |
| Spotify covers at reveal | **Spotify oEmbed** (`open.spotify.com/oembed?url=…`), fetched once by the clips script | No client ID or secret needed at all [Q-6] |
| Environments | **LOCAL · TEST · LIVE**: separate Workers and D1 databases, one frontend switched by `?api=` | [T-1…T-9] |
| Auth | Quizmaster: **`MASTER_PIN`** Worker secret. Players: a **random token issued on join** | [A-1, A-2] |
| Repo | **Public** (GitHub Pages), so **questions, answers and clips are never committed**. They live in `private/` (gitignored) and in D1 | As with `fasit.md` in Julia 25 |
| UI language | Norwegian bokmål, with strings in one `copy.ts` file | [D-5] |

---

## 2. Architecture

```
 Phones (players)        PC: presenter screen        Quizmaster (PC or phone)
   #/play                  #/screen                     #/master
      │  poll 2 s             │  poll 2 s                  │  poll 2 s + actions
      ▼                       ▼                            ▼
┌──────────────────────────────────────────────────────────────────────────┐
│ GitHub Pages: static Vite/React bundle (NO questions, NO answers, NO     │
│ clips. Only UI, copy and the hero photo)                                 │
└──────────────────────────────────────────────────────────────────────────┘
      │ fetch (CORS: tormodul.github.io, localhost:5173)
      ▼
┌──────────────────────────────────────────────────────────────────────────┐
│ Cloudflare Worker  julebord-quiz-api   (TEST: julebord-quiz-api-test)    │
│  ├─ routes: /s/:code/… (players + screen), /master/… (MASTER_PIN)        │
│  ├─ D1: sessions, players, groups, questions, clips, assignments,        │
│  │      answers, adjustments, pin_failures                               │
│  ├─ ASSETS (run_worker_first): clips-build/<randomId>.mp3, served only   │
│  │      via GET /s/:code/clip to the phone it is assigned to             │
│  └─ secrets: MASTER_PIN        vars: ALLOWED_ORIGINS, ENV_NAME           │
└──────────────────────────────────────────────────────────────────────────┘
```

### Repo layout
```
julebord-quizz-v1/
  spec.md requirement.md design.md task.md
  images/main-image.jpeg          ← hero (copied to frontend/public at build)
  frontend/                       ← Vite + React + TS + Tailwind 4
    src/
      main.tsx App.tsx            ← hash router
      api.ts                      ← env switch (live/test/local), storage namespace, fetch helpers
      copy.ts                     ← all Norwegian UI strings
      theme.css                   ← palette, tartan pattern, fonts
      pages/Landing.tsx           ← hero, countdown, join form
      pages/Play.tsx              ← player shell + one component per phase
      pages/Screen.tsx            ← presenter (16:9)
      pages/master/               ← Live.tsx Groups.tsx Questions.tsx Music.tsx Scores.tsx
      components/                 ← Countdown, ClipPlayer, SlotCSong, Confetti, QR, TestBar, Timer
  api/
    src/index.ts                  ← router, CORS, auth
    src/{session,flow,groups,scoring,match,clips,master,test}.ts
    migrations/0001_init.sql
    scripts/simulate.mjs          ← full-session simulation [T-6]
    scripts/clips.mjs             ← mp3 → cut, strip, random ID, oEmbed cover [Q-4b]
    scripts/backup.mjs            ← printable question/answer/song sheet [NF-6]
    wrangler.toml                 ← LIVE + [env.test]
  shared/
    types.ts                      ← API types shared by frontend and api
    match.ts                      ← lenient answer matching (also unit-tested)
  private/        (gitignored)    ← questions.json, clips-src/*.mp3, clips.json, backup.md
```

---

## 3. Data model (D1)

```sql
-- One row per quiz run [S-1..S-4]
sessions(
  code TEXT PRIMARY KEY,          -- 5 chars, alphabet ABCDEFGHJKMNPQRSTUVWXYZ23456789 [S-2]
  status TEXT,                    -- 'lobby' | 'live' | 'finished'
  round INT,                      -- 0 = Basic, 1 = Music, 2 = Challenges
  q_index INT,                    -- index into the round's active question list
  phase TEXT,                     -- see §4
  paused INT DEFAULT 0,           -- [F-7]
  ends_at TEXT,                   -- question time limit [Q-10]
  timer_ends_at TEXT,             -- challenge timer [Q-8]
  poll_ms INT DEFAULT 2000,       -- tunable from /master (§8)
  version INT,                    -- bumped on every change
  created_at TEXT)

players(id TEXT PK, session TEXT, name TEXT, name_key TEXT,  -- name_key = lowercased, for uniqueness [L-9]
        token_hash TEXT, is_bot INT DEFAULT 0, last_seen TEXT,
        UNIQUE(session, name_key))

-- Groups are per round, because they reshuffle every round [GR-1..GR-4, GR-10]
groups(session TEXT, round INT, player_id TEXT, group_no INT, slot TEXT,   -- 'A' | 'B' | 'C' | 'AB' (solo, GR-7)
       PRIMARY KEY(session, round, player_id))

-- The question bank (global per environment, shared by all sessions) [S-6, QM-1]
questions(id TEXT PK, category TEXT,           -- 'basic' | 'music' | 'challenge'
          sort INT, active INT DEFAULT 1,
          type TEXT,                           -- 'choice' | 'text' | 'number' | 'song' | 'challenge'
          shared_json TEXT,                    -- {text, image?} seen by everyone, including the screen
          part_a_json TEXT, part_b_json TEXT,  -- {text?, image?, showsOptions?} or NULL = shared [SP-1, SP-2]
          answer_slot TEXT,                    -- 'A' | 'B' | 'any' | 'each' (music: each phone answers) [SP-3]
          options_json TEXT,                   -- choice options
          answer_json TEXT,                    -- PRIVATE: {correct, aliases[]} never sent before reveal
          points REAL DEFAULT 1, time_limit_s INT)

session_skips(session TEXT, question_id TEXT, PRIMARY KEY(session, question_id))   -- [QM-4]

-- Music clips (metadata PRIVATE until reveal) [Q-4b, Q-6]
clips(id TEXT PK,                 -- random 16 chars = the asset file name
      title TEXT, artist TEXT, spotify_url TEXT, cover_url TEXT, duration_s REAL)

-- Manual song assignment per phone [Q-4e]
clip_assignments(session TEXT, question_id TEXT, round INT, group_no INT, slot TEXT, clip_id TEXT,
                 PRIMARY KEY(session, question_id, group_no, slot))

-- One answer per group (slot '*') or per phone (music: 'A'/'B') [SP-4, Q-4]
answers(session TEXT, question_id TEXT, round INT, group_no INT, slot TEXT,
        value_json TEXT, by_player TEXT, updated_at TEXT,
        points REAL, auto INT,     -- NULL until scored; auto = 1 if set by the auto-scorer
        PRIMARY KEY(session, question_id, group_no, slot))

adjustments(id INTEGER PK, session TEXT, player_id TEXT NULL, round INT NULL, group_no INT NULL,
            points REAL, note TEXT)                              -- bonus/penalty [SC-6]

pin_failures(ip TEXT, minute TEXT, count INT, PRIMARY KEY(ip, minute))   -- [A-3]
```

**Individual totals [GR-6, SC-4]:** each scored answer row is credited to **every member of that group in that round** (including slot C), plus adjustments. This is one SQL query, `players ⨝ groups ⨝ answers`, so totals carry over through reshuffles automatically.

**Secrecy rule [QM-2, D-7]:** `answer_json`, `clips.title/artist/cover`, `clip_assignments` and other groups' A/B parts are only ever read by `/master/*`, or by player and screen endpoints **when `phase = 'reveal'`** for that question. One function (`publicQuestionView(q, slot, phase)`) builds every non-master view, and the simulation asserts it (§9).

---

## 4. Live flow: the session state machine [F-1…F-9, Q-1, Q-2]

```
lobby ──Start──▶ ┌─ groups ─▶ intro ─▶ open ─▶ locked ─▶ reveal ─┐  (per question)
                 │   ▲                   ▲                       │
                 │   │                   └──────── Next ─────────┘
                 │   │        after the last question in the round
                 │   └──── Next ◀── leaderboard ◀────────────────┘
                 └─ after round 3: leaderboard ─▶ podium (status = finished)
```

| Phase | What happens | Player phone | Presenter screen |
|---|---|---|---|
| `lobby` | Players join | "Du er med! 🎉", the list of names, a category teaser | Hero photo, **join code + QR**, names popping in |
| `groups` | The server reshuffles (§5). The master can re-roll or edit before Next | "Finn gruppen din: Ola & Per 👋" + slot badge [GR-5] | All groups as cards |
| `intro` | The category intro | Big emoji, name, one-line rule [Q-2] | The same, huge |
| `open` | Answers allowed. `ends_at` is set if the question has a time limit | Slot view (§6) | Shared text, timer, "3/4 grupper har svart ✓" |
| `locked` | Answers frozen (also automatically once `now > ends_at`) [Q-10] | "Svar låst 🔒" | "Svarene er låst" |
| `reveal` | Auto-scoring runs (§7). The correct answer and the songs are now public | ✅/❌ + points + confetti or a roast [F-6] | The correct answer, who got it, song covers |
| `leaderboard` | Can also be toggled in at any time [F-4] | The list, with me highlighted | Animated ranking |
| `podium` | Session finished [SC-7] | 🥇🥈🥉 + my rank | Podium + confetti |

- **Master actions** (`POST /master/s/:code/action`): `start · next · back · lock · reveal · leaderboard · pause · resume · timer{seconds} · skip · finish`. Each one bumps `version`. `back` never un-scores. The destructive ones (`finish`, `skip`) ask for confirmation in the UI [F-3].
- **Pause** is a flag, not a phase, so resume returns to exactly where we were. Phones show the "🍺 Pause" overlay [F-7].
- **The server is the truth.** Any device with `MASTER_PIN` can take over [F-8]. A player phone that reloads fetches its state with its stored token and lands on the right phase, group and answer [F-9, L-8].

---

## 5. Groups and slots [GR-1…GR-10]

**The shuffle algorithm** (`api/src/groups.ts`), run at the start of `groups`:
1. Take the active players (seen in the last 2 minutes, plus anyone the master forces in). Sizes: pairs, plus one trio if the count is odd (7 → 2 + 2 + 3).
2. Generate 500 random shuffles and score each one: **+10** for each pair of players already grouped together earlier tonight, **+5** for each player who would be slot C again. Keep the lowest score. This gives new people every round and rotates who is C [GR-3, GR-10].
3. Assign slots: A and B at random, and C to the third member of a trio, preferring someone who hasn't been C yet.
4. Write the `groups` rows for this round. The master can **re-roll** (run it again) or **move a player** (drag between cards) before pressing Next [GR-2].

**A group with one active phone [GR-7]:** the master can mark a player as solo, giving them slot `AB`. That phone sees both parts and answers.

---

## 6. Player screens per slot [SP-1…SP-5, GR-8, GR-9]

`publicQuestionView(question, slot, phase)` returns:

| Question type | Slot A | Slot B | Slot C | Who submits |
|---|---|---|---|---|
| **Shared** basic (`part_a/b = NULL`) | Question + input | Question + input | Question, no input + **slot-C song** | `answer_slot` (default `any`) |
| **Split** basic | `part_a` (e.g. the question) | `part_b` (e.g. the options) | Context only + **slot-C song** | `answer_slot`. The other phone shows "Makkeren din svarer, snakk sammen! 🗣️" |
| **Music** (`type=song`) | **Its own clip** + artist/title fields | **Its own clip** + artist/title fields | "Hysj, de lytter 🤫", **no song playing** [GR-9] | **each** phone answers its own song (`slot='A'/'B'`) [Q-4] |
| **Challenge** | Instructions (optionally split) | Instructions (optionally split) | Instructions + slot-C song, **hidden while the challenge timer runs** [GR-9] | Nobody. The master scores [Q-7] |

- **Autosave**, as in Julia 25: an answer saves ~700 ms after the last keystroke, or instantly on a choice tap. All phones in the group see "✓ Svar levert" on the next poll, because group answers are part of the state [SP-5]. If saving fails, the answer is kept in `localStorage` and retried [NF-3].
- **The header on every player screen:** a category chip (emoji + colour) · "Runde 2/3 · Spm 4/8" · **my points · #rank** [Q-1, SC-5].

### 6.1 Hidden music clips [Q-4a…Q-4d]

```
master assigns clip per (group, slot)  ──▶  phase = open
phone polls state: {clip: {available: true, n: 1}}   ← no ID, no title
phone: GET /s/:code/clip  (Bearer player token)
worker: find the assignment for (current question, my group, my slot) → ASSETS.fetch(`/${clipId}.mp3`)
        → 200 audio/mpeg, Cache-Control: no-store, Content-Disposition: none
phone: arrayBuffer → AudioContext.decodeAudioData → AudioBufferSourceNode.start()
```
- **Nothing leaks:** the URL is the same `/clip` for everyone (no ID or name in it), the file has no tags (stripped by `clips.mjs`), and Web Audio playback creates **no Media Session**, so nothing appears on the lock screen or in Control Center. The UI is only a pulsing 🎵 orb, a progress ring and **"Spill av igjen"**.
- **First tap:** the Music intro screen shows "Trykk for å låse opp lyden 🎧". That tap creates and resumes the `AudioContext`, so every clip after it plays without a further tap [Q-4c].
- **iPhone silent switch:** set `navigator.audioSession.type = "playback"` where it's supported (Safari 17+), so Web Audio ignores the silent switch. On older iOS, show the "Slå av lydløs 🔕" hint [Q-4c].
- **Loading:** clips are cut to ≤ 25 s, **mono 96 kbps (~300 KB)**, and fetched the moment the question opens, so they play within ~1 s on venue Wi-Fi. *This replaces "preload at round start" in Q-4d, which would conflict with Q-4b (no clip before the question opens). Q-4d is updated to match.*
- **The clips pipeline** (`api/scripts/clips.mjs`, needs `ffmpeg`):
  `private/clips-src/*.mp3` + `private/clips.json` (`{file, title, artist, spotify_url, start_s}`)
  → `ffmpeg -ss start -t 25 -i src -ac 1 -b:a 96k -af loudnorm -map_metadata -1 -id3v2_version 0 -write_xing 0` → `api/clips-build/<random16>.mp3`
  *(Verified 14 Dec with ffmpeg 9.1: a tagged 40 s stereo file became 25 s, mono, 300 KB, with no tags, and a byte search found no title, artist or encoder string. Without the last two flags, an empty ID3 header and the encoder name remain.)*
  → fetch the Spotify oEmbed cover → write `api/seed/clips.sql` (gitignored) → `wrangler deploy` + `d1 execute`.
- **Manual assignment [Q-4e, Q-4f]:** the `#/master` → **Musikk** tab shows a grid: rows are the music questions, columns are **Gruppe 1 A · Gruppe 1 B · Gruppe 2 A …** (from the Music round's groups), and each cell is a song dropdown with a ▶ preview. Warning chips (⚠️ empty · duplicate · already heard) appear on the cell and on the "Åpne spørsmål" button.

### 6.2 The slot-C song [GR-8…GR-10]
`<iframe src="https://open.spotify.com/embed/track/2xApGjvGHM3xrawfnArFzD" allow="encrypted-media">` sits inside a "Du er DJ 🎧 – de andre jobber" card. It plays a 30 s preview, or the full song if that phone is logged in to Spotify. The track ID is in `copy.ts` (`SLOT_C_TRACK`). The iframe is **unmounted** (which stops the sound) during music questions and while a challenge timer runs.

---

## 7. Scoring [SC-1…SC-7, Q-9]

Auto-scoring runs when the master presses **Reveal**. It never overwrites a score with `auto = 0` (a manual score).

| Type | Rule |
|---|---|
| `choice` | Exact match on the option index → `points` |
| `song` | Artist and title are checked separately with `match()` → `points / 2` each [Q-9] |
| `number` | `abs(value − correct)`. The smallest difference wins `points`, and ties all win [SC-2] |
| `text`, `challenge` | Left unscored. The master taps **✓ / ½ / ✗ / custom** per group (per phone for songs) [SC-3] |

**`shared/match.ts`**: lowercase; `æ→ae ø→o å→a` and strip accents; drop "the", "feat. …", "(…)", "- remastered" and punctuation. Then it's a match IF the result is equal, OR is in `aliases`, OR the Levenshtein distance is ≤ max(1, ⌊0.2·len⌋). The auto-scorer only *suggests*: every cell in the master's score grid can be overridden.

**Leaderboard:** players sorted by total, with dense ranks. Ties share a rank. Bonus or penalty points come from the **Poeng** tab [SC-6].

---

## 8. Sync and the request budget [NF-1, NF-2, NF-4]

- Each client polls one endpoint: players `GET /s/:code/me`, the screen `GET /s/:code/screen`, the master `GET /master/s/:code`. Each returns the whole view for that role (a few KB).
- The interval comes from the server (`poll_ms`, default **2000**), and polling pauses while `document.hidden`. A visible phone catches up instantly on `visibilitychange`.
- **Budget** (Workers free plan: 100k requests a day):

| Players | Clients (+ screen + master) | Requests over 4 h at 2 s |
|---|---|---|
| 7 | 9 | ~65k ✅ |
| 10 | 12 | ~86k ✅ (tight) |
| 15+ | 17+ | ~122k ❌ → the master sets `poll_ms` to 3000 (→ ~82k), or buy one month of Workers Paid ($5) |

The 4 h figure is generous, since phones in pockets don't poll. **TEST is a separate Worker but the same account**, so heavy testing on the 19th itself counts too. Keep test runs to the days before.

---

## 9. Security [A-1…A-3, NF-5, QM-2]

| Who | Credential | Storage | Grants |
|---|---|---|---|
| Quizmaster | `MASTER_PIN` (≥ 8 chars) | Worker secret, and `localStorage` on his device | Everything under `/master` |
| Player | A random 128-bit token, issued on join | `token_hash` (SHA-256) in D1, `localStorage` on the phone | Their own state, their group's answer, their own clip |
| Presenter screen | None (read-only by code) | n/a | The same info as the TV shows: never answers before the reveal, never A/B parts |

- Constant-time secret comparison and the wrong-PIN throttle (30 a minute per IP → 429) are carried over from Julia 25.
- `PUT /answer` is accepted only if the session is `open` and not paused, the question is the current one, the player's slot is allowed to submit (`answer_slot`), and the value is ≤ 1 KB.
- **Automated leak check** in the simulation: after each master action before `reveal`, scan the player and screen responses for every `answer_json` value, clip title and artist, and assert none appears [AT-10]. CORS is limited to `https://tormodul.github.io` and `http://localhost:5173`.

---

## 10. API

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/s/:code` | none | `{exists, status}` for the join check [L-6] |
| POST | `/s/:code/join` | none | `{name}` → `{playerId, token}`. 409 if the name is taken [L-9] |
| GET | `/s/:code/me` | player | The player view: phase, round, my group and slot, mates, question view, my group's answer, timers, my score and rank, `pollMs`, `version` |
| PUT | `/s/:code/answer` | player | `{questionId, value}` (slot taken from the token) |
| GET | `/s/:code/clip` | player | My assigned clip for the open question (audio bytes) |
| GET | `/s/:code/screen` | none | Presenter view |
| GET/POST | `/master/sessions` | master | List / create (generates the code) [S-1] |
| GET | `/master/s/:code` | master | Everything, including answers, the correct answers and assignments |
| POST | `/master/s/:code/action` | master | The flow actions in §4 |
| POST | `/master/s/:code/groups` | master | `{action: 'shuffle'}` or `{action: 'set', groups}` |
| PUT | `/master/s/:code/score` · `/adjust` | master | Manual scoring and bonuses |
| PUT | `/master/s/:code/assignments` | master | Song per (question, group, slot) |
| GET/PUT/POST/DELETE | `/master/questions[/:id]` | master | Question bank CRUD + reorder [QM-1] |
| GET/POST | `/master/questions/export` · `/import` | master | JSON backup and bulk write [QM-3] |
| GET | `/master/clips` · `/master/clips/:id` | master | List clips with metadata, and preview the audio |
| POST | `/master/s/:code/bots` · `/bots/answer` · `/reset` | master, **TEST only** (`ENV_NAME=test`) | Bots [T-7] and reset [T-4] |

---

## 11. Test environment [T-1…T-10]

| | LOCAL | TEST | LIVE |
|---|---|---|---|
| Worker | `wrangler dev` :8787 | `julebord-quiz-api-test` | `julebord-quiz-api` |
| D1 | local SQLite | `julebord-quiz-test` | `julebord-quiz` |
| Frontend | `localhost:5173` (`VITE_API_URL`) | GitHub Pages + `?api=test` | GitHub Pages (default) |
| Bots, reset, `?now=` | ✅ | ✅ | ❌ |
| Deploy | none | `npm run deploy:test` | `npm run deploy` |

- **`?api=test|live|local`** is stored in `localStorage["jq.api"]`. **Every** storage key is namespaced (`jq.test.player`, `jq.live.player`), so the identities never mix [T-3]. While not on LIVE, a yellow **🧪 TEST** bar shows at the top of every page [T-2].
- **`?now=2026-12-19T17:59:50`** shifts the countdown's clock, but not on LIVE [T-8].
- **Bots [T-7]:** the master's TEST-only panel has "+ 6 bots" (names like *Bot-Nissen*, *Bot-Rudolf*) and "🤖 Bots svarer nå", which writes random answers for the bot groups to the current question. One person with a phone and a laptop then sees a full table.
- **`simulate.mjs <api-url>` [T-6]:** creates a session, joins 7 bots plus a "real" player, runs all three rounds through every question type, and asserts:
  - grouping: sizes and no repeated C
  - slot permissions: B can't answer an A-only question
  - music: each phone gets only its own clip, and `/clip` returns 404 before `open`
  - auto-scoring
  - **no leaks before reveal**
  - totals across reshuffles
  - CORS
  - finally, deleting the session

  It prints `✓/✗` per check and exits non-zero on any failure.
- **Question-bank flow:** write questions in TEST via `#/master` → export JSON to `private/questions.json` → import into LIVE [T-4, QM-3].

---

## 12. Visual design [L-1…L-5, D-1…D-8]

**The palette, from the hero photo** (`theme.css`):

| Token | Hex | From the photo | Use |
|---|---|---|---|
| `--night` | `#0E1424` | Studio shadow | App background |
| `--navy` | `#1C2A4A` | The t-shirts | Cards, header |
| `--tartan` | `#B3202A` | The pyjamas | Primary buttons, Music accent |
| `--tartan-deep` | `#6E1219` | The pyjama checks | Pressed states, tartan pattern |
| `--teddy` | `#B07A45` | The teddy bears | Challenge accent, highlights |
| `--fur` | `#E3C9A4` | Light teddy | Secondary text on navy |
| `--gold` | `#E8C468` | Christmas | Points, podium, Basic accent |
| `--snow` | `#F7F4EE` | Christmas | Main text |

- **Categories [D-3]:** 🎯 **Basic** = gold · 🎵 **Music** = tartan red · 🔥 **Challenges** = teddy brown. Each has a chip, the intro screen colour and the timer ring.
- **The tartan motif:** a pure-CSS tartan (crossed `repeating-linear-gradient`s in tartan and navy) used as a thin band under headers and on the master's buttons, echoing the pyjamas.
- **Type:** *Bricolage Grotesque* (bold, playful) for headings, digits and the code, and *Inter* for body text. Both are self-hosted via `@fontsource`. Body ≥ 18 px, tap targets ≥ 48 px, dark theme [D-2].
- **Fun [D-4]:** confetti on correct answers (ported from `Countdown Julia/components/Confetti.tsx`), a rotating list of cheeky roasts on wrong ones ("Selv bamsen hadde klart den 🧸"), soft CSS snowfall on the landing page and the screen, and a bounce when points tick up.

### Landing page `#/` [L-1…L-10]
```
┌──────────────────────────────┐
│  [ hero photo, full-bleed,   │   object-fit: cover, focus on faces (object-position: 50% 30%)
│    snow falling over it ]    │
│                              │
│   JULEBORDQUIZ 2026 🎄       │   Bricolage, snow colour, shadow
│   12  :  06  :  41  :  09    │   Countdown to 19 Dec 18:00 Oslo (17:00 UTC) [L-2]
│  dager timer  min   sek      │   → "Det er julebord! 🎄" at zero [L-3]
│▓▓▓▓▓▓▓ tartan band ▓▓▓▓▓▓▓▓▓▓│
│  🎯 Basic 🎵 Musikk 🔥 Utfordr│   Category teaser [L-5]
│ ┌──────────────────────────┐ │
│ │ KODE   [ J U L 7 K ]     │ │   5 large boxes, uppercase, no autocorrect [L-7]
│ │ NAVN   [ Ola          ]  │ │   ?code= pre-fills [L-10]
│ │ [   Bli med 🎅   ]       │ │   Tartan button
│ └──────────────────────────┘ │
└──────────────────────────────┘
```
The countdown component is ported from `Countdown Julia/components/Countdown.tsx`, with the target `Date.UTC(2026, 11, 19, 17, 0, 0)` and a `now()` that honours `?now=` outside LIVE. On a phone with a stored identity for an active session, the page shows "Fortsett som Ola →" [L-8].

### Player `#/play` (example: split question, slot B)
```
┌──────────────────────────────┐
│ 🎯 Basic · Spm 3/8   ⭐ 7 · #2│
│ Du + Per (A) · du er B       │
│──────────────────────────────│
│  Per har spørsmålet.         │
│  Du har svaralternativene:   │
│  [ A  Rudolf        ]        │
│  [ B  Comet         ]        │
│  [ C  Blitzen       ]        │
│  Snakk sammen! 🗣️  ⏱ 0:24    │
│        ✓ Svar levert         │
└──────────────────────────────┘
```

### Presenter `#/screen` (16:9) [D-6, D-8]
Lobby: the hero photo blurred as the background, a **huge code + QR** (`qrcode` lib, SVG) and the names appearing. Question: the category colour, shared text at ≥ 64 px, the timer ring and "✓ 3/4". Reveal: the answer, plus the song covers for music. The leaderboard animates the rank changes. Its only control is a fullscreen button.

### Quizmaster `#/master` [QM, F, SC, D-7]
Tabs: **Live · Grupper · Spørsmål · Musikk · Poeng** (+ **🧪 Test** outside LIVE). The Live tab shows:
- the phase and the next action as one giant button ("Lås svar", "Vis svar", "Neste →")
- the current question **with the correct answer**
- a per-group answer list with ✓/½/✗ buttons
- Back, Pause, Timer (30/60/90 s), Leaderboard
- the code + QR

It works on a phone, and on a laptop next to the `/screen` window.

---

## 13. Fallback [NF-6]
`npm run backup` writes `private/backup.md`: every question, the parts, correct answers and points, plus the song list per question and group. Print it, or keep it on the master's phone. If the API dies mid-quiz, the master reads aloud and scores on paper. Players can still see the landing page, which is static.

---

## 14. Changes to requirement.md made by this design
- **Q-4d** reworded: clips are fetched when the question opens and kept small (≈ 300 KB), so they play within ~1 s, instead of preloading at round start (which conflicted with Q-4b).
- **NF-5:** no Spotify client secret is needed (oEmbed + embed only). The only secret is `MASTER_PIN`.
- **T-10** (14 Dec): dates moved, because work resumed on 14 Dec. TEST with the join flow by **15 Dec**, a full playthrough in TEST by **17 Dec**, and the LIVE dress rehearsal on **18 Dec**.
- **§6.1 audio source** (19 Dec): song clips are Spotify's own 30-second previews instead of mp3 files cut by hand. The master pastes track links into the 🎵 Musikk tab; the Worker reads the title, artist, cover and preview URL from the public embed page (`api/src/spotify.ts`) and stores them in `clips` (migration 0003). Phones get the audio only through `GET /s/:code/clip`, which streams the preview as bare `audio/mpeg` (`no-store`, no name) for the phone's own group and slot while the question is open or locked. Q-4a and Q-4b are unchanged. Songs are assigned by hand per question × group × A/B [Q-4e]. If Spotify ever stops serving a preview, the Worker looks the track up again once.
- **Q-4 music formats** (19 Dec, the user's decision): song questions can now be **"pass"** questions (`answerSlot = pass`, the new default): one phone plays the group's song and the other answers. Who plays alternates automatically through the round: the 1st pass question has A playing, the 2nd B, and so on (resolved in `roundQuestions`; a solo phone does both). A new type, **`songtext`** ("Låt → kategori"), always uses pass: the answerer writes free text (e.g. a place). The expected answer is set per group's song in the 🎵 Musikk grid (`clip_assignments.answer`, migration 0004; alternatives separated by "/") and auto-scored at reveal with typo tolerance, with manual override. The old **"each"** mode (every phone gets its own song and answers it) stays for artist + title. Pass assignments use slot `P` (one song per group).

## 15. Risks
| Risk | Mitigation |
|---|---|
| Wi-Fi at the venue is bad | 2 s polling over 4G is fine. Answers are queued locally. Clips are small |
| Several phones play music at the table | Agreed: phone speakers, short clips, "Spill av igjen" [Q12] |
| iPhone silent switch mutes clips | `audioSession.type = "playback"` + hint, checked on a real iPhone in TEST |
| The free request limit is hit | `poll_ms` is tunable live. Option of one month on the $5 plan |
| The hero photo is public on GitHub Pages | ✅ Decided 14 Dec: **fine to be public** |
| A wrong song assignment | The master grid's preview ▶ + warnings, checked in the TEST dress rehearsal |
| `ffmpeg` not installed | ✅ Installed 14 Dec (`brew install ffmpeg`, 9.1) and the pipeline verified |

## 16. Traceability
| Requirement group | Design section |
|---|---|
| L-* landing | §12 Landing, §11 `?now=` |
| S-* sessions | §3 `sessions`, §10 |
| GR-* groups | §5, §6.2 |
| SP-* split questions | §6 |
| Q-* categories & music | §6, §6.1, §7 |
| QM-* question management | §3 `questions`, §10, §11 |
| F-* live flow | §4 |
| SC-* scoring | §7 |
| A-* access | §9 |
| D-* look & feel | §12 |
| NF-* non-functional | §8, §9, §13 |
| T-* test environment | §11 |
