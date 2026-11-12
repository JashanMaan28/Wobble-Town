import { describe, expect, it } from 'vitest';
import { World, type Solid } from '../../engine/world';
import { CAR, carSettled, curbUnder, pushPerson, stepCar, stepOutHeight, type CarBody } from './carPhysics';

const DT = 1 / 60;
const car = (x = 0, z = 0, yaw = 0): CarBody => ({ x, y: 0, z, yaw, speed: 0, steer: 0 });

function drive(c: CarBody, w: World, secs: number, th: number, st = 0): boolean {
    const scratch: Solid[] = [];
    let hard = false;
    for (let i = 0; i < Math.round(secs / DT); i++) hard = stepCar(c, DT, th, st, w, scratch) || hard;
    return hard;
}

describe('car physics', () => {
    it('speeds up to its top speed and no further', () => {
        const c = car(), w = new World();
        drive(c, w, 1, 1);
        // 32/s² with a little drag: about 28 after one second
        expect(c.speed).toBeGreaterThan(26);
        expect(c.speed).toBeLessThan(32);
        expect(c.z).toBeGreaterThan(10);   // yaw 0 drives along +z
        drive(c, w, 20, 1);
        expect(c.speed).toBeLessThanOrEqual(CAR.maxSpeed);
        expect(c.speed).toBeGreaterThan(60);
    });

    it('brakes hard, reverses slowly, and coasts to a stop', () => {
        const c = car(), w = new World();
        drive(c, w, 2, 1);
        const v = c.speed;
        drive(c, w, 0.25, -1);
        expect(c.speed).toBeLessThan(v - 15);   // braking is 70/s²
        drive(c, w, 3, -1);
        expect(c.speed).toBeLessThan(0);
        expect(c.speed).toBeGreaterThanOrEqual(-CAR.maxReverse);
        drive(c, w, 3, 0);
        expect(c.speed).toBe(0);
        drive(c, w, 1, 0);
        expect(carSettled(c)).toBe(true);
    });

    it('steers only while moving, and turns left for positive steer', () => {
        const c = car(), w = new World();
        drive(c, w, 1, 0, 1);
        expect(c.yaw).toBe(0);                   // standing still: the wheels turn, the car doesn't
        expect(c.steer).toBeGreaterThan(0.9);
        drive(c, w, 1, 1, 1);
        expect(c.yaw).toBeGreaterThan(0.5);
        expect(c.x).toBeGreaterThan(0);          // yaw grows toward +x
    });

    it('stops at a wall, bounces back a little and reports a hard hit', () => {
        const w = new World();
        w.solid(-20, 0, 30, 20, 10, 32, null);
        const c = car();
        const hard = drive(c, w, 3, 1);
        expect(hard).toBe(true);
        expect(c.z + 3.8 + CAR.radius).toBeLessThanOrEqual(30.01);
    });

    it('drives over a curb and rides up on it', () => {
        const w = new World();
        w.solid(-20, 0, 10, 20, 0.5, 60, null);   // a sidewalk
        const c = car();
        drive(c, w, 1.5, 1);
        expect(c.z).toBeGreaterThan(15);
        expect(c.y).toBeCloseTo(0.5, 2);
        expect(curbUnder(w, 0, 20, [])).toBe(0.5);
    });

    it('pushes people out of its way, and steps you out on top of a curb', () => {
        const c = car();
        const p = { x: 1, y: 0, z: 3.8 };
        expect(pushPerson(c, p)).toBe(true);
        expect(Math.hypot(p.x, p.z - 3.8)).toBeGreaterThanOrEqual(CAR.personR - 1e-6);
        const up = { x: 0, y: 6, z: 0 };
        expect(pushPerson(c, up)).toBe(false);   // up on a roof: not in the way
        const w = new World();
        w.solid(4, 0, -2, 8, 0.5, 2, null);
        expect(stepOutHeight(w, 5, 0, [])).toBe(0.5);
        expect(stepOutHeight(w, -5, 0, [])).toBe(0);
    });

    it('is the same every time (everyone rolls a parked car on the same way)', () => {
        const w = new World();
        w.solid(-6, 0, 20, 6, 8, 22, null);
        const a = { ...car(), speed: 40, steer: 0.4 }, b = { ...a };
        drive(a, w, 4, 0); drive(b, w, 4, 0);
        expect(a).toEqual(b);
        expect(a.speed).toBe(0);
    });
});
