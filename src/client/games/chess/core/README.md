# Wobble Chess core

The rules engine and CPU opponent of CAG (the Godot/C# chess game), ported to plain TypeScript. Nothing here
imports three.js, React, the DOM or the rest of the app, so it runs the same on the main thread, in a Web Worker
and in Node tests. `index.ts` re-exports everything.

The port is faithful: the same seed gives the same stadium, the same seed gives the same CPU army, and the CPU
picks the same move as the C# game at the same search depth. `parity.test.ts` pins a sample of values printed by
the C# Core; a larger check (624 stadiums, 350 armies, 11 CPU-vs-CPU games, 779 plies with all their events) was
run against the C# build with dotnet while porting.

## Modules

C# classes keep their names, and C# methods become camelCase (`MatchState.Apply` is `apply`, `Stadium.ZoneDepth` is
`zoneDepth`). The folders follow the C# projects.

| Folder / file | What it is | Main exports |
|---|---|---|
| `side.ts` | Sides, and the C# `Side` extension methods as functions | `Side`, `opponent`, `forward`, `sideIndex` |
| `seededRandom.ts` | SplitMix64, bit-exact with C# (bigint state) | `SeededRandom` |
| `board/` | Tiles, stadiums, perks, the seeded stadium generator | `Coord`, `CoordSet`, `CoordMap`, `Stadium`, `StadiumGenerator`, `Perk`, `PerkRules` |
| `pieces/` | Piece data and instances, the JSON loader | `PieceDefinition`, `Tiers`, `MovePattern`, `MoveMode`, `Symmetry`, `Piece`, `PieceLibrary` |
| `abilities/` | Behaviour data can't express | `Ability` and the seven built-ins (`ShadowZone`, `ArrowVolley`, `Mend`, `StoneSkin`, `SoulTithe`, `Reassemble`, `FireBreath`) |
| `events/matchEvents.ts` | What a command did, in order | `MatchEvent` and every event class (`PieceMoved`, `PieceCaptured`, …, `PlayStarted`) |
| `commands/` | Actions | `Move`, `Deploy` |
| `rules/` | The match | `MatchState`, `MatchSetup`, `MatchPhase`, `MatchResult`, `Placement` |
| `progression/` | Medals and the medal road | `MedalRules`, `MedalRoad`, `RoadStep`, `PlayerProfile` |
| `ai/` | The CPU | `CpuPlayer`, `CpuAction`, `Evaluator`, `ArmyBuilder` |
| `data.ts` | The shipped data in `../data`, bundled as text | `defaultLibrary()`, `defaultMedalRules()`, `PIECE_JSON`, `MEDALS_JSON` |
| `matchCommands.ts` | JSON commands and match logs for online play (new) | `MatchCommand`, `applyCommand`, `commandError`, `parseCommand`, `replay`, `MatchLog`, `MatchSetupJson` |
| `cpuTasks.ts` | The CPU as plain functions over JSON (new) | `cpuChooseAction`, `cpuPlanArmy`, `handleCpuRequest`, `CpuRequest`, `CpuResponse` |
| `cpu.worker.ts` | Vite module worker around `handleCpuRequest` (new) | |

Events are classes: match them with `instanceof` as the C# client matched record types, or `switch (e.type)` on the
class name (`AnyMatchEvent` is the union). `e.equals(other)` compares field by field, like record equality.

## Commands

Every player action is a plain JSON object. `applyCommand(state, cmd)` checks it and applies it, returning the
events, or throws `InvalidOperationError` and leaves the state alone. `commandError(state, cmd)` gives the reason
without applying. `parseCommand(json)` checks the shape of something that came off the network (null if it is
malformed). Tiles are `[x, y]`.

```ts
{ type: 'move', side: 'White', from: [4, 1], to: [4, 3], promotion?: 'rook' | null } // promotion only on a promoting move
{ type: 'deploy', side: 'Black', pieceId: 'knight', at: [2, 7] }    // opening, or a turn during play
{ type: 'recall', side: 'White', at: [3, 0] }                        // opening only
{ type: 'ready', side: 'White' }
{ type: 'army', side: 'White', deploys: [{ pieceId: 'king', at: [3, 0] }, ...] }        // deploy all, then ready
{ type: 'opening', white: [{ pieceId, at }, ...], black: [{ pieceId, at }, ...] }       // both armies at once
```

`army` and `opening` are all or nothing (checked on a clone first). A promoting pawn's move must name the piece
(`state.movesFor(piece)` lists one move per choice); there is no separate promote command, as in C#.

**The hidden opening.** Each player builds their army privately (their own local `MatchState`, with deploy and
recall as they like), then sends the finished list. Once both lists are in, apply one `opening` command. It always
deploys and readies White's army first and then Black's, so piece ids, and so the whole match, come out the same
on every machine whatever order the lists arrived in. A side's army never depends on the other's (the zones don't
overlap), so a list that was legal alone is legal here. Keeping each list secret until both are locked in is up to
the network code.

## Rebuilding a match

```ts
const log: MatchLog = {
    setup: { stadium: { kind: 'generated', seed: 1234, extraPerks: ['Heartwood'] }, startingMana: 39, openingSpend: 20 },
    commands: [openingCmd, moveCmd, ...],
};
const state = replay(log, defaultLibrary(), (events, cmd, i) => { /* optional: play back each step */ });
```

`stadium` is either `{ kind: 'generated', seed, extraPerks? }` (`StadiumGenerator.generate`) or
`{ kind: 'layout', width, height, voids?, obstacles?, perks?: [{ at, perk }] }`; `stadiumToJson` spells out any
stadium. A log with `placements: [{ pieceId, side, at }]` skips deployment (C#'s `MatchState.Create(stadium,
library, placements, mana)`). `parseMatchLog` checks a whole log's shape. Watchers and late joiners get the log and
replay it.

## The CPU worker

```ts
const worker = new Worker(new URL('./core/cpu.worker.ts', import.meta.url), { type: 'module' });
worker.postMessage({ id: 1, kind: 'army', setup, side: 'Black', seed: 99 } satisfies CpuRequest);
worker.postMessage({ id: 2, kind: 'action', log, side: 'Black', budgetMs: 1200 } satisfies CpuRequest);
worker.onmessage = (e: MessageEvent<CpuResponse>) => { /* match e.data.id */ };
```

Answers: `{ id, kind: 'army', command: ArmyCommand }`, `{ id, kind: 'action', command: MatchCommand, depth }`
or `{ id, kind: 'error', message }`. Both commands go straight into `applyCommand` (or into an `opening`, for the
army's `deploys`). The worker rebuilds the match from the log each time. `side` must be the side to move.

The search keeps the C# budget: wall-clock time (1200 ms by default, `CpuPlayer.default`), depth 1 always
finishes, and a deeper iteration that runs out of time is thrown away. The clock is injectable
(`new CpuPlayer(budgetMs, maxDepth, mayDeploy, clock)`, `CpuOptions.clock`); with a huge budget and a fixed
`maxDepth` the choice is fully deterministic. `cpuChooseAction` / `cpuPlanArmy` can also be called directly.

## Where the port differs from C#

- **Names that clash or don't exist in TypeScript.** `Apply(Move)` and `Apply(Deploy)` are `apply(action)`, also
  `applyMove` / `applyDeploy`. The two `Create` overloads are `create(...)` overloads, also `createDeployment` and
  `createPlaced`. `TryGet(id, out def)` returns the definition or `undefined`. `CpuPlayer.Default` is
  `CpuPlayer.default`. Coord's `+` and `*` are `plus` and `times`. Constants are camelCase statics
  (`PerkRules.shrineMana`, `MatchState.quietPlyLimit`, `MovePattern.unlimited`, `StadiumGenerator.minSize`).
  C# named arguments become positional ones: `new Stadium(8, 8, null, obstacles, perks)`.
- **Enums** are string unions with a same-named const object (`Side.White === 'White'`, `Perk.ManaShrine`,
  `MoveMode.Ranged`), so they survive JSON.
- **Collections.** Coord-keyed sets and maps are `CoordSet` / `CoordMap` (value keys; `has` and `contains`,
  `get` and `containsKey`). `IEnumerable` results are arrays. `TimeSpan` budgets are milliseconds.
- **Exceptions** are error classes named after the .NET ones (`InvalidOperationError`, `ArgumentError`,
  `ArgumentOutOfRangeError`, `InvalidDataError`, `KeyNotFoundError`, `JsonError`).
- **`internal` members are public**: `MatchState.strike`, `revive`, `gainMana` (abilities call them),
  `Ability.register`, and `Piece`'s fields are writable. Only the match and abilities should change them.
- **Stadium order.** C#'s `HashSet` reuses freed slots, which decides the order voids and obstacles are listed
  in. The generator emulates that, so the order matches too (only the order; the tiles never depended on it).
- **Position hash.** The repetition rule's 64-bit FNV hash is computed bit-exact in two 32-bit halves.
- **String order.** C# sorted piece ids with the culture-aware comparer; the port sorts by code unit. They agree
  for lowercase ids with underscores, which is all the game has. An id with capitals could sort differently.
- **JSON reading.** Same strictness (case-insensitive names, comments and trailing commas, unknown properties
  rejected for pieces and medals, accepted for profiles). Two edge cases differ: `1.0` is accepted where an integer
  is expected (JSON.parse can't tell it from `1`), and an enum given as a number outside the enum is rejected
  rather than kept.
- **Sorting.** Every C# sort here is a stable LINQ `OrderBy`; JavaScript's sort is stable too, so no result
  changes. `List.Sort` is not used in the ported code.
