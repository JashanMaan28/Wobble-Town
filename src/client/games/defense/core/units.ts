// Making a placed unit. Placing (commands.ts) and co-op mirrors (net/mirror.ts) both go through `newPlaced`, so a
// new field on `Placed` is set in one place, and its mechanics' vars start from their declared values.

import type { TargetMode, UnitDef } from './defs';
import { varsFor } from './mechanics/index';
import type { Placed, State } from './state';
import { levelsOf, unitStats, type Loadout } from './stats';

export interface PlacedInit {
    uid: number;
    owner: string;
    slot: number;
    def: UnitDef;
    load: Loadout;
    x: number;
    z: number;
    level?: number;
    spent?: number;
    mode?: TargetMode;
}

/** the mechanics a unit has at any of its levels (awakened included) */
export function mechanicKeys(def: UnitDef): string[] {
    const keys = new Set<string>();
    for (const l of levelsOf(def, true)) for (const k of Object.keys(l)) keys.add(k);
    return [...keys];
}

export function statsFor(s: State, u: Pick<Placed, 'def' | 'level' | 'load'>): Placed['stats'] {
    return unitStats(u.def, u.level, u.load, { basics: s.rules.basics, range: s.rules.range, hillRange: s.rules.hillRange });
}

export function newPlaced(s: State, o: PlacedInit): Placed {
    const level = o.level ?? 0;
    return {
        uid: o.uid, owner: o.owner, slot: o.slot, def: o.def, load: o.load, x: o.x, z: o.z, level, spent: o.spent ?? 0,
        cd: 0.2, mode: o.mode ?? 'first', attacks: 0, stats: statsFor(s, { def: o.def, level, load: o.load }),
        buff: { damage: 0, speed: 0 }, discount: 0, kills: 0, takedowns: 0, dealt: 0, face: 0,
        vars: varsFor(mechanicKeys(o.def)),
    };
}
