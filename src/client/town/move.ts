// Town movement over the network, the parts with no three.js in them:
//   MoveBuffer  another player's samples on our clock, and where to draw them TOWN_RENDER_DELAY_MS in the past
//   MoveSender  my own samples every TOWN_SAMPLE_MS, sent in batches every TOWN_SEND_MS only while something changes
// See shared/townMove.ts for the payload.

import { TOWN_RENDER_DELAY_MS, TOWN_SAMPLE_MS, TOWN_SEND_MS } from '../../shared/games';
import { MAX_MOVE_SAMPLES, type MoveBatch, type MoveSample, type MoveState } from '../../shared/townMove';

/** veh, seat, spd, pitch and roll are the vehicle tail of the batch the sample came in (see shared/townMove.ts) */
export interface TimedSample { t: number; x: number; y: number; z: number; yaw: number; st: MoveState; held: number; veh: number; seat: number; spd: number; pitch: number; roll: number }

/** a jump this big between two samples is a teleport (respawn, a minigame putting you back): no gliding across */
export const TELEPORT_DIST = 30;
/** after this long with nothing new, the next batch starts a fresh timeline (they stood still, or the line dropped) */
const GAP_MS = 1000;

export interface Pose {
    x: number; y: number; z: number; yaw: number; st: MoveState;
    /** what's in their hand (0 nothing, 1 the phone) */ held?: number;
    /** ground speed, studs a second */ speed: number;
    /** jumped somewhere far: don't smooth */ teleported: boolean;
    /** the vehicle they're in at this point (-1 = on foot), their seat, the speed they send (a car's or a plane's) and a plane's tilt */
    veh?: number; seat?: number; spd?: number; pitch?: number; roll?: number;
}

/** what the newest batch says they're in: used to settle who gets a car when two people grab it (not drawn in the past) */
export interface VehicleClaim { st: MoveState; veh: number; seat: number }

export class MoveBuffer {
    readonly samples: TimedSample[] = [];
    private lastArrival = -1e12;
    private lastT = -1e12;
    private lastPose: TimedSample | null = null;
    /** what the newest batch says (see VehicleClaim) */
    readonly latest: VehicleClaim = { st: 'idle', veh: -1, seat: 0 };

    get length(): number { return this.samples.length; }

    /** a batch arrived at `now` (ms, our clock). Samples are placed on our clock from their dt. */
    push(b: MoveBatch, now: number): void {
        const n = b.samples.length;
        if (!n) return;
        const offs: number[] = new Array(n);
        let o = 0;
        for (let i = 0; i < n; i++) { if (i > 0) o += Math.max(0, b.samples[i]!.dt); offs[i] = o; }
        const span = o;
        // when the newest sample was taken, if it arrived the moment it was sent
        const est = now - span;
        let base: number;
        const fresh = !this.samples.length || now - this.lastArrival > GAP_MS || est - this.lastT > GAP_MS;
        if (fresh) {
            base = est;
            // hold still until the new movement starts (otherwise they'd glide across the pause)
            const prev = this.samples[this.samples.length - 1] ?? this.lastPose;
            if (prev) this.samples.push({ ...prev, t: Math.max(prev.t + 1, base - TOWN_SAMPLE_MS) });
        } else {
            const expected = this.lastT + TOWN_SAMPLE_MS;
            // follow the arrival times slowly (jitter averages out); jump if we're far off
            base = Math.abs(est - expected) > 400 ? est : expected + (est - expected) * 0.1;
            if (base <= this.lastT) base = this.lastT + 1;
        }
        for (let i = 0; i < n; i++) {
            const s = b.samples[i]!;
            const t = base + offs[i]!;
            this.samples.push({ t, x: s.x, y: s.y, z: s.z, yaw: s.yaw, st: s.st, held: s.held ?? 0, veh: b.veh, seat: b.seat, spd: b.spd, pitch: b.pitch ?? 0, roll: b.roll ?? 0 });
            this.lastT = t;
        }
        const L = this.latest, newest = b.samples[n - 1]!;
        L.st = newest.st; L.veh = b.veh; L.seat = b.seat;
        this.lastArrival = now;
        // keep about two seconds
        while (this.samples.length > 40) this.samples.shift();
    }

    /** where to draw them at `now` (ms, our clock): TOWN_RENDER_DELAY_MS in the past, between two samples */
    sample(now: number, out: Pose): Pose | null {
        const S = this.samples;
        if (!S.length) return null;
        const rt = now - TOWN_RENDER_DELAY_MS;
        // drop what's well behind the draw time (keep one before it)
        while (S.length > 2 && S[1]!.t < rt - 200) this.lastPose = S.shift()!;
        let a = S[0]!, b = a;
        if (rt <= a.t) b = a;
        else {
            let i = 0;
            while (i < S.length - 1 && S[i + 1]!.t < rt) i++;
            a = S[i]!; b = S[Math.min(i + 1, S.length - 1)]!;
        }
        const span = b.t - a.t;
        const k = span > 0 ? Math.max(0, Math.min(1, (rt - a.t) / span)) : 1;
        const dist = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
        const tele = dist > TELEPORT_DIST;
        const kk = tele ? (k < 1 ? 0 : 1) : k;
        out.x = a.x + (b.x - a.x) * kk; out.y = a.y + (b.y - a.y) * kk; out.z = a.z + (b.z - a.z) * kk;
        let d = b.yaw - a.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
        out.yaw = a.yaw + d * kk;
        const cur = kk < 0.5 ? a : b;
        out.st = cur.st; out.held = cur.held; out.veh = cur.veh; out.seat = cur.seat; out.spd = cur.spd;
        out.pitch = a.pitch + (b.pitch - a.pitch) * kk; out.roll = a.roll + (b.roll - a.roll) * kk;
        out.speed = !tele && span > 0 && k < 1 ? Math.hypot(b.x - a.x, b.z - a.z) / (span / 1000) : 0;
        out.teleported = tele && kk === 1 && rt - b.t < 100;
        return out;
    }

    clear(): void { this.samples.length = 0; this.lastPose = null; this.lastT = -1e12; this.lastArrival = -1e12; this.latest.st = 'idle'; this.latest.veh = -1; this.latest.seat = 0; }
}

export interface SendFrame { payload: MoveBatch; rest: boolean }

/**
 * My own movement. Call sample() every frame with where I am; it keeps one sample every TOWN_SAMPLE_MS.
 * tick() returns a batch to send every TOWN_SEND_MS while I'm moving, one last frame marked rest when I stop,
 * and nothing at all while I stand still.
 */
export class MoveSender {
    private pending: (MoveSample & { at: number })[] = [];
    private lastSampleAt = -1e12;
    private lastSendAt = -1e12;
    private last: (MoveSample & { at: number }) | null = null;
    private sent: MoveSample | null = null;
    private resting = true;
    private cur: MoveSample = { dt: 0, x: 0, y: 0, z: 0, yaw: 0, st: 'idle', held: 0 };
    /** send one frame now even if nothing moved (just connected, someone joined) */
    private force = true;

    sample(now: number, x: number, y: number, z: number, yaw: number, st: MoveState, held = 0): void {
        const c = this.cur; c.x = x; c.y = y; c.z = z; c.yaw = yaw; c.st = st; c.held = held;
        if (now - this.lastSampleAt < TOWN_SAMPLE_MS) return;
        const dt = this.last ? now - this.last.at : 0;
        this.lastSampleAt = now;
        const s = { dt, x, y, z, yaw, st, held, at: now };
        this.last = s;
        this.pending.push(s);
        if (this.pending.length > MAX_MOVE_SAMPLES) this.pending.shift();
    }

    /** send everything again from the next tick (a reconnect, a teleport) */
    resend(): void { this.force = true; }

    /** veh, seat, spd, pitch and roll: the vehicle tail (see shared/townMove.ts) */
    tick(now: number, veh = -1, seat = 0, spd = 0, pitch = 0, roll = 0): SendFrame | null {
        if (now - this.lastSendAt < TOWN_SEND_MS) return null;
        this.lastSendAt = now;
        const moved = this.pending.some((s) => !this.sent || differs(s, this.sent));
        if (moved || this.force) {
            const samples = this.pending.length ? this.pending.map(({ at: _at, ...s }) => s) : [{ ...this.cur, dt: 0 }];
            this.pending = [];
            const lastS = samples[samples.length - 1]!;
            this.sent = { ...lastS };
            this.force = false;
            this.resting = false;
            return { payload: { samples, veh, seat, spd, pitch, roll }, rest: false };
        }
        this.pending = [];
        if (!this.resting) {
            // stopped: one last frame at rest, then quiet
            this.resting = true;
            const s = { ...this.cur, dt: 0 };
            this.sent = { ...s };
            return { payload: { samples: [s], veh, seat, spd, pitch, roll }, rest: true };
        }
        return null;
    }
}

function differs(a: MoveSample, b: MoveSample): boolean {
    return Math.abs(a.x - b.x) > 0.02 || Math.abs(a.y - b.y) > 0.02 || Math.abs(a.z - b.z) > 0.02 || Math.abs(Math.atan2(Math.sin(a.yaw - b.yaw), Math.cos(a.yaw - b.yaw))) > 0.02 || a.st !== b.st || (a.held ?? 0) !== (b.held ?? 0);
}
