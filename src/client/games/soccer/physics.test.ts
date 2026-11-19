// The physics against the old game: these numbers came from running the old file's own Actor, resolveCollision and
// dig code (wobbly-soccer.html) with the same scripted buttons, step for step.
import { describe, expect, it } from 'vitest';
import { applyDig, canDig, digAim, makeActor, releaseJump, resolveCollision, updateActor, type Actor } from './physics';
import { GROUND } from './rules';
import { applyHeld, createSim, stepSim } from './sim';
import { normCfg } from './rules';

const near = (a: Actor, want: { x: number; y: number; vx: number; vy: number; angle: number }) => {
    expect(a.x).toBeCloseTo(want.x, 4); expect(a.y).toBeCloseTo(want.y, 4);
    expect(a.vx).toBeCloseTo(want.vx, 4); expect(a.vy).toBeCloseTo(want.vy, 4);
    expect(a.angle).toBeCloseTo(want.angle, 4);
};

/** the old physicsStep without its effects */
function step(ps: Actor[], balls: Actor[], tick: number, gravity = 0.45): void {
    const w = { gravity, fieldW: 1024 }, tms = tick * 1000 / 60;
    for (const p of ps) updateActor(p, w, tms);
    for (const b of balls) updateActor(b, w, tms);
    for (const b of balls) for (const p of ps) resolveCollision(p, b);
    for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) resolveCollision(ps[i], ps[j]);
    for (const p of ps) { if (p.digCD > 0) p.digCD--; if (p.digAnim > 0) p.digAnim--; }
}

// scenario A from the old code: P1 holds W (and D) from step 10, lets go at step 40; the ball drops and bounces
const A = {
    1: { p1: { x: 250, y: 440.4455, vx: 0, vy: 0.4455, angle: 0 }, ball: { x: 512, y: 150.4455, vx: 0, vy: 0.4455, angle: 0 } },
    9: { p1: { x: 250, y: 448, vx: 0, vy: 0, angle: 0.05097 }, ball: { x: 512, y: 169.522144, vx: 0, vy: 3.852807, angle: 0 } },
    30: { p1: { x: 250, y: 448, vx: 0, vy: 0, angle: 0.534067 }, p2: { x: 774, y: 448, vx: 0, vy: 0, angle: -0.022389 }, ball: { x: 512, y: 338.461512, vx: 0, vy: 11.596348, angle: 0 } },
    41: { p1: { x: 261.057986, y: 423.22822, vx: 5.501209, vy: -12.09978, angle: 1.167631 }, ball: { x: 512, y: 451.495624, vx: 0, vy: -10.504376, angle: 0 } },
    60: { p1: { x: 355.729976, y: 294.774808, vx: 4.544926, vy: -2.252271, angle: 0.327054 }, ball: { x: 512, y: 350.498002, vx: 0, vy: -0.934198, angle: 0 } },
    90: { p1: { x: 469.805449, y: 423.454209, vx: 0.464924, vy: 8.273582, angle: 0.025402 }, ball: { x: 527.228731, y: 443.928631, vx: 14.484798, vy: 3.925751, angle: 0 } },
    120: { p1: { x: 475.912965, y: 448, vx: 0.01133, vy: 0, angle: 0.09318 }, p2: { x: 793.566151, y: 448, vx: 0.36212, vy: 0, angle: 0.187267 }, ball: { x: 651.758149, y: 452.953646, vx: -4.987874, vy: 0.804635, angle: 0 } },
} as Record<number, Record<string, { x: number; y: number; vx: number; vy: number; angle: number }>>;

describe('the physics step, against the old code', () => {
    it('a lean-charged jump, a header and the bounce come out exactly as before (scenario A)', () => {
        const p1 = makeActor(250, GROUND - 40, 32, true, 1), p2 = makeActor(774, GROUND - 40, 32, true, 2), ball = makeActor(512, 150, 18, false);
        let charge = -1;
        for (let t = 1; t <= 120; t++) {
            if (t === 10) p1.isCharging = true;
            p1.input.right = t >= 10 && t < 40;
            if (t === 40) { charge = p1.chargeAmount; releaseJump(p1); }
            step([p1, p2], [ball], t);
            const want = A[t];
            if (!want) continue;
            near(p1, want.p1); near(ball, want.ball);
            if (want.p2) near(p2, want.p2);
        }
        expect(charge).toBe(30);
    });

    it('the same through the match: buttons into the sim give the same bodies', () => {
        const s = createSim(normCfg({}), [{ team: 1, bot: false, name: 'a', look: { skin: 'classic', hat: 'none', boots: 'none', acc: 'none' } }, { team: 2, bot: false, name: 'b', look: { skin: 'classic', hat: 'none', boots: 'none', acc: 'none' } }], 1);
        s.phase = 'playing'; s.tick = 0; s.ev = [];
        for (let t = 1; t <= 120; t++) {
            applyHeld(s, 0, { l: false, r: t >= 10 && t < 40, j: t >= 10 && t < 40, d: false });
            stepSim(s);
            const want = A[t];
            if (!want) continue;
            near(s.players[0], want.p1); near(s.balls[0], want.ball);
            if (want.p2) near(s.players[1], want.p2);
        }
        // the jump was announced with its charge
        expect(s.ev.find((e) => e.k === 'jump')).toEqual({ k: 'jump', p: 0, c: 0.5 });
    });

    it('a full 60-frame charge launches at force 18, the lean sets the direction (scenario B)', () => {
        const p = makeActor(250, GROUND - 40, 32, true, 1);
        let charge = 0;
        const want: Record<number, { x: number; y: number; vx: number; vy: number; angle: number }> = {
            71: { x: 250, y: 448, vx: 0, vy: 0, angle: -0.095996 },
            73: { x: 251.066833, y: 413.870245, vx: 0.530736, vy: -16.755255, angle: 0.760262 },
            80: { x: 254.636314, y: 313.409879, vx: 0.494681, vy: -12.590504, angle: 0.277394 },
            100: { x: 263.554028, y: 174.325836, vx: 0.404603, vy: -2.185615, angle: 0.052431 },
        };
        for (let t = 1; t <= 100; t++) {
            if (t === 1) p.isCharging = true;
            p.input.left = t >= 70 && t < 72;
            if (t === 72) { charge = p.chargeAmount; releaseJump(p); }
            step([p], [], t);
            if (want[t]) near(p, want[t]);
        }
        expect(charge).toBe(60);
    });

    it('a ball dropped on a blob: the elastic collision (scenario C)', () => {
        const p = makeActor(512, 440, 32, true, 1), b = makeActor(512, 300, 18, false);
        let hit = 0, vn = 0;
        for (let t = 1; t <= 60; t++) {
            const w = { gravity: 0.45, fieldW: 1024 };
            updateActor(p, w, t * 1000 / 60); updateActor(b, w, t * 1000 / 60);
            const v = resolveCollision(p, b);
            if (v > 0 && !hit) {
                hit = t; vn = v;
                near(p, { x: 512, y: 449.200272, vx: 0, vy: 2.945786, angle: 0.056098 });
                near(b, { x: 512, y: 399.200272, vx: 0, vy: -5.891571, angle: 0 });
            }
        }
        expect(hit).toBe(22);
        expect(vn).toBeCloseTo(8.837357, 5);
        near(p, { x: 512, y: 448.369894, vx: 0, vy: 0.999458, angle: 0.10606 });
        near(b, { x: 512, y: 398.369894, vx: 0, vy: -1.998916, angle: 0 });
    });

    it('a full dig scoops the ball up and forward (scenario D)', () => {
        const p = makeActor(300, 440, 32, true, 1), b = makeActor(360, GROUND - 18, 18, false);
        expect(canDig(p, b)).toBe(false);   // the player is still in the air at 440
        applyDig(b, digAim(p), 1);
        expect({ x: b.x, y: b.y, vx: b.vx, vy: b.vy }).toEqual({ x: 360, y: 460, vx: 6.5, vy: -17 });
        for (let t = 1; t <= 30; t++) step([p], [b], t);
        near(b, { x: 527.50281, y: 210.37724, vx: 4.808052, vy: -0.978558, angle: 0 });
        // once both are down, the dig reaches
        const q = makeActor(300, GROUND - 32, 32, true, 1), c = makeActor(360, GROUND - 18, 18, false);
        expect(canDig(q, c)).toBe(true);
        q.input.left = true;
        expect(digAim(q)).toBe(-1);
    });

    it('Moon Ball gravity 0.3: a 25-frame charge floats (scenario E)', () => {
        const p = makeActor(250, GROUND - 40, 32, true, 1);
        let charge = 0;
        const want: Record<number, { x: number; y: number; vx: number; vy: number; angle: number }> = {
            31: { x: 251.333883, y: 435.96325, vx: 1.333883, vy: -12.03675, angle: 0.312924 },
            50: { x: 274.289075, y: 282.002738, vx: 1.102012, vy: -4.781593, angle: 0.047696 },
            90: { x: 310.403983, y: 339.978999, vx: 0.737215, vy: 6.632788, angle: 0.037172 },
        };
        for (let t = 1; t <= 90; t++) {
            if (t === 1) p.isCharging = true;
            if (t === 31) { charge = p.chargeAmount; releaseJump(p); }
            step([p], [], t, 0.3);
            if (want[t]) near(p, want[t]);
        }
        expect(charge).toBe(25);
    });

    it('keeps the fixed values: mass, restitution, max charge', () => {
        const p = makeActor(0, 0, 32, true), b = makeActor(0, 0, 18, false);
        expect([p.mass, p.restitution, p.maxCharge]).toEqual([10, 0.2, 60]);
        expect([b.mass, b.restitution]).toEqual([2, 0.75]);
    });
});
