import { describe, expect, it } from 'vitest';
import { makeActor } from '../physics';
import { GROUND, PLAYER_R } from '../rules';
import { rigOf, skinLift } from './index';

/** a canvas context that draws nothing but remembers its points and the text written */
function recorder() {
    const pts: [number, number][] = [], text: string[] = [];
    const note = (...a: number[]) => { for (let i = 0; i + 1 < a.length; i += 2) pts.push([a[i]!, a[i + 1]!]); };
    const g = new Proxy({}, {
        get: (_t, k) => k === 'moveTo' || k === 'lineTo' ? note
            : k === 'fillText' ? (s: string, x: number, y: number) => { text.push(s); note(x, y); } : () => {},
        set: () => true,
    }) as unknown as CanvasRenderingContext2D;
    return { g, pts, text };
}

const sigma = () => {
    const p = makeActor(400, GROUND - PLAYER_R, PLAYER_R, true, 1);
    p.look = { skin: 'soccer_sigma', hat: 'none', boots: 'none', acc: 'none' };
    return p;
};

/** a jump (from frame 10) and its landing, drawing every frame; what the last frame drew */
function jump(charge: number, frames = 120) {
    const p = sigma(), rig = rigOf(p)!;
    let last = recorder();
    for (let f = 0; f < frames; f++) {
        if (f === 10) { p.vy = -15; p.vx = 3; rig.splash!('jump', p, charge, () => {}); }
        p.vy += 0.45; p.x += p.vx; p.y += p.vy;
        if (p.y > GROUND - PLAYER_R) { p.y = GROUND - PLAYER_R; p.vy = 0; p.vx = 0; }
        last = recorder();
        rig.behind!(last.g, p, f * (1000 / 60), 1, 1);
        for (const [x, y] of last.pts) expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
    }
    return { p, last };
}

describe('Mr. Sigma\'s rig', () => {
    it('belongs to his skin', () => {
        expect(rigOf(sigma())).toBeDefined();
        expect(skinLift(sigma(), 0)).toBe(0);   // nothing over his head
    });

    it('graphs a jump in chalk and labels it once he lands; the chirp for a full-charge jump', () => {
        const plain = jump(0.5).last;
        expect(plain.text).toContain('y = −x²');
        expect(plain.pts.length).toBeGreaterThan(40);
        expect(jump(1).last.text).toContain('y = sin x²');
    });

    it('doesn\'t graph a drop (the kick-off): only a jump that rises', () => {
        const p = sigma(), rig = rigOf(p)!;
        p.y = GROUND - PLAYER_R - 10;
        let last = recorder();
        for (let f = 0; f < 60; f++) {
            p.vy += 0.45; p.y = Math.min(GROUND - PLAYER_R, p.y + p.vy);
            last = recorder(); rig.behind!(last.g, p, f * (1000 / 60), 1, 1);
        }
        expect(last.pts).toHaveLength(0);
    });

    it('rubs the graph out after a while, and draws nothing standing still', () => {
        expect(jump(0.5, 400).last.pts).toHaveLength(0);
        const p = sigma(), { g, pts } = recorder();
        rigOf(p)!.behind!(g, p, 0, 1, 1);
        expect(pts).toHaveLength(0);
    });

    it('puffs chalk on a jump and a hard landing, not on a bump', () => {
        const p = sigma(), rig = rigOf(p)!;
        let n = 0;
        const emit = (_x: number, _y: number, k: number) => { n += k; };
        rig.splash!('jump', p, 0.5, emit); expect(n).toBeGreaterThan(10);
        n = 0; rig.splash!('land', p, 1, emit); expect(n).toBe(0);
        rig.splash!('land', p, 10, emit); expect(n).toBeGreaterThan(5);
    });
});
