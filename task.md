# Tasks: Julebord Quiz 🎄

> Spec-driven development, step 4 of 4: [`spec.md`](spec.md) → [`requirement.md`](requirement.md) → [`design.md`](design.md) → **task.md**.
> **👤 = you (Tormod)**, everything else is code (Claude). `[ID]` = the requirement it fulfils, `§n` = the design section.
> Today is **Mon 14 Dec**. The event is **Sat 19 Dec**. That's 5 days, so the plan is one phase per day.
> **The rule:** every phase ends with a **deploy to TEST + a check on a real phone** [T-5]. If Friday 18 Dec at 20:00 isn't green, we cut the Coulds/Shoulds (list at the bottom), never the dress rehearsal.

---

## ✅ Done
- [x] spec.md, requirement.md (locked), design.md
- [x] `ffmpeg` 9.1 installed, and the clip pipeline verified: 25 s, mono, 300 KB, no tags (§6.1)
- [x] Decision: the hero photo may be public
- [x] GitHub repo exists: `tormodul/julebord-quizz-v1` → Pages URL `https://tormodul.github.io/julebord-quizz-v1/`

---

## 📅 Mon 14 Dec: foundation + backend core ✅
> TEST API: https://julebord-quiz-api-test.roforgull.workers.dev · simulation **41/41** on local and TEST. Node 22 (`.nvmrc`) is needed for Wrangler.

### 0. Setup
- [x] 0.1 👤 `npx wrangler login` (the Cloudflare account from Julia 25)
- [x] 0.2 Scaffold `frontend/` (Vite + React 19 + TS + Tailwind 4, `base: '/julebord-quizz-v1/'`), `api/` (Worker + TS), `shared/`, and the gitignored `private/` folder (`.gitignore`: `private/`, `api/clips-build/`, `api/seed/`, `.dev.vars`, `.secrets.local`) [NF-5]
- [x] 0.3 Create the D1 databases `julebord-quiz` and `julebord-quiz-test`, and `wrangler.toml` with LIVE + `[env.test]` (`ENV_NAME`, `ALLOWED_ORIGINS`, ASSETS `run_worker_first`) [T-1] §11
- [ ] 0.4 👤 Choose a `MASTER_PIN`  *(TEST + local: ✅ random PIN in `api/.secrets.local`. LIVE: still to choose)* (≥ 8 chars) → `wrangler secret put MASTER_PIN` (+ `--env test`) and in `api/.secrets.local` [A-1]
- [x] 0.5 GitHub Actions: build → `gh-pages` (copied from Julia 25's `deploy.yml`, `VITE_API_URL` = the LIVE Worker) · ✅ Pages live at https://tormodul.github.io/julebord-quizz-v1/ (first run green)

### 1. Backend core (`api/`)
- [x] 1.1 `migrations/0001_init.sql`: every table in §3 [S-*, GR-*, QM-*]
- [x] 1.2 Router, CORS, JSON helpers, constant-time `MASTER_PIN` check, wrong-PIN throttle (ported from Julia 25) [A-1, A-3] §9
- [x] 1.3 Sessions: `POST/GET /master/sessions` with a unique 5-char code (no look-alikes), `GET /s/:code` [S-1…S-4, L-6]
- [x] 1.4 Join: `POST /s/:code/join` → player ID + token (stored as SHA-256), unique names case-insensitively [L-8, L-9, A-2]
- [x] 1.5 Question bank CRUD + reorder + export/import JSON [QM-1, QM-3]
- [x] 1.6 `shared/match.ts` (lenient matching) + unit tests: "beatles" ✓ "The Beatles", "wham" ✓ "Wham!", "Rudolph" ✓ "Rudolf" [SC-1]
- [x] 1.7 `simulate.mjs` skeleton: create a session, join 8 players, duplicate name → 409, wrong code → 404 [T-6]
- [x] 1.8 Deploy TEST + the simulation passes against TEST

---

## 📅 Tue 15 Dec: flow, groups, landing → **milestone: TEST with the join flow** [T-10]

### 2. Flow and groups (backend)
- [x] 2.1 The state machine `lobby → groups → intro → open → locked → reveal → … → leaderboard → podium` + pause + time limit + challenge timer, bumping `version` [F-1…F-8, Q-8, Q-10] §4
- [x] 2.2 `groups.ts`: 2s plus one 3 if odd, 500 shuffles → fewest repeat pairs/Cs, slots A/B/C, solo `AB`, re-roll and manual `set` [GR-1…GR-7, GR-10] §5
- [x] 2.3 `publicQuestionView(q, slot, phase)`: the **only** path to player and screen data. Split/shared parts, who submits, no `answer_json` before reveal [SP-1…SP-3, QM-2] §6
- [x] 2.4 `GET /s/:code/me`, `PUT /s/:code/answer` (rules in §9), `GET /s/:code/screen` [SP-4, F-9]
- [x] 2.5 Simulation: 3 rounds of groups (sizes, no repeated C), slot permissions (B can't answer an A-only question), **leak check before reveal** [AT-3, AT-4, AT-10]

### 3. Frontend foundation + landing page
- [x] 3.1 `api.ts`: `?api=test|live|local`, namespaced `localStorage` (`jq.test.*` / `jq.live.*`), the 🧪 TEST bar, a `?now=` clock outside LIVE [T-2, T-3, T-8]
- [x] 3.2 `theme.css`: palette, CSS tartan band, Bricolage Grotesque + Inter (`@fontsource`), category colours [D-1…D-3] §12
- [x] 3.3 **Landing page**: the hero photo full-bleed (`object-position: 50% 30%`), snowfall, the countdown (ported from Countdown Julia, target `Date.UTC(2026, 11, 19, 17, 0, 0)`), the zero state, the category teaser, the code (5 boxes) + name, `?code=` prefill, "Fortsett som …" [L-1…L-10]
- [x] 3.4 Player shell `#/play`: polling with `pollMs` + a `visibilitychange` pause, the header (category · question no. · ⭐ points · #rank), the lobby and "Finn gruppen din" screens [F-1, F-9, GR-5, SC-5]
- [ ] 3.5 Deploy TEST + Pages · 👤 **check on your phone**: open `…/?api=test`, see the yellow bar, the countdown with `?now=2026-12-19T17:59:50` hitting zero, join a test session [AT-1, AT-2, AT-14]

---

## 📅 Wed 16 Dec: questions, scoring, quizmaster, presenter screen

### 4. Questions and scoring
- [x] 4.1 Player phase screens *(done 14 Dec; song playback comes in 7.4)*: intro, open (choice / text / number, split view per slot, "Makkeren din svarer 🗣️"), autosave + local queue + "✓ Svar levert", locked, reveal (✅/❌, points, confetti, a roast), leaderboard, podium, pause overlay [Q-1…Q-3, SP-5, F-6, F-7, SC-7, NF-3]
- [x] 4.2 Auto-scoring at reveal: choice, number (closest + ties), never overwriting manual scores · individual totals via groups · adjustments [SC-1…SC-6, GR-6] §7
- [x] 4.3 Challenges: instructions (optionally split), a timer on all phones, master scoring ✓/½/✗ [Q-7, Q-8]

### 5. Quizmaster `#/master`
- [x] 5.1 PIN login (stored), session list/create, code + QR (`qrcode`) [A-1, S-5]
- [x] 5.2 **Live** tab: one giant "next action" button, the current question **with the correct answer**, answered status + answers per group with ✓/½/✗, Back/Pause/Timer/Leaderboard/Skip/Finish (confirm) [F-2…F-5, SC-3, QM-4]
- [x] 5.3 **Grupper** tab: group cards, re-roll, move a player, mark solo [GR-2, GR-7]
- [x] 5.4 **Spørsmål** tab: the editor per category (shared text, A/B parts, type, options, answer, aliases, points, time limit), drag to reorder, active toggle, export/import [QM-1, QM-3]
- [x] 5.5 **Poeng** tab: totals, bonus/penalty [SC-4, SC-6]
- [x] 5.6 **🧪 Test** tab (only outside LIVE): "+6 bots", "🤖 Bots svarer nå", reset session [T-4, T-7]

### 6. Presenter `#/screen`
- [ ] 6.1 16:9 views: lobby (blurred hero, huge code + QR, names), groups, intro, question (shared text only, timer ring, ✓ count), reveal, animated leaderboard, podium, fullscreen button [D-6…D-8]
- [ ] 6.2 Simulation: the screen and player responses never contain the answer before reveal, and never A/B parts on the screen [AT-13]
- [ ] 6.3 Deploy TEST · 👤 **check**: laptop with `#/master` + `#/screen`, phone as a player + 6 bots, one Basic round end to end [AT-3…AT-5]

---

## 📅 Thu 17 Dec: music + slot C → **milestone: full playthrough in TEST** [T-10]

### 7. Hidden music
- [ ] 7.1 👤 **Songs**: put mp3/m4a files in `private/clips-src/` and fill in `private/clips.json` (`file, title, artist, spotify_url, start_s`). You need **2 songs per group per music question**: with 7 players (3 groups) that's 6 per question, so ~8 questions → ~48 clips, unless you reuse songs across questions (the warnings in 7.5 will help)
- [ ] 7.2 `scripts/clips.mjs`: ffmpeg (the verified command in §6.1) → `api/clips-build/<random16>.mp3`, Spotify oEmbed cover → `api/seed/clips.sql`; deploy assets + seed D1 (TEST and LIVE) [Q-4b, Q-6]
- [ ] 7.3 `GET /s/:code/clip`: only the assigned clip for the open question, `no-store`, 404 before open [Q-4b]
- [ ] 7.4 `ClipPlayer`: the unlock tap ("Trykk for å låse opp lyden 🎧"), `audioSession.type = "playback"` + silent-mode hint, Web Audio playback, the 🎵 orb + progress ring + "Spill av igjen", no Media Session [Q-4a, Q-4c, Q-4d]
- [ ] 7.5 **Musikk** tab: the grid of question × (group, slot), a song dropdown, ▶ preview, warnings (empty / duplicate / already heard) [Q-4e, Q-4f]
- [ ] 7.6 Song answers: each phone answers artist + title (`slot = A/B`), auto-scored ½ + ½ with `match()`, summed per group, songs + covers shown at reveal [Q-4, Q-5, Q-9]
- [ ] 7.7 Simulation: A and B get different clips, a phone can't fetch another phone's clip, no title or artist in any player response before reveal [AT-6]

### 8. Slot C
- [x] 8.1 `SlotCSong` *(the track is "The Santa Claus Boogie" by The Tractors 🎸)*: the Spotify embed `2xApGjvGHM3xrawfnArFzD` in a "Du er DJ 🎧" card, unmounted during music questions and challenge timers [GR-8, GR-9]
- [ ] 8.2 Deploy TEST · 👤 **full playthrough on real phones** (at least 1 iPhone, with silent mode on!) + bots: all 3 rounds, reshuffle, music, challenges, podium [AT-1…AT-14]. Write down everything that feels off

---

## 📅 Fri 18 Dec: content, polish, LIVE dress rehearsal

### 9. Content (👤, can start any day before this)
- [ ] 9.1 👤 Write the questions in TEST `#/master` → Spørsmål: **~8 Basic** (try making at least half *split* questions!), **~8 Music**, **~4 Challenges**
- [ ] 9.2 👤 Proofread on a phone in TEST (split parts read well, options fit)
- [ ] 9.3 Export from TEST → `private/questions.json` → import into LIVE [T-4, QM-3]

### 10. Polish and fixes
- [ ] 10.1 Fix the list from 8.2
- [ ] 10.2 Fun pass: roast lines, confetti, bounce on points, sound check [D-4]
- [ ] 10.3 `scripts/backup.mjs` → `private/backup.md` (questions, answers, songs per group) · 👤 print it or save it on your phone [NF-6]

### 11. LIVE
- [ ] 11.1 Deploy LIVE (Worker + migrations + clips + questions) and Pages
- [ ] 11.2 `simulate.mjs` against **LIVE** passes → session deleted [AT-15]
- [ ] 11.3 👤 **Dress rehearsal on LIVE** with 2–3 people (or phones + bots via TEST beforehand), then **reset** [T-10]
- [ ] 11.4 Go/no-go 20:00. No-go → play from `backup.md` on paper

---

## 📅 Sat 19 Dec: julebord 🎄
- [ ] 12.1 👤 Before the guests arrive: PC on the TV with `#/screen`, `#/master` on your phone or in a second window, create **the real session**, the code shows on the screen
- [ ] 12.2 👤 Everyone scans the QR → joins → **Start**
- [ ] 12.3 👤 Run it: groups → intro → questions → reveal → leaderboard per round → podium 🥇
- [ ] 12.4 After: delete the session data when you're ready [NF-8]

---

## ✂️ Cut list if we fall behind (in this order)
1. Drag to reorder questions (edit `sort` by number instead)
2. Animated leaderboard on the screen (show a static list)
3. Spotify covers at reveal (show title + artist as text)
4. "Already heard" warning (keep empty/duplicate)
5. Bots answering (the simulation already covers the flow)
6. Phone preview of A/B/C views in the editor [QM-5]

**Never cut:** hidden songs, split questions, no answer leaks, the TEST check before LIVE, the dress rehearsal.
