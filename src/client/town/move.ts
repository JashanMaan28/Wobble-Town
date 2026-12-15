// Town movement over the network, the parts with no three.js in them:
//   MoveBuffer  another player's samples on our clock, and where to draw them TOWN_RENDER_DELAY_MS in the past
//   MoveSender  my own samples every TOWN_SAMPLE_MS, sent in batches every TOWN_SEND_MS only while something changes
//   Footwork    my own jumps: the skip chain, a buffered tap, coyote time; turnAssist for snappy reversals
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

// ---------- footwork: how my own jumps feel (no network in it) ----------
//
// The town's traversal rhythm is the skip: land and tap jump again in time and the next hop goes a little higher
// and farther, up to a third hop that twirls (town.ts draws that); then it starts over. Holding jump still hops on
// its own, but only fresh taps in rhythm build the chain. Around it, the forgiveness every jump wants: a tap just
// before landing still jumps (buffer), and a tap just after running off a ledge still jumps (coyote time).

/** a tap this long before landing still jumps when you land */
export const JUMP_BUFFER_S = 0.14;
/** after running off a ledge, a jump still works for this long */
export const COYOTE_S = 0.1;
/** land, then tap within this long to chain the next, bigger hop */
export const HOP_WINDOW_S = 0.2;
/** the chain needs a run going (studs a second over the ground); hopping on the spot stays plain */
export const HOP_MIN_SPEED = 8;
/** take-off speed and air speed for the first, second and third hop of a chain */
export const HOP_VY = [1, 1.1, 1.22] as const;
export const HOP_AIR = [1, 1.06, 1.12] as const;

export interface FootIn {
    dt: number;
    /** jump pressed since the last step, and held now */
    pressed: boolean; held: boolean;
    /** the body before this step: on the ground, rising from a jump of its own, vertical speed, ground speed */
    grounded: boolean; rising: boolean; vy: number; speed: number;
    /** flying (admin): jump climbs instead */
    fly?: boolean;
}

export interface FootOut {
    /** jump this step */
    jump: boolean;
    /** the jump is from coyote time: count the body as on the ground for it */
    coyote: boolean;
    /** which hop of the chain this jump is (1..3), 0 = no jump */
    tier: number;
    /** scale the take-off speed by this */
    vyMul: number;
    /** scale the top speed by this (in the air after a chained hop) */
    airMul: number;
}

export interface FootLanding {
    /** landed this step (from the air onto something) */
    landed: boolean;
    /** how hard, 0..1 (a plain hop lands about 0.3; a long fall 1) */
    impact: number;
    /** the hop that just took off this step (0 = none) */
    took: number;
}

export class Footwork {
    private buf = 0;
    private coyote = 0;
    /** since the last landing (s) */
    private sinceLand = 1e9;
    /** the hop the last landing came from (0 = walked off something, or it's been too long) */
    private lastTier = 0;
    /** the hop I'm in the air from (0 = not from a jump) */
    airTier = 0;
    private wasGrounded = true;
    private pending = 0;
    private readonly o: FootOut = { jump: false, coyote: false, tier: 0, vyMul: 1, airMul: 1 };
    private readonly l: FootLanding = { landed: false, impact: 0, took: 0 };

    /** before the body steps: whether to jump, and how */
    decide(i: FootIn): FootOut {
        const o = this.o;
        o.jump = false; o.coyote = false; o.tier = 0; o.vyMul = 1; o.airMul = 1;
        this.pending = 0;
        if (i.fly) { this.reset(); return o; }
        if (i.pressed) this.buf = JUMP_BUFFER_S;
        if (i.grounded) this.coyote = COYOTE_S;
        if (i.grounded && this.sinceLand > HOP_WINDOW_S) this.lastTier = 0;
        const canCoyote = !i.grounded && this.coyote > 0 && !i.rising && i.vy <= 0;
        if ((this.buf > 0 || i.held) && (i.grounded || canCoyote)) {
            const chain = this.buf > 0 && this.lastTier > 0 && this.sinceLand <= HOP_WINDOW_S && i.speed >= HOP_MIN_SPEED;
            const tier = chain ? (this.lastTier % 3) + 1 : 1;
            o.jump = true; o.coyote = canCoyote; o.tier = tier;
            o.vyMul = HOP_VY[tier - 1]!; o.airMul = HOP_AIR[tier - 1]!;
            this.pending = tier;
        } else if (!i.grounded && this.airTier > 0) o.airMul = HOP_AIR[this.airTier - 1]!;
        this.buf = Math.max(0, this.buf - i.dt);
        if (!i.grounded) this.coyote = Math.max(0, this.coyote - i.dt);
        this.sinceLand += i.dt;
        return o;
    }

    /**
     * After the body stepped: `jumped` (it took off this step), `grounded` now, and `fall` the downward speed it hit
     * the ground with (positive). Returns what happened, for the landing squash and the camera.
     */
    after(jumped: boolean, grounded: boolean, fall: number): FootLanding {
        const l = this.l;
        l.landed = false; l.impact = 0; l.took = 0;
        if (jumped && this.pending) {
            l.took = this.airTier = this.pending;
            this.buf = 0; this.coyote = 0; this.sinceLand = 1e9;
        } else if (grounded && !this.wasGrounded) {
            l.landed = true;
            l.impact = Math.max(0, Math.min(1, (fall - 20) / 100));
            this.lastTier = this.airTier;
            this.airTier = 0;
            this.sinceLand = 0;
        }
        this.wasGrounded = grounded;
        return l;
    }

    /** forget the chain and any buffered tap (seated, in a car, a minigame took over, respawned) */
    reset(): void { this.buf = 0; this.coyote = 0; this.sinceLand = 1e9; this.lastTier = 0; this.airTier = 0; this.wasGrounded = true; this.pending = 0; }
}

/**
 * Extra grip for turning round: brakes the part of (vx, vz) that points away from the wish direction, by up to
 * `brake` studs/s² (the sideways part by half that), so a reversal snaps without making starts and stops any less
 * weighty. Ground only, and not on ice: the caller decides. Writes into `out`.
 */
export function turnAssist(vx: number, vz: number, wx: number, wz: number, dt: number, out: { x: number; z: number }, brake = 140): { x: number; z: number } {
    out.x = vx; out.z = vz;
    const wl = Math.hypot(wx, wz);
    if (wl < 0.05) return out;
    const ux = wx / wl, uz = wz / wl;
    let along = vx * ux + vz * uz;
    let px = vx - along * ux, pz = vz - along * uz;
    if (along < 0) along = Math.min(0, along + brake * dt);
    const pl = Math.hypot(px, pz), cut = brake * 0.5 * dt;
    if (pl > 1e-6) { const k = Math.max(0, pl - cut) / pl; px *= k; pz *= k; }
    out.x = along * ux + px; out.z = along * uz + pz;
    return out;
}
