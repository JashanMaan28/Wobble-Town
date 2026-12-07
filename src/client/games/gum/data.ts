// Wobble Gum's numbers: the islands, the cloud hops between them, the flavours, the gum, rebirths, and how high a
// bubble carries you. Pure tables and formulas (no three.js, no DOM), so the tests can check the game can be finished.

import { GRAV, JUMP } from '../../engine/constants';
import { MAX_EQUIPPED, petById, type PetInst } from './pets';

/** seconds between puffs while you hold the button */
export const PUFF = 0.3;
/** a plain jump with no bubble */
export const BASE_JUMP = JUMP * JUMP / (2 * GRAV);
/** walking speed in the air under a bubble */
export const AIR_SPEED = 24;

const A = 1.613, P = 0.375;
/** how high a bubble of this size carries you */
export const jumpHeight = (bubble: number): number => BASE_JUMP + (bubble > 0 ? A * Math.pow(bubble, P) : 0);
/** the smallest bubble that carries you `h` studs up (with a little to spare for the landing) */
export const bubbleFor = (h: number): number => Math.ceil(Math.pow(Math.max(0, h * 1.04 + 2 - BASE_JUMP) / A, 1 / P));

/** the take-off speed and the gravity for a jump that reaches `h`: big bubbles rise for longer and float down */
export function jumpArc(bubble: number): { v: number; g: number; h: number } {
    const h = jumpHeight(bubble);
    if (bubble <= 0) return { v: JUMP, g: GRAV, h };
    const t = JUMP / GRAV + 0.5 * Math.pow(h - BASE_JUMP, 0.33);
    return { v: 2 * h / t, g: 2 * h / (t * t), h };
}

// ---------- flavours and gum ----------
export interface Flavor { name: string; cap: number; price: number; col: string }
export interface Gum { name: string; power: number; price: number }

const CAPS = [25, 60, 150, 400, 1000, 2500, 6000, 15000, 40000, 100000, 250000, 600000, 1500000, 4000000];
const MULTS = [1, 2, 3, 5, 8, 12, 18, 27, 40, 60, 90, 135, 200, 300];
const POWERS = [1, 2, 5, 12, 30, 75, 180, 450, 1200, 3000, 7500, 18000, 45000, 120000];
/** round to two figures: 6075000 -> 6100000 */
const nice = (n: number): number => { const m = Math.pow(10, Math.max(0, Math.floor(Math.log10(n)) - 1)); return Math.round(n / m) * m; };
/** what one full bubble sells for on island i with flavour i: the yardstick every price is set by */
const sale = (i: number): number => CAPS[i]! * MULTS[i]!;

const FLAVOR_LOOK: [string, string][] = [
    ['Classic Pink', '#ff7eb6'], ['Blueberry', '#5c9dff'], ['Lime Zing', '#8ce04a'], ['Orange Fizz', '#ffa23e'], ['Grape Pop', '#a45cff'], ['Minty Frost', '#6ff0d8'],
    ['Cherry Bomb', '#ff4d5e'], ['Golden Honey', '#ffd43b'], ['Cotton Cloud', '#ffd6f5'], ['Electric Lemon', '#f4ff52'], ['Midnight Cola', '#5a4fcf'], ['Dragonfruit', '#ff3fa4'],
    ['Stardust', '#c8f7ff'], ['Galaxy Swirl', '#ff5fd2'],
];
/** a flavour is how big a bubble you can blow: about fifteen full bubbles sold buys the next one */
export const FLAVORS: readonly Flavor[] = FLAVOR_LOOK.map(([name, col], i) => ({ name, col, cap: CAPS[i]!, price: i ? nice(15 * sale(i - 1)) : 0 }));

const GUM_NAMES = ['Plain Stick', 'Chewy Cube', 'Double Chew', 'Mega Chew', 'Turbo Gum', 'Hyper Gum', 'Atomic Gum', 'Rocket Gum', 'Thunder Gum', 'Plasma Gum', 'Quantum Gum', 'Nova Gum', 'Cosmic Gum', 'Infinity Gum'];
/** the gum is how much the bubble grows with every puff: about eight full bubbles sold buys the next one */
export const GUMS: readonly Gum[] = GUM_NAMES.map((name, i) => ({ name, power: POWERS[i]!, price: i ? nice(8 * sale(i - 1)) : 0 }));

// ---------- the islands ----------
export interface Zone {
    name: string;
    /** the height of its lawn */
    y: number;
    /** coins per bubble sold here */
    mult: number;
    /** lawn, edge and soil colours, and the colour of its signs */
    top: string; side: string; soil: string; sign: string;
    /** the sky at this height: top and bottom colour, and how bright the stars are */
    sky: [string, string, number];
    /** the clouds up to the next island: how many, and how far up each hop is (0 on the last island) */
    clouds: number; rise: number;
}

const ZONE_LOOK: [name: string, top: string, side: string, soil: string, sign: string, skyTop: string, skyBottom: string, stars: number][] = [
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

/** each hop up is what four fifths of that island's flavour can lift, so a nearly full bubble is enough */
const hopRise = (i: number): number => Math.floor((jumpHeight(CAPS[i]! * 0.8) - 2.5) / 1.04);
const hops = (i: number): number => 5 + Math.min(3, Math.floor(i / 3));

export const ZONES: readonly Zone[] = (() => {
    const out: Zone[] = [];
    let y = 0;
    ZONE_LOOK.forEach(([name, top, side, soil, sign, st, sb, stars], i) => {
        const last = i === ZONE_LOOK.length - 1, clouds = last ? 0 : hops(i), rise = last ? 0 : hopRise(i);
        out.push({ name, y, mult: MULTS[i]!, top, side, soil, sign, sky: [st, sb, stars], clouds, rise });
        y += (clouds + 1) * rise;
    });
    return out;
})();

/** half the width of an island, how thick it is, and the ring the islands climb round (nine to a turn) */
export const ISLE = 22;
export const THICK = 5;
export const RING = 240;
const TURN = 9;

/** the middle of island i */
export function zonePos(i: number): { x: number; y: number; z: number } {
    const a = i * (Math.PI * 2 / TURN);
    return { x: Math.round(Math.cos(a) * RING), y: ZONES[i]!.y, z: Math.round(Math.sin(a) * RING) };
}

export interface Cloud { x: number; y: number; z: number; half: number; /** the big one half way: where you come back to after a fall */ rest: boolean }
/** the clouds from island i up to the next one, in order */
export function cloudsOf(i: number): Cloud[] {
    const Z = ZONES[i]!, out: Cloud[] = [];
    if (!Z.clouds) return out;
    const a = zonePos(i), b = zonePos(i + 1), dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz), ux = dx / d, uz = dz / d;
    // the lawns are square: how far their edges are along the way across
    const edge = ISLE / Math.max(Math.abs(ux), Math.abs(uz));
    const step = (d - edge * 2) / (Z.clouds + 1), mid = Math.ceil(Z.clouds / 2);
    for (let k = 1; k <= Z.clouds; k++) {
        const s = edge + step * k, side = k === mid ? 0 : (k % 2 ? 1 : -1) * 6, rest = k === mid;
        out.push({ x: a.x + ux * s - uz * side, y: a.y + Z.rise * k, z: a.z + uz * s + ux * side, half: rest ? 6.5 : i < 6 ? 5 : 4.2, rest });
    }
    return out;
}

/** what a bubble sells for on island `zone` (`boost` = pets and rebirths) */
export const sellValue = (bubble: number, zone: number, boost = 1): number => Math.floor(Math.floor(bubble) * (ZONES[zone]?.mult ?? 1) * boost);
/** coins for the first landing on an island */
export const firstVisit = (zone: number): number => zone <= 0 ? 0 : 3 * sale(zone - 1);
/** a coin lying on an island */
export const pickupValue = (zone: number): number => Math.max(3, Math.round(sale(zone) * 0.04));
/** the bubble on screen: its radius in studs */
export const bubbleRadius = (bubble: number): number => bubble <= 0 ? 0 : 0.45 + 0.3 * Math.log2(1 + bubble);

// ---------- rebirths ----------
/** the island you must have reached for your next rebirth, and what it costs */
export const rebirthZone = (rebirths: number): number => Math.min(ZONES.length - 1, 5 + rebirths * 2);
export const rebirthCost = (rebirths: number): number => nice(20 * sale(rebirthZone(rebirths)));
/** what rebirths multiply coins by, and each puff by */
export const rebirthCoins = (rebirths: number): number => 1 + rebirths;
export const rebirthPuff = (rebirths: number): number => 1 + rebirths * 0.5;

/** 1234567 as 1.23M */
export function short(n: number): string {
    n = Math.floor(n);
    if (n < 10000) return String(n);
    const u = ['K', 'M', 'B', 'T', 'Q'];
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
}
export const newSave = (): Save => ({ coins: 0, bubble: 0, flavor: 0, gum: 0, top: 0, at: 0, inv: [], eq: [], seen: [], rolls: 0, next: 1, slots: 0, rebirths: 0 });

const int = (v: unknown, max: number): number => typeof v === 'number' && isFinite(v) ? Math.max(0, Math.min(max, Math.floor(v))) : 0;
/** read a save, whatever state it's in (older saves kept pets as counts of each kind) */
export function readSave(text: string | null): Save {
    const s = newSave();
    if (!text) return s;
    try {
        const o = JSON.parse(text) as Record<string, unknown>;
        s.coins = int(o.coins, 1e18);
        s.flavor = int(o.flavor, FLAVORS.length - 1);
        s.gum = int(o.gum, GUMS.length - 1);
        s.top = int(o.top, ZONES.length - 1);
        s.at = Math.min(s.top, int(o.at, ZONES.length - 1));
        s.bubble = Math.min(FLAVORS[s.flavor]!.cap, int(o.bubble, 1e12));
        s.rolls = int(o.rolls, 1e12);
        s.slots = int(o.slots, 100);
        s.rebirths = int(o.rebirths, 1e6);
        const ids = new Set<number>();
        const add = (k: string, shiny: boolean, id = 0): void => {
            if (!petById(k) || s.inv.length >= 500) return;
            if (!id || ids.has(id)) id = s.next;
            ids.add(id); s.next = Math.max(s.next, id + 1);
            s.inv.push({ id, k, s: shiny ? 1 : 0 });
            if (!s.seen.includes(k)) s.seen.push(k);
        };
        if (Array.isArray(o.inv)) for (const p of o.inv as Record<string, unknown>[]) { if (p && typeof p.k === 'string') add(p.k, p.s === 1, int(p.id, 1e12)); }
        else if (o.pets && typeof o.pets === 'object') for (const [k, n] of Object.entries(o.pets as Record<string, unknown>)) for (let i = 0; i < Math.min(40, int(n, 1e9)); i++) add(k, false);
        if (Array.isArray(o.seen)) for (const k of o.seen) if (typeof k === 'string' && petById(k) && !s.seen.includes(k)) s.seen.push(k);
        if (Array.isArray(o.eq)) for (const e of o.eq) {
            // an id now; the kind's name in older saves
            const p = typeof e === 'number' ? s.inv.find((q) => q.id === e) : s.inv.find((q) => q.k === e && !s.eq.includes(q.id));
            if (p && !s.eq.includes(p.id) && s.eq.length < MAX_EQUIPPED) s.eq.push(p.id);
        }
    } catch { /* a broken save starts over */ }
    return s;
}
