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

| Command                             | What it does                                                                                                        |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `npm run playtest`                  | Builds, uploads a test version and installs it on r/devvit_road_dev. Watches for changes. Prints the playtest link. |
| `npx devvit upload`                 | Uploads a new private version. Use this for the final version.                                                      |
| `npm run test`                      | Type check, lint, unit tests and build. Run before each commit.                                                     |
| `npm run test:unit`                 | Server unit tests only.                                                                                             |
| `npm run format`                    | Fixes formatting.                                                                                                   |
| `npx devvit logs r/devvit_road_dev` | Shows server `console.log` output.                                                                                  |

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
  streak and best score, whether they already played, top 10 board, the
  player's Snoovatar URL (`avatar`) and the rider Snoovatar URLs (`riders`:
  the player, then today's and yesterday's top wardens, at most 8 names).
- `POST /api/score`: the shift result. The first run of the day is the
  daily score. Later runs are practice and change nothing. The server
  rejects results that the game cannot produce (`validScore`).

### Redis keys

| Key               | Type       | Content                                      |
| ----------------- | ---------- | -------------------------------------------- |
| `lb:{dayKey}`     | sorted set | member = username, score = daily score       |
| `played:{dayKey}` | hash       | field = userId, value = daily score          |
| `user:{userId}`   | hash       | `last` (last daily dayKey), `streak`, `best` |
| `snoo:{dayKey}`   | hash       | field = username, value = Snoovatar URL ('' = none) |

Daily keys expire after 30 days. `snoo:` keys expire after 2 days. Other
players cost at most one `reddit.getSnoovatarUrl` call per day. The player's
own Snoovatar is fetched on every `/api/init`, so a new avatar shows at
once (and goes into the cache for others). A failed lookup is not cached.

### Daily logic

- A new shift starts at **00:00 UTC** (5:30 AM IST). Shift #1 = 1 Dec 2026.
- Seed = YYYYMMDD. All players get the same traffic on one day.
- Rule of the day (`RULES` in day.ts) still exists in the API, but the
  `first-view` branch does not use it. Levels set the rules now (see 6).
- Streak: +1 if the last daily run was yesterday, else it starts at 1.

## 6. Game design summary

### Current view (branch `first-view`)

- Portrait phone view. One wide 3-lane road runs diagonally up the screen
  (bottom-left to top-right). All traffic moves the same way.
- A large traffic light stands on the far pavement beside the zebra crossing
  in the middle. Olive housing, a round orange sign with a white up arrow on
  top. Its head is turned 60° toward the queue before the zebra. The stop
  line shows the light colour.
- Colours are picked from Sandeepan's reference image: buildings (left to
  right) orange #ea5a19, indigo #45378d (behind the signal), green #28c313,
  amber #f5ae53, lavender #ada3db, teal #01a394; road #4a4f5d; pavement
  #d8d1bf; lawn #0d9c11; signal #9a7b29; HUD #262b31 with #b74d27 edges.
  Camera zoom is ×1.3 (close, like the image).
- Theme (match Sandeepan's reference image): soft look. Bright buildings
  with a dark-to-light gradient on each wall and many lit windows; blurred
  soft shadows; a striped lawn with low-poly cone shrubs, round bushes and
  flowers (near side only); dark HUD pills with a gradient and orange
  (#ff6a1a) edges. No shops, no zone labels, no r/devvit banners.
- Cars: rounded colour body, white cabin with dark windows, round wheels,
  head and tail lights. Rounded parts use `#rbox`/`#solid` in engine.ts.
- Scooter (length 36): classic step-through shape. Thick wheels, front
  fender, leg shield that leans back, handlebar with grips and 2 mirrors,
  headlight, low floorboard with a mat, rear body high off the road with a
  sloping tail, tail light, number plate, long seat. Colours from
  `SCOOTERS` (white with a red seat is most common).
- Pedestrians (walkers and zebra crossers) follow Sandeepan's pedestrian
  sheet (`LOOKS` in engine.ts, 9 designs): chunky body, big rounded-cube
  head (size set by `HEAD`, now 1.22) with dot eyes, short brows and a small mouth, simple hair (short,
  ponytail with a red tie, bun, curly), jacket over a white T-shirt, hoodie
  (hood down or up) or sweater, backpacks, jeans or dark trousers, sneakers
  with white soles. The ponytail girl walks a tan dog on a leash (pavement
  only). One person in a yellow hoodie sits on the bench at x = -110 (decor,
  not a target). Arms swing. A litterer holds the throwing arm out 0.7 s.
  Scooter riders do not use `LOOKS`.
- Level 1 traffic is calm: slow vehicles (car 52, scooter 58, truck 42) and
  one vehicle every 1.2 to 2.2 s. Never more than 3 of one kind in a row.
- Level 1 has few people: at most 3 walkers on the pavements (a new one
  every 2.6 to 4.2 s, 40% drop litter) and 3 on the zebra. `Level` holds
  `walkers`, `crossers`, `walkGap` and `litter`, so later levels can add
  more people.
- Scooter riders are real **Snoovatars** from the Reddit API (the rules give
  bonus points for snoovatars). The player's own one rides 1 in 3. We never
  draw Snoo by hand. Without Snoovatars (none, not loaded, or blocked), the
  rider is our own chunky rider: helmet with a visor, or a bare head.
- Snoovatar rider (46 units tall, `AV.h`): the head and body (top 72%) stand on the seat, the bottom
  fades into the seat. A rider who keeps the rule gets a coloured helmet
  dome; `findHead` fits it to the head when the image pixels can be read
  (CORS). Else `AV.helm` is used. Tune `AV` in engine.ts after a playtest.
- Light cycle: green 5.5 s, amber 1.4 s, red 4.8 s. People cross the zebra on
  red. Drivers who keep the rules wait for people on the zebra.
- The engine draws the ground and buildings once per resize (background
  canvas) for speed.

### Levels

- **No time limit.** A level ends after `goal` correct fines (L1: 10). Then
  the result card shows "Level 1 complete", the time and "Level 2 coming
  soon". Each next level gets a new view/theme and new rules (not defined yet).
- `LEVEL1` is in engine.ts. The daily seed makes the traffic and the walkers
  the same for all players on one day. The schedule is endless (`#fill`).
- **Level 1 rules:** no helmet (scooter rider with a bare head), red light
  jump (crosses the stop line on red), littering (a walker throws trash; tap
  the walker). Walkers throw only when they are fully on screen.
- Ambulance and Green corridor: moved to a later level. The code stays.
- Scoring: correct fine +100 × combo (up to ×3), wrong fine −50, missed −25.
  Tapping a rule-breaker before the rule is broken is a wrong fine ("Not
  yet"). Best possible L1 score: 2100.
- The score POST keeps the same fields (`ScoreReq`). Time is shown only in
  the client.

### Earlier view (branch `main`)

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
