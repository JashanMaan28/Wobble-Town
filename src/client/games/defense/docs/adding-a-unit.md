# Adding a unit

A unit is one file in `content/units/`. Drop it in and it's in the game: the summon pool of its rarity, the Units
panel, its portrait, the unit viewer and the balance checks all pick it up. Nothing else needs registering.

What makes a unit unusual (a stash tree, a summoned fighter, naps) is a **mechanic**: a level field such as
`sleep: { chance, dur }` that a module in `core/mechanics/` owns end to end. Use the mechanics that exist; if a unit
needs something new, write a mechanic first ([adding-a-mechanic.md](adding-a-mechanic.md)). A unit file never
needs code.

Some things still need a shared file. A new action's sound or effect is a `case` in `match.ts` (`onEvents`, the
`'act'` branch), and a button's colour and icon come from fixed lists (`MechanicAction.tone` / `icon`). Anything a
hook can't do yet (speed or damage multipliers, on-kill, shields against leaks, new enemy effects) means a core
change; see the open items in `unit-workflow-tickets.md`.

There's a Claude skill for this whole process: `.claude/skills/wobble-defense-unit/SKILL.md`.

## 1. Copy a unit that plays like yours

| Unit | Rarity | Role | What it does |
|---|---|---|---|
| aya | Rare | Anti-air, range | Shoots from the hills; better against flyers. |
| bo | Rare | Farm | Earns cash at the end of every wave. |
| kenji | Rare | Starter damage | A quick blade that punishes anything stunned or frozen. |
| mina | Rare | Control | Chills a group; the third Chill in a row freezes. |
| taro | Rare | Control, splash | Punches a circle; every few hits stun. |
| gorou | Epic | Shields, chain | A punch down the line that shocks and detonates shocks. |
| hana | Epic | Splash | Fireballs that leave everything in the circle burning. |
| rei | Epic | Single target | Bleeds her target, which stops it healing. |
| sora | Epic | Anti-air, shields | A spread of pellets; tears through shields and flyers. |
| yuki | Epic | Magic support | Magic units near her do more damage. |
| harry | Epic | Stash farm | `stash` + `summon`: a tree of cash you harvest by hand; AJ hits harder the fuller it is. Modelled. |
| ajit | Epic | Melee burst, naps | `sleep`: a huge hip-thrust cone; naps now and then; upgrades only cut the naps. Modelled. |
| daichi | Legendary | Physical support | Slams knock enemies back; Physical units nearby hit harder. |
| kaede | Legendary | Map-wide | Lightning on several enemies anywhere in range. |
| ryuu | Legendary | Boss killer | Breaks armour down a line; hits bosses harder. |
| akari | Mythic | Fire support | Every burn near her burns hotter. |
| zero | Mythic | Late carry | Void sweeps that mark; far stronger on stopped enemies. |

## 2. Fill in the fields

```ts
import type { UnitDef } from '../../core/defs';

export default {
    id: 'mika',                       // unique, lowercase; saves store it, so never rename it later
    name: 'Mika', title: 'Paper Crane',
    rarity: 'epic',                   // 'rare' | 'epic' | 'legendary' | 'mythic'
    school: 'magic',                  // 'phys' | 'magic' | 'none'; supports and feats look at it
    element: 'storm',                 // fire, frost, storm, shadow, light, void or none
    terrain: 'hill',                  // 'ground' | 'hill' | 'any'. Hill units hit flyers
    cap: 3,                           // copies one player may place
    role: 'Storm splash', blurb: 'One line for the unit card.',
    levels: [ /* exactly 7: index 0 is placing it, 1..6 are upgrades */ ],
    look: { col: '#...', col2: '#...', hair: '#...', weapon: 'fan', aura: '#...' },
} satisfies UnitDef;
```

Each level lists only what changes. Everything else, mechanic specs included, carries over from the level before.

- `cost`: cash for this level. Index 0 is the placement price. Upgrade costs must rise.
- `damage` and `cooldown` (seconds between attacks). `range` is in studs. The road is about 5 wide.
- `shape`: `single`, `circle` (radius), `cone` (angle), `line` (width), or `full` (every enemy in range).
  For `full`, `targets` caps it at that many bolts.
- `hits`: hits per attack. Each one strips a shield point.
- `hybrid: true` lets a ground unit hit flyers.
- `applies`: set-ups (chill, stun, burn, bleed, shock, armorBreak, voidMark, knockback). `every: n` means
  every n-th attack.
- `payoffs`: more damage against enemies in a state (`vsState`) or with a trait (`vsTrait`), or `detonate`
  on Shocked enemies.
- `auras`: `buff` (damage or speed for a school), `burnAmp`, `discount`.
- `income` (farms) and `heal` (base HP after each wave).
- `note`: a few words for the upgrade button, on the levels that add something new.
- **Mechanics**, below.

Mark farms `kind: 'farm'` and pure supports `kind: 'support'`; they're balanced by payback and aura value. Damage
units and stash units are balanced by `power()`. A unit with the `stash` mechanic must be `kind: 'stash'` and have
`fruit`: `kind` is what makes the farm rules (refunds, the no-farms modifier) and the payback test apply to it.

### Mechanics

| Field | Module | What it does | Card | Looping state (clips) |
|---|---|---|---|---|
| `stash: { waves, scale }` | `stash.ts` | Income grows into a tree every second while a wave runs (income ÷ 37 a second, at least one wave's income a wave), and the tree holds `waves` waves; hits add `scale` × the tree. Selling harvests it. Needs `kind: 'stash'` and `fruit` (one name per level, plus awakened). | **Harvest** button, tree bar | – (plays `harvest`) |
| `summon: { cooldown, duration, name }` | `summon.ts` | The unit only attacks while its fighter is out: `duration` s, callable every `cooldown` s, from the card. | **Call AJ** button | `summoned` (`summon` / `dismiss`) |
| `sleep: { chance, dur }` | `sleep.ts` | After each attack, a `chance` of napping `dur` s. Seeded, so co-op agrees. | nap odds, "Asleep!" | `asleep` (`doze` / `wake`) |

They combine freely (Harry is `stash` + `summon`), and any can start at a later level. Each one prices itself into
`power()`, adds its own card buttons, bars and lines, drives its own animation states, travels in co-op snapshots,
and tells the balance bot when to use its buttons. Its first two buttons get the C and V keys.

### Awakening (any unit)

```ts
awaken: { name: 'Moonlit Edge', mat: 'petal', cost: 1800, damage: 130, note: '...' },
```

An eighth level, unlocked per player at 5 stars and level 40. `mat` is a material a world drops (`material.id` in
`content/worlds/`). An awakened unit is priced at the **next** rarity's budget (an Epic awakens to a Legendary).
It can change mechanic specs like any level (Harry's awakening makes the tree hold 4 waves).

## 3. Check its power

```bash
npm run power -- mika                                                # the rating at every level
npx vitest run -c vitest.unit.config.ts src/client/games/defense/content
```

`power()` (`sim/power.ts`) rates the top level as damage per second per cash spent, against the rarity's budget:

| Rarity | Budget |
|---|---|
| Rare | 1.00 |
| Epic | 1.25 |
| Legendary | 1.55 |
| Mythic | 1.90 |

The content test requires the top level (and the awakened level, against the next rarity) within ±10%. Early
levels may sit above budget; the report shows the whole curve. Mechanics change the rating through their `power`
hooks: damage added per hit (stash), downtime per attack (sleep), the share of the time it fights (summon), the
share of the price that buys damage (stash). The report's `ratio` is rating ÷ budget, so to bring a unit to 1.0 scale
`damage` by about 1 ÷ ratio (a ratio of 1.4: damage × 0.71). With the stash's per-hit bonus it's approximate: rerun.
Set-ups are priced high on purpose, so a unit that stuns a lot should hit softly.

## 4. Test it

```ts
import { duel } from '../sim/testkit';
const d = duel('mika', { level: 6, seconds: 60 });
d.u.attacks;        // attacks made
d.acts.sleep;       // 'act' events by name (mechanic actions and transitions)
d.time.summonOut;   // seconds a var spent above zero
d.dealt;            // damage done to the parked enemy
d.act('summon');    // use an action, as a player would
```

`duel` places the unit against one enemy that never moves or dies. Use it for any behaviour that's particular to
the unit. The balance tests (see [balance.md](balance.md)) play whole acts with archetype teams in `sim/teams.ts`.

## 5. Look at it

```bash
npm run harness          # then open /e2e/harness/anim-viewer.html?unit=mika
```

The **unit viewer** draws any unit with the game's own view code:

- **Posed:** every clip its file has, every state its mechanics declare, and every level, awakened included.
- **Live:** the real sim against a parked enemy, with attacks, naps and the mechanics' card buttons.

`window.viewer` scripts it (`unit`, `pose`, `live`, `play`, `step`, `pause`, `look`, `frame`). To try a unit in a
real match, run the game and give it to yourself:

```js
const m = window.__defense; m.save.units.mika = { lv: 20, xp: 0, st: 3, tr: null, td: 0, pk: [-1, -1, -1], mg: false, aw: false };
```

`npm run harness` is plain Vite, so it starts where the full dev server can't (see "Windows" below).

## Looks

Every unit gets a **portrait** for the HUD: its own model's head and chest at level 0, rendered once in the
browser (`view/portrait.ts`). It needs no setup; boxes and modelled units both work.

**Boxes.** Without `look.model`, a unit is built from boxes in its `look` colours, holding `look.weapon`: katana,
bow, abacus, staff, fists, kunai, orb, gauntlets, fan, cannon, lance, parasol, hammer, halo or scythe (`fists` if
unset). Its mechanics add stand-ins: the stash tree, the summoned fighter, a dozer tipping back with Zs.

**Modelled.** Set `look.model` to a file in `public/defense/units/`. `look.weapon` is then optional. Keep the
colours: the boxes draw until the file arrives, and if it never does.

### What the game reads from a model file

Nodes are found by name (in studs inside the unit's root, Y up, facing +Z):

| Node | What the game does with it |
|---|---|
| `<unit id>` | the body: turns toward targets; the pips sit above it; the portrait frames it |
| another top-level node with clips | a companion that stands at its own spot and turns where it stands; the first one is the unit's fighter (`summon`) |
| `<name>_lv<a>to<b>` | shown only at levels a..b (0 placed, 6 the top upgrade, 7 awakened): `x_lv0to2` is gone from level 3. The one exception is past the top regular level: an awakened unit with no part of a name for level 7 keeps the part that covers level 6, so a file with no awakened parts keeps its top look. Ajit's outfit (`ajit_hoodie_lv0to4`), Harry's trees (`tree_lv0to0` .. `tree_lv6to7`) |
| `tree…` (top level) with `<node>_fruit<i>` empties | the stash mechanic hangs fruit on the shown tree's spots (scale = fruit size) |
| anything else | scenery |

Clips are named `<actor>.<clip>`. The match plays `place`, `upgrade` and `attack` on every unit, and whatever the
unit's mechanics ask for: the clips that start and end their states (`summon`, `dismiss`, `doze`, `wake`), their
action clips (`harvest`), and their loops (`summoned`, `asleep`). In a state, `<state>_<clip>` replaces `<clip>`
when the actor has it (`aj.summoned_attack`). A clip the file lacks is skipped. The viewer lists exactly what a
file has.

Materials are flat colours, swapped for the scene's shared `MaterialLib` materials. Keep what's on screen at once
under about 20k triangles. Count per level, since only one variant of each part shows at a time.

### Building a model in Blender

Models are built from code under `art/blender/units/`; see [the art README](../../../../../art/blender/units/README.md).
In short:

1. `art/blender/units/<folder>/`: the character(s) with `body()` from `r6.py`, props, and `export.py` with
   `OUT = '<id>.glb'` and `export_unit(path)`: build inside `with export_scene() as (scn, work):`, rig with
   `rig_actor`, key clips with `clip(...)`, name level parts with `level_name(base, a, b)`, then `export_glb`.
2. `blender -b --factory-startup --python art/blender/units/run.py -- <folder> -export`. Through Blender MCP it
   works the same, and removes everything it made from the open file afterwards.
3. Set `look.model`, then check every clip, state and level in the unit viewer.

## Windows

- `npm ci` can fail on esbuild's install script: `npm ci --ignore-scripts`. Vite still finds esbuild's binary
  package.
- The full dev server (`npm run dev`) runs the Worker's local database under `.wrangler/state`; in a deeply nested
  folder it can fail with `SQLITE_CANTOPEN`. `WT_STATE` moves it (`vite.config.ts`); a short path such as
  `C:/wt-state` may help (not yet confirmed). For anything that doesn't need the server, use `npm run harness`.
