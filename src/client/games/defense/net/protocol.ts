// What players send each other in a Wobble Defense room. The sim runs the match; everyone else keeps a mirror
// of its State, filled from snapshots, so drawing is the same everywhere and a new sim can simply carry on
// from its mirror when the old one leaves. Commands go to the sim, which applies them and shows the result
// in its next snapshot.

import type { Command } from '../core/commands';
import type { MatchEvent, MatchReport } from '../core/state';
import type { Loadout } from '../core/stats';
import type { TargetMode } from '../core/defs';

/** what the sim has chosen to play next */
export interface Selection {
    mode: 'story' | 'infinite' | 'challenge';
    world: string;
    act: string | null;
    hard: boolean;
    /** Heat curses (modifier ids) */
    curses: string[];
    /** challenge key "rotation:slot" and its modifier */
    challenge: string | null;
    mod: string | null;
}

export interface PlayerInfo { id: string; name: string; team: Loadout[] }

/** an enemy in a snapshot: id, def, path, dist, hp, max, shield, flags, phase, wave, scale×100 */
export type SnapEnemy = [number, string, number, number, number, number, number, number, number, number, number];
/** a placed unit: uid, owner, slot, x, z, level, spent, mode, kills, dealt, stash, summon cooldown, summon time left */
/** uid, owner, slot, x, z, level, spent, mode, kills, dealt, stash, abil, active, sleep (missing from older peers) */
export type SnapUnit = [number, string, number, number, number, number, number, TargetMode, number, number, number, number, number, number?];

export const F_FLYING = 1, F_FROZEN = 2, F_STUNNED = 4, F_BURNING = 8, F_SHOCKED = 16, F_CHILLED = 32, F_BLEEDING = 64, F_MARKED = 128;

export interface Snapshot {
    t: 'snap';
    /** sim time, phase, wave, waves, seconds to the next wave, spawns still to come */
    time: number; ph: 'prep' | 'run' | 'won' | 'lost'; wv: number; ws: number; nx: number; sl: number;
    base: number; bmax: number;
    /** per player: cash and skip vote */
    cash: Record<string, number>; skip: string[];
    e: SnapEnemy[];
    /** units, only when they changed */
    u?: SnapUnit[];
    /** what happened since the last snapshot, for effects and sounds */
    ev: MatchEvent[];
}

export type Msg =
    | { t: 'hello'; name: string; team: Loadout[] }
    | { t: 'sel'; sel: Selection }
    | { t: 'go'; sel: Selection; seed: number; players: PlayerInfo[] }
    | { t: 'join'; player: PlayerInfo }
    | { t: 'cmd'; cmd: Command }
    | Snapshot
    | { t: 'end'; report: MatchReport; waves: number }
    | { t: 'hub' }
    | { t: 'say'; text: string }
    /** I summoned a Mythic (everyone shows it with my name: no free text from players) */
    | { t: 'mythic' }
    | { t: 'av'; p: [number, number, number, number, number] };

export const isMsg = (d: unknown): d is Msg => !!d && typeof d === 'object' && typeof (d as { t?: unknown }).t === 'string';

/** check a team that arrived over the network: at most 6 known units with sane numbers */
export function cleanTeam(v: unknown, known: (id: string) => boolean): Loadout[] {
    if (!Array.isArray(v)) return [];
    const out: Loadout[] = [];
    for (const x of v.slice(0, 6)) {
        if (!x || typeof x !== 'object') continue;
        const o = x as Record<string, unknown>, b = (o.bonus && typeof o.bonus === 'object' ? o.bonus : {}) as Record<string, unknown>;
        if (typeof o.unit !== 'string' || !known(o.unit) || out.some((l) => l.unit === o.unit)) continue;
        const n = (k: unknown, lo: number, hi: number, d: number) => (typeof k === 'number' && isFinite(k) ? Math.max(lo, Math.min(hi, k)) : d);
        const ex = b.execute as { below?: unknown; bonus?: unknown } | null | undefined;
        out.push({
            unit: o.unit, level: Math.floor(n(o.level, 1, 50, 1)), stars: Math.floor(n(o.stars, 1, 5, 1)), awakened: o.awakened === true,
            bonus: {
                damage: n(b.damage, 0, 1, 0), speed: n(b.speed, 0, 0.5, 0), range: n(b.range, 0, 0.5, 0), cost: n(b.cost, 0, 0.3, 0),
                income: n(b.income, 0, 0.5, 0), killCash: n(b.killCash, 0, 0.5, 0), vsBoss: n(b.vsBoss, 0, 0.5, 0),
                execute: ex && typeof ex === 'object' ? { below: n(ex.below, 0, 0.5, 0), bonus: n(ex.bonus, 0, 0.5, 0) } : null,
                cap: b.cap === 1 ? 1 : null,
            },
        });
    }
    return out;
}
