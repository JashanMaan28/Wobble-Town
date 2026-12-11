// What another screen may tell this one. Events arrive with a `from` that can't be faked, but what's in them can:
// a changed client could end the race for everyone, finish at t = 0, kick someone out with a snapshot or bury the
// track in oil. Every screen checks what it's told against what it can see itself:
//
//   over, snap               only from the sim
//   fin                      only for a kart the sender drives (its own, or the bots if it's the sim), and only once
//                            that kart's updates have it round every lap, at a time it could have done it in
//   box                      from the sim, or from someone whose kart is at that box
//   oil, orb                 only with the sender's own hazard ids, dropped at a kart it drives, no faster than items
//                            can come, and only so many alive at once
//   hz (a hazard is gone)    from its owner, the sim, or someone whose kart is right there (they ran into it)
//   state frames             progress can't be further round than the fastest kart could have got by now
//
// Honest screens never trip any of this (see guard.test.ts).

import * as THREE from 'three';
import { ITEM } from './items';
import type { KartMsg } from './net';
import type { Race, Racer } from './race';
import { wrap } from './track';

/** the fastest any kart goes, as a multiple of race.top: a boost (×1.45) in the car with the best boost (×1.12), over its
 *  ×1.05 cap, with room to spare. Nothing honest is ever faster, so nothing honest finishes sooner than this allows. */
export const VMAX_K = 1.9;
/** progress (m) an update may be ahead of what VMAX_K allows by now (the grid is behind the line, so this is spare) */
export const PROGRESS_SPARE = 60;
/** a finish counts once the kart's updates are this close (m) to the full distance */
export const FIN_SLACK = 30;
/** a finish time may be this far ahead of my race clock (s): clocks and the network aren't perfect */
export const FIN_EARLY = 3;
/** ...and is moved up to no more than this far behind it (s): news of a finish is sent the moment it happens */
export const FIN_LATE = 4;
/** a finish claim waiting for the kart's updates to get round is dropped after this long (s of race time) */
export const FIN_WAIT = 20;
/** how far (m) from a kart its hazard may appear: the drop point, plus how far the fastest kart goes in this long (s) */
export const HZ_NEAR = 25, HZ_LAG = 0.5;
/** live hazards (oil + orbs) one kart's driver may have out per kart they drive, and on the track in all */
export const HZ_PER_KART = 10, HZ_TOTAL = 96;
/** items come no faster than a box roll each: a kart may drop HZ_BURST at once, then one every HZ_EVERY s */
export const HZ_BURST = 2, HZ_EVERY = 1;
/** how close (m) a kart must be to a box to have taken it, or to a hazard to have run into it */
export const BOX_NEAR = ITEM.boxR + 20, HIT_NEAR = ITEM.orbR + 25;
/** most entries of each kind a snapshot may carry */
export const SNAP_MAX = 64;

type V3 = { x: number; y: number; z: number };
const dist = (a: V3, b: V3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** the fastest any kart in this race goes (m/s) */
export const vmax = (top: number): number => top * VMAX_K;
/** the soonest anyone could finish (s): every lap at full speed */
export const minRaceTime = (laps: number, len: number, top: number): number => (laps * len) / vmax(top);
/** the furthest round anyone could be after `raceT` s */
export const maxProgress = (raceT: number, top: number): number => Math.max(0, raceT) * vmax(top) + PROGRESS_SPARE;

/** does `from` drive kart k? A player their own; the sim the bots */
export function drives(k: Pick<Racer, 'human' | 'id'>, from: string, simId: string): boolean {
    return k.human ? k.id === from : !!simId && from === simId;
}

/** whose hazard is this: ids are `<peer id>:<n>` (Race.hzPrefix) */
export const hazardOf = (id: string, from: string): boolean => id.startsWith(from + ':');

export class KartGuard {
    /** finish claims waiting for the kart's updates to get round: ridx → the claimed time and my race clock when it came */
    private pending = new Map<number, { t: number; at: number }>();
    /** per kart: items left to drop now, and when that was worked out (race time) */
    private buckets = new Map<number, { n: number; at: number }>();

    constructor(readonly race: Race, readonly simId: () => string) {}

    isSim(from: string): boolean { return !!from && from === this.simId(); }

    /** the karts `from` drives that are still racing */
    driven(from: string): Racer[] {
        const sim = this.simId();
        return this.race.racers.filter((k) => !k.left && drives(k, from, sim));
    }

    /** a progress figure from kart k's update, made sane: a number, and no further round than anyone could be by now */
    progress(p: number, prev: number): number {
        if (!Number.isFinite(p)) return Number.isFinite(prev) ? prev : 0;
        return Math.min(p, maxProgress(this.race.raceT, this.race.top));
    }

    // ---------- finishes ----------
    /**
     * `from` says kart i finished at t. Returns the time to finish it at now, or null: not now (it may still count once
     * the kart's updates get round, see recheck) or never.
     */
    finish(from: string, i: number, t: number): number | null {
        const race = this.race, k = race.racers[i];
        if (!k || k.local || k.left || k.finished || !drives(k, from, this.simId())) return null;
        if (race.phase === 'countdown' || !Number.isFinite(t)) return null;
        if (t < minRaceTime(race.laps, race.track.len, race.top) || t > race.raceT + FIN_EARLY) return null;
        this.pending.set(i, { t, at: race.raceT });
        return this.recheck(i);
    }

    /** kart i's updates moved on: does its waiting finish count now? */
    recheck(i: number): number | null {
        const race = this.race, k = race.racers[i], c = this.pending.get(i);
        if (!c) return null;
        if (!k || k.left || k.finished || race.raceT - c.at > FIN_WAIT) { this.pending.delete(i); return null; }
        const prog = k.remote?.last?.progress ?? k.progress;
        if (!(prog >= race.laps * race.track.len - FIN_SLACK)) return null;
        this.pending.delete(i);
        return Math.max(c.t, c.at - FIN_LATE);
    }

    /** there's a finish claim for kart i still waiting */
    waiting(i: number): boolean { return this.pending.has(i); }

    // ---------- item boxes ----------
    /** `from` says box b was taken */
    box(from: string, b: number): boolean {
        if (!Number.isInteger(b) || b < 0 || b >= this.race.boxActive.length) return false;
        if (this.isSim(from)) return true;
        const at = this.race.boxPos(b);
        return this.driven(from).some((k) => dist(k.pos, at) < BOX_NEAR);
    }

    // ---------- hazards ----------
    /** how far from its kart a hazard may appear (m) */
    near(): number { return HZ_NEAR + vmax(this.race.top) * HZ_LAG; }

    /**
     * `from` dropped oil (owner null: whichever of its karts is nearest) or fired an orb (owner = the kart) at p.
     * Returns the kart it came from, or null if it's refused.
     */
    hazard(from: string, id: string, p: V3, owner: number | null): Racer | null {
        const race = this.race;
        if (race.phase === 'countdown' || !hazardOf(id, from)) return null;
        if (race.oils.some((o) => o.id === id) || race.orbs.some((o) => o.id === id)) return null;
        const mine = this.driven(from);
        const cands = owner === null ? mine : mine.filter((k) => k.ridx === owner);
        let k: Racer | null = null, best = this.near();
        for (const c of cands) { const d = dist(c.pos, p); if (d < best) { best = d; k = c; } }
        if (!k) return null;
        // not too many alive at once
        const live = race.oils.filter((o) => hazardOf(o.id, from)).length + race.orbs.filter((o) => hazardOf(o.id, from)).length;
        if (live >= HZ_PER_KART * Math.max(1, mine.length) || race.oils.length + race.orbs.length >= HZ_TOTAL) return null;
        // no faster than items come
        const now = race.raceT, b = this.buckets.get(k.ridx) ?? { n: HZ_BURST, at: now };
        b.n = Math.min(HZ_BURST, b.n + Math.max(0, now - b.at) / HZ_EVERY); b.at = now;
        this.buckets.set(k.ridx, b);
        if (b.n < 1) return null;
        b.n -= 1;
        return k;
    }

    /** an orb's velocity, no faster than any orb is fired */
    orbVel(v: THREE.Vector3): THREE.Vector3 {
        const cap = Math.max(this.race.top * 1.6, vmax(this.race.top) + 55), s = v.length();
        return s > cap ? v.multiplyScalar(cap / s) : v;
    }

    /** `from` says hazard id is gone: its owner, the sim, or someone whose kart just ran into it */
    hazardGone(from: string, id: string): boolean {
        if (this.isSim(from) || hazardOf(id, from)) return true;
        const race = this.race, h = race.oils.find((o) => o.id === id) ?? race.orbs.find((o) => o.id === id);
        if (!h) return false;
        const reach = HIT_NEAR + vmax(race.top) * HZ_LAG;
        return this.driven(from).some((k) => dist(k.pos, h.p) < reach);
    }

    /** an oil slick's life from a snapshot, no longer than a slick lasts */
    static oilLife(life: number): number { return Math.max(0, Math.min(ITEM.oilLife, life)); }
}

/** what an event does to the scene, besides the race */
export interface EventOut {
    /** the race is over (the sim said so) */
    over(): void;
    /** box b was taken: show it */
    box(b: number): void;
    /** a snapshot came in (the kart being watched may have gone) */
    snapped(): void;
}

/** an event from `from`, applied to the race only as far as they may say it (see the top of this file) */
export function applyEvent(G: KartGuard, m: KartMsg, from: string, out: EventOut): void {
    const race = G.race, sim = G.isSim(from), V = THREE.Vector3;
    switch (m.k) {
        case 'oil': { const p = new V(...m.p); if (G.hazard(from, m.id, p, null)) race.addOil(m.id, p, race.track.nearest(p, wrap(m.i))); break; }
        case 'orb': {
            const p = new V(...m.p), k = G.hazard(from, m.id, p, m.o);
            if (k) race.addOrb(m.id, p, G.orbVel(new V(...m.v)), race.track.nearest(p, wrap(m.i)), k.ridx);
            break;
        }
        case 'hz': if (G.hazardGone(from, m.id)) race.removeHazard(m.id); break;
        case 'box': if (race.boxActive[m.b] && G.box(from, m.b)) { race.takeBox(m.b); out.box(m.b); } break;
        case 'fin': { const t = G.finish(from, m.i, m.t); if (t !== null) race.finish(race.racers[m.i], t); break; }
        case 'over': if (sim) out.over(); break;
        case 'snap': {
            // the sim's catch-up for a new watcher; it never finishes or removes a kart this screen drives
            if (!sim) break;
            for (const [i, t] of m.fin.slice(0, SNAP_MAX)) { const k = race.racers[i]; if (k && !k.local && !k.finished) race.finish(k, t); }
            for (const i of m.left.slice(0, SNAP_MAX)) { const k = race.racers[i]; if (k && !k.local) race.remove(k); }
            for (const b of m.box.slice(0, SNAP_MAX)) race.takeBox(b);
            for (const o of m.oil.slice(0, SNAP_MAX)) {
                if (race.oils.length + race.orbs.length >= HZ_TOTAL) break;
                const p = new V(...o.p); race.addOil(o.id, p, race.track.nearest(p, wrap(o.i)), KartGuard.oilLife(o.life));
            }
            for (const o of m.orb.slice(0, SNAP_MAX)) {
                const k = race.racers[o.o];
                if (!k || race.oils.length + race.orbs.length >= HZ_TOTAL) continue;
                const p = new V(...o.p); race.addOrb(o.id, p, G.orbVel(new V(...o.v)), race.track.nearest(p, wrap(o.i)), k.ridx);
            }
            if (m.over) out.over();
            out.snapped();
            break;
        }
    }
}
