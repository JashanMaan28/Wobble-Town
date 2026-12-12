// Your feet in the town: footsteps, sprinting, landings and the push-off of a jump, one recipe per ground.
//
// These are raw layers (audio-kit.ts) played through Sound.layers(), not tone() and noise(): the town scene voices
// tone() as wooden mallets and kalimba tines, which turned every footstep into a little pitched bleep. A real step
// has no pitch. It's the sole meeting the ground (a short burst of noise, filtered by what the shoe and the ground
// are made of), the weight settling into it (a dark, unpitched thud) and whatever the ground does back: grass blades
// brushing and springing up, grit and pebbles skittering, sand grains crunching, water slapping and dripping, a
// plank's hollow under the boards, a metal roof ringing. A walking step is two contacts, the heel and then the ball
// of the foot rolling down; a sprint lands on the forefoot, quicker and harder. Every step is made fresh: levels,
// filters, timing and which details turn up all wander a little, so a walk never sounds like a loop.
//
// Plain data, so the tests can render and measure them (audio-render.ts) without an AudioContext.
//
// Levels: these sit well under everything else, on purpose. A-weighted (loudest 10 ms) at the default volume, a
// walking step is about -63 dB, a sprint 2 to 3 dB above, a soft landing about the same as a step and a hard one
// about 6 dB more, while the town's button click is about -45 and the surf on the shore about -45 steady. The
// per-surface trims in STEP_TRIM were set by measuring each ground with audio-render, so grass, road, sand and
// wood all read as about as loud as each other (carpet a touch softer, metal a touch brighter); the tests hold them
// there, and the same levels were checked through the real WebAudio graph in Edge.

import { MAT, between, hit, type Layer, type NoiseColor, type FilterKind, type Rand } from '../../engine/audio-kit';
import type { Surface } from './places';

/** a burst of coloured noise through a filter (optionally sweeping to `to`) */
function nz(color: NoiseColor, type: FilterKind, f: number, dur: number, vol: number, o: { q?: number; to?: number; attack?: number; hold?: number; delay?: number; trem?: Layer['trem']; detail?: boolean } = {}): Layer {
    const l: Layer = { noise: color, dur, vol, filter: { type, f, q: o.q ?? 0.7, to: o.to } };
    if (o.attack !== undefined) l.attack = o.attack;
    if (o.hold !== undefined) l.hold = o.hold;
    if (o.delay) l.delay = o.delay;
    if (o.trem) l.trem = o.trem;
    if (o.detail) l.detail = true;
    return l;
}

/** how one contact is struck: `w` its weight (1 = a heel at a walk), `g` the weight its grains get, `b` brightness, `d` how long it lasts */
interface Strike { w: number; g: number; b: number; d: number; r: Rand }

/** the weight settling: dark, unpitched (brown noise under a low lowpass), kept low: felt more than heard, it adds peak level without adding loudness */
const thud = (s: Strike, lp: number, dur: number, vol: number): Layer => nz('brown', 'lowpass', lp * s.b, dur * s.d, vol * s.w * 0.5, { q: 0.5, attack: 0.002 });
/** the sole: a short burst whose lowpass closes as the energy dies */
const sole = (s: Strike, color: NoiseColor, f: number, to: number, dur: number, vol: number, attack = 0.0012): Layer =>
    nz(color, 'lowpass', f * s.b * between(s.r, 0.9, 1.1), dur * s.d, vol * s.w, { q: 0.6, to: to * s.b, attack });
/** a hard little tap at the moment of contact */
const tap = (s: Strike, f: number, q: number, vol: number, dur = 0.005): Layer => nz('white', 'bandpass', f * s.b * between(s.r, 0.88, 1.12), dur, vol * s.w, { q, attack: 0.0006 });
/**
 * grains: sparks of noise (sand, grit, pebbles, blades of grass). Two interleaved streams at a little under half
 * the level each: a denser, smoother crunch than one sparse stream, with no single spark sticking out as a click.
 * 'highpass' grains (the fine, bright ones) go through a wide band an octave up instead: a highpass lets each spark
 * through as a sharp tick, a band rounds it into a tiny burst.
 */
const grains = (s: Strike, type: FilterKind, f: number, dur: number, vol: number, o: { q?: number; attack?: number; delay?: number; trem?: Layer['trem']; detail?: boolean } = {}): Layer[] => {
    const hi = type === 'highpass', ft: FilterKind = hi ? 'bandpass' : type;
    const fc = f * (hi ? 1.5 : 1) * s.b * between(s.r, 0.85, 1.15), d = dur * s.d * between(s.r, 0.85, 1.15), v = vol * (hi ? 1.5 : 1) * s.g * between(s.r, 0.75, 1.2) * 0.72;
    return [0.93, 1.07].map((k, i) => nz('crackle', ft, fc * k, d * (i ? 0.9 : 1), v, { q: hi ? 0.6 : o.q ?? 0.7, attack: o.attack, delay: (o.delay ?? 0) + (i ? 0.004 : 0), trem: o.trem, detail: o.detail }));
};

/** a bubble coming up through the water: the one sound underfoot with a pitch, tiny and rising (a nicety a phone skips) */
const bubble = (r: Rand, vol: number): Layer => { const f = between(r, 520, 900); return { f, f2: f * between(r, 1.6, 2), dur: 0.035, vol, attack: 0.002, delay: between(r, 0.05, 0.13), detail: true }; };

/** one contact with each ground */
const CONTACT: Record<Surface, (s: Strike) => Layer[]> = {
    // the blades bend and brush against each other and the shoe, then spring back up: a soft press, a rustle with a
    // flutter in it, a breath of a swish. No knock at all.
    grass: (s) => [
        sole(s, 'pink', 650, 220, 0.07, 0.0085, 0.006),
        thud(s, 200, 0.05, 0.004),
        ...grains(s, 'bandpass', 3300, 0.13, 0.06, { q: 0.55, attack: 0.012, trem: { rate: between(s.r, 22, 40), depth: 0.55 } }),
        nz('pink', 'bandpass', 1700 * s.b * between(s.r, 0.85, 1.15), 0.09 * s.d, 0.0032 * s.w, { q: 0.8, to: 1050 * s.b, attack: 0.012 }),
        ...(s.r() < 0.45 ? grains(s, 'highpass', 5200, 0.05, 0.03, { delay: between(s.r, 0.04, 0.08), detail: true }) : []),
    ],
    // a rubber sole on tarmac: a muted pat, the weight, and a little grit rolling under it, sometimes a scuff
    asphalt: (s) => [
        sole(s, 'pink', 1000, 320, 0.034, 0.011),
        thud(s, 240, 0.04, 0.0055),
        ...grains(s, 'highpass', 2600, 0.05, 0.026, { delay: 0.003 }),
        ...(s.r() < (s.b > 1.05 ? 0.7 : 0.35) ? [nz('white', 'bandpass', 2100 * s.b * between(s.r, 0.85, 1.15), 0.05 * s.d, 0.0016 * s.w, { q: 0.9, to: 1400 * s.b, attack: 0.012, delay: 0.008 })] : []),
    ],
    // paving slabs: firmer than the road, a clean little click and less grit
    stone: (s) => [
        tap(s, 2200, 1.1, 0.0045),
        sole(s, 'pink', 1500, 420, 0.03, 0.0105),
        thud(s, 230, 0.035, 0.005),
        ...grains(s, 'highpass', 3600, 0.03, 0.018, { detail: true }),
    ],
    // glazed tiles: the hardest, shortest heel click, with the faintest glassy edge
    tile: (s) => [
        tap(s, 3400, 1.4, 0.0055),
        sole(s, 'pink', 2100, 650, 0.022, 0.0085),
        thud(s, 260, 0.03, 0.0042),
        nz('white', 'bandpass', 2500 * s.b * between(s.r, 0.94, 1.06), 0.03 * s.d, 0.0009 * s.w, { q: 7, attack: 0.001, detail: true }),
    ],
    // planks over a hollow: the boards' cavity answers (resonant noise, so it booms without a note), a small tap
    wood: (s) => [
        nz('pink', 'bandpass', between(s.r, 165, 215) * s.b, 0.085 * s.d, 0.016 * s.w, { q: 3.2, attack: 0.002 }),
        nz('pink', 'bandpass', between(s.r, 380, 470) * s.b, 0.05 * s.d, 0.008 * s.w, { q: 2.6, attack: 0.0015 }),
        tap(s, 1500, 1, 0.006),
        thud(s, 200, 0.04, 0.0035),
    ],
    // a muffled pat, the weight sinking into the pile, a whisper of fibres
    carpet: (s) => [
        sole(s, 'pink', 560, 230, 0.045, 0.0095, 0.003),
        thud(s, 170, 0.045, 0.0055),
        nz('pink', 'bandpass', 2400 * s.b, 0.05 * s.d, 0.0011 * s.w, { q: 0.6, attack: 0.01, detail: true }),
    ],
    // the sand gives under the foot and its grains crunch against each other
    sand: (s) => [
        thud(s, 280, 0.06, 0.005),
        sole(s, 'pink', 850, 280, 0.06, 0.0055, 0.008),
        ...grains(s, 'bandpass', 1800, 0.1, 0.065, { q: 0.65, attack: 0.01 }),
        ...grains(s, 'highpass', 4000, 0.06, 0.026, { delay: 0.018, detail: true }),
    ],
    // ankle-deep water: a slap, the weight pushing through, drops falling back and now and then a bubble
    water: (s) => [
        sole(s, 'pink', 1900, 380, 0.12, 0.011, 0.004),
        thud(s, 300, 0.1, 0.006),
        ...grains(s, 'highpass', 2600, 0.18, 0.034, { delay: 0.035, attack: 0.03 }),
        ...(s.r() < 0.6 ? [bubble(s.r, 0.0016 * s.g)] : []),
    ],
    // a sheet-metal roof or a steel deck: a tap and a short, clashing ring under the sole
    metal: (s) => [
        tap(s, 3000, 1.2, 0.0045),
        sole(s, 'pink', 1400, 450, 0.03, 0.0075),
        thud(s, 240, 0.035, 0.004),
        ...hit(MAT.metal, between(s.r, 360, 460), 0.0011 * s.g, { ring: 0.3 * s.d, bright: 0.4 }),
    ],
    // the obby's hollow plastic blocks: a boxy bonk (resonant noise) and a light tap
    plastic: (s) => [
        nz('pink', 'bandpass', between(s.r, 480, 620) * s.b, 0.05 * s.d, 0.011 * s.w, { q: 2.4, attack: 0.0015 }),
        tap(s, 2200, 1.2, 0.0035),
        thud(s, 250, 0.035, 0.0042),
    ],
    // bare rock: a gritty knock, and now and then a pebble kicked along
    rock: (s) => [
        sole(s, 'pink', 1250, 380, 0.035, 0.0105),
        thud(s, 220, 0.04, 0.0055),
        ...grains(s, 'bandpass', 2200, 0.06, 0.04, { q: 0.6 }),
        ...(s.r() < 0.3 ? [{ ...tap(s, 3500, 2, 0.0022, 0.004), delay: between(s.r, 0.03, 0.07), detail: true }] : []),
    ],
};

/**
 * Each ground's level, from measuring every recipe's A-weighted loudness with audio-render, so they all read as
 * about as loud as each other at a walk (carpet a little softer, as it should be).
 */
const STEP_TRIM: Record<Surface, number> = {
    grass: 1.15, asphalt: 2.0, stone: 2.2, tile: 2.8, wood: 4.3, carpet: 2.9, sand: 1.15, water: 1.05, metal: 2.8, plastic: 3.3, rock: 1.65,
};
/** all of your feet together: the trims above put a walk at -61 dB A-weighted; this takes it to about -63 */
const FEET = 0.8;
const trim = (s: Surface): number => STEP_TRIM[s] * FEET;

/** the soft grounds (and the water) are close and dry; the hard ones keep a touch of the boardwalk's echo */
export const DRY: Record<Surface, boolean> = {
    grass: true, sand: true, carpet: true, water: true, asphalt: false, stone: false, tile: false, wood: false, metal: false, plastic: false, rock: false,
};

/** shift every layer later by `t` seconds */
const later = (ls: Layer[], t: number): Layer[] => { if (t > 0) for (const l of ls) l.delay = (l.delay ?? 0) + t; return ls; };

/**
 * A footstep: `foot` 0 or 1 (the two feet sound a touch apart), `run` when sprinting. A walk is a heel strike and
 * then the ball of the foot 45 to 75 ms later; a sprint lands on the forefoot, the second contact barely after the
 * first, brighter, a little longer in the grit and about 3 dB louder.
 */
export function footstep(s: Surface, r: Rand, foot: number, run: boolean): Layer[] {
    const level = between(r, 0.82, 1.15) * trim(s) * (run ? 1.4 : 1);
    const b = between(r, 0.92, 1.08) * (foot ? 1.03 : 0.97) * (run ? 1.1 : 1);
    const heel = CONTACT[s]({ w: level, g: level, b, d: run ? 0.85 : 1, r });
    const bw = level * (run ? between(r, 0.3, 0.42) : between(r, 0.42, 0.62));
    // the ball of the foot is the lighter contact: no thud of its own and none of the niceties, so a step stays a
    // handful of voices (every layer counts against the mix's voice cap)
    const ball = CONTACT[s]({ w: bw, g: bw, b: b * 1.05, d: run ? 0.6 : 0.75, r }).filter((l) => l.noise !== 'brown' && !l.detail);
    return [...heel, ...later(ball, run ? between(r, 0.018, 0.03) : between(r, 0.045, 0.075))];
}

/** how hard a landing was, 0..1, from the speed you hit the ground at (a plain jump lands at about 50) */
export function impactOf(speed: number): number {
    return Math.max(0, Math.min(1, (speed - 40) / 110));
}

/**
 * A landing, `impact` 0..1: both feet coming down a moment apart and the body's weight after them. A hop off a step
 * is about as loud as a footstep; a long fall is about 6 dB more, lower and longer, the ground's texture spread out.
 */
export function landing(s: Surface, r: Rand, impact: number): Layer[] {
    const k = Math.max(0, Math.min(1, impact));
    const force = (0.8 + 1.15 * k) * between(r, 0.9, 1.1), w = force * trim(s), b = (1 - 0.15 * k) * between(r, 0.95, 1.05), d = 1 + 0.7 * k;
    // a harder landing spreads the ground's grains out (d) more than it makes each one louder, so it never crackles
    const g = Math.pow(force, 0.55) * trim(s);
    // (the second foot, like a step's ball, brings no thud or niceties of its own: the body's thud below covers both)
    const second = CONTACT[s]({ w: w * 0.75, g: g * 0.75, b: b * 1.04, d, r }).filter((l) => l.noise !== 'brown' && !l.detail);
    const out = [...CONTACT[s]({ w, g, b, d, r }), ...later(second, between(r, 0.012, 0.03))];
    // the body settling: darker and longer the harder you came down
    out.push(nz('brown', 'lowpass', 190 - 40 * k, 0.07 + 0.09 * k, (0.0025 + 0.0045 * k) * trim(s), { q: 0.5, attack: 0.004, delay: 0.006 }));
    // the water thrown up comes back down as drops
    if (s === 'water') out.push(nz('crackle', 'bandpass', 3600, 0.25 + 0.2 * k, (0.04 + 0.05 * k) * FEET, { q: 0.6, attack: 0.05, delay: 0.09 }));
    return out;
}

/**
 * Pushing off for a jump: the ground's own part (the jump's whoosh is the body). Grass rustles, sand sprays, water
 * splashes, the boards flex; on hard ground just the faint scuff of the sole.
 */
export function pushOff(s: Surface, r: Rand): Layer[] {
    const j = between(r, 0.9, 1.1), F = FEET;
    switch (s) {
        case 'grass': return [nz('crackle', 'bandpass', 3600 * j, 0.09, 0.04 * F, { q: 0.55, attack: 0.01, trem: { rate: 30, depth: 0.5 } }), nz('pink', 'bandpass', 1500 * j, 0.07, 0.0022 * F, { to: 2400 * j, attack: 0.015 })];
        case 'sand': return [nz('crackle', 'bandpass', 3400 * j, 0.1, 0.07 * F, { q: 0.6, attack: 0.012 }), nz('crackle', 'bandpass', 6000 * j, 0.07, 0.03 * F, { q: 0.6, delay: 0.025, detail: true })];
        case 'water': return [nz('pink', 'lowpass', 1600 * j, 0.12, 0.008 * F, { to: 500, attack: 0.006 }), nz('crackle', 'bandpass', 3900 * j, 0.16, 0.034 * F, { q: 0.6, delay: 0.03, attack: 0.03 })];
        case 'wood': return [nz('pink', 'bandpass', 210 * j, 0.07, 0.006 * F, { q: 3, attack: 0.004 })];
        case 'carpet': return [];
        default: return [nz('pink', 'bandpass', 1900 * j, 0.04, 0.0018 * F, { q: 0.8, to: 1200 * j, attack: 0.008 })];
    }
}

/** the jump itself: a soft rush of air and clothes as the body goes up (on top of the ground's push-off) */
export function jumpAir(r: Rand): Layer[] {
    const j = between(r, 0.9, 1.1);
    return [nz('pink', 'bandpass', 600 * j, 0.14, 0.0045 * FEET, { q: 0.8, to: 1500 * j, attack: 0.05 })];
}
