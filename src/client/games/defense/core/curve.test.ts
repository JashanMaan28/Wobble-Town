import { describe, expect, it } from 'vitest';
import { CATALOG } from '../content/index';
import { CURVES, CURVE_ORDER, curveWorld, distToCurve, isCurve, type CurveShape } from './curve';
import { applyCommand } from './commands';
import { load } from '../sim/autoplayer';
import { createState, step } from './sim';
import { reached } from './targeting';
import { resolveRules } from './rules';
import { worldOf } from '../content/index';
import { canPlace } from './placement';
import type { Enemy, State } from './state';

const sigma = CATALOG.unit('sigma')!;
const shapeAt = (lv: number): CurveShape => { const s = sigma.levels.slice(0, lv + 1).map((l) => l.shape).filter(Boolean).pop()!; if (!isCurve(s)) throw new Error('not a curve'); return s; };

describe('curve attack maths', () => {
    it('every function starts at the unit and is bounded', () => {
        for (const fn of CURVE_ORDER) {
            expect(CURVES[fn].g(0), fn).toBeCloseTo(0);
            for (let i = 0; i <= 100; i++) expect(Math.abs(CURVES[fn].g(i / 100)), fn).toBeLessThanOrEqual(1.25);
        }
    });

    it('is turned so the graph passes through its target, whatever the function and the angle', () => {
        for (const fn of CURVE_ORDER) {
            const shape: CurveShape = { kind: 'curve', fn, width: 1, amp: 4 };
            for (const [tx, tz] of [[8, 0], [0, 12], [-6, -7], [3, 9]] as const) {
                const pts = curveWorld(shape, 20, 1, 2, 1 + tx, 2 + tz, 80);
                expect(distToCurve(pts, 1 + tx, 2 + tz), `${fn} → ${tx},${tz}`).toBeLessThan(0.35);
                expect(pts[0]).toEqual([1, 2]);
            }
        }
    });

    it('a linear function is a straight line to the target', () => {
        const pts = curveWorld({ kind: 'curve', fn: 'linear', width: 1, amp: 0 }, 10, 0, 0, 0, 6);
        for (const [x] of pts) expect(Math.abs(x)).toBeLessThan(1e-9);
    });

    it('higher functions swing further off the straight line', () => {
        const dev = (fn: CurveShape['fn']): number => {
            const pts = curveWorld({ kind: 'curve', fn, width: 1, amp: 4 }, 20, 0, 0, 0, 14);
            return Math.max(...pts.map(([x]) => Math.abs(x)));
        };
        expect(dev('linear')).toBeLessThan(0.01);
        expect(dev('quadratic')).toBeGreaterThan(dev('linear'));
        expect(dev('sine')).toBeGreaterThan(dev('quadratic'));
    });
});

describe('Mr. Sigma', () => {
    it('gets more range and a new function at every upgrade', () => {
        let reach = 0;
        for (let lv = 0; lv <= 6; lv++) {
            const r = sigma.levels.slice(0, lv + 1).reduce((a, l) => l.range ?? a, 0);
            expect(r, `level ${lv}`).toBeGreaterThan(reach);
            reach = r;
            expect(shapeAt(lv).fn).toBe(CURVE_ORDER[lv]);
        }
    });

    it('hits the enemy it aims at, and the ones the graph crosses but not the ones it misses', () => {
        const world = worldOf('blossom')!;
        const s: State = createState({ world, act: world.acts[0]!, hard: false, seed: 7, catalog: CATALOG, rules: resolveRules([]), players: [{ id: 'a', name: 'A', team: [load('sigma')] }] });
        s.players[0]!.cash = 1e6;
        let spot: [number, number] | null = null;
        for (let x = -45; x < 45 && !spot; x++) for (let z = -28; z < 28 && !spot; z++) if (canPlace(s, s.players[0]!, 0, x, z).ok) spot = [x, z];
        expect(applyCommand(s, { c: 'place', p: 'a', slot: 0, x: spot![0], z: spot![1] }).ok).toBe(true);
        const u = s.units[0]!;
        for (let i = 0; i < 6; i++) expect(applyCommand(s, { c: 'upgrade', p: 'a', uid: u.uid }).ok).toBe(true);
        const def = CATALOG.enemy('grunt')!;
        const mk = (id: number, x: number, z: number): Enemy => ({ id, def, path: 0, dist: 5, hp: 1e6, max: 1e6, shield: 0, flying: false, regen: 0, speed: 0, traits: new Set(def.traits), boss: false, phase: -1, summonT: 0, st: { chillN: 0, chillWin: 0, slowT: 0, slow: 0, frozenT: 0, freezeCd: 0, stunT: 0, stunCd: 0, knockCd: 0, knockedT: 0, burns: [], bleeds: [], shockT: 0, detCd: 0, breakT: 0, breakAmt: 0, markT: 0, markAmt: 0 }, x, z, hitBy: [], lastBy: -1, scale: 1, wave: 1, dead: false }) as Enemy;
        const target = mk(901, u.x, u.z + 8), onGraph = mk(902, 0, 0), off = mk(903, u.x + 30, u.z + 30);
        const pts = curveWorld(shapeAt(6), u.stats.range, u.x, u.z, target.x, target.z);
        [onGraph.x, onGraph.z] = pts[Math.floor(pts.length * 0.9)]!;
        s.enemies.push(target, onGraph, off);
        const hit = reached(s, u, target, u.stats.shape);
        expect(hit[0]).toBe(target);
        expect(hit).toContain(onGraph);
        expect(hit).not.toContain(off);
        // and the attack itself damages the target through the sim
        s.phase = 'run'; s.nextAt = Infinity; s.spawned = true;
        for (let i = 0; i < 35; i++) { target.speed = 0; step(s, 1 / 30); }
        expect(u.attacks).toBeGreaterThan(0);
    });
});
