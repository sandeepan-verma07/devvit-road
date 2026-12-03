# CLAUDE.md: Junction Duty (Devvit app `devvit-road`)

Read this file first in every session. It holds the project context, the
hackathon rules and the open tasks.

## 1. What this project is

- **Game:** Junction Duty. A daily traffic-warden game that runs inside a
  Reddit post.
- **Hackathon:** Reddit's Game of the Day Hackathon on Devpost
  (redditgameofday2026.devpost.com).
- **Owner:** Sandeepan (Reddit u/Own_Berry_3275). Solo entry.
- **Devvit app name:** `devvit-road`. You cannot change this name. Players
  see the title "Junction Duty".
- **Template:** Devvit **Bare** (Devvit Web, plain TypeScript, esbuild).
- **Local folder:** `D:\devvit-reddit\devvit-road` (Windows).
- **Test subreddit:** r/devvit_road_dev. It is **private**. Use it only for
  testing.

## 2. Hackathon facts (from the official rules)

- **Deadline:** 8 Dec 2026, 6:00 PM Pacific = **9 Dec 2026, 7:30 AM IST**.
  You cannot change the submission after the deadline.
- **Judging:** 9-16 Dec. Winners about 17 Dec.
- **Stage 1 (pass/fail):** fits the theme (daily game) and uses Devvit Web
  and Interactive Posts.
- **Stage 2, 25% each:** Delightful UX, Polish (near publishable, follows the
  Devvit Rules), Reddit-y (community-minded, own identity), Daily Content.
  Ties go to the higher Delightful UX score.
- **Judges want:** fast onboarding with in-context hints, a clear visual
  identity, readable text, fair daily content, a clean play screen, and a
  result card with a next step.
- **Judges do not want:** UI that looks AI-generated, games only about
  Reddit or karma, clones, trivia, simple platformers, space shooters.
- **Prizes:** Best Daily Game $15,000, Honorable Mentions $1,000 (x10).
  One prize per project.

### Required for the submission

1. Text description of the features.
2. App listing link: `developers.reddit.com/apps/devvit-road` (exists after
   the first upload).
3. `README.md` in the app root: what the game is and how to play.
4. Demo: a link to a **public** test subreddit with **fewer than 200
   members**, and a link to a post that runs the game. Judges score this post,
   so it must explain itself.
5. Everything in English. Only original or licensed assets.

Optional: a demo video under 1 minute (YouTube or Vimeo), a public repo link,
the developer survey.

### Do not do

- **Do not run `npm run publish`.** In this template it uploads AND files a
  review request (publishing). The rules say to keep the app unpublished
  until the hackathon ends.
- Do not use copied images, sounds, fonts or brand names.
- Do not store scores in localStorage. The server stores them in Redis.

## 3. Reminders

- [ ] **Make a NEW PUBLIC subreddit for the demo** (for example
      r/JunctionDuty, fewer than 200 members). r/devvit_road_dev is private.
      Install the app there and make the demo post. A reminder is set for
      7 Dec, 10:00 AM IST.
- [ ] Rewrite `readme.md` for the judges (it is still the template text).
- [ ] Upload with `npx devvit upload`, then copy the app listing link.
- [ ] Optional: record a demo video under 1 minute.
- [ ] Optional: fill in the developer satisfaction survey.

## 4. Commands (Windows, VS Code terminal)

Run all commands inside `D:\devvit-reddit\devvit-road`.

| Command | What it does |
|---|---|
| `npm run playtest` | Builds, uploads a test version and installs it on r/devvit_road_dev. Watches for changes. Prints the playtest link. |
| `npx devvit upload` | Uploads a new private version. Use this for the final version. |
| `npm run test` | Type check, lint, unit tests and build. Run before each commit. |
| `npm run test:unit` | Server unit tests only. |
| `npm run format` | Fixes formatting. |
| `npx devvit logs r/devvit_road_dev` | Shows server `console.log` output. |

- The template does **not** have `npm run dev`. Use `npm run playtest`.
- The watch and clean scripts use `sh` and `rm`. If Windows says
  `'sh' is not recognized`, run them in the **Git Bash** terminal.
- Node 24 or higher is required (`package.json` engines).

## 5. Code map

```
devvit.json            app config: entry points, menu item, install trigger
public/splash.html     feed card: live junction behind a title card
public/game.html       full game screen: HUD, start card, shift report
src/shared/day.ts      daily shift: dayKey, shift number, seed, rule of the day
src/shared/api.ts      API types and endpoint names (client and server)
src/client/engine.ts   game engine: 3D voxel drawing, traffic, rules, scoring, sound
src/client/game.ts     game screen logic: HUD, menus, calls to the server
src/client/splash.ts   feed card logic: attract mode, opens the game
src/client/fetch.ts    fetch helpers
src/server/server.ts   API routes and score checks
src/server/db.ts       Redis storage
src/server/server.test.ts  unit tests with an in-memory Redis
```

### API

- `GET /api/init`: today's dayKey, shift number, seed, rule, the player's
  streak and best score, whether they already played, top 10 board.
- `POST /api/score`: the shift result. The first run of the day is the
  daily score. Later runs are practice and change nothing. The server
  rejects results that the game cannot produce (`validScore`).

### Redis keys

| Key | Type | Content |
|---|---|---|
| `lb:{dayKey}` | sorted set | member = username, score = daily score |
| `played:{dayKey}` | hash | field = userId, value = daily score |
| `user:{userId}` | hash | `last` (last daily dayKey), `streak`, `best` |

Daily keys expire after 30 days.

### Daily logic

- A new shift starts at **00:00 UTC** (5:30 AM IST). Shift #1 = 1 Dec 2026.
- Seed = YYYYMMDD. All players get the same traffic on one day.
- Rule of the day rotates by shift number: trucks banned, school zone
  (lower speed limit), helmet day (pillions need helmets too).
- Streak: +1 if the last daily run was yesterday, else it starts at 1.

## 6. Game design summary

- Tilted drone view of a 4-way junction, voxel style, drawn on canvas.
- 75-second shift. Tap a vehicle after it breaks a rule to fine it.
- Violations: red light jump, speeding (motion lines), no helmet, blocking
  the zebra, plus the rule of the day.
- Scoring: correct fine +100 × combo (up to ×3), wrong fine −50, missed −25.
- Ambulance: may cross on red. Fining it is −150. The **Green corridor**
  button holds the light green for it. On time +200, late −100.
- Result card: score, accuracy, ambulances on time, best combo, rank, top 5,
  streak, Copy result.

## 7. Working rules for Claude

- Write answers in simple, short sentences (ASD-STE100 style).
- Explain planned changes before large edits. Work on a git branch
  (`feature/...`). Sandeepan tests locally with `npm run playtest` before
  merging.
- Do not read `.env` files. Ask for the setting instead.
- Fonts: Helvetica. Never use Instrument Serif.
- Keep the code style of the template (Biome: no semicolons, single quotes).
- Run `npm run test` before saying that a change is done.

## 8. Ideas for later (not started)

- "Post my result" as a comment (needs the `SUBMIT_COMMENT` permission).
- Flair by rank (Rookie, Sergeant, Chief Inspector).
- Scheduled daily post with a cron task in `devvit.json`.
- Player-made rules of the day, voted in the comments.
