// Wobble Tower: every section can be climbed (each step of its route is jumped with the real character controller,
// and checked against the jump's reach with margin), the shuffle is the same for the same seed, the sections chain up
// into one tower, and the finish order and round flow behave.

import { describe, expect, it } from 'vitest';
import { Body } from '../../engine/body';
import { GRAV, HGT, JUMP, RAD, STEP, WALK } from '../../engine/constants';
import { World, type Solid } from '../../engine/world';
import { COUNTDOWN, POST, addFinish, climbOver, nextRound, phaseOf, placeOf, postOver, readRound, roundJson, timeLeft } from './rules';
import {
    CLIMB, ENTRY_CLEAR, ENTRY_HATCH, ENTRY_PAD, ICE_GRIP, LOWG, ROOM, SECTIONS, TOP_ZONE, exitHatch, type Box, type Part, type SectionDef,
} from './sections';
import {
    LENGTHS, blinkOn, ceilingPieces, exitPadBox, floorPieces, jumpHeight, jumpReach, layoutTower, partOffset, planTower, rot, sectionAt, tierCounts,
    turnBox, wallBoxes,
} from './tower';
import { decodeState, encodeState, newer } from './net';

/** a step of the route: where you stand (or what you climb) */
interface Node { r: [number, number, number, number]; top: number; part: Part | null; name: string }

const DT = 1 / 60;
/** the share of a jump's reach a route may use */
const MARGIN = 0.85;

const inside = (r: readonly number[], x: number, z: number, m = 0): boolean => x >= r[0]! - m && x <= r[2]! + m && z >= r[1]! - m && z <= r[3]! + m;
const rectOf = (b: Box): [number, number, number, number] => [b[0], b[2], b[3], b[5]];
const shrink = (r: readonly number[], m: number): [number, number, number, number] => {
    const mx = Math.min(m, (r[2]! - r[0]!) / 2), mz = Math.min(m, (r[3]! - r[1]!) / 2);
    return [r[0]! + mx, r[1]! + mz, r[2]! - mx, r[3]! - mz];
};
const clampTo = (r: readonly number[], x: number, z: number): [number, number] => [Math.max(r[0]!, Math.min(r[2]!, x)), Math.max(r[1]!, Math.min(r[3]!, z))];
const gapOf = (a: readonly number[], b: readonly number[]): number => Math.hypot(Math.max(0, b[0]! - a[2]!, a[0]! - b[2]!), Math.max(0, b[1]! - a[3]!, a[1]! - b[3]!));
const overlaps = (a: Box, b: Box): boolean => a[0] < b[3] && a[3] > b[0] && a[1] < b[4] && a[4] > b[1] && a[2] < b[5] && a[5] > b[2];
const within = (r: readonly number[], outer: readonly number[]): boolean => r[0]! >= outer[0]! - 1e-9 && r[1]! >= outer[1]! - 1e-9 && r[2]! <= outer[2]! + 1e-9 && r[3]! <= outer[3]! + 1e-9;

/** the box a part sweeps (a moving one covers everywhere it goes) */
function swept(p: Part): Box {
    const b = p.b;
    if (!p.move) return b;
    const [dx, dy, dz] = p.move.d;
    return [Math.min(b[0], b[0] + dx), Math.min(b[1], b[1] + dy), Math.min(b[2], b[2] + dz), Math.max(b[3], b[3] + dx), Math.max(b[4], b[4] + dy), Math.max(b[5], b[5] + dz)];
}

const moved = (p: Part, t: number): Box => {
    const o = partOffset(p.move, t, [0, 0, 0]);
    return [p.b[0] + o[0], p.b[1] + o[1], p.b[2] + o[2], p.b[3] + o[0], p.b[4] + o[1], p.b[5] + o[2]];
};

/** a part's footprint and top at time t */
const nodeOf = (p: Part, t: number, name: string): Node => { const b = moved(p, t); return { r: rectOf(b), top: b[4], part: p, name }; };

/** the route of a section as nodes: the entry pad, its parts, the exit pad (movers at time t) */
function routeNodes(def: SectionDef): (t: number) => Node[] {
    return (t) => [
        { r: [ENTRY_PAD[0], ENTRY_PAD[1], ENTRY_PAD[2], ENTRY_PAD[3]], top: 0, part: null, name: 'entry pad' },
        ...def.route.map((i) => nodeOf(def.parts[i]!, t, `part ${i} (${def.parts[i]!.k})`)),
        { r: rectOf(exitPadBox(def.exit, def.h)), top: def.h, part: null, name: 'exit pad' },
    ];
}

/** what a step costs: the gap, and rising counts extra (the time a mover lines up best) */
const cost = (a: Node, b: Node): number => gapOf(a.r, b.r) + Math.max(0, b.top - a.top) * 1.5 + Math.max(0, a.top - b.top - 6) * 0.2;

/** the moment two route steps (one or both moving) line up best */
function bestTime(def: SectionDef, i: number): number {
    const nodes = routeNodes(def);
    const ps = [nodes(0)[i]!.part, nodes(0)[i + 1]!.part].filter((p): p is Part => !!p?.move);
    if (!ps.length) return 0;
    const span = Math.max(...ps.map((p) => p.move!.p)) * 2;
    let best = 0, bc = Infinity;
    for (let k = 0; k <= 400; k++) {
        const t = span * k / 400, n = nodes(t), c = cost(n[i]!, n[i + 1]!);
        if (c < bc - 1e-6) { bc = c; best = t; }
    }
    return best;
}

/** the section's room in its own frame, with the parts as they are at time t (only those listed as `with` if they move) */
function buildWorld(def: SectionDef, t: number, withParts: Set<Part>): { world: World; byPart: Map<Solid, Part> } {
    const W = new World();
    W.groundY = null;
    const byPart = new Map<Solid, Part>();
    for (const f of floorPieces(def.lava ? 'lava' : 'normal')) W.solid(...f.b, null, f.kill ? { kill: true } : {});
    for (const b of wallBoxes(def.h)) W.solid(...b, null);
    // worst case above: the next section's floor is lava
    for (const f of ceilingPieces(def.exit, def.h, 'lava')) W.solid(...f.b, null, f.kill ? { kill: true } : {});
    for (const p of def.parts) {
        if (p.k === 'mark' || p.k === 'spin') continue;
        // moving and blinking things only when they're the step being tried (they'll be elsewhere, or gone, otherwise)
        if ((p.move || p.blink) && !withParts.has(p)) continue;
        const s = W.solid(...moved(p, t), null, p.k === 'kill' ? { kill: true } : {});
        byPart.set(s, p);
    }
    W.buildGrid();
    return { world: W, byPart };
}

const zoneHas = (def: SectionDef, k: 'wind' | 'lowg', x: number, y: number, z: number): boolean =>
    !!def.zones?.some((zn) => zn.k === k && x >= zn.b[0] && x <= zn.b[3] && y >= zn.b[1] && y <= zn.b[4] && z >= zn.b[2] && z <= zn.b[5]);

/** is there something to stand on at (x, z), at height y */
function supported(W: World, x: number, z: number, y: number): boolean {
    for (const s of W.solids) if (!s.kill && s.y1 <= y + 0.05 && s.y1 >= y - 0.3 && x > s.x0 - RAD * 0.9 && x < s.x1 + RAD * 0.9 && z > s.z0 - RAD * 0.9 && z < s.z1 + RAD * 0.9) return true;
    return false;
}

/** try one step of a route with the real Body: walk to the edge, jump at the right moment, steer to the target */
function tryStep(def: SectionDef, i: number): string | null {
    const t = bestTime(def, i), nodes = routeNodes(def)(t), A = nodes[i]!, B = nodes[i + 1]!;
    const withParts = new Set<Part>([A.part, B.part].filter((p): p is Part => !!p));
    const { world: W, byPart } = buildWorld(def, t, withParts);
    const body = new Body(W);
    body.killY = -1e9;
    const aT = A.part?.k === 'truss', bT = B.part?.k === 'truss', aIce = A.part?.k === 'ice';
    const tb = B.part?.k === 'truss' ? 0.2 : Math.min(0.6, (B.r[2] - B.r[0]) * 0.3, (B.r[3] - B.r[1]) * 0.3);
    const Bin = shrink(B.r, tb), cA: [number, number] = [(A.r[0] + A.r[2]) / 2, (A.r[1] + A.r[3]) / 2];
    const Q = clampTo(Bin, cA[0], cA[1]);
    const Ain = shrink(A.r, 0.95);
    let [px, pz] = clampTo(Ain, Q[0], Q[1]);
    // a run-up: start a little back from the edge (further on ice, where it takes a while to get going)
    {
        const dx = Q[0] - px, dz = Q[1] - pz, d = Math.hypot(dx, dz) || 1, back = aIce ? 4 : 1;
        for (let k = back; k > 0; k -= 0.25) { const x = px - dx / d * k, z = pz - dz / d * k; if (inside(Ain, x, z)) { px = x; pz = z; break; } }
    }
    body.set(px, A.top, pz);
    body.grounded = true;
    if (A.part?.k === 'bounce') { body.vy = A.part.v ?? JUMP; body.grounded = false; body.jumped = true; }
    if (aIce) { const dx = Q[0] - px, dz = Q[1] - pz, d = Math.hypot(dx, dz) || 1; body.vx = dx / d * WALK; body.vz = dz / d * WALK; }
    let standing: Part | null = A.part;
    const low = Math.min(A.top, B.top);
    for (let step = 0; step < 600; step++) {
        const x = body.x, z = body.z, dx = Q[0] - x, dz = Q[1] - z, d = Math.hypot(dx, dz);
        const wx = d > 0.12 ? dx / d : 0, wz = d > 0.12 ? dz / d : 0;
        let jump = false;
        if (body.grounded) {
            if (!bT && inside(B.r, x, z, RAD * 0.9) && Math.abs(body.y - B.top) < 0.06) return null;
            const ahead = supported(W, x + wx * 0.5, z + wz * 0.5, body.y);
            const near = gapOf([x - RAD - 0.3, z - RAD - 0.3, x + RAD + 0.3, z + RAD + 0.3], B.r) === 0;
            if (!ahead || (B.top - body.y > STEP - 0.1 && near && !bT)) jump = true;
        }
        // climbing a truss: touching its side and pushing toward it
        let up = 0;
        body.fly = false;
        if (bT && inside(B.r, x, z, RAD + 0.3) && body.y < B.top - 0.2 && body.y + HGT > B.part!.b[1]) return null;
        if (aT && body.y < A.top && inside(A.r, x, z, RAD + 0.3)) { body.fly = true; up = 1; }
        body.gravMul = zoneHas(def, 'lowg', x, body.y, z) ? LOWG : 1;
        body.grip = body.grounded && standing?.k === 'ice' ? ICE_GRIP : 1;
        const ev = body.step(DT, wx, wz, jump, WALK, up);
        if (body.fly) body.vy = Math.min(body.vy, CLIMB);
        const on = ev.touched ? byPart.get(ev.touched) ?? null : null;
        if (body.grounded) standing = on;
        if (on?.k === 'conv' && body.grounded) { body.x += on.conv![0] * DT; body.z += on.conv![1] * DT; }
        if (on && on === B.part && body.grounded && !bT) return null;
        if (on?.k === 'bounce' && body.grounded && on !== A.part) { body.vy = on.v ?? JUMP; body.grounded = false; body.jumped = true; }
        if (ev.killed) return `${A.name} -> ${B.name}: touched a kill brick at (${body.x.toFixed(1)}, ${body.y.toFixed(1)}, ${body.z.toFixed(1)})`;
        if (body.y < low - 14) return `${A.name} -> ${B.name}: fell (from ${A.top} to ${B.top}, gap ${gapOf(A.r, B.r).toFixed(2)}, t=${t.toFixed(2)})`;
    }
    return `${A.name} -> ${B.name}: never got there (at ${body.x.toFixed(1)}, ${body.y.toFixed(1)}, ${body.z.toFixed(1)}; gap ${gapOf(A.r, B.r).toFixed(2)}, rise ${(B.top - A.top).toFixed(2)}, t=${t.toFixed(2)})`;
}

/** the same step by the numbers: the jump's reach (with margin) covers the gap and the rise */
function reachCheck(def: SectionDef, i: number): string | null {
    const t = bestTime(def, i), n = routeNodes(def)(t), A = n[i]!, B = n[i + 1]!;
    const dh = B.top - A.top, gap = gapOf(A.r, B.r);
    if (B.part?.k === 'truss') return gap <= 0.5 ? null : `${A.name} -> truss: ${gap.toFixed(2)} away, must touch it`;
    if (A.part?.k === 'truss' && A.part === B.part) return null;
    // walking on one level (the floor, a deck) or up a step
    if (dh <= STEP && dh >= -STEP && (A.part?.k === 'mark' || B.part?.k === 'mark') && (A.part?.k === 'mark' || !A.part)) return null;
    const v = A.part?.k === 'bounce' ? A.part.v ?? JUMP : JUMP;
    const cx = (B.r[0] + B.r[2]) / 2, cz = (B.r[1] + B.r[3]) / 2;
    const g = zoneHas(def, 'lowg', cx, B.top, cz) ? GRAV * LOWG : GRAV;
    if (dh > jumpHeight(v, g) * 0.8) return `${A.name} -> ${B.name}: rises ${dh.toFixed(2)}, more than 80% of a ${jumpHeight(v, g).toFixed(2)} jump`;
    const travel = Math.max(0, gap - 2 * RAD * 0.9), reach = jumpReach(dh, v, g);
    if (travel > reach * MARGIN) return `${A.name} -> ${B.name}: gap ${gap.toFixed(2)} at rise ${dh.toFixed(2)} needs ${travel.toFixed(2)} of a ${reach.toFixed(2)} reach`;
    return null;
}

describe('jump numbers', () => {
    it('match the controller', () => {
        expect(jumpHeight()).toBeCloseTo(JUMP * JUMP / (2 * GRAV), 6);
        expect(jumpHeight()).toBeGreaterThan(6);
        expect(jumpReach(0)).toBeCloseTo(WALK * 2 * JUMP / GRAV, 6);
        expect(jumpReach(jumpHeight() + 0.01)).toBe(0);
        expect(jumpReach(-4)).toBeGreaterThan(jumpReach(0));
    });

    it('a real jump goes as far as the numbers say', () => {
        // a flat jump between two long platforms, gap a little under the reach: the Body makes it
        const W = new World(); W.groundY = null;
        const gap = jumpReach(0) * 0.95 + 2 * RAD * 0.9;
        W.solid(-20, -1, -2, 0, 0, 2, null); const far = W.solid(gap, -1, -2, gap + 10, 0, 2, null); W.buildGrid();
        const b = new Body(W); b.killY = -1e9; b.set(-10, 0, 0);
        let landed = false;
        for (let k = 0; k < 240 && !landed; k++) {
            const ev = b.step(DT, 1, 0, b.grounded && b.x > RAD * 0.9 - 0.3, WALK);
            if (ev.touched === far) landed = true;
            if (b.y < -5) break;
        }
        expect(landed).toBe(true);
    });
});

describe('the section library', () => {
    it('is big enough, with every tier', () => {
        expect(SECTIONS.length).toBeGreaterThanOrEqual(20);
        for (const tier of [1, 2, 3, 4]) expect(SECTIONS.filter((s) => s.tier === tier).length).toBeGreaterThanOrEqual(LENGTHS.long / 4);
        expect(new Set(SECTIONS.map((s) => s.id)).size).toBe(SECTIONS.length);
    });

    for (const def of SECTIONS) {
        describe(`${def.id} (${def.name})`, () => {
            it('keeps to the room', () => {
                const bad: string[] = [];
                const hatch = exitHatch(def.exit);
                const clear: Box = [ENTRY_HATCH[0], 0, ENTRY_HATCH[1], ENTRY_HATCH[2], ENTRY_CLEAR, ENTRY_PAD[3]];
                def.parts.forEach((p, i) => {
                    const b = swept(p);
                    if (b[0] < -ROOM || b[3] > ROOM || b[2] < -ROOM || b[5] > ROOM) bad.push(`part ${i} leaves the room`);
                    if (b[1] < (p.k === 'mark' ? -1 : 0) || b[4] > def.h - 1) bad.push(`part ${i} goes through the floor or the ceiling`);
                    if (p.k !== 'mark' && overlaps(b, clear)) bad.push(`part ${i} is in the way over the entry hatch`);
                    if (p.k !== 'mark' && b[4] > def.h - TOP_ZONE && !within(rectOf(b), hatch)) bad.push(`part ${i} is up against the ceiling outside the exit hatch`);
                });
                const last = def.parts[def.route[def.route.length - 1]!]!;
                const lr = rectOf(swept(last));
                if (!within([lr[0] - 1.2, lr[1] - 1.2, lr[2] + 1.2, lr[3] + 1.2], hatch)) bad.push('the last step is not well inside the exit hatch');
                if (last.b[4] < def.h - 5 || last.b[4] > def.h - 1.5) bad.push(`the last step's top (${last.b[4]}) is not 1.5 to 5 below the next floor`);
                expect(bad).toEqual([]);
            });

            it('has fair moving parts', () => {
                const bad: string[] = [];
                def.parts.forEach((p, i) => {
                    const onRoute = def.route.includes(i);
                    if (p.blink && onRoute && p.blink.on * p.blink.p < 1.2) bad.push(`part ${i} is there for under 1.2 s`);
                    if (p.blink && p.k === 'kill' && (1 - p.blink.on) * p.blink.p < 1.2) bad.push(`kill part ${i} is off for under 1.2 s`);
                    if (p.conv && Math.hypot(...p.conv) > WALK * 0.6) bad.push(`belt ${i} is too fast to walk against`);
                    if (p.move && Math.hypot(...p.move.d) * Math.PI / p.move.p > WALK) bad.push(`part ${i} moves faster than you walk`);
                    if (p.spin) {
                        const cx = (p.b[0] + p.b[3]) / 2, cz = (p.b[2] + p.b[5]) / 2, r = (p.b[3] - p.b[0]) / 2;
                        const under = def.parts.filter((q) => q.k !== 'spin' && q.b[4] <= p.b[1] + 0.01 && inside(rectOf(q.b), cx, cz)).map((q) => q.b[4]);
                        const floor = under.length ? Math.max(...under) : 0;
                        if (p.b[4] - floor > 3.2) bad.push(`spinner ${i} is too high to jump over`);
                        if (Math.abs(p.spin.w) * r > WALK) bad.push(`spinner ${i} sweeps faster than you walk`);
                    }
                    if (p.turn && Math.abs(p.turn) > 1.5) bad.push(`turntable ${i} turns too fast`);
                });
                for (const z of def.zones ?? []) if (z.k === 'wind' && (z.s ?? 0) > WALK * 0.6) bad.push('the wind is stronger than you can walk against');
                expect(bad).toEqual([]);
            });

            it('every step is within a jump\'s reach', () => {
                const bad: string[] = [];
                for (let i = 0; i < def.route.length + 1; i++) { const e = reachCheck(def, i); if (e) bad.push(e); }
                expect(bad).toEqual([]);
            });

            it('every step can be jumped with the real controller', () => {
                const bad: string[] = [];
                for (let i = 0; i < def.route.length + 1; i++) { const e = tryStep(def, i); if (e) bad.push(e); }
                expect(bad).toEqual([]);
            });
        });
    }
});

describe('the route checker', () => {
    // a copy of the first section with one step moved out of reach: both checks must catch it
    const base = SECTIONS.find((s) => s.id === 'stones')!;
    const broken = (dx: number, dy: number): SectionDef => {
        const parts = base.parts.map((p) => ({ ...p, b: [...p.b] as Box }));
        const i = base.route[2]!, b = parts[i]!.b;
        parts[i]!.b = [b[0] + dx, b[1] + dy, b[2], b[3] + dx, b[4] + dy, b[5]];
        return { ...base, parts };
    };
    it('catches a gap that is too wide', () => {
        const d = broken(-9, 0);
        expect([1, 2, 3].map((i) => reachCheck(d, i)).some((e) => e)).toBe(true);
        expect([1, 2, 3].map((i) => tryStep(d, i)).some((e) => e)).toBe(true);
    });
    it('catches a ledge that is too high', () => {
        // (the controller steps up onto a ledge just over the top of a jump, so 7 would still make it)
        const d = broken(0, 6);
        expect([1, 2, 3].map((i) => reachCheck(d, i)).some((e) => e)).toBe(true);
        expect([1, 2, 3].map((i) => tryStep(d, i)).some((e) => e)).toBe(true);
    });
    it('passes the real thing', () => {
        expect([0, 1, 2, 3].map((i) => tryStep(base, i))).toEqual([null, null, null, null]);
    });
});

describe('a tower', () => {
    it('is shuffled the same way for the same seed, and differently for others', () => {
        const ids = (seed: number, n: number) => planTower(seed, n).map((s) => s.id).join(',');
        expect(ids(1234, 12)).toBe(ids(1234, 12));
        expect(ids(99, 16)).toBe(ids(99, 16));
        const seen = new Set<string>();
        for (let s = 1; s <= 20; s++) seen.add(ids(s * 7919, 12));
        expect(seen.size).toBeGreaterThan(10);
    });

    it('goes from easy at the bottom to brutal at the top, never repeating a section', () => {
        for (const n of Object.values(LENGTHS)) for (const seed of [1, 2, 3, 77, 123456]) {
            const plan = planTower(seed, n);
            expect(plan.length).toBe(n);
            expect(new Set(plan.map((s) => s.id)).size).toBe(n);
            for (let i = 1; i < n; i++) expect(plan[i]!.tier).toBeGreaterThanOrEqual(plan[i - 1]!.tier);
            const c = tierCounts(n);
            for (const tier of [1, 2, 3, 4] as const) expect(plan.filter((s) => s.tier === tier).length).toBe(c[tier]);
        }
    });

    it('chains: each section\'s exit pad is the next one\'s entry pad', () => {
        for (const seed of [5, 6, 7, 8]) {
            const L = layoutTower(planTower(seed, 16));
            const pads = L.sections.map((p) => ({ exit: turnBox(exitPadBox(p.def.exit, p.def.h), p.q, p.base), entry: turnBox([ENTRY_PAD[0], -1, ENTRY_PAD[1], ENTRY_PAD[2], 0, ENTRY_PAD[3]], p.q, p.base) }));
            for (let i = 0; i + 1 < pads.length; i++) expect(pads[i]!.exit.map((v) => Math.round(v * 1000) / 1000)).toEqual(pads[i + 1]!.entry.map((v) => Math.round(v * 1000) / 1000));
            const last = L.sections[L.sections.length - 1]!, roof = turnBox([ENTRY_PAD[0], -1, ENTRY_PAD[1], ENTRY_PAD[2], 0, ENTRY_PAD[3]], L.topQ, L.top);
            expect(turnBox(exitPadBox(last.def.exit, last.def.h), last.q, last.base)).toEqual(roof);
            expect(sectionAt(L, 0)).toBe(0);
            expect(sectionAt(L, L.top)).toBe(L.sections.length);
            expect(sectionAt(L, L.sections[3]!.base + 1)).toBe(3);
        }
    });

    it('turns points the way three.js turns objects', () => {
        // rotation.y = -q * PI / 2 maps (x, z) to (x cos + z sin, -x sin + z cos)
        for (let q = 0; q < 4; q++) {
            const th = -q * Math.PI / 2, [x, z] = rot(q, 3, 7);
            expect(x).toBeCloseTo(3 * Math.cos(th) + 7 * Math.sin(th), 9);
            expect(z).toBeCloseTo(-3 * Math.sin(th) + 7 * Math.cos(th), 9);
        }
    });

    it('blinks and slides on the shared clock', () => {
        expect(blinkOn({ p: 4, on: 0.5, ph: 0 }, 1).on).toBe(true);
        expect(blinkOn({ p: 4, on: 0.5, ph: 0 }, 3).on).toBe(false);
        expect(blinkOn({ p: 4, on: 0.5, ph: 0 }, 1.8).warn).toBe(true);
        const o = partOffset({ d: [10, 0, 0], p: 4, ph: 0 }, 2, [0, 0, 0]);
        expect(o[0]).toBeCloseTo(10, 6);
    });
});

describe('rounds and the finish order', () => {
    it('orders finishers by their time and never counts anyone twice', () => {
        const r = nextRound(null, 42, 1000, 480);
        expect(r.n).toBe(1);
        expect(addFinish(r, 'b', 200.5)).toBe(true);
        expect(addFinish(r, 'a', 150.25)).toBe(true);
        expect(addFinish(r, 'a', 120)).toBe(false);
        expect(addFinish(r, 'c', NaN)).toBe(false);
        expect(r.fin.map(([id]) => id)).toEqual(['a', 'b']);
        expect(placeOf(r, 'a')).toBe(1);
        expect(placeOf(r, 'b')).toBe(2);
        expect(placeOf(r, 'z')).toBe(0);
    });

    it('runs countdown, climb and results', () => {
        const r = nextRound(null, 42, 0, 60);
        expect(phaseOf(r, 0)).toBe('wait');
        expect(r.at).toBe(COUNTDOWN * 1000);
        expect(phaseOf(r, r.at + 1)).toBe('climb');
        expect(timeLeft(r, r.at + 30_000)).toBeCloseTo(30, 6);
        expect(climbOver(r, r.at + 30_000, ['a', 'b'])).toBe(false);
        addFinish(r, 'a', 20);
        expect(climbOver(r, r.at + 30_000, ['a', 'b'])).toBe(false);
        addFinish(r, 'b', 25);
        expect(climbOver(r, r.at + 30_000, ['a', 'b'])).toBe(true);
        expect(climbOver(nextRound(null, 1, 0, 60), 70_000, ['a'])).toBe(true);
        r.end = r.at + 30_000;
        expect(phaseOf(r, r.end + 1)).toBe('post');
        expect(addFinish(r, 'c', 40)).toBe(false);
        expect(postOver(r, r.end + POST * 1000 - 1)).toBe(false);
        expect(postOver(r, r.end + POST * 1000)).toBe(true);
        const r2 = nextRound(r, 42, 100_000, 60);
        expect(r2.n).toBe(2);
        expect(r2.seed).not.toBe(r.seed);
        expect(nextRound(r, 42, 5, 60).seed).toBe(r2.seed);
    });

    it('survives the mesh', () => {
        const r = nextRound(null, 7, 123, 300);
        addFinish(r, 'p1', 99.5);
        expect(readRound(JSON.parse(JSON.stringify(roundJson(r))))).toEqual(r);
        expect(readRound({ n: 'x' })).toBeNull();
        expect(readRound({ ...r, fin: [[1, 2]] })).toBeNull();
        expect(readRound(null)).toBeNull();
    });
});

describe('position frames', () => {
    it('round-trip and order', () => {
        const buf = encodeState(65535, { x: 12.5, y: 301.25, z: -7, yaw: 2, anim: 3, sp: 15.5, round: 4 });
        const got = decodeState(buf)!;
        expect(got.seq).toBe(65535);
        expect(got.s.y).toBeCloseTo(301.25, 3);
        expect(got.s.yaw).toBeCloseTo(2, 3);
        expect(got.s.anim).toBe(3);
        expect(got.s.round).toBe(4);
        expect(newer(0, 65535)).toBe(true);
        expect(newer(65535, 0)).toBe(false);
        expect(decodeState(new Uint8Array(3))).toBeNull();
    });
});
