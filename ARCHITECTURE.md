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
never sees match gameplay.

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

### Supporters and the New Server Fund

Supporter ranks come from what an account has given in all (`src/shared/support.ts`): VIP from $3, VIP+
from $5, MVP from $10, kept for good. MVP+ is $5 a month (30 days for each payment, stacked) and shows
above every other rank while it lasts; those payments count toward the permanent rank too. Ranks are for show only:
a badge on the name tag and in chat, glow colours, fireworks (`/fw`, a wait between launches that shortens with rank),
a join message and a place on the Wall of Thanks. They never give Wobux, credits, luck or anything that turns into
them, because the casino swaps Wobux for credits and selling those would be gambling for money.

D1 holds it (`src/server/support.ts`): `supporters` (each account's total, Star end, gifts, glow, join message),
`support_log` (every payment, one row each; `ref` is unique) and `fund` (the goal and what's been raised since it
last started). Payment is cash, in person (the game is played at one school): there is no online payment. A player
makes a ticket (`support_ticket`, over HTTP: `/api/supTicket`, `/api/supTicketSet` to change its time or cancel it)
for a rank or months of MVP+, for themselves or a friend, and must pick one of the times an admin said they're
free (players always come to the admin; there's no "some other time") (`support_slot`: a day, a time range and a place, typed in school time, with `end_at` worked out in the admin's
browser so past times drop off). A permanent rank's ticket asks for what's still to go to it from the person's total.
In the panel's Supporters tab (`sup` with `k: tdone | tno | slotadd | slotdel | add | undo | goal | list`) the admin
marks a ticket paid once the cash is in hand, which records it with `ticket:<id>` as `ref` (so it never counts twice);
taking that record back puts the ticket back in the waiting list. Cash without a ticket can be recorded by hand
(`add`). The ticket's maker hears when it's paid or cancelled (`sup.tk`). Recording one updates the fund and the account in
one batch, gives the player their tag at once (`psup` to everyone), sends them a thank-you (`sup.thx`), tells the town
(`supev`, never with an amount) and moves the fund (`fund`, with `ms` when it passes 25, 50, 75 or 100%). A gift
counts for the person it's for; the giver's name shows unless they chose to be a kind stranger. A username still
waiting for review is never shown. The Supporters screen reads the wall over HTTP (`/api/support`). In town the fund
has a banner beside the Community Center's steps (`src/client/town/fundBanner.ts`) and a hologram over the Community Center's dome
(`src/client/town/fundHolo.ts`).

Supporter games: `support_lock` holds a rank level (1 VIP to 4 MVP+) for each locked game, seeded from
`DEFAULT_LOCKS` (nothing now; Wobble Wilds and Wobble Defense started out locked and a one-time `openlocks` step in
`SUPPORT_SCHEMA` opened them, leaving admins free to lock them again). The world sends them on hello and whenever an admin changes
one (`glock`; `sup` with `k: lock`), and `roomJoin` turns away anyone below the game's rank (admins aside) with a
`rerr` that says what it needs. Solo games run in the browser, so `GameRunner.playSolo` checks the same locks; the
game list shows a rank badge and the lobby a lock screen pointing at the Supporters screen.

Wobble Premium (`src/client/town/premium.ts`, models in `art/sculta/premium.sculta`) is a lounge floating high over
the airfield, reached by a gold portal left of the Community Center's steps. The portal checks the rank in the
browser (it's only a place to stand); the daily present is the server's: `/api/supGift` shows whether today's is
ready and, with `open`, opens it (`openPresent`): VIP and up only, once a day (`sup_gift`: the day, the streak
of days in a row, the total), and it gives a random findable avatar item the account doesn't own (`owned`), never
Wobux. The claim and the item go in one batch, and the item only lands if that day's claim was the one written.

### Daily challenges

Players earn Wobux from three challenges a day (`src/shared/challenges.ts` has the rules, the same set for
everyone, rotating through the games). Progress comes from the stats reports matches already send, plus
`p_<game>`, which the game runner reports once you've played a match for a minute. The `stat` request passes
what it accepted to `src/server/challenges.ts`, which keeps today's progress (`challenge_days`) and the streak
(`streaks`) and pays a finished challenge in the same transaction, guarded so it pays only once. 50 Wobux a
challenge, +10 for each day of streak (up to 100), +50 for all three, +150 every 7th day in a row.
`challengesFor(day, skip)` only picks live games (`CHALLENGE_GAMES`), asks for wins only in games that have them
(`hasWins`), and skips games locked to a supporter rank; the server rebuilds a day's set when it reads it.

### The showdown

Each leaderboard season (`LB_SEASON_DAYS`, 3 days from 00:00 UTC, numbered by `lbSeasonOf`) three games are picked
and kept in `lb_weeks` (`src/shared/weekly.ts`, `src/server/weekly.ts`; the table names are from when it ran weekly).
Season numbers count days, so they come after every old week number: the week running at the switch settled on the
next read. The `stat` request adds to `lb_week_score` as it goes. The first read after the season ends
settles it in one batch, guarded by a tag in `lb_prize` so it pays once: 500/300/200/100/50 Wobux to each board's top
five and 5 to everyone else who played. `/api/lbweek` reads the boards and `/api/lbprizes` tells a winner what they
won (at login, at rollover and when the boards open). `LB_KEYS` only lists live games.

### The Wobble Pass

`src/shared/pass.ts` has the seasons (28 days from 2026-12-14), the 50 levels (500 XP each), the XP for each thing and
both tracks' rewards; `src/server/pass.ts` keeps XP (`pass`) and claims (`pass_claim`). `addXp` adds 25% for
supporters and caps at level 50. XP comes from the `stat` request (`xpForStats` on what it accepted, plus 100 per
challenge finished, returned as `px`), the daily login reward and a paid job shift. `/api/pass` reads the pass or
claims one level or everything ready, in one batch where each payout is guarded by its own claim id, so a double
click never pays twice. An item already owned pays Wobux instead. The supporter track needs a rank now, and opens every
level already reached. Supporters' daily login reward is doubled (`SUPPORTER_DAILY_X`, `rewardState(…, x)`).

### Jobs

`src/shared/jobs.ts` has the three jobs, their stops (litter spots, the plaza planters, named addresses) and the Job
Board's spot. The World runs a shift (`World.job`): `start` picks the stops, `hit` counts the next one only when the
player's last move puts them within the stop's radius and enough time has passed to walk there
(`JOB_TOP_SPEED`). The last stop pays through `payShift` (`src/server/jobs.ts`): the day's count in `job_day` (12 paid
shifts), then chips with `addChips` and pass XP, all keyed by the lowercase username (`p.acct` is the name as typed;
the first release paid under that, and the one-time `jobcase` step in `JOB_SCHEMA` moved it onto the accounts).
Shifts live in World memory and end when the player leaves.
`client/state/jobs.ts` sends `hit` when the player stands at the stop; `client/town/jobs.ts` draws the board and the beam.
The World also tells everyone what a worker is holding (`jtool`: picked up at the start, `null` when the shift ends or
they leave; sent to anyone who joins) and when they use it (`jact`, each stop). `engine/avatar/tool.ts` poses the
tool (`Character.tool`) and plays the stop's action: the broom sweeps and kicks up dust, the can tips and pours, the
parcel is handed over. The meshes are Sculta's `jobtools.glb`, handed to the engine by `town/jobs.ts` (`setToolMaker`).

### The Wobble Casino and its Gold Chips

The casino (`src/client/town/casino/`, the machine screens in `src/client/ui/casino/`, the tables in
`src/client/games/{blackjack,poker,roulette,cards}` on the shared `casinokit`) plays for Gold Chips
(still called credits in the code and the `casino.credits` column), never for Wobux. Chips are only earned
(job shifts, the pass's free track) and can't be bought with Wobux, so nothing bought with real money can be bet.
Penny cashes chips out at 10 GC to 1 Wobux, up to `CASHOUT_DAY` (50) Wobux a UTC day, counted in `casino_cash`
with a claim id so the count and the payout happen together or not at all. Chips are kept in cents, so a bet can
be 0.01. A one-time migration (`once_done` row `chips`) refunded everyone's old credits, seated stacks and open
Mines bets as Wobux. The server keeps them (`casino` table, `src/server/casino.ts`,
reached over `/api/cz*`; the rules are in `src/shared/casino/`): it rolls every slot spin and Plinko
ball itself, and hides the mines of every Mines round (`mines` table) until the round ends. The table games are dealt by the server too: each game's dealer (`casinokit/host.ts`)
runs inside the World (`src/server/tables.ts`) with crypto randomness. Sitting down moves all your
credits onto the table; the World seats you with exactly that (never what a browser says), moves it with
every hand, keeps it in D1 every 15 s, and pays it back when you leave, never more than you sat down
with plus what's left of a daily cap on table winnings. No browser deals, sees others' cards, or
reports a stack. Every change is one guarded UPDATE or a batch, so nothing is spent twice. You need an
account to play; Bluff plays for nothing, so anyone can.

The board above the cashier (`src/client/town/casino/board.ts`) shows the UTC day's biggest wins and what players won
and lost. Every spin, Plinko drop, Mines round and settled sitting adds to `casino_today` and, if it makes the list, `casino_wins`
(only the top few rows are kept). Anyone reads it over `/api/casinoboard`; the town reads it every 20 s while you're inside.

### Wobble RNG

Wobble RNG is a town feature, not a minigame: the Lucky Shrine (`src/client/town/rng/shrine.ts`) in the plaza garden,
everyone's auras (`layer.ts`, effects in `fx.ts` and `sigs.ts`), the roll bar and panel (`src/client/ui/rng/`, state
in `src/client/state/rng.ts`). The rules are shared (`src/shared/rng/`: the auras and their odds, the weather, potions,
charms, drops and the roll itself), but only the World rolls (`src/server/rng.ts`), over the World WebSocket
(`{t:'rng'}`), with 53-bit crypto randomness:

- Rolls are earned by time on the server's clock, banked per account (not per connection) up to six. A request with
  nothing banked gets nothing.
- An aura is worn only if the server says you have it. The World relays it with the player (`aura`), and a client
  shows it in town only if it's Rare or rarer, or the wearer is in the shrine's grounds.
- The weather is picked by the World every five minutes (and the next one, for the forecast) and kept in its storage.
- A roll's drop is written to `owned` in the same D1 batch as the rolls; a drop that didn't save isn't shown. The 32
  RNG-only items (`drop: true` in `src/shared/shop.ts`) are never sold. Five require an exact match with the server's
  current weather. The World strips unowned items. The six Sculta bundles use `src/client/engine/avatar/drop-motion.ts`
  for moving parts; the original seven retain code fallbacks if a bundle can't load.
- A potion is paid for with one guarded batch (the Wobux UPDATE only goes through if the balance covers it), so two
  buys at once can't spend the same Wobux.
- Guests roll in memory only: nothing is kept and nothing drops.
- Putting an aura on does nothing if it's already on, and at most twice a second; it's saved with the next write.
- Other players hear of a big roll a little late (`rngFx` waits for the roller's reel and cutscene to reach the reveal).
- The cutscene is all client: `state/rngcut.ts` plans it by tier (the orb's climb, the Celestial/Divine sputter, the
  Impossible blackout and cracks), `ui/rng/RngCut.tsx` draws it (DOM layers plus a canvas of particles, `cutfx.ts`),
  and `town/rng/rngtown.ts` puts the aura on you at the reveal and, from Mythic up, swings the camera round you.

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

Type `/admin` in chat and log in with the password; the panel opens on **Powers**. The owners
(`BUILT_IN_ADMINS`, once their usernames are approved) and accounts named in the `ADMIN_USERS` secret skip that,
and get an Admin app on the phone: the World makes them admin as soon as they log in (`hello`; `server/admins.ts` reads the names), and says so
with `{t:'admin', ok:true, auto:true}`. The page connects before the UI is loaded, so that message can come before the
admin panel listens: the net client keeps it (`net.admin`) and `ui/admin/admin.ts` starts from it when it binds. The
password stays as the way in for anyone else. Becoming admin either way turns the admin badge on (`World.makeAdmin`;
`adm` on `PublicPlayer`): an ADMIN pill in the player list, People and chat, and a gold `[Admin]` name tag in town. An
admin who switches the badge off keeps it off next time (`nobadge` in storage, by player key). The switches an admin
flips for themselves (fly, noclip, god mode, speed, jump, gravity, size, game speed, the free camera, hide
the HUD, collision boxes) live in `client/state/powers.ts`; the town reads them every step, the engine has
`timeScale` and `freecam`, and `ui/admin/powers.ts` holds the glue and the admin keys (` panel, F fly,
N noclip, T teleport to the mouse, F2 free camera, F4 HUD). Powers over other players go through the World
(`wobux`, `freeze`, `launch`, `slay`, `bringall`, `whisper`, `time`, `world`, `boom`, `vanish`,
`badge`, `endroom`, `closeroom`), which sends the player an `afx` message (or everyone a `pflag`).
The clock and the world event are kept in storage so people who join later get them. A minigame offers its
own cheats with `Match.cheats()` (see `games/README.md`).

Wobble RNG cheats (`ui/admin/AdminRng.tsx`) go through the World as `rng` to `RngServer.cheat()`, which
checks the connection is an admin's. Luck (up to ×1B), fast rolls (one every 250 ms) and a rigged next roll
belong to that connection, in memory, and end when the admin logs out or leaves. Rolls made with any of them
on stay off the town's feed unless the admin turns on `loud`. Gifts (an aura, every aura, potions, every
charm, every RNG drop, a reset) change an account's saved state like a roll does, and go to the admin or to
any account by username; whoever is online on it gets a fresh view and a note.

Casino rigs (`ui/admin/AdminCasino.tsx`) go through the World as `casino` to `Tables.rig()`, which hands them to
the table's dealer (`TableHost.rig`). Each decides only the next round and is used up by it: roulette's number
(`RouletteTable.rigN`), blackjack's deal (`Table.rigNext`: the dealer busts, every card it draws being a ten,
or gets blackjack; a seated player is dealt A K), or Hold'em's winner (`rigWinner`: A♠ K♠ and a Q♠ J♠ 10♠
flop, a royal flush nobody can beat or tie, as long as they don't fold). Credits move with a rigged round
exactly as with any other.

Slots and Plinko are rolled by the Worker over HTTP, not in the World, so their rigs live in D1 (`casino_rig`:
one row per account and machine, with the outcome and how many spins or balls are left). The World's
`casino` action with `g: 'slots' | 'plinko'` writes it (`World.rigMachine`, for any account by username);
`slotSpin` and `plinkoDrop` use it up with a guarded UPDATE (`rigSpin`: three of a symbol or a losing spin, on
real stops; `rigDrop`: a shuffled path into the chosen bin), and give it back if the play then fails for want
of credits. It costs every spin one more D1 read.

Town events (`src/shared/townEvents.ts`, kept in `town_event`; not the code-defined game events in
`src/shared/events.ts`) go through the World as admin action `tev` (`list`, `save`, `del`) and reach everyone as `tevs`;
the hologram (`town/fundHolo.ts`) shows the fund and then each event every 9 s, with no cycling when there are none.
`payall` pays each online account once. `rain` splits a total into coins (at most 2 a second) that drop all over town
(`townSpot` in `src/shared/jobs.ts`: open ground on the plaza paths, the ring road's sidewalk and by the landmarks) and,
`RAIN_NEAR_SHARE` of them, near players in town; `coin` picks one up within 7 m of the player's last decoded move, and the coin is removed before the wallet
write, so none pays twice. The rain lives in World memory only: a restart ends it.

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
  keys. Keyboard + mouse and touch (virtual stick, look-drag, buttons) both feed the same actions. Players rebind
  any action in Settings → Keys (`engine/keys.ts` has the defaults; the choice is kept in this browser's settings
  as `keys`, and mouse buttons are codes `Mouse0`–`Mouse4`), and every on-screen hint reads the current key.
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
