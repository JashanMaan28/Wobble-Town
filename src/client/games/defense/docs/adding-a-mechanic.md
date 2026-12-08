# Adding a mechanic

A mechanic is anything a unit does beyond "hit what's in range": a stash tree, a summoned fighter, naps. It's a
level field (`sleep: { chance, dur }`) that a unit opts into, and one module that owns everything about it. The sim,
co-op, card, power, bot and viewer loop over the mechanics, so a new mechanic touches:

1. `core/mechanics/<name>.ts`: the rules, card, states, power and bot (below).
2. `core/mechanics/index.ts`: one line in `MECHANICS`. Its place in the list matters: it's the priority of looping
   states, the order hooks run and card lines show, and which actions get the C and V keys (the first two). Add new
   mechanics at the end, or existing units' keys move.
3. Optionally `view/mechanics.ts`: what it looks like, if more than clips (a tree, Zs, a box stand-in).
4. A test with `duel` (`sim/testkit.ts`), and a row in the mechanics table in [adding-a-unit.md](adding-a-unit.md).
5. If its actions should make a sound or an effect: a line in `match.ts` (`onEvents`, the `'act'` branch). Today
   only `summon`, `collect`, `sleep` and `wake` have one; anything else is silent.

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
            // the `act` command refuses the action while this is false, so `run` needn't check it again
            ready: (u, spec, s) => (u.vars.shieldCd ?? 0) <= 0,
            run: (s, u, spec) => { u.vars.shieldCd = 20; return { ok: true }; },   // or { ok: false, why: '...' }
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
every client and the balance bot agree. Two things follow: the roll only changes when the unit attacks (roll in
`attacked`, not `tick`, or it's the same number every tick), and two rolls in one hook need different salts.

Vars reach co-op players rounded to `net` decimals (default 1). A `when` that compares a var to an exact threshold
can miss on their screens: keep state vars as timers counting down to 0 (`when: v > 0`), or raise `net`.

### Events

`emit(s, u, 'name')` pushes `{ k: 'act', uid, owner, act: 'name' }`. A successful action emits its own name. The
match plays `clips[name]` (and a sound, for the names `match.ts` knows), the viewer shows them, and
`duel(...).acts[name]` counts them. Action names are looked up across all of a unit's mechanics, so keep them
unique.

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
