# Adding an enemy

An enemy is one file in `content/enemies/`, picked up automatically. It shows up in matches once an act's
`pool` (or a world's `infinite.pool`) names it, or an act uses it as its `boss`.

```ts
import type { EnemyDef } from '../../core/defs';

export default {
    id: 'lantern', name: 'Paper Lantern',
    hp: 60,          // at act HP 1, wave 1. The act and the wave scale it from there
    speed: 3.5,      // studs a second. A grunt walks at 3
    leak: 3,         // gate HP it takes if it gets through (the gate has 100)
    cash: 8,         // cash for the kill
    threat: 1.5,     // how much of a wave's budget it uses: about its HP and leak against a grunt's
    traits: ['flying'],
    look: { body: 'kite', col: '#ffd8a8', col2: '#e8590c' },
} satisfies EnemyDef;
```

## Traits

Each trait is a counter-play a unit answers. Give a new enemy one trait, or two at most, and make sure a
launch unit answers it.

| Trait | Effect | Answered by |
|---|---|---|
| `fast` | (speed is set on the enemy) | chill, stun, long range |
| `tank` | (lots of HP) | single-target damage, armour break, `vsTrait: 'tank'` |
| `regen` | heals `regen` × max HP a second | bleed stops it; burst |
| `splitter` | `split: { enemy, count }` on death | splash |
| `shielded` | `shield` points: each hit takes one and does nothing else | many-hit units (sora, gorou) |
| `armored` | circle and full-range damage do half | single and line attacks, armour break |
| `fireborn` | immune to chill, freeze and burn | stun, storm |
| `frostborn` | fire does double, everything else less | fire units |
| `flying` | only Hill units and `hybrid` levels can hit it | aya, sora, hybrids |
| `healer` | `heals: { rate, radius }` heals those near it | kill it first: burst, or a unit set to target it |
| `boss` | control is weakened (see `core/effects.ts: BOSS_CONTROL`); gets its own HP bar | armour break, `vsBoss` traits |

Bosses can have `phases`. When HP drops below `at`, the boss speaks (`say`) and can start regenerating,
gain a shield, take flight, change speed or summon minions every few seconds.

## Looks

`look.body` picks a model in `view/models.ts`: grunt, runner, brute, troll, imp, guard, mech, biker,
drone, wisp, spirit, monk, kite, oni, shogun or dragon. `scale` draws it bigger or smaller. A new body
shape is a new `case` in `enemyModel`. The colours are yours to choose.

## Where it comes in

Add it to an act's pool with a weight, and `from` for the first wave it may appear in:

```ts
pool: [{ enemy: 'grunt', weight: 3 }, { enemy: 'lantern', weight: 1.5, from: 4 }],
intro: 'lantern',     // the act's start banner says it is new, with a line on how to beat it
```

The newest enemy in a pool turns up three times as often in the wave it arrives. Waves are filled to
their budget by threat, so a high-threat enemy means fewer enemies, not more HP.

## Check it

```bash
npx vitest run -c vitest.unit.config.ts src/client/games/defense
```

The content tests catch broken references. The balance tests tell you whether the acts that use the
enemy are still winnable by the teams they are meant for. If they are not, see [balance.md](balance.md).
For a new trait, add it to `EnemyTrait` in `core/defs.ts` and handle it in the core: damage in `damage.ts`,
status in `effects.ts`, targeting in `targeting.ts`. Then add a line to `introLine` in `match.ts`.
