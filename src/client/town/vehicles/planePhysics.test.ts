import { describe, expect, it } from 'vitest';
import { World, type Solid } from '../../engine/world';
import { ISLAND_BOX } from '../layout';
import { AIRFIELD, PL_WHEEL, parkedPlane, planeColor, PLANE_COLORS, stepPlane, type PlaneBody, type PlaneEvent, type PlaneInput } from './planePhysics';

const DT = 1 / 60;
const fresh = (): PlaneBody => parkedPlane({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, speed: 0, thr: 0, ground: true, mx: 0, my: 0 });

function fly(P: PlaneBody, w: World, secs: number, inp: Partial<PlaneInput>): PlaneEvent[] {
    const scratch: Solid[] = [], evs: PlaneEvent[] = [];
    const i: PlaneInput = { thr: 0, turn: 0, climb: false, dive: false, ...inp };
    for (let k = 0; k < Math.round(secs / DT); k++) { const e = stepPlane(P, DT, i, w, scratch); if (e) evs.push(e); if (e === 'crash') break; }
    return evs;
}

describe('the plane', () => {
    it('starts parked at the airfield facing down the runway', () => {
        const P = fresh();
        expect([P.x, P.y, P.z]).toEqual([AIRFIELD.parkX, PL_WHEEL, AIRFIELD.parkZ]);
        expect(P.yaw).toBeCloseTo(Math.PI);   // north, up the runway
        expect(P.ground).toBe(true);
    });

    it('rolls down the runway, takes off with Space past 48, and lands gently', () => {
        const P = fresh(), w = new World();
        fly(P, w, 2, { thr: 1 });
        expect(P.thr).toBeGreaterThan(0.9);
        expect(P.ground).toBe(true);
        expect(P.z).toBeLessThan(AIRFIELD.parkZ - 20);   // along -z
        fly(P, w, 2, { thr: 1 });
        expect(P.speed).toBeGreaterThan(48);
        fly(P, w, 3, { thr: 1, climb: true });
        expect(P.ground).toBe(false);
        expect(P.y).toBeGreaterThan(20);
        // hands off: it levels out
        fly(P, w, 6, {});
        expect(Math.abs(P.pitch)).toBeLessThan(0.05);
        // nose gently down to the ground
        let evs: PlaneEvent[] = [];
        for (let k = 0; k < 300 && !P.ground; k++) { evs = evs.concat(fly(P, w, 0.1, { dive: P.pitch > -0.2, climb: P.pitch < -0.3 })); if (evs.includes('crash')) break; }
        expect(evs).not.toContain('crash');
        expect(evs).toContain('landed');
        expect(P.y).toBe(PL_WHEEL);
    });

    it('banks into a turn and stalls (nose drops) when too slow', () => {
        const P = fresh(), w = new World();
        fly(P, w, 4, { thr: 1 }); fly(P, w, 3, { thr: 1, climb: true });
        P.x = ISLAND_BOX.cx; P.z = ISLAND_BOX.cz;   // back over the middle, away from the edge
        const yaw = P.yaw;
        fly(P, w, 1, { thr: 1, turn: 1 });
        expect(P.yaw).toBeLessThan(yaw - 0.5);    // right turns decrease yaw (as in the old game)
        expect(P.roll).toBeLessThan(-0.4);
        fly(P, w, 6, { thr: -1 });
        expect(P.speed).toBeLessThan(42);
        expect(P.pitch).toBeLessThan(-0.2);
    });

    it('crashes when it dives into the ground or a building', () => {
        const P = fresh(), w = new World();
        fly(P, w, 4, { thr: 1 }); fly(P, w, 3, { thr: 1, climb: true }); fly(P, w, 1, {});
        expect(fly(P, w, 10, { dive: true, thr: 1 })).toContain('crash');
        const Q = fresh(), w2 = new World();
        w2.solid(AIRFIELD.parkX - 20, 0, AIRFIELD.parkZ - 70, AIRFIELD.parkX + 20, 30, AIRFIELD.parkZ - 60, null);
        expect(fly(Q, w2, 10, { thr: 1 })).toContain('crash');
    });

    it('turns back at the edge of town', () => {
        const P = fresh(), w = new World();
        P.x = ISLAND_BOX.x1 + 35; P.y = 80; P.z = ISLAND_BOX.cz; P.yaw = Math.PI / 2; P.ground = false; P.speed = 80; P.thr = 0.8;
        const evs = fly(P, w, 2, {});
        expect(evs).toContain('edge');
        expect(P.x).toBeLessThanOrEqual(ISLAND_BOX.x1 + 48);
        expect(Math.cos(P.yaw - -Math.PI / 2)).toBeGreaterThan(0);   // heading back toward the middle (-x)
    });

    it('gives each player the same colour every time', () => {
        expect(planeColor('rita')).toBe(planeColor('rita'));
        expect(PLANE_COLORS).toContain(planeColor('someone'));
    });
});
