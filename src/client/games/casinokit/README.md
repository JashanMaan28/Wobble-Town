# The casino table kit

What Wobble Blackjack (`games/blackjack`), Wobble Hold'em (`games/poker`) and Wobble Roulette (`games/roulette`)
share. Read `games/README.md` first (how a minigame works), then Wobble Bluff (`games/cards`), the first table game,
which these follow: played inside the town (`inTown: true`), sitting in a chair, the camera over your shoulder.

The casino building and where every table goes: `town/casino/layout.ts` (`ZONES.blackjack`, `ZONES.poker`,
`ZONES.roulette`). A table and its chairs, dealer and decorations must stay inside its zone.

## Money: credits

`state/wobux.ts` holds the player's credits (W$) in **whole cents** (W$0.01 = 1). Every amount anywhere is an integer
number of cents. `fmtC(cents)` writes it, `parseC(text)` reads what someone typed.

At a table, **your stack is your credits**:

- When you sit down you say hello to the sim with your balance (`link.hello({ w: balance(), want: seat, nm })`); the
  sim starts your stack at that (poker: at your buy-in, no more than your balance) and gives the sitting a number
  `sit` (new each time anyone sits down).
- From then on the sim changes stacks (takes a bet, pays a win) in its public state, and every client runs
  `bank.see(myStack, mySit)` (`StackSync`) on each public state: the change is made to their credits there and then.
- Leaving needs no cashing out. A bet on the felt when you leave is lost (as in a real casino).
- Never call `addCredits`/`spendCredits` yourself in a table game: `StackSync` does it.
- Don't report `wins` to `ctx.stats` (that pays a minigame-win reward); `mins` is fine.

Bets: any amount from the table minimum (W$0.01 at least) to the table maximum or your stack. The HUD's `BetBox`
(`casinokit/ui.tsx`) lets people type an exact amount or build it from chips.

## The room

The game's `GameInfo` (`shared/games.ts`) is `single: true, dropIn: true`: one table, one room (`main`). The first
person opens it from the lobby (or plays alone with the dealer: `ctx.mesh === null`); after it's started anyone who
presses E on a free chair joins straight in (`sitOrOpen` in `casinokit/town.ts`), and `create(ctx)` runs for them
with a roster that doesn't include them. So **don't seat people from the roster**: the sim seats whoever says hello.

- `buildRoster` returns the humans in the lobby (and bots, for poker), in any order; the sim uses it only for bots.
- People leave with `ctx.leave()` (Space, or the HUD's Stand up). `onPeerLeft(id)`: the sim frees their seat.
- The sim can change (`onSimChange`): pass it to `link.simChanged(sim, mine)`; the new sim gets `onBecomeSim(lastPub)`
  and rebuilds its truth from the public state. Hidden things (the shoe, a dealer's hole card, poker hands) aren't
  in it: deal them again from a fresh shuffle, or (poker) call the hand off and give everyone back what they put in.
- Alone everything is the same with no network (`link` calls come straight back).

## Pieces

| | |
|---|---|
| `table.ts` | `TableGeo` (middle, felt height, floor, seats) and `SeatGeo`; `seatRound()` places a seat on a circle; `seatLikes(geo)` the shared chair objects; `seatTaken(town, geo, i)` for prompts; `WANT[g]` = the chair pressed |
| `town.ts` | `sitOrOpen(town, g, seat, open)` for a chair's E; `feltCanvas()` for a felt texture |
| `link.ts` | `TableLink<Pub>`: publish / act / tell / hello, versioning, resends, sim change |
| `stack.ts` | `StackSync`: stack changes become credits changes |
| `seat.ts` | `SeatControl`: town takeover, sitting, camera (wheel zooms), keys, Space = `onStand`, `look` to point the camera somewhere |
| `people.ts` | `addDealer()` (from the table's town builder; always there), `dealerOf(g).say(text)`, `TableBots` for bots in chairs, `TableHost` (a host in a dealer's suit for a table with no dealer: Bluff's tutorial) |
| `felt3d.ts` | `Cards3D` and `Chips3D`: declarative cards and chip piles on the felt (begin / put / end / update) |
| `cards.ts`, `cardart.ts` | the 52-card deck (`shoe(decks, rng)`, `rankOf`, `suitOf`, `cardText`), card and chip pictures |
| `sound.ts` | `casinoSound(engine.sound, 'deal' \| 'chip' \| 'win' ...)` |
| `ui.tsx`, `casino.css` | React: `Wallet`, `Money`, `BetBox`, `PlayingCard`, `Hand`, `Chip`, `Banner`, `Timer` (classes `cz-*`) |
| `tutorial.ts` | the dealer's tutorial, pure (with `tutorial.test.ts`): `TutPub` in the public state, `tutVote` / `tutTick` in the sim, `tutView` for the HUD, `newStep` / `tutEnded` for the dealer's lines |
| `tutor.tsx`, `tutorial.css` | React: `TeachMe` (the button and the vote's tally) and `TutorPanel` (the lesson); a step's `hi` lights up the HUD control with `data-tut="hi"` |

## A table game's files

Like every game (see `games/README.md`): `def.ts` (main bundle: info, icon, blurb, controls, settings, `inTown: true`,
`addToTown`), `index.ts`, `rules.ts` (pure, with `rules.test.ts`), `match.ts`, `view.ts` (three.js), `table.ts`
(the furniture, built into the town), `store.ts`, `hud.tsx`, `hud.css` (classes start with the game's id).

`def.ts` imports only `casinokit/table`, `casinokit/town` and the casino layout (no three.js), adds an interactable per
chair (`enabled: () => !seatTaken(...)`, `act: () => sitOrOpen(town, g, i, open)`), and fetches its `./table` after
the town is up (`void import('./table').then((k) => k.addTable(town))`), as Bluff's `def.ts` does with its table.

Times in a public state are on the shared clock (`link.now()`), so a countdown is right for someone who sits down
halfway through it. The sim runs its timers in `SeatControl`'s `step` (fixed 60 Hz).

## The dealer's tutorial

Each game has a `lesson.ts` (6 to 10 steps: a title, the dealer's short line, a paragraph, keys, a control to light up)
and keeps a `tut: TutPub` in its public state. Seated people vote with an action (`{k:'tut', v}`: `want`, `next`,
`back`, `stop`); bots never vote. A vote passes with more than half of the people seated (alone: at once), and standing
up takes yours back. The sim calls `tutTick(tut, LESSON, humans, now, safe)` first thing in its tick, `safe` being the
game's quiet moment (betting, between hands, a deal), and while `tutOn(tut)` it runs no timers at all: what was left
of a countdown is kept in `tut.hold` and given back after. Keys: T = Teach me, N = Next.
