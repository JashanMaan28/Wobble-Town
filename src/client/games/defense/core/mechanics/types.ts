// Mechanics: what a unit does beyond "hit the enemy in front of it". A stash tree, a summoned fighter, falling
// asleep. Each mechanic is one module in this folder that owns everything about itself: the field it adds to a
// unit's levels, the numbers it keeps on a placed unit, its hooks into the sim, the buttons on the unit card, the
// looping animation states it drives, how it changes the unit's power rating and what the balance bot does with it.
// The sim, co-op, card, power, bot and viewer loop over `MECHANICS` (index.ts); per-action sounds are still named in
// match.ts. See docs/adding-a-mechanic.md.
//
// Pure rules: no three.js, no DOM, no clock, no Math.random (a mechanic that rolls uses `roll` in util.ts).

import type { Placed, State } from '../state';
import type { LevelStats } from '../stats';

/**
 * The level field each mechanic adds, keyed by the field's name. Every mechanic module fills itself in here:
 *
 *     declare module './types' { interface MechanicSpecs { sleep: SleepSpec } }
 *
 * so `UnitLevel.sleep` is typed without defs.ts knowing about sleep. A level's spec carries over to the levels
 * after it, like every other field.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-interface
export interface MechanicSpecs {}
export type MechanicKey = keyof MechanicSpecs;

/** the specs in play at one level, every mechanic's that the unit has by then */
export type MechSpecs = { [K in MechanicKey]?: MechanicSpecs[K] };

/** a number a mechanic keeps on a placed unit, in `u.vars[name]` */
export interface MechanicVar {
    /** its value when the unit is placed */
    init: number;
    /** decimals it is sent to co-op players with (default 1) */
    net?: number;
}

/** a button on the unit card (only its owner sees it) */
export interface MechanicAction<S> {
    /** the button's text right now: "Harvest · 340", "AJ · 12s" */
    label: (u: Placed, spec: S, s: State) => string;
    /** lit; the `act` command refuses the action while this is false, so `run` needn't check it again */
    ready: (u: Placed, spec: S, s: State) => boolean;
    /** do it (only called when `ready`); an `{ ok: false, why }` is shown to the player */
    run: (s: State, u: Placed, spec: S) => { ok: true } | { ok: false; why: string };
    /** the card button's look */
    tone?: 'sun' | 'leaf' | 'sky' | 'grape';
    icon?: 'coins' | 'fast' | 'sparkle' | 'up';
}

/**
 * A looping animation state the unit is in while `when` holds, with clips played as it starts and ends. The view
 * checks these every frame against the unit's vars, so they work the same on co-op mirrors, which only see
 * snapshots. The first state that holds wins; none holding means `idle`.
 */
export interface MechanicState {
    state: string;
    when: (u: Placed) => boolean;
    /** played once as the state starts / ends (a file without the clip just skips it) */
    enter?: string;
    exit?: string;
    /** put a unit in this state for good, for the anim viewer (set its vars so `when` holds) */
    pose: (u: Placed) => void;
}

/** how a mechanic changes the unit's power rating (sim/power.ts). Every part is optional. */
export interface MechanicPower<S> {
    /** damage added to each hit, on average */
    damage?: (spec: S, ls: LevelStats) => number;
    /** seconds added to each attack, on average, when it can't attack (naps, reloads) */
    downtime?: (spec: S, ls: LevelStats) => number;
    /** the share of the time it fights at all (a fighter out 10 s in 25: 0.4) */
    share?: (spec: S, ls: LevelStats) => number;
    /** the share of its price that buys damage (a stash unit's other part buys a farm) */
    costShare?: number;
}

/** what the balance bot (sim/autoplayer.ts) knows when it plays a unit's mechanic */
export interface BotView {
    me: string;
    /** cash the bot is saving towards (0: nothing) */
    need: number;
    /** between waves */
    quiet: boolean;
    act: (u: Placed, action: string) => void;
}

export interface Mechanic<K extends MechanicKey = MechanicKey> {
    /** the level field it reads; also its name */
    key: K;
    /** the numbers it keeps on a placed unit. Names are shared by every mechanic, so make them specific. */
    vars?: Record<string, MechanicVar>;
    /** every tick, before the unit attacks (count timers down here) */
    tick?: (s: State, u: Placed, spec: MechanicSpecs[K], dt: number) => void;
    /** false: the unit doesn't attack this tick (asleep, its fighter isn't out) */
    ready?: (u: Placed, spec: MechanicSpecs[K]) => boolean;
    /** after each attack */
    attacked?: (s: State, u: Placed, spec: MechanicSpecs[K]) => void;
    /** flat damage added to every hit (before the unit's own multipliers) */
    hitBonus?: (u: Placed, spec: MechanicSpecs[K]) => number;
    /** at the end of each wave. Return true if it took the unit's income (the farm pay doesn't go to the wallet). */
    wave?: (s: State, u: Placed, spec: MechanicSpecs[K]) => boolean;
    /** the unit is sold */
    sold?: (s: State, u: Placed, spec: MechanicSpecs[K]) => void;
    /** unit card buttons, by action name (the `act` command names one); the first two get the C and V keys */
    actions?: Record<string, MechanicAction<MechanicSpecs[K]>>;
    /** a bar on the unit card (the tree filling up) */
    bar?: (u: Placed, spec: MechanicSpecs[K], s: State) => { label: string; have: number; cap: number } | null;
    /** lines for the unit card */
    card?: (u: Placed, spec: MechanicSpecs[K], s: State) => string[];
    /** one line for the Units page, about what this level of it does */
    describe?: (spec: MechanicSpecs[K]) => string;
    /** looping animation states, in priority order */
    states?: MechanicState[];
    /** clips the view plays on this mechanic's events: { collect: 'harvest' } */
    clips?: Record<string, string>;
    power?: MechanicPower<MechanicSpecs[K]>;
    /** what the balance bot does with it each tick */
    bot?: (s: State, u: Placed, spec: MechanicSpecs[K], bot: BotView) => void;
}
