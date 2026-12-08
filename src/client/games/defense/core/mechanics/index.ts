// Every mechanic, in priority order (the first looping state that holds is the one shown). A new mechanic is a
// module in this folder plus one line here (add at the end: the order is also state priority and the C/V keys).
// See docs/adding-a-mechanic.md.

import { sleep } from './sleep';
import { stash } from './stash';
import { summon } from './summon';
import type { Mechanic, MechanicKey, MechanicVar, MechSpecs } from './types';

export * from './types';
export { emit, roll } from './util';
export { harvest, stashCap, STASH_FILL, STASH_DAMAGE_SHARE, type StashSpec } from './stash';
export type { SummonSpec } from './summon';
export type { SleepSpec } from './sleep';

/** a mechanic with its spec type forgotten, for code that loops over all of them */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyMechanic = Mechanic<any>;

export const MECHANICS: readonly AnyMechanic[] = [stash, summon, sleep];

export const MECHANIC_BY_KEY: ReadonlyMap<string, AnyMechanic> = new Map(MECHANICS.map((m) => [m.key, m]));

/** a mechanic in play on a unit, with its spec at the unit's level */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export interface MechUse { m: AnyMechanic; spec: any }

/** the mechanics a level's specs switch on, in priority order */
export function mechUses(specs: MechSpecs): MechUse[] {
    const out: MechUse[] = [];
    for (const m of MECHANICS) {
        const spec = (specs as Record<string, unknown>)[m.key];
        if (spec) out.push({ m, spec });
    }
    return out;
}

/** every var the mechanics a unit can ever have keep, with their starting values */
export function varsFor(keys: Iterable<MechanicKey | string>): Record<string, number> {
    const out: Record<string, number> = {};
    for (const k of keys) for (const [name, v] of Object.entries(MECHANIC_BY_KEY.get(k)?.vars ?? {})) out[name] = v.init;
    return out;
}

/** every mechanic var, by name (for the co-op snapshot) */
export const ALL_VARS: ReadonlyMap<string, MechanicVar> = new Map(MECHANICS.flatMap((m) => Object.entries(m.vars ?? {})));
