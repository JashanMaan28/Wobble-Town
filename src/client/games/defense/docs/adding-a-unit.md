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
- `shape`: `single`, `circle` (radius), `cone` (angle), `line` (width), or `full` (every enemy in range).
  For `full`, `targets` caps it at that many bolts.
- `hits`: hits per attack. Each one strips a shield point.
- `hybrid: true` lets a ground unit hit flyers.
- `applies`: set-ups (chill, stun, burn, bleed, shock, armorBreak, voidMark, knockback). `every: n` means
  every n-th attack. There are no dice anywhere.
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
gauntlets, fan, cannon, lance, parasol, hammer, halo or scythe. A new weapon is a new `case` in
`unitModel`'s weapon switch.
