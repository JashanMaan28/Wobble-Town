# Wobble Town 2: architecture

A clean rewrite of Wobble Town. The old game was one 2.8 MB HTML file assembled by Python patch
scripts, with its own server; it is in git history (the `main` branch before the rewrite) and was
the reference for behaviour and content. Comments here that mention `build/...` files or
`wobble-town.html` refer to it.

## Goals

- **Free plan:** runs on Cloudflare's free plan for a group of friends or a class (up to about 40 online).
- **Smooth play:** matches run peer-to-peer, so they don't lag through a server or use its daily budget.
- **Weak devices:** Chromebooks and phones are first-class: quality tiers, touch controls, small first load.
- **Easy to extend:** a minigame is one folder that implements one interface.

## Layout

```
  src/shared/    protocol, binary frames, game table, API types, word filter. No DOM, no Workers APIs.
  src/server/    Cloudflare Worker + the World Durable Object + accounts on D1.
  src/client/
    net/         WebSocket connection, rooms, parties, accounts, the WebRTC mesh. No React, no three.js.
    engine/      renderer, loop, scenes, input (keyboard, mouse, touch), sound, quality, avatars, characters.
    town/        the town scene: world, seats, day and night, remote players,
                 vehicles/ (cars, passengers, the plane), tv/ (Wobble TV at the Jelly Bar) and
                 community.ts (the Community Center, in the middle of the shop row; the UI passes in what its boards open).
    games/       the minigame framework and one folder per minigame (each is its own lazy chunk).
    state/       zustand vanilla stores: the only thing the engine/net and the UI share.
    styles/      kit.css: the one look (tokens and .wk-* classes) every screen and HUD is built from.
    ui/          React: main menu (with What's New), pause screen, chat, lobbies, HUD, settings, the locker,
                 the Community Center screen, Wobux.
  e2e/           Playwright smoke tests.
```

### Dependency rules

- `shared` imports nothing outside `shared`.
- `server` imports `shared` only.
- `net` imports `shared` only. `engine` imports `shared` and `net/types.ts`. `town` and `games` import `engine`, `net/types.ts`, `state`, `shared`.
- `ui` imports `state`, `net/types.ts` and the small command APIs the engine exports. It never reaches into scene internals.
- `engine`, `town`, `net` and game logic never import React. They publish what the UI needs into `state/` stores (`createStore` from `zustand/vanilla`); React reads them with `useStore`.

## Server

One Worker (`src/server/index.ts`):

- **Static client:** served by Workers Static Assets. Those requests are free and never reach the script.
- **`/api/*`:** accounts over HTTP, straight to D1 (`src/shared/api.ts` has the types).
- **`/ws`:** upgrades into the one `World` Durable Object.

`World` uses the WebSocket Hibernation API and holds presence, chat, parties, rooms and admin. It
never sees players' match gameplay. It does run the casino's own games: the table dealers and the Wobble
Arena's CPU soccer.

### The Community Center and Wobux

Both live in D1 (`src/server/community.ts`). Players read the boards and vote over HTTP
(`/api/board`, `/api/suggest`, `/api/vote`). An idea waits in the suggestion box (`pending`) until an
admin approves it onto the vote board (`open`). Admins act through the World's admin connection
(`board`, `sok`, `sno`, `adpost`, `addel`), so the password check stays in one place. Wobux are a
balance in the `wallet` table, shown in every account view; `save` can't change them.

### Username review (a stopgap)

New usernames wait for an admin (`src/server/names.ts`, table `name_review`). Signing up needs the community
rules ticked (`src/shared/rules.ts` has their wording, shared by the form and the server). Until approved, the
World shows the player as a Wobbler and a number, and the account stays off the leaderboards, the suggestion box
and friend requests. Admins approve or reject in the panel's Names tab (`names`, `nok`, `nno`); a rejected
account is logged out for good and can't log in, and "reject and ban" also bans the device it played on (`Ban.vk`).
Accounts from before review started count as approved, unless the name filter catches their username: then they're
queued when they join (or by the tab's "Scan all usernames"). An admin can also change any username (`urename`: every
table keyed by `lu` moves, the old name stays taken) or rename a player from Manage; both lock the display name
(`name_lock`), so the player can't change it back until an admin unlocks it (`unlock`). The name filter
(`src/shared/filter.ts`, `nameIsBad`) checks names for roots in several spellings to see through dodges. Set the
`NAME_REVIEW` variable to `off` to approve new usernames at once again.

### Daily challenges

Players earn Wobux from three challenges a day (`src/shared/challenges.ts` has the rules, the same set for
everyone, rotating through the games). Progress comes from the stats reports matches already send, plus
`p_<game>`, which the game runner reports once you've played a match for a minute. The `stat` request passes
what it accepted to `src/server/challenges.ts`, which keeps today's progress (`challenge_days`) and the streak
(`streaks`) and pays a finished challenge in the same transaction, guarded so it pays only once. 50 Wobux a
challenge, +10 for each day of streak (up to 100), +50 for all three, +150 every 7th day in a row.

### The Wobble Casino and its credits

The casino (`src/client/town/casino/`, the machine screens in `src/client/ui/casino/`, the tables in
`src/client/games/{blackjack,poker,roulette,cards}` on the shared `casinokit`) plays for credits,
never for Wobux directly. Penny the cashier swaps whole Wobux for credits and back (1 for 1); credits
are kept in cents, so a bet can be 0.01. The server keeps them (`casino` table, `src/server/casino.ts`,
reached over `/api/cz*`; the rules are in `src/shared/casino/`): it rolls every slot spin and Plinko
ball itself. The table games are dealt by the server too: each game's dealer (`casinokit/host.ts`)
runs inside the World (`src/server/tables.ts`) with crypto randomness. Sitting down moves all your
credits onto the table; the World seats you with exactly that (never what a browser says), moves it with
every hand, keeps it in D1 every 15 s, and pays it back when you leave, never more than you sat down
with plus what's left of a daily cap on table winnings. No browser deals, sees others' cards, or
reports a stack. Every change is one guarded UPDATE or a batch, so nothing is spent twice. You need an
account to play; Bluff plays for nothing, so anyone can.

### The Wobble Arena: betting on CPU soccer

The casino's betting room is an annex off the hall's east wall (`ARENA` in `src/client/town/casino/layout.ts`,
built in `build.ts`). One big screen shows Wobbly Soccer between two hard CPUs, first to 3, and everyone in the
room watches the same match. The server runs it (`src/server/arena.ts`, inside the World like the tables), so no
browser decides a result. The rules are in `src/shared/arena.ts`.

- **The loop.** Betting is open for 20 s before each match, then kickoff, then 8 s of result, then the next match.
  The fighters get invented names and are announced with the betting. Bets are live only: there's no lobby, no
  solo play, and no betting on a match you can't watch. Bets lock at kickoff.
- **Sides.** At kickoff a crypto coin flip decides which fighter plays blue, and a crypto seed starts the sim. Hard
  bots on the standard field win more often as blue. Because sides are drawn after the bets lock, each fighter
  still wins exactly half the time.
- **The stream.** The World steps Wobbly Soccer's own pure sim (`client/games/soccer/sim.ts`) on a 50 ms timer.
  It sends the room the same spectator frames (`net.ts` `encodeFrame`, base64 inside JSON) and reliable events
  that a soccer watcher gets over the mesh. The client draws them with a watching `SoccerGame` (`me = null`) onto
  the screen's canvas (`town/casino/arenaScreen.ts`, fetched when the screen is first seen).
- **Who's in the room.** The client sends `arena in` / `out` as you cross the room's walls (`state/arena.ts`).
  The match only runs while someone in the room isn't away, or while a match with bets on it is still being
  played out. That keeps the object-hours down.
- **The money.** Each bet is one D1 batch (`arena_bet` table): credits down and the bet written, cross-checked
  like the cashier's swaps. You can back one fighter per match and raise your bet before kickoff, from CR 0.01
  up to CR 10,000 a match. A winner gets the stake plus the stake again less a 5% rake on the winnings, and the
  winnings count towards the daily table cap. A match that runs too long is called off and every bet comes back.
  If the World restarts mid-match, the open bets come back the next time the arena starts, or on that player's
  next casino read once they're 15 minutes old.

### Stats only grow as fast as real play

Wins, knockouts, minutes and matches played are reported by the browser (`ctx.stats`), and they feed the
leaderboards and the daily challenges that pay Wobux. So the server only believes them as fast as
it saw you play: the World banks each logged-in player's time in a game (a running match, or a game
played alone) into per-stat budgets (`stat_caps`, `src/server/statcaps.ts`, rates in
`src/shared/playcap.ts`), and a `stat` report only takes what the budget allows. A report from
someone who never played counts for nothing. A budget banks at most about an hour of play.

### Analytics

The admin panel's Analytics tab gets everything in one `stats` reply. The World counts each UTC day
in its own storage (`src/server/daily.ts`, 35 days kept) and keeps all-time totals alongside.
Different players, visits, returning players and time played come from the `visitors` table in D1
(`src/server/visits.ts`), one row per device key. A visit starts when someone connects who wasn't
connected in the last 30 minutes. The Worker passes each visitor's country to the World in the
`X-WT-Country` header.
Time is also split by place (`DayStats.where`): town, a game's lobby, a match, or watching one. The
World banks a player's time whenever rooms change (`reindex`), their zone changes, or they leave.

### Admin powers

Type `/admin` in chat and log in with the password; the panel opens on **Powers**. The switches an admin
flips for themselves (fly, noclip, god mode, speed, jump, gravity, size, game speed, the free camera, hide
the HUD, collision boxes) live in `client/state/powers.ts`; the town reads them every step, the engine has
`timeScale` and `freecam`, and `ui/admin/powers.ts` holds the glue and the admin keys (` panel, F fly,
N noclip, T teleport to the mouse, F2 free camera, F4 HUD). Powers over other players go through the World
(`wobux`, `freeze`, `launch`, `slay`, `bringall`, `whisper`, `time`, `world`, `boom`, `vanish`,
`badge`, `endroom`, `closeroom`), which sends the player an `afx` message (or everyone a `pflag`).
The clock and the world event are kept in storage so people who join later get them. A minigame offers its
own cheats with `Match.cheats()` (see `games/README.md`).

### Why it's shaped this way (free-plan budget)

- Incoming WebSocket messages are what's billed (20 messages = 1 request, 100,000 requests a day).
  Outgoing messages are free. So the client sends rarely and in batches; the server may send often.
- **Town movement:** a client samples its position every 83 ms and sends the samples together every
  250 ms, only while moving, plus one final "at rest" frame. The server doesn't parse them. It keeps
  each player's newest payload and sends every town player one combined binary frame every 100 ms.
- **Matches:** peer-to-peer. The server relays connection setup (`sig`) and, only for pairs that
  can't connect directly, their game messages (`rel`).
- **One Durable Object:** the free plan gives about 28 object-hours a day, so there is one object
  that sleeps when nobody is sending. The casino dealers' clock (every 250 ms) only runs while
  someone is seated at a table, and a seated player's credits are written to D1 at most every 15 s.
  The Wobble Arena's 50 ms clock only runs while someone (not away) is in the betting room, or while
  a match with bets on it is being played out. Its frames are outgoing messages, so they're free.

### Rooms

A room is a lobby that becomes a match. `host` leads the lobby (settings, start). `sim` simulates
the match (bots, rounds, score): at start the server picks the member with the strongest device
(`tier`), keeping the host on ties, and picks again if the sim leaves. Everyone in a room (members,
waiting, watchers) is in its mesh.

## Match transport: the mesh

`net/mesh` connects every player in a room to every other with WebRTC data channels: one reliable
and ordered, one unreliable and unordered. The player with the larger id makes the offer. If a pair
isn't connected a few seconds after signaling started, that link falls back to `rel` through the
server. Game code only sees `mesh.send(data, { to, reliable })` and `mesh.on('message', ...)`.

## Engine

- **Loop:** fixed 60 Hz simulation step with an accumulator, render every animation frame with the
  leftover fraction passed for interpolation. Simulation never depends on frame rate.
- **Scenes:** the engine runs one active `Scene` (`enter`, `exit`, `fixedUpdate(dt)`, `update(dt, alpha)`,
  owning a `THREE.Scene` and camera). The town is one scene; a minigame brings its own, or plays inside the town.
- **Input:** game code reads actions (`move` axis, `look` delta, `jump`, `use`, `sprint`, ...), never raw
  keys. Keyboard + mouse and touch (virtual stick, look-drag, buttons) both feed the same actions.
- **Quality:** tiers `low | medium | high` set pixel-ratio cap, shadows, bloom, draw distance and bot
  count. Auto-detect on first run, adapt down on low frame rates, and let the player override.
- **Characters:** the blocky avatar builder and humanoid controller are reusable. A character is added
  to a parent the caller passes in, never to a global scene.

## Minigames

`games/types.ts` defines the interface. A game exports a definition (id, name, lobby settings) and a
lazy `load()` that returns `create(ctx) => Match`. The context gives it the engine, the room, the
mesh (or none when playing alone against bots), the roster, the seed, and `isSim()`. A match is
written once and works alone, online as sim, online as a player, and as a watcher.

## Conventions

- TypeScript strict. No `any` in exported signatures. 4-space indentation.
- Comments say what a thing is for in plain words, as in the old code. No banner comments.
- Tests sit next to the code as `*.test.ts` (vitest). Server tests run in the Workers runtime.
- Numbers that the old game tuned by hand (walk speed, jump, gravity, damage) are carried over unchanged.
