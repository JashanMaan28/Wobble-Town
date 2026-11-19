// Drawing other screens' planes. Updates arrive up to 30 times a second (10 over a relay link), late and sometimes
// out of order, and a plane covers 4 to 8 m between two of them. So a plane is drawn where it is now, not where it
// was: the newest update is carried forward along its heading at its speed, turning at the rate it was turning, on
// the sender's own clock so network jitter doesn't shake it, plus half the round trip. When a new update moves that
// prediction, the jump is kept as an offset that melts away over a few frames, so the plane glides instead of snapping.

import { angDiff, clamp } from '../../engine/math';

/** one plane's state as its owner sends it */
export interface PlaneState {
    i: number;
    /** the sender's clock (s) when this was taken */
    t: number;
    x: number; y: number; z: number;
    yaw: number; pitch: number; roll: number;
    speed: number;
    hp: number;
    /** see F_ */
    flags: number;
    boost: number; heat: number;
    /** roster index of the plane it's locking onto (-1 none) and how far the lock has built */
    lock: number; lockT: number;
}

export const F_FIRE = 1, F_FLARE = 2, F_BOOST = 4, F_OVERHEAT = 8, F_INV = 16;

/** furthest an update is carried forward (s) */
export const MAX_AGE = 0.35;
/** an offset bigger than this is a teleport (a respawn), not a correction */
const SNAP = 60;
/** how fast a correction melts away (per second) */
const MELT = 12;
/** an update this much older than the newest (s) is on a clock that went back (a new sender), not just late */
export const RESTART_BEHIND = 1;
/** an update this much newer than the newest (s): the sender was away or their clock jumped */
export const RESTART_AHEAD = 5;

export interface PlanePose { x: number; y: number; z: number; yaw: number; pitch: number; roll: number }

export class RemotePlane {
    last: PlaneState | null = null;
    prev: PlaneState | null = null;
    /** local clock minus sender clock, the smallest seen (the fastest an update ever came) */
    private off = Infinity;
    /** how much further ahead to draw: half the round trip (s) */
    lead = 0;
    private err = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
    private lastNow = -1;

    /** forget everything (a respawn): the next update is taken as it is */
    clear(): void { this.last = this.prev = null; this.err = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 }; }

    /** who the updates came from: their times are on the sender's own clock */
    private src: string | null = null;

    /**
     * An update from `from` arrived at local time `now` (s). Older ones than the newest are dropped. When updates
     * start coming from someone else (the sim changed: a bot flies on another screen, on another clock) or the
     * sender's clock jumps (they reloaded), the old clock means nothing: start again from this update, keeping where
     * the plane is drawn now as a correction that melts away, so it glides across instead of jumping.
     */
    push(s: PlaneState, now: number, from: string): boolean {
        let was: PlanePose | null = null;
        if (this.last && (from !== this.src || s.t < this.last.t - RESTART_BEHIND || s.t > this.last.t + RESTART_AHEAD)) {
            was = this.drawn(now);
            this.last = this.prev = null; this.off = Infinity; this.err = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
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
            const E = this.err;
            E.x += before.x - after.x; E.y += before.y - after.y; E.z += before.z - after.z;
            E.yaw += angDiff(after.yaw, before.yaw); E.pitch += before.pitch - after.pitch;
            if (Math.hypot(E.x, E.y, E.z) > SNAP) E.x = E.y = E.z = E.yaw = E.pitch = 0;
        } else {
            this.last = s;
            if (was) {
                const p = this.predict(now);
                this.err = { x: was.x - p.x, y: was.y - p.y, z: was.z - p.z, yaw: angDiff(p.yaw, was.yaw), pitch: was.pitch - p.pitch };
                if (Math.hypot(this.err.x, this.err.y, this.err.z) > SNAP) this.err = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
            }
        }
        return true;
    }

    /** where it's drawn at `now` (the prediction plus the correction), without melting the correction */
    private drawn(now: number): PlanePose {
        const p = this.predict(now), E = this.err;
        return { x: p.x + E.x, y: p.y + E.y, z: p.z + E.z, yaw: p.yaw + E.yaw, pitch: p.pitch + E.pitch, roll: p.roll };
    }

    /** how old the newest update is now, on the sender's clock, plus the lead (s) */
    age(now: number): number {
        if (!this.last || !Number.isFinite(this.off)) return 0;
        return clamp(now - this.off - this.last.t + this.lead, 0, MAX_AGE);
    }

    /** where the newest update says the plane is at `now`, without the correction */
    predict(now: number): PlanePose {
        const S = this.last!, a = this.age(now), P = this.prev;
        let yr = 0, pr = 0;
        if (P) { const dt = S.t - P.t; if (dt > 0.015 && dt < 0.5) { yr = clamp(angDiff(P.yaw, S.yaw) / dt, -2, 2); pr = clamp((S.pitch - P.pitch) / dt, -2, 2); } }
        // fly on along an arc: the heading halfway through the time carried forward
        const ym = S.yaw + yr * a / 2, pm = clamp(S.pitch + pr * a / 2, -1.25, 1.25), d = S.speed * a;
        return {
            x: S.x + Math.sin(ym) * Math.cos(pm) * d,
            y: S.y + Math.sin(pm) * d,
            z: S.z + Math.cos(ym) * Math.cos(pm) * d,
            yaw: S.yaw + yr * a, pitch: clamp(S.pitch + pr * a, -1.25, 1.25), roll: S.roll,
        };
    }

    /** where to draw it now: the prediction plus what's left of the correction */
    pose(now: number): PlanePose {
        const p = this.predict(now), E = this.err;
        if (this.lastNow >= 0) {
            const k = Math.max(0, 1 - Math.min(0.25, now - this.lastNow) * MELT);
            E.x *= k; E.y *= k; E.z *= k; E.yaw *= k; E.pitch *= k;
        }
        this.lastNow = now;
        return { x: p.x + E.x, y: p.y + E.y, z: p.z + E.z, yaw: p.yaw + E.yaw, pitch: p.pitch + E.pitch, roll: p.roll };
    }
}
