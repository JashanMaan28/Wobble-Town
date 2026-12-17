# Wobble Town

A blocky town to walk around with friends, with ten minigames: Wobble Brawl, Wobble Kart, Wobble
Strike, Wobbly Soccer, Prop Hunt, Paint & Seek, Wobble Bluff, Wobbly Smash, Wobble Wings and Wobble
Beds. It runs in a browser on desktops, Chromebooks and phones.

The client is Vite + TypeScript + React + three.js. The server is one Cloudflare Worker with one
Durable Object and a D1 database, sized for Cloudflare's free plan. Matches run peer-to-peer between
the players' browsers.

- [`ARCHITECTURE.md`](ARCHITECTURE.md): how it is put together and why.
- [`src/client/games/README.md`](src/client/games/README.md): how to write a minigame.
- [`src/client/engine/README.md`](src/client/engine/README.md): the engine's API.
- [`src/client/styles/kit.css`](src/client/styles/kit.css): the look every screen and HUD is built from.

## Festival Dash

Walk to the arch on the northeast edge of the plaza. Press `E` or tap **Race** to start a ten-gate footrace. Follow the orange hoops and tap jump as you land while running to chain longer hops. Press `R` to retry or `X` to quit. Your best time and splits are saved in this browser, not on your account.

## Wobble RNG

The Lucky Shrine sits in the plaza's north-west garden. Press `E` at the crystal to open the roll bar, then roll
with **Roll** or `R` (or turn on **Auto**). Every roll is made on the server. There are 59 auras, from Fizz (1 in 2) to the
Impossible ones (1 in a billion and up). Inside the shrine's grounds everyone's aura shows; elsewhere in town only Rare
and rarer ones do. The shrine's weather changes every five minutes, and some auras only come in their weather. Potions
cost Wobux, and charms are made from auras. Very rarely a roll drops a cosmetic: one of 32 that are never sold, or now
and then a cheaper shop item. Guests roll for fun and keep nothing. Rare and rarer rolls get a cutscene that grows
with the tier (`src/client/ui/rng/RngCut.tsx`, timing in `src/client/state/rngcut.ts`), and every roll gets a silly
line (`src/client/ui/rng/quips.ts`). `/auras.html` (dev server only) shows every aura's effect: `?tier=impossible`,
`?ids=zeropoint,halcyon`, `&day=1`, `&view=back`. Preview the collection and weather requirements in the shrine's
Drops tab, or open `/lineup.html?cat=back&rng=1&view=back` on the dev server. Model briefs are in `ideas.md`.

## Supporters

Players can back the game for supporter ranks: VIP ($3), VIP+ ($5), MVP ($10), all kept for good, or MVP+
($5 a month). Everything goes toward the New Server Fund, whose goal ($100 to start; admins change it in the panel) shows as a hologram over the Community
Center, on a banner beside its steps and in the Supporters screen (pause menu, or `/support` in chat). The perks: a
name-tag badge and a glow in the player list, glow colours, fireworks (`/fw`), a join message, the Wall of Thanks,
supporter games (an admin can lock any game to a rank; every game starts open to everyone) and
Wobble Premium, a floating lounge reached by the gold portal left of the Community Center's steps, with a huge present
to open once a day for an avatar item. Any rank also unlocks the Wobble Pass supporter track, doubles the daily login
reward and adds 25% to Wobble Pass XP. Nothing a supporter gets is ever casino Gold Chips or luck. Donations are cash, in
person: a player makes a support ticket for a rank (for themselves or a friend) and picks one of the times you're free.
In the admin panel's Supporters tab, add the times and places you're free, then mark each ticket paid once you have the
cash: that gives the rank and moves the fund. The same tab sets which games are locked to which rank, and the fund's
goal (its Server goal card is first in the tab, and also in the Events tab).

## Gold Chips and jobs

The casino plays for Gold Chips (`GC 12.50`; stored in cents as `casino.credits`), not Wobux. Chips are only earned:
work a shift from the Job Board on the path east of the spawn pad (Street Sweeper, Plaza Gardener or Wobble Post
Courier; you carry a broom, a watering can or a parcel, and walk to each glowing beam in turn, up to 12 paid shifts a day), or claim them on the Wobble Pass free track.
Wobux can never be turned into chips, so nothing bought with real money can be bet. Penny cashes chips out at
10 GC = 1 Wobux, up to 50 Wobux a day. Credits from before Gold Chips were refunded to Wobux once
(`src/server/casino.ts`, the `chips` migration). The World runs each shift and checks every stop against where it last
saw the player, and how soon they got there (`src/server/world.ts` `job()`, stops in `src/shared/jobs.ts`).

## Wobble Pass

A 50-level pass that runs four weeks a season (`src/shared/pass.ts`). XP comes from playing (30 a match, 40 a win),
daily challenges (100), the daily login (100) and job shifts (60 to 90); 500 XP a level. The free track pays Wobux,
Gold Chips and five avatar items; the supporter track pays more Wobux and ten exclusive items, and opens for any
supporter rank, levels already reached included. Supporters also get +25% XP. Open it from the HUD's pass button or
the phone's Pass app.

## The showdown

Three games are worth Wobux each leaderboard season: 3 days, from 00:00 UTC (one started on 2026-12-17). The top five
on each one's season board win
500, 300, 200, 100 and 50 Wobux, and everyone else who played wins 5. Winners hear about it when they next log in.
Leaderboards only show live games, and daily challenges only ask for wins in games that have wins.

## Admin events and Wobux rain

The two owner accounts (WobbleBloxOwner and the_goat_jashan, `BUILT_IN_ADMINS` in `src/server/admins.ts`) are admin as
soon as they log in, once their usernames are approved, and get an Admin app on the phone. The admin panel's Events
tab writes town events (title, description, start and end) that the hologram over the Community Center shows in turn
with the fund, with a countdown; with no events it just shows the fund. The same tab pays everyone online some Wobux,
or starts a Wobux rain: pick the total and how long, and coins fall all over town (the plaza paths, the ring road's
sidewalk, in front of the landmarks), with some around each player, for them to grab.
Coins nobody grabs fade, so a rain never pays more than its total.

## Controls

Rebind any key, mouse buttons included, in Settings → Keys. Every hint on screen shows your keys.

## Run it

You need Node.js 20 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:5173. One command runs the client and the server together, with a local
database. Open a second window (a private one works well) to play against yourself.

- `http://localhost:5173/?touch` forces the touch controls on.
- `http://localhost:5173/?autoplay` skips the main menu.
- `http://localhost:5173/e2e/harness/unit-lab.html` is the Wobble Defense **Unit Lab**: place any unit, level it,
  spawn and clear any enemy (or a real Infinite wave), and read a live damage-a-second meter. Add
  `?world=neon&unit=sigma&enemy=golem` to preselect. `anim-viewer.html?unit=<id>` plays one unit's clips;
  `enemy-viewer.html` lines up every enemy's model walking (`?enemy=<id>,<id>` for some, `?boxes=1` for the old boxes).
  `thumbnail.html` is the fight on Wobble Defense's game card; `node scripts/defense-thumbnail.mjs` saves it as
  `public/art/defense.webp` (`?orbit=1` to move the camera).
- The local admin password is in `.dev.vars` (`ADMIN_PASSWORD=...`); type `/admin` in chat.

## Check it

| Command | What it does |
|---|---|
| `npm run typecheck` | TypeScript, client and server |
| `npm test` | Unit tests (in Node) and server tests (in the Workers runtime) |
| `npm run e2e` | Browser tests against the real dev server, in the installed Edge. The whole suite takes about an hour; run one file with `npx playwright test e2e/kart.spec.ts` |
| `npm run build` | The production build into `dist/` |

Browser tests allow one retry, because matches against bots that move at random are not perfectly
repeatable. A test that needed its retry is listed as "flaky" at the end of the run.

The browser tests were last run in full before the second UI redesign (glossy kit, icons in place
of emoji). Tests of the menus (`e2e/ui.spec.ts`, `e2e/ui2.spec.ts`) still look for some of the old
wording and will fail until they are updated; the PLAY button's idle animation also needs
`click({ force: true })` in a test. The games' own tests drive matches through `window.__wt`.

## Branches and releases

`development` is where all work goes, and it is the default branch: push to it, or open pull requests
into it. `main` is what's live. It is protected: changes reach it only through a pull request that
passes CI, and merging deploys.

Every Friday at 16:00 UTC, the Weekly release workflow (`.github/workflows/weekly-release.yml`) opens a
"Weekly update" pull request from `development` into `main` that lists what changed. Merge it with
**Create a merge commit**, not squash. To release early, run that workflow from the Actions tab. If a
fix goes straight into `main`, merge `main` back into `development` afterwards.

## Deploy it

The game is the Worker `wobble-town-server` on the Beaurossyan7 Cloudflare account
(https://wobble-town-server.beaurossyan7.workers.dev), the same Worker the old game ran on, so it
keeps its address, its secrets and its Durable Object storage. `wrangler.jsonc` names the account,
the Worker and the D1 database.

**From GitHub (Workers Builds).** In the Cloudflare dashboard, open the Worker, then Settings →
Builds → Connect, pick this repository and the `main` branch, and use:

| Setting | Value |
|---|---|
| Root directory | `/` (the repository root) |
| Build command | `npm run build` |
| Deploy command | `npx wrangler deploy` |

Every push to `main` then builds and deploys. `npm run build` writes the Worker's config next to
the build in `dist/`, and `wrangler deploy` picks that up.

**From this computer.**

```bash
npx wrangler login
npm run deploy
```

The database tables are created by the server the first time it needs them; there is no migration
step. A deploy restarts the Durable Object, so everyone online reconnects (a few seconds) and any
match that is going ends. The new version can take a few minutes to reach the Durable Object.

Secrets are optional. Set one with `npx wrangler secret put NAME` (or in the dashboard under
Settings → Variables and Secrets). `ADMIN_PASSWORD` is already set on this Worker from the old game.

| Secret | What it turns on |
|---|---|
| `ADMIN_PASSWORD` | The admin panel (`/admin` in chat) |
| `ADMIN_USERS` | Usernames, split by commas, that are admin as soon as they log in, with no password to type (even while their username waits for review). Set it as a secret, like `ADMIN_PASSWORD`: a plain variable set in the dashboard is wiped by the next deploy, since it isn't in `wrangler.jsonc`. The Worker's logs say which names it read when it starts |
| `TURN_KEY_ID`, `TURN_KEY_API_TOKEN` | A Cloudflare Realtime TURN key, so players on strict networks still connect directly. Without it those players' match traffic goes through the server, which costs free-plan budget. The key can belong to a different Cloudflare account than the Worker; TURN usage is then counted and billed on that account |
| `CF_ACCOUNT_ID`, `CF_ANALYTICS_TOKEN` | A monthly limit on TURN. Cloudflare bills TURN past 1,000 GB a month and has no switch to stop there, so with the account ID and an API token that has "Account Analytics: Read", the server reads this month's usage and switches TURN off at the limit until the next month. Both must be for the account that owns the TURN key. `TURN_MONTHLY_GB_LIMIT` changes the limit (default 950). If the usage can't be read, TURN stays off |
| `GOOGLE_CLIENT_ID` | Password recovery through Google sign-in |

`/api/status` on the deployed address shows who is online, which rooms exist, and this month's TURN
usage against the limit (`turn` is `null` until both the TURN key and the limit's secrets are set
and the usage has been read once).

The admin panel's **Analytics** tab shows players online now and over the last 24 hours, players,
matches and new accounts day by day, matches per game, today's free-plan budget, TURN (which secrets
are missing, the month's usage, the last error) and account numbers. The server counts these itself
(`src/server/daily.ts`, kept in the World's storage for 35 days) and reads the accounts from D1;
counting started with that version, so earlier days are empty.

## Free-plan budget

Cloudflare bills incoming WebSocket messages (20 messages count as 1 request, 100,000 requests a
day). The design keeps those rare:

- The client is served as static assets, which are free.
- In town a player sends about 4 batched movement messages a second, and only while moving.
- Matches don't go through the server at all, unless two players' networks can't connect directly.
- Wobble RNG's auto-roll asks for three rolls per message, and the server saves an account's rolls to D1 at most every
  five minutes (a drop, a purchase or an Epic-or-rarer roll is saved at once; putting an aura on isn't a write of its own).

If the daily limit is ever reached, the server refuses messages until 00:00 UTC and the game shows
"reconnecting".

## Accounts from the old game

The old game kept accounts in its Durable Object's storage. They were copied into D1 with
[`scripts/import-old-accounts.mjs`](scripts/import-old-accounts.mjs) from a snapshot taken on
2026-11-19 at 23:39 UTC: 39 accounts (same usernames and passwords), their stats and leaderboards,
friend lists, and the 52 logins that were still valid. A browser that was logged in to the old game
on this address stays logged in. Sign-ups and stats on the old game after the snapshot are not in D1.

To copy a newer snapshot before the switch: deploy the old server (`server/` in commit `8f037af`)
with a temporary, password-protected route that returns `ctx.storage.list({ prefix: 'acct:' })` and
`{ prefix: 'tok:' }`, save its answer, remove the route, then run
`node scripts/import-old-accounts.mjs snapshot.json import.sql` and
`npx wrangler d1 execute wobble-town --remote --file import.sql`. Every row is INSERT OR REPLACE, so
running it again only brings accounts up to date. The snapshot and the SQL hold password hashes:
keep them out of the repository.

## The old version

Before this rewrite the game was single HTML files assembled by patch scripts (Wobble Town plus
standalone Soccer, Volleyball, Rooftops, Clash, World 3D, Smash and the Wobbly Hub), with its own
server. All of that is still in git history: see the `main` branch before the rewrite was merged
(commit `8f037af`). Comments in the code that mention `build/...` files or `wobble-town.html` refer
to that version.

## Credits

- Icons: [Phosphor Icons](https://phosphoricons.com) (MIT licence), the "fill" set, in `src/client/icons`.
- Typefaces: Fredoka and Lilita One (SIL Open Font Licence), served with the game from `@fontsource`.
- Card pictures in `public/art` and the reference pictures in `art/` were generated with ChatGPT for this game.
- 3D: [three.js](https://threejs.org) (MIT licence).
