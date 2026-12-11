import { describe, expect, it } from 'vitest';
import { makeActor } from '../physics';
import { GROUND, PLAYER_R } from '../rules';
import { rigOf, skinLift } from './index';

/** a canvas context that draws nothing but remembers every point it was given */
function recorder() {
    const pts: [number, number][] = [];
    const note = (...a: number[]) => { for (let i = 0; i + 1 < a.length; i += 2) pts.push([a[i]!, a[i + 1]!]); };
    const grad = { addColorStop() {} };
    const g = new Proxy({}, {
        get: (_t, k) => k === 'createLinearGradient' || k === 'createRadialGradient' ? () => grad
            : k === 'moveTo' || k === 'lineTo' || k === 'quadraticCurveTo' ? note
                : k === 'arc' || k === 'ellipse' ? (x: number, y: number) => note(x, y) : () => {},
        set: () => true,
    }) as unknown as CanvasRenderingContext2D;
    return { g, pts };
}

const kraken = () => {
    const p = makeActor(400, GROUND - PLAYER_R, PLAYER_R, true, 1);
    p.look = { skin: 'soccer_kraken', hat: 'none', boots: 'none', acc: 'none' };
    return p;
};

describe('the Kraken rig', () => {
    it('belongs to the Kraken skin only', () => {
        const p = kraken();
        expect(rigOf(p)).toBeDefined();
        p.look = { skin: 'gold', hat: 'none', boots: 'none', acc: 'none' };
        expect(rigOf(p)).toBeUndefined();
    });

    it('keeps its arms near the blob and out of the ground, through a jump and a landing', () => {
        const p = kraken(), rig = rigOf(p)!;
        let lowest = -Infinity, farthest = 0;
        for (let f = 0; f < 240; f++) {
            if (f === 60) { p.vy = -16; p.vx = 5; }
            p.vy += 0.45; p.x += p.vx; p.y += p.vy; p.vx *= 0.99;
            if (p.y > GROUND - PLAYER_R) { p.y = GROUND - PLAYER_R; p.vy = 0; }
            const { g, pts } = recorder();
            rig.behind!(g, p, f * (1000 / 60), 1, 1);
            for (const [x, y] of pts) {
                expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
                lowest = Math.max(lowest, y);
                farthest = Math.max(farthest, Math.hypot(x - p.x, y - p.y));
            }
        }
        // ripples sit on the floor (a little below the blob's foot); the arms never sink under it
        expect(lowest).toBeLessThan(GROUND + PLAYER_R * 0.7 + 8);
        expect(farthest).toBeLessThan(PLAYER_R * 6);
    });

    it('starts again where the blob is after a teleport (a kick-off)', () => {
        const p = kraken(), rig = rigOf(p)!;
        rig.behind!(recorder().g, p, 0, 1, 1);
        p.x = 900;
        const { g, pts } = recorder();
        rig.behind!(g, p, 1000 / 60, 1, 1);
        for (const [x] of pts) expect(Math.abs(x - 900)).toBeLessThan(PLAYER_R * 4);
    });

    it('splashes water on a jump and a hard landing, and not on a little bump', () => {
        const p = kraken(), rig = rigOf(p)!;
        const out: { n: number; color: unknown }[] = [];
        const emit = (_x: number, _y: number, n: number, o: { color?: unknown }) => { out.push({ n, color: o.color }); };
        rig.splash!('jump', p, 1, emit);
        expect(out.reduce((a, e) => a + e.n, 0)).toBeGreaterThan(30);
        out.length = 0;
        rig.splash!('land', p, 1, emit);
        expect(out).toHaveLength(0);
        rig.splash!('land', p, 10, emit);
        expect(out.length).toBeGreaterThan(0);
    });

    it('lifts the charge ring and name tag over its head, unless a hat already does', () => {
        const p = kraken();
        expect(skinLift(p, 0)).toBeGreaterThan(PLAYER_R);
        expect(skinLift(p, 20)).toBe(0);
    });
});
