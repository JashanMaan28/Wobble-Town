# Adding a mode, challenge, curse, feat or quest

## Modifiers: challenges, Heat curses, world rules

Every twist is a `ModifierDef` in `content/modifiers.ts`. They all fold into one `Rules` object
(`core/rules.ts: resolveRules`), and the core reads `state.rules` wherever it matters.

```ts
{ id: 'foggy', name: 'Foggy', desc: 'Every range is 15% shorter.', bonus: 0.2, range: 0.85 },
```

The knobs:

| Knob | What it does |
|---|---|
| `enemyHp`, `enemySpeed`, `bossHp` | enemy stats |
| `cost`, `waveCash` | the economy |
| `range`, `hillRange` | unit range |
| `baseHp` | the gate |
| `noFarms`, `noControl`, `allFlying` | rules |
| `slots` | team slots |
| `maxPlaced` | units per player |
| `basics` | no levels, stars, traits or mastery |
| `hillsKept` | hill pads |

Numbers multiply, and limits take the tightest. `bonus` is the extra gold and XP a curse pays. The total
is capped at `MAX_BONUS`.

- Challenge: list the id in `CHALLENGES`. The rotation (`meta/rotation.ts`) picks one per world every
  30 minutes. The balance test requires two teams to clear each challenge on World 1 act 3.
- Heat curse: list it in `CURSES`. Players stack up to `MAX_CURSES` on acts they have cleared.
- World rule: set `rule: 'foggy'` on a world.

A twist the knobs can't express is a new field. Add it to `ModifierDef` and `Rules`, fold it in
`resolveRules`, and read it in the core.

## Feats

`content/feats.ts: featOf(spec)` turns a short spec into a name, a description and a check on the match
report. Acts list three specs (`'maxUnits:3'`). A new feat is a new `case`. The check receives the report,
the player and their team. Each feat pays `FEAT_GEMS` once.

## Quests

`content/quests.ts` holds the `DAILY` and `WEEKLY` lists. The rotation shows three of each. A quest counts
one `QuestKind`: kills, waves, coopWaves, burns, freezes, stuns, schoolWin, feat, challenge, wins or
bossKills. A new kind needs a count in `meta/rewards.ts` (the `questStep` call), usually taken from the
match report.

## A new mode

Story, Infinite and Challenge are the three today. A mode is:

1. A value of `Selection.mode` (`net/protocol.ts`), and the Play panel tab that picks it (`hud.tsx`).
2. What the match is built from: `beginMatch` in `match.ts` turns a Selection into `createState` options.
   Infinite is `act: null`. A boss rush could be a generated `ActDef` with a `script`.
3. Whether it is open: `cantPlay` in `match.ts`, with the unlock in `meta/progress.ts`.
4. What it pays: a branch in `meta/rewards.ts: applyMatch`.

Write rewards as constants at the top of `rewards.ts`, then add a test to `meta/meta.test.ts`.
