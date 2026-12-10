# Adding a unit

A unit is one file in `content/units/`. Drop it in and it is in the game: the summon pool of its rarity,
the Units panel and the balance checks all pick it up. Nothing else needs registering.

## 1. Copy a unit that plays like yours

Here is what the 15 launch units do:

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
| daichi | Legendary | Physical support | Slams knock enemies back; Physical units nearby hit harder. |
| kaede | Legendary | Map-wide | Lightning on several enemies anywhere in range. |
| ryuu | Legendary | Boss killer | Breaks armour down a line; hits bosses harder. |
| akari | Mythic | Fire support | Every burn near her burns hotter. |
| zero | Mythic | Late carry | Void sweeps that mark; far stronger on stopped enemies. |
| ajit | Epic | Melee burst, naps | A huge hip-thrust cone; falls asleep now and then. Upgrades only cut the naps. |
| sigma | Epic | Ranged, graph attacks | A chalk bolt that follows a function; each upgrade adds range and a harder function. |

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

Each level lists only what changes. Everything else carries over from the level before.

- `cost`: cash for this level. Index 0 is the placement price. Upgrade costs must rise.
- `damage` and `cooldown` (seconds between attacks). `range` is in studs. The road is about 5 wide.
- `shape`: `single`, `circle` (radius), `cone` (angle), `line` (width), `curve` (below), or `full` (every enemy in range).
  For `full`, `targets` caps it at that many bolts.
- `curve`: `{ kind: 'curve', fn, width, amp }`. The bolt follows the graph of a function (`linear`, `quadratic`, `cubic`,
  `quartic`, `sine`, `xsine`, `chirp`; `core/curve.ts`), `amp` studs sideways at most, over the unit's whole `range`. The
  graph is turned so it always passes through the target; everything within `width` studs of it is hit. Wigglier
  functions cross more of the road, which `power.ts` prices in `areaFactor`. To add a function, add it to `CurveFn` in
  `defs.ts` and to `CURVES` / `CURVE_ORDER` in `curve.ts` (the curve test checks it starts at 0 and stays bounded).
  The view draws the same points (`view/chalk.ts`, from `graphFx` in `match.ts`), so what you see is what hits. `sigma.ts` is the example.
- `hits`: hits per attack. Each one strips a shield point.
- `hybrid: true` lets a ground unit hit flyers.
- `applies`: set-ups (chill, stun, burn, bleed, shock, armorBreak, voidMark, knockback). `every: n` means
  every n-th attack. There are no dice in these.
- `sleep: { chance, dur }`: after each attack, a `chance` of falling asleep for `dur` seconds (a "dozer"). It is
  the one roll in a unit, seeded from the match, the unit and its attack count (`sleepRoll` in `core/sim.ts`), so
  every client and the balance bot agree. `power.ts` counts it as `cooldown + chance × dur` per attack.
- `payoffs`: more damage against enemies in a state (`vsState`) or with a trait (`vsTrait`), or `detonate`
  on Shocked enemies.
- `auras`: `buff` (damage or speed for a school), `burnAmp`, `discount`.
- `income` (farms) and `heal` (base HP after each wave).
- `note`: a few words for the upgrade button, on the levels that add something new.

Mark farms `kind: 'farm'` and pure supports `kind: 'support'`. Those are balanced by their own rules
(farm payback, aura value), not by damage.

### Stash units

`kind: 'stash'` is a farm whose cash stays in the unit until the owner harvests it (`collect` command), plus a
summoned fighter (`summon` command) whose hits add a share of that stash to their damage:

```ts
{ cost: 300, damage: 12, cooldown: 0.6, range: 12, income: 50,
  stash: { waves: 3, scale: 0.04 },        // holds 3 waves of income; +4% of the stash per hit
  ability: { cooldown: 25, duration: 10 } } // out for 10 s, ready again 25 s after the cast
```

Set `fruit` to one name per level (and the awakening) for the tree's look. The fighter reads the stash live,
so harvesting while he is out weakens him. It is priced by `stashPower` and the payback test, not `power`.
`harry.ts` is the one example.

### Awakening (Rares, and stash units)

```ts
awaken: { name: 'Moonlit Edge', mat: 'petal', cost: 1800, damage: 130, note: '...' },
```

`mat` is the material a world drops (`material.id` in `content/worlds/`). Choose it to send players to the
world you want them to replay. The user decided only the five launch Rares awaken, and AJ & Harry (Tiramisu & Ajolt). The content test
allows awakening on Rares and stash units only.

## 3. Check its power

```bash
npx vitest run -c vitest.unit.config.ts src/client/games/defense/content
```

`sim/power.ts` rates a fully upgraded unit as damage per second per cash spent. It counts area, set-ups
and pay-offs. The test requires each damage unit to sit within ±10% of its rarity's budget:

| Rarity | Budget |
|---|---|
| Rare | 1.00 |
| Epic | 1.25 |
| Legendary | 1.55 |
| Mythic | 1.90 |

An awakened Rare reaches about 1.25, never more. If the test says your unit is at 1.4 against a budget of
1.25, scale its `damage` down by about 1.25 / 1.4. Set-ups are priced high on purpose, because most of
their value goes to the partners that pay them off. A unit that stuns a lot should hit softly.

## 4. Play it

Run the balance tests (see [balance.md](balance.md)). To see the unit with a real team, add it to an
archetype in `sim/teams.ts`. Then run the game and give yourself the unit from the browser console:

```js
const m = window.__defense; m.save.units.mika = { lv: 20, xp: 0, st: 3, tr: null, td: 0, pk: [-1, -1, -1], mg: false, aw: false };
```

## Looks

`look.weapon` picks a model from `view/models.ts`: katana, bow, abacus, staff, fists, kunai, orb,
gauntlets, fan, cannon, lance, parasol, hammer, halo, scythe or chalk. A new weapon is a new `case` in
`unitModel`'s weapon switch.

### Modelled units

A unit can be drawn from a Blender model instead of boxes: set `look.model` in its content file to its file
in `public/defense/units/` (Harry & AJ: `model: 'harry.glb'`). Keep the rest of `look` (colours and so on)
filled in as for any unit: it draws the boxes until the file arrives, and if it never does. No game code changes: the match loads every
unit's model at start; a unit placed before its file arrives is drawn from boxes and swapped once it does
(and stays boxes if the file is missing).

Models are built in Blender from code under `art/blender/units/`. The shared modules do the heavy lifting;
a unit's folder only holds what is its own:

| File | What it is |
|---|---|
| `run.py` | builds any unit: `-- <folder> -export` (the game file) or `-- <folder> -preview` (renders) |
| `lib.py` | scenes, collections, flat/painted materials, rounded boxes, spheres, cylinders |
| `r6.py` | the R6 body (`body`), posing (`aim_arm`), held props (`hand_prop`) |
| `gunner.py` | a long gun held in both hands: `hold_low_ready`, `two_hand_aim`, `muzzle_flash`, `shot` |
| `hero.py` | a one-character unit holding its weapon (the launch roster): `hero_body`, hair/face/weapon helpers, effects (`burst`, `arc_fx`, `ring_fx`), the standard clips with an attack style (`slash`, `reap`, `draw`, `cast`, `punch`, `slam`, `thrust`, `throw`, `blast`), `export_hero`, `preview_hero` |
| `rig.py` | rigging (`rig_actor`, `merge`, `marker`), clips (`clip`, `poses`, `plus`, `hide_at_rest`), `export_scene`, `export_glb` |
| `stage.py` | lights, camera and renders for previews |
| `<unit>/` | its look (`chars.py` etc.), `build.py` (`preview()`), `export.py` (`OUT`, `export_unit(path)`, its clips) |

`run.py` runs all of these into one namespace, so a name defined twice silently takes the later file's value:
give preview-only settings in `build.py` a `PREVIEW_` prefix.

```bash
B="/c/Program Files/Blender Foundation/Blender 5.3/blender.exe"
"$B" -b --factory-startup --python art/blender/units/run.py -- harry_aj -export    # -> public/defense/units/harry.glb
"$B" -b --factory-startup --python art/blender/units/run.py -- harry_aj -preview   # renders of all six tiers
```

Files are Draco-compressed (the decoder ships in `public/draco/`); Harry & AJ is about 290 KB.

Without a Blender install, the `bpy` wheel from PyPI (`pip install bpy`, same version) runs `run.py` too:
`python -c "import sys; sys.argv=['blender','--','kenji','-export']; exec(open('art/blender/units/run.py').read())"`.
That wheel ships without Blender's Draco library, so the file comes out uncompressed; compress it the same way
afterwards with `npx @gltf-transform/cli draco <file> <file> --quantize-position 13 --quantize-normal 9`.

#### A unit on `hero.py`

Most units are one character with a weapon in the right hand. For those, the unit's folder holds only its look:
`chars.py` defines `<unit>(c, loc, yaw, level=None) -> (body, variants, fx)` on `hero_body()`; `export.py` is
`OUT = '<id>.glb'` and `export_unit(path): return export_hero(path, '<id>', <unit>, '<attack style>')`; `build.py`
is `preview_hero(<unit>, <top level>)`. Variants are pieces of the look for a range of levels (a longer blade, a coat);
fx are effects hidden at rest that the attack clip pops (a slash, a flash). Give the top variants a range up to 7
if the unit awakens. `kenji/` is the example.

The game finds a file's nodes by name (studs inside the unit's root, Y up, facing +Z):

| Node | What the game does with it |
|---|---|
| `<unit id>` | the body (Harry: `harry`): turns toward targets; the level pips sit above it |
| any other top-level node with clips | a companion (Harry & AJ: `aj`): stands at its own spot and turns where it stands; the first one is the unit's summoned fighter |
| `<name>_lv<a>to<b>` | shown only while the unit's level is a..b (an outfit that changes with upgrades; Ajit's `ajit_hoodie_lv0to4` / `_lv5to6`, one `ajit_eyes_lv<n>to<n>` per level) |
| `tree1` .. `tree6` | a stash unit's plot and tree per tier; `TREE_TIER` picks one per level, and `tree<n>_fruit<i>` empties mark where fruit hangs (scale = its size) |
| anything else at the top | scenery, shown as it is |

Harry & AJ's parts: `harry_*` and `aj_*` (torso, head, arms, legs), `aj_rifle` with `aj_muzzle` at its end, and
the props `harry_phone` (while AJ is out) and `aj_flash` (on a shot), which rest scaled to nothing.

Materials are flat colours. The game swaps each for the scene's `MaterialLib` material of the same colour,
so a model matches the boxes' lighting. Keep what is on screen at once under about 20k triangles (the exporter
decimates each node to its budget; Harry & AJ: Harry 5k + AJ 7k + the largest tree 7k, one tree shown at a time).

#### A new modelled unit, step by step

1. `art/blender/units/<folder>/`: model the character(s) with `body()` from `r6.py` (pass a palette, add
   hair, face and outfit details on the parts it returns) and any props.
2. `export.py`: `OUT = '<id>.glb'` and `export_unit(path)`: inside `with export_scene() as (scn, work):`, build
   into `work`, `rig_actor('<id>', body_parts('<id>', b, ...), ...)`, key clips with `clip(...)`, then
   `export_glb(path, scn)`. Harry & AJ's `export.py` is a complete example; a gunner gets its aim, recoil and
   flash from `gunner.py`.
3. Optional `build.py` with `preview()` for renders.
4. `run.py -- <folder> -export`, then set `look.model` in the unit's content file.
5. Check it on the dev server at `e2e/harness/anim-viewer.html?unit=<id>`: every clip, the summoned and asleep
   states, each level, at any speed.
6. Try it in a fight at `e2e/harness/unit-lab.html?unit=<id>`: the real rules, any enemy (dropped on the path or
   sent as a real wave), training dummies that never die, and a damage-a-second meter against the rest of the roster.

A look that changes with the level is one variant per range, rigged as its own node under the part that carries it
and named `<actor>_<piece>_lv<a>to<b>` (see `ajit/chars.py` and `ajit/export.py`). Only one variant of each piece
shows at a time, so count triangles on screen per level, not in the file.

#### Rig and animation

`art/blender/units/rig.py` is shared by every modelled unit. A character ("actor") is rigged R6-style, from
rigid parts with no skinning: an actor node → `<actor>_torso` → head and arms; legs hang off the actor. A prop hangs off whatever holds
it (Harry & AJ: `harry_phone` off `harry_armR`, `aj_rifle` off `aj_torso`, `aj_flash` off `aj_rifle`).
`rig_actor` merges each part's objects into one mesh pivoted at its joint, and `clip(actor, name, nodes, keys,
length)` keys a clip as euler/offset/scale keys per part; parts not listed are keyed at rest (`poses` and `plus`
build those keys from whole poses). A prop that only shows in some clips is made with `hide_at_rest` and scaled up
by them. `export_glb` writes the file with every clip as an animation named `<actor>.<clip>`, plus each node's rest
location (and scale) as `rest` / `rest_scale` extras: the exporter's own node transforms come out mid-clip, so the
game resets to these.

In the game, `view/anim.ts` takes it from there: `restPose` puts the nodes at rest, `clipsByActor` sorts the
clips (an actor's own moves are made relative to where the game places it), and an `Actor` per character loops
its state (`idle`, or `summoned` while the ability is out) and fades back to it after a one-shot.
`playClip(model, clip)` plays a clip on every actor that has it and `setUnitState(model, state)` changes the loop; a
clip the file lacks is just skipped. In the `summoned` state, `summoned_<clip>` plays in place of `<clip>` when
the actor has it, and an `attack` never cuts into another one-shot (a jump). The match plays them from the
sim's events (`place`, `upgrade`, `collect`, `summon`, `hit`), so a player joining late doesn't see them
replayed; only `dismiss` comes from the ability running out. It plays:

| Clip | When | Harry & AJ |
|---|---|---|
| `idle` | loops, normally | Harry tips his cap; AJ waits behind the tree at low ready |
| `place` | the unit is placed | Harry drops in |
| `upgrade` | its level goes up | Harry jumps and spins |
| `harvest` | a stash unit's stash is cashed in | Harry cheers |
| `attack` | every shot | AJ raises the rifle to aim and fires: muzzle flash and recoil |
| `summon` | the ability goes out | AJ jumps around the tree to stand in front of it |
| `summoned` | loops while the ability is out | Harry is on his phone; AJ holds his aim out front |
| `summoned_attack` | every shot while out | AJ fires from out front |
| `dismiss` | the ability ends | AJ jumps back behind the tree |
| `doze` | a dozer falls asleep (then the `asleep` loop) | Ajit nods, then flops back, mouth open |
| `asleep` | loops while a dozer naps | Ajit snoozes; the game floats Zs over him |
| `wake` | a dozer wakes (then `idle`) | Ajit jolts up |

`e2e/harness/anim-viewer.html?unit=<id>` (on the dev server) plays any of these on the real model, with a level
picker, an ability toggle and a speed slider.

Clips are keyed per node as `(time, euler, offset[, scale])`, or from whole poses with `poses((t, pose), ...)`;
see `harry_clips` and `aj_clips` in `harry_aj/export.py`.
