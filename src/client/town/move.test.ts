import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { TOWN_RENDER_DELAY_MS, TOWN_SAMPLE_MS, TOWN_SEND_MS } from '../../shared/games';
import { decodeMove, encodeMove, type MoveBatch } from '../../shared/townMove';
import { Body } from '../engine/body';
import { CameraRig } from '../engine/camera';
import { GRAV, JUMP, STEP_DT, WALK } from '../engine/constants';
import { World } from '../engine/world';
import { COYOTE_S, Footwork, HOP_VY, HOP_WINDOW_S, JUMP_BUFFER_S, MoveBuffer, MoveSender, turnAssist, type Pose } from './move';

const pose = (): Pose => ({ x: 0, y: 0, z: 0, yaw: 0, st: 'idle', speed: 0, teleported: false });

/** a player walking along x at 16 studs a second, sending 3 samples every 250 ms */
function walker(startX: number, n: number) {
    const batches: MoveBatch[] = [];
    let x = startX;
    for (let k = 0; k < n; k++) {
        const samples = [];
        for (let i = 0; i < 3; i++) { x += 16 * TOWN_SAMPLE_MS / 1000; samples.push({ dt: i ? TOWN_SAMPLE_MS : 0, x, y: 0, z: 0, yaw: 0, st: 'walk' as const }); }
        batches.push({ samples, veh: -1, seat: 0, spd: 0 });
    }
    return batches;
}

describe('the remote interpolation buffer', () => {
    it('draws them in the past, moving smoothly between samples', () => {
        const b = new MoveBuffer();
        const bs = walker(0, 12);
        bs.forEach((m, i) => b.push(decodeMove(encodeMove(m))!, 1000 + i * TOWN_SEND_MS));
        const out = pose();
        let prev = -1, maxStep = 0;
        for (let t = 1000 + TOWN_RENDER_DELAY_MS; t < 1000 + 11 * TOWN_SEND_MS; t += 16) {
            b.sample(t, out);
            if (prev >= 0) maxStep = Math.max(maxStep, out.x - prev);
            expect(out.x).toBeGreaterThanOrEqual(prev - 1e-6);   // never backwards
            prev = out.x;
        }
        expect(maxStep).toBeLessThan(16 * 0.016 * 2.5);   // no jumps
        expect(out.st).toBe('walk');
        expect(out.speed).toBeGreaterThan(10);
    });

    it('smooths out jittery arrival times', () => {
        const b = new MoveBuffer();
        const bs = walker(0, 20);
        const jitter = [0, 90, -40, 120, 10, -60, 70, 0, 100, -30, 50, 0, 80, -50, 20, 0, 60, -20, 0, 40];
        bs.forEach((m, i) => b.push(m, 1000 + i * TOWN_SEND_MS + jitter[i]!));
        const out = pose();
        let prev = -1, maxStep = 0;
        for (let t = 1000 + 600; t < 1000 + 19 * TOWN_SEND_MS; t += 16) {
            b.sample(t, out);
            if (prev >= 0) { maxStep = Math.max(maxStep, Math.abs(out.x - prev)); expect(out.x).toBeGreaterThanOrEqual(prev - 1e-6); }
            prev = out.x;
        }
        expect(maxStep).toBeLessThan(1.2);
    });

    it('holds still through a pause instead of gliding across it', () => {
        const b = new MoveBuffer();
        // walk, stop (one rest frame), stand for 3 s, walk again from where they stopped
        walker(0, 4).forEach((m, i) => b.push(m, 1000 + i * TOWN_SEND_MS));
        const stopX = 4 * 3 * 16 * TOWN_SAMPLE_MS / 1000;
        b.push({ samples: [{ dt: 0, x: stopX, y: 0, z: 0, yaw: 0, st: 'idle' }], veh: -1, seat: 0, spd: 0 }, 2000);
        const out = pose();
        b.sample(4000, out);
        expect(out.x).toBeCloseTo(stopX);
        expect(out.st).toBe('idle');
        walker(stopX, 4).forEach((m, i) => b.push(m, 5000 + i * TOWN_SEND_MS));
        // just after the new batch arrives they're still standing at the stop
        b.sample(5000 + 100, out);
        expect(out.x).toBeCloseTo(stopX, 1);
        b.sample(5000 + 3 * TOWN_SEND_MS + TOWN_RENDER_DELAY_MS, out);
        expect(out.x).toBeGreaterThan(stopX + 3);
    });

    it('snaps across a teleport', () => {
        const b = new MoveBuffer();
        b.push({ samples: [{ dt: 0, x: 0, y: 0, z: 0, yaw: 0, st: 'idle' }, { dt: 83, x: 0.5, y: 0, z: 0, yaw: 0, st: 'walk' }, { dt: 83, x: 200, y: 0, z: 0, yaw: 0, st: 'idle' }], veh: -1, seat: 0, spd: 0 }, 1000);
        const out = pose();
        const xs: number[] = [];
        for (let t = 1000 + TOWN_RENDER_DELAY_MS - 200; t < 1000 + TOWN_RENDER_DELAY_MS + 50; t += 10) xs.push(b.sample(t, out)!.x);
        expect(xs.some((x) => x > 1 && x < 199)).toBe(false);
        expect(xs[xs.length - 1]).toBe(200);
    });
});

describe('sending my movement', () => {
    it('sends nothing while I stand still, batches while I walk, and one rest frame when I stop', () => {
        const s = new MoveSender();
        const frames: { n: number; rest: boolean; at: number }[] = [];
        let x = 0;
        for (let t = 0; t < 6000; t += 16) {
            const walking = t >= 2000 && t < 3500;
            if (walking) x += 16 * 0.016;
            s.sample(t, x, 0, 0, 0, walking ? 'walk' : 'idle');
            const f = s.tick(t);
            if (f) frames.push({ n: f.payload.samples.length, rest: f.rest, at: t });
        }
        // one frame on start (so others see me), then a rest frame, then quiet until I walk
        const before = frames.filter((f) => f.at < 2000);
        expect(before.length).toBeLessThanOrEqual(2);
        const during = frames.filter((f) => f.at >= 2000 && f.at < 3500);
        expect(during.length).toBeGreaterThanOrEqual(5);
        expect(during.every((f) => !f.rest && f.n >= 2 && f.n <= 5)).toBe(true);
        const after = frames.filter((f) => f.at >= 3500);
        expect(after[after.length - 1]!.rest).toBe(true);
        expect(after.filter((f) => f.rest).length).toBe(1);
        expect(frames[frames.length - 1]!.at).toBeLessThan(4300);   // quiet after that
        // the gap between sends is TOWN_SEND_MS
        for (let i = 1; i < during.length; i++) expect(during[i]!.at - during[i - 1]!.at).toBeGreaterThanOrEqual(TOWN_SEND_MS);
    });

    it('sends again at once when asked (someone joined)', () => {
        const s = new MoveSender();
        for (let t = 0; t < 3000; t += 16) { s.sample(t, 5, 0, 5, 0, 'idle'); s.tick(t); }
        s.resend();
        let got = null;
        for (let t = 3000; t < 3400 && !got; t += 16) { s.sample(t, 5, 0, 5, 0, 'idle'); got = s.tick(t); }
        expect(got?.payload.samples[0]).toMatchObject({ x: 5, z: 5 });
    });

    it('sends the vehicle tail with every batch, and the same number of batches as walking', () => {
        const s = new MoveSender(), walk = new MoveSender();
        let n = 0, nw = 0, last = null;
        for (let t = 0; t < 5000; t += 16) {
            s.sample(t, t * 0.03, 0, 0, 0, 'drive'); walk.sample(t, t * 0.016, 0, 0, 0, 'walk');
            const f = s.tick(t, 1, 0, 45, 0, 0), g = walk.tick(t);
            if (f) { n++; last = f; }
            if (g) nw++;
        }
        expect(n).toBe(nw);
        const d = decodeMove(encodeMove(last!.payload))!;
        expect([d.veh, d.seat, d.spd]).toEqual([1, 0, 45]);
    });
});

describe('vehicles in the buffer', () => {
    it('keeps the tail with each sample, and the newest claim', () => {
        const b = new MoveBuffer(), out = pose();
        const ride: MoveBatch = { samples: [{ dt: 0, x: 1, y: 0, z: 0, yaw: 0, st: 'walk' }, { dt: 83, x: 2, y: 0, z: 0, yaw: 0, st: 'ride' }], veh: 2, seat: 3, spd: 0 };
        b.push(decodeMove(encodeMove(ride))!, 1000);
        expect(b.latest).toEqual({ st: 'ride', veh: 2, seat: 3 });
        b.sample(1000 + TOWN_RENDER_DELAY_MS + 200, out);
        expect([out.st, out.veh, out.seat]).toEqual(['ride', 2, 3]);
        b.push(decodeMove(encodeMove({ samples: [{ dt: 0, x: 3, y: 0, z: 0, yaw: 0, st: 'fly' }], veh: 50, seat: 0, spd: 90, pitch: 0.2, roll: -0.4 }))!, 1100);
        expect(b.latest.veh).toBe(50);
        b.sample(1100 + TOWN_RENDER_DELAY_MS + 500, out);
        expect(out.st).toBe('fly');
        expect(out.spd).toBe(90);
        expect(out.roll).toBeCloseTo(-0.4);
    });
});

// ---------- how my own walking feels (town.ts stepFoot, without the town) ----------

/** the town's on-foot step: Footwork decides the jump, turnAssist grips the turn, the body moves */
class Walker {
    readonly b: Body;
    readonly f = new Footwork();
    t = 0;
    jumps: { tier: number; t: number; coyote: boolean; vy: number }[] = [];
    lands: { t: number; impact: number }[] = [];
    peak = 0;
    private tapped = false;
    constructor(w: World, x = 0, y = 0, z = 0, readonly assist = true) { this.b = new Body(w); this.b.set(x, y, z); }
    /** a tap, read by the next step (input.pressed) */
    tap(): void { this.tapped = true; }
    step(wx: number, wz: number, held = false, spd = WALK, dt = STEP_DT): void {
        const b = this.b, pressed = this.tapped;
        this.tapped = false;
        const fw = this.f.decide({ dt, pressed, held, grounded: b.grounded, rising: b.jumped, vy: b.vy, speed: Math.hypot(b.vx, b.vz) });
        if (this.assist && b.grounded) { const v = turnAssist(b.vx, b.vz, wx, wz, dt, { x: 0, z: 0 }); b.vx = v.x; b.vz = v.z; }
        const jm = b.jumpMul, vy0 = b.vy;
        if (fw.jump) { b.jumpMul *= fw.vyMul; if (fw.coyote) b.grounded = true; }
        const ev = b.step(dt, wx, wz, fw.jump, spd * fw.airMul);
        b.jumpMul = jm;
        const l = this.f.after(ev.jumped, b.grounded, Math.max(ev.landed, -vy0));
        if (l.took) { this.jumps.push({ tier: l.took, t: this.t, coyote: fw.coyote, vy: b.vy }); this.peak = 0; }
        if (l.landed) this.lands.push({ t: this.t, impact: l.impact });
        this.peak = Math.max(this.peak, b.y);
        this.t += dt;
    }
    /** seconds until the body lands from here (flat ground at y = 0) */
    get toLand(): number { const { y, vy } = this.b; return (vy + Math.sqrt(vy * vy + 2 * GRAV * y)) / GRAV; }
    /** step (along +x at `wx`) until it lands, tapping `early` seconds before touching down */
    hopTo(early: number, held = false, wx = 1): void {
        let tapped = false;
        for (let i = 0; i < 200 && !this.b.grounded; i++) {
            if (!tapped && this.b.vy < 0 && this.toLand <= early) { this.tap(); tapped = true; }
            this.step(wx, 0, held);
        }
    }
}

const flat = () => { const w = new World(); w.buildGrid(); return w; };

describe('jumping: forgiveness', () => {
    it('a tap just before landing jumps the moment you land', () => {
        const p = new Walker(flat());
        p.step(0, 0); p.tap(); p.step(0, 0);
        expect(p.jumps.length).toBe(1);
        p.hopTo(JUMP_BUFFER_S * 0.6);
        p.step(0, 0);
        expect(p.jumps.length).toBe(2);
        expect(p.jumps[1]!.t - p.lands[0]!.t).toBeLessThanOrEqual(STEP_DT * 1.01);
    });

    it('a tap long before landing is dropped (no surprise jump)', () => {
        const p = new Walker(flat());
        p.step(0, 0); p.tap(); p.step(0, 0);
        p.hopTo(JUMP_BUFFER_S + 0.12);
        for (let i = 0; i < 10; i++) p.step(0, 0);
        expect(p.jumps.length).toBe(1);
    });

    it('jumps just after running off a ledge (coyote time), not long after, and never twice', () => {
        const ledge = () => { const w = new World(); w.solid(-50, 0, -5, 0, 10, 5, null); w.buildGrid(); return w; };
        const offAndTap = (wait: number) => {
            const p = new Walker(ledge(), -3, 10, 0);
            for (let i = 0; i < 60 && p.b.grounded; i++) p.step(1, 0);
            expect(p.b.grounded).toBe(false);
            for (let s = 0; s < wait - 1e-9; s += STEP_DT) p.step(1, 0);
            p.tap(); p.step(1, 0);
            return p;
        };
        const ok = offAndTap(COYOTE_S * 0.6);
        expect(ok.jumps).toHaveLength(1);
        expect(ok.jumps[0]!.coyote).toBe(true);
        expect(ok.jumps[0]!.vy).toBeGreaterThan(JUMP * 0.9);
        // a second tap in the air is not another coyote jump
        ok.tap(); ok.step(1, 0);
        expect(ok.jumps).toHaveLength(1);
        expect(offAndTap(COYOTE_S + 0.08).jumps).toHaveLength(0);
    });

    it('a jump from the ground leaves no coyote time behind it', () => {
        const p = new Walker(flat());
        p.tap(); p.step(1, 0);
        for (let i = 0; i < 4; i++) p.step(1, 0);
        p.tap(); p.step(1, 0);
        expect(p.jumps).toHaveLength(1);
    });

    it('the windows are seconds, not steps: the same at 60 and 120 steps a second', () => {
        for (const dt of [1 / 60, 1 / 120]) {
            const coyoteAt = (after: number) => {
                const f = new Footwork();
                f.decide({ dt, pressed: false, held: false, grounded: true, rising: false, vy: 0, speed: 0 });
                f.after(false, false, 0);
                let t = 0, jumped = false;
                while (t < after - 1e-9) { f.decide({ dt, pressed: false, held: false, grounded: false, rising: false, vy: -5, speed: 0 }); f.after(false, false, 0); t += dt; }
                jumped = f.decide({ dt, pressed: true, held: false, grounded: false, rising: false, vy: -5, speed: 0 }).jump;
                return jumped;
            };
            expect(coyoteAt(COYOTE_S - 0.02)).toBe(true);
            expect(coyoteAt(COYOTE_S + 0.02)).toBe(false);
        }
    });

    it('flying (admin) never jumps: jump climbs', () => {
        const f = new Footwork();
        expect(f.decide({ dt: STEP_DT, pressed: true, held: true, grounded: true, rising: false, vy: 0, speed: 10, fly: true }).jump).toBe(false);
    });
});

describe('jumping: the skip chain', () => {
    it('taps in rhythm with your landings go 1, 2, 3, each higher, then start over', () => {
        const p = new Walker(flat());
        for (let i = 0; i < 30; i++) p.step(1, 0);   // get running
        p.tap(); p.step(1, 0);
        const peaks: number[] = [];
        for (let k = 0; k < 3; k++) {
            p.hopTo(0.05);
            peaks.push(p.peak);
            p.step(1, 0);
        }
        expect(p.jumps.map((j) => j.tier)).toEqual([1, 2, 3, 1]);
        // height goes with the square of the take-off speed
        expect(peaks[1]! / peaks[0]!).toBeCloseTo(HOP_VY[1] ** 2, 1);
        expect(peaks[2]! / peaks[0]!).toBeCloseTo(HOP_VY[2] ** 2, 1);
        // the third hop stays inside what the obby allows (platforms 0.95 up and about 6 apart, 21 two ahead)
        expect(peaks[2]!).toBeLessThan(10);
    });

    it('the chained hop goes farther, as well as higher', () => {
        const run = (chain: boolean) => {
            const p = new Walker(flat());
            for (let i = 0; i < 30; i++) p.step(1, 0);
            p.tap(); p.step(1, 0);
            p.hopTo(chain ? 0.05 : 0);
            if (!chain) { for (let s = 0; s < HOP_WINDOW_S + 0.1; s += STEP_DT) p.step(1, 0); p.tap(); }
            p.step(1, 0);
            const x0 = p.b.x;
            p.hopTo(0);
            return { tier: p.jumps[1]!.tier, dist: p.b.x - x0 };
        };
        const plain = run(false), chained = run(true);
        expect(plain.tier).toBe(1);
        expect(chained.tier).toBe(2);
        expect(chained.dist).toBeGreaterThan(plain.dist * 1.12);
    });

    it('a late tap, a held button or hopping on the spot stays a plain hop', () => {
        const late = new Walker(flat());
        for (let i = 0; i < 30; i++) late.step(1, 0);
        late.tap(); late.step(1, 0);
        late.hopTo(0);
        for (let s = 0; s < HOP_WINDOW_S + 0.05; s += STEP_DT) late.step(1, 0);
        late.tap(); late.step(1, 0);
        expect(late.jumps.map((j) => j.tier)).toEqual([1, 1]);

        const held = new Walker(flat());
        for (let i = 0; i < 150; i++) held.step(1, 0, true);
        expect(held.jumps.length).toBeGreaterThanOrEqual(3);   // holding still hops on its own
        expect(held.jumps.every((j) => j.tier === 1)).toBe(true);

        const still = new Walker(flat());
        still.tap(); still.step(0, 0);
        for (let k = 0; k < 3; k++) { still.hopTo(0.05, false, 0); still.step(0, 0); }
        expect(still.jumps).toHaveLength(4);
        expect(still.jumps.every((j) => j.tier === 1)).toBe(true);
    });

    it('lands softly from a hop and hard from a long fall', () => {
        const p = new Walker(flat());
        p.tap(); p.step(0, 0);
        p.hopTo(0);
        const hop = p.lands[0]!.impact;
        const q = new Walker(flat(), 0, 60, 0);
        q.b.grounded = false;
        q.hopTo(0);
        expect(hop).toBeGreaterThan(0.1);
        expect(hop).toBeLessThan(0.45);
        expect(q.lands[0]!.impact).toBeGreaterThan(0.9);
    });
});

describe('turning round', () => {
    /** seconds from full speed one way to 90% the other way */
    const reverse = (assist: boolean, spd: number) => {
        const p = new Walker(flat(), 0, 0, 0, assist);
        for (let i = 0; i < 60; i++) p.step(1, 0, false, spd);
        let t = 0;
        while (p.b.vx > -spd * 0.9 && t < 2) { p.step(-1, 0, false, spd); t += STEP_DT; }
        return t;
    };

    it('reverses quicker with the turn grip, but not instantly', () => {
        for (const spd of [WALK, WALK * 1.6]) {
            const plain = reverse(false, spd), grip = reverse(true, spd);
            expect(grip).toBeLessThan(plain * 0.85);
            expect(grip).toBeGreaterThan(0.08);
        }
    });

    it('leaves starts, stops and straight running alone', () => {
        const o = { x: 0, z: 0 };
        expect(turnAssist(16, 0, 0, 0, STEP_DT, o)).toEqual({ x: 16, z: 0 });   // let go: the body's own slide
        expect(turnAssist(16, 0, 1, 0, STEP_DT, o)).toEqual({ x: 16, z: 0 });   // running the way you want
        const side = turnAssist(0, 16, 1, 0, STEP_DT, o);                        // a right-angle turn: some sideways grip
        expect(side.z).toBeLessThan(16);
        expect(side.z).toBeGreaterThan(14);
    });
});

describe('the town camera (soft)', () => {
    const wall = () => { const w = new World(); w.solid(-3, 0, 6, 3, 30, 7, null); w.buildGrid(); return w; };
    const open = flat();
    const rig = (soft: boolean) => { const r = new CameraRig(); r.soft = soft; r.yaw = 0; r.pitch = 0.2; r.dist = r.distT = 16; r.snap(); return r; };
    const cam = () => { const c = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 2000); return c; };
    const feet = new THREE.Vector3(0, 0, 0), focus = new THREE.Vector3(0, 4.6, 0);
    const far = (c: THREE.PerspectiveCamera) => c.position.distanceTo(focus);

    it('a wall pulls it in at once; once the wall is gone it eases back out instead of popping', () => {
        const r = rig(true), c = cam();
        r.update(1 / 60, c, feet, focus, open);
        expect(far(c)).toBeCloseTo(16, 1);
        r.update(1 / 60, c, feet, focus, wall());
        expect(far(c)).toBeLessThan(6.5);   // in front of the wall at z 6, the same frame
        let prev = far(c);
        r.update(1 / 60, c, feet, focus, open);
        expect(far(c)).toBeLessThan(prev + 3);   // not straight back out
        for (let i = 0; i < 90; i++) { r.update(1 / 60, c, feet, focus, open); expect(far(c)).toBeGreaterThanOrEqual(prev - 1e-6); prev = far(c); }
        expect(far(c)).toBeCloseTo(16, 1);
    });

    it('eases out the same at 30 and 144 frames a second', () => {
        const at = (fps: number) => {
            const r = rig(true), c = cam();
            r.update(1 / fps, c, feet, focus, wall());
            for (let t = 0; t < 0.25 - 1e-9; t += 1 / fps) r.update(1 / fps, c, feet, focus, open);
            return far(c);
        };
        expect(Math.abs(at(30) - at(144))).toBeLessThan(0.35);
    });

    it('a camera grazing a wall edge is still kept off it (the thick probe)', () => {
        // a wall whose edge sits 0.2 beside the straight line back: one ray misses it, the bundle doesn't
        const w = new World(); w.solid(0.2, 0, 4, 6, 30, 30, null); w.buildGrid();
        const soft = rig(true), hard = rig(false), c1 = cam(), c2 = cam();
        soft.update(1 / 60, c1, feet, focus, w); hard.update(1 / 60, c2, feet, focus, w);
        expect(far(c2)).toBeCloseTo(16, 1);
        expect(far(c1)).toBeLessThan(4);
    });

    it('minigames keep the old camera: snaps straight back out', () => {
        const r = rig(false), c = cam();
        r.update(1 / 60, c, feet, focus, wall());
        r.update(1 / 60, c, feet, focus, open);
        expect(far(c)).toBeCloseTo(16, 1);
    });

    it('dips a little on a hard landing and settles, whatever the frame rate', () => {
        const run = (fps: number) => {
            const r = rig(true), c = cam();
            r.update(1 / fps, c, feet, focus, open);
            const y0 = c.position.y;
            r.land(1);
            let low = 0;
            for (let t = 0; t < 0.7; t += 1 / fps) { r.update(1 / fps, c, feet, focus, open); low = Math.max(low, y0 - c.position.y); }
            return { low, end: y0 - c.position.y };
        };
        const a = run(30), b = run(144);
        expect(a.low).toBeGreaterThan(0.3);
        expect(a.low).toBeLessThanOrEqual(0.61);
        expect(Math.abs(a.low - b.low)).toBeLessThan(0.08);
        expect(Math.abs(a.end)).toBeLessThan(0.01);
    });

    it('faces the fountain from the spawn pad (the respawn view)', async () => {
        const { PLAZA, SPAWN_AT } = await import('./layout');
        const r = rig(false), c = cam();
        r.yaw = Math.atan2(SPAWN_AT.x - PLAZA.x, SPAWN_AT.z - PLAZA.z); r.pitch = 0.35; r.snap();
        const f = new THREE.Vector3(SPAWN_AT.x, SPAWN_AT.y, SPAWN_AT.z), fo = f.clone().setY(SPAWN_AT.y + 4.6);
        r.update(1 / 60, c, f, fo, null);
        c.updateMatrixWorld();
        const fountain = new THREE.Vector3(PLAZA.x, 7, PLAZA.z).project(c), head = new THREE.Vector3(SPAWN_AT.x, SPAWN_AT.y + 6.5, SPAWN_AT.z).project(c);
        expect(Math.abs(fountain.x)).toBeLessThan(0.05);   // dead ahead
        expect(fountain.y).toBeGreaterThan(head.y);         // over your head, not behind it
        expect(fountain.y).toBeLessThan(0.9);               // and on screen
        // and the body faces it too, so the camera is behind your back
        expect(Math.sin(r.facing)).toBeCloseTo(Math.sign(PLAZA.x - SPAWN_AT.x), 5);
    });
});
