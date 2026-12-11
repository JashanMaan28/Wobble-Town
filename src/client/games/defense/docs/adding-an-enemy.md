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

`look.body` picks a box model in `view/models.ts`: grunt, runner, brute, troll, imp, guard, mech, biker,
drone, wisp, spirit, monk, kite, oni, shogun or dragon. `scale` draws it bigger or smaller. A new body
shape is a new `case` in `enemyModel`. The colours are yours to choose.

### Modelled enemies

Every launch enemy is drawn from a Blender model: `look.model` names its file in `public/defense/enemies/`
(`model: 'grunt.glb'`). Keep `body` and the colours filled in: the enemy is drawn from boxes until the file
arrives, and if it never does. The match loads every enemy's model at start (`loadAllEnemyArt`).

They are built from code with the units' tools (see [adding-a-unit.md](adding-a-unit.md#modelled-units)):
`art/blender/units/run.py`, `lib.py`, `rig.py` and `hero.py` do the modelling, rigging and export, and
`art/blender/enemies/foe.py` adds what enemies share. An enemy's folder in `art/blender/enemies/` holds its
look and clips (`chars.py`), `export.py` and `build.py`, like a unit's.

```bash
B="/c/Program Files/Blender Foundation/Blender 5.3/blender.exe"
"$B" -b --factory-startup --python art/blender/units/run.py -- enemies/grunt -export   # -> public/defense/enemies/grunt.glb
"$B" -b --factory-startup --python art/blender/units/run.py -- enemies/all -export     # every enemy
"$B" -b --factory-startup --python art/blender/units/run.py -- enemies/imps -preview   # renders
```

Without Blender, the `bpy` wheel works the same way, then compress each file with
`npx @gltf-transform/cli draco <file> <file> --quantize-position 13 --quantize-normal 9` (adding-a-unit.md explains).

| Folder | Enemies | What it is |
|---|---|---|
| `grunt` | Petal Grunt | a chibi petal-ninja with a wooden sword |
| `dasher` | Leaf Dasher | a leaf-hooded ninja, running arms back |
| `brute` | Stone Brute | a mossy rock ogre, knuckles by the ground |
| `troll` | Moss Troll | a hunched swamp troll with a log club and mushrooms on its back |
| `imps` | Flare Imp, Twin Imp, Imp Sprite | one round little devil built three ways (`OUTS` in its `export.py`) |
| `guard` | Riot Guard | a trooper behind a riot shield, shock baton |
| `mech` | Plated Mech | a squat walker with arm cannons |
| `biker` | Neon Biker | a rider on a neon motorbike, wheels spinning |
| `drone` | Sky Drone | a quadcopter with one green eye |
| `kite` | Storm Kite | a living paper kite with a tail of bows |
| `wisp` | Frost Wisp | a little ice ghost with floating mittens |
| `golem` | Glacier Golem | a walking glacier with a glowing core |
| `monk` | Cloud Monk | a serene monk in a kasa, jade staff, a cloud on his back |
| `oni` | Oni Warlord | the red oni with a studded kanabo |
| `shogun` | Chrome Shogun | a chrome samurai with a neon katana |
| `dragon` | Eclipse Dragon | a four-legged dragon that walks, flies and roars |

How one is made (`foe.py` has the details):

- **Size.** Model it in the file's own units at the size its boxes were drawn before `scale` (a grunt is about
  2.6 tall, a boss about 4 to 5): the game still applies `scale` and its 1.4 (1.5 for bosses). The HP bar sits
  over the model's top. Flyers are modelled at their height off the ground; the game lifts them.
- **Model.** `Foe(id, collection)` holds the parts: `F.part(key, parent, pivot)` is a collection to model into,
  turning about its pivot. `hum(F, palette, ...)` makes a chibi R6 body like the units' (torso, head, arms, legs),
  with `pose` to hold an arm out for a weapon. `foe_eyes`, `foe_mouth` and `horn` make faces. Materials are flat
  colours; the game swaps each for its own of that colour. Keep metal at 0.4 or less: the match has no
  reflections, so more metal just looks dark.
- **Clips.** `walk` loops (flyers hover in it); `walk_clip` makes a walk or run cycle, `loop_clip` anything else
  (`spin` for rotors and wheels). Bosses get `roar`, played when their phase changes (`roar_clip`), and a boss
  that takes flight `fly` (and `fly_roar`), looped while it flies. The game pauses the clip while the enemy is
  frozen or stunned.
- **Budget.** About 1.5k to 2.8k triangles for a normal enemy, 5k to 8k for a boss: a wave puts many on screen.
  `export_foe` decimates each part to its share.

Look at them on the dev server with `e2e/harness/enemy-viewer.html` (every enemy walking side by side, with
buttons to hold them, make the bosses fly and roar; `?enemy=oni,dragon` for some, `?boxes=1` for the boxes), and
in a fight in the Unit Lab.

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
