// Wobble Gum's numbers: the islands, the flavours, the gum, and how high a bubble carries you.
// Pure tables and formulas (no three.js, no DOM), so the tests can check that the game can be finished.

import { GRAV, JUMP } from '../../engine/constants';
import { MAX_EQUIPPED, petById } from './pets';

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
}

export const ZONES: readonly Zone[] = [
    { name: 'Gum Meadow', y: 0, mult: 1, top: '#7ed957', side: '#5cb845', soil: '#a9744f', sign: '#2f9e44', sky: ['#4a9fe6', '#cfeeff', 0] },
    { name: 'Cloud Garden', y: 40, mult: 2, top: '#f4f9ff', side: '#cfe3f7', soil: '#a9c6e8', sign: '#3b8cff', sky: ['#4a9fe6', '#d8f1ff', 0] },
    { name: 'Candy Cliffs', y: 108, mult: 4, top: '#ff9ec7', side: '#f06ea5', soil: '#b9467c', sign: '#d6336c', sky: ['#5aa4ee', '#ffe3f1', 0] },
    { name: 'Frost Peaks', y: 215, mult: 8, top: '#c9f2ff', side: '#8fd3f0', soil: '#5a9cc4', sign: '#1c7ed6', sky: ['#3f86d8', '#d6f6ff', 0] },
    { name: 'Sunset Docks', y: 400, mult: 16, top: '#ffc078', side: '#f08c3a', soil: '#a85a2a', sign: '#e8590c', sky: ['#5b4fc7', '#ffb38a', 0.15] },
    { name: 'Moon Base', y: 700, mult: 35, top: '#c5cad6', side: '#8f97aa', soil: '#5c6378', sign: '#495057', sky: ['#1b2a6b', '#7a6fd0', 0.6] },
    { name: 'Rainbow Summit', y: 1200, mult: 80, top: '#b197fc', side: '#845ef7', soil: '#5f3dc4', sign: '#7048e8', sky: ['#0d1445', '#4b3fa8', 0.9] },
    { name: 'The Crown', y: 2000, mult: 200, top: '#ffe066', side: '#f5b301', soil: '#b07a00', sign: '#c98a00', sky: ['#070a2a', '#2a2170', 1] },
    { name: 'Gumdrop Galaxy', y: 3300, mult: 500, top: '#ff6bd6', side: '#c13bd0', soil: '#6c1d99', sign: '#ae3ec9', sky: ['#020312', '#1a0f45', 1] },
];

/** the islands sit on a ring, one step round and up each time: half the width of an island, and the ring's radius */
export const ISLE = 22;
export const RING = 100;
/** how thick an island is (the lawn slab; the soil hangs below it) */
export const THICK = 5;

/** the middle of island i */
export function zonePos(i: number): { x: number; y: number; z: number } {
    const a = i * (Math.PI * 2 / ZONES.length);
    return { x: Math.round(Math.cos(a) * RING), y: ZONES[i]!.y, z: Math.round(Math.sin(a) * RING) };
}

export interface Flavor { name: string; cap: number; price: number; col: string }
/** a flavour is how big a bubble you can blow */
export const FLAVORS: readonly Flavor[] = [
    { name: 'Classic Pink', cap: 25, price: 0, col: '#ff7eb6' },
    { name: 'Blueberry', cap: 60, price: 150, col: '#5c9dff' },
    { name: 'Lime Zing', cap: 150, price: 800, col: '#8ce04a' },
    { name: 'Orange Fizz', cap: 400, price: 4000, col: '#ffa23e' },
    { name: 'Grape Pop', cap: 1000, price: 20000, col: '#a45cff' },
    { name: 'Minty Frost', cap: 2500, price: 120000, col: '#6ff0d8' },
    { name: 'Golden Honey', cap: 6000, price: 700000, col: '#ffd43b' },
    { name: 'Galaxy Swirl', cap: 15000, price: 5000000, col: '#ff5fd2' },
];

export interface Gum { name: string; power: number; price: number }
/** the gum is how much the bubble grows with every puff */
export const GUMS: readonly Gum[] = [
    { name: 'Plain Stick', power: 1, price: 0 },
    { name: 'Chewy Cube', power: 2, price: 100 },
    { name: 'Double Chew', power: 5, price: 600 },
    { name: 'Mega Chew', power: 12, price: 3500 },
    { name: 'Turbo Gum', power: 30, price: 18000 },
    { name: 'Hyper Gum', power: 80, price: 100000 },
    { name: 'Atomic Gum', power: 200, price: 600000 },
    { name: 'Cosmic Gum', power: 500, price: 4000000 },
];

/** seconds between puffs while you hold the button */
export const PUFF = 0.3;
/** a plain jump with no bubble */
export const BASE_JUMP = JUMP * JUMP / (2 * GRAV);
/** walking speed in the air under a bubble */
export const AIR_SPEED = 24;

const A = 7.6, P = 0.549;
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

/** what a bubble sells for on island `zone` */
export const sellValue = (bubble: number, zone: number, pets = 1): number => Math.floor(Math.floor(bubble) * (ZONES[zone]?.mult ?? 1) * pets);
/** coins for the first landing on an island */
export const firstVisit = (zone: number): number => zone <= 0 ? 0 : 25 * ZONES[zone]!.mult * zone;
/** a coin lying on an island */
export const pickupValue = (zone: number): number => 3 * ZONES[zone]!.mult;
/** the bubble on screen: its radius in studs */
export const bubbleRadius = (bubble: number): number => bubble <= 0 ? 0 : 0.45 + 0.42 * Math.log2(1 + bubble);

/** 1234567 as 1.23M */
export function short(n: number): string {
    n = Math.floor(n);
    if (n < 10000) return String(n);
    const u = ['K', 'M', 'B', 'T'];
    let i = -1, v = n;
    while (v >= 1000 && i < u.length - 1) { v /= 1000; i++; }
    const t = v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2);
    return (t.includes('.') ? t.replace(/\.?0+$/, '') : t) + u[i]!;
}

// ---------- what's kept between visits ----------
export interface Save {
    coins: number; bubble: number; flavor: number; gum: number; top: number; at: number;
    /** pets owned (id -> how many), the ones walking with me, and how many summons so far */
    pets: Record<string, number>; eq: string[]; rolls: number;
}
export const newSave = (): Save => ({ coins: 0, bubble: 0, flavor: 0, gum: 0, top: 0, at: 0, pets: {}, eq: [], rolls: 0 });

const int = (v: unknown, max: number): number => typeof v === 'number' && isFinite(v) ? Math.max(0, Math.min(max, Math.floor(v))) : 0;
/** read a save, whatever state it's in */
export function readSave(text: string | null): Save {
    const s = newSave();
    if (!text) return s;
    try {
        const o = JSON.parse(text) as Record<string, unknown>;
        s.coins = int(o.coins, 1e15);
        s.flavor = int(o.flavor, FLAVORS.length - 1);
        s.gum = int(o.gum, GUMS.length - 1);
        s.top = int(o.top, ZONES.length - 1);
        s.at = Math.min(s.top, int(o.at, ZONES.length - 1));
        s.bubble = Math.min(FLAVORS[s.flavor]!.cap, int(o.bubble, 1e9));
        s.rolls = int(o.rolls, 1e12);
        if (o.pets && typeof o.pets === 'object') for (const [id, n] of Object.entries(o.pets as Record<string, unknown>)) if (petById(id) && int(n, 1e9) > 0) s.pets[id] = int(n, 1e9);
        if (Array.isArray(o.eq)) for (const id of o.eq) if (typeof id === 'string' && s.pets[id] && !s.eq.includes(id) && s.eq.length < MAX_EQUIPPED) s.eq.push(id);
    } catch { /* a broken save starts over */ }
    return s;
}
