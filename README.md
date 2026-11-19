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

## Deploy it

You need a Cloudflare account (the free plan is enough).

```bash
npx wrangler login
npm run deploy
```

`npm run deploy` builds and uploads the Worker, the Durable Object and the static client under the
name in `wrangler.jsonc` (`wobble-town`). The database tables are created by the server the first
time it needs them; there is no migration step.

Secrets are optional. Set one with `npx wrangler secret put NAME`:

| Secret | What it turns on |
|---|---|
| `ADMIN_PASSWORD` | The admin panel (`/admin` in chat) |
| `TURN_KEY_ID`, `TURN_KEY_API_TOKEN` | A Cloudflare Realtime TURN key, so players on strict networks still connect directly. Without it those players' match traffic goes through the server, which costs free-plan budget |
| `CF_ACCOUNT_ID`, `CF_ANALYTICS_TOKEN` | A monthly limit on TURN. Cloudflare bills TURN past 1,000 GB a month and has no switch to stop there, so with the account ID and an API token that has "Account Analytics: Read", the server reads this month's usage and switches TURN off at the limit until the next month. `TURN_MONTHLY_GB_LIMIT` changes the limit (default 950). If the usage can't be read, TURN stays off |
| `GOOGLE_CLIENT_ID` | Password recovery through Google sign-in |

`/api/status` on the deployed address shows who is online, which rooms exist, and this month's TURN usage against the limit.

## Free-plan budget

Cloudflare bills incoming WebSocket messages (20 messages count as 1 request, 100,000 requests a
day). The design keeps those rare:

- The client is served as static assets, which are free.
- In town a player sends about 4 batched movement messages a second, and only while moving.
- Matches don't go through the server at all, unless two players' networks can't connect directly.

If the daily limit is ever reached, the server refuses messages until 00:00 UTC and the game shows
"reconnecting".

## Credits

- Icons: [Phosphor Icons](https://phosphoricons.com) (MIT licence), the "fill" set, in `src/client/icons`.
- Typefaces: Fredoka and Lilita One (SIL Open Font Licence), served with the game from `@fontsource`.
- Card pictures in `public/art` and the reference pictures in `art/` were generated with ChatGPT for this game.
- 3D: [three.js](https://threejs.org) (MIT licence).
