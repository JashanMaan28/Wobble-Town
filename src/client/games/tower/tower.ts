// Wobble Tower's shape: which sections a round's tower is made of (shuffled by the round's seed, easy at the bottom
// and brutal at the top), where each one sits and which way it's turned, and the boxes every section is built from.
// Pure numbers: the match turns these into meshes and collision boxes, and the tests walk them.

import { GRAV, JUMP, WALK } from '../../engine/constants';
import { ENTRY_HATCH, ENTRY_PAD, ROOM, SECTIONS, exitHatch, exitPad, type Box, type Exit, type SectionDef, type Tier } from './sections';

/** how many sections a tower has, by the lobby's length setting */
export const LENGTHS = { short: 8, normal: 12, long: 16 } as const;
export type TowerLength = keyof typeof LENGTHS;

/** the walls' thickness, outside the room */
export const WALL = 1.5;
/** how high the roof at the top is fenced (you stand on it once you've finished) */
export const SUMMIT_H = 16;

/** a seeded random number generator (mulberry32): the same seed gives the same tower everywhere */
export function rng(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** mixes two numbers into a new seed (a round's seed from the match seed and the round number) */
export function mixSeed(a: number, b: number): number {
    let h = (a ^ Math.imul(b + 0x9e3779b9, 0x85ebca6b)) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0;
    h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
}

/** how many sections of each tier a tower of n sections gets (bottom tiers get the spare ones) */
export function tierCounts(n: number): Record<Tier, number> {
    const base = Math.floor(n / 4), extra = n - base * 4;
    return { 1: base + (extra > 0 ? 1 : 0), 2: base + (extra > 1 ? 1 : 0), 3: base + (extra > 2 ? 1 : 0), 4: base };
}

/** the sections of a tower, bottom first: each tier's sections shuffled by the seed, never one twice */
export function planTower(seed: number, n: number, lib: readonly SectionDef[] = SECTIONS): SectionDef[] {
    const counts = tierCounts(n), out: SectionDef[] = [];
    for (const tier of [1, 2, 3, 4] as const) {
        const pool = lib.filter((s) => s.tier === tier), r = rng(mixSeed(seed, tier));
        for (let i = pool.length - 1; i > 0; i--) {
            const j = Math.floor(r() * (i + 1));
            [pool[i], pool[j]] = [pool[j]!, pool[i]!];
        }
        out.push(...pool.slice(0, Math.min(counts[tier], pool.length)));
    }
    return out;
}

// ---------- turning: everything is turned in quarter turns about the tower's middle ----------

/** quarter turns for an exit side ('n' is the frame itself) */
export const EXIT_TURN: Record<Exit, number> = { n: 0, e: 1, w: 3 };

/** a point turned q quarter turns: 1 = (x, z) -> (-z, x). Matches three.js rotation.y = -q * PI / 2. */
export function rot(q: number, x: number, z: number): [number, number] {
    switch (((q % 4) + 4) % 4) {
        case 1: return [-z, x];
        case 2: return [-x, -z];
        case 3: return [z, -x];
        default: return [x, z];
    }
}

/** a box turned q quarter turns and lifted by `y` */
export function turnBox(b: Box | readonly number[], q: number, y = 0): Box {
    const [ax, az] = rot(q, b[0]!, b[2]!), [bx, bz] = rot(q, b[3]!, b[5]!);
    return [Math.min(ax, bx), b[1]! + y, Math.min(az, bz), Math.max(ax, bx), b[4]! + y, Math.max(az, bz)];
}

/** a rectangle (x0, z0, x1, z1) as a box from y0 to y1 */
const rectBox = (r: readonly number[], y0: number, y1: number): Box => [r[0]!, y0, r[1]!, r[2]!, y1, r[3]!];

// ---------- one tower ----------

export interface Placed {
    def: SectionDef;
    /** its place in the tower (0 = the bottom) */
    i: number;
    /** the height of its floor's top */
    base: number;
    /** quarter turns from its own frame to the tower's */
    q: number;
}

export interface TowerLayout {
    sections: Placed[];
    /** the roof's height (the finish) and how it's turned (its entry pad is the finish pad) */
    top: number;
    topQ: number;
}

export function layoutTower(defs: readonly SectionDef[]): TowerLayout {
    const sections: Placed[] = [];
    let base = 0, q = 0;
    defs.forEach((def, i) => {
        sections.push({ def, i, base, q });
        base += def.h;
        q = (q + EXIT_TURN[def.exit] + 2) % 4;
    });
    return { sections, top: base, topQ: q };
}

/** which section a height is in: -1 below the tower, sections.length on the roof */
export function sectionAt(L: TowerLayout, y: number): number {
    if (y >= L.top - 0.5) return L.sections.length;
    for (let i = L.sections.length - 1; i >= 0; i--) if (y >= L.sections[i]!.base - 0.5) return i;
    return 0;
}

/** how far up the tower a height is (0 at the bottom, 1 on the roof) */
export const progressOf = (L: TowerLayout, y: number): number => Math.max(0, Math.min(1, y / Math.max(1, L.top)));

// ---------- the boxes a floor is made of (in the section's own frame) ----------

export interface FloorPiece {
    b: Box;
    /** the safe pad you arrive on (drawn in the tier's colour) */
    pad?: boolean;
    /** neon red: back to the bottom */
    kill?: boolean;
}

/**
 * A floor at y = 0 in a section's own frame: one slab with a hatch in front of the entry pad, so you come up from the
 * section below. 'ground' has no hatch (the bottom of the tower). 'lava' sinks the slab half a stud and covers it in
 * neon red, all but the pad; its underside stays plain, so a head bumping it from below is safe.
 */
export function floorPieces(kind: 'ground' | 'normal' | 'lava'): FloorPiece[] {
    const R = ROOM, [hx0, hz0, hx1, hz1] = ENTRY_HATCH, [px0, pz0, px1, pz1] = ENTRY_PAD;
    if (kind === 'ground') return [{ b: [-R, -1, -R, R, 0, R] }, { b: rectBox(ENTRY_PAD, -1, 0.02), pad: true }];
    const slabs: Box[] = [
        [-R, -1, -R, R, 0, hz0],
        [-R, -1, hz0, hx0, 0, hz1],
        [hx1, -1, hz0, R, 0, hz1],
        [-R, -1, pz0, px0, 0, R],
        [px1, -1, pz0, R, 0, R],
    ];
    const out: FloorPiece[] = [{ b: [px0, -1, pz0, px1, 0, pz1], pad: true }];
    if (kind === 'normal') { for (const b of slabs) out.push({ b }); return out; }
    // lava: sunk half a stud below the pad (standing at the pad's edge is safe, stepping off isn't), plain underneath
    for (const b of slabs) out.push({ b: [b[0], -1, b[2], b[3], -0.8, b[5]] }, { b: [b[0], -0.8, b[2], b[3], -0.5, b[5]], kill: true });
    return out;
}

/** the outer walls of a room `h` tall (from its floor's underside to the next floor's), in its own frame */
export function wallBoxes(h: number): Box[] {
    const R = ROOM, W = WALL, y0 = -1, y1 = h - 1;
    return [
        [-R - W, y0, -R - W, R + W, y1, -R],
        [-R - W, y0, R, R + W, y1, R + W],
        [-R - W, y0, -R, -R, y1, R],
        [R, y0, -R, R + W, y1, R],
    ];
}

/** the exit pad and hatch of a section, in its own frame */
export const exitPadBox = (exit: Exit, h: number): Box => rectBox(exitPad(exit), h - 1, h);
export const exitHatchRect = (exit: Exit): [number, number, number, number] => exitHatch(exit);

/** the floor above a section (the next one's), turned into this section's frame: what it bumps its head on */
export function ceilingPieces(exit: Exit, h: number, kind: 'normal' | 'lava' = 'normal'): FloorPiece[] {
    const q = (EXIT_TURN[exit] + 2) % 4;
    return floorPieces(kind).map((p) => ({ ...p, b: turnBox(p.b, q, h) }));
}

/** a part's box at time t (seconds into the climb), in its section's frame; moving parts slide smoothly back and forth */
/** how far along its slide (0..1) a moving part is at time t: eased there and back */
export function slideK(move: { p: number; ph: number }, t: number): number {
    return 0.5 - 0.5 * Math.cos(2 * Math.PI * (t / move.p + move.ph));
}

export function partOffset(move: { d: readonly number[]; p: number; ph: number } | undefined, t: number, out: [number, number, number]): [number, number, number] {
    if (!move) { out[0] = out[1] = out[2] = 0; return out; }
    const k = slideK(move, t);
    out[0] = move.d[0]! * k; out[1] = move.d[1]! * k; out[2] = move.d[2]! * k;
    return out;
}

/** a blinking part is there now; `warn` = it's about to go (flash it) */
export function blinkOn(blink: { p: number; on: number; ph: number } | undefined, t: number): { on: boolean; warn: boolean } {
    if (!blink) return { on: true, warn: false };
    const f = ((t / blink.p + blink.ph) % 1 + 1) % 1, on = f < blink.on;
    return { on, warn: on && (blink.on - f) * blink.p < 0.45 };
}

/** a gust's strength now (0..1): wind zones blow for a while, then rest */
export function gustAt(p: number, t: number): number {
    const s = Math.sin(2 * Math.PI * t / p);
    return s > 0.2 ? Math.min(1, (s - 0.2) / 0.5) : 0;
}

// ---------- what a jump can do (from the character controller's numbers) ----------

/**
 * How far sideways a jump at walking speed carries you before you come back down to `dh` above where you took off
 * (dh < 0: lower). 0 when you can't get that high. `v` is the take-off speed (a bounce pad's is higher) and `g` the
 * gravity (low gravity zones pull less).
 */
export function jumpReach(dh: number, v = JUMP, g = GRAV): number {
    const disc = v * v - 2 * g * dh;
    if (disc < 0) return 0;
    return WALK * (v + Math.sqrt(disc)) / g;
}

/** the highest a jump takes your feet */
export const jumpHeight = (v = JUMP, g = GRAV): number => v * v / (2 * g);
