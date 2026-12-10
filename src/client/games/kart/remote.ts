// Drawing other screens' karts. Updates arrive up to 30 times a second (10 over a relay link), late and
// sometimes out of order. A kart is drawn where it is now, not where it was: the newest update is predicted
// forward by its velocity (the old game's forward prediction, so karts don't lag behind at 150 mph), on the
// sender's own clock so network jitter doesn't shake it. When a new update moves that prediction, the jump
// is kept as an offset that melts away over a few frames, so the kart glides instead of snapping.

import { angDiff, clamp } from '../../engine/math';
import { CAR_IDS } from './cars';
import type { Racer } from './race';
import type { Track } from './track';

/** one kart's state as its owner sends it */
export interface KartState {
    ridx: number;
    /** the sender's clock (s) when this was taken */
    t: number;
    x: number; y: number; z: number;
    h: number; speed: number; vx: number; vz: number; vy: number;
    /** 1 air, 2 drifting, 4 boosting, 8 spun out, 16 shield, 32 finished */
    flags: number;
    driftDir: number; tier: number;
    progress: number; lap: number; idx: number;
    /** the car it drives: its place in CARS (cars.ts) */
    car?: number;
}

export const F_AIR = 1, F_DRIFT = 2, F_BOOST = 4, F_SPIN = 8, F_SHIELD = 16, F_FIN = 32;

/** furthest an update is predicted forward (s) */
export const MAX_AGE = 0.35;
/** an offset bigger than this is a teleport (a reset), not a correction */
const SNAP = 18;
/** how fast a correction melts away (per second, as in the old game's smoothing) */
const MELT = 14;
/** an update this much older than the newest (s) is on a clock that went back (a new sender), not just late */
export const RESTART_BEHIND = 1;
/** an update this much newer than the newest (s): the sender was away or their clock jumped */
export const RESTART_AHEAD = 5;

export interface Pose { x: number; y: number; z: number; h: number }

export class RemoteKart {
    last: KartState | null = null;
    prev: KartState | null = null;
    /** local clock minus sender clock, the smallest seen (the fastest an update ever came) */
    private off = Infinity;
    /** how much further ahead to draw: half the round trip (s) */
    lead = 0;
    /** the correction being melted away */
    private err = { x: 0, y: 0, z: 0, h: 0 };
    private lastNow = -1;

    /** who the updates came from: their times are on the sender's own clock */
    private src: string | null = null;

    /**
     * An update from `from` arrived at local time `now` (s). Older ones than the newest are dropped. When updates
     * start coming from someone else (the sim changed: a bot is driven on another screen, on another clock) or the
     * sender's clock jumps (they reloaded), the old clock means nothing: start again from this update, keeping where
     * the kart is drawn now as a correction that melts away, so it glides across instead of jumping.
     */
    push(s: KartState, now: number, from: string): boolean {
        let was: Pose | null = null;
        if (this.last && (from !== this.src || s.t < this.last.t - RESTART_BEHIND || s.t > this.last.t + RESTART_AHEAD)) {
            was = this.drawn(now);
            this.last = this.prev = null; this.off = Infinity; this.err = { x: 0, y: 0, z: 0, h: 0 };
        }
        this.src = from;
        const sample = now - s.t;
        if (sample < this.off) this.off = sample;
        else this.off += (sample - this.off) * 0.02;   // creep up slowly if the route got slower
        if (this.last && s.t <= this.last.t) return false;
        if (this.last) {
            const before = this.predict(now);
            this.prev = this.last; this.last = s;
            const after = this.predict(now);
            this.err.x += before.x - after.x; this.err.y += before.y - after.y; this.err.z += before.z - after.z;
            this.err.h += angDiff(after.h, before.h);
            if (Math.hypot(this.err.x, this.err.z) > SNAP || Math.abs(this.err.y) > SNAP) this.err.x = this.err.y = this.err.z = this.err.h = 0;
        } else {
            this.last = s;
            if (was) {
                const p = this.predict(now);
                this.err = { x: was.x - p.x, y: was.y - p.y, z: was.z - p.z, h: angDiff(p.h, was.h) };
                if (Math.hypot(this.err.x, this.err.z) > SNAP || Math.abs(this.err.y) > SNAP) this.err = { x: 0, y: 0, z: 0, h: 0 };
            }
        }
        return true;
    }

    /** where it's drawn at `now` (the prediction plus the correction), without melting the correction */
    private drawn(now: number): Pose {
        const p = this.predict(now);
        return { x: p.x + this.err.x, y: p.y + this.err.y, z: p.z + this.err.z, h: p.h + this.err.h };
    }

    /** how old the newest update is now, on the sender's clock, plus the lead (s) */
    age(now: number): number {
        if (!this.last || !Number.isFinite(this.off)) return 0;
        return clamp(now - this.off - this.last.t + this.lead, 0, MAX_AGE);
    }

    /** where the newest update says the kart is at `now`, without the correction */
    predict(now: number): Pose {
        const S = this.last!, a = this.age(now);
        let hr = 0;
        const P = this.prev;
        if (P) { const dt = S.t - P.t; if (dt > 0.015 && dt < 0.5) hr = clamp(angDiff(P.h, S.h) / dt, -4, 4); }
        return {
            x: S.x + S.vx * a,
            z: S.z + S.vz * a,
            y: S.flags & F_AIR ? S.y + S.vy * a - 29 * a * a : S.y,
            h: S.h + hr * a,
        };
    }

    /** where to draw it now: the prediction plus what's left of the correction */
    pose(now: number): Pose {
        const p = this.predict(now);
        if (this.lastNow >= 0) {
            const k = Math.max(0, 1 - Math.min(0.25, now - this.lastNow) * MELT);
            this.err.x *= k; this.err.y *= k; this.err.z *= k; this.err.h *= k;
        }
        this.lastNow = now;
        return { x: p.x + this.err.x, y: p.y + this.err.y, z: p.z + this.err.z, h: p.h + this.err.h };
    }

    /** move racer k to where this says it is */
    apply(k: Racer, track: Track, now: number): void {
        const S = this.last; if (!S) return;
        const p = this.pose(now);
        k.pos.set(p.x, p.y, p.z); k.h = p.h;
        k.speed = S.speed; k.vel.set(S.vx, 0, S.vz); k.vy = S.vy;
        const fl = S.flags;
        k.air = !!(fl & F_AIR); k.drifting = !!(fl & F_DRIFT); k.boostT = fl & F_BOOST ? 0.2 : 0; k.spin = fl & F_SPIN ? 0.5 : 0; k.shieldT = fl & F_SHIELD ? 1 : 0;
        k.driftDir = S.driftDir; k.tier = S.tier; k.progress = S.progress; k.lap = S.lap;
        k.prevIdx = k.idx; k.idx = track.nearest(k.pos, S.idx);
        k.lat = track.lateral(k.pos, k.idx);
    }
}

/** a racer's state to send */
export function stateOf(k: Racer, t: number): KartState {
    return {
        ridx: k.ridx, t, x: k.pos.x, y: k.pos.y, z: k.pos.z, h: k.h, speed: k.speed, vx: k.vel.x, vz: k.vel.z, vy: k.air ? k.vy : 0,
        flags: (k.air ? F_AIR : 0) | (k.drifting ? F_DRIFT : 0) | (k.boostT > 0 ? F_BOOST : 0) | (k.spin > 0 ? F_SPIN : 0) | (k.shieldT > 0 ? F_SHIELD : 0) | (k.finished ? F_FIN : 0),
        driftDir: k.driftDir || 0, tier: k.tier || 0, progress: k.progress, lap: k.lap, idx: k.idx, car: Math.max(0, CAR_IDS.indexOf(k.car)),
    };
}
