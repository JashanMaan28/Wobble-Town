# Adding a mechanic

A mechanic is anything a unit does beyond "hit what's in range": a stash tree, a summoned fighter, naps. It's a
level field (`sleep: { chance, dur }`) that a unit opts into, and one module that owns everything about it. The
rest of the game loops over the mechanics and never names one, so a new mechanic touches:

1. `core/mechanics/<name>.ts`: the rules, card, states, power and bot (below).
2. `core/mechanics/index.ts`: one line in `MECHANICS` (its order is the priority of its looping states).
3. Optionally `view/mechanics.ts`: what it looks like, if more than clips (a tree, Zs, a box stand-in).
4. A test with `duel` (`sim/testkit.ts`), and a row in the mechanics table in [adding-a-unit.md](adding-a-unit.md).

Then any unit can use it from its content file.

## The module

```ts
// core/mechanics/shield.ts
import type { Mechanic } from './types';
import { emit } from './util';

export interface ShieldSpec { every: number; dur: number }
// the level field: `UnitLevel.shield` is typed from here, defs.ts doesn't change
declare module './types' { interface MechanicSpecs { shield: ShieldSpec } }

export const shield: Mechanic<'shield'> = {
    key: 'shield',
    // numbers it keeps on a placed unit, in u.vars. Names are shared by every mechanic: make them specific.
    // `net` is how many decimals co-op snapshots send (default 1).
    vars: { shieldUp: { init: 0 }, shieldCd: { init: 0 } },
    tick: (s, u, spec, dt) => { /* count timers down; emit(s, u, 'shieldDown') when something ends */ },
    ready: (u) => true,            // false: the unit doesn't attack this tick
    attacked: (s, u, spec) => {},  // after each attack
    hitBonus: (u, spec) => 0,      // flat damage added to each hit
    wave: (s, u, spec) => false,   // end of a wave; true = it took the unit's income (the wallet gets none)
    sold: (s, u, spec) => {},
    actions: {                     // unit card buttons; the `act` command runs them. The first two get C and V.
        raise: {
            label: (u) => 'Raise shield',
            ready: (u, spec, s) => (u.vars.shieldCd ?? 0) <= 0,
            run: (s, u, spec) => ({ ok: true }),   // or { ok: false, why: 'shown to the player' }
            tone: 'sky', icon: 'sparkle',
        },
    },
    bar: (u, spec) => null,        // a bar on the card: { label, have, cap }
    card: (u, spec) => [],         // lines on the card
    describe: (spec) => 'Shield every 5 hits',   // one line per level on the Units page
    // looping animation states, checked every frame from the vars (so co-op mirrors show them too)
    states: [{ state: 'shielded', when: (u) => (u.vars.shieldUp ?? 0) > 0, enter: 'shield', exit: 'unshield',
               pose: (u) => { u.vars.shieldUp = 1e9; } }],   // pose: put it in the state, for the unit viewer
    clips: { raise: 'shield' },    // clips to play on its events (actions and emitted transitions)
    power: { downtime: (spec) => 0, damage: (spec, ls) => 0, share: (spec) => 1, costShare: 1 },
    bot: (s, u, spec, b) => { /* b.act(u, 'raise') when the balance bot should */ },
};
```

Every part is optional. The rules are pure: no three.js, no DOM, no clock and no `Math.random`. A mechanic that
rolls uses `roll(s, u, salt)` from `util.ts`, which is seeded from the match, the unit and its attack count, so
every client and the balance bot agree.

### Events

`emit(s, u, 'name')` pushes `{ k: 'act', uid, owner, act: 'name' }`. A successful action emits its own name. The
match plays `clips[name]` and its sound, the viewer shows them, and `duel(...).acts[name]` counts them.

### Power

`power()` (`sim/power.ts`) folds every mechanic in:

- **dps** = (damage + Σ `damage`) × hits × area ÷ (cooldown + Σ `downtime`) × Π `share`
- **cost** = spent × Π `costShare`

Price it so the content test passes for every unit that uses it, and check the curve with `npm run power -- <id>`.

## The view

```ts
// view/mechanics.ts
const shieldView: ViewMechanic = {
    key: 'shield',
    build: (lib, m, def) => { /* add stand-in parts; m.modelled tells you whether the file draws it */ },
    sync: (lib, m, u, spec, t) => { /* every frame; keep what you make in m.mech.shield */ },
};
// and add it to VIEW_MECHANICS
```

Looping states and their clips need nothing here: `syncUnitView` (`view/unitView.ts`) plays any mechanic's
`states` on any unit. A view only adds things a model file can't carry (Zs over the head) or box stand-ins.

## Checklist

- [ ] `vars` names don't clash with another mechanic's (the content test checks).
- [ ] Timers only count down in `tick`; transitions `emit` an event.
- [ ] Each state has a `pose`, so the unit viewer can show it.
- [ ] `power` hooks make the units that use it pass the budget test.
- [ ] A `bot` hook if it has actions, or the balance bot never uses them.
- [ ] A `duel` test of its behaviour.
- [ ] A row in the mechanics table in adding-a-unit.md, and a line in the unit skill.
