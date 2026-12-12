// The town's sounds as recipes: lists of tones and noise bursts for Sound.tone() and Sound.noise(), made fresh each
// time from a random source, so no two footsteps, birdsongs or clinks come out the same. Plain data, so tests can
// look at them without an AudioContext.
//
// Levels follow the engine's: a footstep is about 0.02, a nearby clink 0.01, a bird across the garden 0.005. All the
// background sounds stay under 0.05, which is what Sound's mixer drops first when gameplay fills the mix.

import { FESTIVAL } from '../../engine/audio-mix';
import type { Surface, Venue } from './places';

export interface ToneHit { k: 't'; f: number; f2?: number; dur: number; type?: OscillatorType; vol: number; delay?: number }
export interface NoiseHit { k: 'n'; freq: number; q: number; dur: number; vol: number; delay?: number }
export type Hit = ToneHit | NoiseHit;
export type Rand = () => number;

/** the part of Sound the recipes play through */
export interface HitOut {
    tone(f: number, dur: number, type?: OscillatorType, vol?: number, f2?: number | null, delay?: number, pan?: number): void;
    noise(dur: number, vol?: number, freq?: number, q?: number, delay?: number, pan?: number): void;
}

/** play a recipe, `gain` times as loud, from `pan` (-1 left .. 1 right; undefined = straight ahead) */
export function play(out: HitOut, hits: readonly Hit[], gain = 1, pan?: number): void {
    if (!(gain > 0)) return;
    for (const h of hits) {
        const vol = h.vol * gain;
        if (!(vol > 0.0002)) continue;
        if (h.k === 't') out.tone(h.f, h.dur, h.type ?? 'sine', vol, h.f2 ?? null, h.delay ?? 0, pan);
        else out.noise(h.dur, vol, h.freq, h.q, h.delay ?? 0, pan);
    }
}

const rr = (rand: Rand, a: number, b: number): number => a + (b - a) * rand();
const ri = (rand: Rand, a: number, b: number): number => Math.floor(rr(rand, a, b + 1 - 1e-9));
const T = (f: number, dur: number, vol: number, f2?: number, delay = 0, type: OscillatorType = 'sine'): ToneHit => ({ k: 't', f, f2, dur, vol, delay, type });
const Nz = (freq: number, q: number, dur: number, vol: number, delay = 0): NoiseHit => ({ k: 'n', freq, q, dur, vol, delay });

// ---------- feet ----------

/** one surface's sound: a body (tones: f, f2, dur, vol, type?) and its grit (noise: freq, q, dur, vol, delay?) */
interface Recipe {
    tones: readonly (readonly [number, number, number, number, OscillatorType?])[];
    grit: readonly (readonly [number, number, number, number, number?])[];
}

/**
 * A footstep on each surface. Paving is a crisp tap; the promenade's tiles a hard heel click; wood a hollow tok;
 * carpet a muffled pat; grass a swish with no knock at all; sand a crunch of grains; asphalt a gritty scuff; water a
 * splash with a bloop; metal a clank; the obby's blocks a plasticky bonk; rock a gritty knock.
 */
const STEP: Record<Surface, Recipe> = {
    stone: { tones: [[235, 165, 0.03, 0.007]], grit: [[2600, 1.4, 0.028, 0.016]] },
    tile: { tones: [[540, 430, 0.022, 0.005, 'triangle']], grit: [[4200, 2.2, 0.02, 0.012], [1500, 1, 0.025, 0.006]] },
    wood: { tones: [[165, 105, 0.06, 0.013]], grit: [[650, 1, 0.045, 0.015]] },
    carpet: { tones: [[112, 82, 0.05, 0.009]], grit: [[380, 0.7, 0.04, 0.011]] },
    grass: { tones: [], grit: [[1900, 0.6, 0.075, 0.012], [4300, 0.9, 0.045, 0.005, 0.012]] },
    sand: { tones: [], grit: [[1150, 1.1, 0.035, 0.012], [2700, 1.3, 0.03, 0.009, 0.014], [850, 0.8, 0.05, 0.006, 0.03]] },
    asphalt: { tones: [[125, 95, 0.035, 0.006]], grit: [[1000, 0.8, 0.038, 0.014], [3000, 1.2, 0.02, 0.004, 0.01]] },
    water: { tones: [[380, 720, 0.05, 0.006]], grit: [[1300, 0.5, 0.09, 0.016], [3600, 0.7, 0.06, 0.006, 0.03]] },
    metal: { tones: [[690, 670, 0.09, 0.005, 'triangle'], [1620, 1600, 0.05, 0.0025]], grit: [[3200, 2, 0.02, 0.01]] },
    plastic: { tones: [[310, 265, 0.05, 0.01, 'triangle']], grit: [[1700, 2, 0.02, 0.008]] },
    rock: { tones: [[180, 130, 0.03, 0.007]], grit: [[1700, 1.2, 0.03, 0.014], [3200, 1.5, 0.015, 0.005, 0.02]] },
};

/** landing on each surface: the same materials, hit hard */
const LAND: Record<Surface, Recipe> = {
    stone: { tones: [[150, 70, 0.1, 0.026]], grit: [[900, 0.8, 0.08, 0.03], [2600, 1, 0.04, 0.012]] },
    tile: { tones: [[165, 80, 0.08, 0.022]], grit: [[3500, 1.6, 0.03, 0.016], [900, 0.8, 0.06, 0.02]] },
    wood: { tones: [[122, 58, 0.14, 0.03], [250, 215, 0.12, 0.004, 'triangle']], grit: [[500, 0.9, 0.1, 0.028]] },
    carpet: { tones: [[100, 60, 0.1, 0.024]], grit: [[300, 0.7, 0.07, 0.02]] },
    grass: { tones: [[120, 70, 0.08, 0.018]], grit: [[500, 0.7, 0.09, 0.028], [2400, 0.7, 0.08, 0.01, 0.01]] },
    sand: { tones: [[110, 60, 0.08, 0.018]], grit: [[300, 0.8, 0.1, 0.034], [2200, 1, 0.12, 0.012, 0.015], [4200, 1, 0.08, 0.004, 0.04]] },
    asphalt: { tones: [[140, 70, 0.09, 0.024]], grit: [[800, 0.8, 0.07, 0.03], [2600, 1.2, 0.03, 0.006, 0.01]] },
    water: { tones: [[300, 900, 0.07, 0.01], [520, 1100, 0.05, 0.007]], grit: [[900, 0.5, 0.22, 0.04], [2800, 0.6, 0.25, 0.02, 0.03]] },
    metal: { tones: [[420, 410, 0.3, 0.018, 'triangle'], [1130, 1120, 0.2, 0.007], [110, 70, 0.08, 0.02]], grit: [[2500, 1.5, 0.05, 0.02]] },
    plastic: { tones: [[220, 150, 0.12, 0.028, 'triangle']], grit: [[1200, 1.5, 0.04, 0.015]] },
    rock: { tones: [[150, 70, 0.09, 0.024]], grit: [[900, 0.8, 0.07, 0.028], [1800, 1.2, 0.03, 0.01, 0.03]] },
};

/** the water landing's second tone falls a beat after the first: droplets coming back down */
const LAND_DELAY: Partial<Record<Surface, readonly number[]>> = { water: [0.05, 0.13] };

function build(r: Recipe, rand: Rand, pitch: number, level: number, durMul: number, delays?: readonly number[]): Hit[] {
    const out: Hit[] = [];
    r.tones.forEach(([f, f2, dur, vol, type], i) => {
        const p = pitch * (1 + (rand() - 0.5) * 0.04);
        out.push(T(f * p, dur * durMul, vol * level, f2 * p, delays?.[i] ?? 0, type ?? 'sine'));
    });
    for (const [freq, q, dur, vol, delay] of r.grit) {
        out.push(Nz(freq * pitch * (1 + (rand() - 0.5) * 0.18), q, dur * durMul * (0.85 + rand() * 0.3), vol * level * (0.8 + rand() * 0.4), (delay ?? 0) * (0.7 + rand() * 0.6)));
    }
    return out;
}

/**
 * Each footstep's level, matched by ear in the browser to the engine's own step (about -44 dB peak at the default
 * volume): the bright, short ones (tile, sand, metal) need more level to read as loud as the deep ones.
 */
const STEP_TRIM: Record<Surface, number> = { stone: 1.4, tile: 2, wood: 1.25, carpet: 1.4, grass: 1.4, sand: 2.3, asphalt: 1.4, water: 1.15, metal: 1.9, plastic: 1.4, rock: 1.4 };

/** a footstep: `foot` 0 or 1 (the right sits a touch higher than the left), `run` when sprinting (brisker, louder) */
export function footstep(s: Surface, rand: Rand, foot: number, run: boolean): Hit[] {
    const pitch = (1 + (rand() - 0.5) * 0.14) * (foot ? 1.04 : 1) * (run ? 1.06 : 1);
    const level = (0.85 + rand() * 0.3) * (run ? 1.3 : 1) * STEP_TRIM[s];
    return build(STEP[s], rand, pitch, level, run ? 0.9 : 1);
}

/** how hard a landing was, 0..1, from the speed you hit the ground at (a plain jump lands at about 50) */
export function impactOf(speed: number): number {
    return Math.max(0, Math.min(1, (speed - 40) / 110));
}

/** a landing, `impact` 0..1: harder is louder and lower */
export function landing(s: Surface, rand: Rand, impact: number): Hit[] {
    const k = Math.max(0, Math.min(1, impact));
    return build(LAND[s], rand, (1 - 0.12 * k) * (1 + (rand() - 0.5) * 0.1), 0.55 + 0.75 * k, 0.9 + 0.3 * k, LAND_DELAY[s]);
}

/** pushing off for a jump: only the soft and wet grounds say anything (sand spray, a splash, a rustle, a creak) */
export function pushOff(s: Surface, rand: Rand): Hit[] {
    const j = 1 + (rand() - 0.5) * 0.16;
    switch (s) {
        case 'sand': return [Nz(2400 * j, 1, 0.07, 0.008), Nz(4400 * j, 1, 0.05, 0.004, 0.02)];
        case 'water': return [Nz(1500 * j, 0.5, 0.12, 0.014), T(450 * j, 820 * j, 0.04, 0.005, 0.03)];
        case 'grass': return [Nz(2200 * j, 0.6, 0.08, 0.007)];
        case 'wood': return [T(240 * j, 205 * j, 0.1, 0.004, 0, 'triangle')];
        default: return [];
    }
}

// ---------- wildlife and water ----------

export type BirdKind = 'warble' | 'whistle' | 'trill';
const BIRDS: readonly BirdKind[] = ['warble', 'whistle', 'trill'];

/**
 * A songbird somewhere in the trees: a warble (a few quick notes that wander), a two-note whistle ("tee-yoo" or
 * "yoo-tee"), or a trill (a quick run on nearly one pitch). Every call is made up fresh; `not` skips one kind so the
 * same kind doesn't sing twice running.
 */
export function birdsong(rand: Rand, not?: BirdKind): { kind: BirdKind; hits: Hit[] } {
    const pool = not ? BIRDS.filter((b) => b !== not) : BIRDS;
    const kind = pool[Math.min(pool.length - 1, Math.floor(rand() * pool.length))]!;
    const hits: Hit[] = [];
    if (kind === 'warble') {
        let t = 0, f = rr(rand, 2300, 3600);
        for (let i = 0, n = ri(rand, 3, 6); i < n; i++) {
            const dur = rr(rand, 0.04, 0.09), f2 = f * rr(rand, 0.72, 1.38);
            hits.push(T(f, dur, rr(rand, 0.006, 0.011), f2, t));
            t += dur + rr(rand, 0.025, 0.08);
            f = Math.max(1900, Math.min(4600, f2 * rr(rand, 0.85, 1.2)));
        }
    } else if (kind === 'whistle') {
        const f = rr(rand, 1800, 2700), up = rand() < 0.5, d1 = rr(rand, 0.16, 0.26);
        hits.push(T(f, d1, rr(rand, 0.006, 0.009), f * (up ? 0.94 : 1.06), 0));
        const g = f * (up ? rr(rand, 1.15, 1.35) : rr(rand, 0.7, 0.85));
        hits.push(T(g, rr(rand, 0.18, 0.3), rr(rand, 0.005, 0.008), g * (up ? 1.04 : 0.88), d1 + rr(rand, 0.04, 0.1)));
    } else {
        const f = rr(rand, 3300, 4500), n = ri(rand, 6, 10), gap = rr(rand, 0.032, 0.045), rise = rr(rand, -0.012, 0.018);
        for (let i = 0; i < n; i++) hits.push(T(f * (1 + rise * i), 0.022, rr(rand, 0.004, 0.006) * (i === 0 ? 0.7 : 1), f * (1 + rise * i) * 1.08, i * gap));
    }
    return { kind, hits };
}

/** a gull over the water: two or three nasal "kee-ow"s */
export function gullCall(rand: Rand): Hit[] {
    const hits: Hit[] = [];
    let t = 0;
    const base = rr(rand, 1150, 1500);
    for (let i = 0, n = ri(rand, 2, 3); i < n; i++) {
        const a = base * rr(rand, 0.94, 1.06), peak = a * rr(rand, 1.18, 1.32), vol = rr(rand, 0.004, 0.006) * (i === n - 1 ? 0.8 : 1);
        hits.push(T(a, 0.07, vol, peak, t, 'square'));
        hits.push(T(peak, rr(rand, 0.18, 0.26), vol * 0.9, a * rr(rand, 0.55, 0.68), t + 0.065, 'square'));
        t += rr(rand, 0.34, 0.52);
    }
    return hits;
}

/** a cricket in the grass at night: one or two chirps of a few quick pulses */
export function cricket(rand: Rand): Hit[] {
    const f = rr(rand, 4200, 4900), pulses = ri(rand, 3, 5), gap = rr(rand, 0.024, 0.032), vol = rr(rand, 0.0025, 0.0045);
    const hits: Hit[] = [];
    for (let c = 0, chirps = rand() < 0.4 ? 2 : 1; c < chirps; c++) {
        const t0 = c * rr(rand, 0.28, 0.4);
        for (let i = 0; i < pulses; i++) hits.push(T(f, 0.013, vol, f * 0.985, t0 + i * gap));
    }
    return hits;
}

/** the bell on a buoy out at sea at night, rocked by a wave (sometimes it swings back for a second, softer ring) */
export function buoyBell(rand: Rand): Hit[] {
    const f = rr(rand, 540, 640), hits: Hit[] = [T(f, 1.8, 0.007, f * 0.998), T(f * 2.76, 0.9, 0.002, f * 2.75)];
    if (rand() < 0.5) { const t = rr(rand, 0.9, 1.4); hits.push(T(f * 1.003, 1.4, 0.004, f, t), T(f * 2.76, 0.6, 0.0012, f * 2.75, t)); }
    return hits;
}

/** a drop off the fountain's bowls landing in the basin: a little rising bloop */
export function plink(rand: Rand): Hit[] {
    const f = rr(rand, 850, 2100);
    return [T(f, rr(rand, 0.03, 0.05), rr(rand, 0.003, 0.0055), f * rr(rand, 1.4, 1.9))];
}

/** a bubble bursting in the obby's lava pit: a low blub and a pop */
export function lavaBlub(rand: Rand): Hit[] {
    // (pitched up out of the deep bass so a laptop's speakers still carry it)
    const f = rr(rand, 120, 190);
    return [T(f, rr(rand, 0.1, 0.16), rr(rand, 0.016, 0.022), f * rr(rand, 0.5, 0.65)), Nz(rr(rand, 380, 650), 2, 0.05, 0.012, rr(rand, 0.04, 0.08))];
}

/** foam fizzing up the shore as a wave breaks */
export function foamFizz(rand: Rand): Hit[] {
    return [Nz(rr(rand, 4200, 5200), 0.6, rr(rand, 0.6, 0.9), 0.009), Nz(rr(rand, 1600, 2000), 0.5, rr(rand, 0.4, 0.6), 0.006, 0.05)];
}

/** the control tower's radio: a squelch and a little end-of-message beep */
export function towerRadio(rand: Rand): Hit[] {
    const d = rr(rand, 0.22, 0.4);
    return [Nz(rr(rand, 1500, 1900), 5, d, 0.004), T(rr(rand, 950, 1050), 0.05, 0.0018, undefined, d + 0.03, 'square')];
}

// ---------- the venues ----------

/** the festival's notes from `lo` up, for little tunes that always agree with the rest of the town */
const notes = (lo: number, n: number): number[] => FESTIVAL.filter((f) => f >= lo).slice(0, n);
const HIGH = notes(780, 8), BELL = notes(1500, 4);

/**
 * Each venue's little sounds: a few kinds each, chosen so the same one doesn't come twice running (`not`). The ice
 * cream shop: a scoop scraping, the freezer lid and its bell, a cone crunching. The salon: scissors, the spray bottle,
 * the chair pumping up. The café: a cup on its saucer, the steam wand, a spoon stirring. The arcade: a cabinet's tune,
 * a coin dropping, buttons mashed. The pizza place: the oven crackling, the peel sliding a pizza out, the cutter. The
 * bookshop: a page turning, a book set down, the clock ticking twice. The Community Center: a chair scraping, a pin in
 * the noticeboard, a door along the hall. The casino: chips stacking, a far-off slot paying out, the roulette ball.
 * The Soccer Arcade: a ball thumping a wall, a cabinet.
 */
export function venueSound(v: Venue, rand: Rand, not = -1): { variant: number; hits: Hit[] } {
    const kinds = VENUES[v], n = kinds.length;
    let i = Math.min(n - 1, Math.floor(rand() * n));
    if (i === not && n > 1) i = (i + 1 + Math.min(n - 2, Math.floor(rand() * (n - 1)))) % n;
    return { variant: i, hits: kinds[i]!(rand) };
}

type Maker = (rand: Rand) => Hit[];

const arp = (rand: Rand, vol: number): Hit[] => {
    const hits: Hit[] = [], n = ri(rand, 3, 5), gap = rr(rand, 0.07, 0.1), dir = rand() < 0.5 ? 1 : -1;
    let k = ri(rand, 0, HIGH.length - 1);
    for (let i = 0; i < n; i++) {
        hits.push(T(HIGH[k]!, 0.07, vol, undefined, i * gap, 'square'));
        k = Math.max(0, Math.min(HIGH.length - 1, k + dir * ri(rand, 1, 2)));
    }
    return hits;
};
const clicks = (rand: Rand, n: number, freq: number, q: number, vol: number, span: number): Hit[] =>
    Array.from({ length: n }, () => Nz(freq * rr(rand, 0.8, 1.25), q, rr(rand, 0.008, 0.015), vol * rr(rand, 0.6, 1), rr(rand, 0, span)));

const VENUES: Record<Venue, readonly Maker[]> = {
    icecream: [
        (r) => [Nz(rr(r, 800, 1000), 1.2, 0.07, 0.008), Nz(rr(r, 1900, 2400), 1.5, 0.05, 0.006, 0.06), Nz(rr(r, 800, 1000), 1.2, 0.06, 0.006, rr(r, 0.2, 0.3))],
        (r) => { const b = BELL[ri(r, 0, BELL.length - 1)]!; return [T(170, 0.08, 0.009, 110), T(b, 0.5, 0.004, b, 0.14, 'triangle'), T(b * 2.76, 0.25, 0.0012, b * 2.76, 0.14)]; },
        (r) => clicks(r, ri(r, 3, 5), 2600, 2, 0.006, 0.18),
    ],
    salon: [
        (r) => {
            const hits: Hit[] = [];
            for (let i = 0, n = ri(r, 2, 4), t = 0; i < n; i++, t += rr(r, 0.14, 0.22)) hits.push(Nz(rr(r, 5500, 6500), 5, 0.012, 0.007, t), T(rr(r, 3000, 3400), 0.01, 0.0015, undefined, t, 'triangle'));
            return hits;
        },
        (r) => [Nz(rr(r, 4600, 5400), 0.8, 0.09, 0.006), Nz(rr(r, 4600, 5400), 0.8, 0.08, 0.005, rr(r, 0.16, 0.22))],
        (r) => [T(140, 0.1, 0.006, 175), T(150, 0.1, 0.005, 185, rr(r, 0.22, 0.3)), Nz(700, 1.5, 0.05, 0.004, 0.05)],
    ],
    cafe: [
        (r) => { const f = rr(r, 2200, 2600); return [T(f, 0.07, 0.006, f * 0.99, 0, 'triangle'), T(f * 1.58, 0.05, 0.002), Nz(3000, 3, 0.01, 0.006)]; },
        (r) => [Nz(rr(r, 3500, 4100), 0.5, rr(r, 0.9, 1.3), 0.006), Nz(1200, 0.7, 0.8, 0.003, 0.1)],
        (r) => { const f = rr(r, 3900, 4500); return Array.from({ length: ri(r, 3, 5) }, (_, i) => T(f * rr(r, 0.97, 1.03), 0.02, 0.0025, undefined, i * rr(r, 0.1, 0.13), 'triangle')); },
    ],
    hall: [
        (r) => [Nz(rr(r, 420, 520), 3, rr(r, 0.16, 0.24), 0.006), Nz(rr(r, 900, 1100), 2, 0.12, 0.003, 0.04)],
        (r) => [T(rr(r, 1900, 2200), 0.02, 0.003, undefined, 0, 'triangle'), Nz(1500, 1, 0.03, 0.004)],
        (r) => [T(130, 0.1, 0.006, 80, 0), Nz(220, 0.9, 0.08, 0.008), T(rr(r, 1500, 1700), 0.03, 0.002, undefined, 0.07)],
    ],
    arcade: [
        (r) => arp(r, 0.0035),
        (r) => [T(1975, 0.05, 0.003, undefined, 0, 'triangle'), T(2637, 0.12, 0.003, undefined, 0.06, 'triangle'), Nz(2500, 2, 0.02, 0.004, 0.12)],
        (r) => clicks(r, ri(r, 4, 7), 1900, 2, 0.006, 0.45),
    ],
    pizza: [
        (r) => clicks(r, ri(r, 5, 9), 2300, 2, 0.007, 0.9),
        (r) => [Nz(700, 0.6, 0.35, 0.007), T(120, 0.08, 0.008, 80, 0.32)],
        (r) => [Nz(rr(r, 1300, 1700), 3, 0.25, 0.004), Nz(rr(r, 1300, 1700), 3, 0.2, 0.003, 0.3)],
    ],
    books: [
        (r) => [Nz(rr(r, 1600, 2000), 0.5, 0.14, 0.007), Nz(rr(r, 3000, 3800), 0.7, 0.1, 0.004, 0.05)],
        (r) => [T(140, 0.06, 0.008, 90), Nz(400, 0.8, 0.05, 0.007)],
        (r) => { const f = rr(r, 1700, 1900); return [T(f, 0.008, 0.003, undefined, 0, 'triangle'), T(f * 0.84, 0.008, 0.003, undefined, 0.5, 'triangle')]; },
    ],
    casino: [
        (r) => Array.from({ length: ri(r, 3, 6) }, (_, i) => T(rr(r, 2800, 3600), 0.015, 0.004, undefined, i * rr(r, 0.03, 0.06), 'triangle')),
        (r) => arp(r, 0.0025).map((h) => (h.k === 't' ? { ...h, type: 'triangle' as const } : h)),
        (r) => { const n = ri(r, 4, 7); return Array.from({ length: n }, (_, i) => T(rr(r, 2400, 2800), 0.012, 0.0025 * (1 - i / (n + 2)), undefined, i * (0.09 + i * 0.03), 'triangle')); },
    ],
    soccer: [
        (r) => [T(rr(r, 85, 100), 0.08, 0.012, 60), Nz(300, 0.8, 0.06, 0.008)],
        (r) => arp(r, 0.003),
    ],
};

/** how often each venue makes a sound inside, in seconds (a random wait in this range) */
export const VENUE_GAP: Record<Venue, readonly [number, number]> = {
    icecream: [5, 12], salon: [3.5, 9], cafe: [4, 10], hall: [7, 16], arcade: [3, 7], pizza: [3, 8], books: [6, 14], casino: [2.5, 6], soccer: [4, 9],
};

// ---------- using things ----------

/** a short hash of a string, for a voice of its own per object */
const hash = (s: string): number => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };

/**
 * The sound of using something, from its prompt: sitting down creaks the bench, the noticeboard rustles, the cashier's
 * coins chink, a game spot rings its own two kalimba notes (the pair comes from its name, so each spot has a voice).
 * 'click' = the engine's own button tick; 'quiet' = the thing makes its own sound (car doors, the race countdown).
 */
export function useSound(text: string, obj: string, rand: Rand): Hit[] | 'click' | 'quiet' {
    if (text === 'Drive' || text === 'Ride' || text === 'Get out' || text === 'Race') return 'quiet';
    if (text === 'Sit') return [T(150 * rr(rand, 0.94, 1.06), 0.08, 0.012, 115), Nz(600, 1, 0.06, 0.01), T(rr(rand, 250, 290), 0.18, 0.003, 235, 0.05, 'triangle')];
    if (/read|vote|idea/i.test(text)) return [Nz(rr(rand, 1800, 2200), 0.6, 0.12, 0.012), Nz(rr(rand, 3300, 3800), 0.8, 0.08, 0.006, 0.06)];
    if (text === 'Cashier') return [T(rr(rand, 2300, 2500), 0.08, 0.008, undefined, 0, 'triangle'), T(rr(rand, 3100, 3300), 0.1, 0.006, undefined, 0.07, 'triangle')];
    if (/^(play|watch)/i.test(text)) {
        const h = hash(obj || text), a = HIGH[h % 5]!, b = HIGH[Math.min(HIGH.length - 1, (h % 5) + 1 + ((h >>> 3) % 3))]!;
        const j = 1 + (rand() - 0.5) * 0.01;
        return [T(a * j, 0.09, 0.02, undefined, 0, 'triangle'), T(a * 5.9 * j, 0.03, 0.0015), T(b * j, 0.16, 0.018, undefined, 0.07, 'triangle'), T(b * 5.9 * j, 0.04, 0.0012, undefined, 0.07)];
    }
    return 'click';
}

/**
 * The Festival Dash's gate chime: each gate rings a step higher up the festival's scale than the last, so a run climbs
 * as it goes. Ahead of your best it's bright (a fifth up), behind it's a softer third.
 */
export function gateChime(index: number, total: number, ahead: boolean): ToneHit {
    const ladder = notes(580, 8), k = Math.max(0, Math.min(ladder.length - 1, Math.round((index - 1) / Math.max(1, total - 2) * (ladder.length - 1))));
    const f = ladder[k]!;
    return ahead ? T(f, 0.12, 0.06, f * 1.5, 0, 'triangle') : T(f, 0.12, 0.055, f * 1.25, 0, 'sine');
}
