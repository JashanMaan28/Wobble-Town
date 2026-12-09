// Where a unit may go and what it costs. Reach from your character is checked by the player code (../player),
// not here: the rules only know the map.

import type { MapDef, Rect, UnitDef } from './defs';
import type { Placed, PlayerState, State } from './state';
import type { Loadout } from './stats';

/** units can't stand closer than this to each other */
export const SPACING = 3.2;
/** nor closer than this to the edge of a path */
export const PATH_CLEAR = 1.2;

export const inRect = (r: Rect, x: number, z: number): boolean => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;

export const hillAt = (hills: MapDef['hills'], x: number, z: number): Rect | null => hills.find((h) => inRect(h, x, z)) ?? null;

/** a unit's placement cap for this player: its own, or the one its trait gives */
export const capOf = (def: UnitDef, load: Loadout, basics: boolean): number => (!basics && load.bonus.cap !== null ? load.bonus.cap : def.cap);

/** the price of placing a unit */
export function placeCost(s: State, def: UnitDef, load: Loadout): number {
    const own = s.rules.basics ? 0 : load.bonus.cost;
    return Math.round(def.levels[0]!.cost * s.rules.cost * (1 - own));
}

/** the price of the next upgrade, or null at the top */
export function upgradeCost(s: State, u: Placed): number | null {
    return upgradeCostAt(s, u, u.level);
}

/** the price of going from `level` to the one after it, for unit `u` (null at the top) */
export function upgradeCostAt(s: State, u: Placed, level: number): number | null {
    const ls = u.load.awakened && !s.rules.basics && u.def.awaken ? [...u.def.levels, u.def.awaken] : u.def.levels;
    const next = ls[level + 1];
    if (!next) return null;
    const own = s.rules.basics ? 0 : u.load.bonus.cost;
    return Math.round(next.cost * s.rules.cost * (1 - own) * (1 - u.discount));
}

export const isFarm = (def: UnitDef): boolean => def.kind === 'farm' || def.kind === 'stash';

export type PlaceCheck = { ok: true; cost: number } | { ok: false; why: string };

/** can player `p` put the unit in team slot `slot` at (x, z)? */
export function canPlace(s: State, p: PlayerState, slot: number, x: number, z: number): PlaceCheck {
    const load = p.team[slot];
    if (!load) return { ok: false, why: 'Empty slot' };
    const def = s.o.catalog.unit(load.unit);
    if (!def) return { ok: false, why: 'Unknown unit' };
    if (s.phase === 'won' || s.phase === 'lost') return { ok: false, why: 'The match is over' };
    if (s.rules.noFarms && isFarm(def)) return { ok: false, why: 'Farms are off in this match' };
    let mine = 0, same = 0;
    for (const u of s.units) if (u.owner === p.id) { mine++; if (u.def.id === def.id) same++; }
    if (same >= capOf(def, load, s.rules.basics)) return { ok: false, why: `${def.name}: ${capOf(def, load, s.rules.basics)} at most` };
    if (mine >= s.rules.maxPlaced) return { ok: false, why: `${s.rules.maxPlaced} units at most in this match` };
    const m = s.map;
    if (!inRect(m.bounds, x, z)) return { ok: false, why: 'Off the map' };
    if (m.blocked.some((r) => inRect(r, x, z))) return { ok: false, why: "Can't build there" };
    const hill = hillAt(s.hills, x, z);
    if (def.terrain === 'hill' && !hill) return { ok: false, why: 'Goes on a hill' };
    if (def.terrain === 'ground' && hill) return { ok: false, why: 'Goes on the ground' };
    for (const path of s.paths) if (path.distTo(x, z) < m.pathHalf + PATH_CLEAR) return { ok: false, why: 'Too close to the path' };
    for (const u of s.units) if ((u.x - x) ** 2 + (u.z - z) ** 2 < SPACING * SPACING) return { ok: false, why: 'Too close to another unit' };
    const cost = placeCost(s, def, load);
    if (p.cash < cost) return { ok: false, why: `Needs ${cost} cash` };
    return { ok: true, cost };
}
