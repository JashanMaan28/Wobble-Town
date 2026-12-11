// Wobble Gum's numbers: the islands of both worlds, the way up between them, the flavors, the gum, rebirths, and how
// high a bubble carries you. Pure tables and formulas (no three.js, no DOM), so the tests can check the game can be
// finished, and how long it takes (balance.test.ts plays it through).
//
// The islands are numbered across both worlds: World 1 is islands 0 to 13, World 2 is 14 to 23. World 2 is far off to
// the side (W2_X), opens at the top of World 1 once you have W2_REBIRTHS rebirths, and has its own flavors and gum
// that carry on from World 1's. Its islands are each a different shape (their pads, below), and the way up from each
// is a different kind of course: bobbing shells, clouds that blink out, bounce pads, wind, and so on (PathKind).

import { GRAV, JUMP } from '../../engine/constants';
import { EGGS, MAX_EQUIPPED, asVariant, petById, type PetInst, type Variant } from './pets';

/** seconds between puffs while you hold the button */
export const PUFF = 0.3;
/** a plain jump with no bubble */
export const BASE_JUMP = JUMP * JUMP / (2 * GRAV);
/** walking speed in the air under a bubble */
export const AIR_SPEED = 24;

/** the first island of World 2, how far off to the side it is, and the rebirths it takes to get in */
export const W2 = 14;
export const W2_X = 6000;
export const W2_REBIRTHS = 5;
export const worldOf = (zone: number): 1 | 2 => zone >= W2 ? 2 : 1;
/** World 2's bubbles are this much bigger for the same jump (its numbers carry on from World 1's) */
const SCALE: Record<1 | 2, number> = { 1: 1, 2: 10000 };

const A = 1.613, P = 0.375;
/** how high a bubble of this size carries you, in that world */
export const jumpHeight = (bubble: number, world: 1 | 2 = 1): number => BASE_JUMP + (bubble > 0 ? A * Math.pow(bubble / SCALE[world], P) : 0);
/** the smallest bubble that carries you `h` studs up (with a little to spare for the landing) */
export const bubbleFor = (h: number, world: 1 | 2 = 1): number => Math.ceil(Math.pow(Math.max(0, h * 1.04 + 2 - BASE_JUMP) / A, 1 / P) * SCALE[world]);

/** the take-off speed and the gravity for a jump that reaches `h`: big bubbles rise for longer and float down */
export function jumpArc(bubble: number, world: 1 | 2 = 1, lift = 1): { v: number; g: number; h: number } {
    const h = jumpHeight(bubble, world) * lift;
    if (bubble <= 0 && lift === 1) return { v: JUMP, g: GRAV, h };
    const t = JUMP / GRAV + 0.5 * Math.pow(Math.max(0, h - BASE_JUMP), 0.33);
    return { v: 2 * h / t, g: 2 * h / (t * t), h };
}

// ---------- flavors and gum ----------
export interface Flavor { name: string; cap: number; price: number; col: string }
export interface Gum { name: string; power: number; price: number }

const CAPS = [
    25, 60, 150, 400, 1000, 2500, 6000, 15000, 40000, 1e5, 2.5e5, 6e5, 1.5e6, 4e6,
    1e7, 2.5e7, 6e7, 1.5e8, 4e8, 1e9, 2.5e9, 6e9, 1.5e10, 4e10,
];
const MULTS = [
    1, 2, 3, 5, 8, 12, 18, 27, 40, 60, 90, 135, 200, 300,
    450, 675, 1000, 1500, 2250, 3400, 5000, 7500, 11000, 17000,
];
const POWERS = [
    1, 2, 5, 12, 30, 75, 180, 450, 1200, 3000, 7500, 18000, 45000, 120000,
    3e5, 7.5e5, 1.8e6, 4.5e6, 1.2e7, 3e7, 7.5e7, 1.8e8, 4.5e8, 1.2e9,
];
/** round to two figures: 6075000 -> 6100000 */
export const nice = (n: number): number => { const m = Math.pow(10, Math.max(0, Math.floor(Math.log10(n)) - 1)); return Math.round(n / m) * m; };
/** what one full bubble sells for on island i with flavor i: the yardstick every price is set by */
export const sale = (i: number): number => CAPS[i]! * MULTS[i]!;
/** the boost from pets and rebirths a player should have by island i: every price expects it, so a better boost
 *  makes the game quicker, but no boost can make it trivial */
export const CURVE = 1.45;
export const curve = (i: number): number => Math.pow(CURVE, i);
/** what `bubbles` full bubbles on island i come to, for a player on the curve */
const worth = (bubbles: number, i: number): number => nice(bubbles * curve(i) * sale(i));
/** full bubbles sold (on the curve) that buy the next flavor, and the next gum */
const FLAVOR_BUBBLES = 22, GUM_BUBBLES = 11;

const FLAVOR_LOOK: [string, string][] = [
    ['Classic Pink', '#ff7eb6'], ['Blueberry', '#5c9dff'], ['Lime Zing', '#8ce04a'], ['Orange Fizz', '#ffa23e'], ['Grape Pop', '#a45cff'], ['Minty Frost', '#6ff0d8'],
    ['Cherry Bomb', '#ff4d5e'], ['Golden Honey', '#ffd43b'], ['Cotton Cloud', '#ffd6f5'], ['Electric Lemon', '#f4ff52'], ['Midnight Cola', '#5a4fcf'], ['Dragonfruit', '#ff3fa4'],
    ['Stardust', '#c8f7ff'], ['Galaxy Swirl', '#ff5fd2'],
    ['Sea Foam', '#7fe8e0'], ['Thunder Sour', '#ffe14d'], ['Toadstool Berry', '#e8504f'], ['Glacier Mint', '#bfefff'], ['Gale Grape', '#9b8cff'],
    ['Tick-Tock Toffee', '#d9a066'], ['Moon Cheese', '#fff1a8'], ['Prism Pop', '#ff9df0'], ['Nebula Nectar', '#8a5cff'], ['Core Fusion', '#ff3df0'],
];
/** a flavor is how big a bubble you can blow. World 2's first comes free with the way in (so it has no price). */
export const FLAVORS: readonly Flavor[] = FLAVOR_LOOK.map(([name, col], i) => ({ name, col, cap: CAPS[i]!, price: i && i !== W2 ? worth(FLAVOR_BUBBLES, i - 1) : 0 }));

const GUM_NAMES = [
    'Plain Stick', 'Chewy Cube', 'Double Chew', 'Mega Chew', 'Turbo Gum', 'Hyper Gum', 'Atomic Gum', 'Rocket Gum', 'Thunder Gum', 'Plasma Gum', 'Quantum Gum', 'Nova Gum', 'Cosmic Gum', 'Infinity Gum',
    'Tide Gum', 'Storm Gum', 'Spore Gum', 'Frostbite Gum', 'Cyclone Gum', 'Clockwork Gum', 'Lunar Gum', 'Prism Gum', 'Nebula Gum', 'Singularity Gum',
];
/** the gum is how much the bubble grows with every puff */
export const GUMS: readonly Gum[] = GUM_NAMES.map((name, i) => ({ name, power: POWERS[i]!, price: i && i !== W2 ? worth(GUM_BUBBLES, i - 1) : 0 }));

/** what one egg costs: some full bubbles sold on its island */
export const eggPrice = (tier: number): number => { const E = EGGS[tier]; return E ? worth(E.bubbles, E.zone) : Infinity; };

// ---------- the islands ----------
/** how the way up from an island works */
export type PathKind =
    | 'clouds'   // World 1: still clouds
    | 'bob'      // seashells that rise and sink
    | 'blink'    // storm clouds that vanish for a moment, one after another
    | 'bounce'   // mushroom pads: a jump from one goes twice as high
    | 'slide'    // ice floes that slide from side to side
    | 'wind'     // gusts that blow you sideways while you're in the air
    | 'spin'     // cogs that go round in circles
    | 'crumble'  // moon rocks that fall away soon after you land on them
    | 'mix'      // sliding and blinking, turn about
    | 'pulse';   // nebula puffs that grow and shrink
export const PATH_HINT: Record<PathKind, string> = {
    clouds: 'HOP THE CLOUDS', bob: 'RIDE THE BOBBING SHELLS', blink: 'STORM CLOUDS BLINK OUT', bounce: 'BOUNCY MUSHROOMS JUMP DOUBLE', slide: 'THE ICE FLOES SLIDE',
    wind: 'MIND THE GUSTS', spin: 'THE COGS GO ROUND', crumble: 'MOON ROCKS CRUMBLE', mix: 'SLIDING AND BLINKING', pulse: 'THE PUFFS GROW AND SHRINK',
};

/** a flat walkable top: a polygon (u along the way to the next island, v across it), its height above the lawn, and how deep it goes */
export interface Pad { pts: readonly (readonly [number, number])[]; hole?: readonly (readonly [number, number])[]; y: number; depth: number; ice?: boolean; /** solid on every side (a raised block), not only from above */ wall?: boolean }

export interface Zone {
    name: string;
    world: 1 | 2;
    /** the height of its lawn (from the bottom of its world) */
    y: number;
    /** coins per bubble sold here */
    mult: number;
    /** lawn, edge and soil colours, and the colour of its signs */
    top: string; side: string; soil: string; sign: string;
    /** the sky at this height: top and bottom colour, and how bright the stars are */
    sky: [string, string, number];
    /** the platforms up to the next island: how many, and how far up each hop is (0 on the last island of a world) */
    clouds: number; rise: number;
    path: PathKind;
    /** what it's made of: World 1's islands are one square; World 2's are shaped */
    pads: readonly Pad[];
}

type Look = [name: string, top: string, side: string, soil: string, sign: string, skyTop: string, skyBottom: string, stars: number];
const W1_LOOK: Look[] = [
    ['Gum Meadow', '#7ed957', '#5cb845', '#a9744f', '#2f9e44', '#4a9fe6', '#cfeeff', 0],
    ['Cloud Garden', '#f4f9ff', '#cfe3f7', '#a9c6e8', '#3b8cff', '#4a9fe6', '#d8f1ff', 0],
    ['Candy Cliffs', '#ff9ec7', '#f06ea5', '#b9467c', '#d6336c', '#5aa4ee', '#ffe3f1', 0],
    ['Frost Peaks', '#c9f2ff', '#8fd3f0', '#5a9cc4', '#1c7ed6', '#3f86d8', '#d6f6ff', 0],
    ['Sunset Docks', '#ffc078', '#f08c3a', '#a85a2a', '#e8590c', '#5b4fc7', '#ffb38a', 0.1],
    ['Lava Bakery', '#ff8a5c', '#e8502a', '#8f2a14', '#c92a2a', '#6a2f8f', '#ff8f6b', 0.2],
    ['Moon Base', '#c5cad6', '#8f97aa', '#5c6378', '#495057', '#1b2a6b', '#7a6fd0', 0.6],
    ['Crystal Caves', '#8ff0e0', '#3cc9b4', '#1f7f78', '#0c8599', '#12205c', '#3f8fb0', 0.7],
    ['Rainbow Summit', '#b197fc', '#845ef7', '#5f3dc4', '#7048e8', '#0d1445', '#4b3fa8', 0.9],
    ['The Crown', '#ffe066', '#f5b301', '#b07a00', '#c98a00', '#070a2a', '#2a2170', 1],
    ['Neon City', '#3df5c8', '#12b5a0', '#0a5f66', '#0ca678', '#05061f', '#3a1466', 1],
    ['Star Forge', '#ffb347', '#ff7a1a', '#8a3a00', '#d9480f', '#030414', '#4a1f12', 1],
    ['Gumdrop Galaxy', '#ff6bd6', '#c13bd0', '#6c1d99', '#ae3ec9', '#020312', '#1a0f45', 1],
    ['The Wobbleverse', '#ffffff', '#ffd6f5', '#b197fc', '#e64980', '#000008', '#2b0a3d', 1],
];

// ---- World 2's shapes ----
type Pt = readonly [number, number];
/** a regular polygon (or a circle, with enough sides) about (cu, cv) */
export function ngon(n: number, r: number, cu = 0, cv = 0, turn = 0): Pt[] {
    return Array.from({ length: n }, (_, k) => { const a = turn + k * Math.PI * 2 / n; return [Math.round((cu + Math.cos(a) * r) * 100) / 100, Math.round((cv + Math.sin(a) * r) * 100) / 100] as const; });
}
/** a star: points alternate between the outer and the inner radius */
const star = (n: number, ro: number, ri: number): Pt[] => ngon(n * 2, 1).map(([u, v], k) => [Math.round(u * (k % 2 ? ri : ro) * 100) / 100, Math.round(v * (k % 2 ? ri : ro) * 100) / 100] as const);
/** a cog: a circle with square teeth */
function gear(teeth: number, r: number, tooth: number): Pt[] {
    const out: Pt[] = [], n = teeth * 4;
    for (let k = 0; k < n; k++) {
        const a = k * Math.PI * 2 / n, rr = k % 4 === 1 || k % 4 === 2 ? r + tooth : r;
        out.push([Math.round(Math.cos(a) * rr * 100) / 100, Math.round(Math.sin(a) * rr * 100) / 100]);
    }
    return out;
}
/** an uneven outline: radii at even angles */
const blob = (rs: readonly number[]): Pt[] => rs.map((r, k) => { const a = k * Math.PI * 2 / rs.length; return [Math.round(Math.cos(a) * r * 100) / 100, Math.round(Math.sin(a) * r * 100) / 100] as const; });
const rect = (u0: number, v0: number, u1: number, v1: number): Pt[] => [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];

/** where things stand on every World 2 island (u along the way up, v across): all of them on the lawn at y = 0 */
export const SPOTS = { spawn: [-13, 0], sign: [-18, 0], stall: [0, 15], egg: [0, -15], launch: [16, 0] } as const;

const W2_LOOK: [...Look, PathKind, Pad[]][] = [
    ['Coral Lagoon', '#ffe3b3', '#f2c48d', '#d98b5f', '#0c8599', '#3bb7e8', '#c9f5ff', 0, 'bob',
        [{ pts: ngon(40, 26), hole: ngon(24, 8.5, 2, 0), y: 0, depth: 6 }, { pts: ngon(24, 9, 2, 0), y: -1.6, depth: 2 }]],
    ['Thunder Mesa', '#c98a5a', '#a0623a', '#6e3f22', '#5c7cfa', '#3b4a7a', '#9aa7c7', 0.1, 'blink',
        [{ pts: ngon(8, 27, 0, 0, Math.PI / 8), y: 0, depth: 9 }, { pts: rect(6, 8, 16, 18), y: 3, depth: 3, wall: true }, { pts: rect(9, 11, 14, 16), y: 6, depth: 3, wall: true },
            { pts: rect(-16, -18, -6, -8), y: 3, depth: 3, wall: true }]],
    ['Mushroom Grove', '#e8504f', '#c23a3a', '#f3e6d0', '#c2255c', '#4e8f5a', '#d6f5c9', 0, 'bounce',
        [{ pts: ngon(36, 24), y: 0, depth: 4 }, { pts: ngon(20, 5, -13, 13), y: 4, depth: 1.5, wall: true }, { pts: ngon(18, 4, 13, -14), y: 7, depth: 1.5, wall: true }]],
    ['Glacier Shelf', '#eaf8ff', '#a5dcf5', '#5fa8d3', '#1971c2', '#6fb5e8', '#effaff', 0, 'slide',
        [{ pts: blob([27, 23, 26, 22.5, 27, 24, 26, 22.5, 27, 23]), y: 0, depth: 8, ice: true }]],
    ['Windy Spires', '#9fd6a0', '#6fa874', '#7c6a5a', '#2b8a3e', '#5e9ed6', '#e3f1ff', 0.05, 'wind',
        [{ pts: ngon(6, 24), y: 0, depth: 7 },
            { pts: ngon(6, 6, -22, 22, Math.PI / 6), y: 1, depth: 3 }, { pts: ngon(6, 6, -22, -22, Math.PI / 6), y: 3, depth: 3 }, { pts: ngon(6, 6, 22, 22, Math.PI / 6), y: 5, depth: 3 }]],
    ['Clockwork Gardens', '#7bc47f', '#b08d57', '#6b5236', '#b08d57', '#c48a4a', '#f5e0c3', 0.1, 'spin',
        [{ pts: gear(14, 23, 3.5), y: 0, depth: 5 }, { pts: ngon(6, 4.5), y: 2, depth: 2, wall: true }]],
    ['Lunar Crater', '#d8dbe3', '#a9aebb', '#6c7183', '#5f3dc4', '#0b1033', '#3d3f6e', 0.85, 'crumble',
        [{ pts: blob([27, 26, 27.5, 26.5, 27, 25.5, 27, 26, 27.5, 26, 27, 25.5, 26.5, 27, 26, 27]), hole: ngon(20, 9), y: 0, depth: 7 }, { pts: ngon(20, 9.5), y: -3, depth: 2 }]],
    ['Prism Peaks', '#e5dbff', '#b197fc', '#7048e8', '#ae3ec9', '#2a1d6b', '#d0bfff', 0.5, 'mix',
        [{ pts: star(6, 29, 21.5), y: 0, depth: 8 }, { pts: ngon(6, 3, -8, 9), y: 3, depth: 3, wall: true }]],
    ['Nebula Reef', '#6741d9', '#4c2fa8', '#2b1a66', '#f06595', '#0a0626', '#4b1f6e', 1, 'pulse',
        [{ pts: ngon(28, 22), y: 0, depth: 5 },
            { pts: ngon(14, 6, 21.5, 21.5), y: 1.5, depth: 2 }, { pts: ngon(14, 6, -21.5, 21.5), y: -1, depth: 2 }, { pts: ngon(14, 6, -21.5, -21.5), y: 2.5, depth: 2 }, { pts: ngon(14, 6, 21.5, -21.5), y: 0, depth: 2 }]],
    ['The Gum Core', '#ffd6f5', '#ff8cc6', '#c2255c', '#e64980', '#05010f', '#3a0a3d', 1, 'clouds',
        [{ pts: ngon(48, 30), y: 0, depth: 6 }, { pts: ngon(16, 5), y: 1.5, depth: 1.5, wall: true }]],
];

/** World 1's square lawn */
export const ISLE = 22;
export const THICK = 5;
const SQUARE: Pad[] = [{ pts: rect(-ISLE, -ISLE, ISLE, ISLE), y: 0, depth: THICK }];

/** each hop up is what four fifths of that island's flavor can lift, so a nearly full bubble is enough */
const hopRise = (i: number): number => Math.floor((jumpHeight(CAPS[i]! * 0.8, worldOf(i)) - 2.5) / 1.04);
const hopsOf = (i: number, path: PathKind): number => path === 'bounce' ? 3 : i >= W2 ? 6 : 5 + Math.min(3, Math.floor(i / 3));

export const ZONES: readonly Zone[] = (() => {
    const out: Zone[] = [];
    const add = (look: Look, i: number, path: PathKind, pads: Pad[], last: boolean, y: number): number => {
        const [name, top, side, soil, sign, st, sb, stars] = look;
        const clouds = last ? 0 : hopsOf(i, path), rise = last ? 0 : hopRise(i) * (path === 'bounce' ? 2 : 1);
        out.push({ name, world: worldOf(i), y, mult: MULTS[i]!, top, side, soil, sign, sky: [st, sb, stars], clouds, rise, path: last ? 'clouds' : path, pads });
        return y + (clouds + 1) * rise;
    };
    let y = 0;
    W1_LOOK.forEach((l, i) => { y = add(l, i, 'clouds', SQUARE, i === W1_LOOK.length - 1, y); });
    y = 0;
    W2_LOOK.forEach(([...l], k) => { const [n, a, b, c, d, e, f, g, path, pads] = l; y = add([n, a, b, c, d, e, f, g], W2 + k, path, pads, k === W2_LOOK.length - 1, y); });
    return out;
})();
/** the last island of each world */
export const lastOf = (world: 1 | 2): number => world === 1 ? W2 - 1 : ZONES.length - 1;
export const firstOf = (world: 1 | 2): number => world === 1 ? 0 : W2;

/** the ring the islands climb round: World 1 nine to a turn, World 2 eight */
export const RING = 240;
const TURN: Record<1 | 2, number> = { 1: 9, 2: 8 };

/** the middle of island i (World 2's are W2_X off to the side) */
export function zonePos(i: number): { x: number; y: number; z: number } {
    const w = worldOf(i), k = i - firstOf(w), a = k * (Math.PI * 2 / TURN[w]) + (w === 2 ? Math.PI / 8 : 0);
    return { x: Math.round(Math.cos(a) * RING) + (w === 2 ? W2_X : 0), y: ZONES[i]!.y, z: Math.round(Math.sin(a) * RING) };
}

/** the way from island i to the next, along the nearer axis (so islands and their courses stay square to the world) */
export function frameOf(i: number): { ux: number; uz: number; vx: number; vz: number } {
    const c = zonePos(i), last = i === lastOf(worldOf(i)), n = last ? { x: c.x + (c.x - (worldOf(i) === 2 ? W2_X : 0)), z: c.z * 2 } : zonePos(i + 1);
    const dx = n.x - c.x, dz = n.z - c.z;
    const u = Math.abs(dx) > Math.abs(dz) ? { x: Math.sign(dx), z: 0 } : { x: 0, z: Math.sign(dz) };
    return { ux: u.x, uz: u.z, vx: -u.z, vz: u.x };
}
/** a point given along the way (u) and across it (v) from island i's middle */
export function isleAt(i: number, u: number, v: number): { x: number; z: number } {
    const c = zonePos(i), f = frameOf(i);
    return { x: c.x + f.ux * u + f.vx * v, z: c.z + f.uz * u + f.vz * v };
}
/** how far the island's lawn reaches along the way up (where the course starts) */
export function reach(i: number): number {
    const p = ZONES[i]!.pads[0]!;
    let r = 0;
    for (const [u, v] of p.pts) if (Math.abs(v) < 6) r = Math.max(r, u);
    return r || Math.max(...p.pts.map(([u]) => u));
}

export interface Cloud {
    x: number; y: number; z: number; half: number;
    /** the big one half way: where you come back to after a fall; it never moves */
    rest: boolean;
    /** how it moves (the path's kind, or 'clouds' when it keeps still), and where in its cycle it starts (0..1) */
    kind: PathKind; phase: number;
    /** across the way, for sliding and gusts */
    vx: number; vz: number;
}
/** the platforms from island i up to the next one, in order */
export function cloudsOf(i: number): Cloud[] {
    const Z = ZONES[i]!, out: Cloud[] = [];
    if (!Z.clouds) return out;
    const a = zonePos(i), b = zonePos(i + 1), dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz), ux = dx / d, uz = dz / d;
    // how far the lawns reach along the way across
    let e0: number, e1: number;
    if (Z.world === 1) e0 = e1 = ISLE / Math.max(Math.abs(ux), Math.abs(uz));
    else { e0 = reach(i) - 2; e1 = 19; }
    const step = (d - e0 - e1) / (Z.clouds + 1), mid = Math.ceil(Z.clouds / 2), f = frameOf(i);
    for (let k = 1; k <= Z.clouds; k++) {
        const s = e0 + step * k, rest = k === mid, side = rest ? 0 : (k % 2 ? 1 : -1) * (Z.world === 1 ? 6 : 4);
        const kind: PathKind = rest ? 'clouds' : Z.path === 'mix' ? (k % 2 ? 'slide' : 'blink') : Z.path;
        const half = rest ? 6.5 : Z.world === 1 ? (i < 6 ? 5 : 4.2) : Z.path === 'bounce' ? 5.5 : 4.6;
        out.push({ x: a.x + ux * s - uz * side, y: a.y + Z.rise * k, z: a.z + uz * s + ux * side, half, rest, kind, phase: (k * 0.37) % 1, vx: f.vx, vz: f.vz });
    }
    return out;
}

/** where a moving platform is at time t: its offset, and its half size (null while it's gone) */
export interface CloudPose { dx: number; dy: number; dz: number; half: number; on: boolean; /** about to vanish (blinks a warning) */ warn: boolean }
export const BOB = 0.28, SLIDE = 9, SPIN = 5.5, GUST = 9;
export const BLINK_ON = 3.2, BLINK_OFF = 1.6, CRUMBLE_AFTER = 0.75, CRUMBLE_BACK = 3;
export function cloudPose(c: Cloud, rise: number, t: number, out: CloudPose): CloudPose {
    out.dx = out.dy = out.dz = 0; out.half = c.half; out.on = true; out.warn = false;
    const T = (len: number): number => ((t / len + c.phase) % 1 + 1) % 1;
    switch (c.kind) {
        case 'bob': out.dy = Math.sin(T(4.5) * Math.PI * 2) * rise * BOB; break;
        case 'slide': { const s = Math.sin(T(6) * Math.PI * 2) * SLIDE; out.dx = c.vx * s; out.dz = c.vz * s; break; }
        case 'spin': { const a = T(7) * Math.PI * 2; out.dx = Math.cos(a) * SPIN; out.dz = Math.sin(a) * SPIN; break; }
        case 'blink': { const p = T(BLINK_ON + BLINK_OFF) * (BLINK_ON + BLINK_OFF); out.on = p < BLINK_ON; out.warn = p > BLINK_ON - 0.8 && p < BLINK_ON; break; }
        case 'pulse': out.half = c.half * (0.62 + 0.38 * Math.cos(T(5) * Math.PI * 2)); break;
        default: break;
    }
    return out;
}
/** which way the wind blows on a gusty course at time t (across the way, -1..1; 0 between gusts) */
export function gustAt(t: number): number {
    const p = ((t % 8) + 8) % 8;
    return p < 2.5 ? Math.sin(p / 2.5 * Math.PI) : p >= 4 && p < 6.5 ? -Math.sin((p - 4) / 2.5 * Math.PI) : 0;
}

/** what a bubble sells for on island `zone` (`boost` = pets and rebirths) */
export const sellValue = (bubble: number, zone: number, boost = 1): number => Math.floor(Math.floor(bubble) * (ZONES[zone]?.mult ?? 1) * boost);
/** coins for the first landing on an island */
export const firstVisit = (zone: number): number => zone <= 0 || zone === W2 ? 0 : worth(3, zone - 1);
/** a coin lying on an island */
export const pickupValue = (zone: number): number => Math.max(3, Math.round(sale(zone) * curve(zone) * 0.04));
/** the bubble on screen: its radius in studs */
export const bubbleRadius = (bubble: number, world: 1 | 2 = 1): number => bubble <= 0 ? 0 : 0.45 + 0.3 * Math.log2(1 + bubble / SCALE[world] * (world === 2 ? 30 : 1));

// ---------- rebirths ----------
/** the island you must have reached for your next rebirth: further each time, in the world you're in */
export function rebirthZone(rebirths: number, w2 = false): number {
    return w2 ? Math.min(ZONES.length - 1, W2 + 2 + Math.max(0, rebirths - W2_REBIRTHS)) : Math.min(W2 - 1, 6 + rebirths);
}
/** what the next rebirth costs: many full bubbles on the island it asks for, and more each time */
export const REBIRTH_BUBBLES = 40, REBIRTH_GROWTH = 1.12;
export const rebirthCost = (rebirths: number, w2 = false): number => worth(REBIRTH_BUBBLES * Math.pow(REBIRTH_GROWTH, rebirths), rebirthZone(rebirths, w2));
/** what rebirths multiply coins by, and each puff by */
export const rebirthCoins = (rebirths: number): number => 1 + rebirths * 0.5;
export const rebirthPuff = (rebirths: number): number => 1 + rebirths * 0.25;
/** can I go through to World 2? */
export const canEnterW2 = (s: Pick<Save, 'top' | 'rebirths' | 'w2'>): boolean => s.w2 === 1 || (s.top >= W2 - 1 && s.rebirths >= W2_REBIRTHS);

/** 1234567 as 1.23M */
export function short(n: number): string {
    n = Math.floor(n);
    if (n < 10000) return String(n);
    const u = ['K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx'];
    let i = -1, v = n;
    while (v >= 1000 && i < u.length - 1) { v /= 1000; i++; }
    const t = v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2);
    return (t.includes('.') ? t.replace(/\.?0+$/, '') : t) + u[i]!;
}

// ---------- what's kept between visits ----------
export interface Save {
    coins: number; bubble: number; flavor: number; gum: number; top: number; at: number;
    /** every pet I own, the ones walking with me (their ids), the kinds I've ever found, and eggs opened */
    inv: PetInst[]; eq: number[]; seen: string[]; rolls: number;
    /** the next pet's id, how many storage upgrades I bought, and my rebirths */
    next: number; slots: number; rebirths: number;
    /** 1 once World 2 is open */
    w2: 0 | 1;
    /** coins earned, ever (for the leaderboard), and what the leaderboards have been told so far */
    earned: number; told: { eggs: number; coins: number; reb: number };
    /** pet kinds the auto-delete pass throws away as they hatch */
    trash: string[];
    /** the premium hatches (their server ids) already in this save, so one is never added twice */
    ph: number[];
}
export const newSave = (): Save => ({
    coins: 0, bubble: 0, flavor: 0, gum: 0, top: 0, at: 0, inv: [], eq: [], seen: [], rolls: 0, next: 1, slots: 0, rebirths: 0, w2: 0,
    earned: 0, told: { eggs: 0, coins: 0, reb: 0 }, trash: [], ph: [],
});
/** how many premium hatch ids a save remembers (the server stops offering one once the game says it has it) */
export const PH_KEEP = 300;

const int = (v: unknown, max: number): number => typeof v === 'number' && isFinite(v) ? Math.max(0, Math.min(max, Math.floor(v))) : 0;
/** read a save, whatever state it's in (older saves kept pets as counts of each kind) */
export function readSave(text: string | null): Save {
    const s = newSave();
    if (!text) return s;
    try {
        const o = JSON.parse(text) as Record<string, unknown>;
        s.w2 = o.w2 === 1 ? 1 : 0;
        const lastZ = s.w2 ? ZONES.length - 1 : W2 - 1;
        s.coins = int(o.coins, 1e30);
        s.flavor = int(o.flavor, s.w2 ? FLAVORS.length - 1 : W2 - 1);
        s.gum = int(o.gum, s.w2 ? GUMS.length - 1 : W2 - 1);
        s.top = int(o.top, lastZ);
        s.at = Math.min(s.w2 ? lastZ : s.top, int(o.at, lastZ));
        if (!s.w2 && s.at > s.top) s.at = s.top;
        s.bubble = Math.min(FLAVORS[s.flavor]!.cap, int(o.bubble, 1e12));
        s.rolls = int(o.rolls, 1e12);
        s.slots = int(o.slots, 100);
        s.rebirths = int(o.rebirths, 1e6);
        s.earned = Math.max(int(o.earned, 1e30), s.coins);
        const told = (o.told && typeof o.told === 'object' ? o.told : {}) as Record<string, unknown>;
        // the leaderboards start from what a save already had, so an old save isn't counted twice
        s.told = o.told ? { eggs: Math.min(s.rolls, int(told.eggs, 1e12)), coins: Math.min(s.earned, int(told.coins, 1e30)), reb: Math.min(s.rebirths, int(told.reb, 1e6)) } : { eggs: 0, coins: 0, reb: 0 };
        if (Array.isArray(o.trash)) s.trash = [...new Set(o.trash.filter((k): k is string => typeof k === 'string' && !!petById(k) && petById(k)!.rarity !== 'secret'))].slice(0, 80);
        if (Array.isArray(o.ph)) s.ph = [...new Set(o.ph.filter((n): n is number => Number.isSafeInteger(n) && n > 0))].slice(-PH_KEEP);
        const ids = new Set<number>();
        const add = (k: string, v: Variant, id = 0): void => {
            if (!petById(k) || s.inv.length >= 500) return;
            if (!id || ids.has(id)) id = s.next;
            ids.add(id); s.next = Math.max(s.next, id + 1);
            s.inv.push({ id, k, s: v });
            if (!s.seen.includes(k)) s.seen.push(k);
        };
        // a pet's variant: 1 was shiny before there were rainbows, and still is
        if (Array.isArray(o.inv)) for (const p of o.inv as Record<string, unknown>[]) { if (p && typeof p.k === 'string') add(p.k, asVariant(p.s), int(p.id, 1e12)); }
        else if (o.pets && typeof o.pets === 'object') for (const [k, n] of Object.entries(o.pets as Record<string, unknown>)) for (let i = 0; i < Math.min(40, int(n, 1e9)); i++) add(k, 0);
        if (Array.isArray(o.seen)) for (const k of o.seen) if (typeof k === 'string' && petById(k) && !s.seen.includes(k)) s.seen.push(k);
        if (Array.isArray(o.eq)) for (const e of o.eq) {
            // an id now; the kind's name in older saves
            const p = typeof e === 'number' ? s.inv.find((q) => q.id === e) : s.inv.find((q) => q.k === e && !s.eq.includes(q.id));
            if (p && !s.eq.includes(p.id) && s.eq.length < MAX_EQUIPPED) s.eq.push(p.id);
        }
    } catch { /* a broken save starts over */ }
    return s;
}
