import { describe, expect, it } from 'vitest';
import { Body } from './body';
import { GRAV, JUMP, RAD, STEP_DT, WALK } from './constants';
import { World } from './world';

function run(b: Body, secs: number, wx = 0, wz = 0, jump = false) {
    let killed = false;
    for (let i = 0; i < Math.round(secs / STEP_DT); i++) killed = b.step(STEP_DT, wx, wz, jump).killed || killed;
    return killed;
}

describe('the collision world', () => {
    it('finds boxes near a point and each only once', () => {
        const w = new World();
        const big = w.solid(-50, 0, -50, 50, 1, 50, null);
        w.solid(100, 0, 100, 102, 2, 102, null);
        w.buildGrid();
        const out = w.query(-1, -1, 1, 1, []);
        expect(out).toEqual([big]);
        expect(w.query(99, 99, 101, 101, []).length).toBe(1);
    });

    it('casts rays against boxes and the ground', () => {
        const w = new World();
        w.solid(10, 0, -5, 12, 10, 5, null);
        w.solid(5, 0, -5, 6, 10, 5, null, { cam: false });   // see-through
        w.buildGrid();
        expect(w.rayCast(0, 2, 0, 1, 0, 0, 50)).toBeCloseTo(10);
        expect(w.rayCast(0, 2, 0, -1, 0, 0, 50)).toBe(50);
        expect(w.rayCast(0, 10.2, 0, 0, -1, 0, 50)).toBeCloseTo(10);   // the ground at 0.2
    });
});

describe('the humanoid controller', () => {
    it('walks at WALK studs a second on flat ground', () => {
        const b = new Body(new World());
        run(b, 0.2, 0, 1);   // speed up
        const z0 = b.z;
        run(b, 1, 0, 1);
        expect(b.z - z0).toBeCloseTo(WALK, 0);
        expect(b.y).toBe(0);
        expect(b.grounded).toBe(true);
    });

    it('stops at a wall without going through it', () => {
        const w = new World();
        w.solid(-10, 0, 5, 10, 10, 6, null);
        const b = new Body(w);
        run(b, 2, 0, 1);
        expect(b.z).toBeCloseTo(5 - RAD, 2);
        expect(b.vz).toBe(0);
    });

    it('steps up a curb but not a tall box', () => {
        const w = new World();
        w.solid(-10, 0, 3, 10, 0.5, 40, null);    // a curb, 0.5 high
        w.solid(-10, 0, 25, 10, 2.5, 30, null);   // 2 above the curb: too tall to step
        const b = new Body(w);
        run(b, 2, 0, 1);
        expect(b.y).toBeCloseTo(0.5);
        expect(b.z).toBeCloseTo(25 - RAD, 2);
    });

    it('sticks to stairs going down instead of flying off', () => {
        const w = new World();
        for (let k = 0; k < 10; k++) w.solid(-5, 0, k * 1.1, 5, 9.5 - k * 0.95, k * 1.1 + 1.1, null);
        const b = new Body(w);
        b.set(0, 9.5, 0.5);
        let airborne = 0;
        for (let i = 0; i < 60; i++) { b.step(STEP_DT, 0, 1, false); if (!b.grounded) airborne++; }
        expect(airborne).toBe(0);
        expect(b.y).toBeLessThan(1);
    });

    it('jumps JUMP^2 / 2g high and lands', () => {
        const b = new Body(new World());
        b.step(STEP_DT, 0, 0, true);
        let top = 0;
        for (let i = 0; i < 120; i++) { b.step(STEP_DT, 0, 0, false); top = Math.max(top, b.y); }
        expect(top).toBeGreaterThan(JUMP * JUMP / (2 * GRAV) - 0.6);
        expect(top).toBeLessThan(JUMP * JUMP / (2 * GRAV) + 0.6);
        expect(b.grounded).toBe(true);
        expect(b.y).toBe(0);
    });

    it('lands on a platform and bumps its head under one', () => {
        const w = new World();
        w.solid(-3, 0, -3, 3, 4, 3, null, { checkpoint: 'cp' });
        const b = new Body(w);
        b.set(0, 10, 0);
        let touched = '';
        for (let i = 0; i < 60; i++) { const ev = b.step(STEP_DT, 0, 0, false); if (ev.touched?.checkpoint) touched = ev.touched.checkpoint; }
        expect(b.y).toBe(4);
        expect(touched).toBe('cp');
        const w2 = new World();
        w2.solid(-3, 7, -3, 3, 8, 3, null);
        const c = new Body(w2);
        c.step(STEP_DT, 0, 0, true);
        let top = 0;
        for (let i = 0; i < 60; i++) { c.step(STEP_DT, 0, 0, false); top = Math.max(top, c.y); }
        expect(top).toBeLessThanOrEqual(7 - 5.3 + 1e-6);
    });

    it('dies in lava and when it falls out of the world', () => {
        const w = new World();
        w.solid(-10, 0, -10, 10, 0.35, 10, null, { kill: true });
        expect(run(new Body(w), 0.1)).toBe(true);
        const v = new World(); v.groundY = null;
        expect(run(new Body(v), 3)).toBe(true);
    });
});
