// What another game may ask of this one. Every message comes from a peer we can name but not trust: a modified
// client can send anything. These are limits honest play never comes near (a little over the game's own numbers,
// with room for lag), names checked against the game's own tables, and a token bucket for things that only happen
// so often.

import type { Json } from '../../../shared/protocol';
import { AGENTS, WEAPONS, type Agent, type AbKey, type Weapon } from './weapons';

/** a weapon by id, only if it really is one (not 'constructor' or '__proto__') */
export const wpn = (id: string): Weapon | undefined => (Object.hasOwn(WEAPONS, id) ? WEAPONS[id] : undefined);

/** the most one hit with a weapon can do (a knife in the back is 150) */
export const maxHit = (w: Weapon): number => (w.id === 'knife' ? 150 : Math.max(...w.dmg));

/** what a kill message may name as the cause: a weapon, an agent's ability ('nyx:Q'), the Core or a fall; else nothing */
export function killCause(w: Json | undefined): string {
    const s = typeof w === 'string' ? w : '';
    if (wpn(s) || s === 'core' || s === 'fall') return s;
    const m = /^([a-z]+):([CQEX])$/.exec(s);
    return m && Object.hasOwn(AGENTS, m[1]!) ? s : '';
}

/** anyone this close to the target could have hit it, walls or not */
export const CLOSE = 6;
/** a knife from this far (horizontally) on the target's screen, its 7.5 reach plus lag */
export const PEER_KNIFE = 7.5 + 8;
/** a kill counts for whoever hurt the victim this lately (seconds) */
export const HIT_WINDOW = 8;
/** an ability kill counts for whoever cast it this lately (seconds); mines wait for someone to walk by */
export const ABIL_WINDOW = 25, MINE_WINDOW = 200;
/** in deathmatch modes you're back 3 s after dying: no fighter dies twice in less than this (seconds) */
export const KILL_GAP = 2;
/** a cast starts this close to where we see the caster */
export const AB_FROM = 25;
/** how far from the caster's eye an ability's spot can be (the aim range, plus dropping to the floor) */
export const AB_REACH: Record<string, number> = {
    'nyx:E': 215, 'mira:Q': 90, 'grit:Q': 90, 'grit:E': 84, 'grit:X': 122, 'mira:C': 78, 'mira:X': 10, 'ember:C': 10,
};
export const AB_REACH_ANY = 10;
/** things abilities leave behind that one fighter can have at once (Heatwave alone is 7 fires) */
export const MAX_ENTS = 40;
/** a trap goes off on someone this close to it (past its radius) */
export const TRIG_SLACK = 10;
/** the Core is planted this close to where the sim sees the carrier */
export const PLANT_SLACK = 10;

/** how many casts of an ability can come at once, and how fast they come back (a second): a little over the real thing */
export function abLimit(A: Agent, key: AbKey): [number, number] {
    if (key === 'X') return [1, 1 / 30];
    if (key === 'E') return [A.ab.E.free + 1, 2 / A.ab.E.cd];
    return [A.ab[key].max + 1, 1 / 30];
}

/** token buckets by key: `take` says whether one more is allowed now (time in seconds) */
export class Buckets {
    private m = new Map<string, { n: number; t: number }>();
    take(key: string, now: number, cap: number, perSec: number, n = 1): boolean {
        let b = this.m.get(key);
        if (!b) { b = { n: cap, t: now }; this.m.set(key, b); }
        b.n = Math.min(cap, b.n + Math.max(0, now - b.t) * perSec); b.t = now;
        if (b.n < n) return false;
        b.n -= n;
        return true;
    }
    /** everything full again (a new round) */
    reset(): void { this.m.clear(); }
}
