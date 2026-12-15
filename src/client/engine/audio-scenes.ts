// Every place in Wobble Town has its own sound: what the shared cues (click, pop, jump, land, step, die, spawn,
// win, horn, door) are made of, how a game's own tone() and noise() calls are voiced, the room they ring in and the
// mix's colour. A game's tune keeps its notes and rhythm everywhere; only the instrument playing it changes.
//
// The idea for each scene, in a line:
//   title, menu  a quiet desk: dry soft buttons, paper, felt. No room at all.
//   town         the seaside boardwalk: hollow planks, sand, a cork, wind chimes, steel pans and surf.
//   kart         the racetrack: plastic dash switches, rubber, chiptune, a grandstand slap-back.
//   strike       concrete and gunmetal: latches, boots, radio squelch, a tight hard room.
//   soccer       the stadium: leather, jelly blobs, a pea whistle, the crowd.
//   prop         a creaky house: floorboards, couch springs, poofs, slide whistles, a kazoo.
//   camo         a painter's studio: glass jars, wet splats, a spray can.
//   cards        the jelly card table: card snaps, wobbling jelly.
//   blackjack    felt and clay: chips, card slides, an electric piano, a dealer's bell.
//   poker        the smoky back room: chip riffles, vibes, an upright bass, a muted horn.
//   roulette     the grand ballroom: wheel frets, a ball bouncing to rest, a celesta, applause.
//   smash        the gym: sneaker squeaks, racket strings, a scoreboard buzzer, flutter echo.
//   wings        the sky: cockpit toggles, afterburners, flares, a klaxon, no walls.
//   beds         block islands: stone, crumbling blocks, the void, timpani and a war horn.
//   chess        a wooden study: boxwood pieces on a board, felt, a clock chime.
//   gum          the clouds: bubble-gum snaps, real bubble pops, a music box.
//   defense      the castle: armour, coin purses, summoning chimes, heralds, a portcullis.
//   tower        the obby: hollow plastic, springs, zaps, an alarm bell.
//   wilds        the woods: twigs, dirt, leaves, birds, a kalimba and a conch.
//   brawl        the fight arena: gloves, cartoon springs, a ring bell and a gong.

import {
    INST, MAT, applause, bell, between, breathy, brass, bubble, button, buzzer, chime, crackle, creak, crowd, flick, hiss, hit, kazoo,
    noiseStyle, osc, puff, rattle, splash, squeak, thump, tick, whistle, whoosh,
    type Instrument, type Layer, type NoiseStyle, type Opt, type Rand,
} from './audio-kit';
import { FESTIVAL, jitter, type RoomSpec } from './audio-mix';

export type CueName = 'step' | 'jump' | 'land' | 'click' | 'pop' | 'die' | 'spawn' | 'win' | 'horn' | 'door';
export const CUES: readonly CueName[] = ['step', 'jump', 'land', 'click', 'pop', 'die', 'spawn', 'win', 'horn', 'door'];

export interface CueCtx {
    r: Rand;
    /** the same cue again within a moment: vary it more */
    rep: boolean;
    /** which foot (steps alternate) */
    foot: 0 | 1;
    /** the scene's scale: degree → Hz (0 = the root, 5+ climbs octaves in a pentatonic, 7+ in a heptatonic) */
    deg: (i: number) => number;
    /** a random pitch ratio, wider on a repeat */
    j: (cents: number) => number;
}
export type Cue = (c: CueCtx) => Layer[];
type ToneWave = 'sine' | 'triangle' | 'square' | 'sawtooth';

export interface SceneProfile {
    id: string;
    /** null = dry */
    room: RoomSpec | null;
    /** how much of the one-shots go into the room */
    send: number;
    /** the one-shot bus's colour: a low shelf at 180 Hz and a high shelf at 4 kHz, in dB */
    tilt: { low: number; high: number };
    deg: (i: number) => number;
    tone: Record<ToneWave, Instrument>;
    noise: NoiseStyle;
    cues: Record<CueName, Cue>;
}

/** a scale from a root and its steps in semitones */
const mode = (root: number, steps: readonly number[]) => (i: number): number => {
    const n = steps.length, oct = Math.floor(i / n), s = steps[((i % n) + n) % n]!;
    return root * Math.pow(2, oct + s / 12);
};
const PENTA = [0, 2, 4, 7, 9], MAJOR = [0, 2, 4, 5, 7, 9, 11], DORIAN = [0, 2, 3, 5, 7, 9, 10], LYDIAN = [0, 2, 4, 6, 7, 9, 11];
const MIXO = [0, 2, 4, 5, 7, 9, 10], MINPENTA = [0, 3, 5, 7, 10];

/** play an instrument as part of a cue */
const play = (inst: Instrument, r: Rand, f: number, dur: number, vol: number, o?: Opt): Layer[] => {
    const ls = inst({ f, f2: null, dur, vol, delay: o?.delay ?? 0 }, r);
    if (o?.pan) for (const l of ls) l.pan = (l.pan ?? 0) + o.pan;
    return ls;
};
const side = (c: CueCtx) => (c.foot ? 0.12 : -0.12);

// ---------- rooms ----------

const ROOMS = {
    boardwalk: { name: 'boardwalk', rt60: 0.55, early: [[0.031, 0.45], [0.074, 0.3], [0.118, 0.16]], damp: 0.85, bright: 0.7 },
    track: { name: 'track', rt60: 0.45, early: [[0.19, 0.32], [0.27, 0.16]], damp: 0.7, bright: 0.75 },
    concrete: { name: 'concrete', rt60: 0.42, early: [[0.009, 0.55], [0.017, 0.45], [0.026, 0.35], [0.041, 0.25]], damp: 0.35, bright: 0.95 },
    stadium: { name: 'stadium', rt60: 1.4, early: [[0.12, 0.28], [0.23, 0.2], [0.35, 0.1]], pre: 0.02, damp: 0.8, bright: 0.6 },
    house: { name: 'house', rt60: 0.36, early: [[0.006, 0.5], [0.013, 0.42], [0.021, 0.28]], damp: 0.9, bright: 0.55 },
    studio: { name: 'studio', rt60: 0.75, early: [[0.012, 0.45], [0.024, 0.32]], damp: 0.45, bright: 0.85 },
    lounge: { name: 'lounge', rt60: 0.45, early: [[0.01, 0.38], [0.019, 0.28]], damp: 0.92, bright: 0.5 },
    carpet: { name: 'carpet', rt60: 0.85, early: [[0.02, 0.3], [0.045, 0.24]], damp: 0.88, bright: 0.55 },
    backroom: { name: 'backroom', rt60: 0.32, early: [[0.005, 0.5], [0.011, 0.38]], damp: 0.95, bright: 0.45 },
    ballroom: { name: 'ballroom', rt60: 1.6, early: [[0.028, 0.35], [0.06, 0.28], [0.09, 0.2]], damp: 0.55, bright: 0.8 },
    gym: { name: 'gym', rt60: 1.25, early: [[0.015, 0.3]], damp: 0.3, bright: 0.9, flutter: { gap: 0.042, n: 9, gain: 0.32 } },
    sky: { name: 'sky', rt60: 2, pre: 0.04, damp: 0.97, bright: 0.35, width: 1 },
    island: { name: 'island', rt60: 0.4, early: [[0.25, 0.16]], damp: 0.8, bright: 0.6 },
    study: { name: 'study', rt60: 0.3, early: [[0.004, 0.5], [0.009, 0.38], [0.015, 0.24]], damp: 0.8, bright: 0.6 },
    clouds: { name: 'clouds', rt60: 1.8, pre: 0.03, damp: 0.75, bright: 0.5, width: 1 },
    keep: { name: 'keep', rt60: 1.2, early: [[0.018, 0.4], [0.043, 0.34], [0.07, 0.24]], damp: 0.75, bright: 0.6 },
    shaft: { name: 'shaft', rt60: 0.8, early: [[0.07, 0.38], [0.14, 0.24], [0.21, 0.14]], damp: 0.4, bright: 0.9 },
    forest: { name: 'forest', rt60: 0.7, damp: 0.96, bright: 0.45, width: 1 },
    arena: { name: 'arena', rt60: 1.5, early: [[0.05, 0.3], [0.11, 0.2]], damp: 0.6, bright: 0.75 },
} as const satisfies Record<string, RoomSpec>;

// ---------- the desk: title and menu ----------

const desk = (firm: number, stiff: number): Record<CueName, Cue> => ({
    click: ({ r }) => button(r, 0.03, { firm }),
    pop: ({ r }) => flick(r, 0.03, { stiff }),
    step: ({ r }) => [...puff(between(r, 420, 560), 0.05, 0.011, { swell: 0.2 }), ...tick(900, 0.004, { q: 0.8 })],
    jump: ({ j }) => whoosh(600 * j(30), 1800 * j(30), 0.12, 0.018, { q: 0.7 }),
    land: () => thump(110, 0.028, { dur: 0.09, noise: 0.6, lp: 300 }),
    // a lid shutting
    die: ({ r }) => [...thump(92, 0.03, { dur: 0.14, lp: 260 }), ...hit(MAT.hollow, 210 * between(r, 0.97, 1.03), 0.012, { delay: 0.005 }), ...tick(2400, 0.006, { delay: 0.08 })],
    // a felt-hammer roll up a little chord, and a rustle of paper
    spawn: ({ r, deg }) => [0, 2, 4].flatMap((d, i) => play(INST.felt(), r, deg(d + 5), 0.3, 0.02, { delay: i * 0.055 })).concat(flick(r, 0.012, { delay: 0.02, stiff })),
    // a rubber stamp coming down, then a felt chord
    win: ({ r, deg }) => [
        ...thump(130, 0.035, { dur: 0.08, lp: 420 }), ...tick(1800, 0.02, { dur: 0.02, q: 0.8 }),
        ...[0, 2, 4, 7].flatMap((d, i) => play(INST.felt(), r, deg(d + 5), 0.7, 0.026 - i * 0.003, { delay: 0.1 + i * 0.012, pan: (i - 1.5) * 0.12 })),
    ],
    // a wooden pitch pipe
    horn: ({ deg }) => breathy(deg(7), 0.45, 0.022, { air: 0.5 }),
    // a box lid on its hinge
    door: ({ r }) => [...creak(160, 0.14, 0.008, { res: 1400 }), ...hit(MAT.hollow, 240 * between(r, 0.97, 1.03), 0.026, { delay: 0.12 })],
});

const DESK_TONE: Record<ToneWave, Instrument> = {
    sine: INST.felt('sine'), triangle: INST.felt(), square: INST.breath('reed', 0.18), sawtooth: INST.felt('horn'),
};

// ---------- the scenes ----------

const title: SceneProfile = {
    id: 'title', room: null, send: 0, tilt: { low: 0, high: -2 }, deg: mode(174.6, [0, 4, 7, 11, 14]),
    tone: DESK_TONE, noise: noiseStyle({ color: 'pink', swell: 0.08 }), cues: desk(1, 1),
};

const menu: SceneProfile = {
    ...title, id: 'menu', tilt: { low: 0.5, high: -1.5 },
    tone: { ...DESK_TONE, sine: INST.keyed('sine', 0.18, 2600), triangle: INST.pluck('triangle', 5, 2) },
    noise: noiseStyle({ color: 'pink', click: 0.25 }),
    // a firmer key and stiffer card stock than the title's
    cues: { ...desk(0.9, 1.25), click: ({ r }) => button(r, 0.028, { firm: 0.88 }) },
};

const N = (i: number): number => FESTIVAL[Math.max(0, Math.min(FESTIVAL.length - 1, i))]!;
const STEEL = INST.fm(2, 0.55, 0.1);
const town: SceneProfile = {
    id: 'town', room: ROOMS.boardwalk, send: 0.13, tilt: { low: 1, high: -1.5 }, deg: (i) => N(i + 5),
    tone: { sine: INST.mallet(MAT.wood), triangle: INST.mallet(MAT.tine, 0.5), square: INST.breath('reed', 0.12), sawtooth: INST.brass(3.5) },
    noise: noiseStyle({ color: 'white', grain: 0.3 }),
    cues: {
        // a hollow plank and a little sand
        step: (c) => [...hit(MAT.hollow, 150 + c.foot * 14 + c.r() * 12, 0.011 * between(c.r, 0.85, 1.15), { pan: side(c) }), ...crackle(1800, 0.04, 0.008 * between(c.r, 0.7, 1.3), { pan: side(c), type: 'bandpass' })],
        // the boards spring back, a breezy fwip
        jump: ({ j }) => { const k = j(25); return [...hit(MAT.hollow, 118 * k, 0.014), ...whoosh(700 * k, 2500 * k, 0.13, 0.022)]; },
        land: ({ r }) => [...thump(105, 0.026), ...hit(MAT.hollow, 140 * between(r, 0.95, 1.05), 0.014, { delay: 0.004 }), ...crackle(1500, 0.06, 0.012, { type: 'bandpass' })],
        // a wooden peg
        click: ({ j }) => hit(MAT.wood, 1150 * j(14), 0.02, { ring: 0.8 }),
        // a cork coming out of a bottle
        pop: ({ j }) => { const k = j(30); return [...tick(1400 * k, 0.03, { dur: 0.01, q: 0.9 }), ...bubble(380 * k, 0.036, { rise: 2.4, dur: 0.07 })]; },
        // off the end of the pier
        die: ({ r }) => [...whoosh(1600, 500, 0.3, 0.02, { swell: 0.7 }), ...splash(r, 0.05, { delay: 0.28 })],
        // wind chimes in the breeze
        spawn: ({ r }) => [10, 12, 13, 15, 17].flatMap((n, i) => chime(N(n) * jitter(8, r), 0.6, 0.016, { delay: i * 0.045 + r() * 0.03, pan: between(r, -0.5, 0.5) })).concat(whoosh(3000, 6000, 0.3, 0.007, { swell: 0.5 })),
        // steel pans over marimba, the surf washing in and a gull overhead
        win: ({ r }) => {
            const out: Layer[] = [];
            const tune: [number, number, number][] = [[10, 0, 0.3], [12, 0.11, 0.3], [13, 0.22, 0.3], [12, 0.36, 0.25], [13, 0.47, 0.3], [15, 0.6, 0.9]];
            for (const [n, t, d] of tune) out.push(...play(STEEL, r, N(n), d, 0.05, { delay: t, pan: n === 15 ? 0 : (n - 12.5) * 0.08 }));
            out.push(...play(INST.mallet(MAT.wood), r, N(5), 0.4, 0.04), ...play(INST.mallet(MAT.wood), r, N(8), 0.3, 0.032, { delay: 0.36 }));
            [N(5), N(7), N(8)].forEach((f, i) => out.push(...play(INST.mallet(MAT.wood), r, f, 0.8, 0.026, { delay: 0.6 + i * 0.012, pan: (i - 1) * 0.25 })));
            out.push({ noise: 'brown', dur: 1.3, vol: 0.05, delay: 0.5, attack: 0.5, filter: { type: 'lowpass', f: 400, to: 1500, q: 0.5 } });
            out.push(...crackle(3500, 0.9, 0.008, { delay: 0.75, swell: 0.4, detail: true }));
            out.push(osc(1750 * jitter(60, r), 0.28, 0.006, { f2: 1250, vib: { rate: 9, cents: 40 }, attack: 0.03, detail: true }, { delay: 1, pan: 0.5 }));
            return out;
        },
        // the ferry: a soft, breathy two-note horn
        horn: ({ r }) => [...brass(N(3) * 0.5, 0.6, 0.032, { open: 3 }), ...brass(370 * 0.5, 0.6, 0.026, { open: 3, delay: 0.01 }), ...puff(600, 0.6, 0.008, { swell: 0.4 }), ...hit(MAT.hollow, 90 * between(r, 0.98, 1.02), 0.008)],
        // a shop door and its little bell
        door: ({ r }) => [...thump(140, 0.03, { dur: 0.1 }), ...hit(MAT.hollow, 170, 0.02), ...[0, 0.06, 0.13].flatMap((t, i) => bell(2400 * jitter(30, r), 0.4 - i * 0.1, 0.008 - i * 0.002, { ratio: 2.76, index: 1.2, delay: 0.04 + t }))],
    },
};

const kart: SceneProfile = {
    id: 'kart', room: ROOMS.track, send: 0.1, tilt: { low: 1, high: 1 }, deg: mode(261.6, MAJOR),
    tone: { sine: INST.plain('sine'), triangle: INST.chip('triangle', 9000), square: INST.chip('pulse'), sawtooth: INST.chip('sawtooth', 5000) },
    noise: noiseStyle({ color: 'grit' }),
    cues: {
        step: (c) => [hiss('grit', 'bandpass', 1300 * between(c.r, 0.9, 1.1), 0.035, 0.013, {}, { pan: side(c) }), ...thump(120, 0.006, { dur: 0.04, pan: side(c) })],
        // the suspension springs
        jump: ({ j }) => [osc(175 * j(20), 0.17, 0.03, { f2: 270, vib: { rate: 18, cents: 140 }, attack: 0.004 }), ...squeak(2300, 0.05, 0.007)],
        land: ({ r }) => [...thump(80, 0.032, { dur: 0.1 }), ...hit(MAT.metal, 520 * between(r, 0.95, 1.05), 0.007, { ring: 0.4 }), hiss('grit', 'bandpass', 600, 0.05, 0.012)],
        // a plastic dash toggle
        click: ({ j }) => { const k = j(15); return [...hit(MAT.plastic, 1400 * k, 0.02), ...tick(3200 * k, 0.012, { delay: 0.012 })]; },
        // an item capsule snapping open
        pop: ({ j }) => { const k = j(25); return [...tick(2600 * k, 0.02), ...hit(MAT.plastic, 900 * k, 0.014), osc(660 * k, 0.07, 0.02, { f2: 1320 * k, glide: 0.04, wave: 'pulse', filter: { type: 'lowpass', f: 5000 } }, { delay: 0.015 })]; },
        // spinning out
        die: () => [osc(600, 0.5, 0.026, { f2: 150, wave: 'sawtooth', vib: { rate: 9, cents: 60 }, filter: { type: 'lowpass', f: 3000 } }), hiss('grit', 'bandpass', 2400, 0.4, 0.02, { filter: { type: 'bandpass', f: 2400, q: 3 } }), ...thump(70, 0.03, { delay: 0.45 })],
        // an air wrench and the jack dropping
        spawn: () => [hiss('grit', 'bandpass', 2000, 0.22, 0.02, { trem: { rate: 45, depth: 0.8 }, attack: 0.01 }), ...thump(110, 0.028, { delay: 0.24, dur: 0.08 }), ...hit(MAT.metal, 380, 0.01, { delay: 0.24 })],
        // the chequered flag: a chiptune run over a bass, and the grandstand
        win: ({ r, deg }) => [
            ...[0, 2, 4, 7, 9, 11].flatMap((d, i) => play(INST.chip('pulse'), r, deg(d + 7), 0.11, 0.032, { delay: i * 0.07 })),
            ...play(INST.chip('pulse'), r, deg(14), 0.6, 0.036, { delay: 0.45 }), ...play(INST.chip('pulse'), r, deg(11), 0.6, 0.022, { delay: 0.45 }),
            ...play(INST.chip('triangle', 9000), r, deg(0), 0.9, 0.05, { delay: 0.45 }),
            ...crowd(r, 1.4, 0.022, { delay: 0.3 }),
        ],
        // meep meep
        horn: () => [0, 0.2].flatMap((t) => [osc(440, 0.15, 0.024, { wave: 'square', hold: 0.12, filter: { type: 'bandpass', f: 1100, q: 1.5 } }, { delay: t }), osc(554, 0.15, 0.02, { wave: 'square', hold: 0.12, filter: { type: 'bandpass', f: 1100, q: 1.5 } }, { delay: t })]),
        // the garage roller door
        door: ({ r }) => [...rattle(r, MAT.metal, 700, 7, 0.012, { gap: 0.03, shrink: 1, fade: 0.92 }), ...thump(90, 0.03, { delay: 0.22 })],
    },
};

const strike: SceneProfile = {
    id: 'strike', room: ROOMS.concrete, send: 0.14, tilt: { low: 2, high: 0.5 }, deg: mode(146.8, DORIAN),
    tone: { sine: INST.keyed('sine', 0.25, 4200), triangle: INST.plain('triangle', 2500), square: INST.chip('pulse', 3000), sawtooth: INST.brass(3) },
    noise: noiseStyle({ color: 'white', click: 0.4 }),
    cues: {
        // boots on concrete, with a little grit
        step: (c) => [...thump(95 * between(c.r, 0.92, 1.08), 0.01, { dur: 0.05, pan: side(c) }), hiss('white', 'bandpass', 2400, 0.03, 0.008 * between(c.r, 0.7, 1.3), { filter: { type: 'bandpass', f: 2400, q: 0.8 } }, { pan: side(c) }), ...crackle(4000, 0.04, 0.005, { pan: side(c) })],
        // kit shifting: cloth and two little metal tinks
        jump: ({ r }) => [...whoosh(500, 1400, 0.1, 0.014), ...hit(MAT.metal, 3200 * jitter(40, r), 0.004, { ring: 0.3 }), ...hit(MAT.metal, 4100 * jitter(40, r), 0.003, { ring: 0.3, delay: 0.03 })],
        land: ({ r }) => [...thump(85, 0.03, { dur: 0.08 }), ...crackle(1800, 0.05, 0.012, { type: 'bandpass' }), ...hit(MAT.metal, 2600 * jitter(40, r), 0.004, { ring: 0.3 })],
        // a gunmetal latch
        click: ({ j }) => { const k = j(12); return [...hit(MAT.metal, 2400 * k, 0.014, { ring: 0.15 }), ...tick(5200, 0.009), ...thump(300 * k, 0.006, { dur: 0.02, noise: 0 })]; },
        // a magazine seating: click-clack
        pop: ({ j }) => { const k = j(15); return [...hit(MAT.metal, 1700 * k, 0.016, { ring: 0.2 }), ...hit(MAT.plastic, 520 * k, 0.012), ...hit(MAT.metal, 2300 * k, 0.014, { ring: 0.2, delay: 0.07 })]; },
        // a muffled hit, and your ears ringing
        die: () => [...thump(70, 0.05, { dur: 0.25, lp: 300 }), osc(4200, 1.1, 0.005, { attack: 0.12 }, { delay: 0.05 })],
        // the radio squelch, then a roger chirp
        spawn: () => [hiss('grit', 'bandpass', 1800, 0.09, 0.02, { filter: { type: 'bandpass', f: 1800, q: 2 } }), ...crackle(2500, 0.08, 0.01), osc(1000, 0.05, 0.01, { wave: 'square', filter: { type: 'bandpass', f: 1500, q: 1.5 } }, { delay: 0.1 })],
        // low brass stabs over a snare roll
        win: ({ r, deg }) => [
            ...[0, 0.22].flatMap((t) => [0, 2, 4].flatMap((d) => brass(deg(d) * 0.5, 0.16, 0.018, { delay: t, open: 4 }))),
            ...[0, 2, 4, 7].flatMap((d) => brass(deg(d + 2), 0.9, 0.018, { delay: 0.44, open: 5 })),
            ...Array.from({ length: 8 }, (_, i) => hiss('white', 'bandpass', 2200, 0.05, 0.008 + i * 0.001, { filter: { type: 'bandpass', f: 2200, q: 0.8 } }, { delay: 0.1 + i * 0.04, detail: i % 2 === 1 })),
            ...thump(60, 0.04, { delay: 0.44, dur: 0.3 }),
        ],
        horn: () => buzzer(110, 0.5, 0.026),
        // a heavy steel door
        door: () => [...hit(MAT.metal, 180, 0.03, { ring: 1.6 }), ...thump(70, 0.035), ...tick(3000, 0.012, { delay: 0.18 })],
    },
};

const soccer: SceneProfile = {
    id: 'soccer', room: ROOMS.stadium, send: 0.1, tilt: { low: 0, high: 0 }, deg: mode(174.6, PENTA),
    tone: { sine: INST.wobble('sine', 6, 5), triangle: INST.mallet(MAT.wood, 0.35), square: INST.brass(3.5), sawtooth: INST.brass(4.5) },
    noise: noiseStyle({ color: 'pink', swell: 0.1 }),
    cues: {
        // studs in grass
        step: (c) => [...crackle(2400, 0.05, 0.022 * between(c.r, 0.7, 1.3), { pan: side(c) }), ...puff(500, 0.04, 0.012, { pan: side(c) })],
        // a jelly blob boinging up
        jump: ({ j }) => [osc(200 * j(25), 0.2, 0.03, { f2: 340, vib: { rate: 11, cents: 90 }, attack: 0.005 })],
        // and splatting down
        land: ({ r }) => [{ noise: 'brown', dur: 0.12, vol: 0.03, filter: { type: 'lowpass', f: 900, to: 250, q: 0.8 } }, osc(160 * between(r, 0.95, 1.05), 0.12, 0.02, { f2: 90, vib: { rate: 14, cents: 80 } })],
        // a squeeze of rubber
        click: ({ j }) => [...squeak(1800 * j(20), 0.045, 0.024), ...tick(2400, 0.014)],
        // the leather: thwump
        pop: ({ j }) => { const k = j(15); return [...thump(140 * k, 0.04, { dur: 0.09, drop: 0.6 }), ...tick(1500 * k, 0.022, { q: 0.7, dur: 0.01 }), ...whoosh(1200, 3000, 0.07, 0.006)]; },
        // a deflating blob
        die: () => [osc(420, 0.5, 0.024, { f2: 120, vib: { rate: 20, cents: 40 } }), hiss('pink', 'highpass', 3000, 0.5, 0.012)],
        spawn: () => whistle(2900, 0.12, 0.014),
        // the crowd, a whistle trill and the drums
        win: ({ r }) => [
            ...crowd(r, 1.7, 0.04),
            ...[0, 0.18, 0.36].flatMap((t, i) => whistle(2900, i === 2 ? 0.45 : 0.12, 0.016, { delay: t, rate: 34 })),
            ...hit(MAT.skin, 90, 0.04, { delay: 0.05 }), ...hit(MAT.skin, 90, 0.034, { delay: 0.3 }), ...hit(MAT.skin, 120, 0.03, { delay: 0.55 }),
        ],
        // the referee
        horn: () => whistle(2900, 0.5, 0.026),
        // the turnstile
        door: ({ r }) => [...rattle(r, MAT.metal, 900, 3, 0.012, { gap: 0.05, shrink: 1 }), ...hit(MAT.metal, 450, 0.02, { delay: 0.16, ring: 0.5 })],
    },
};

const prop: SceneProfile = {
    id: 'prop', room: ROOMS.house, send: 0.13, tilt: { low: 1, high: -2 }, deg: mode(233.1, [0, 2, 3, 4, 7, 9]),
    tone: { sine: INST.breath('sine', 0.35), triangle: INST.mallet(MAT.wood, 0.4), square: INST.kazoo(), sawtooth: INST.kazoo() },
    noise: noiseStyle({ color: 'pink', type: 'lowpass' }),
    cues: {
        // floorboards: now and then one creaks
        step: (c) => [...hit(MAT.hollow, 130 * between(c.r, 0.92, 1.08), 0.011, { pan: side(c) }), ...(c.r() < 0.25 ? creak(110 * between(c.r, 0.9, 1.2), 0.12, 0.006, { pan: side(c) }) : [])],
        // the couch springs
        jump: ({ j }) => [osc(150 * j(25), 0.18, 0.026, { f2: 210, vib: { rate: 22, cents: 120 } }), ...hit(MAT.metal, 1300, 0.004, { ring: 0.6 })],
        // onto the sofa, its springs answering
        land: () => [...thump(95, 0.026, { lp: 250, noise: 0.9 }), osc(160, 0.2, 0.01, { f2: 190, vib: { rate: 22, cents: 100 } }, { delay: 0.01 })],
        // a light switch
        click: ({ j }) => { const k = j(12); return [...hit(MAT.plastic, 2000 * k, 0.016), ...thump(300 * k, 0.008, { dur: 0.02, noise: 0 })]; },
        // poof, you're a lamp now
        pop: ({ r }) => [...puff(1800, 0.18, 0.035, { to: 500, swell: 0.1 }), ...[0, 1, 2].flatMap((i) => hit(MAT.glass, between(r, 2600, 4200), 0.004, { delay: 0.05 + i * 0.04 + r() * 0.02, detail: i > 0 }))],
        // bonk, and the slide whistle down
        die: () => [...hit(MAT.wood, 520, 0.04, { ring: 1.4 }), osc(1400, 0.5, 0.02, { f2: 350, vib: { rate: 6, cents: 20 }, attack: 0.02 }, { delay: 0.06 })],
        // the closet door: swoosh and click
        spawn: ({ r }) => [...whoosh(400, 1600, 0.2, 0.018), ...hit(MAT.wood, 900 * between(r, 0.95, 1.05), 0.016, { delay: 0.18 })],
        // a slide whistle up, a party blower and a tinkle
        win: ({ r, deg }) => [
            osc(deg(0), 0.5, 0.024, { f2: deg(7), vib: { rate: 6, cents: 15 }, attack: 0.03, hold: 0.4 }),
            ...kazoo(deg(4), 0.5, 0.022, { delay: 0.5, f2: deg(5) }),
            ...[0, 2, 4, 7].flatMap((d, i) => hit(MAT.glass, deg(d + 12), 0.007, { delay: 0.55 + i * 0.07, pan: (i - 1.5) * 0.2 })),
            ...puff(2500, 0.6, 0.008, { delay: 0.5, swell: 0.2 }),
        ],
        // a party horn unrolling
        horn: () => [...kazoo(330, 0.38, 0.026, { f2: 360 }), hiss('white', 'bandpass', 3000, 0.36, 0.006, { trem: { rate: 30, depth: 0.7 } })],
        // a creaky hinge and the latch
        door: () => [...creak(140, 0.35, 0.02), ...hit(MAT.metal, 1900, 0.01, { delay: 0.32, ring: 0.3 })],
    },
};

const camo: SceneProfile = {
    id: 'camo', room: ROOMS.studio, send: 0.14, tilt: { low: 0, high: 1 }, deg: mode(220, LYDIAN),
    tone: { sine: INST.mallet(MAT.glass, 0.2), triangle: INST.mallet(MAT.glass, 0.12), square: INST.pluck('square', 6), sawtooth: INST.pluck('sawtooth', 7) },
    noise: noiseStyle({ color: 'pink', grain: 0.2 }),
    cues: {
        // sneakers on the studio floor, with the odd squeak
        step: (c) => [hiss('pink', 'bandpass', 900 * between(c.r, 0.9, 1.1), 0.035, 0.026, { attack: 0.002 }, { pan: side(c) }), ...thump(150, 0.006, { dur: 0.03, noise: 0, pan: side(c) }), ...(c.r() < 0.15 ? squeak(2400, 0.05, 0.006, { pan: side(c) }) : [])],
        // a brush swish
        jump: ({ j }) => whoosh(1200 * j(30), 3500, 0.12, 0.016, { swell: 0.25 }),
        // a wet squish
        land: ({ r }) => [{ noise: 'brown', dur: 0.1, vol: 0.028, filter: { type: 'lowpass', f: 700, to: 300 } }, ...bubble(300 * between(r, 0.9, 1.1), 0.008, { rise: 1.5, delay: 0.03 })],
        // a brush tapped on a glass jar
        click: ({ j }) => hit(MAT.glass, 1650 * j(20), 0.012, { ring: 0.5 }),
        // a splat of paint
        pop: ({ r }) => [{ noise: 'pink', dur: 0.12, vol: 0.04, attack: 0.002, filter: { type: 'lowpass', f: 3000, to: 400 } }, ...bubble(between(r, 1200, 1800), 0.008, { delay: 0.05, dur: 0.02 }), ...bubble(between(r, 1400, 2000), 0.006, { delay: 0.09, dur: 0.02, detail: true })],
        // the whole bucket
        die: ({ r }) => splash(r, 0.05, { size: 1.2 }),
        // shaking the spray can, then pssht
        spawn: ({ r }) => [...rattle(r, MAT.metal, 2600, 4, 0.008, { gap: 0.07, shrink: 1, fade: 1 }), hiss('white', 'highpass', 5000, 0.35, 0.02, { attack: 0.02 }, { delay: 0.3 })],
        // a tune on the paint jars, and a sweep of spray
        win: ({ deg }) => [
            ...[0, 2, 4, 6, 7, 9].flatMap((d, i) => hit(MAT.glass, deg(d + 7), 0.02, { delay: i * 0.085, pan: (i - 2.5) * 0.12 })),
            ...hit(MAT.glass, deg(14), 0.026, { delay: 0.55, ring: 1.6 }),
            ...whoosh(3000, 7000, 0.6, 0.008, { delay: 0.4, color: 'white' }),
        ],
        // a rubber bulb horn
        horn: () => [osc(290, 0.25, 0.026, { wave: 'square', hold: 0.18, attack: 0.02, filter: { type: 'bandpass', f: 900, q: 2 } }), ...squeak(500, 0.08, 0.006)],
        // the studio door, its glass pane rattling
        door: ({ r }) => [...hit(MAT.wood, 180, 0.03), ...rattle(r, MAT.glass, 2200, 3, 0.006, { gap: 0.03, delay: 0.01 })],
    },
};

const cards: SceneProfile = {
    id: 'cards', room: ROOMS.lounge, send: 0.1, tilt: { low: 1, high: -1 }, deg: mode(155.6, MAJOR),
    tone: { sine: INST.wobble('sine', 12, 5.5), triangle: INST.mallet(MAT.wood, 0.2), square: INST.wobble('reed', 16, 5.5, 2200), sawtooth: INST.wobble('horn', 20, 5, 1800) },
    noise: noiseStyle({ color: 'pink', widen: 0.8 }),
    cues: {
        step: (c) => [...puff(700, 0.04, 0.018, { pan: side(c), swell: 0.15 }), ...tick(1400, 0.004, { pan: side(c) })],
        // cards fluttering up off the table
        jump: ({ r }) => [...flick(r, 0.02, { stiff: 0.8 }), ...whoosh(900, 2600, 0.12, 0.012), osc(240, 0.12, 0.008, { f2: 300, vib: { rate: 9, cents: 80 } }, { delay: 0.03 })],
        land: ({ r }) => [osc(130 * between(r, 0.95, 1.05), 0.16, 0.026, { f2: 80, vib: { rate: 13, cents: 80 } }), { noise: 'brown', dur: 0.1, vol: 0.016, filter: { type: 'lowpass', f: 600 } }],
        // a card snapped down
        click: ({ r }) => [hiss('white', 'bandpass', 3200 * between(r, 0.93, 1.07), 0.018, 0.04, { filter: { type: 'bandpass', f: 3200, q: 0.9 } }), ...tick(6000, 0.012), ...puff(700, 0.025, 0.018, { swell: 0.05 })],
        // a jelly blorp
        pop: ({ j }) => [osc(260 * j(25), 0.1, 0.034, { f2: 420, vib: { rate: 16, cents: 60 } }), ...bubble(700, 0.008, { delay: 0.04 })],
        // jellied
        die: () => [{ noise: 'brown', dur: 0.4, vol: 0.045, filter: { type: 'lowpass', f: 1200, to: 180 } }, osc(180, 0.5, 0.03, { f2: 60, vib: { rate: 10, cents: 100 } })],
        // a fan of cards riffling
        spawn: ({ r }) => Array.from({ length: 7 }, (_, i) => hiss('white', 'bandpass', 3000 * jitter(100, r), 0.012, 0.04, { filter: { type: 'bandpass', f: 3000, q: 0.8 } }, { delay: i * 0.025 * (1 - i * 0.05), detail: i > 3 })),
        // jelly bells and a cascade of cards
        win: ({ r, deg }) => [
            ...[0, 2, 4, 7, 9].flatMap((d, i) => play(INST.wobble('sine', 18, 6), r, deg(d + 7), 0.4, 0.03, { delay: i * 0.09, pan: (i - 2) * 0.15 })),
            ...play(INST.wobble('sine', 24, 5), r, deg(14), 0.9, 0.034, { delay: 0.5 }),
            ...Array.from({ length: 10 }, (_, i) => hiss('white', 'bandpass', 2800 * jitter(150, r), 0.012, 0.01, {}, { delay: 0.5 + i * 0.035, detail: i > 4 })),
        ],
        // a wobbling jelly trumpet
        horn: ({ deg }) => [osc(deg(4), 0.5, 0.03, { wave: 'horn', vib: { rate: 7, cents: 45 }, attack: 0.03, hold: 0.35, filter: { type: 'lowpass', f: 1600 } })],
        // the lounge door and its bead curtain
        door: ({ r }) => [...thump(120, 0.025, { dur: 0.1 }), ...rattle(r, MAT.plastic, 2800, 8, 0.008, { gap: 0.025, shrink: 1, fade: 0.85, spread: 300, delay: 0.05 })],
    },
};

const blackjack: SceneProfile = {
    id: 'blackjack', room: ROOMS.carpet, send: 0.12, tilt: { low: 1, high: -2 }, deg: mode(174.6, MAJOR),
    tone: { sine: INST.fm(1, 0.9, 0.15), triangle: INST.fm(1, 0.6, 0.1), square: INST.vibes(), sawtooth: INST.brass(2.5) },
    noise: noiseStyle({ color: 'pink', type: 'lowpass', widen: 0.7 }),
    cues: {
        // good shoes on thick carpet
        step: (c) => [...puff(450, 0.05, 0.014, { pan: side(c) }), ...thump(140, 0.006, { dur: 0.04, lp: 220, pan: side(c) })],
        jump: () => whoosh(700, 1600, 0.12, 0.022),
        // sinking into a plush stool
        land: () => [...thump(100, 0.024, { lp: 260 }), ...puff(1200, 0.12, 0.014, { to: 400, swell: 0.15 })],
        // a clay chip set down on felt
        click: ({ j }) => [...hit(MAT.clay, 2100 * j(20), 0.02, { ring: 0.7 }), ...puff(800, 0.015, 0.008, { swell: 0.05 })],
        // a card sliding across the felt
        pop: ({ r }) => [{ noise: 'pink', dur: 0.08, vol: 0.05, attack: 0.02, filter: { type: 'bandpass', f: 1800 * between(r, 0.92, 1.08), to: 1200, q: 0.9 } }, ...tick(3800, 0.014, { delay: 0.075 })],
        // a stack of chips knocked over
        die: ({ r }) => rattle(r, MAT.clay, 2400, 6, 0.032, { gap: 0.05, shrink: 0.8 }),
        // a riffle shuffle
        spawn: ({ r }) => Array.from({ length: 10 }, (_, i) => tick(3000 * jitter(80, r), 0.04, { delay: i * 0.018, dur: 0.01, q: 0.8, detail: i % 3 === 2 })).flat(),
        // an electric-piano chord and a stack of chips
        win: ({ r, deg }) => [
            ...[0, 2, 4, 6].flatMap((d, i) => play(INST.fm(1, 0.9, 0.15), r, deg(d + 7), 1.1, 0.03, { delay: i * 0.03, pan: (i - 1.5) * 0.15 })),
            ...rattle(r, MAT.clay, 2300, 6, 0.016, { gap: 0.06, shrink: 0.9, fade: 0.9, delay: 0.25 }),
        ],
        // the dealer's desk bell
        horn: () => bell(2000, 0.9, 0.024, { ratio: 2.76, index: 1.6 }),
        // a heavy padded door
        door: () => [...thump(90, 0.036, { lp: 300 }), ...puff(1500, 0.18, 0.012, { swell: 0.4 }), ...hit(MAT.metal, 1700, 0.008, { delay: 0.14, ring: 0.3 })],
    },
};

const poker: SceneProfile = {
    id: 'poker', room: ROOMS.backroom, send: 0.1, tilt: { low: 2, high: -3 }, deg: mode(146.8, DORIAN),
    tone: { sine: INST.vibes(), triangle: INST.vibes(), square: INST.breath('reed', 0.2), sawtooth: INST.pluck('sawtooth', 4, 1.2) },
    noise: noiseStyle({ color: 'brown' }),
    cues: {
        // old boards, now and then a creak
        // leather soles on old boards
        step: (c) => [...tick(1700 * between(c.r, 0.9, 1.1), 0.012, { q: 0.9, dur: 0.01, pan: side(c) }), ...hit(MAT.wood, 340 * between(c.r, 0.92, 1.08), 0.008, { ring: 0.7, pan: side(c) }), ...(c.r() < 0.1 ? creak(95, 0.14, 0.005, { pan: side(c) }) : [])],
        // a chair shifting
        jump: () => whoosh(300, 900, 0.14, 0.016),
        // dropping into a creaky chair
        land: ({ r }) => [...hit(MAT.hollow, 115 * between(r, 0.95, 1.05), 0.022), ...creak(105, 0.16, 0.007, { delay: 0.03 })],
        // a riffle of chips between the fingers
        click: ({ r, rep }) => [0, 1, ...(rep ? [] : [2])].flatMap((i) => hit(MAT.clay, between(r, 2500, 2950), 0.013 - i * 0.002, { delay: i * 0.022 })),
        // a card snapped face down, muffled
        pop: ({ r }) => [hiss('white', 'bandpass', 2200 * between(r, 0.92, 1.08), 0.022, 0.045, { filter: { type: 'bandpass', f: 2200, q: 0.8 } }), ...puff(600, 0.035, 0.026, { swell: 0.05 })],
        // a chair scraping back
        die: () => [hiss('grit', 'bandpass', 700, 0.35, 0.02, { trem: { rate: 35, depth: 0.8 }, attack: 0.03 }), ...thump(80, 0.03, { delay: 0.32 })],
        // chips stacked up
        spawn: ({ r }) => [0, 1, 2, 3].flatMap((i) => hit(MAT.clay, 2300 * Math.pow(1.04, i) * jitter(20, r), 0.014, { delay: i * 0.06 })),
        // the pot sliding over: chips, a bass note and the vibes
        win: ({ r, deg }) => [
            ...Array.from({ length: 14 }, () => hit(MAT.clay, between(r, 2100, 3000), between(r, 0.006, 0.014), { delay: r() * 0.5, pan: between(r, -0.4, 0.4), detail: r() < 0.4 })).flat(),
            osc(deg(0) * 0.5, 0.7, 0.05, { attack: 0.01, filter: { type: 'lowpass', f: 400 } }, { delay: 0.1 }),
            ...[0, 2, 4, 6, 8].flatMap((d, i) => play(INST.vibes(), r, deg(d + 7), 1.1, 0.022, { delay: 0.12 + i * 0.02, pan: (i - 2) * 0.12 })),
        ],
        // a muted trumpet, a little blue
        horn: ({ deg }) => [osc(deg(4) * 0.97, 0.55, 0.028, { f2: deg(4), glide: 0.12, wave: 'horn', vib: { rate: 5, cents: 15 }, attack: 0.03, hold: 0.4, filter: { type: 'lowpass', f: 700 } })],
        door: () => [...creak(120, 0.2, 0.01), ...hit(MAT.hollow, 150, 0.026, { delay: 0.18 })],
    },
};

const roulette: SceneProfile = {
    id: 'roulette', room: ROOMS.ballroom, send: 0.15, tilt: { low: 0, high: 1.5 }, deg: mode(293.7, LYDIAN),
    tone: { sine: INST.fm(4, 0.5, 0.05), triangle: INST.pluck('triangle', 10, 2), square: INST.pluck('square', 7, 1.6), sawtooth: INST.brass(5) },
    noise: noiseStyle({ color: 'white', ring: 0.25 }),
    cues: {
        // heels on marble
        step: (c) => [...hit(MAT.stone, 1900 * between(c.r, 0.93, 1.07), 0.01, { pan: side(c) }), ...thump(160, 0.004, { dur: 0.03, pan: side(c), noise: 0 })],
        jump: () => whoosh(900, 2400, 0.14, 0.028, { q: 1.2 }),
        land: ({ r }) => [...thump(110, 0.022), ...hit(MAT.stone, 900 * between(r, 0.95, 1.05), 0.01)],
        // the wheel's frets ticking past
        click: ({ j }) => { const k = j(15); return [...hit(MAT.wood, 2600 * k, 0.01, { ring: 0.4 }), ...hit(MAT.metal, 4100 * k, 0.006, { ring: 0.2 })]; },
        // the ball bouncing to rest in a pocket
        pop: ({ r }) => rattle(r, MAT.clay, 3000, 6, 0.022, { gap: 0.07, shrink: 0.7, fade: 0.75 }),
        // the ball skittering off the rim
        die: ({ r }) => [...rattle(r, MAT.clay, 2600, 8, 0.03, { gap: 0.04, shrink: 1.12, fade: 0.82 }), ...thump(120, 0.02, { delay: 0.5 })],
        // the wheel whirring
        spawn: () => [hiss('white', 'bandpass', 1200, 0.5, 0.04, { trem: { rate: 22, depth: 0.6 }, attack: 0.08 }), ...tick(2600, 0.01, { delay: 0.46 })],
        // a celesta in a big room, and applause
        win: ({ r, deg }) => [
            ...[0, 2, 4, 3, 5, 7, 9].flatMap((d, i) => chime(deg(d + 7), 0.7, 0.022, { delay: i * 0.07, pan: (i - 3) * 0.1 })),
            ...chime(deg(14), 1.4, 0.026, { delay: 0.5 }),
            ...applause(r, 1.3, 18, 0.014, { delay: 0.3 }),
        ],
        // a tubular chime
        horn: ({ deg }) => bell(deg(4), 1.2, 0.03, { ratio: 2.76, index: 1.4 }),
        // brass handles on a double door
        door: () => [...hit(MAT.metal, 900, 0.012, { ring: 0.5 }), ...hit(MAT.hollow, 130, 0.03, { delay: 0.02 })],
    },
};

const smash: SceneProfile = {
    id: 'smash', room: ROOMS.gym, send: 0.15, tilt: { low: -1, high: 2 }, deg: mode(164.8, MIXO),
    tone: { sine: INST.keyed('sine', 0.3, 3000), triangle: INST.pluck('triangle', 9, 2), square: INST.pluck('square', 10, 2), sawtooth: INST.pluck('sawtooth', 10, 2) },
    noise: noiseStyle({ color: 'white', click: 0.3 }),
    cues: {
        // sneakers on a sprung floor, the odd squeak
        step: (c) => [...thump(140, 0.006, { dur: 0.04, pan: side(c) }), ...hit(MAT.hollow, 210 * between(c.r, 0.94, 1.06), 0.006, { pan: side(c) }), ...(c.r() < 0.3 ? squeak(between(c.r, 2200, 3000), 0.06, 0.006, { pan: side(c) }) : [])],
        jump: ({ j }) => [...squeak(2600 * j(20), 0.07, 0.012, { rise: 1.3 }), ...whoosh(800, 2000, 0.1, 0.012)],
        land: ({ r }) => [...hit(MAT.hollow, 95 * between(r, 0.95, 1.05), 0.026), ...squeak(2400, 0.05, 0.006, { rise: 0.9, delay: 0.01 })],
        // a racket's strings
        click: ({ j }) => { const k = j(15); return [...hit(MAT.metal, 1900 * k, 0.01, { ring: 0.25 }), ...tick(4000, 0.008), hiss('white', 'bandpass', 1150 * k, 0.05, 0.012, { filter: { type: 'bandpass', f: 1150 * k, q: 30 } })]; },
        // the shuttle: thok-ping
        pop: ({ j }) => { const k = j(15); return [...tick(2200 * k, 0.026, { q: 0.8, dur: 0.01 }), ...hit(MAT.plastic, 1300 * k, 0.012), hiss('white', 'bandpass', 2100 * k, 0.06, 0.01, { filter: { type: 'bandpass', f: 2100 * k, q: 35 } })]; },
        // a swing and a miss, onto the floor
        die: ({ r }) => [...whoosh(2400, 400, 0.25, 0.02), ...hit(MAT.hollow, 85 * between(r, 0.95, 1.05), 0.04, { delay: 0.24 })],
        // a synth sweep
        spawn: () => [osc(110, 0.28, 0.018, { wave: 'sawtooth', filter: { type: 'lowpass', f: 300, to: 4000, q: 4 }, attack: 0.05 })],
        // the buzzer, then a synth stab over the crowd
        win: ({ r, deg }) => [
            ...buzzer(196, 0.25, 0.016),
            ...[0, 2, 4, 6].flatMap((d, i) => play(INST.pluck('sawtooth', 12, 2.5), r, deg(d + 7), 0.5, 0.02, { delay: 0.3 + i * 0.008, pan: (i - 1.5) * 0.15 })),
            ...play(INST.pluck('sawtooth', 12, 2.5), r, deg(14), 0.9, 0.022, { delay: 0.56 }),
            ...crowd(r, 1.3, 0.024, { delay: 0.3 }),
        ],
        horn: () => buzzer(196, 0.55, 0.026),
        // a push-bar door
        door: () => [...hit(MAT.metal, 600, 0.014, { ring: 0.4 }), ...thump(100, 0.03)],
    },
};

const wings: SceneProfile = {
    id: 'wings', room: ROOMS.sky, send: 0.08, tilt: { low: 2, high: -1 }, deg: mode(220, MIXO),
    tone: { sine: INST.plain('sine'), triangle: INST.plain('triangle', 3000), square: INST.chip('pulse', 4000), sawtooth: INST.brass(4) },
    noise: noiseStyle({ color: 'pink', swell: 0.25 }),
    cues: {
        // a steel deck
        step: (c) => [...hit(MAT.metal, 420 * between(c.r, 0.95, 1.05), 0.006, { ring: 0.3, pan: side(c) }), ...thump(120, 0.006, { dur: 0.04, pan: side(c) })],
        // the afterburner
        jump: () => [{ noise: 'pink', dur: 0.35, vol: 0.03, attack: 0.05, filter: { type: 'lowpass', f: 300, to: 2000 } }, ...thump(60, 0.015, { dur: 0.3, noise: 0 })],
        // the landing gear: clunk and hiss
        land: () => [...thump(70, 0.03), ...hit(MAT.metal, 350, 0.012, { ring: 0.5 }), hiss('white', 'highpass', 4000, 0.15, 0.006, {}, { delay: 0.04 })],
        // a cockpit toggle
        click: ({ j }) => [...hit(MAT.metal, 2900 * j(12), 0.012, { ring: 0.12 }), ...thump(250, 0.008, { dur: 0.02, noise: 0 })],
        // a flare: pop and sizzle
        pop: () => [...tick(1500, 0.05, { dur: 0.012 }), ...thump(200, 0.012, { dur: 0.04, noise: 0.6, lp: 1200 }), ...crackle(3200, 0.3, 0.03)],
        // an explosion
        die: () => [{ noise: 'brown', dur: 0.9, vol: 0.06, filter: { type: 'lowpass', f: 1200, to: 120 } }, ...crackle(2000, 0.7, 0.016, { delay: 0.05 }), ...thump(55, 0.04, { dur: 0.4, noise: 0 })],
        // the canopy closing
        spawn: () => [hiss('white', 'highpass', 3500, 0.2, 0.01, { attack: 0.04 }), ...hit(MAT.metal, 300, 0.016, { delay: 0.2, ring: 0.6 }), ...thump(90, 0.02, { delay: 0.2 })],
        // a flyby, then brass
        win: ({ deg }) => [
            { noise: 'pink', dur: 0.7, vol: 0.04, attack: 0.4, filter: { type: 'bandpass', f: 500, to: 1800, q: 0.8, glide: 0.4 } },
            osc(260, 0.8, 0.012, { f2: 170, wave: 'sawtooth', filter: { type: 'lowpass', f: 900 }, attack: 0.3 }),
            ...[0, 4, 7].flatMap((d, i) => brass(deg(d + 7), 0.8, 0.018, { delay: 0.55 + i * 0.01, open: 6 })),
            ...brass(deg(0), 0.9, 0.02, { delay: 0.55 }),
            ...crackle(5000, 0.3, 0.004, { delay: 0.1, detail: true }),
        ],
        // a klaxon
        horn: () => [0, 0.3].flatMap((t) => [osc(300, 0.26, 0.024, { f2: 420, wave: 'sawtooth', hold: 0.2, filter: { type: 'lowpass', f: 1400 } }, { delay: t })]),
        // a hatch
        door: () => [...hit(MAT.metal, 260, 0.024, { ring: 0.8 }), hiss('white', 'highpass', 3000, 0.12, 0.006, {}, { delay: 0.05 })],
    },
};

const beds: SceneProfile = {
    id: 'beds', room: ROOMS.island, send: 0.08, tilt: { low: 1, high: 0 }, deg: mode(130.8, PENTA),
    tone: { sine: INST.mallet(MAT.stone, 0.3), triangle: INST.plain('triangle'), square: INST.chip('square', 3500), sawtooth: INST.brass(4) },
    noise: noiseStyle({ color: 'white', grain: 0.5 }),
    cues: {
        // on blocks
        step: (c) => [...hit(MAT.stone, (300 + c.r() * 80), 0.01, { ring: 0.7, pan: side(c) }), hiss('grit', 'bandpass', 1600, 0.03, 0.006, {}, { pan: side(c) })],
        // pushing off a block
        jump: ({ j }) => [hiss('grit', 'bandpass', 1400, 0.03, 0.012), ...whoosh(500 * j(20), 1300, 0.11, 0.02)],
        land: ({ r }) => [...thump(90, 0.028), ...hit(MAT.stone, 220 * between(r, 0.94, 1.06), 0.014)],
        // setting a block down
        click: ({ j }) => { const k = j(15); return [...hit(MAT.stone, 420 * k, 0.018), hiss('grit', 'bandpass', 1800, 0.02, 0.008)]; },
        // a block crumbling
        pop: ({ r }) => [...crackle(2500, 0.1, 0.035, { type: 'lowpass' }), hiss('grit', 'bandpass', 900, 0.07, 0.016), ...hit(MAT.stone, 380 * between(r, 0.9, 1.1), 0.012, { ring: 0.5 })],
        // into the void
        die: () => [...whoosh(2000, 200, 0.7, 0.05, { swell: 0.2 }), osc(600, 0.7, 0.016, { f2: 90 })],
        // a crystal shimmer and a rise
        spawn: ({ r, deg }) => [...[7, 9, 11].flatMap((d, i) => chime(deg(d + 5) * jitter(6, r), 0.5, 0.014, { delay: i * 0.06 })), ...whoosh(400, 3000, 0.3, 0.008, { swell: 0.8 })],
        // timpani, then brass in fifths
        win: ({ deg }) => [
            ...hit(MAT.skin, 98, 0.05), ...thump(65, 0.03, { dur: 0.3, noise: 0.4 }), ...hit(MAT.skin, 98, 0.04, { delay: 0.18 }),
            ...brass(deg(0) * 2, 0.3, 0.022, { delay: 0.3 }), ...brass(deg(3) * 2, 0.3, 0.02, { delay: 0.3 }),
            ...brass(deg(5) * 2, 0.9, 0.024, { delay: 0.6, open: 6 }), ...brass(deg(8) * 2, 0.9, 0.02, { delay: 0.6, open: 6 }),
            ...hit(MAT.skin, 73, 0.05, { delay: 0.6, ring: 1.6 }),
        ],
        // a war horn
        horn: () => [osc(98, 0.8, 0.034, { wave: 'horn', attack: 0.1, hold: 0.6, filter: { type: 'lowpass', f: 300, to: 1200, glide: 0.3 } }), osc(147, 0.8, 0.018, { wave: 'horn', attack: 0.12, hold: 0.6, filter: { type: 'lowpass', f: 300, to: 1100, glide: 0.3 } })],
        // a wooden trapdoor
        door: () => [...creak(130, 0.12, 0.008), ...hit(MAT.hollow, 160, 0.03, { delay: 0.1 })],
    },
};

const chess: SceneProfile = {
    id: 'chess', room: ROOMS.study, send: 0.11, tilt: { low: 2, high: -2.5 }, deg: mode(261.6, MAJOR),
    tone: { sine: INST.mallet(MAT.wood, 0.18), triangle: INST.felt(), square: INST.breath('reed', 0.22), sawtooth: INST.felt('horn') },
    noise: noiseStyle({ color: 'pink', type: 'lowpass' }),
    cues: {
        // slippers on the study's boards
        step: (c) => [...puff(500, 0.04, 0.01, { pan: side(c) }), ...hit(MAT.wood, 260 * between(c.r, 0.93, 1.07), 0.006, { ring: 0.5, pan: side(c) })],
        // lifting a piece off the felt
        jump: () => [...whoosh(900, 1600, 0.08, 0.024, { swell: 0.3 }), ...tick(1200, 0.004)],
        land: ({ r }) => [...hit(MAT.wood, 210 * between(r, 0.96, 1.04), 0.024, { ring: 1.3 }), ...hit(MAT.wood, 1100, 0.006)],
        // a boxwood piece set on the board, felt underneath
        click: ({ j }) => { const k = j(14); return [...hit(MAT.wood, 720 * k, 0.02, { ring: 1.1 }), ...thump(180 * k, 0.01, { dur: 0.03, noise: 0.3, lp: 600 })]; },
        // a capture: slide, knock
        pop: ({ r }) => [{ noise: 'pink', dur: 0.08, vol: 0.016, attack: 0.03, filter: { type: 'bandpass', f: 1500, q: 0.9 } }, ...hit(MAT.wood, 900 * between(r, 0.95, 1.05), 0.016, { delay: 0.07 })],
        // a piece toppling and rolling to a stop
        die: ({ r }) => [...hit(MAT.wood, 600, 0.026), ...rattle(r, MAT.wood, 800, 6, 0.016, { gap: 0.06, shrink: 0.82, fade: 0.72, delay: 0.08 })],
        // the board being set
        spawn: ({ r }) => Array.from({ length: 8 }, (_, i) => hit(MAT.wood, between(r, 600, 900), 0.012, { delay: i * 0.045 + r() * 0.01, detail: i > 3 })).flat(),
        // the study clock chiming, over a soft chord
        win: ({ r, deg }) => [
            ...[4, 2, 0].flatMap((d, i) => bell(deg(d + 7), 1.1, 0.024, { delay: i * 0.28, ratio: 2, index: 1.1 })),
            ...bell(deg(4), 1.6, 0.03, { delay: 0.84, ratio: 2, index: 1.4 }),
            ...[0, 2, 4].flatMap((d, i) => play(INST.felt(), r, deg(d), 1.4, 0.02, { delay: 0.84 + i * 0.015 })),
        ],
        // the chess clock: clack, then tick-tock
        horn: () => [...hit(MAT.plastic, 1100, 0.024), ...hit(MAT.metal, 2600, 0.008, { ring: 0.2 }), ...tick(3500, 0.006, { delay: 0.25 }), ...tick(2800, 0.006, { delay: 0.5 })],
        door: ({ r }) => [...creak(150, 0.25, 0.014, { res: 800 }), ...thump(110, 0.03, { delay: 0.22 }), ...hit(MAT.wood, 420 * between(r, 0.95, 1.05), 0.012, { delay: 0.22 })],
    },
};

const gum: SceneProfile = {
    id: 'gum', room: ROOMS.clouds, send: 0.16, tilt: { low: -2, high: 1 }, deg: mode(440, PENTA),
    tone: { sine: INST.breath('sine', 0.15), triangle: INST.mallet(MAT.tine, 0.6), square: INST.breath('triangle', 0.3), sawtooth: INST.felt('horn') },
    noise: noiseStyle({ color: 'pink', grain: 0.25 }),
    cues: {
        // pattering on a cloud
        step: (c) => [...puff(700, 0.05, 0.009, { pan: side(c) }), ...bubble(900 * between(c.r, 0.9, 1.1), 0.003, { pan: side(c), dur: 0.02 })],
        jump: ({ j }) => [...puff(1200, 0.12, 0.014), ...bubble(300 * j(30), 0.02, { rise: 1.8, dur: 0.1 })],
        land: ({ r }) => [{ noise: 'pink', dur: 0.12, vol: 0.026, attack: 0.03, filter: { type: 'lowpass', f: 1100, to: 400 } }, osc(140 * between(r, 0.95, 1.05), 0.1, 0.008, { f2: 100 })],
        // a snap of bubble gum
        click: ({ j }) => [...tick(2200, 0.012, { q: 1 }), ...bubble(1400 * j(25), 0.014, { rise: 1.3, dur: 0.025 })],
        // a bubble popping: a crack and the ring of it bursting
        pop: ({ j }) => { const k = j(35); return [...tick(4000, 0.04, { dur: 0.004, q: 0.6 }), ...bubble(650 * k, 0.03, { rise: 2.6, dur: 0.035 }), ...puff(3000, 0.05, 0.006, { swell: 0.1 })]; },
        // a balloon sputtering out
        die: () => [osc(700, 0.5, 0.02, { f2: 250, vib: { rate: 24, cents: 150 } }), hiss('pink', 'highpass', 2500, 0.5, 0.01)],
        // an egg cracking open with a sparkle
        spawn: ({ r, deg }) => [...crackle(3000, 0.06, 0.02), ...crackle(2500, 0.08, 0.018, { delay: 0.12 }), ...[0, 2, 4].flatMap((d, i) => chime(deg(d + 5) * jitter(5, r), 0.5, 0.012, { delay: 0.2 + i * 0.05 }))],
        // a music box, and a sparkle of air
        win: ({ r, deg }) => [
            ...[0, 2, 4, 1, 3, 5, 7].flatMap((d, i) => play(INST.mallet(MAT.tine, 0.8), r, deg(d + 5), 0.6, 0.026, { delay: i * 0.1, pan: (i - 3) * 0.1 })),
            ...play(INST.mallet(MAT.tine, 0.8), r, deg(10), 1.2, 0.03, { delay: 0.7 }),
            ...whoosh(2000, 6000, 0.8, 0.006, { delay: 0.3, swell: 0.6 }),
        ],
        // a party blower unfurling
        horn: () => [...kazoo(520, 0.4, 0.03, { f2: 560 }), hiss('white', 'bandpass', 3500, 0.38, 0.008, { trem: { rate: 26, depth: 0.7 } })],
        // a bubble door wobbling open
        door: () => [osc(300, 0.25, 0.022, { vib: { rate: 8, cents: 100 } }), ...puff(900, 0.2, 0.01)],
    },
};

const defense: SceneProfile = {
    id: 'defense', room: ROOMS.keep, send: 0.15, tilt: { low: 2, high: -1 }, deg: mode(146.8, DORIAN),
    tone: { sine: INST.fm(1.4, 0.7, 0.1), triangle: INST.breath('triangle', 0.3), square: INST.pluck('square', 12, 2.5), sawtooth: INST.brass(4.5) },
    noise: noiseStyle({ color: 'brown', ring: 0.15 }),
    cues: {
        // armoured feet and a jingle of mail
        step: (c) => [...thump(110 * between(c.r, 0.93, 1.07), 0.008, { dur: 0.05, pan: side(c) }), ...rattle(c.r, MAT.metal, 3600, 3, 0.002, { gap: 0.015, shrink: 1, pan: side(c) })],
        // a cloak swirling, the mail jingling
        jump: ({ r }) => [...whoosh(400, 1100, 0.15, 0.02), ...rattle(r, MAT.metal, 3400, 3, 0.004, { gap: 0.02, shrink: 1, delay: 0.02 })],
        // armour clanks down
        land: ({ r }) => [...hit(MAT.metal, 380 * between(r, 0.95, 1.05), 0.013, { ring: 0.5 }), ...thump(90, 0.02)],
        // a sword hilt tapped on a buckle
        click: ({ j }) => [...hit(MAT.metal, 1500 * j(15), 0.012, { ring: 0.3 }), ...puff(900, 0.02, 0.008, { swell: 0.05 })],
        // a coin purse
        pop: ({ r }) => rattle(r, MAT.metal, 3100, 4, 0.014, { gap: 0.035, shrink: 0.9, spread: 200 }),
        // a shield dropped
        die: ({ r }) => [...hit(MAT.metal, 260, 0.03, { ring: 1.2 }), ...rattle(r, MAT.metal, 700, 5, 0.014, { gap: 0.07, shrink: 0.8, delay: 0.05 })],
        // a summoning: chimes swelling up out of nothing
        spawn: ({ deg }) => [...[0, 2, 4].map((d, i): Layer => ({ f: deg(d + 7), dur: 0.6, vol: 0.016, delay: i * 0.07, attack: 0.25, fm: { ratio: 3.5, index: 1, end: 0.3 } })), ...whoosh(300, 2400, 0.5, 0.01, { swell: 0.8 })],
        // heralds, and a bell
        win: ({ deg }) => [
            ...brass(deg(0) * 2, 0.22, 0.024), ...brass(deg(4) * 2, 0.22, 0.02),
            ...brass(deg(0) * 2, 0.22, 0.024, { delay: 0.25 }), ...brass(deg(4) * 2, 0.22, 0.02, { delay: 0.25 }),
            ...brass(deg(7) * 2, 1, 0.028, { delay: 0.5, open: 7 }), ...brass(deg(11) * 2, 1, 0.022, { delay: 0.5, open: 7 }),
            ...bell(deg(0), 1.5, 0.02, { delay: 0.5, ratio: 2.76, index: 1.6 }),
        ],
        // a herald's call from the gate: short, short, long
        horn: ({ deg }) => [...brass(deg(4) * 2, 0.12, 0.026, { open: 7 }), ...brass(deg(4) * 2, 0.12, 0.026, { open: 7, delay: 0.15 }), ...brass(deg(7) * 2, 0.5, 0.03, { open: 8, delay: 0.3 })],
        // the portcullis chain, then it slams
        door: ({ r }) => [...rattle(r, MAT.metal, 450, 10, 0.01, { gap: 0.04, shrink: 1, fade: 0.97 }), ...thump(60, 0.045, { delay: 0.42, dur: 0.2 })],
    },
};

const tower: SceneProfile = {
    id: 'tower', room: ROOMS.shaft, send: 0.12, tilt: { low: 0, high: 1.5 }, deg: mode(233.1, MAJOR),
    tone: { sine: INST.keyed('sine', 0.2, 2400), triangle: INST.mallet(MAT.plastic, 0.4), square: INST.chip('square', 5000), sawtooth: INST.pluck('sawtooth', 8, 2) },
    noise: noiseStyle({ color: 'white', click: 0.2 }),
    cues: {
        // hollow plastic platforms
        step: (c) => hit(MAT.plastic, 380 + c.r() * 60, 0.012, { ring: 1.4, pan: side(c) }),
        // a spring pad
        jump: ({ j }) => [osc(240 * j(20), 0.1, 0.022, { f2: 480, vib: { rate: 30, cents: 60 } }), ...tick(1800, 0.008)],
        land: ({ r }) => [...hit(MAT.plastic, 220 * between(r, 0.95, 1.05), 0.022, { ring: 1.5 }), ...thump(110, 0.012, { dur: 0.05 })],
        // a toy click
        click: ({ j }) => [...hit(MAT.plastic, 1700 * j(15), 0.018), ...tick(4000, 0.008)],
        // a checkpoint
        pop: ({ deg, j }) => [...chime(deg(9) * j(8), 0.35, 0.022), ...tick(2500, 0.008)],
        // zapped
        die: () => [{ f: 700, f2: 100, dur: 0.3, vol: 0.02, fm: { ratio: 2.3, index: 4, end: 1 } }, ...crackle(3000, 0.2, 0.01)],
        // a teleport warble
        spawn: () => [osc(400, 0.3, 0.014, { f2: 1200, vib: { rate: 14, cents: 200 } }), ...whoosh(600, 3000, 0.3, 0.008)],
        // a rising glissando and a cymbal swell
        win: ({ r, deg }) => [
            ...Array.from({ length: 8 }, (_, i) => chime(deg(i + 7), 0.4, 0.018, { delay: i * 0.045, detail: i % 2 === 1 })).flat(),
            ...chime(deg(14), 1.2, 0.026, { delay: 0.4 }),
            hiss('white', 'highpass', 6000, 1, 0.012, { attack: 0.35 }),
            ...play(INST.mallet(MAT.plastic, 0.4), r, deg(0), 0.8, 0.03, { delay: 0.4 }),
        ],
        // an alarm-clock bell
        horn: () => [{ f: 2400, dur: 0.5, vol: 0.02, hold: 0.4, fm: { ratio: 2.76, index: 1.2, end: 1 }, trem: { rate: 28, depth: 0.9 } }],
        // a sliding gate
        door: () => [...whoosh(800, 1400, 0.15, 0.012), ...hit(MAT.plastic, 400, 0.02, { delay: 0.15 })],
    },
};

const wilds: SceneProfile = {
    id: 'wilds', room: ROOMS.forest, send: 0.1, tilt: { low: 2, high: -2 }, deg: mode(164.8, MINPENTA),
    tone: { sine: INST.mallet(MAT.tine, 0.7), triangle: INST.breath('sine', 0.4), square: INST.pluck('square', 4, 1.3), sawtooth: INST.pluck('sawtooth', 3, 1.2) },
    noise: noiseStyle({ color: 'pink', grain: 0.4 }),
    cues: {
        // grass, dirt and now and then gravel
        step: (c) => {
            const gravel = c.r() < 0.3;
            return [...crackle(gravel ? 1300 : 1900, 0.05, (gravel ? 0.05 : 0.034) * between(c.r, 0.8, 1.2), { pan: side(c), type: 'bandpass' }), ...puff(700, 0.04, 0.008, { pan: side(c), swell: 0.1 }), ...thump(90, 0.006, { dur: 0.04, pan: side(c), lp: 250 })];
        },
        // leaves rustling
        jump: () => [...crackle(2600, 0.13, 0.03, { swell: 0.3 }), ...whoosh(600, 1500, 0.12, 0.016)],
        land: ({ r }) => [{ noise: 'brown', dur: 0.1, vol: 0.035, filter: { type: 'lowpass', f: 300 } }, ...thump(80 * between(r, 0.95, 1.05), 0.016), ...crackle(1500, 0.06, 0.01, { type: 'bandpass' })],
        // a twig snapping
        click: ({ r }) => [...tick(2600 * between(r, 0.9, 1.1), 0.06, { dur: 0.006, q: 0.9 }), ...crackle(2500, 0.03, 0.03), ...thump(300, 0.006, { dur: 0.02, noise: 0 })],
        // into the pouch: leather and a wooden toggle
        pop: ({ j }) => [...puff(900, 0.03, 0.022, { swell: 0.1 }), ...hit(MAT.wood, 1300 * j(20), 0.01, { delay: 0.02 })],
        // a heavy fall into leaves
        die: () => [...thump(70, 0.05, { dur: 0.2 }), ...crackle(1800, 0.4, 0.04, { delay: 0.02, type: 'bandpass' })],
        // dawn: a couple of birds
        spawn: ({ r }) => [0, 1, 2].flatMap((i) => [osc(between(r, 2800, 3400), 0.07, 0.008, { f2: between(r, 3800, 4600), vib: { rate: 30, cents: 60 } }, { delay: i * 0.12 + r() * 0.05, pan: between(r, -0.6, 0.6), detail: i === 2 })]),
        // a kalimba over a crackling fire
        win: ({ r, deg }) => [
            ...[0, 1, 2, 3, 4, 3, 5].flatMap((d, i) => play(INST.mallet(MAT.tine, 0.8), r, deg(d + 5), 0.6, 0.028, { delay: i * 0.09, pan: (i - 3) * 0.1 })),
            ...play(INST.mallet(MAT.tine, 0.8), r, deg(10), 1.2, 0.03, { delay: 0.65 }),
            ...crackle(1200, 1.4, 0.014, { swell: 0.4, type: 'bandpass' }),
        ],
        // a conch
        horn: ({ deg }) => breathy(deg(0) * 0.98, 0.7, 0.032, { f2: deg(0), air: 0.5 }),
        // a plank door on rope hinges
        door: () => [...creak(100, 0.3, 0.012, { rate: 18, res: 700 }), ...hit(MAT.hollow, 140, 0.026, { delay: 0.28 })],
    },
};

const brawl: SceneProfile = {
    id: 'brawl', room: ROOMS.arena, send: 0.13, tilt: { low: 2, high: 0 }, deg: mode(196, MIXO),
    tone: { sine: INST.plain('sine'), triangle: INST.plain('triangle'), square: INST.chip('square', 4500), sawtooth: INST.brass(6) },
    noise: noiseStyle({ color: 'white', click: 0.3 }),
    cues: {
        step: (c) => hit(MAT.hollow, 150 * between(c.r, 0.94, 1.06), 0.01, { pan: side(c) }),
        // a cartoon spring
        jump: ({ j }) => [osc(180 * j(20), 0.15, 0.028, { f2: 420, vib: { rate: 20, cents: 80 } }), ...whoosh(600, 1800, 0.1, 0.01)],
        // onto the ring's canvas: a drum-like thud
        land: ({ r }) => [...hit(MAT.skin, 105 * between(r, 0.95, 1.05), 0.04), ...thump(80, 0.018, { noise: 0.3 })],
        // a glove tap
        click: ({ r }) => [...thump(220 * between(r, 0.94, 1.06), 0.02, { dur: 0.03, noise: 0.6, lp: 1200 }), hiss('pink', 'bandpass', 1300, 0.025, 0.034, { attack: 0.001 })],
        // a star popping out
        // a punch landing, and a star popping off it
        pop: ({ deg, j }) => [...thump(260 * j(15), 0.03, { dur: 0.05, noise: 0.6, lp: 1500 }), ...tick(3000, 0.02), ...chime(deg(11) * j(10), 0.2, 0.008, { delay: 0.03 })],
        // launched off the stage, a star twinkling far away
        die: ({ deg }) => [...thump(150, 0.03, { dur: 0.06, lp: 900 }), ...whoosh(300, 3000, 0.4, 0.04, { swell: 0.2 }), ...chime(deg(14), 0.5, 0.01, { delay: 0.45 })],
        // dropping onto the stage
        spawn: () => [...whoosh(2400, 500, 0.2, 0.014), ...thump(80, 0.034, { delay: 0.2 })],
        // a gong over the crowd
        win: ({ r }) => [{ f: 98, dur: 1.8, vol: 0.05, attack: 0.004, fm: { ratio: 1.41, index: 5, end: 0.6 } }, ...thump(55, 0.03, { dur: 0.4 }), ...crowd(r, 1.6, 0.03, { delay: 0.2 })],
        // the ring bell
        horn: () => [0, 0.16, 0.32].flatMap((t) => bell(1500, 0.5, 0.02, { delay: t, ratio: 2.76, index: 1.6 })),
        door: () => [...hit(MAT.metal, 300, 0.02, { ring: 0.6 }), ...thump(90, 0.026)],
    },
};

export const SCENES: Readonly<Record<string, SceneProfile>> = {
    title, menu, town, kart, strike, soccer, prop, camo, cards, smash, wings, beds, chess, gum, defense, blackjack, poker, roulette, tower, wilds, brawl,
};

/** the scene a sound plays in until told otherwise */
export const DEFAULT_SCENE = 'town';

/** a scene's profile; an unknown id plays as the town */
export function sceneProfile(id: string): SceneProfile {
    return Object.prototype.hasOwnProperty.call(SCENES, id) ? SCENES[id]! : SCENES[DEFAULT_SCENE]!;
}

/** the context a cue is built with */
export function cueCtx(p: SceneProfile, r: Rand, rep: boolean, foot: 0 | 1): CueCtx {
    return { r, rep, foot, deg: p.deg, j: (c) => jitter(rep ? c * 2 : c, r) };
}
