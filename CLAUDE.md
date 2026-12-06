# CLAUDE.md: devvit-road (Devvit app `devvit-road`)

Read this file first in every session. It holds the project context, the
hackathon rules and the open tasks.

## 1. What this project is

- **Game:** devvit-road. A daily traffic-warden game that runs inside a
  Reddit post.
- **Hackathon:** Reddit's Game of the Day Hackathon on Devpost
  (redditgameofday2026.devpost.com).
- **Owner:** Sandeepan (Reddit u/Own_Berry_3275). Team entry: Sandeepan and Gargi.
- **Devvit app name:** `devvit-road`. You cannot change this name. Players
  see the title "devvit-road".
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
  r/devvitroad, fewer than 200 members). r/devvit_road_dev is private.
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
public/splash.html     feed card: live road, cream title bar, rules strip, blue start button
public/game.html       full game screen: HUD, start card, shift report
src/shared/day.ts      daily shift: dayKey, shift number, seed, rule of the day
src/shared/api.ts      API types and endpoint names (client and server)
src/client/engine.ts   game engine: Level 1 drawing and traffic, rules, scoring, sound
src/client/avatar.ts   Snoovatars: load, cut out head and body, find the head
src/client/peds.ts     pedestrian sprite sheets: frame data, load, draw
src/client/cars.ts     car sprites: L1 back view (pinned to the tyres), L2/L3 front view
src/client/sound.ts    music loop and recorded cheer voices (Web Audio)
public/sounds/         music.mp3 and the cheer voices (MP3)
public/cars/           car sprites (WebP, 5 colours): car_* back view, front_* front view
public/peds/           pedestrian sprite sheets (WebP, 16:9, 4 frames each)
src/client/level2.ts   Level 2 front view drawing (FrontView): city, cars, scooter
src/client/level2game.ts  Level 2 traffic (Street2): checkpoint, rules, lanes
src/client/level3.ts   Level 3 highway drawing (HighwayView extends FrontView): grass, truck, fire engine, speed roundel
src/client/level3game.ts  Level 3 traffic (Highway3): speeds, limits, rules, ambulance and fire engine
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
- `POST /api/score`: the shift result. The client sends every run. The
  first run of the day sets the streak. A later run counts only when its
  score is higher: then the board, `played:` and `best` get the new score
  (`daily: true`). A lower run changes nothing (`daily: false`). The server
  rejects results that the
  game cannot produce (`validScore`).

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
- Seed = YYYYMMDD (in the API), but the game does not use it for traffic.
  Every run gets a new random seed (`newSeed()` in game.ts), so the
  traffic is different each time anyone opens the game (Sandeepan's
  choice, 5 Dec 2026). The daily board, streak and shift number stay daily.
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
  #d8d1bf; lawn #0d9c11; signal #9a7b29.
  Camera zoom is ×1.3 (close, like the image).
- Theme (match Sandeepan's reference image): soft look. Bright buildings
  with a dark-to-light gradient on each wall and many lit windows; blurred
  soft shadows; a striped lawn with low-poly cone shrubs, round bushes and
  flowers (near side only). No shops, no zone labels, no r/devvit banners.
- **Top bar (HUD)**: flat cream tiles (#fbf7ef), square edges, no borders,
  no shadows. Row 1: Score, combo (blue when above ×1), traffic light
  (Level 2 only; dark with a gold frame, red frame and pulse on red),
  sound. Row 2: the level bar fills with orange; it shows "Level N ·
  n/10 fines" and the rules of the level (`#rulechip` = `level.rules`).
  The HUD class is `hb`; do not use `tile` (the instruction score tiles).
  The combo tile (`#combo`) is always blue.
- Cars: rounded colour body, white cabin with dark windows, round wheels,
  head and tail lights. Rounded parts use `#rbox`/`#solid` in engine.ts.
- **Level 1 car sprites** (`src/client/cars.ts`, `public/cars/*.webp`,
  branch `humans-change`, 6 Dec 2026): the back view (drives up-right) from
  Sandeepan's 360° car sheet, cut out with nothing redrawn. 5 body colours:
  blue (as drawn), red, pink, green, yellow (sampled from his car images).
  `BY_HEX` maps the `CARC` colours to a sprite colour. `#spriteCar` pins the
  near-side tyre contact points (`CAR_FRONT_TYRE`, `CAR_REAR_TYRE` of the
  length) to the car's place in the lane; the picture turns about 8° so the
  wheels follow the lane (sheet 29°, road 37°). Until the sprites load (or
  if one fails), `#drawCar` draws the old car. Scooters, the truck and the
  ambulance are still drawn.
- **Level 2/3 car sprites** (branch `minor-changes`, 6 Dec 2026): the front
  view from the same 360° sheet (`public/cars/front_*.webp`, 182×212 px,
  5 colours). `drawFrontCar` in cars.ts draws it. Width: `carW` of the
  view, 27 world units in Level 2 (`FRONT_W`, lanes 34 apart) and 30 in
  Level 3 (lanes 40 apart). `laneX()` moves a Level 2 car 1.4 units in from
  the outer lane centres, so it sits between the yellow edge line and the
  white dashes. `spriteCar` in level2.ts puts the Snoovatar driver (belt,
  phone) inside the sprite's windscreen (`WS` corners); the driver is
  scaled up (cap `size` 1.15) against the windscreen. In the sprite car
  (`avatarDriver`, 6 Dec 2026) the Snoovatar is 12 % bigger again and its
  head top sits at v 0.04 (found with `helm`), so the face is above the
  steering wheel. The seatbelt is a black strap on a steep slant across
  the chest, U(0.06, 0.45) to U(0.62, 1.02), with a pure white edge on both
  sides (#ffffff, so it shows on dark Snoovatars). Sandeepan approved this
  belt look: do not change it without asking. The steering wheel stays.
  Scooters, trucks and the ambulance are still drawn. The example pictures
  in the briefs frame the sprite so the belt and the phone show. Until the
  sprites load, the old drawn car shows.
- Scooter (length 36): classic step-through shape. Thick wheels, front
  fender, leg shield that leans back, handlebar with grips and 2 mirrors,
  headlight, low floorboard with a mat, rear body high off the road with a
  sloping tail, tail light, number plate, long seat. Colours from
  `SCOOTERS` (white with a red seat is most common).
- Pedestrians (walkers, zebra crossers, bench sitters) are **sprites** cut
  from Sandeepan's sprite sheets (`src/client/peds.ts`, images in
  `public/peds/*.webp`, branch `humans-change`, 6 Dec 2026). 6 characters
  (`sp` 1-6 on each `Ped`). Each sheet is 16:9 with 4 equal frames:
  `p<N>_walk_<DIR>` (walk cycle), `p<N>_sit` (SE, SW, NE, NW),
  `p<N>_throw` (SW left, SW right, NE left, NE right), `dog_SW`, `dog_NE`.
  DIR comes from the walk direction (`dirOf`): SE / SW face the camera,
  NE / NW face away. The walk frame follows the distance walked (`ph`,
  `STEP` = 16 units per cycle), so feet do not slide. A litterer shows the
  throw frame (arm toward the lawn or the buildings) and stands still for
  `THROW_T` = 0.7 s. Dog walkers (bun girl or blue jacket) get the dog
  sprite and a leash from the hand to the collar. Sitters (`SITTERS`):
  benches x = -250, -110, 150, back view; `#drawBench` draws seat, sitter,
  then the bench back over the hips. The white paper and baked shadows are
  keyed out; the game draws its own soft shadow. Person height = 30 world
  units (`BODY_Z`). Until the sprites load (or if one fails), the old drawn
  people (`LOOKS`, `#person`) are used. The sprite tools (cut, re-pose,
  dog) are outside the repo. Scooter riders do not use these sprites.
- **Fast pace (6 Dec 2026, for the demo video):** all 3 levels fit in
  about 1 minute. A test with the real engine and an auto-player (0.6-1 s
  reaction) finished the whole shift in 47-55 s (L1 ~17-23 s, L2 ~16-18 s,
  L3 ~13-18 s). Before: about 105 s.
- Level 1 pace (`L1_PACE = 1.75` in engine.ts): vehicles (car 91, scooter
  101.5, truck 73.5) and walkers move 75% faster than the first design, and
  one vehicle comes every 0.69 to 1.26 s. Never more than 3 of one kind in
  a row.
- Level 1 people: at most 5 walkers on the pavements (a new one every 0.9
  to 1.5 s, 90% drop litter) and 3 on the zebra. Rule-breakers: 70% of
  scooters have no helmet, 20% of scooters and 60% of cars jump the red
  light. `Level` holds
  `walkers`, `crossers`, `walkGap` and `litter`, so later levels can add
  more people.
- Scooter riders are real **Snoovatars** from the Reddit API (the rules give
  bonus points for snoovatars). They are picked at random (`#pickAvatar`):
  the player's own one about 1 in 4, never the same one twice in a row. We never
  draw Snoo by hand. Without Snoovatars (none, not loaded, or blocked), the
  rider is our own chunky rider: helmet with a visor, or a bare head.
- Snoovatar rider (46 units tall, `AV.h`): the head and body (top 72%) stand on the seat, the bottom
  fades into the seat. A rider who keeps the rule gets a coloured helmet
  dome; `findHead` fits it to the head when the image pixels can be read
  (CORS). Else `AV.helm` is used. Tune `AV` in engine.ts after a playtest.
- Light cycle: green 3 s (2 s at the start), amber 1.4 s, red 4.8 s. People cross the zebra on
  red. Drivers who keep the rules wait for people on the zebra.
- The engine draws the ground and buildings once per resize (background
  canvas) for speed.

### Levels

- **No time limit.** A level ends after `goal` correct fines (10 each).
  After 10 Level 1 fines, Level 2 starts in the same shift (1.2 s later).
  First the Level 2 instruction page (`#l2S`) shows: the clock and the
  traffic wait until the player agrees. Score, combo and the clock carry
  on. After 10 Level 2 fines, Level 3 starts the same way (`#l3S`). The
  shift ends after 10 Level 3 fines. `ShiftResult.level` is the last level reached;
  the end card says "Level N complete".
- **Instruction pages** (`#startS` for Level 1, `#l2S` for Level 2; class
  `rcard brief`): the end-card paper look. A swipe carousel (`.swipe`,
  scroll-snap) with dots; one slide per rule, with Fine / OK pictures
  drawn by the game's own code, and a score slide. `makeBrief()` in
  game.ts: the button says "Next" until the last slide was seen, then
  "Agree · Start Level N". A player who agreed once in this browser gets
  Agree at once (localStorage `jd-agreed-<screen id>`). `fitCard()` keeps
  the card on one screen with no scroll.
  - Level 1 pictures: `drawL1Examples` in engine.ts (red / wait, nohelmet
    / helmet, litter / clean). It sets a close camera, draws the ground
    (`#drawGround`, shared with `#drawStatic`) and one example, then puts
    the game camera and state back.
  - Level 2 pictures: `drawExample` in level2.ts (helmet, nohelmet, belt,
    nobelt, phone, and the wide road views red and amb).
  - `onAvatar` hook: draws the pictures again when a Snoovatar loads.
- **Landing page** (feed card, `public/splash.html`): square edges.
  Cream title bar at the top (flat: no border, no shadow)
  ("devvit-road", shift line, black "Today N wardens" badge, hidden at 0
  players or offline). At the bottom: black rules strip and a blue
  "Start today's shift" button that opens the game. This start block has
  a black edge and a hard shadow.
- **End card** (`#endS`, class `rcard`): light paper colours, square
  edges. Meta "Shift #N · Level N", title, tag (saved / new best / practice
  with today's best), 3 stars (1 star; 2 at 50 % accuracy; 3 at 75 %, with
  sparkles), big score, Time and Accuracy boxes, the next box, "Today's top
  wardens (N played)" with the player's row in orange (an extra row when
  the player is below rank 5) and gold / silver / bronze badges for ranks
  1–3, blue "Play Level 1 again", "Copy result". The card must fit with no
  scroll: `fitEnd()` in game.ts sets a CSS zoom (0.6–1) when the screen is
  too short. Call it after any change to the card's content.
- `LEVEL1` is in engine.ts. The run seed makes the traffic and the walkers.
  The schedule is endless (`#fill`).
- **Level 1 rules:** no helmet (scooter rider with a bare head), red light
  jump (crosses the stop line on red), littering (a walker throws trash; tap
  the walker). Walkers throw only when they are fully on screen.
- Ambulance and Green corridor: not in Level 1. The L1 code stays.
- **Level 2 (`LEVEL2`, the checkpoint):** front view from the middle lane of
  a 3-lane road (1 lane each side), symmetric. Lawns with Level 1 trees and
  flowers, then shops and towers set back from the road. No walkers, no
  barricades, no banners. Vehicles come toward the camera and slow down
  near the player (y < 150), so the drivers are easy to read. Drivers (car,
  left seat) and scooter riders are Snoovatars; without one, our own driver.
- **Lanes (Level 2 and 3):** a new vehicle takes the lane with the fewest
  vehicles (on a tie, the one with the most room; a little randomness), so
  all 3 lanes get the same traffic (`#pickLane`). The ambulance and the
  fire engine still take a random lane.
- **Level 2 far vehicles** are drawn bigger, as in Level 3: 2× when they
  come (y 1100), normal size at y 250 (`BOOST` in level2game.ts). The tap
  box follows the bigger size.
- **Level 2 randomness** (level2game.ts): vehicle gaps 1.05-2.1 s, with
  close pairs (0.55-0.85 s) and short pauses (2.1-2.85 s), all × `L2_GAP`
  0.55; speed 0.85-1.15 of the usual, × `L2_SPEED` 1.4 (also the
  ambulance); green 4.5-7.5 s, red 4-6 s, random start phase; 11 car colours.
- **Level 2 rates** (6 Dec 2026, faster for the demo video): cars 30 %
  phone, 30 % no belt, 20 % red; scooters 55 % no helmet, 20 % red.
- **Level 2 rules:** phone (driver holds a phone, call waves), no seatbelt
  (a belted driver shows one plain black strap from the door pillar across
  the chest to the hip, below the face; the Snoovatar driver is drawn at
  0.96 of the windscreen height, under the roof, so the whole face shows),
  no helmet (scooter), red light jump (light in the top bar `#tl`; the stop
  line on the road shows the light colour; the top-bar light is big, gold
  framed and pulses on red), blocking the ambulance (an ambulance comes
  first after 4-7 s, then every 22-38 s, and the "Clear for ambulance" button shows (the #corr
  button, Level 2 only); after the press, drivers ahead of it move to a
  side lane; without the press nobody moves and it comes late; a blocker
  stays after the press and is fined; a fined blocker moves aside).
  Phone drivers get a big phone and a pulsing phone bubble over the car.
  Scooter helmets are drawn big (1.3× wide, 1.45× tall, outline, stripe). Phone, belt
  and helmet count once the vehicle is near (y < 520). The fine stamp shows
  the plate and the rule, e.g. "AHD-233 · Phone".
- Level 2 draws the city once into a cached canvas; each frame draws only
  the traffic. Desktop (landscape) zooms a little closer than phones.
- **Level 3 (`LEVEL3`, the highway):** the Level 2 front view and drawing
  code (`HighwayView extends FrontView`), but no buildings: sky with low
  hills, grass with trees on both sides, 3 lanes of 40 (Level 2: 34) with
  hard shoulders, rumble strips, guard rails, tall lamps and a board with
  the 3 limits. **No traffic light** (a highway has none): the light tile
  hides and the top bar shows the `#spd` tile (dark, gold frame, 3 small
  speed signs: 80 CAR, 60 BIKE, 40 TRUCK).
  - Vehicles: cars 50 %, scooters 30 %, trucks 20 % (the Level 1 orange
    truck, front view; driver in a high cab). Drivers are Snoovatars.
  - **Speed roundel on every vehicle** (Sandeepan's picture): white face,
    red ring, the speed and "km/h", over the roof (above the phone
    bubble). Over the limit: red face, white number, pulsing ring. It
    fades in as the vehicle comes, has a minimum size, and is part of the
    tap box. The speed (`kmh`) does not change; road speed = kmh × 2.2
    (`PACE`; was 1.6), also for the ambulance and the fire engine. Vehicle
    gaps as in Level 2, × `L3_GAP` 0.55.
  - Limits (`LIMITS` in level3.ts): car 80, bike 60, truck 40 km/h.
    Speeders: 7-30 over. Others: 3-27 % under.
  - Rules: speeding (counts once the roundel shows), phone, no seatbelt,
    no helmet (count when near, as in Level 2), blocking the ambulance or
    the fire engine. Rates (6 Dec 2026): cars 25 % phone, 25 % belt, 30 %
    speed; scooters 40 % helmet, 35 % speed; trucks 60 % speed, 20 % phone.
  - Emergency: an ambulance (siren) or a fire engine (red, ladder, light
    bar, brass bell; bell sound), first after 4-7 s, then every 20-32 s.
    Their roundel is white too (never red). Button "Clear for ambulance" /
    "Clear for fire engine". Fine one: −150.
  - A faster vehicle passes a slower one once (lane change, far away).
  - Far vehicles are drawn bigger so they are not tiny when they come:
    2× at the start (y 1100), back to normal size at y 250 (`BOOST` in
    level3game.ts). The tap box and the roundel follow the bigger size.
  - Stamp: "KRT-512 · 97 km/h" for speeding, else plate and rule.
  - Instruction page `#l3S`: limits (3 big signs), speeding car, truck and
    bike, Level 2 rules stay, fire engine and ambulance, score. Pictures:
    `drawExample3` in level3.ts. After Agree, a toast shows the limits.
- The server accepts up to 12 emergency vehicles per shift
  (`validScore`, `ambTotal`).
- **Cheers (all 3 levels):** every 3 correct fines in a row (combo 3, 6,
  9 …) and every emergency vehicle on time, one random phrase pops up in
  the middle of the screen: BRAVO!, LessGo!!, Well Done!, Nailed It!,
  GOATed! (never the same twice in a row). Style from Sandeepan's image:
  yellow #ffdb5c block letters (font Bungee, SIL Open Font License, file
  `public/fonts/bungee.woff2` with `OFL.txt`; preloaded at page open,
  `font-display: block`, so a cheer never shows in a backup font), hard
  black shadow, turned
  −4°, pop in, float up, fade: fully shown about 2 s (2.4 s with the
  fade). `#cheer` in game.html, `cheer()` in game.ts, engine hook
  `onCheer`. Reduced motion: fade only.
  The phrase is said with Gargi's **recorded voice**
  (`public/sounds/bravo|letsgo|welldone|nailedit.mp3`, branch
  `audio-changes`, 6 Dec 2026). The clips are cut so the word starts at
  the first sample, and are the same loudness. The voice starts 0.15 s
  after the phrase starts to pop in (`VOICE_DELAY` in sound.ts), so it
  plays while the word is on screen, not before or after. Only cheers with
  a recording are used: GOATed! waits for `goated.mp3` (`ALL_CHEERS` in
  game.ts). If a recording does not load, the device voice (`say()`, Web
  Speech API) says the phrase instead, as before.
- **Sound** (`src/client/sound.ts`, `GameAudio`, on the engine's
  AudioContext): background music `public/sounds/music.mp3` (generated
  with ElevenLabs, made into a 27 s seamless loop) plays quietly (`MUSIC_VOL` 0.22)
  from the moment the page opens (the Level 1 instructions). Browsers that
  block sound until a tap start it at the first tap or key press. While a cheer voice plays, the music and the
  game's sound effects (`setSfxOut`) are silent, then the music fades back
  in (0.6 s). The mute button mutes all. Sound stops while the page is
  hidden. Files download at page open (`prefetch`); the feed card loads no
  sound.
- **Guide arrows** (Level 1 only, `#drawGuides`/`#arrow` in engine.ts): an
  orange 3D arrow bobs over the first live offender of each rule. When the
  player fines that rule once (`#guided`), its arrow stops for this run.
- **Level card** (`#lvS` in game.html, `showLevelCard` in game.ts): after
  Level 1 and Level 2 the engine calls `onLevel(next, LevelResult)`. The
  card shows the level score, stars, time, accuracy, mistakes and total
  score. "Next" opens the next level's brief. Level 3 uses the result card.
- **L2/L3 traffic pace**: far cars drive `FAR` (1.7×) faster until they
  reach `SEE + FAR_END`, the first car starts at `FIRST_Y` (760), and the
  gaps between cars are shorter, so cars come into view sooner.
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
- **Cheers (all 3 levels):** every 3 correct fines in a row (combo 3, 6,
  9 …) and every emergency vehicle on time, one random phrase pops up in
  the middle of the screen: BRAVO!, LessGo!!, Well Done!, Nailed It!,
  GOATed! (never the same twice in a row). Style from Sandeepan's image:
  yellow #ffdb5c block letters (font Bungee, SIL Open Font License, file
  `public/fonts/bungee.woff2` with `OFL.txt`; preloaded at page open,
  `font-display: block`, so a cheer never shows in a backup font), hard
  black shadow, turned
  −4°, pop in, float up, fade: fully shown about 2 s (2.4 s with the
  fade). `#cheer` in game.html, `cheer()` in game.ts, engine hook
  `onCheer`. Reduced motion: fade only.
  The phrase is also said aloud with the device's own voice (Web Speech
  API, `say()` in game.ts): "Bravo!", "Let's go!", "Well done!", "Nailed
  it!", "Goated!". Silent when the sound is muted or the device has no
  voice. No audio files. The start button unlocks the voice
  (`primeVoice`); voices on the device are picked before online voices.
  When the voice fails, the browser console shows "[cheer voice]" and
  the reason (for example "synthesis-failed. Voices: 0").
- **Guide arrows** (Level 1 only, `#drawGuides`/`#arrow` in engine.ts): an
  orange 3D arrow bobs over the first live offender of each rule. When the
  player fines that rule once (`#guided`), its arrow stops for this run.
- **Level card** (`#lvS` in game.html, `showLevelCard` in game.ts): after
  Level 1 and Level 2 the engine calls `onLevel(next, LevelResult)`. The
  card shows the level score, stars, time, accuracy, mistakes and total
  score. "Next" opens the next level's brief. Level 3 uses the result card.
- **L2/L3 traffic pace**: far cars drive `FAR` (1.7×) faster until they
  reach `SEE + FAR_END`, the first car starts at `FIRST_Y` (760), and the
  gaps between cars are shorter, so cars come into view sooner.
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
