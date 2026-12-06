# devvit-road

A one-minute daily game for Reddit. You are a traffic officer on a busy road. Tap the rule-breakers to fine them: riders without helmets, drivers on their phones, cars that run red lights, speeders on the highway. When an ambulance comes, clear the lane for it.

Everyone knows these rules. The hard part is following them. When you spend a shift spotting other people's mistakes, you start to notice your own.

The traffic is made of real Redditors. Scooter riders and drivers wear the Snoovatars of the player and of today's top wardens.

Built by Sandeepan and Gargi for Reddit's Game of the Day Hackathon with Devvit Web.

## How to play

1. Open the devvit-road post in your feed and tap **Start**. The post expands into a full-screen game.
2. Read the short instruction pages for the level. Each page shows a real example of a rule: what to fine and what to leave alone.
3. **Tap a vehicle or a person the moment they break a rule.** A fine counts only after the rule has actually been broken. Tapping too early is a wrong fine.
4. Fine **ten** rule-breakers to clear a level. There is no timer.
5. Clear all three levels to finish the shift and see your result card.

Tips:
- Phone, seatbelt and helmet violations count only once the vehicle is close enough to see clearly.
- In Level 1, an orange arrow points at the first offender of each rule, until you fine that rule once.
- Every three correct fines in a row, a cheer pops up on screen with a recorded voice.

## Levels

| Level | Place | What you fine |
| --- | --- | --- |
| 1 | City street with a zebra crossing | Red-light running, scooter riders without a helmet, littering |
| 2 | Checkpoint, front view | Phone use, no seatbelt, no helmet, red-light running, and blocking an ambulance |
| 3 | Highway | Speeding (limits: car 80, bike 60, truck 40 km/h), phone use, no seatbelt, no helmet, and blocking an ambulance or a fire engine |

**Emergency vehicles (Levels 2 and 3).** When a siren sounds, tap **Clear for ambulance** (or **Clear for fire engine**). Drivers ahead move to the side lane. Anyone who still blocks the way can be fined. If you do not press the button, nobody moves and the vehicle arrives late.

**Highway speed signs.** Every vehicle in Level 3 carries a round speed sign. It turns red when the vehicle is over the limit for its type.

## Scoring

- Correct fine: **+100 × combo**. The combo multiplier grows with each correct fine in a row, up to **×3**.
- Wrong fine: **−50**. Missed rule-breaker: **−25**.
- Emergency vehicle cleared on time: **+200**. Late: **−100**. Fining the emergency vehicle itself: **−150**.
- Stars: 1 star for finishing, 2 stars at 50% accuracy, 3 stars at 75% accuracy.

## Daily play

- A new shift starts every day at **00:00 UTC**. Shift #1 was 1 December 2026.
- **Daily leaderboard:** the top wardens of the day, shown on the result card.
- **Streak:** play on consecutive days to keep it growing.
- **Personal best** is saved for each player.
- Your first run of the day sets your streak. Later runs count only when they beat your score of the day.
- The result card has a **Copy result** button, so you can share your score in the comments.
- **Fresh content every shift:** the traffic is generated at random on every run, so each shift is a new set of rule-breakers to spot.

## Reddit features

- **Interactive post** built with Devvit Web: a compact feed card with a live road, which expands into the full game.
- **Snoovatars** are fetched through the Reddit API and used for drivers and scooter riders. Other players' avatars are cached for the day, so each name costs at most one API call a day.
- **Redis** (provided by Devvit) stores the daily leaderboard, streaks and personal bests.
- **Server-side score checks:** every score is validated on the server, and a result that the game cannot produce is rejected.
- **New daily post:** a moderator can create the day's post from the subreddit menu item "devvit-road: new daily post". The app also creates a post when it is installed.

## Built with

- Devvit Web (`@devvit/web`), TypeScript and esbuild
- HTML canvas, with no game engine. The static city is drawn once and cached, and only the moving traffic is redrawn each frame.
- Web Audio API for music and cheer voices
- Node.js server with Redis
- Unit tests with the Node.js test runner and an in-memory Redis
- Biome for lint and format, and GitHub Actions for CI

## Project layout

```
devvit.json            App config: entry points, menu item, install trigger
public/                Feed card, game page, sprites, fonts and sounds
src/client/            Game engine, levels, Snoovatar and sound code
src/server/            API routes, score checks and Redis storage
src/shared/            Types shared by client and server
```

## Run it yourself

You need Node.js 24 or newer and a Reddit developer account.

```
npm install
npm run test        # type check, lint, unit tests and build
npm run playtest    # upload a test build to your test subreddit
```

## Team

- **Sandeepan:** server, Redis storage, score validation and testing.
- **Gargi:** road views, level design, rules, onboarding and the cheer voices.

Each feature went into the game only after both of us were convinced it worked, and each rule change was tested by the other person before it went in.

## Credits

- Cheer font: Bungee, under the SIL Open Font License (see `public/fonts/OFL.txt`).
- Cheer voices were recorded by Gargi.
- Background music was generated with ElevenLabs.
- Snoo and the Reddit Snoovatar are Reddit's. The game loads each player's own Snoovatar through the Reddit API and does not redraw them.
