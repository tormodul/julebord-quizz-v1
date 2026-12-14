# Requirements: Julebord Quiz 🎄

> Spec-driven development, step 2 of 4: [`spec.md`](spec.md) → **requirement.md** → [`design.md`](design.md) → `task.md`.
> **Status: ✅ locked 6 Dec 2026.** Changes after this point are noted in `design.md` §14.
> Format: `WHEN/IF/WHILE <trigger>, THE <system> SHALL <behaviour>`. Priority: **M** must · **S** should · **C** could.
> Event: **Saturday 19 December 2026**. Today is 6 December, so we have **13 days**.
> Built on lessons from `../Quiz game` (Julia 25: host console, PINs, autosave, polling, Cloudflare Worker + D1), `../Countdown Julia` (countdown) and `../Countdown Julia` / `../Musikkopprøret` (Spotify helper).

---

## 0. Summary

A phone-first web quiz for the boys' Christmas party (julebord). There are two roles:

- **The quizmaster** runs the live quiz from a console. He creates a session (and its join code), splits the players into groups, steps through the three categories, reveals answers, awards points and shows the leaderboard.
- **Players** open the landing page (the group photo plus a countdown to 19 December), type the join code and their name, and play. Players always sit in a **group of 2 or 3** at the table. Questions are split across the group's phones: **phone A gets one part and phone B gets the other**, so the group has to talk to solve them. A third member (slot C) gets no part. Their phone plays **the slot-C song** instead 🎶. A **presenter screen** on a PC shows the quiz to the whole table, and the quizmaster drives everything from his **admin page**.

There are three categories, and players see which one is running: **🎯 Basic**, **🎵 Music** and **🔥 Challenges**.

### Glossary
| Term | Meaning |
|---|---|
| **Session** | One run of the quiz, identified by a unique **join code** |
| **Player** | A person who joined with the code and a name, on their own phone |
| **Group** | 2–3 players who sit together and solve questions together |
| **Slot A / B / C** | A player's role in the group. A and B each get a part of a split question. C (the third member) gets no part, only the slot-C song |
| **Round** | One category block (Basic, Music or Challenges) |
| **Step** | What is on screen right now: a question, a reveal, the leaderboard, a break, and so on |

### Non-goals (v1)
- No user accounts or e-mail. The join code and a name are enough, as with the PINs in Julia 25.
- No real security against a determined attacker. It's a party among friends.
- No photo or video upload for challenges (the quizmaster judges them live). *(See open question Q6.)*
- No native app. It's a web app only.

---

## 1. Landing page and joining

| ID | Requirement | Pri |
|---|---|---|
| L-1 | THE landing page SHALL show `images/main-image.jpeg` as the full-bleed hero image. It is the visual centre of the design. | M |
| L-2 | THE landing page SHALL show a live countdown (days / hours / minutes / seconds) to the event start, **19 Dec 2026 at 18:00 Europe/Oslo** *(time to confirm, Q1)*, updating every second. | M |
| L-3 | WHEN the countdown reaches zero, THE landing page SHALL replace it with a celebratory state (e.g. "Det er julebord! 🎄"). | M |
| L-4 | THE landing page SHALL contain the join form: the **join code**, then the **player name**. The code field SHALL be usable before and after the countdown ends. | M |
| L-5 | THE landing page SHALL show the three categories (🎯 Basic · 🎵 Music · 🔥 Challenges) as a teaser. | S |
| L-6 | WHEN a code is entered, THE app SHALL check it against the server. IF it doesn't exist or the session is closed, THE app SHALL show a clear error ("Feil kode – spør quizmasteren"). | M |
| L-7 | THE code input SHALL be case-insensitive, trimmed, and use a large mobile-friendly field (uppercase, no autocorrect). | M |
| L-8 | WHEN a player joins, THE player's identity (session, player id, secret token) SHALL be remembered on the phone, so a reload or a locked screen goes straight back into the game. | M |
| L-9 | IF a name is already taken in the session, THE app SHALL ask for a different name. | S |
| L-10 | Opening a link with the code in it (e.g. `/?code=JUL24`) SHALL pre-fill the code, so the quizmaster can share a link or QR code. | S |

## 2. Sessions and join codes

| ID | Requirement | Pri |
|---|---|---|
| S-1 | THE quizmaster SHALL be able to create a new session. THE server SHALL generate a **join code** that is unique among all sessions, never reused. | M |
| S-2 | Join codes SHALL be short and easy to say out loud: **5 characters** from an alphabet without look-alikes (no `0/O`, `1/I/L`), e.g. `JUL7K`. | M |
| S-3 | A session SHALL have a status of `lobby` → `live` → `finished`. Players MAY join in `lobby` and `live`, but not after `finished`. | M |
| S-4 | THE quizmaster SHALL be able to close (finish) a session. A finished session SHALL keep its results viewable (final leaderboard). | M |
| S-5 | THE quizmaster SHALL be able to show the join code big on his console (and as a QR code) so everyone at the table can join. | S |
| S-6 | Each session SHALL take its questions from the question bank (see §6), so one question set can be dry-run in a test session and then played for real in a fresh one. | M |

## 3. Groups (the social mechanic)

| ID | Requirement | Pri |
|---|---|---|
| GR-1 | Every player SHALL belong to exactly one **group of 2 or 3 players** while a round is being played. | M |
| GR-2 | THE quizmaster SHALL be able to **auto-generate groups** (random, sizes 2–3, preferring pairs, with a 3 only when the count is odd) and **adjust them by hand** (move a player). | M |
| GR-3 | WHEN a new round (category) starts, THE system SHALL **reshuffle the groups** by default, so the boys sit with different people in each category. THE quizmaster SHALL be able to accept, re-roll or hand-edit the new groups before starting the round. | M |
| GR-4 | Within a group, THE system SHALL assign slots: **A**, **B** and, for groups of 3, **C**. Each player's phone SHALL show their group mates' names and their own slot. | M |
| GR-5 | WHEN groups change, every player's phone SHALL show "Find your group: Ola & Per 👋" before the next question. | M |
| GR-6 | The **group** is the scoring unit for a question. Points a group wins SHALL be credited to **each player in it** (individual totals), so players "play for themselves" across reshuffles. | M |
| GR-7 | IF a player in a group drops out (phone dies), THE quizmaster SHALL be able to move them or re-run grouping. A group with one active phone SHALL still be able to answer (that phone sees both parts). | S |
| GR-8 | WHILE a player is slot C on a question, THE phone SHALL show the question context (category, number, timer) without the A/B parts, plus a **Spotify player for the slot-C song** ([track 2xApGjvGHM3xrawfnArFzD](https://open.spotify.com/track/2xApGjvGHM3xrawfnArFzD)) with a big ▶ button and a cheeky line (e.g. "Du er DJ 🎧, de andre jobber"). | M |
| GR-9 | Because browsers block autoplay, the slot-C song SHALL start on a **tap**. THE slot-C player SHALL be **hidden and stopped during Music questions** and while a challenge timer runs, so it never competes with the mystery clips. | M |
| GR-10 | THE slot-C song SHALL be configurable (one track ID in config), and slots SHALL be reassigned at each reshuffle, so the same person isn't C all night. | S |

## 4. Split questions (one part per phone)

| ID | Requirement | Pri |
|---|---|---|
| SP-1 | A question SHALL support being **split into a part for slot A and a part for slot B**. Examples: A sees the question and B sees the answer options; A sees half the clues and B sees the other half; A sees a picture and B sees the question about it. | M |
| SP-2 | A question MAY also be **shared**, so A and B see the same thing. This is the default for simple questions. | M |
| SP-3 | THE question SHALL define **which slot submits the answer** (A, B, or either). Only that phone SHALL show the input. The other phone SHALL say "Your partner answers. Talk it through! 🗣️". | M |
| SP-4 | Answers SHALL be **one per group per question**. A later submit from the group overwrites an earlier one until the question locks. | M |
| SP-5 | WHEN a group's answer is saved, all phones in the group SHALL show "✓ Svar levert" within ≤ 3 s. | S |

## 5. Categories and question types

| ID | Requirement | Pri |
|---|---|---|
| Q-1 | THE quiz SHALL have three rounds in this order by default: **🎯 Basic**, **🎵 Music**, **🔥 Challenges**. THE current category SHALL be shown on every player screen (name, emoji, colour) and on the quizmaster console. | M |
| Q-2 | WHEN a new round starts, players SHALL see a short **category intro screen** (big emoji, name, one-line rule). | S |
| Q-3 | **Basic** SHALL support these answer types: **multiple choice** (2–6 options), **free text**, and **number (closest wins)**. | M |
| Q-4 | **Music** clips SHALL play **on the players' own phones**. **Every group gets its own songs, and phone A and phone B in a group get different songs** (Q11 ✅). Each phone answers **its own** song (an exception to SP-3/SP-4), and the group's score for the question is the sum of its phones' points. Slot C hears no clip (GR-9). | M |
| Q-4a | THE song SHALL stay **hidden while it plays**: no title, artist, cover, file name or player controls on screen, nothing in the phone's lock-screen / media controls, and no song info in the audio file (metadata stripped). The phone shows only a pulsing 🎵 and a "Spill av igjen" button. | M |
| Q-4b | Clips SHALL be the quizmaster's **own short audio files** (≈15–30 s, mp3/m4a), stored server-side under **random IDs**. A phone SHALL only be able to fetch the clip assigned to its group/slot, and only once that question is open. Clips SHALL NOT be in the repo or the public site. *(Spotify can't be used here: its embed always shows the track, and its previews are no longer available.)* | M |
| Q-4c | THE first clip SHALL start on a tap ("Trykk for å høre 🎧"), because browsers block autoplay. Clips SHALL play even with the iPhone silent switch on where the browser allows it, and otherwise show a "slå av lydløs" hint. | M |
| Q-4e | THE quizmaster SHALL **assign songs to phones by hand**: for each music question, he picks a clip from his uploaded songs for every answering phone (group × slot A/B). There is **no automatic assignment**. Because groups are reshuffled per round (GR-3), assignment SHALL be possible once the Music round's groups are set, and SHALL be editable until the question is opened. | M |
| Q-4f | THE console SHALL **warn** (not block) before opening a question IF an answering phone has no song, IF two phones in the same question have the same song, or IF a player gets a song they already heard that night. | S |
| Q-4d | Clips SHALL be small (≤ 25 s, ≈ 300 KB) and fetched the moment the question opens, so they start within ~1 s on venue Wi-Fi. *(Changed in design.md §14: no preload before the question opens, because of Q-4b.)* | S |
| Q-5 | Music answer types SHALL include **artist + title** (two fields, separate points), multiple choice, and free text. | M |
| Q-6 | THE quizmaster console SHALL show which song each group/slot has (title and artist, for him only) and let him upload and preview clips. The reveal SHALL show the song (title, artist, and optionally the Spotify cover and link) on phones and the presenter screen. | S |
| Q-7 | **Challenges** SHALL be tasks the group performs in the room (e.g. "hum a Christmas song so your partner guesses it", "build the tallest tower of napkins in 60 s"). The phones show the instructions (split by slot when useful), and the **quizmaster awards points by hand**. | M |
| Q-8 | A challenge MAY have a **visible timer** that the quizmaster starts, shown on all phones. | S |
| Q-9 | Each question SHALL have a **point value** (default 1). Artist + title SHALL score per field. | M |
| Q-10 | A question MAY have an optional **time limit**. WHEN it runs out, answers lock automatically. | S |

## 6. Question management (quizmaster)

| ID | Requirement | Pri |
|---|---|---|
| QM-1 | THE quizmaster SHALL be able to **create, edit, delete and reorder** questions per category in his console, with all the fields from §4–5 (text, slot A/B parts, type, options, correct answer, points, clip, time limit). | M |
| QM-2 | Questions and answers SHALL be stored **server-side only**. **Correct answers SHALL NEVER reach a player's phone before the reveal** (not in the bundle, not in API responses). | M |
| QM-3 | THE question bank SHALL be importable and exportable as a JSON file (backup, and bulk-writing questions in an editor). | S |
| QM-4 | THE quizmaster SHALL be able to **skip** a question or **edit a typo** during the live quiz, without breaking the session. | S |
| QM-5 | THE console SHALL show a **preview of each phone's view** (A / B / C) for a question while editing. | C |

## 7. Live flow (the quizmaster runs it)

| ID | Requirement | Pri |
|---|---|---|
| F-1 | THE quizmaster console SHALL drive a shared **step** for the session. All player phones SHALL show the new step within **≤ 3 s** of a change. | M |
| F-2 | The step sequence per question SHALL be: **question open** (answers allowed) → **locked** → **reveal** (correct answer and which groups got it) → next. | M |
| F-3 | THE quizmaster SHALL have **Next / Back** controls, **Lock answers** and **Reveal**, each a large button that can't be tapped by mistake (confirm on destructive actions). | M |
| F-4 | THE quizmaster SHALL be able to show the **leaderboard** as a step at any time (e.g. after each round). Phones then show it too. | M |
| F-5 | WHILE a question is open, THE console SHALL show **which groups have answered** (✓ / …) and the live answers. | M |
| F-6 | WHEN an answer is revealed, THE player's phone SHALL show whether their group was right, with points won (and something fun: confetti on right, a roast on wrong). | S |
| F-7 | THE quizmaster SHALL be able to **pause** (a "🍺 Pause" screen on all phones) and resume. | S |
| F-8 | IF the quizmaster's phone reloads or dies, THE session SHALL continue from the server state on another device logged in as quizmaster. | M |
| F-9 | IF a player's phone reloads or comes back from sleep, it SHALL rejoin the current step without losing their group or answers. | M |

## 8. Scoring and leaderboard

| ID | Requirement | Pri |
|---|---|---|
| SC-1 | Multiple choice and artist/title SHALL be **auto-scored**: multiple choice exactly, artist/title with lenient matching (case, accents, punctuation, "the", small typos). | M |
| SC-2 | **Number (closest wins)** SHALL auto-award the points to the closest group(s). | S |
| SC-3 | Free text and challenges SHALL be **scored by the quizmaster**, with one tap per group (✓ full · ½ · ✗ · custom). He SHALL be able to override any auto-score. | M |
| SC-4 | THE leaderboard SHALL rank **players** by total points (see GR-6), and MAY also show the current groups' scores for the round. | M |
| SC-5 | Each player SHALL always be able to see **their own score and rank** (e.g. in the header or the bottom bar). | M |
| SC-6 | THE quizmaster SHALL be able to award **bonus or penalty points** to any player or group (for the julebord spirit 😄). | S |
| SC-7 | WHEN the quiz finishes, THE app SHALL show a **final podium** (🥇🥈🥉) on all phones. | S |

## 9. Quizmaster access

| ID | Requirement | Pri |
|---|---|---|
| A-1 | THE quizmaster console (`/master`) SHALL require a **quizmaster PIN/token**, kept as a server secret and never in the repo or bundle. | M |
| A-2 | THE player API SHALL authenticate each player with the secret token issued on join. A player SHALL NOT be able to submit for another group. | M |
| A-3 | Wrong quizmaster PINs SHALL be rate-limited (as in Julia 25: N tries per IP per minute → 429). | S |

## 10. Look and feel

| ID | Requirement | Pri |
|---|---|---|
| D-1 | The visual identity SHALL come from the hero photo: **navy** (the t-shirts), **red tartan** (the pyjamas), warm **teddy-bear brown**, a dark grey studio background and Christmas accents (gold, snow). | M |
| D-2 | **Phone-first**: works at 360 px width, text ≥ 18 px, tap targets ≥ 44 px, readable in a dim room (dark theme). | M |
| D-3 | Each category SHALL have its own accent colour and emoji, used consistently. | S |
| D-4 | The app SHALL feel **fun**: playful micro-animations, confetti on correct answers, cheeky Norwegian copy. | S |
| D-5 | UI language: **Norwegian (bokmål)** *(confirm, Q5)*. | M |
| D-6 | A **presenter screen** (`/screen`, opened on a PC/TV) SHALL show the session to the whole table: the join code + QR in the lobby, the category intros, the current question (shared text only, never the A/B split parts, so phones stay necessary), the timer, the answered ✓ count, the reveal, the leaderboard and the final podium. It SHALL follow the quizmaster's step with no controls of its own. | M |
| D-7 | THE **presenter screen and the quizmaster admin page SHALL be separate**: the admin page (`/master`) shows controls, answers, the correct answer before reveal and scoring, and the presenter screen never shows the correct answer before the reveal. Both MAY run on the same PC (two windows) or on the PC plus the quizmaster's phone. | M |
| D-8 | THE presenter screen SHALL be designed for 16:9 at a distance: huge type, the hero photo and Christmas styling, readable from across the table. | S |

## 11. Non-functional

| ID | Requirement | Pri |
|---|---|---|
| NF-1 | **Capacity**: at least **20 players** in one session (the photo shows 7). | M |
| NF-2 | **Latency**: state changes reach phones in ≤ 3 s on venue Wi-Fi or 4G. | M |
| NF-3 | **Resilience**: a dropped connection SHALL auto-reconnect. A typed answer that isn't sent yet SHALL be kept locally and retried. | M |
| NF-4 | **Cost**: hosting SHALL stay within free tiers (Cloudflare Workers/D1 free plan, as in Julia 25, or equivalent). | M |
| NF-5 | **Secrets** (the quizmaster PIN) SHALL live only in Worker secrets or gitignored files. No Spotify secret is needed (embed + oEmbed only). Questions, answers and clips SHALL never be committed (the repo is public). | M |
| NF-6 | **Fallback**: the quizmaster SHALL have a printable/offline list of questions and answers in case the app fails (as `backup-vert.md` was for Julia 25). | S |
| NF-8 | Session data SHALL be deletable after the event. | C |

## 11b. Test environment (try it live before the party)

| ID | Requirement | Pri |
|---|---|---|
| T-1 | THERE SHALL be a **separate TEST environment**, deployed and reachable on the internet like the real one, with its **own backend and database**. Nothing done in TEST can touch the LIVE session, questions or scores. *(As in Julia 25: `…-api-test` Worker + `…-test` D1.)* | M |
| T-2 | THE same frontend SHALL be pointable at TEST with a URL switch (e.g. `?api=test`) that is remembered on the phone, and `?api=live` SHALL switch back. WHILE in TEST, every page (landing page, player, `/master`, `/screen`) SHALL show a clear yellow **🧪 TEST** bar. | M |
| T-3 | TEST SHALL use **separate phone storage** from LIVE, so a test player identity never leaks into the real game. | M |
| T-4 | THE quizmaster SHALL be able to **reset** a TEST session (or delete all TEST sessions) with one button, and to **copy the question bank** between TEST and LIVE (via the export/import from QM-3). | M |
| T-5 | Every new feature SHALL be **deployed to TEST first** and checked on real phones before it goes to LIVE. Deploying TEST SHALL be one command (e.g. `npm run deploy:test`). | M |
| T-6 | THERE SHALL be an automated **simulation script** that plays a full session against any environment (local, TEST or LIVE): it creates a session, joins ≥ 7 bot players, groups them, answers every question type through all three rounds, checks scoring, slot permissions, that no answer leaks before the reveal, and then cleans up. It SHALL print pass/fail per check. | M |
| T-7 | THE frontend SHALL support **bot players** in TEST, so one person with one phone plus a laptop can see a full table: the quizmaster can add N fake players that answer randomly. | S |
| T-8 | THE countdown SHALL be overridable in TEST (e.g. `?now=2026-12-19T17:59:50`), so the zero state (L-3) can be checked before 19 December. | S |
| T-9 | THE whole stack SHALL also run **locally** (frontend + API + DB on the laptop) for development, with the same simulation script. | M |
| T-10 | Test milestones: TEST is live with the join flow by **15 Dec**, a full playthrough on real phones in TEST by **17 Dec**, and the **dress rehearsal on LIVE** (then reset) on **18 Dec**. *(Moved 14 Dec, see design.md §14.)* | M |

## 12. Acceptance tests (dry run, at the latest 18 Dec)

| ID | Scenario |
|---|---|
| AT-1 | The landing page shows the photo and a countdown that matches the time left to 19 Dec 18:00 (Oslo). |
| AT-2 | The quizmaster creates a session and gets a 5-character code. 7 phones join with it. A wrong code gives an error. |
| AT-3 | The quizmaster auto-groups 7 players → 2 + 2 + 3. Each phone shows its group mates and slot (A / B / C). |
| AT-4 | A split Basic question: phone A sees the question and phone B sees the options. Only the answering slot can submit. Both see "✓ Svar levert". Phone C sees no part. |
| AT-5 | Lock → Reveal: phones show right/wrong and points. The leaderboard step shows individual totals. |
| AT-6 | A Music question: two groups hear **different** clips on their phones. No title appears on screen, in the lock-screen media controls or in the network/file name. Within a group, phones A and B hear different songs and each answers its own. Groups answer artist + title, and a lenient match ("beatles" for "The Beatles") gets the points. The reveal shows the songs. |
| AT-7 | A Challenge: the phones show instructions, the quizmaster starts the 60 s timer and gives ✓ / ½ / ✗ per group. |
| AT-8 | Reshuffle groups before round 2. Players see "Find your group". Totals carry over. |
| AT-9 | Reload a player phone mid-question → it comes back to the same step, group and saved answer. Reload the console → the quiz continues. |
| AT-10 | Neither the JS bundle nor any player API response contains a correct answer before the reveal (automated check). |
| AT-11 | The final podium is shown on all phones. |
| AT-12 | In a group of 3, phone C shows the slot-C song player. Tapping ▶ plays it. On a Music question it is hidden and silent. |
| AT-13 | The presenter screen follows the quizmaster through lobby → question → reveal → leaderboard. It never shows the correct answer before the reveal, and never shows the A/B split parts. |
| AT-14 | Open the site with `?api=test`: the 🧪 TEST bar shows, a session created there is invisible on LIVE, and `?api=live` switches back without the TEST identity. |
| AT-15 | The simulation script passes all checks against TEST, then against LIVE, and LIVE is reset afterwards. |

---

## 13. Open questions

| # | Question | Assumption used above |
|---|---|---|
| Q1 | What **time** on 19 Dec should the countdown hit zero? | 18:00 Oslo |
| Q2 | ✅ Groups | **Reshuffle each round** (GR-3) |
| Q3 | ✅ Scoring | **Individual** leaderboard: group points are credited to each member (GR-6) |
| Q4 | ✅ Slot C | **Plays the slot-C Spotify song** (GR-8…10). What's the song? It's a mystery to Claude 😄 |
| Q5 | Language: Norwegian bokmål only? | Yes |
| Q6 | Challenges: judged live only, or should groups be able to upload a photo/video? | Live only |
| Q7 | ✅ Big screen | **Presenter screen on a PC** plus a separate **admin page** (D-6, D-7) |
| Q8 | Is the quizmaster also playing, or only hosting? | Only hosting |
| Q9 | Roughly how many **questions per category**? | ~8 Basic, ~8 Music, ~4 Challenges |
| Q11 | ✅ Music: who gets which song? | **Both**: each group gets its own songs, and A and B get different ones (Q-4, Q-4e) |
| Q12 | ✅ Sound at the table | **Phone speakers**, no earbuds. Short clips, "Spill av igjen" as often as wanted |
| Q10 | Should we reuse the Julia 25 stack (**Vite + React + Cloudflare Worker + D1**, GitHub Pages)? Decided in `design.md`. | Yes, it's proven and free |
