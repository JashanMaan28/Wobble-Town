// Wobble RNG's sound: the reel, a rare roll's moment (ui/rng/RngCut.tsx), the panel's little sounds, and the lobby
// events (town/rng/eventplan.ts). Everything is made of layers (engine/audio-kit.ts) played through Sound.layers, so
// it goes through the same mute, voice cap and limiter as every other sound, and of a few Sound.loop beds.
//
// The rule: the rarer the roll, the bigger the sound. A Common lands with a tick; a Rare chimes; an Epic is a brass
// stab; a Legendary is a fanfare over a choir and a drum; Mythic adds a sub drop and a wide shimmer; Celestial a choir
// swell and a cascade of bells; Divine an organ's Amen in a long hall; Impossible goes silent and then detonates.
// Every note is in A (the orb climbs A lydian and the reveal lands on A major), so the moment always resolves.
//
// The recipes (the functions that return Layer[]) are pure, so sfx.test.ts can render and measure them offline.

import { AURA, tierRank, type Aura, type Tier } from '../../../shared/rng/auras';
import { MAT, bell, brass, breathy, bubble, button, chime, crackle, creak, hit, splash, thump, tick, whoosh, type FilterKind, type Layer, type NoiseColor } from '../../engine/audio-kit';
import type { LoopOptions, Sound, SoundLoop } from '../../engine/sound';
import type { CutPlan } from '../../state/rngcut';
import { eventPlan, type HitKind } from '../../town/rng/eventplan';

// ---------- small tools ----------

// read at call time, so a test can seed it
const R = (): number => Math.random();
const rnd = (a: number, b: number): number => a + (b - a) * R();
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(R() * xs.length)]!;
const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));
/** a note, in semitones above A3 (220 Hz) */
const A = (semi: number): number => 220 * Math.pow(2, semi / 12);
const PENTA = [0, 2, 4, 7, 9] as const;
/** the i-th note of A major pentatonic, from A5 */
const penta = (i: number, from = 24): number => A(from + PENTA[((i % 5) + 5) % 5]! + 12 * Math.floor(i / 5));

/** a glassy little note (one layer) */
const ping = (f: number, dur: number, vol: number, more: Partial<Layer> = {}): Layer => ({ f, dur, vol, attack: 0.002, fm: { ratio: 3.5, index: 0.9, end: 0.15 }, ...more });
/** filtered noise, optionally sweeping to `to` */
const nz = (color: NoiseColor, type: FilterKind, f: number, to: number, dur: number, vol: number, more: Partial<Layer> = {}): Layer =>
    ({ noise: color, dur, vol, filter: { type, f, to: to > 0 ? to : undefined, q: 0.8 }, ...more });
/** move a whole sound later (and to one side) */
function late(ls: Layer[], delay: number, pan = 0): Layer[] {
    for (const l of ls) { l.delay = (l.delay ?? 0) + delay; if (pan) l.pan = (l.pan ?? 0) + pan; }
    return ls;
}
/** mark a whole sound as a nicety a phone can skip */
function nice(ls: Layer[]): Layer[] { for (const l of ls) l.detail = true; return ls; }

// ---------- distance ----------

export interface Where { /** metres from the listener (camera) */ dist: number; /** -1 left .. 1 right */ pan: number }

/** how loud something `dist` metres away is: full inside 15 m, -12 dB at 80 m, and gone at `reach` (if it has one) */
export function farGain(dist: number, reach = Infinity): number {
    const d = Number.isFinite(dist) ? Math.max(0, dist) : 0;
    let g = d <= 15 ? 1 : Math.pow(15 / d, 0.83);
    if (d > reach * 0.6) { const k = Math.max(0, 1 - (d - reach * 0.6) / (reach * 0.4)); g *= k * k; }
    return g;
}
/** the lowpass on something `dist` metres away (Hz): air takes the top off far sounds */
export function farLp(dist: number): number {
    const d = Number.isFinite(dist) ? Math.max(0, dist) : 0;
    return d <= 15 ? 20000 : Math.max(700, 16000 * Math.pow(15 / d, 0.9));
}
/** how far each tier's event carries (m): an Impossible one is heard all over town */
const REACH: Partial<Record<Tier, number>> = { legendary: 220, mythic: 300, celestial: 400, divine: 520 };

interface PlayOpts { gain?: number; pan?: number; lp?: number; hall?: number; key?: string; window?: number; dry?: boolean; free?: boolean }

/** play fresh layers (they're scaled in place) */
function play(s: Sound, ls: Layer[], o: PlayOpts = {}): void {
    const g = o.gain ?? 1;
    if (!(g > 0.003) || !ls.length) return;
    if (g !== 1) for (const l of ls) l.vol *= g;
    s.layers(ls, { pan: o.pan, key: o.key, window: o.window, dry: o.dry, free: o.free, lp: o.lp !== undefined && o.lp < 15000 ? o.lp : undefined, hall: o.hall });
}

// ---------- building blocks ----------

/** an explosion: a sub that drops, its octave for small speakers, a body of dark noise closing down, the crack, debris */
export function boom(size: number, vol: number, o: { delay?: number; tail?: number; pan?: number } = {}): Layer[] {
    const d = o.delay ?? 0, len = (0.7 + size * 2.3) * (o.tail ?? 1), f = 110 - size * 50;
    return late([
        { f, f2: f * 0.42, glide: len * 0.45, dur: len, vol, attack: 0.004, hold: 0.06 },
        { f: f * 2, f2: f * 0.7, glide: 0.25, dur: Math.min(0.6, len * 0.5), vol: vol * 0.5, wave: 'triangle', attack: 0.003 },
        nz('brown', 'lowpass', 900 + size * 1800, 70, len * 0.8, vol * 0.85, { attack: 0.003 }),
        nz('white', 'bandpass', 1900, 0, 0.05 + size * 0.05, vol * 0.4),
        nz('crackle', 'highpass', 1500, 0, len * 0.6, vol * 0.3, { delay: 0.05, attack: 0.02, detail: true }),
    ], d, o.pan);
}

/** a reverse swell: noise growing out of nothing, then cut off */
const swell = (from: number, to: number, dur: number, vol: number, more: Partial<Layer> = {}): Layer =>
    ({ noise: 'pink', dur, vol, attack: dur * 0.8, filter: { type: 'bandpass', f: from, to, q: 0.9 }, ...more });

/** voices singing "aah": a soft saw per note through a vowel's band, with a slow wobble, spread left to right */
export function choir(notes: readonly number[], dur: number, vol: number, o: { delay?: number; attack?: number; vowel?: number; wide?: number } = {}): Layer[] {
    const out: Layer[] = [], n = notes.length, v = vol * 2.4 / Math.sqrt(n);
    notes.forEach((f, i) => {
        const pan = n > 1 ? (i / (n - 1) - 0.5) * 1.3 * (o.wide ?? 1) : 0, vowel = Math.max(f * 1.6, o.vowel ?? 850);
        out.push({ f, dur, vol: v, wave: 'horn', attack: o.attack ?? dur * 0.25, hold: dur * 0.6, vib: { rate: 4.5 + i * 0.35, cents: 11 }, filter: { type: 'bandpass', f: vowel, q: 0.9 }, pan, delay: o.delay });
        out.push({ f: f * 1.007, dur, vol: v * 0.6, wave: 'reed', attack: (o.attack ?? dur * 0.25) * 1.2, hold: dur * 0.6, vib: { rate: 5.1 + i * 0.3, cents: 14 }, filter: { type: 'bandpass', f: vowel * 1.35, q: 1.1 }, pan: -pan, delay: o.delay, detail: true });
    });
    return out;
}

/** a pipe organ: each note as a stack of drawbars, and a pedal an octave under the lowest */
export function organ(notes: readonly number[], dur: number, vol: number, o: { delay?: number } = {}): Layer[] {
    const out: Layer[] = [], v = vol / Math.sqrt(notes.length), env = { attack: 0.035, hold: dur * 0.8, delay: o.delay };
    for (const f of notes) {
        out.push({ f, dur, vol: v, ...env }, { f: f * 2, dur, vol: v * 0.5, ...env }, { f: f * 3, dur, vol: v * 0.22, ...env, detail: true });
    }
    out.push({ f: Math.min(...notes) / 2, dur, vol: v * 1.2, wave: 'triangle', ...env });
    return out;
}

/** a run of notes, one after another, swinging from side to side */
function run(notes: readonly number[], gap: number, dur: number, vol: number, o: { delay?: number; wide?: number; bells?: boolean } = {}): Layer[] {
    const out: Layer[] = [];
    notes.forEach((f, i) => {
        const pan = (o.wide ?? 0) * (i % 2 ? 1 : -1) * (0.4 + 0.6 * i / notes.length), delay = (o.delay ?? 0) + i * gap;
        if (o.bells) out.push(...bell(f, dur, vol, { delay, pan, ratio: 2.76, index: 1.6 })); else out.push(ping(f, dur, vol, { delay, pan }));
    });
    return out;
}

/** a fanfare: brass notes at their own times */
function fanfare(notes: readonly (readonly [at: number, f: number, dur: number])[], vol: number): Layer[] {
    const out: Layer[] = [];
    for (const [at, f, dur] of notes) out.push(...brass(f, dur, vol, { delay: at, open: 7 }));
    return out;
}

/** a kettle drum */
const timpani = (f: number, vol: number, delay = 0): Layer[] => thump(f, vol, { dur: 1.1, drop: 0.86, noise: 0.45, lp: 320, delay });

/** a cymbal crash */
const crash = (dur: number, vol: number, delay = 0): Layer[] => [
    nz('white', 'highpass', 4500, 0, dur, vol, { attack: 0.002, delay }),
    nz('white', 'bandpass', 8200, 0, dur * 0.6, vol * 0.6, { attack: 0.002, delay, detail: true }),
];

/** a shimmer: high notes fluttering at their own speeds, far left and right */
function shimmer(f: number, n: number, dur: number, vol: number, delay = 0): Layer[] {
    const out: Layer[] = [], ratios = [1, 1.5, 2, 2.5, 3, 4];
    for (let i = 0; i < n; i++) {
        out.push({ f: f * ratios[i % ratios.length]! * (1 + rnd(-0.004, 0.004)), dur, vol: vol * 1.5 / Math.sqrt(n), attack: dur * 0.3, trem: { rate: rnd(5, 12), depth: 0.8 }, pan: (i % 2 ? 1 : -1) * rnd(0.5, 0.95), delay, detail: i > 1 });
    }
    return out;
}

/** sparkles: little notes of a scale at random moments, all round you */
function sparkle(n: number, over: number, vol: number, o: { delay?: number; from?: number } = {}): Layer[] {
    const out: Layer[] = [];
    for (let i = 0; i < n; i++) out.push(ping(penta(Math.floor(rnd(0, 10)), o.from ?? 36), rnd(0.25, 0.6), vol * rnd(0.5, 1), { delay: (o.delay ?? 0) + R() * over, pan: rnd(-0.9, 0.9), detail: i > 2 }));
    return out;
}

/** electricity: a buzzing arc and its sputter */
function zap(vol: number, delay = 0): Layer[] {
    return [
        { f: rnd(1500, 2200), f2: rnd(200, 320), dur: 0.09, vol, wave: 'sawtooth', attack: 0.001, fm: { ratio: 2.7, index: 6, end: 0.4 }, filter: { type: 'highpass', f: 700, q: 0.7 }, delay },
        nz('grit', 'bandpass', rnd(3000, 4600), 0, 0.13, vol * 0.7, { trem: { rate: 70, depth: 1 }, delay }),
    ];
}

/** thunder: the crack, and the roll that follows it */
function thunder(size: number, vol: number, delay = 0): Layer[] {
    return [
        nz('white', 'highpass', 1800, 0, 0.09, vol * 0.8, { delay }),
        nz('brown', 'lowpass', 1500, 90, 1.2 + size * 1.8, vol, { attack: 0.01, trem: { rate: 9, depth: 0.5 }, delay }),
        { f: 72, f2: 34, dur: 0.9 + size, vol: vol * 0.7, attack: 0.005, delay },
    ];
}

/** a glitch: a stutter of square blips at pitches that don't belong, and a crunch */
function glitch(vol: number, n = 3, delay = 0): Layer[] {
    const out: Layer[] = [];
    for (let i = 0; i < n; i++) { const dur = rnd(0.025, 0.06); out.push({ f: 110 * Math.pow(2, Math.floor(rnd(0, 30)) / 6), dur, vol, wave: 'pulse', attack: 0.001, hold: dur * 0.85, delay: delay + i * 0.05, pan: rnd(-0.6, 0.6) }); }
    out.push(nz('grit', 'bandpass', rnd(900, 5200), 0, 0.05 * n, vol * 0.6, { trem: { rate: rnd(28, 60), depth: 1 }, delay }));
    return out;
}

/** something enormous roaring: a growling saw through a throat, and its breath */
function roar(f: number, dur: number, vol: number, delay = 0): Layer[] {
    return [
        { f, f2: f * 0.55, dur, vol, wave: 'sawtooth', attack: dur * 0.15, hold: dur * 0.5, vib: { rate: 23, cents: 60 }, trem: { rate: 31, depth: 0.5 }, filter: { type: 'bandpass', f: 380, to: 820, glide: dur * 0.4, q: 1.2 }, delay },
        { f: f * 1.51, f2: f * 0.8, dur, vol: vol * 0.5, wave: 'square', attack: dur * 0.2, hold: dur * 0.5, vib: { rate: 19, cents: 45 }, filter: { type: 'bandpass', f: 1100, q: 2 }, delay, detail: true },
        nz('brown', 'lowpass', 800, 200, dur, vol * 0.8, { attack: dur * 0.2, delay }),
    ];
}

/** ice or glass: a crack, a ring and the crumbs */
function iceCrack(vol: number, delay = 0, pan = 0): Layer[] {
    return [
        nz('white', 'highpass', 3500, 0, rnd(0.02, 0.05), vol, { delay, pan }),
        ping(rnd(1800, 5200), rnd(0.12, 0.32), vol * 0.6, { fm: { ratio: 2.32, index: 1.4, end: 0.2 }, delay, pan }),
        nz('crackle', 'highpass', 2500, 0, 0.2, vol * 0.7, { delay: delay + 0.01, pan, detail: true }),
    ];
}

/** a tape slowing to a stop (or starting up again) */
const tape = (from: number, to: number, dur: number, vol: number, delay = 0): Layer =>
    ({ f: from, f2: to, dur, vol, wave: 'horn', attack: 0.01, hold: dur * 0.7, filter: { type: 'lowpass', f: Math.max(from, to) * 5, to: Math.min(from, to) * 4, q: 0.7 }, delay });

// ---------- what an aura is made of ----------

export type Theme = 'fire' | 'water' | 'ice' | 'electric' | 'cosmic' | 'nature' | 'glitch' | 'royal' | 'time' | 'light' | 'dark';

const THEMES: Record<string, Theme> = {
    ember: 'fire', cinder: 'fire', wildfire: 'fire', lantern: 'fire', finale: 'fire', solarflare: 'fire', sunburst: 'fire', starforge: 'fire', mirage: 'fire',
    fizz: 'water', seafoam: 'water', tidepool: 'water', riptide: 'water', moonjelly: 'water', puddle: 'water', monsoon: 'water', leviathan: 'water', bubblegum: 'water',
    frostbite: 'ice', glacier: 'ice', snowglobe: 'ice', frostcrown: 'ice',
    thunderclap: 'electric', voltage: 'electric', neon: 'electric',
    stardust: 'cosmic', wish: 'cosmic', nebula: 'cosmic', constellation: 'cosmic', eventide: 'cosmic', cosmic: 'cosmic', wobbleverse: 'cosmic', aurora: 'cosmic',
    clover: 'nature', kite: 'nature', galerider: 'nature', pinwheel: 'nature', petalstorm: 'nature', genesis: 'nature', glowworm: 'nature',
    prism: 'glitch', riftwalker: 'glitch', paradox: 'glitch', tear: 'glitch', everything: 'glitch',
    monarch: 'royal', carousel: 'royal', honeycomb: 'royal',
    clockwork: 'time', lastwobble: 'time',
    lighthouse: 'light', halcyon: 'light',
    moonfang: 'dark', bloodtide: 'dark', zeropoint: 'dark',
};
const BY_SPARK: Partial<Record<Aura['spark'], Theme>> = { flake: 'ice', bubble: 'water', spark: 'fire', star: 'cosmic', petal: 'nature', square: 'glitch' };

/** what an aura sounds like it's made of */
export const themeOf = (a: Aura): Theme | null => THEMES[a.id] ?? BY_SPARK[a.spark] ?? null;

/** a nod to the aura's theme, laid over its tier's sound: fire crackles, water swells, ice tinkles, electricity zaps... */
export function flavour(theme: Theme | null, vol: number, delay = 0): Layer[] {
    let out: Layer[];
    switch (theme) {
        case 'fire': out = [...crackle(1800, 1.5, vol * 1.3, { swell: 0.1 }), nz('pink', 'bandpass', 300, 1300, 0.9, vol, { attack: 0.12 }), nz('brown', 'lowpass', 500, 160, 1.2, vol * 0.9, { attack: 0.1, detail: true })]; break;
        case 'water': out = [...whoosh(220, 1500, 1.1, vol * 1.2), ...bubble(420, vol * 0.7, { delay: 0.25, dur: 0.06 }), ...nice(bubble(640, vol * 0.6, { delay: 0.4, dur: 0.05 })), ...nice(bubble(900, vol * 0.5, { delay: 0.52, dur: 0.04 }))]; break;
        case 'ice': out = [...iceCrack(vol, 0), ping(3136, 0.5, vol * 0.6, { delay: 0.1, pan: -0.5 }), ping(4186, 0.45, vol * 0.5, { delay: 0.19, pan: 0.5, detail: true }), ping(5274, 0.4, vol * 0.4, { delay: 0.3, pan: -0.3, detail: true })]; break;
        case 'electric': out = [...zap(vol, 0), ...nice(zap(vol * 0.8, 0.14)), ...nice(zap(vol * 0.6, 0.33))]; break;
        case 'cosmic': out = [ping(3520, 0.7, vol * 0.7, { f2: 880, glide: 0.5, pan: 0.6 }), ...shimmer(A(36), 3, 1.8, vol * 0.8, 0.1)]; break;
        case 'nature': out = [...breathy(A(24), 0.22, vol * 0.9), ...breathy(A(28), 0.22, vol * 0.9, { delay: 0.16 }), ...nice(breathy(A(31), 0.5, vol, { delay: 0.32 })), nz('crackle', 'bandpass', 3200, 0, 0.8, vol * 0.5, { attack: 0.2, detail: true })]; break;
        case 'glitch': out = glitch(vol * 0.9, 4); break;
        case 'royal': out = [...brass(A(7), 0.5, vol * 0.9, { delay: 0.05 }), ping(2637, 0.3, vol * 0.6, { fm: { ratio: 1.594, index: 1.2 }, delay: 0.3 }), ping(3322, 0.3, vol * 0.5, { fm: { ratio: 1.594, index: 1.2 }, delay: 0.42, detail: true })]; break;
        case 'time': out = [...tick(2400, vol * 1.2, { dur: 0.01 }), ...tick(1700, vol * 1.2, { dur: 0.01, delay: 0.25 }), ...tick(2400, vol * 1.2, { dur: 0.01, delay: 0.5 }), ...nice(bell(A(24), 1.2, vol * 0.7, { delay: 0.75 }))]; break;
        case 'light': out = [nz('pink', 'bandpass', 3000, 5200, 1.4, vol * 0.8, { attack: 0.5 }), ...run([A(24), A(28), A(31), A(36), A(40), A(43)], 0.05, 0.5, vol * 0.6, { wide: 0.6 }).map((l, i) => (i > 2 ? { ...l, detail: true } : l))]; break;
        case 'dark': out = [{ f: 55, dur: 1.8, vol: vol * 1.2, wave: 'horn', attack: 0.3, filter: { type: 'lowpass', f: 320, q: 1 } }, { f: 58.3, dur: 1.8, vol: vol, wave: 'horn', attack: 0.4, filter: { type: 'lowpass', f: 320, q: 1 }, detail: true }]; break;
        default: return [];
    }
    return delay ? late(out, delay) : out;
}

// ---------- the reel and the panel ----------

/** one flick of the reel; p = how far through the spin (0..1): higher and brighter as it gets near landing */
export function reelTick(s: Sound, p: number): void {
    const u = clamp01(p);
    play(s, [
        { noise: 'white', dur: 0.006, vol: 0.016 + u * 0.012, filter: { type: 'bandpass', f: 2200 + u * 3600, q: 1.5 } },
        { f: 520 + u * 780, dur: 0.028, vol: 0.012 + u * 0.012, attack: 0.001, wave: 'triangle' },
    ], { key: 'rng.reel', window: 0.02, dry: true });
}

/** what the reel landing sounds like, by tier (below Rare it's all there is; from Rare up the moment follows it) */
export function landLayers(tier: Tier, first = false): Layer[] {
    const rank = tierRank(tier);
    let out: Layer[];
    if (rank <= 0) out = hit(MAT.tine, 660, 0.03);
    else if (rank === 1) out = [ping(A(24), 0.22, 0.032), ping(A(31), 0.32, 0.03, { delay: 0.07 }), ...tick(2600, 0.02)];
    // rarer: the reel catches on something: a thud, a breath in, and a note held open for what's coming
    else out = [...thump(95, 0.05 + rank * 0.006, { dur: 0.16 }), swell(600, 3200, 0.22, 0.03 + rank * 0.004), ping(A(24), 0.5, 0.035), ping(A(31), 0.5, 0.025, { delay: 0.03, detail: true })];
    if (first && rank < 2) out.push(ping(A(36), 0.3, 0.02, { delay: 0.16 }), ping(A(40), 0.35, 0.018, { delay: 0.23, detail: true }));
    return out;
}
export function reelLand(s: Sound, tier: Tier, first = false): void {
    play(s, landLayers(tier, first), { key: 'rng.land', window: 0.05 });
}

/**
 * The reel's sound for one roll: call the function it returns every frame while the reel spins. It ticks on each
 * flick (the same steps ReelView shows) and plays the landing once.
 */
export function reelTicker(s: Sound, reel: { r: { a: string; first?: boolean }; t0: number; dur: number }): () => void {
    const a = AURA.get(reel.r.a);
    let step = -1, landed = false;
    return () => {
        if (landed) return;
        const p = Math.min(1, (Date.now() - reel.t0) / reel.dur);
        if (p >= 0.92 || reel.dur < 300) { landed = true; if (a) reelLand(s, a.tier, !!reel.r.first); return; }
        const k = Math.floor(Math.sqrt(p) * 16);
        if (k !== step) { step = k; reelTick(s, p); }
    };
}

/** the Roll button going down */
export function rollPress(s: Sound): void {
    play(s, [...button(R, 0.05, { firm: 1.1 }), { f: 300, f2: 640, dur: 0.08, vol: 0.028, wave: 'triangle', attack: 0.004, delay: 0.01 }], { key: 'rng.roll', window: 0.08, dry: true });
}
/** any other button on the roll bar or the panel */
export function uiTap(s: Sound): void { play(s, button(R, 0.035), { key: 'rng.tap', window: 0.04, dry: true }); }
/** a toggle (Auto, Quick): up when it goes on, down when it goes off */
export function uiToggle(s: Sound, on: boolean): void {
    play(s, [...button(R, 0.035), { f: on ? 520 : 700, f2: on ? 780 : 470, dur: 0.07, vol: 0.022, wave: 'triangle', attack: 0.004, delay: 0.015 }], { key: 'rng.tog', window: 0.04, dry: true });
}
/** buying potions: coins on the counter */
export function buySfx(s: Sound): void {
    play(s, [ping(2637, 0.22, 0.035, { fm: { ratio: 1.594, index: 1.2 } }), ping(3520, 0.28, 0.03, { fm: { ratio: 1.594, index: 1.2 }, delay: 0.07 }), ...tick(3000, 0.02)], { key: 'rng.buy', window: 0.08 });
}
/** drinking a potion: three glugs, then it takes hold */
export function drinkSfx(s: Sound, id = ''): void {
    const out = [...bubble(260, 0.05, { dur: 0.07, rise: 1.7 }), ...bubble(230, 0.05, { dur: 0.07, rise: 1.7, delay: 0.13 }), ...bubble(205, 0.05, { dur: 0.08, rise: 1.8, delay: 0.26 }),
        ...run([A(24), A(28), A(31), A(36)], 0.06, 0.4, 0.028, { delay: 0.45, wide: 0.5 }), ...shimmer(A(36), 2, 0.9, 0.018, 0.5)];
    if (id === 'starburst') out.push(ping(3520, 0.8, 0.03, { f2: 7040, glide: 0.3, delay: 0.5 }), ...nice(sparkle(4, 0.5, 0.02, { delay: 0.6 })));
    play(s, out, { key: 'rng.drink', window: 0.2, hall: 0.15 });
}
/** putting an aura on (rarer = a bigger chord, with a nod to its theme), or taking one off (id '') */
export function equipSfx(s: Sound, auraId: string): void {
    const a = AURA.get(auraId);
    if (!a) { play(s, [...whoosh(1400, 400, 0.22, 0.035), { f: 520, f2: 330, dur: 0.12, vol: 0.022, wave: 'triangle' }], { key: 'rng.eq', window: 0.1 }); return; }
    const rank = tierRank(a.tier), chord = [A(12), A(19), A(24), A(28), A(31), A(36)].slice(0, 2 + Math.min(4, Math.ceil(rank / 2)));
    const out = [...whoosh(400, 2400, 0.25, 0.03 + rank * 0.002), ...run(chord, 0.035, 0.5 + rank * 0.08, 0.03, { delay: 0.08, wide: 0.4 }), ...flavour(themeOf(a), 0.012 + rank * 0.002, 0.1)];
    if (rank >= 4) out.push(...nice(shimmer(A(36), 3, 1.2, 0.02, 0.15)));
    play(s, out, { key: 'rng.eq', window: 0.1, hall: 0.1 + rank * 0.03 });
}
/** making a charm: two taps of a little hammer and it catches the light */
export function craftSfx(s: Sound): void {
    play(s, [...hit(MAT.metal, 1250, 0.05), ...hit(MAT.metal, 1480, 0.05, { delay: 0.16 }), ...run([A(24), A(31), A(36), A(43)], 0.07, 0.7, 0.03, { delay: 0.36, wide: 0.6 }), ...nice(shimmer(A(36), 3, 1.4, 0.022, 0.5))], { key: 'rng.craft', window: 0.2, hall: 0.25 });
}

// ---------- a rare roll's moment ----------

/** the orb's climb: A lydian, a step per tier */
const CLIMB = [0, 4, 7, 11, 14, 18, 21, 24, 28] as const;

/** the note as the orb takes a tier's colour: a soft tine at the bottom, bells and a horn by the top, over a heavier and heavier pulse */
export function stepLayers(k: number, last = false): Layer[] {
    const f = A(12 + CLIMB[Math.min(k, CLIMB.length - 1)]!), v = 0.028 + k * 0.005;
    const out: Layer[] = k <= 1 ? hit(MAT.tine, f, v * 1.2) : k <= 3 ? chime(f, 0.35 + k * 0.08, v)
        : [...bell(f, 0.5 + k * 0.1, v, { ratio: 3.5, index: 1.3 }), { f: f / 2, dur: 0.32, vol: v * 0.5, wave: 'horn', attack: 0.01, filter: { type: 'lowpass', f: f * 2, q: 0.8 } }, { f: f * 2, dur: 0.4, vol: v * 0.22, attack: 0.002, detail: true }];
    out.push(...thump(64 + k * 4, 0.022 + k * 0.009, { dur: 0.14 + k * 0.02, noise: 0.4 }));
    if (last) out.push(ping(f * 1.5, 0.6, v * 0.6, { delay: 0.04 }), swell(500, 2600, 0.32, v * 0.7));
    return out;
}

/** how much of each tier's reveal goes to the hall */
const REVEAL_HALL = [0, 0, 0.18, 0.26, 0.36, 0.45, 0.55, 0.7, 0.8] as const;

/** the name landing. Each tier keeps what the one below it had and adds its own */
export function revealLayers(a: Aura): Layer[] {
    const rank = tierRank(a.tier), fl = flavour(themeOf(a), 0.03 + rank * 0.004, 0.06);
    switch (a.tier) {
        case 'rare': return [
            ...chime(A(24), 0.9, 0.06), ...chime(A(31), 1.1, 0.05, { delay: 0.09 }), ping(A(36), 1.2, 0.035, { delay: 0.18 }),
            ...thump(110, 0.05, { dur: 0.14 }), nz('pink', 'bandpass', 900, 2600, 0.5, 0.03, { attack: 0.05 }),
            ...sparkle(5, 0.7, 0.022, { delay: 0.15 }), ...fl,
        ];
        case 'epic': return [
            // a bright brass stab on A, a drum under it, a run of chimes up and a shimmer left hanging
            ...brass(A(0), 0.75, 0.05), ...brass(A(7), 0.75, 0.045), ...brass(A(12), 0.8, 0.045), ...brass(A(16), 0.8, 0.04),
            ...thump(73, 0.1, { dur: 0.32, noise: 0.5 }), ...crash(0.9, 0.03),
            ...run([A(12), A(16), A(19), A(24)], 0.08, 0.6, 0.04, { delay: 0.12, wide: 0.5 }),
            ...shimmer(A(24), 4, 1.7, 0.035, 0.2), ...fl,
        ];
        case 'legendary': return [
            ...timpani(82.4, 0.14), { f: 55, dur: 1.5, vol: 0.09, attack: 0.005 },
            ...choir([A(0), A(4), A(7), A(12)], 3.6, 0.06),
            ...fanfare([[0.12, A(7), 0.14], [0.26, A(12), 0.14], [0.4, A(16), 0.14], [0.54, A(19), 0.2], [0.76, A(24), 1.4], [0.76, A(16), 1.4]], 0.05),
            ...crash(1.8, 0.045), ...nice(sparkle(6, 1.5, 0.022, { delay: 0.8 })), ...fl,
        ];
        case 'mythic': return [
            ...boom(0.5, 0.13), { f: 110, f2: 30, glide: 1.1, dur: 1.7, vol: 0.13, attack: 0.005 }, ...timpani(82.4, 0.1, 0.76),
            ...choir([A(0), A(4), A(7), A(12)], 4.2, 0.065),
            ...fanfare([[0.12, A(7), 0.14], [0.26, A(12), 0.14], [0.4, A(16), 0.14], [0.54, A(19), 0.2], [0.76, A(24), 1.7], [0.76, A(28), 1.7], [0.76, A(12), 1.7]], 0.048),
            ...crash(2.2, 0.045), ...shimmer(A(24), 6, 3.4, 0.045, 0.3), ...nice(sparkle(6, 2, 0.022, { delay: 0.8 })), ...fl,
        ];
        case 'celestial': return [
            ...boom(0.55, 0.13), { f: 110, f2: 30, glide: 1.2, dur: 1.9, vol: 0.12, attack: 0.005 },
            // an ethereal swell (the raised fourth is what makes it float) and bells falling out of the sky, then climbing back
            ...choir([A(0), A(7), A(11), A(14), A(18)], 5.4, 0.075, { attack: 1.1, vowel: 1100 }),
            ...run([A(36), A(31), A(28), A(26), A(24), A(19), A(16), A(12)], 0.09, 1.7, 0.036, { delay: 0.05, wide: 0.7, bells: true }),
            ...nice(run([A(12), A(19), A(24), A(28), A(31), A(36)], 0.11, 1.4, 0.026, { delay: 1.2, wide: 0.9 })),
            ...crash(2.4, 0.035), ...shimmer(A(36), 5, 4, 0.04, 0.4), ...fl,
        ];
        case 'divine': return [
            // an organ's Amen: the hit lands on D, and it comes home to A with the second drum
            ...boom(0.6, 0.13), ...timpani(73.4, 0.12), ...timpani(55, 0.14, 1.15),
            ...nice([...timpani(55, 0.04, 0.8), ...timpani(55, 0.05, 0.92), ...timpani(55, 0.06, 1.02)]),
            ...organ([A(-7), A(5), A(9)], 1.35, 0.07), ...organ([A(-12), A(0), A(4), A(7)], 4.8, 0.08, { delay: 1.15 }),
            ...choir([A(5), A(12)], 1.4, 0.045, { attack: 0.2 }), ...choir([A(0), A(4), A(7), A(12)], 4.8, 0.07, { delay: 1.15, attack: 0.5, vowel: 1000 }),
            ...bell(A(12), 3.5, 0.05, { ratio: 2.76, index: 1.8 }), ...bell(A(24), 4, 0.045, { ratio: 2.76, index: 1.8, delay: 1.15 }),
            ...crash(2.6, 0.04, 1.15), ...nice(run([A(24), A(28), A(31), A(36), A(40), A(43)], 0.1, 1.6, 0.026, { delay: 1.4, wide: 0.9 })), ...fl,
        ];
        case 'impossible': return [
            // the detonation, two aftershocks either side, and the wash it leaves behind
            ...boom(1, 0.3, { tail: 1.3 }), { f: 48, f2: 22, glide: 2, dur: 3.8, vol: 0.2, attack: 0.004, hold: 0.1 }, { f: 140, f2: 45, glide: 0.3, dur: 0.5, vol: 0.14, wave: 'triangle', attack: 0.002 },
            nz('white', 'highpass', 1200, 0, 0.07, 0.16), nz('pink', 'lowpass', 9000, 280, 4.2, 0.085, { attack: 0.004 }),
            ...boom(0.6, 0.13, { delay: 0.75, pan: -0.6 }).slice(0, 3), ...nice(boom(0.8, 0.11, { delay: 1.7, pan: 0.6 }).slice(0, 3)),
            // and then everything: brass on a stack of fifths, the choir, the organ, a rocket of notes up through every octave
            ...brass(55, 3.4, 0.05, { delay: 0.25 }), ...brass(A(-5), 3.4, 0.04, { delay: 0.25 }), ...brass(A(0), 3.4, 0.04, { delay: 0.25 }), ...brass(A(7), 3.2, 0.035, { delay: 0.25 }), ...brass(A(16), 3.2, 0.03, { delay: 0.3 }),
            ...choir([A(0), A(7), A(12), A(16)], 5.5, 0.08, { delay: 0.25, attack: 0.5, vowel: 1000 }),
            ...organ([A(-12), A(0), A(4)], 5, 0.06, { delay: 0.3 }).filter((l) => !l.detail),
            ...run([A(0), A(7), A(12), A(16), A(19), A(24), A(28), A(31), A(36), A(40), A(43), A(48)], 0.06, 0.9, 0.034, { delay: 0.3, wide: 1 }),
            ...nice(run([A(48), A(43), A(40), A(36), A(31), A(28), A(24)], 0.1, 1.6, 0.026, { delay: 1.3, wide: 0.9 })),
            ...nice(shimmer(A(36), 4, 5, 0.04, 0.5)), ...nice(fl),
        ];
        default: return [];
    }
}

export type CutPhase = 'charge' | 'fizzle' | 'blackout' | 'scene' | 'crack' | 'reveal';
export interface CutSfx {
    /** the orb took the colour of step k */
    step(k: number): void;
    /** the moment moved on */
    phase(to: CutPhase, from: CutPhase): void;
    /** a line changed on the black screen (Impossible) */
    glitch(): void;
    /** every frame; t = ms since the moment began */
    frame(t: number): void;
    /** it's over, or it was skipped: stop whatever is still running */
    stop(): void;
}

/**
 * The sound of one rare roll's moment (RngCut.tsx drives it). While the orb climbs, a riser climbs with it (a soft saw
 * opening up, wind, and from Legendary a sub), with a note on each step. Celestial and Divine sputter and surge.
 * Impossible implodes into near-silence with a heartbeat and a ringing in the ears, then the screen cracks under a
 * swell that stops dead just before the burst.
 */
export function cutSfx(s: Sound, a: Aura, plan: CutPlan): CutSfx {
    const rank = tierRank(a.tier), lvl = 0.45 + 0.55 * clamp01((rank - 2) / 6);
    const t0 = plan.steps[0]!.t, riseEnd = plan.blackout ? plan.blackout[0] : plan.scene ? plan.scene[0] : plan.inhale, last = plan.steps.length - (plan.blackout ? 2 : 1);
    let saw: SoundLoop | null = null, air: SoundLoop | null = null, sub: SoundLoop | null = null, ring: SoundLoop | null = null;
    let ph: CutPhase = 'charge', started = false, dead = false, lastSet = -1e9, nextBeat = 0, beats = 0, nextCrack = 0, hushed = false, drew = false;
    // one object for every set() call: nothing is made per frame
    const P = { gain: 0, freq: 0, filterFreq: 0 };
    const set = (l: SoundLoop | null, gain: number, freq: number, filterFreq: number): void => { if (!l) return; P.gain = gain; P.freq = freq; P.filterFreq = filterFreq; l.set(P); };
    const quiet = (): void => { saw?.stop(); air?.stop(); sub?.stop(); ring?.stop(); saw = air = sub = ring = null; };

    return {
        step(k) { if (!dead) play(s, stepLayers(k, k === last), { key: 'rng.step', window: 0.04, hall: 0.1 + k * 0.03 }); },
        glitch() { if (!dead) play(s, [nz('grit', 'bandpass', rnd(2500, 5000), 0, 0.05, 0.025), { f: pick([1760, 2093, 2794]), dur: 0.04, vol: 0.012, wave: 'pulse', attack: 0.001 }], { dry: true }); },
        phase(to, from) {
            if (dead) return;
            ph = to;
            if (to === 'fizzle') {
                // it's failing: the note falls away, stuttering
                play(s, [{ f: 520, f2: 110, dur: 0.65, vol: 0.05, wave: 'triangle', trem: { rate: 14, depth: 0.9 } }, nz('crackle', 'bandpass', 1800, 500, 0.6, 0.05, { trem: { rate: 11, depth: 0.8 } }), nz('pink', 'lowpass', 1800, 200, 0.6, 0.03)]);
            } else if (to === 'charge' && from === 'fizzle') {
                // ...and it catches
                play(s, [{ f: 110, f2: 880, dur: 0.5, vol: 0.05, wave: 'horn', attack: 0.05, filter: { type: 'lowpass', f: 400, to: 5000, q: 1.2 } }, swell(300, 4200, 0.45, 0.06), ...thump(60, 0.1, { dur: 0.3, delay: 0.4 }), ...zap(0.03, 0.4)], { hall: 0.3 });
            } else if (to === 'blackout') {
                // the orb falls in on itself and takes the sound with it
                quiet();
                play(s, [{ f: 620, f2: 28, dur: 0.5, vol: 0.07, wave: 'horn', attack: 0.004, filter: { type: 'lowpass', f: 3200, to: 120, q: 1 } }, swell(300, 5200, 0.42, 0.07), { f: 60, f2: 30, dur: 0.6, vol: 0.1, delay: 0.4 }]);
                ring = s.loop({ type: 'sine', freq: 3150, gain: 0.0035 });
                nextBeat = plan.blackout![0] + 520; beats = 0;
            } else if (to === 'scene' && plan.scene) {
                // the orb becomes the aura's own scene: its motif, over a drone that opens up to the burst
                quiet();
                play(s, sceneLayers(a, (plan.scene[1] - plan.scene[0]) / 1000), { key: 'rng.scene', window: 0.5, hall: 0.45, free: true });
                air = s.loop({ type: 'noise', filter: { type: 'bandpass', freq: 300, q: 0.9 }, gain: 0 });
                sub = s.loop({ type: 'sine', freq: 41, gain: 0 });
                hushed = false;
            } else if (to === 'crack') {
                // the first crack is the big one; the rest come faster and faster (frame) under a rising swell.
                // quiet() first: the scene's wind and sub are still running, and new loops over them would orphan them
                quiet();
                play(s, [...iceCrack(0.1), ...thump(120, 0.09, { dur: 0.2 }), ...creak(180, 0.5, 0.04, { rise: 1.6, res: 1400 }), ...hit(MAT.glass, 1500, 0.06)], { hall: 0.3 });
                air = s.loop({ type: 'noise', filter: { type: 'bandpass', freq: 400, q: 0.8 }, gain: 0 });
                saw = s.loop({ type: 'sine', freq: 200, gain: 0 });
                nextCrack = (plan.crack ?? 0) + 200; hushed = false;
            } else if (to === 'reveal') {
                quiet();
                if (rank >= 4) s.music.duck(s.now(), 2.2 + (rank - 4) * 0.8);
                play(s, revealLayers(a), { key: 'rng.reveal', window: 0.3, hall: REVEAL_HALL[rank] ?? 0.2, free: true });
            }
        },
        frame(t) {
            if (dead) return;
            if (ph === 'charge' || ph === 'fizzle') {
                if (t < t0 || t - lastSet < 33) return;
                lastSet = t;
                if (!started) {
                    started = true;
                    saw = s.loop({ type: 'sawtooth', freq: 55, filter: { type: 'lowpass', freq: 180, q: 2 }, gain: 0 });
                    air = s.loop({ type: 'noise', filter: { type: 'bandpass', freq: 350, q: 1.1 }, gain: 0 });
                    if (rank >= 4) sub = s.loop({ type: 'sine', freq: 38, gain: 0 });
                }
                const u = clamp01((t - t0) / Math.max(1, riseEnd - t0)), fz = ph === 'fizzle';
                set(saw, (fz ? 0.004 : 0.006 + u * 0.024) * lvl, fz ? 41 : 55 * Math.pow(2, u * 2.4), fz ? 140 : 180 + u * u * 2800);
                set(air, (fz ? 0.003 : u * u * 0.032) * lvl, 0, fz ? 300 : 350 * Math.pow(2, u * 3.6));
                set(sub, fz ? 0 : u * 0.05 * lvl, 38 + u * 17, 0);
                // it draws in before the burst: a breath in, and from Legendary everything else drops away
                if (!drew && !plan.scene && !plan.blackout && t >= plan.inhale) {
                    drew = true;
                    const d = (plan.burst - plan.inhale) / 1000;
                    play(s, [...whoosh(3600, 260, d, 0.035 * lvl, { swell: 0.9 }), { f: 90 + rank * 20, f2: 30, dur: d, vol: 0.03 * lvl, attack: d * 0.7 }]);
                    if (rank >= tierRank('legendary')) { saw?.stop(); air?.stop(); saw = air = null; }
                }
            } else if (ph === 'scene' && plan.scene) {
                const end = plan.blackout ? plan.scene[1] : plan.burst, v = clamp01((t - plan.scene[0]) / Math.max(1, end - plan.scene[0]));
                if (!plan.blackout && t >= plan.burst - 300) { if (!hushed) { hushed = true; air?.stop(); sub?.stop(); air = sub = null; } return; }
                if (t - lastSet >= 33) {
                    lastSet = t;
                    set(air, v * v * 0.045 * lvl, 0, 300 * Math.pow(2, v * 3.8));
                    set(sub, (0.02 + v * 0.05) * lvl, 41 + v * 14, 0);
                }
            } else if (ph === 'blackout' && plan.blackout) {
                // a heart, getting faster
                if (t >= nextBeat && t < plan.blackout[1] - 200) {
                    const v = 0.07 + beats * 0.02;
                    play(s, [{ f: 58, f2: 40, dur: 0.17, vol: v, attack: 0.004 }, nz('brown', 'lowpass', 220, 0, 0.1, v * 0.5), { f: 66, f2: 44, dur: 0.2, vol: v * 0.75, attack: 0.004, delay: 0.17 }, nz('brown', 'lowpass', 260, 0, 0.1, v * 0.4, { delay: 0.17 })], { dry: true });
                    beats++; nextBeat += Math.max(420, 760 - beats * 110);
                }
            } else if (ph === 'crack' && plan.crack !== null) {
                const c0 = plan.crack, v = clamp01((t - c0) / Math.max(1, plan.burst - c0));
                // the swell stops dead a moment before the burst: the silence is what makes the hit
                if (t >= plan.burst - 260) { if (!hushed) { hushed = true; air?.stop(); saw?.stop(); air = saw = null; } return; }
                if (t - lastSet >= 33) {
                    lastSet = t;
                    set(air, v * v * 0.07, 0, 400 * Math.pow(2, v * 3.6));
                    set(saw, v * 0.012, 200 * Math.pow(2, v * 3.4), 0);
                }
                if (t >= nextCrack) {
                    play(s, [...iceCrack(0.05 + v * 0.05, 0, rnd(-0.8, 0.8)), ...(R() < 0.4 ? thump(110, 0.04 + v * 0.04, { dur: 0.12 }) : [])]);
                    nextCrack = t + (260 - v * 190) * rnd(0.6, 1.4);
                }
            }
        },
        stop() { dead = true; quiet(); },
    };
}

/** each Celestial-and-up aura's scene, `d` seconds long (RngCut.tsx's scenes draw them) */
function sceneLayers(a: Aura, d: number): Layer[] {
    const out: Layer[] = [swell(260, 3600, d, 0.04)];
    switch (a.id) {
        case 'genesis':
            // a seed, roots, then the bloom: rising soft notes and a choir opening
            out.push(...run([0, 2, 4, 5, 7, 9, 11, 12].map((i) => penta(i, 12)), d * 0.07, 0.9, 0.025, { wide: 0.6 }),
                ...choir([A(0), A(7), A(12), A(16)], d * 0.75, 0.035, { delay: d * 0.3, attack: d * 0.4, vowel: 0.3, wide: 0.5 }),
                ...nice(sparkle(14, d * 0.6, 0.012, { delay: d * 0.35 })));
            break;
        case 'cosmic':
            // stars rushing past, then the planets turning: a whoosh and bells climbing in rings
            out.push(...whoosh(300, 7000, d * 0.45, 0.05, { swell: 0.7 }), ...run([A(12), A(16), A(19), A(24), A(28), A(31)], d * 0.08, 1.6, 0.02, { delay: d * 0.45, wide: 0.8, bells: true }),
                ...nice(shimmer(A(24), 4, d * 0.5, 0.012, d * 0.45)));
            break;
        case 'lastwobble': {
            // a clock ticking, slowing... time stops dead (a long hush), then the glass gives
            let at = 0;
            for (let i = 0; i < 9 && at < d * 0.6; i++) { out.push(...tick(i % 2 ? 1800 : 2400, 0.03, { delay: at, dur: 0.012 }), ...thump(i % 2 ? 140 : 170, 0.03, { dur: 0.08, delay: at })); at += 0.18 + i * 0.05; }
            out.push(tape(900, 60, d * 0.25, 0.04, d * 0.55), ...iceCrack(0.07, d * 0.9), ...iceCrack(0.05, d * 0.95, 0.5));
            break;
        }
        case 'halcyon':
            // wind, the clouds parting, and the wings opening on a choir
            out.push(...whoosh(500, 2400, d * 0.5, 0.04, { color: 'pink' }), ...choir([A(-5), A(2), A(7), A(11)], d * 0.7, 0.04, { delay: d * 0.35, attack: d * 0.3, vowel: 0.7, wide: 0.7 }),
                ...bell(A(19), 2.4, 0.03, { delay: d * 0.4 }), ...bell(A(26), 2.4, 0.02, { delay: d * 0.55, pan: 0.4 }));
            break;
        case 'everything':
            // every aura at once: a pile-up of stings, faster and faster
            for (let i = 0; i < 14; i++) out.push(ping(penta(i * 3, 12), 0.3, 0.02, { delay: d * 0.8 * (1 - Math.pow(1 - i / 14, 1.8)), pan: (i % 2 ? 1 : -1) * 0.6 }));
            out.push(...glitch(0.03, 4, d * 0.5), ...fanfare([[d * 0.82, A(0), 0.8], [d * 0.82, A(7), 0.8], [d * 0.82, A(12), 0.8]], 0.03));
            break;
        case 'zeropoint':
            // the hole opening: everything falling into a pitch that drops out of hearing
            out.push(tape(400, 25, d, 0.06), ...roar(55, d * 0.8, 0.04, d * 0.1), ...whoosh(5000, 120, d * 0.9, 0.05, { swell: 0.95 }));
            break;
        case 'wobbleverse':
            // pulling back from you to the town, the world, the galaxy: a choir that keeps opening wider
            out.push(...choir([A(-12), A(-5), A(0), A(7)], d, 0.035, { attack: d * 0.5, vowel: 0.2, wide: 0.4 }), ...choir([A(12), A(19), A(24)], d * 0.6, 0.025, { delay: d * 0.4, attack: d * 0.3, vowel: 0.5, wide: 0.9 }),
                ...boom(0.6, 0.04, { delay: d * 0.2 }), ...boom(0.9, 0.05, { delay: d * 0.55 }));
            break;
        case 'paradox':
            // the eye opening: a low drone, a glitch, and a choir that doesn't quite agree with itself
            out.push(tape(120, 240, d * 0.4, 0.04), ...glitch(0.03, 3, d * 0.1), ...glitch(0.025, 3, d * 0.5),
                ...choir([A(0), A(1), A(7), A(13)], d * 0.7, 0.03, { delay: d * 0.25, attack: d * 0.3, vowel: 0.9, wide: 0.8 }));
            break;
        case 'tear':
            // the screen ripping, top to bottom, and the roar of what's behind it
            out.push(...whoosh(8000, 400, d * 0.3, 0.06, { color: 'white' }), ...iceCrack(0.06, 0.05), ...roar(70, d * 0.7, 0.05, d * 0.25), ...glitch(0.04, 5, d * 0.4));
            break;
        default:
            out.push(...choir([A(0), A(7), A(12)], d * 0.8, 0.03, { attack: d * 0.4 }));
    }
    return out;
}

/** someone else's rare roll, heard from wherever you are (the banner): a far-off bell and a breath, bigger by tier */
export function remoteRollSting(s: Sound, tier: Tier): void {
    const k = tierRank(tier) - 4;
    if (k < 0) return;
    const v = 0.03 + Math.min(5, k) * 0.007;
    const out = [...bell(A(12), 1.6 + k * 0.3, v, { ratio: 2.76, index: 1.6 }), ping(A(19), 1.2, v * 0.6, { delay: 0.12, pan: 0.4 }), ping(A(24), 1.4, v * 0.5, { delay: 0.24, pan: -0.4 }), swell(400, 1800, 0.5, v * 0.5)];
    if (k >= 1) out.push({ f: 55, f2: 40, dur: 1.2, vol: v * 1.2, attack: 0.01 }, ...nice(shimmer(A(24), 3, 2, v * 0.5, 0.2)));
    if (k >= 2) out.push(...choir([A(0), A(7), A(12)], 2.6, v * 0.9, { delay: 0.1 }));
    play(s, out, { key: 'rng.remote', window: 0.5, hall: 0.4 + Math.min(5, k) * 0.08, lp: 6000 });
}

// ---------- an aura's own lightning ----------

let lastZap = 0;
/** a small zap for an aura's own lightning (Thunderclap, High Voltage) near a player: quiet, at most one every 400 ms */
export function auraZap(s: Sound, auraId: string, w: Where): void {
    if (!(w.dist <= 60)) return;
    const now = Date.now();
    if (now - lastZap < 400 && now >= lastZap) return;
    lastZap = now;
    const g = farGain(w.dist, 60);
    const ls = auraId === 'thunderclap'
        ? [nz('white', 'highpass', 1600, 0, 0.05, 0.022), nz('brown', 'lowpass', 900, 120, 0.45, 0.028, { attack: 0.01, trem: { rate: 12, depth: 0.5 } }), { f: 90, f2: 45, dur: 0.3, vol: 0.02 }]
        : zap(0.02);
    play(s, ls, { gain: g, pan: w.pan * 0.8, lp: farLp(w.dist), key: 'rng.zap', window: 0.3 });
}

// ---------- the lobby events ----------

export interface EventSfx {
    /** a named moment from eventplan.ts cues (e.g. 'breach', 'bang', 'end') */
    cue(name: string, w: Where): void;
    /** one repeating thing landing (a meteor impact, a lightning strike...) */
    hit(kind: HitKind, w: Where, size?: number): void;
    /** the event's centre moved relative to the listener (update any running bed/drone) */
    move(w: Where): void;
    /** stop everything this event started (fade out quickly) */
    stop(): void;
}

/** one of the repeating things inside an event. Cheap: a handful of layers, since several can land in a second */
export function hitLayers(kind: HitKind, size: number, i = 0): Layer[] {
    const z = clamp01(size);
    switch (kind) {
        case 'meteor': return [{ f: 1500, f2: 260, dur: 0.1, vol: 0.03 + z * 0.02, wave: 'triangle', attack: 0.002 }, ...boom(0.15 + z * 0.4, 0.05 + z * 0.06, { delay: 0.03, tail: 0.6 })];
        case 'thunder': return [...thunder(z, 0.08 + z * 0.08), ...nice(zap(0.03 + z * 0.02))];
        case 'splash': return splash(R, 0.05 + z * 0.06, { size: 0.8 + z * 1.6 });
        case 'shock': return [{ f: 92, f2: 36, dur: 0.5 + z * 0.5, vol: 0.08 + z * 0.08, attack: 0.004 }, nz('pink', 'bandpass', 1400, 180, 0.5 + z * 0.3, 0.04 + z * 0.04, { attack: 0.01 }), nz('brown', 'lowpass', 400, 80, 0.6, 0.05 + z * 0.04, { detail: true })];
        case 'chime': { const f = penta([0, 2, 4, 3, 5, 7, 6, 4, 8, 7, 9, 5][i % 12]!); return [ping(f, 0.7 + z * 0.6, 0.03 + z * 0.02), { f: f * 2, dur: 0.4, vol: 0.008 + z * 0.006, attack: 0.002, detail: true }]; }
        case 'glitch': return glitch(0.03 + z * 0.03, 2);
        case 'ice': return [...iceCrack(0.04 + z * 0.04), ...nice(thump(140, 0.03 + z * 0.03, { dur: 0.1 }))];
        case 'strike': return [...hit(MAT.metal, 520 * (1 + (i % 4) * 0.06), 0.06 + z * 0.05, { ring: 2.5 }), ...thump(90, 0.05 + z * 0.04, { dur: 0.16 })];
        case 'bloom': { const f = penta(i * 2 % 9, 12); return [...bubble(f, 0.03 + z * 0.02, { dur: 0.05, rise: 1.5 }), ...breathy(f * 2, 0.28, 0.02 + z * 0.015, { delay: 0.03 })]; }
        case 'coin': { const f = rnd(2500, 3900); return [ping(f, 0.2, 0.03 + z * 0.02, { fm: { ratio: 1.594, index: 1.1, end: 0.3 } }), { f: f * 1.594, dur: 0.12, vol: 0.012 + z * 0.01, attack: 0.001, detail: true }, ...tick(f, 0.015)]; }
        default: return [];
    }
}

interface Bed { loop: SoundLoop; gain: number; lp: number }
type Timer = ReturnType<typeof setTimeout>;

/** one event's sounds: where it is, its beds (loops), its timers and what it has played so far */
class EventRun implements EventSfx {
    private beds = new Map<string, Bed>();
    private chains = new Map<string, Timer>();
    private timers = new Set<Timer>();
    private counts = new Map<string, number>();
    /** beds on their way out (fade) */
    private fading: SoundLoop[] = [];
    private dead = false;
    private g = 1; private lp = 20000; private pan = 0; private dist = -1e9;
    private readonly reach: number;
    private readonly world: World;
    private hits = 0;
    /** when the event began (ms, Date.now) */
    readonly t0 = Date.now();

    constructor(readonly s: Sound, readonly id: string, readonly tier: Tier, w: Where, readonly mine: boolean, readonly ms: number) {
        this.reach = REACH[tier] ?? Infinity;
        this.world = WORLDS[id] ?? (() => { /* an event with no sound of its own: only the hits */ });
        this.place(w);
        // if nobody ever says 'end' (the roller left, the picture was dropped), don't hum for ever
        this.after(ms + 5000, () => this.stop());
    }

    private place(w: Where): void {
        this.dist = w.dist;
        this.g = farGain(w.dist, this.reach) * (this.mine ? 1 : 0.88);
        this.lp = farLp(w.dist);
        this.pan = Math.max(-1, Math.min(1, Number.isFinite(w.pan) ? w.pan : 0)) * 0.7;
    }

    /** how far through the event we are, 0..1 */
    get at(): number { return clamp01((Date.now() - this.t0) / this.ms); }
    /** the event's level here, 0..1 (for sounds that only make sense close by) */
    get near(): number { return this.g; }

    /** a one-shot at the event's centre */
    fx(ls: Layer[], hall = 0.3, key?: string): void {
        if (this.dead) return;
        play(this.s, ls, { gain: this.g, pan: this.pan, lp: this.lp, hall: Math.min(1, hall + (1 - this.g) * 0.2), key, window: key ? 0.05 : undefined, free: true });
    }

    /** start a bed (a loop) or change the one already running */
    bed(name: string, o: LoopOptions): void {
        if (this.dead) return;
        const b = this.beds.get(name);
        if (b) { this.bedSet(name, { gain: o.gain, freq: o.freq, filterFreq: o.filter?.freq }); return; }
        const lowpass = o.filter?.type === 'lowpass' ? o.filter.freq : 0;
        const loop = this.s.loop({ ...o, gain: o.gain * this.g, pan: this.pan, filter: o.filter && lowpass ? { ...o.filter, freq: Math.min(lowpass, this.lp) } : o.filter });
        if (loop) this.beds.set(name, { loop, gain: o.gain, lp: lowpass });
    }
    bedSet(name: string, p: { gain?: number; freq?: number; filterFreq?: number }): void {
        const b = this.beds.get(name);
        if (!b || this.dead) return;
        if (p.gain !== undefined) b.gain = p.gain;
        if (p.filterFreq !== undefined && b.lp) b.lp = p.filterFreq;
        b.loop.set({ gain: p.gain !== undefined ? b.gain * this.g : undefined, freq: p.freq, filterFreq: p.filterFreq !== undefined ? (b.lp ? Math.min(b.lp, this.lp) : p.filterFreq) : undefined });
    }
    bedOff(name?: string): void {
        if (name === undefined) { for (const b of this.beds.values()) b.loop.stop(); this.beds.clear(); return; }
        const b = this.beds.get(name);
        if (b) { b.loop.stop(); this.beds.delete(name); }
    }
    /** fade every bed out over about `sec` seconds, then stop them */
    fade(sec: number): void {
        const beds = [...this.beds.values()];
        this.beds.clear();
        for (const b of beds) this.fading.push(b.loop);
        const steps = 6;
        for (let i = 1; i <= steps; i++) {
            this.after(sec * 1000 * i / steps, () => { for (const b of beds) { if (i === steps) b.loop.stop(); else b.loop.set({ gain: b.gain * this.g * Math.pow(1 - i / steps, 1.5) }); } });
        }
    }

    after(ms: number, fn: () => void): void {
        if (this.dead) return;
        const t = setTimeout(() => { this.timers.delete(t); if (!this.dead) fn(); }, ms);
        this.timers.add(t);
    }
    /** something that keeps happening: `fn(i)` now (or `first` ms from now) and again `gap(i)` ms later, until gap returns 0 or unchain(name) */
    chain(name: string, gap: (i: number) => number, fn: (i: number) => void, first = 0): void {
        this.unchain(name);
        if (this.dead) return;
        let i = 0;
        const go = (): void => {
            if (this.dead) return;
            fn(i);
            const ms = gap(i++);
            if (ms > 0) this.chains.set(name, setTimeout(go, ms)); else this.chains.delete(name);
        };
        if (first > 0) this.chains.set(name, setTimeout(go, first)); else go();
    }
    unchain(name?: string): void {
        if (name === undefined) { for (const t of this.chains.values()) clearTimeout(t); this.chains.clear(); return; }
        const t = this.chains.get(name);
        if (t !== undefined) { clearTimeout(t); this.chains.delete(name); }
    }
    /** let the music drop back under something huge (only when it's close enough to be) */
    duck(sec: number): void { if (this.g > 0.5 && !this.dead) this.s.music.duck(this.s.now(), sec); }

    cue(name: string, w: Where): void {
        if (this.dead) return;
        this.move(w);
        const n = this.counts.get(name) ?? 0;
        this.counts.set(name, n + 1);
        if (name === 'start' && !this.mine) {
            // everyone else in town: something huge just happened over there (the roller's own reveal already said so)
            const k = tierRank(this.tier) - 4;
            this.fx([...boom(0.4 + k * 0.1, 0.09 + k * 0.02), swell(300, 1600, 0.5, 0.03 + k * 0.006, { delay: 0.1 }), ...nice(shimmer(A(24), 3, 2.4, 0.02 + k * 0.004, 0.2))], 0.5);
        }
        this.world(this, name, n);
        if (name === 'end') { this.unchain(); this.fade(1.2); }
    }

    hit(kind: HitKind, w: Where, size = 0.6): void {
        if (this.dead) return;
        const g = farGain(w.dist, this.reach) * (this.mine ? 1 : 0.88);
        if (!(g > 0.01)) return;
        play(this.s, hitLayers(kind, size, this.hits++), { gain: g, pan: Math.max(-1, Math.min(1, w.pan || 0)) * 0.8, lp: farLp(w.dist), hall: 0.2 + (1 - g) * 0.2, key: 'rng.hit.' + kind, window: 0.05 });
    }

    move(w: Where): void {
        if (this.dead) return;
        // called as often as every frame: only touch the beds when it has really moved
        if (Math.abs(w.dist - this.dist) < Math.max(0.5, this.dist * 0.03) && Math.abs(w.pan * 0.7 - this.pan) < 0.03) return;
        this.place(w);
        for (const b of this.beds.values()) b.loop.set({ gain: b.gain * this.g, pan: this.pan, filterFreq: b.lp ? Math.min(b.lp, this.lp) : undefined });
    }

    stop(): void {
        if (this.dead) return;
        this.dead = true;
        this.unchain();
        for (const t of this.timers) clearTimeout(t);
        this.timers.clear();
        this.bedOff();
        for (const l of this.fading) l.stop();
        this.fading = [];
    }
}

/** an event's sound world: what each of its cues does (n = how many times this cue has come before) */
type World = (e: EventRun, cue: string, n: number) => void;

/** the biggest hit there is: the Impossible bang */
const detonation = (vol: number): Layer[] => [
    ...boom(1, vol, { tail: 1.5 }), { f: 48, f2: 22, glide: 2.2, dur: 4.2, vol: vol * 0.7, attack: 0.004, hold: 0.12 },
    nz('white', 'highpass', 1200, 0, 0.08, vol * 0.5), nz('pink', 'lowpass', 9000, 200, 6, vol * 0.3, { attack: 0.004 }),
    ...boom(0.7, vol * 0.45, { delay: 0.55, pan: -0.5 }).slice(0, 3), ...nice(boom(0.8, vol * 0.35, { delay: 1.5, pan: 0.5 }).slice(0, 3)),
];

const WORLDS: Record<string, World> = {
    // ---- legendary ----

    /** the deep: a rumble under the ground, a roar and a wall of water as it breaches, its song as it arcs, the splash */
    leviathan(e, c) {
        if (c === 'start') e.bed('rumble', { type: 'noise', filter: { type: 'lowpass', freq: 110, q: 0.8 }, gain: 0.025 });
        else if (c === 'rumble') {
            e.bedSet('rumble', { gain: 0.075, filterFreq: 170 });
            e.bed('sub', { type: 'sine', freq: 41, gain: 0.05 });
            e.fx([...roar(58, 2.4, 0.045), ...nice(thump(50, 0.06, { dur: 0.5, delay: 0.6 }))], 0.5);
        } else if (c === 'breach') {
            e.duck(1.5);
            e.fx([...boom(0.7, 0.15), ...roar(88, 2.6, 0.11, 0.05), ...splash(R, 0.1, { size: 3 }), nz('pink', 'bandpass', 500, 2600, 1.6, 0.06, { attack: 0.3 })], 0.5);
            e.bed('rush', { type: 'noise', filter: { type: 'bandpass', freq: 700, q: 0.7 }, gain: 0.022 });
            e.bedSet('rumble', { gain: 0.04 });
            // its song while it's in the air
            e.chain('song', () => 2400, (i) => e.fx([{ f: [196, 262, 220][i % 3]!, f2: [294, 196, 330][i % 3]!, glide: 1.2, dur: 1.9, vol: 0.04, attack: 0.4, hold: 1.2, vib: { rate: 5, cents: 20 } }, { f: [392, 524, 440][i % 3]!, f2: [588, 392, 660][i % 3]!, glide: 1.2, dur: 1.6, vol: 0.012, attack: 0.5, detail: true }], 0.7), 900);
        } else if (c === 'dive') {
            e.unchain('song');
            e.fx([...roar(70, 1.8, 0.08), ...whoosh(1800, 240, 1.6, 0.07)], 0.4);
            e.bedSet('rush', { gain: 0.035, filterFreq: 420 });
        } else if (c === 'splash') {
            e.fx([...boom(0.8, 0.17), ...splash(R, 0.13, { size: 4 }), nz('pink', 'lowpass', 5000, 300, 3, 0.06, { attack: 0.05 })], 0.55);
            e.bedOff('rush'); e.bedOff('sub');
            e.bedSet('rumble', { gain: 0.02, filterFreq: 110 });
        }
    },

    /** the sun: a roaring flare, a sky on fire, and meteors whistling down between the hits */
    solarflare(e, c) {
        if (c === 'flare') {
            e.duck(1.2);
            e.fx([nz('pink', 'bandpass', 180, 1900, 2.6, 0.12, { attack: 1.2 }), { f: 55, f2: 82, dur: 2.6, vol: 0.07, wave: 'horn', attack: 1, trem: { rate: 17, depth: 0.5 }, filter: { type: 'lowpass', f: 300, to: 900, q: 1 } }, ...crackle(1500, 2.6, 0.05, { swell: 0.4 })], 0.4);
            e.bed('fire', { type: 'noise', filter: { type: 'bandpass', freq: 420, q: 0.6 }, gain: 0.03 });
            e.bed('low', { type: 'noise', filter: { type: 'lowpass', freq: 130, q: 0.7 }, gain: 0.04 });
            e.chain('crackle', () => rnd(500, 900), () => e.fx(crackle(rnd(1400, 2400), rnd(0.5, 1), 0.035, { swell: 0.2 }), 0.1));
        } else if (c === 'meteors') {
            e.fx([...brass(55, 1.6, 0.07), ...brass(82.4, 1.6, 0.05), ...timpani(55, 0.1)], 0.5);
            e.bedSet('fire', { gain: 0.04, filterFreq: 600 });
            // the ones still on their way down
            e.chain('fall', () => rnd(450, 1100), () => e.fx([{ f: rnd(2200, 3200), f2: rnd(500, 800), dur: rnd(0.5, 0.9), vol: 0.018, attack: 0.15, pan: rnd(-1, 1) }, nz('pink', 'bandpass', 3000, 700, 0.7, 0.012, { attack: 0.3, detail: true })], 0.3));
        } else if (c === 'last') {
            e.unchain('fall');
            e.fx([...boom(0.6, 0.1), nz('pink', 'bandpass', 1600, 200, 2.5, 0.06, { attack: 0.05 })], 0.5);
            e.bedSet('fire', { gain: 0.018, filterFreq: 320 }); e.bedSet('low', { gain: 0.02 });
        } else if (c === 'end') e.fx(crackle(1600, 1.5, 0.03, { swell: 0.02 }), 0.2);
    },

    /** the crown: a slow royal fanfare as it comes down, the whole court when it lands, then gold ringing on the ground */
    monarch(e, c) {
        if (c === 'descend') {
            e.fx([...fanfare([[0, A(0), 0.5], [0.5, A(0), 0.16], [0.68, A(0), 0.16], [0.86, A(7), 0.9], [1.8, A(5), 0.5], [2.3, A(5), 0.16], [2.48, A(5), 0.16], [2.66, A(12), 1.2]], 0.045), ...timpani(55, 0.08), ...timpani(73.4, 0.07, 1.8), ...nice(shimmer(A(24), 4, 4, 0.025, 0.2))], 0.45);
            e.bed('glow', { type: 'sine', freq: A(12), gain: 0.006 }); e.bed('glow5', { type: 'sine', freq: A(19) * 1.003, gain: 0.004 });
        } else if (c === 'crowned') {
            e.duck(2);
            e.fx([...timpani(55, 0.15), ...brass(A(-12), 2.4, 0.06), ...brass(A(0), 2.4, 0.05), ...brass(A(7), 2.4, 0.045), ...brass(A(16), 2.4, 0.04), ...choir([A(0), A(4), A(7), A(12)], 3.6, 0.06), ...crash(2.2, 0.045), ...bell(A(24), 3, 0.04, { ratio: 2.76 })], 0.55);
            e.bedSet('glow', { gain: 0.01 });
        } else if (c === 'coins') {
            e.fx([...hitLayers('coin', 0.8), ...late(hitLayers('coin', 0.6), 0.07, 0.4), ...late(hitLayers('coin', 0.5), 0.15, -0.4), ...nice(sparkle(8, 1.5, 0.022, { delay: 0.1 }))], 0.3);
            e.chain('march', (i) => (i < 5 ? 1700 : 0), (i) => e.fx(fanfare([[0, A([7, 12, 16, 12, 19, 24][i]!), 0.25], [0.3, A([12, 16, 19, 16, 24, 28][i]!), 0.7]], 0.028), 0.5), 1200);
        }
    },

    /** a nebula: the day sinks out from under you, a slow swirl of dust and far-off shimmer, stars zipping out of it */
    nebula(e, c) {
        if (c === 'dusk') {
            e.fx([...choir([A(-12), A(-5), A(3)], 4.5, 0.05, { attack: 1.5, vowel: 650 }), tape(330, 82, 2.2, 0.03), nz('pink', 'lowpass', 6000, 300, 2.4, 0.04)], 0.6);
            e.bed('drone', { type: 'sine', freq: 110, gain: 0.02 }); e.bed('dust', { type: 'noise', filter: { type: 'bandpass', freq: 1800, q: 2.5 }, gain: 0.006 });
        } else if (c === 'swirl') {
            e.fx([...shimmer(A(15), 5, 5, 0.04), ...choir([A(0), A(3), A(7), A(10)], 5, 0.045, { attack: 1.4, vowel: 900 })], 0.7);
            e.bed('drone5', { type: 'sine', freq: 165.4, gain: 0.012 });
            e.chain('swirl', () => 2300, (i) => { e.fx([nz('pink', 'bandpass', 500, 2600, 2.1, 0.035, { attack: 1.1, pan: i % 2 ? 0.8 : -0.8, trem: { rate: 6, depth: 0.4 } }), ping(penta(i * 3 % 10, 27), 1.6, 0.015, { attack: 0.3, detail: true })], 0.5); e.bedSet('dust', { filterFreq: 1400 + (i % 4) * 500 }); });
        } else if (c === 'fade') {
            e.unchain('swirl');
            e.fx(choir([A(0), A(4), A(7)], 3.5, 0.04, { attack: 1, vowel: 900 }), 0.7);
        }
    },

    /** winter: a wind that whistles, and rings of ice punching up out of the ground, each ring bigger */
    frostcrown(e, c, n) {
        if (c === 'chill') {
            e.fx([nz('pink', 'bandpass', 500, 1500, 2.4, 0.07, { attack: 1.3 }), ...run([A(40), A(43), A(47), A(48)], 0.12, 0.8, 0.02, { delay: 0.6, wide: 0.9 }), ...nice(shimmer(A(36), 3, 3, 0.02, 0.5))], 0.4);
            e.bed('wind', { type: 'noise', filter: { type: 'bandpass', freq: 700, q: 2.2 }, gain: 0.022 }); e.bed('howl', { type: 'noise', filter: { type: 'bandpass', freq: 1500, q: 6 }, gain: 0.008 });
            // the wind gusts
            e.chain('gust', () => rnd(700, 1300), (i) => { e.bedSet('wind', { filterFreq: rnd(520, 1000) }); e.bedSet('howl', { filterFreq: rnd(1200, 2100), gain: i % 2 ? 0.012 : 0.005 }); });
        } else if (c === 'spikes') {
            e.duck(0.8);
            const v = 0.05 + n * 0.015, ls: Layer[] = [...boom(0.3 + n * 0.15, 0.09 + n * 0.025), nz('brown', 'lowpass', 1200, 200, 0.5, v, { attack: 0.004 })];
            // the ring goes up one spire after another
            for (let i = 0; i < 6 + n * 2; i++) ls.push(...(i < 5 ? iceCrack(v, i * 0.05, rnd(-0.9, 0.9)) : nice(iceCrack(v, i * 0.05, rnd(-0.9, 0.9)))));
            ls.push(...nice(run([A(36), A(40), A(43), A(48)], 0.06, 0.9, 0.02, { delay: 0.35, wide: 1 })));
            e.fx(ls, 0.45);
        } else if (c === 'end') e.fx([...iceCrack(0.03), ping(A(48), 1.2, 0.015, { delay: 0.1 })], 0.5);
    },

    /** the rift: the ground splitting like a broken screen, a mains hum that shouldn't be there, cubes rising on a whole-tone scale */
    riftwalker(e, c) {
        if (c === 'crack') {
            e.duck(0.8);
            e.fx([...boom(0.4, 0.1), ...creak(70, 1.1, 0.06, { rate: 19, rise: 0.7, res: 500 }), ...glitch(0.05, 5, 0.1), nz('grit', 'bandpass', 3000, 400, 0.9, 0.05, { trem: { rate: 24, depth: 1 } })], 0.3);
            e.bed('hum', { type: 'square', freq: 55, filter: { type: 'lowpass', freq: 420, q: 1.5 }, gain: 0.02 }); e.bed('hum2', { type: 'square', freq: 82.9, filter: { type: 'lowpass', freq: 600, q: 1 }, gain: 0.008 });
            e.chain('flicker', () => rnd(250, 700), () => e.bedSet('hum', { filterFreq: pick([240, 420, 900, 1500]) }));
        } else if (c === 'cubes') {
            // each cube comes up on the next step of a scale with no home
            e.chain('rise', (i) => (i < 17 ? 260 - i * 6 : 0), (i) => e.fx([{ f: 110 * Math.pow(2, i / 6), dur: 0.2, vol: 0.035, wave: 'pulse', attack: 0.002, hold: 0.12, pan: i % 2 ? 0.5 : -0.5 }, { f: 220 * Math.pow(2, i / 6), dur: 0.1, vol: 0.012, wave: 'pulse', delay: 0.1, detail: true }, ...thump(70, 0.03, { dur: 0.08 })], 0.25));
        } else if (c === 'seal') {
            e.unchain('flicker'); e.unchain('rise');
            e.fx([swell(300, 5000, 0.8, 0.07), { f: 110, f2: 1760, dur: 0.8, vol: 0.04, wave: 'pulse', attack: 0.6 }, ...late(boom(0.35, 0.1), 0.82), ...glitch(0.03, 3, 1)], 0.3);
            e.after(800, () => e.bedOff());
        }
    },

    // ---- mythic ----

    /** the forge: a furnace and bellows, four hammer blows on a sky-sized anvil (each higher than the last), then the new stars */
    starforge(e, c, n) {
        if (c === 'forge') {
            e.fx([nz('pink', 'bandpass', 200, 1100, 2, 0.08, { attack: 1.2 }), ...boom(0.3, 0.07, { delay: 0.2 }), ...crackle(1600, 2, 0.04, { swell: 0.3 })], 0.4);
            e.bed('furnace', { type: 'noise', filter: { type: 'lowpass', freq: 260, q: 0.8 }, gain: 0.05 }); e.bed('flame', { type: 'noise', filter: { type: 'bandpass', freq: 900, q: 0.8 }, gain: 0.014 });
            // the bellows
            e.chain('bellows', () => 1500, (i) => { e.bedSet('flame', { gain: i % 2 ? 0.01 : 0.024, filterFreq: i % 2 ? 700 : 1300 }); if (!(i % 2)) e.fx([nz('pink', 'bandpass', 300, 900, 1.1, 0.03, { attack: 0.6 })], 0.2); });
        } else if (c === 'blow') {
            e.duck(1);
            const f = 392 * Math.pow(2, n * 2 / 12);
            e.fx([...hit(MAT.metal, f, 0.1 + n * 0.01, { ring: 7 }), ...hit(MAT.metal, f * 2.76, 0.035, { ring: 4, detail: true }), ...boom(0.35 + n * 0.08, 0.1 + n * 0.015),
                ...crackle(2600, 0.7, 0.05, { swell: 0.01 }), ...nice(sparkle(5, 0.5, 0.025, { delay: 0.02 }))], 0.6, 'rng.blow');
        } else if (c === 'stars') {
            e.unchain('bellows');
            e.fx([...run([A(12), A(16), A(19), A(24), A(28), A(31), A(36), A(40)], 0.07, 1.2, 0.03, { wide: 1 }), ...choir([A(0), A(4), A(7), A(12)], 4.5, 0.06, { attack: 0.8 }), ...shimmer(A(24), 5, 4.5, 0.035, 0.4)], 0.7);
            e.bedSet('furnace', { gain: 0.02 }); e.bedSet('flame', { gain: 0.006 });
        }
    },

    /** dusk: the day winding down like a record, crickets, and a moon that rises on a slow chord with a gong under it */
    eventide(e, c) {
        if (c === 'dusk') {
            e.fx([tape(440, 110, 2.6, 0.035), nz('pink', 'lowpass', 7000, 400, 2.6, 0.04), ...choir([A(-12), A(-5), A(0)], 4, 0.04, { attack: 1.5, vowel: 700 })], 0.6);
            e.bed('night', { type: 'sine', freq: 82.4, gain: 0.018 });
            e.chain('crickets', () => rnd(600, 1400), () => { if (e.near > 0.3) e.fx([{ f: rnd(4000, 4600), dur: 0.32, vol: 0.006, trem: { rate: 28, depth: 1 }, attack: 0.02, hold: 0.25, pan: rnd(-1, 1) }], 0); });
        } else if (c === 'moonrise') {
            e.duck(1.5);
            e.fx([...bell(A(-12), 6, 0.09, { ratio: 1.4, index: 3 }), { f: 55, dur: 5, vol: 0.06, attack: 0.02 }, ...choir([A(0), A(7), A(12), A(19)], 7, 0.06, { attack: 3, vowel: 950 }), ...nice(shimmer(A(24), 4, 7, 0.02, 1.5))], 0.75);
            e.bed('moon', { type: 'sine', freq: A(7), gain: 0.008 });
        } else if (c === 'stars') {
            e.fx([...sparkle(14, 4, 0.022), ...choir([A(0), A(4), A(7), A(14)], 5, 0.04, { attack: 1.5 })], 0.7);
        }
    },

    /** the clock: gears and a ratchet, a tick that gets less and less patient, a race round the dial and twelve strokes */
    clockwork(e, c) {
        const tock = (i: number, v: number): void => e.fx([...hit(MAT.wood, i % 2 ? 700 : 940, v), ...tick(i % 2 ? 2200 : 3000, v * 0.5), { f: i % 2 ? 98 : 131, dur: 0.07, vol: v * 0.5, attack: 0.002, detail: true }], 0.25);
        if (c === 'clock') {
            e.fx([...boom(0.3, 0.08), ...hit(MAT.metal, 196, 0.07, { ring: 5 }), ...[0, 1, 2, 3, 4, 5, 6].flatMap((i) => tick(2400 + i * 120, 0.03, { delay: 0.3 + i * 0.07, dur: 0.01, q: 3, detail: i > 3 })), ...creak(90, 1.2, 0.04, { rate: 14, rise: 1.1, res: 600 })], 0.4);
            e.bed('gears', { type: 'sawtooth', freq: 65.4, filter: { type: 'lowpass', freq: 240, q: 1.5 }, gain: 0.016 });
        } else if (c === 'tick') {
            // slowly losing patience
            e.chain('tick', (i) => Math.max(300, 520 - i * 9), (i) => tock(i, 0.04 + Math.min(0.02, i * 0.001)));
        } else if (c === 'race') {
            e.fx([...creak(120, 1.6, 0.04, { rate: 22, rise: 2.4, res: 900 }), swell(400, 3600, 1.8, 0.05)], 0.3);
            e.bed('whirr', { type: 'sawtooth', freq: 110, filter: { type: 'lowpass', freq: 900, q: 2 }, gain: 0.012 });
            let f = 110;
            e.chain('tick', (i) => Math.max(45, 280 * Math.pow(0.9, i)), (i) => { tock(i, 0.045); f *= 1.045; e.bedSet('whirr', { freq: Math.min(1400, f), filterFreq: Math.min(5000, f * 6), gain: Math.min(0.03, 0.012 + i * 0.0006) }); });
        } else if (c === 'strike') {
            e.unchain('tick'); e.bedOff('whirr'); e.duck(3);
            const gap = Math.max(160, Math.min(900, (e.ms * (1 - e.at) - 400) / 12));
            e.chain('toll', (i) => (i < 11 ? gap : 0), (i) => {
                const lastOne = i === 11, v = 0.07 + i * 0.004;
                e.fx([...bell(A(0), lastOne ? 5 : 2.6, v, { ratio: 2.76, index: 2.2 }), { f: A(-12), dur: lastOne ? 4 : 2, vol: v * 0.6, attack: 0.004 }, ...hit(MAT.metal, A(12), v * 0.5, { ring: 4, detail: true }),
                    ...(lastOne ? [...boom(0.6, 0.12), ...choir([A(0), A(4), A(7), A(12)], 3, 0.05), ...crash(2, 0.04)] : [])], 0.65, 'rng.toll');
            });
        }
    },

    /** the night sky: quiet, a harp, a melody as the stars are joined up (the hits), and all of them bursting at once */
    constellation(e, c) {
        if (c === 'night') {
            e.fx([tape(392, 98, 2.2, 0.03), nz('pink', 'lowpass', 6000, 350, 2.2, 0.035), ...choir([A(-12), A(-5), A(2)], 4, 0.04, { attack: 1.5, vowel: 700 })], 0.6);
            e.bed('night', { type: 'sine', freq: 110, gain: 0.016 }); e.bed('air', { type: 'noise', filter: { type: 'bandpass', freq: 5200, q: 3 }, gain: 0.003 });
        } else if (c === 'draw') {
            e.fx([...run([A(12), A(14), A(16), A(19), A(21), A(24), A(26), A(28), A(31)], 0.07, 1.4, 0.028, { wide: 0.8 }), ...choir([A(0), A(7), A(14)], 6, 0.04, { attack: 2 })], 0.7);
            // the lines being drawn between them
            e.chain('lines', () => rnd(900, 1500), (i) => e.fx([{ f: penta(i % 7, 24), f2: penta((i + 2) % 7, 24), glide: 0.35, dur: 0.6, vol: 0.014, attack: 0.1, pan: rnd(-0.8, 0.8) }], 0.6));
        } else if (c === 'burst') {
            e.unchain('lines'); e.duck(1.5);
            e.fx([...boom(0.45, 0.1), ...crash(2.4, 0.045), ...sparkle(16, 0.9, 0.035, { from: 24 }), ...choir([A(0), A(4), A(7), A(12)], 4, 0.06, { attack: 0.3 }), ...shimmer(A(36), 4, 4, 0.03, 0.2)], 0.75);
        }
    },

    /** the red tide: a low brass clash that won't resolve, a gong for the moon, and surf that sounds too heavy */
    bloodtide(e, c) {
        if (c === 'redsky') {
            e.fx([...brass(55, 3.5, 0.07, { open: 3 }), ...brass(58.3, 3.5, 0.05, { open: 3 }), ...brass(82.4, 3.5, 0.04, { open: 4 }), ...timpani(49, 0.1), nz('brown', 'lowpass', 300, 900, 3, 0.06, { attack: 1.5 })], 0.5);
            e.bed('drone', { type: 'sawtooth', freq: 49, filter: { type: 'lowpass', freq: 190, q: 1.2 }, gain: 0.03 }); e.bed('beat', { type: 'sawtooth', freq: 51.6, filter: { type: 'lowpass', freq: 190, q: 1.2 }, gain: 0.018 });
        } else if (c === 'moon') {
            e.duck(1.5);
            e.fx([...bell(A(-14), 6, 0.1, { ratio: 1.4, index: 3.4 }), { f: 49, dur: 5, vol: 0.07, attack: 0.02 }, ...choir([A(-2), A(1), A(5), A(10)], 6, 0.055, { attack: 2, vowel: 620 })], 0.75);
        } else if (c === 'waves') {
            e.bed('sea', { type: 'noise', filter: { type: 'lowpass', freq: 420, q: 0.7 }, gain: 0.03 });
            e.chain('surf', () => rnd(2000, 2700), (i) => { e.fx([nz('pink', 'bandpass', 180, 1100, 2, 0.07, { attack: 1.3, pan: i % 2 ? 0.6 : -0.6 }), nz('brown', 'lowpass', 600, 120, 1.6, 0.06, { delay: 1.5, attack: 0.1 }), nz('crackle', 'highpass', 2400, 0, 1.2, 0.02, { delay: 1.6, attack: 0.2, detail: true })], 0.4); e.bedSet('sea', { filterFreq: i % 2 ? 520 : 340 }); });
        } else if (c === 'end') e.fx([...brass(55, 2.5, 0.04, { open: 2.5 }), ...brass(82.4, 2.5, 0.03, { open: 2.5 })], 0.6);
    },

    // ---- celestial ----

    /** the first flower: a seed popping, wood creaking as it climbs a scale, a full bloom, then petals and flutes on the wind */
    genesis(e, c) {
        if (c === 'sprout') {
            e.fx([...bubble(330, 0.06, { rise: 2.2, dur: 0.09 }), ...breathy(A(12), 0.5, 0.04, { delay: 0.1 }), ...breathy(A(19), 0.9, 0.04, { delay: 0.5 }), ...thump(80, 0.06, { dur: 0.2 })], 0.5);
            e.bed('earth', { type: 'triangle', freq: 110, gain: 0.012 });
        } else if (c === 'grow') {
            e.bed('fifth', { type: 'triangle', freq: 165, gain: 0.007 });
            const beats = Math.max(4, Math.floor(e.ms * 0.28 / 800));
            e.chain('grow', (i) => (i < beats ? 800 : 0), (i) => {
                const u = i / beats;
                e.fx([...creak(70 + u * 90, 0.7, 0.035 + u * 0.02, { rate: 16 + u * 10, rise: 1.3, res: 500 + u * 700 }), ...breathy(penta(i, 12), 0.6, 0.022 + u * 0.012, { delay: 0.1 }), nz('crackle', 'bandpass', 2400, 0, 0.6, 0.02, { attack: 0.1, detail: true })], 0.45);
                e.bedSet('earth', { gain: 0.012 + u * 0.014 }); e.bedSet('fifth', { gain: 0.007 + u * 0.01 });
            });
        } else if (c === 'bloom') {
            e.unchain('grow'); e.duck(2.5);
            e.fx([...boom(0.4, 0.09), nz('pink', 'bandpass', 400, 3200, 1.6, 0.07, { attack: 0.5 }), ...choir([A(0), A(4), A(7), A(12), A(16)], 6, 0.08, { attack: 0.6, vowel: 1000 }),
                ...run([A(0), A(4), A(7), A(12), A(16), A(19), A(24), A(28), A(31), A(36)], 0.055, 1.3, 0.032, { wide: 1 }), ...bell(A(24), 4, 0.045, { ratio: 3.5, index: 1.2, delay: 0.55 }), ...shimmer(A(24), 5, 5, 0.035, 0.5)], 0.8);
        } else if (c === 'petals') {
            e.bed('breeze', { type: 'noise', filter: { type: 'bandpass', freq: 1200, q: 1.4 }, gain: 0.012 });
            e.chain('flutes', () => rnd(1500, 2400), (i) => { const k = Math.floor(rnd(0, 6)); e.fx([...breathy(penta(k, 24), 0.3, 0.022), ...breathy(penta(k + 1, 24), 0.3, 0.022, { delay: 0.2 }), ...breathy(penta(k + 3, 24), 0.9, 0.025, { delay: 0.4 })], 0.6); e.bedSet('breeze', { filterFreq: i % 2 ? 1700 : 1000 }); });
        }
    },

    /** space: the air leaves, a drone too low to be a sound, and each planet singing its own note as it wheels past */
    cosmic(e, c) {
        if (c === 'space') {
            e.fx([nz('pink', 'lowpass', 9000, 120, 2.2, 0.07), tape(330, 41, 2.2, 0.04), { f: 55, dur: 4, vol: 0.07, attack: 1.5 }], 0.6);
            e.bed('deep', { type: 'sine', freq: 55, gain: 0.035 }); e.bed('deep2', { type: 'sine', freq: 55.5, gain: 0.025 }); e.bed('fifth', { type: 'sine', freq: 82.5, gain: 0.014 });
        } else if (c === 'planets') {
            e.duck(2);
            // the music of the spheres: pure tones, each swelling at its own pace
            e.fx([A(0), A(7), A(12), A(16), A(23), A(26)].map((f, i): Layer => ({ f, dur: 9, vol: 0.024, attack: 2 + i * 0.4, hold: 6, trem: { rate: 0.35 + i * 0.17, depth: 0.7 }, pan: (i % 2 ? 1 : -1) * (0.3 + i * 0.12), detail: i > 3 })), 0.8);
            e.chain('pass', () => rnd(2600, 3600), (i) => e.fx([nz('pink', 'bandpass', 150, 700, 2.6, 0.05, { attack: 1.4, pan: i % 2 ? 0.9 : -0.9 }), { f: [A(12), A(19), A(16), A(24), A(23)][i % 5]!, dur: 3.5, vol: 0.022, attack: 1.2, trem: { rate: 0.8, depth: 0.6 }, pan: i % 2 ? -0.7 : 0.7 }, ...nice(sparkle(3, 2, 0.014))], 0.8));
        } else if (c === 'fade') {
            e.unchain('pass');
            e.fx([...choir([A(0), A(7), A(12), A(16)], 4.5, 0.045, { attack: 1.5 }), ...nice(sparkle(6, 3, 0.016))], 0.8);
        }
    },

    /** the eye: the town's sound breaking up, something vast opening overhead, a stare you can hear as a pulse, and it shutting */
    paradox(e, c) {
        if (c === 'glitch') {
            e.fx([...glitch(0.05, 8), ...glitch(0.04, 6, 0.45), tape(440, 60, 0.9, 0.04, 0.2)], 0.2);
            e.bed('wrong', { type: 'square', freq: 110, filter: { type: 'lowpass', freq: 500, q: 1.2 }, gain: 0.012 }); e.bed('wrong2', { type: 'square', freq: 116.5, filter: { type: 'lowpass', freq: 500, q: 1.2 }, gain: 0.01 });
            e.chain('stutter', () => rnd(350, 900), () => { e.bedSet('wrong', { filterFreq: pick([200, 500, 1200]) }); if (R() < 0.5) e.fx(glitch(0.02, 2), 0.1); });
        } else if (c === 'open') {
            e.duck(2);
            e.fx([...boom(0.6, 0.13), ...roar(46, 3, 0.06), swell(200, 2400, 1.4, 0.06), ...[A(36), A(37), A(42), A(43)].map((f, i): Layer => ({ f, dur: 5, vol: 0.012, attack: 1.2, trem: { rate: 6 + i, depth: 0.6 }, pan: i % 2 ? 0.8 : -0.8 })), ...choir([A(-12), A(-6), A(1)], 5, 0.05, { attack: 1.2, vowel: 600 })], 0.7);
            e.bed('void', { type: 'sine', freq: 46.2, gain: 0.04 });
        } else if (c === 'stare') {
            e.bedSet('wrong', { gain: 0.016 }); e.bed('tritone', { type: 'sine', freq: 155.6, gain: 0.012 });
            // being looked at
            e.chain('pulse', (i) => Math.max(650, 1150 - i * 60), (i) => e.fx([{ f: 52, f2: 38, dur: 0.3, vol: 0.09 + Math.min(0.04, i * 0.006), attack: 0.005 }, nz('brown', 'lowpass', 240, 0, 0.16, 0.05), { f: 60, f2: 42, dur: 0.3, vol: 0.06, attack: 0.005, delay: 0.19 }], 0.2));
        } else if (c === 'close') {
            e.unchain('pulse'); e.unchain('stutter');
            e.fx([swell(2400, 200, 1.1, 0.07), tape(220, 40, 1.1, 0.05), ...late(boom(0.5, 0.12), 1.1), ...glitch(0.03, 4, 1.3)], 0.5);
            e.after(1100, () => { e.bedOff('void'); e.bedOff('tritone'); e.bedSet('wrong', { gain: 0.005 }); e.bedSet('wrong2', { gain: 0.004 }); });
        }
    },

    // ---- divine ----

    /** the hourglass: sand, a tick, then time stopping like a tape (and a held breath of glass), the great turn, and the lurch back */
    lastwobble(e, c) {
        if (c === 'hourglass') {
            e.fx([...[A(12), A(19), A(24), A(28)].flatMap((f, i) => hit(MAT.glass, f, 0.04, { delay: i * 0.09, ring: 4, pan: (i - 1.5) * 0.4 })), ...choir([A(0), A(7), A(12)], 4, 0.04, { attack: 1.2 })], 0.7);
            e.bed('sand', { type: 'noise', filter: { type: 'bandpass', freq: 6200, q: 1.5 }, gain: 0.006 });
            e.chain('tick', (i) => 700 + i * 45, (i) => e.fx([...tick(i % 2 ? 2000 : 2700, 0.035, { dur: 0.012 }), { f: i % 2 ? 196 : 262, dur: 0.06, vol: 0.02, attack: 0.002 }], 0.4));
        } else if (c === 'freeze') {
            // everything winds down and stops
            e.unchain('tick'); e.duck(4);
            e.fx([tape(440, 27, 1.5, 0.07), tape(660, 34, 1.4, 0.04), nz('pink', 'lowpass', 8000, 90, 1.5, 0.06), { f: 60, f2: 30, dur: 1.2, vol: 0.1, delay: 1.3 }], 0.3);
            e.bedOff('sand');
            e.after(1500, () => { e.bed('still', { type: 'sine', freq: 1975.5, gain: 0.004 }); e.bed('still2', { type: 'sine', freq: 2962, gain: 0.0018 }); });
            e.chain('held', () => rnd(2200, 3200), (i) => e.fx([ping(pick([A(36), A(43), A(47)]), 2.5, 0.012, { attack: 1.8, pan: i % 2 ? 0.8 : -0.8 })], 0.9), 2600);
        } else if (c === 'turn') {
            e.unchain('held');
            const d = Math.max(0.8, Math.min(2.5, e.ms * 0.06 / 1000));
            e.fx([...creak(48, d, 0.07, { rate: 11, rise: 1.9, res: 420 }), swell(120, 1800, d, 0.09), { f: 41, f2: 82, dur: d, vol: 0.08, attack: d * 0.7 }, ...hit(MAT.glass, 392, 0.05, { ring: 5 })], 0.5);
        } else if (c === 'release') {
            // ...and the world lurches on
            e.duck(2.5);
            e.bedOff('still'); e.bedOff('still2');
            e.fx([tape(30, 440, 0.45, 0.06), ...boom(0.75, 0.17, { delay: 0.1 }), ...organ([A(-12), A(0), A(4), A(7)], 4.5, 0.07, { delay: 0.3 }), ...choir([A(0), A(4), A(7), A(12)], 4.5, 0.07, { delay: 0.3, attack: 0.3 }), ...crash(2.4, 0.045, 0.3),
                ...nice(run([A(12), A(16), A(19), A(24), A(28), A(31), A(36)], 0.06, 1.2, 0.028, { delay: 0.35, wide: 1 }))], 0.8);
            e.bed('sand', { type: 'noise', filter: { type: 'bandpass', freq: 6200, q: 1.5 }, gain: 0.008 });
            e.chain('tick', () => 420, (i) => e.fx([...tick(i % 2 ? 2000 : 2700, 0.03, { dur: 0.012 }), { f: i % 2 ? 196 : 262, dur: 0.06, vol: 0.016, attack: 0.002 }], 0.4), 700);
        }
    },

    /** the calmest sea: the clouds drawing back on a breath, a choir and an organ as the wings open, a bell for every pillar of light */
    halcyon(e, c) {
        if (c === 'part') {
            e.fx([nz('pink', 'bandpass', 300, 3600, 3, 0.07, { attack: 1.8 }), ...choir([A(0), A(7), A(12)], 5, 0.05, { attack: 2, vowel: 950 }), ...nice(shimmer(A(24), 4, 5, 0.025, 1))], 0.8);
            e.bed('a', { type: 'sine', freq: A(0), gain: 0.012 }); e.bed('e', { type: 'sine', freq: A(7) * 1.002, gain: 0.009 }); e.bed('air', { type: 'noise', filter: { type: 'bandpass', freq: 3800, q: 2 }, gain: 0.004 });
        } else if (c === 'wings') {
            e.duck(3.5);
            e.fx([...boom(0.5, 0.11), ...organ([A(-12), A(-5), A(0), A(4), A(7)], 6.5, 0.085), ...choir([A(0), A(4), A(7), A(12), A(16)], 7, 0.085, { attack: 0.9, vowel: 1050 }),
                ...run([A(0), A(4), A(7), A(12), A(16), A(19), A(24), A(28), A(31), A(36), A(40)], 0.05, 1.4, 0.03, { wide: 1 }), ...crash(3, 0.035), ...shimmer(A(36), 5, 6, 0.035, 0.6)], 0.9);
            e.bed('cs', { type: 'sine', freq: A(16), gain: 0.007 });
        } else if (c === 'pillars') {
            e.duck(2);
            e.fx([...bell(A(0), 5, 0.07, { ratio: 2.76, index: 2 }), ...bell(A(12), 5, 0.05, { ratio: 2.76, index: 1.8, delay: 0.06 }), ...bell(A(19), 4.5, 0.04, { ratio: 2.76, index: 1.6, delay: 0.12 }), nz('pink', 'bandpass', 5000, 900, 1.2, 0.05, { attack: 0.05 }), ...choir([A(5), A(9), A(12), A(17)], 4, 0.06, { attack: 0.5 })], 0.9);
            // the choir walks home and back while the light stands: IV, I, V, I
            e.chain('hymn', () => 3400, (i) => e.fx(choir([[A(0), A(4), A(7), A(12)], [A(-5), A(2), A(7), A(11)], [A(0), A(4), A(7), A(16)], [A(5), A(9), A(12), A(17)]][i % 4]!, 4.2, 0.05, { attack: 1.1, vowel: 1000 }), 0.9), 3200);
        } else if (c === 'fade') {
            e.unchain('hymn');
            // Amen
            e.fx([...choir([A(5), A(9), A(12)], 2.2, 0.05, { attack: 0.6 }), ...organ([A(-7), A(5), A(9)], 2.2, 0.04), ...choir([A(0), A(4), A(7), A(12)], 4.5, 0.055, { delay: 2, attack: 0.8 }), ...organ([A(-12), A(0), A(4)], 4.5, 0.045, { delay: 2 }), ...nice(bell(A(24), 4, 0.03, { delay: 2 }))], 0.9);
        }
    },

    // ---- impossible ----

    /** every event at once: a note that never stops climbing under meteors, thunder, flutes and a full choir, and then white */
    everything(e, c) {
        if (c === 'start') e.bed('rumble', { type: 'noise', filter: { type: 'lowpass', freq: 140, q: 0.8 }, gain: 0.04 });
        else if (c === 'begin') {
            e.duck(2);
            e.fx([...boom(0.7, 0.15), ...brass(55, 2.6, 0.06), ...brass(A(0), 2.6, 0.045), ...brass(A(6), 2.6, 0.04), ...brass(A(13), 2.4, 0.035), ...choir([A(0), A(6), A(13)], 3, 0.05, { attack: 0.3 }), ...glitch(0.04, 5, 0.1), ...crash(2, 0.04)], 0.6);
            e.bed('climb', { type: 'sawtooth', freq: 55, filter: { type: 'lowpass', freq: 300, q: 2 }, gain: 0.014 }); e.bed('climb2', { type: 'sawtooth', freq: 82.6, filter: { type: 'lowpass', freq: 300, q: 2 }, gain: 0.008 });
            // the climb: all the way to the flash
            e.chain('climb', () => 300, () => { const u = clamp01((e.at - 0.03) / 0.83), f = 55 * Math.pow(2, u * 3); e.bedSet('climb', { freq: f, filterFreq: 300 + u * u * 3600, gain: 0.014 + u * 0.022 }); e.bedSet('climb2', { freq: f * 1.502, filterFreq: 300 + u * u * 3000, gain: 0.008 + u * 0.014 }); e.bedSet('rumble', { gain: 0.04 + u * 0.05, filterFreq: 140 + u * 260 }); });
        } else if (c === 'meteors') {
            e.fx([nz('pink', 'bandpass', 180, 1900, 2.2, 0.11, { attack: 1 }), ...brass(82.4, 2, 0.06), ...brass(123.5, 2, 0.045), ...timpani(55, 0.12), ...crackle(1500, 2, 0.05, { swell: 0.3 })], 0.5);
            e.bed('fire', { type: 'noise', filter: { type: 'bandpass', freq: 500, q: 0.6 }, gain: 0.025 });
        } else if (c === 'lightning') {
            e.duck(1.5);
            e.fx([...thunder(1, 0.16), ...zap(0.06), ...zap(0.05, 0.12), ...zap(0.04, 0.3), ...late(thunder(0.6, 0.09), 0.7, 0.6)], 0.6);
        } else if (c === 'petals') {
            e.fx([...choir([A(5), A(9), A(12), A(17)], 5, 0.07, { attack: 0.8, vowel: 1000 }), ...run([A(5), A(9), A(12), A(17), A(21), A(24), A(29), A(33)], 0.06, 1.2, 0.03, { wide: 1 }), ...breathy(A(29), 0.4, 0.03, { delay: 0.5 }), ...breathy(A(33), 1, 0.03, { delay: 0.8 })], 0.8);
            e.bed('breeze', { type: 'noise', filter: { type: 'bandpass', freq: 1400, q: 1.4 }, gain: 0.012 });
        } else if (c === 'rainbow') {
            e.duck(3);
            e.fx([...boom(0.6, 0.12), ...organ([A(-12), A(0), A(4), A(7)], 5.5, 0.08), ...choir([A(0), A(4), A(7), A(12), A(16)], 6, 0.085, { attack: 0.6, vowel: 1050 }),
                ...run([A(0), A(2), A(4), A(7), A(9), A(12), A(14), A(16), A(19), A(21), A(24), A(26), A(28), A(31), A(33), A(36)], 0.05, 1, 0.03, { wide: 1 }), ...shimmer(A(36), 5, 5, 0.035, 0.5), ...crash(2.6, 0.04)], 0.9);
        } else if (c === 'flash') {
            // the climb gets where it was going
            e.unchain('climb'); e.bedOff(); e.duck(4.5);
            e.fx([...detonation(0.3), nz('white', 'highpass', 2500, 0, 4.2, 0.08, { attack: 0.004 }), ...choir([A(12), A(16), A(19), A(24)], 4.4, 0.08, { attack: 0.2, vowel: 1300 }), ...organ([A(-12), A(0), A(4)], 4.4, 0.06).filter((l) => !l.detail), ...nice(shimmer(A(36), 4, 4.4, 0.04))], 1);
            e.after(700, () => e.bed('after', { type: 'noise', filter: { type: 'lowpass', freq: 160, q: 0.8 }, gain: 0.05 }));
        }
    },

    /** the black hole: a drone that keeps sinking, breaths drawn in closer and closer together, everything dragged up into silence, and the bang */
    zeropoint(e, c) {
        if (c === 'open') {
            e.duck(2);
            e.fx([{ f: 420, f2: 30, dur: 0.9, vol: 0.09, wave: 'horn', attack: 0.004, filter: { type: 'lowpass', f: 2600, to: 110, q: 1 } }, swell(3000, 200, 0.9, 0.08), ...late(boom(0.6, 0.14), 0.85), ...choir([A(-12), A(-11), A(-5)], 5, 0.04, { delay: 0.9, attack: 1.5, vowel: 560 })], 0.6);
            e.bed('drone', { type: 'sine', freq: 62, gain: 0.03 }); e.bed('grind', { type: 'sawtooth', freq: 124, filter: { type: 'lowpass', freq: 230, q: 1.6 }, gain: 0.012 }); e.bed('wind', { type: 'noise', filter: { type: 'bandpass', freq: 320, q: 1.2 }, gain: 0.008 });
        } else if (c === 'pull') {
            const t1 = e.at, u = (): number => clamp01((e.at - t1) / Math.max(0.05, 0.7 - t1));
            // the drone sinks the whole way down
            e.chain('sink', () => 350, () => { const k = u(), f = 62 * Math.pow(2, -1.15 * k); e.bedSet('drone', { freq: f, gain: 0.03 + k * 0.05 }); e.bedSet('grind', { freq: f * 2, filterFreq: 230 - k * 110, gain: 0.012 + k * 0.022 }); e.bedSet('wind', { gain: 0.008 + k * 0.03, filterFreq: 320 + k * 500 }); });
            // and it breathes in, sooner every time
            e.chain('suck', () => 2300 - u() * 1500, (i) => { const k = u(), d = 1.5 - k * 0.6; e.fx([swell(2600, 170, d, 0.05 + k * 0.06, { pan: i % 2 ? 0.7 : -0.7 }), { f: 330, f2: 48, dur: d, vol: 0.02 + k * 0.03, attack: d * 0.8 }, ...nice([ping(pick([A(36), A(37), A(43)]), d, 0.01, { f2: A(12), attack: 0.01 })])], 0.4); }, 600);
        } else if (c === 'collapse') {
            // everything goes up the drain: faster, higher, thinner, gone
            e.unchain('sink'); e.unchain('suck'); e.duck(6);
            const d = Math.max(0.7, Math.min(1.6, e.ms * 0.04 / 1000));
            e.fx([swell(200, 7000, d, 0.14), { f: 55, f2: 2200, dur: d, vol: 0.06, wave: 'horn', attack: d * 0.75, filter: { type: 'lowpass', f: 500, to: 9000, q: 1 } }, ...run([A(12), A(19), A(24), A(31), A(36), A(43), A(48)], d / 9, 0.3, 0.025, { delay: d * 0.2, wide: 1 })], 0.2);
            e.after(d * 820, () => { e.bedOff(); e.bed('ring', { type: 'sine', freq: 3150, gain: 0.003 }); });
        } else if (c === 'bang') {
            e.bedOff(); e.duck(6);
            e.fx([...detonation(0.34), ...brass(55, 4, 0.05, { delay: 0.2, open: 4 }), ...brass(A(-5), 4, 0.04, { delay: 0.2, open: 4 }), ...choir([A(-12), A(-5), A(0), A(7)], 6, 0.07, { delay: 0.3, attack: 0.6, vowel: 700 }), ...nice(sparkle(10, 3, 0.022, { delay: 0.4 }))], 1);
            // what's left rolls round the town until the end
            e.after(500, () => { e.bed('after', { type: 'noise', filter: { type: 'lowpass', freq: 190, q: 0.8 }, gain: 0.07 }); e.bed('aftersub', { type: 'sine', freq: 36, gain: 0.04 }); });
            e.chain('settle', (i) => (i < 12 ? 500 : 0), (i) => { e.bedSet('after', { gain: 0.07 * Math.pow(0.82, i), filterFreq: 190 - i * 8 }); e.bedSet('aftersub', { gain: 0.04 * Math.pow(0.8, i) }); }, 1200);
        }
    },

    /** the Wobbleverse: the deepest drone there is, a galaxy turning on four slow chords, stars tearing past, and all of it falling into one point */
    wobbleverse(e, c) {
        if (c === 'space') {
            e.duck(2);
            e.fx([nz('pink', 'lowpass', 9000, 110, 2.4, 0.08), tape(330, 36, 2.4, 0.05), ...boom(0.5, 0.1, { delay: 0.3 })], 0.7);
            e.bed('deep', { type: 'sine', freq: 41.2, gain: 0.045 }); e.bed('deep5', { type: 'sine', freq: 61.9, gain: 0.03 }); e.bed('dust', { type: 'noise', filter: { type: 'bandpass', freq: 2400, q: 3 }, gain: 0.004 });
        } else if (c === 'galaxy') {
            const chords = [[A(0), A(4), A(7), A(11)], [A(-3), A(0), A(4), A(11)], [A(-7), A(-3), A(0), A(4)], [A(-5), A(-1), A(2), A(9)]];
            e.chain('turn', () => 3200, (i) => e.fx([...choir(chords[i % 4]!, 4.2, 0.07, { attack: 1.2, vowel: 950 }), ...organ([chords[i % 4]![0]! / 2, chords[i % 4]![0]!], 4, 0.035).filter((l) => !l.detail), ...run(chords[i % 4]!.map((f) => f * 4), 0.16, 1.6, 0.02, { delay: 0.5, wide: 0.9 }), ...nice(sparkle(4, 3, 0.014))], 0.9));
        } else if (c === 'warp') {
            e.unchain('turn'); e.duck(2);
            e.fx([swell(200, 4200, 1.2, 0.09), ...boom(0.5, 0.11, { delay: 1 })], 0.5);
            e.bed('warp', { type: 'sawtooth', freq: 82, filter: { type: 'lowpass', freq: 500, q: 2.5 }, gain: 0.014 });
            const t1 = e.at;
            // stars going past, faster and faster, and the engine note climbing with them
            e.chain('stars', () => { const u = clamp01((e.at - t1) / 0.25); return 190 - u * 110; }, (i) => {
                const u = clamp01((e.at - t1) / 0.25), f = rnd(2500, 6000);
                e.fx([nz('pink', 'bandpass', f, f * 0.35, 0.22, 0.03 + u * 0.02, { attack: 0.06, pan: i % 2 ? rnd(0.5, 1) : rnd(-1, -0.5) }), ...(i % 3 ? [] : [ping(f * 0.5, 0.3, 0.012, { f2: f * 0.2, pan: rnd(-1, 1), detail: true })])], 0.3);
                if (!(i % 3)) e.bedSet('warp', { freq: 82 * Math.pow(2, u * 2.2), filterFreq: 500 + u * 3500, gain: 0.014 + u * 0.02 });
            });
        } else if (c === 'fall') {
            // down it all goes, and it lands on you
            e.unchain('stars'); e.bedOff('warp'); e.duck(5);
            const d = Math.max(1.2, Math.min(2.6, e.ms * (1 - e.at) / 1000 * 0.42));
            e.fx([...run([A(48), A(43), A(40), A(36), A(31), A(28), A(24), A(19), A(16), A(12), A(7), A(4), A(0)], d / 15, 1, 0.032, { wide: 1 }), swell(5000, 150, d, 0.11), tape(880, 41, d, 0.05), { f: 30, f2: 62, dur: d, vol: 0.09, attack: d * 0.8 }], 0.6);
            e.after(d * 1000, () => {
                e.bedOff('dust');
                e.fx([...detonation(0.3), ...choir([A(0), A(4), A(7), A(12), A(16)], 4.2, 0.08, { delay: 0.25, attack: 0.5, vowel: 1050 }), ...organ([A(-12), A(0), A(4)], 4, 0.06, { delay: 0.25 }).filter((l) => !l.detail), ...nice(run([A(12), A(16), A(19), A(24), A(28), A(31), A(36)], 0.07, 1.4, 0.028, { delay: 0.4, wide: 1 }))], 1);
            });
        }
    },

    /** the Tear: the sky ripping like cloth and like a speaker cone, noise pouring through in the wrong notes, and a zip shut */
    tear(e, c) {
        const rip = (up: boolean, d: number, v: number): Layer[] => [
            { f: up ? 900 : 80, f2: up ? 80 : 900, dur: d, vol: v, wave: 'sawtooth', attack: 0.01, hold: d * 0.8, fm: { ratio: 0.51, index: 9, end: 0.6 }, trem: { rate: 41, depth: 0.9 }, filter: { type: 'bandpass', f: up ? 3000 : 500, to: up ? 500 : 3000, q: 0.8 } },
            nz('grit', 'bandpass', up ? 5000 : 600, up ? 600 : 5000, d, v * 0.9, { attack: 0.01, trem: { rate: 33, depth: 0.8 } }),
            nz('white', 'highpass', 2500, 0, d * 0.9, v * 0.5, { attack: d * 0.5, trem: { rate: 57, depth: 1 }, detail: true }),
        ];
        if (c === 'rip') {
            e.duck(2.5);
            e.fx([...rip(false, 1.5, 0.12), ...boom(0.7, 0.15, { delay: 1.3 }), ...iceCrack(0.08, 0), ...iceCrack(0.07, 0.4, -0.6), ...iceCrack(0.07, 0.8, 0.6), ...glitch(0.05, 6, 1.4)], 0.5);
            e.bed('buzz', { type: 'square', freq: 46.2, filter: { type: 'lowpass', freq: 700, q: 2 }, gain: 0.02 }); e.bed('static', { type: 'noise', filter: { type: 'bandpass', freq: 2400, q: 1.8 }, gain: 0.008 });
            e.chain('flicker', () => rnd(90, 380), (i) => { e.bedSet('static', { gain: i % 2 ? 0.014 : 0.002, filterFreq: pick([900, 2400, 4800, 7000]) }); if (!(i % 4)) e.bedSet('buzz', { freq: pick([46.2, 46.2, 49, 55, 43.6]), filterFreq: pick([400, 700, 1400]) }); });
        } else if (c === 'pour') {
            e.fx([nz('pink', 'bandpass', 6000, 300, 2.2, 0.09, { attack: 0.3 }), ...choir([A(0), A(6), A(11), A(17)], 5, 0.06, { attack: 1, vowel: 1200 }), ...shimmer(A(30), 5, 5, 0.035)], 0.7);
            e.bedSet('buzz', { gain: 0.028 });
            // what comes through: every colour as a note, none of them in tune with the last, and the picture skipping
            e.chain('spill', () => (R() < 0.15 ? rnd(300, 500) : rnd(80, 150)), (i) => {
                const f = 220 * Math.pow(2, Math.floor(rnd(0, 26)) / 6);
                e.fx([{ f, dur: 0.11, vol: 0.026, wave: 'pulse', attack: 0.001, hold: 0.07, pan: rnd(-1, 1) }, ...(i % 5 ? [] : nice(glitch(0.025, 2))), ...(i % 9 ? [] : [ping(f * 4, 0.8, 0.014, { pan: rnd(-1, 1) })])], 0.3);
            });
        } else if (c === 'seal') {
            e.unchain('spill'); e.unchain('flicker'); e.duck(2);
            e.fx([...rip(true, 0.9, 0.1), { f: 110, f2: 2600, dur: 0.9, vol: 0.05, wave: 'pulse', attack: 0.7 }, ...late(boom(0.7, 0.16), 0.9), ...late(hit(MAT.metal, 196, 0.07, { ring: 5 }), 0.9), ...glitch(0.03, 3, 1.3), ...glitch(0.02, 2, 2.1), ...glitch(0.012, 2, 3.2)], 0.6);
            e.after(900, () => e.bedOff());
        }
    },
};

/** start the lobby event sound for an aura id (one with eventPlan(id)); returns null if no event */
export function startEventSfx(s: Sound, auraId: string, w: Where, mine: boolean): EventSfx | null {
    const a = AURA.get(auraId), plan = eventPlan(auraId);
    if (!a || !plan) return null;
    return new EventRun(s, auraId, a.tier, w, mine, plan.ms);
}

/** the ids with a sound world of their own (for the tests) */
export const EVENT_SFX_IDS: readonly string[] = Object.keys(WORLDS);
