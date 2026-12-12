// The sound designer's toolbox, kept free of WebAudio so it can be rendered and measured in Node.
//
// Every sound is described as a list of layers (an oscillator or a burst of coloured noise, each with its own
// envelope, filter sweep, vibrato or flutter); sound.ts turns layers into WebAudio nodes and audio-render.ts renders
// the same description offline for the tests. On top of the layer sit the building blocks the scenes use: struck
// objects with real modal ratios (wood, glass, clay, metal, plastic, stone, skin), thumps, whooshes, squeaks,
// creaks, bubbles, bells, whistles, a page flick and a soft button. Nothing here is a recording.

import { jitter } from './audio-mix';

export type Wave = 'sine' | 'triangle' | 'square' | 'sawtooth' | 'reed' | 'horn' | 'pulse';
/** white: flat hiss; pink: softer, like air; brown: rumble; crackle: sparse grains (sand, leaves, fire); grit: crunchy stepped hiss */
export type NoiseColor = 'white' | 'pink' | 'brown' | 'crackle' | 'grit';
export type FilterKind = 'lowpass' | 'highpass' | 'bandpass' | 'peaking' | 'notch' | 'lowshelf' | 'highshelf' | 'allpass';

/** one oscillator (f set) or one burst of noise (noise set) */
export interface Layer {
    f?: number;
    /** glide to this pitch over `glide` seconds (default: the whole layer) */
    f2?: number | null; glide?: number;
    wave?: Wave;
    noise?: NoiseColor;
    /** frequency modulation: a sine at f * ratio, `index` * f Hz deep, falling to `end` times that depth by the end (a bell, an e-piano) */
    fm?: { ratio: number; index: number; end?: number };
    /** pitch wobble, in cents */
    vib?: { rate: number; cents: number };
    /** level flutter, 0..1 deep (stick-slip creaks, paper, a crowd) */
    trem?: { rate: number; depth: number };
    /** a filter, optionally sweeping to `to` over `glide` seconds (default: the whole layer) */
    filter?: { type: FilterKind; f: number; q?: number; to?: number; glide?: number };
    vol: number; dur: number; delay?: number;
    /** fade-in time (default 4 ms for tones, 1.5 ms for noise) */
    attack?: number;
    /** stay at full level until this long after the start, then fade */
    hold?: number;
    /** added to the sound's own pan */
    pan?: number;
    /** a nicety a phone can skip */
    detail?: boolean;
}

export type Rand = () => number;
export interface Opt { delay?: number; pan?: number; detail?: boolean }

const at = (l: Layer, o: Opt | undefined): Layer => {
    if (!o) return l;
    if (o.delay) l.delay = (l.delay ?? 0) + o.delay;
    if (o.pan) l.pan = (l.pan ?? 0) + o.pan;
    if (o.detail) l.detail = true;
    return l;
};
const each = (ls: Layer[], o: Opt | undefined): Layer[] => { if (o) for (const l of ls) at(l, o); return ls; };
/** a number between a and b */
export const between = (r: Rand, a: number, b: number): number => a + (b - a) * r();

// ---------- materials ----------

/** a struck object's modes: [ratio to the lowest, level, how long it rings relative to the lowest] */
export interface Material {
    modes: readonly (readonly [number, number, number])[];
    /** how long the lowest mode rings, seconds */
    ring: number;
    /** the strike itself: a few ms of noise at this multiple of f, this narrow, this loud */
    tick: number; tickQ: number; tickVol: number;
    /** a lowpass at this multiple of f (soft materials) */
    lp?: number;
    /** the pitch sags this much as it rings (skins, rubber) */
    sag?: number;
}

export const MAT = {
    /** a hardwood block: the free-bar ratios, short */
    wood: { modes: [[1, 1, 1], [2.76, 0.42, 0.5], [5.4, 0.18, 0.28], [8.93, 0.07, 0.16]], ring: 0.07, tick: 2.2, tickQ: 1.1, tickVol: 0.5 },
    /** a hollow plank or box: a boomy cavity mode under the wood */
    hollow: { modes: [[1, 1, 1], [1.98, 0.38, 0.7], [3.07, 0.2, 0.42], [4.7, 0.08, 0.25]], ring: 0.11, tick: 3, tickQ: 0.8, tickVol: 0.4, lp: 9 },
    glass: { modes: [[1, 1, 1], [2.32, 0.5, 0.8], [4.25, 0.28, 0.6], [6.63, 0.14, 0.45]], ring: 0.5, tick: 1.5, tickQ: 2, tickVol: 0.3 },
    /** a small plate or bell: close, clashing ratios */
    metal: { modes: [[1, 1, 1], [1.594, 0.7, 0.9], [2.136, 0.5, 0.75], [2.653, 0.36, 0.6], [3.6, 0.18, 0.4]], ring: 0.32, tick: 1.8, tickQ: 1.6, tickVol: 0.35 },
    /** a clay casino chip or a ceramic tile: hard and very short */
    clay: { modes: [[1, 1, 1], [2.31, 0.45, 0.4], [3.92, 0.22, 0.25]], ring: 0.032, tick: 1.6, tickQ: 1.4, tickVol: 0.7 },
    plastic: { modes: [[1, 1, 1], [1.72, 0.5, 0.5], [3.1, 0.24, 0.3]], ring: 0.045, tick: 2.5, tickQ: 0.9, tickVol: 0.55, lp: 5 },
    stone: { modes: [[1, 1, 1], [2.08, 0.5, 0.5], [3.7, 0.3, 0.3], [5.9, 0.14, 0.2]], ring: 0.03, tick: 3.5, tickQ: 0.7, tickVol: 0.8 },
    /** a drum skin: the membrane's ratios, the pitch sags as it rings */
    skin: { modes: [[1, 1, 1], [1.59, 0.45, 0.6], [2.14, 0.3, 0.45], [2.65, 0.15, 0.3]], ring: 0.16, tick: 6, tickQ: 0.6, tickVol: 0.45, lp: 7, sag: 0.88 },
    /** a thumb-piano tine: a clean note and a glassy, far-off overtone */
    tine: { modes: [[1, 1, 1], [5.42, 0.12, 0.25], [8.9, 0.04, 0.12]], ring: 0.5, tick: 4, tickQ: 1, tickVol: 0.15 },
} as const satisfies Record<string, Material>;

// ---------- building blocks ----------

/** a plain layer */
export function osc(f: number, dur: number, vol: number, more: Partial<Layer> = {}, o?: Opt): Layer {
    return at({ f, dur, vol, ...more }, o);
}

/** a burst of noise through a filter */
export function hiss(color: NoiseColor, type: FilterKind, f: number, dur: number, vol: number, more: Partial<Layer> = {}, o?: Opt): Layer {
    return at({ noise: color, dur, vol, ...more, filter: { type, f, q: 1, ...more.filter } }, o);
}

/** a struck object: the strike's click and its modes, each ringing for its own time */
export function hit(m: Material, f: number, vol: number, o?: Opt & { ring?: number; bright?: number }): Layer[] {
    const ring = m.ring * (o?.ring ?? 1), out: Layer[] = [];
    out.push({ noise: 'white', dur: Math.min(0.012, Math.max(0.004, ring * 0.25)), vol: vol * m.tickVol * (o?.bright ?? 1), filter: { type: 'bandpass', f: Math.min(9000, f * m.tick), q: m.tickQ } });
    m.modes.forEach(([ratio, lvl, decay], i) => {
        const fm = f * ratio;
        if (fm > 15000) return;
        const l: Layer = { f: fm, dur: Math.max(0.012, ring * decay), vol: vol * lvl, attack: 0.0015 };
        if (m.sag) l.f2 = fm * m.sag;
        if (m.lp) l.filter = { type: 'lowpass', f: Math.min(14000, f * m.lp), q: 0.5 };
        if (i > 0 && lvl < 0.3) l.detail = true;
        out.push(l);
    });
    return each(out, o);
}

/** a body hitting something soft: a sagging low tone and a rumble of dark noise */
export function thump(f: number, vol: number, o?: Opt & { dur?: number; drop?: number; noise?: number; lp?: number }): Layer[] {
    const dur = o?.dur ?? 0.12, nv = vol * (o?.noise ?? 0.8);
    const out: Layer[] = [{ f, f2: f * (o?.drop ?? 0.5), dur, vol, attack: 0.002 }];
    if (nv > 0) out.push({ noise: 'brown', dur: dur * 0.8, vol: nv, filter: { type: 'lowpass', f: o?.lp ?? 380, q: 0.7 } });
    return each(out, o);
}

/** air moving: noise through a band that sweeps from `from` to `to`, swelling in */
export function whoosh(from: number, to: number, dur: number, vol: number, o?: Opt & { q?: number; color?: NoiseColor; swell?: number }): Layer[] {
    return each([{ noise: o?.color ?? 'pink', dur, vol, attack: dur * (o?.swell ?? 0.4), filter: { type: 'bandpass', f: from, to, q: o?.q ?? 0.9 } }], o);
}

/** a soft puff of air or a cushion: dark noise that fades in and out */
export function puff(f: number, dur: number, vol: number, o?: Opt & { to?: number; swell?: number }): Layer[] {
    return each([{ noise: 'pink', dur, vol, attack: dur * (o?.swell ?? 0.3), filter: { type: 'lowpass', f, to: o?.to, q: 0.6 } }], o);
}

/** a tiny transient: the click inside every tactile sound */
export function tick(f: number, vol: number, o?: Opt & { q?: number; dur?: number; color?: NoiseColor }): Layer[] {
    return each([{ noise: o?.color ?? 'white', dur: o?.dur ?? 0.006, vol, filter: { type: 'bandpass', f, q: o?.q ?? 1.4 } }], o);
}

/** grains: sand, gravel, leaves, crumbs, a crackling fire */
export function crackle(f: number, dur: number, vol: number, o?: Opt & { type?: FilterKind; swell?: number }): Layer[] {
    return each([{ noise: 'crackle', dur, vol, attack: dur * (o?.swell ?? 0.05), filter: { type: o?.type ?? 'highpass', f, q: 0.7 } }], o);
}

/** rubber on a shiny floor: a fast-wobbling, rising squeal */
export function squeak(f: number, dur: number, vol: number, o?: Opt & { rise?: number; rate?: number; cents?: number }): Layer[] {
    return each([{ f, f2: f * (o?.rise ?? 1.25), dur, vol, wave: 'triangle', attack: dur * 0.2, vib: { rate: o?.rate ?? 55, cents: o?.cents ?? 120 }, filter: { type: 'bandpass', f: f * 1.1, q: 2 } }], o);
}

/** wood or a hinge grinding: a low buzz through a resonance, stuttering as it sticks and slips */
export function creak(f: number, dur: number, vol: number, o?: Opt & { rate?: number; rise?: number; res?: number }): Layer[] {
    return each([{ f, f2: f * (o?.rise ?? 1.18), dur, vol, wave: 'sawtooth', attack: dur * 0.15, hold: dur * 0.6, trem: { rate: o?.rate ?? 28, depth: 0.85 }, filter: { type: 'bandpass', f: o?.res ?? 950, q: 3 } }], o);
}

/** a bubble or a cork: a short tone that shoots up as it resonates */
export function bubble(f: number, vol: number, o?: Opt & { rise?: number; dur?: number }): Layer[] {
    const dur = o?.dur ?? 0.05;
    return each([{ f, f2: f * (o?.rise ?? 2), glide: dur * 0.8, dur, vol, attack: 0.002 }], o);
}

/** a bell (FM: a sine bent by a sine at an inharmonic ratio), with a soft strike */
export function bell(f: number, dur: number, vol: number, o?: Opt & { ratio?: number; index?: number; strike?: number }): Layer[] {
    return each([
        { f, dur, vol, attack: 0.002, fm: { ratio: o?.ratio ?? 1.4, index: o?.index ?? 2.2, end: 0.15 } },
        { noise: 'white', dur: 0.005, vol: vol * (o?.strike ?? 0.25), filter: { type: 'bandpass', f: Math.min(9000, f * 2), q: 1.2 } },
    ], o);
}

/** a bright little chime (a wind chime, a music box, a celesta) */
export function chime(f: number, dur: number, vol: number, o?: Opt): Layer[] {
    return bell(f, dur, vol, { ratio: 3.5, index: 0.9, strike: 0.12, ...o });
}

/** a pea whistle: a pure tone rattling fast, with breath around it */
export function whistle(f: number, dur: number, vol: number, o?: Opt & { rate?: number }): Layer[] {
    return each([
        { f, dur, vol, attack: 0.012, hold: dur * 0.75, vib: { rate: o?.rate ?? 30, cents: 70 } },
        { noise: 'pink', dur, vol: vol * 0.3, attack: 0.01, hold: dur * 0.7, filter: { type: 'bandpass', f, q: 5 } },
    ], o);
}

/** a scoreboard buzzer: two rough waves beating, through a nasal band */
export function buzzer(f: number, dur: number, vol: number, o?: Opt): Layer[] {
    return each([
        { f, dur, vol, wave: 'square', attack: 0.006, hold: dur * 0.85, filter: { type: 'bandpass', f: 720, q: 1.1 } },
        { f: f * 1.007, dur, vol: vol * 0.6, wave: 'sawtooth', attack: 0.006, hold: dur * 0.85, filter: { type: 'bandpass', f: 1300, q: 1.4 } },
    ], o);
}

/** brass: a buzzy wave whose filter opens as it's blown, rather than a fixed tone */
export function brass(f: number, dur: number, vol: number, o?: Opt & { open?: number; dark?: number }): Layer[] {
    return each([{ f, dur, vol, wave: 'sawtooth', attack: 0.03, hold: dur * 0.7, filter: { type: 'lowpass', f: f * (o?.dark ?? 1.4), to: f * (o?.open ?? 6), glide: 0.09, q: 1.1 } }], o);
}

/** breath: a soft tone with air on it (a flute, an ocarina, a conch) */
export function breathy(f: number, dur: number, vol: number, o?: Opt & { wave?: Wave; air?: number; f2?: number }): Layer[] {
    return each([
        { f, f2: o?.f2, dur, vol, wave: o?.wave ?? 'sine', attack: Math.min(0.05, dur * 0.25), hold: dur * 0.6, vib: { rate: 5, cents: 9 } },
        { noise: 'pink', dur, vol: vol * (o?.air ?? 0.35), attack: Math.min(0.04, dur * 0.2), filter: { type: 'bandpass', f: f * 2, q: 3 } },
    ], o);
}

/** a kazoo or a party blower: a buzz through a mouth-like band */
export function kazoo(f: number, dur: number, vol: number, o?: Opt & { f2?: number }): Layer[] {
    return each([
        { f, f2: o?.f2, dur, vol, wave: 'square', attack: 0.015, hold: dur * 0.7, vib: { rate: 6, cents: 25 }, filter: { type: 'bandpass', f: 1100, q: 1.6 } },
        { noise: 'pink', dur, vol: vol * 0.4, attack: 0.02, trem: { rate: 32, depth: 0.6 }, filter: { type: 'bandpass', f: 1800, q: 1.2 } },
    ], o);
}

/** something bouncing to rest (a roulette ball, a dropped coin, a rolling piece): hits closer and closer together */
export function rattle(r: Rand, m: Material, f: number, n: number, vol: number, o?: Opt & { gap?: number; shrink?: number; fade?: number; spread?: number }): Layer[] {
    const out: Layer[] = [];
    let t = 0, gap = o?.gap ?? 0.08, v = vol;
    for (let i = 0; i < n; i++) {
        out.push(...hit(m, f * jitter(o?.spread ?? 60, r), v, { delay: t, detail: i > 2 ? true : undefined }));
        t += gap * (0.85 + r() * 0.3); gap *= o?.shrink ?? 0.75; v *= o?.fade ?? 0.78;
    }
    return each(out, o);
}

/** a crowd: three bands of breath, each swelling and surging at its own pace */
export function crowd(r: Rand, dur: number, vol: number, o?: Opt): Layer[] {
    return each([450, 1050, 2300].map((f, i): Layer => ({
        noise: 'pink', dur, vol: vol * [1, 0.8, 0.45][i]!, attack: dur * between(r, 0.25, 0.4), hold: dur * 0.55,
        trem: { rate: between(r, 3, 8), depth: 0.35 }, filter: { type: 'bandpass', f: f * jitter(80, r), q: 1.3 }, pan: (i - 1) * 0.3,
    })), o);
}

/** applause: claps at random moments */
export function applause(r: Rand, dur: number, n: number, vol: number, o?: Opt): Layer[] {
    const out: Layer[] = [];
    for (let i = 0; i < n; i++) out.push(...tick(between(r, 1200, 2600), vol * between(r, 0.5, 1), { delay: r() * dur, dur: 0.012, q: 0.9, pan: between(r, -0.6, 0.6), detail: i > 6 ? true : undefined }));
    return each(out, o);
}

/** a page turning: a flutter of crisp paper and the soft slap of it landing */
export function flick(r: Rand, vol: number, o?: Opt & { stiff?: number }): Layer[] {
    const stiff = o?.stiff ?? 1, base = between(r, 4200, 5200) * stiff;
    const out: Layer[] = [];
    let t = 0;
    for (let i = 0; i < 3; i++) {
        out.push({ noise: 'white', dur: 0.014 - i * 0.002, vol: vol * [1, 0.62, 0.36][i]!, delay: t, attack: 0.002, filter: { type: 'bandpass', f: base * [1, 0.8, 0.62][i]!, q: 0.8 } });
        t += between(r, 0.011, 0.018) / stiff;
    }
    out.push({ noise: 'pink', dur: 0.05, vol: vol * 0.35, delay: t, attack: 0.01, filter: { type: 'lowpass', f: 1100, q: 0.5 } });
    return each(out, o);
}

/** a soft physical button: a muffled press, a little body, and the quiet click of it coming back up */
export function button(r: Rand, vol: number, o?: Opt & { firm?: number }): Layer[] {
    const firm = o?.firm ?? 1, v = vol * between(r, 0.9, 1.05);
    return each([
        { noise: 'pink', dur: 0.012, vol: v, attack: 0.001, filter: { type: 'lowpass', f: 1400 * firm, q: 0.7 } },
        { f: 175 * firm * between(r, 0.96, 1.04), f2: 125 * firm, dur: 0.03, vol: v * 0.35, attack: 0.001 },
        { noise: 'white', dur: 0.005, vol: v * 0.32, delay: between(r, 0.04, 0.055), filter: { type: 'bandpass', f: 2600 * firm, q: 1.2 } },
    ], o);
}

/** a splash: water thrown up, then droplets falling back */
export function splash(r: Rand, vol: number, o?: Opt & { size?: number }): Layer[] {
    const s = o?.size ?? 1, out: Layer[] = [
        { noise: 'brown', dur: 0.35 * s, vol, attack: 0.004, filter: { type: 'lowpass', f: 2200, to: 260, q: 0.6 } },
        { noise: 'crackle', dur: 0.4 * s, vol: vol * 0.5, delay: 0.05, attack: 0.08, filter: { type: 'highpass', f: 2600, q: 0.7 } },
    ];
    for (let i = 0; i < 3; i++) out.push(...bubble(between(r, 500, 1100), vol * 0.25, { delay: 0.12 + r() * 0.3 * s, dur: 0.03, rise: 1.8, detail: i > 0 ? true : undefined }));
    return each(out, o);
}

// ---------- instruments: how tone() sounds in a scene ----------

/** a note asked for with tone(): the pitch (and glide) are the game's and are kept */
export interface Note { f: number; f2: number | null; dur: number; vol: number; delay: number }
export type Instrument = (n: Note, r: Rand) => Layer[];

const glide = (n: Note, ratio = 1): number | null => n.f2 ? n.f2 * ratio : null;

export const INST = {
    /** the wave as asked, optionally darkened */
    plain: (wave: Wave, lp?: number, attack?: number): Instrument => (n) => [{ f: n.f, f2: glide(n), dur: n.dur, vol: n.vol, wave, delay: n.delay, attack: attack ?? Math.min(0.006, n.dur * 0.25), filter: lp ? { type: 'lowpass', f: Math.max(lp, n.f * 1.5), q: 0.5 } : undefined }],
    /** a struck bar of some material, tuned to the note */
    mallet: (m: Material, partials = 0.25): Instrument => (n) => {
        const out: Layer[] = [{ f: n.f, f2: glide(n), dur: n.dur, vol: n.vol, delay: n.delay, attack: 0.0025 }];
        m.modes.slice(1).forEach(([ratio, lvl, decay]) => {
            if (n.f * ratio > 15000) return;
            out.push({ f: n.f * ratio, f2: glide(n, ratio), dur: Math.max(0.015, Math.min(n.dur, m.ring * 3) * decay * 0.5), vol: n.vol * lvl * partials, delay: n.delay, attack: 0.0015, detail: lvl < 0.3 });
        });
        out.push({ noise: 'white', dur: 0.005, vol: n.vol * m.tickVol * 0.3, delay: n.delay, filter: { type: 'bandpass', f: Math.min(9000, n.f * m.tick), q: m.tickQ } });
        return out;
    },
    /** FM: a light index keeps the note's pitch clear (an e-piano at ratio 1, a celesta at 4, steel at 2) */
    fm: (ratio: number, index: number, end = 0.1, wave: Wave = 'sine'): Instrument => (n) => [{ f: n.f, f2: glide(n), dur: n.dur, vol: n.vol, wave, delay: n.delay, attack: 0.003, fm: { ratio, index, end } }],
    /** a plucked string: bright at the pluck, mellowing as it rings */
    pluck: (wave: Wave, bright = 8, settle = 1.5): Instrument => (n) => [{ f: n.f, f2: glide(n), dur: n.dur, vol: n.vol, wave, delay: n.delay, attack: 0.002, filter: { type: 'lowpass', f: Math.min(16000, n.f * bright), to: n.f * settle, glide: Math.max(0.02, n.dur * 0.45), q: 0.9 } }],
    /** breath on the note (a flute, a clarinet, an ocarina) */
    breath: (wave: Wave = 'sine', air = 0.25): Instrument => (n) => [
        { f: n.f, f2: glide(n), dur: n.dur, vol: n.vol, wave, delay: n.delay, attack: Math.min(0.03, n.dur * 0.3), hold: n.dur * 0.5, filter: wave === 'sine' ? undefined : { type: 'lowpass', f: n.f * 3, q: 0.6 } },
        { noise: 'pink', dur: n.dur, vol: n.vol * air, delay: n.delay, attack: Math.min(0.02, n.dur * 0.3), filter: { type: 'bandpass', f: n.f * 2, q: 4 }, detail: true },
    ],
    /** felt hammers: round, dark and close */
    felt: (wave: Wave = 'triangle'): Instrument => (n) => [{ f: n.f, f2: glide(n), dur: n.dur, vol: n.vol, wave, delay: n.delay, attack: Math.min(0.012, n.dur * 0.3), filter: { type: 'lowpass', f: n.f * 2.5, q: 0.4 } }],
    /** an arcade chip: the raw wave, cut just above where it would fizz */
    chip: (wave: Wave, lp = 6500): Instrument => (n) => [{ f: n.f, f2: glide(n), dur: n.dur, vol: n.vol * (wave === 'square' || wave === 'pulse' ? 0.7 : wave === 'sawtooth' ? 0.75 : 1), wave, delay: n.delay, attack: 0.002, filter: { type: 'lowpass', f: lp, q: 0.7 } }],
    /** a brass section: the filter opens as the note is blown */
    brass: (open = 5): Instrument => (n) => [{ f: n.f, f2: glide(n), dur: n.dur, vol: n.vol * 0.8, wave: 'sawtooth', delay: n.delay, attack: Math.min(0.025, n.dur * 0.3), filter: { type: 'lowpass', f: n.f * 1.3, to: n.f * open, glide: Math.min(0.08, n.dur * 0.5), q: 1 } }],
    /** a vibraphone: a sine, a soft fourth-octave overtone and the motor's slow shimmer */
    vibes: (): Instrument => (n) => [
        { f: n.f, f2: glide(n), dur: n.dur, vol: n.vol, delay: n.delay, attack: 0.003, trem: { rate: 5.5, depth: 0.3 } },
        { f: n.f * 4, f2: glide(n, 4), dur: n.dur * 0.25, vol: n.vol * 0.12, delay: n.delay, attack: 0.002, detail: true },
    ],
    /** a kazoo */
    kazoo: (): Instrument => (n) => [{ f: n.f, f2: glide(n), dur: n.dur, vol: n.vol * 0.8, wave: 'square', delay: n.delay, attack: 0.01, vib: { rate: 6, cents: 18 }, filter: { type: 'bandpass', f: Math.max(700, n.f * 2.2), q: 1.4 } }],
    /** a wobbling note (jelly, a cartoon): the pitch stays, the wobble rides on it */
    wobble: (wave: Wave, cents = 14, rate = 5.5, lp?: number): Instrument => (n) => [{ f: n.f, f2: glide(n), dur: n.dur, vol: n.vol, wave, delay: n.delay, attack: 0.004, vib: { rate, cents }, filter: lp ? { type: 'lowpass', f: Math.max(lp, n.f * 1.5), q: 0.5 } : undefined }],
    /** a pitched note with a click on the front (a key, a switch) */
    keyed: (wave: Wave, click = 0.3, at = 3200): Instrument => (n) => [
        { f: n.f, f2: glide(n), dur: n.dur, vol: n.vol, wave, delay: n.delay, attack: 0.002 },
        { noise: 'white', dur: 0.004, vol: n.vol * click, delay: n.delay, filter: { type: 'bandpass', f: at, q: 1.2 } },
    ],
};

// ---------- noise styles: how noise() sounds in a scene ----------

/** a burst asked for with noise(): its centre, width and length are the game's and are kept */
export interface Burst { dur: number; vol: number; freq: number; q: number; delay: number }
export type NoiseStyle = (b: Burst, r: Rand) => Layer[];

export interface NoiseRecipe {
    color: NoiseColor;
    /** lowpass/highpass instead of the bandpass (muffled or airy rooms) */
    type?: FilterKind;
    /** fade in over this share of the burst (air, cloth) */
    swell?: number;
    /** a sharp white click on the front, this loud */
    click?: number;
    /** a narrow ringing band at the centre, this loud (metal, wires) */
    ring?: number;
    /** sand or crumbs on top, this loud */
    grain?: number;
    /** widen (>1) or narrow (<1) the band */
    widen?: number;
    /** paper or cloth fluttering */
    flutter?: number;
}

export function noiseStyle(s: NoiseRecipe): NoiseStyle {
    return (b) => {
        const f = b.freq, base: Layer = {
            noise: s.color, dur: b.dur, vol: b.vol, delay: b.delay, attack: s.swell ? b.dur * s.swell : undefined,
            filter: { type: s.type ?? 'bandpass', f: s.type === 'lowpass' ? f * 1.3 : s.type === 'highpass' ? f * 0.7 : f, q: b.q * (s.widen ?? 1) },
        };
        if (s.flutter) base.trem = { rate: 38, depth: s.flutter };
        const out: Layer[] = [base];
        if (s.click) out.push({ noise: 'white', dur: 0.003, vol: b.vol * s.click, delay: b.delay, filter: { type: 'highpass', f: Math.max(1500, f), q: 0.7 } });
        if (s.ring) out.push({ noise: 'white', dur: b.dur, vol: b.vol * s.ring, delay: b.delay, filter: { type: 'bandpass', f, q: 28 }, detail: true });
        if (s.grain) out.push({ noise: 'crackle', dur: b.dur, vol: b.vol * s.grain, delay: b.delay, filter: { type: 'bandpass', f: Math.max(800, f * 1.4), q: 0.8 }, detail: true });
        return out;
    };
}
