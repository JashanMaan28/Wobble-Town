import { describe, expect, it } from 'vitest';
import type { Layer } from '../../engine/audio-kit';
import { loudnessComp } from '../../engine/audio-mix';
import { distance, measure, renderLayers, type Features } from '../../engine/audio-render';
import { cueCtx, sceneProfile } from '../../engine/audio-scenes';
import { volumeGain, type LayerOpts, type LoopOptions, type SoundLoop } from '../../engine/sound';
import { seededRng } from '../../engine/math';
import { COAST, PLAZA, RING } from '../layout';
import { birdsong, gateChime, play, useSound, venueSound, VENUE_GAP, type Hit } from './cues';
import { DRY, footstep, impactOf, jumpAir, landing, pushOff } from './feet';
import { coastNear, POND, surfaceAt, venueAt, type Surface, type Venue } from './places';
import { Occasional, Soundscape, Swell, TownAudio, type Ear, type TownSound } from './soundscape';

// ---------- a stand-in for the engine's Sound ----------

class FakeLoop implements SoundLoop {
    gain = 0; filterFreq = 0; stopped = false;
    constructor(readonly opts: LoopOptions) {}
    set(p: { gain?: number; freq?: number; filterFreq?: number }): void {
        if (p.gain !== undefined) this.gain = p.gain;
        if (p.filterFreq !== undefined) this.filterFreq = p.filterFreq;
    }
    stop(): void { this.stopped = true; }
}

class FakeSound implements TownSound {
    ready = true;
    ambienceVolume = 0.65;
    tones: { f: number; dur: number; vol: number; delay: number; pan?: number }[] = [];
    noises: { freq: number; dur: number; vol: number; delay: number; pan?: number }[] = [];
    clicks = 0;
    loops: FakeLoop[] = [];
    raw: { ls: readonly Layer[]; o: LayerOpts }[] = [];
    layers(ls: readonly Layer[], o: LayerOpts = {}): void { this.raw.push({ ls, o }); }
    tone(f: number, dur: number, _type?: OscillatorType, vol = 0.1, _f2?: number | null, delay = 0, pan?: number): void { this.tones.push({ f, dur, vol, delay, pan }); }
    noise(dur: number, vol = 0.1, freq = 1000, _q?: number, delay = 0, pan?: number): void { this.noises.push({ freq, dur, vol, delay, pan }); }
    click(): void { this.clicks++; }
    loop(o: LoopOptions): SoundLoop | null { if (!this.ready) return null; const l = new FakeLoop(o); this.loops.push(l); return l; }
    get live(): FakeLoop[] { return this.loops.filter((l) => !l.stopped); }
    get shots(): number { return this.tones.length + this.noises.length; }
    clear(): void { this.tones = []; this.noises = []; this.clicks = 0; this.raw = []; }
}

const ear = (x: number, z: number, o: Partial<Ear> = {}): Ear => ({ x, y: 0, z, rx: 1, rz: 0, dayK: 1, dawn: 0, ...o });

/** run the soundscape for `secs` at 60 frames a second */
function run(sc: Soundscape, e: Ear, secs: number, hush = 1): void {
    for (let i = 0, n = Math.round(secs * 60); i < n; i++) sc.frame(1 / 60, e, hush);
}

const isDrip = (t: { f: number; dur: number }): boolean => t.dur >= 0.03 && t.dur <= 0.05 && t.f >= 850 && t.f < 2200;
/** a recipe's shape without its random wobble: what kinds of sound, roughly where in pitch */
const shape = (hits: readonly Hit[]): string => hits.map((h) => (h.k === 't' ? `t${Math.round(Math.log2(h.f) * 2)}` : `n${Math.round(Math.log2(h.freq) * 2)}`)).join(' ');

// ---------- listening: render layers offline and measure them as they'd play at the default volume ----------

// (the rate WebAudio runs at, near enough: grains are made at the render rate, so a lower one would overstate their peaks)
const RATE = 44100;
/** render at the default volume (0.7 through the volume curve) and measure */
function heard(ls: readonly Layer[], rand: () => number): Features & { peakDb: number } {
    const x = renderLayers(ls, { rate: RATE, rand }), g = volumeGain(0.7);
    for (let i = 0; i < x.length; i++) x[i]! *= g;
    const m = measure(x, RATE);
    return { ...m, peakDb: 20 * Math.log10(Math.max(1e-9, m.peak)) };
}
/** the average A-weighted loudness (dB) of `n` fresh takes of a recipe */
function avgLoud(make: () => readonly Layer[], n: number, rand: () => number): number {
    let s = 0;
    for (let i = 0; i < n; i++) s += heard(make(), rand).loudA;
    return s / n;
}
/** the town scene's own cue, as it plays (for comparing with the feet) */
const townCue = (name: 'click' | 'pop' | 'door', rand: () => number): Layer[] => { const p = sceneProfile('town'); return p.cues[name](cueCtx(p, rand, false, 0)); };
/** the old way a footstep was played: tone() and noise() voiced by the town scene's mallets */
const asTownHits = (hits: readonly Hit[], rand: () => number): Layer[] => {
    const p = sceneProfile('town');
    return hits.flatMap((h) => (h.k === 't'
        ? p.tone[h.type === 'triangle' || h.type === 'square' || h.type === 'sawtooth' ? h.type : 'sine']({ f: h.f, f2: h.f2 ?? null, dur: h.dur, vol: h.vol * loudnessComp(h.f), delay: h.delay ?? 0 }, rand)
        : p.noise({ dur: h.dur, vol: h.vol, freq: h.freq, q: h.q, delay: h.delay ?? 0 }, rand)));
};

// ---------- places ----------

describe('what is underfoot', () => {
    const garden = (r: number, q: number) => { const t = q * Math.PI / 2 + Math.PI / 4; return [PLAZA.x + Math.cos(t) * r, -(Math.sin(t) * r) + PLAZA.z] as const; };
    it('knows the plaza: paving, the four lawns, the ring road and its pavement', () => {
        expect(surfaceAt(PLAZA.x + 20, 0, PLAZA.z)).toBe('stone');
        for (let q = 0; q < 4; q++) { const [x, z] = garden(55, q); expect(surfaceAt(x, 0, z)).toBe('grass'); }
        // the paths between the lawns are paving
        expect(surfaceAt(PLAZA.x + 55, 0, PLAZA.z)).toBe('stone');
        expect(surfaceAt(PLAZA.x + (RING.inner + RING.outer) / 2, 0, PLAZA.z)).toBe('asphalt');
        expect(surfaceAt(PLAZA.x + (RING.outer + RING.walk) / 2, 0, PLAZA.z)).toBe('stone');
        // a bench in the plaza
        expect(surfaceAt(PLAZA.x + 25, 1.6, PLAZA.z)).toBe('wood');
    });

    it('knows the shops, the promenade and the casino', () => {
        expect(surfaceAt(0, 0.5, 0)).toBe('tile');
        expect(surfaceAt(-45, 0.5, -40)).toBe('wood');      // the café
        expect(surfaceAt(45, 0.5, -40)).toBe('carpet');     // the arcade
        expect(surfaceAt(-105, 0.5, -40)).toBe('tile');     // the ice cream shop's checkers
        expect(surfaceAt(105, 0.5, -40)).toBe('wood');      // the bookshop
        expect(surfaceAt(180, 0.5, -50)).toBe('carpet');    // the casino
        expect(surfaceAt(-90, 2.0, 5)).toBe('wood');        // a planter on the promenade
        expect(surfaceAt(-45, 29, -40)).toBe('stone');      // up on the roof
    });

    it('knows the rest of the island', () => {
        expect(surfaceAt(POND.x, 0, POND.z)).toBe('water');
        expect(surfaceAt(-112, 0, 180)).toBe('sand');       // the path out to the obby
        expect(surfaceAt(-152, 5, 200)).toBe('plastic');    // an obby block
        expect(surfaceAt(-110, 0, 272)).toBe('asphalt');    // the race track
        expect(surfaceAt(40, 0, 300)).toBe('tile');         // the sports park
        expect(surfaceAt(195, 0, 150)).toBe('stone');       // the airfield apron
        expect(surfaceAt(-90, 0, 200)).toBe('grass');       // just the island
        expect(surfaceAt(-90, 3, 200)).toBe('wood');        // standing on something out there
    });

    it('roads are road and grass is grass, where build.ts actually lays them', () => {
        // the ring road all the way round, and the pavement either side of it
        for (let a = 0; a < 16; a++) {
            const t = a / 16 * Math.PI * 2, at = (r: number) => surfaceAt(PLAZA.x + Math.cos(t) * r, 0, PLAZA.z + Math.sin(t) * r);
            expect(at((RING.inner + RING.outer) / 2)).toBe('asphalt');
            expect(at(RING.inner + 1)).toBe('asphalt'); expect(at(RING.outer - 1)).toBe('asphalt');
        }
        // each parking bay, and the lane from it in to the ring
        for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
            const bx = PLAZA.x + sx * 95, bz = PLAZA.z + sz * 95;
            expect(surfaceAt(bx, 0, bz)).toBe('asphalt');
            expect(surfaceAt(bx - sx * 17.5, 0, bz - sz * 6)).toBe('asphalt');
        }
        // the race track, out to its kerbs, and the pit garage's concrete beside it
        expect(surfaceAt(-160, 0, 274)).toBe('asphalt');
        expect(surfaceAt(-160, 0, 274 + 7.8)).toBe('asphalt');
        expect(surfaceAt(-160, 0, 274 + 11)).toBe('grass');
        expect(surfaceAt(-200, 0, 252)).toBe('stone');
        // grass: the island, the lawns, the runway, the sports park's little pitch, beyond the promenade's east end
        expect(surfaceAt(250, 0, 150)).toBe('grass');
        expect(surfaceAt(90, 0, 330)).toBe('grass');
        expect(surfaceAt(250, 0, 0)).toBe('grass');
        expect(surfaceAt(40, 0, 270)).toBe('tile');
        // and the promenade's strip on past the casino's corner is still its pink tiles
        expect(surfaceAt(250, 0.5, -22)).toBe('tile');
    });
});

describe('venues', () => {
    const inside: [number, Venue][] = [[-105, 'icecream'], [-75, 'salon'], [-45, 'cafe'], [0, 'hall'], [45, 'arcade'], [75, 'pizza'], [105, 'books']];
    it('knows which shop you are in, and the door its sounds come out of', () => {
        for (const [x, v] of inside) {
            const at = venueAt(x, 0.5, -40);
            expect(at?.venue).toBe(v);
            expect(at?.inside).toBe(true);
        }
        expect(venueAt(180, 0.5, -50)?.venue).toBe('casino');
        expect(venueAt(5, 0.5, 282)?.venue).toBe('soccer');
    });
    it('hears a shop from just outside its door, but not from between two doors or the roof', () => {
        const front = venueAt(-45, 0.5, -12);
        expect(front).toMatchObject({ venue: 'cafe', inside: false, x: -45, z: -20 });
        expect(venueAt(-90, 0.5, -8)).toBeNull();
        expect(venueAt(-45, 29, -40)).toBeNull();
        expect(venueAt(PLAZA.x, 0, PLAZA.z)).toBeNull();
    });
});

describe('the coast', () => {
    it('is right there at the shoreline and far from the plaza', () => {
        const [x, z] = COAST[5]!;
        expect(coastNear(x, z).d).toBeLessThan(0.01);
        expect(coastNear(PLAZA.x, PLAZA.z).d).toBeGreaterThan(150);
        // the back of the shop row is a short walk from the north shore
        expect(coastNear(0, -60).d).toBeLessThan(50);
    });
});

// ---------- recipes ----------

describe('footsteps and landings', () => {
    const SURFACES: Surface[] = ['stone', 'tile', 'wood', 'carpet', 'grass', 'sand', 'asphalt', 'water', 'metal', 'plastic', 'rock'];
    /** the only things underfoot allowed a pitch: a bubble in the pond and a metal roof's ring */
    const pitched = (ls: readonly Layer[]) => ls.filter((l) => !l.noise);

    it('are organic: noise shaped by the ground, never a pitched bleep', () => {
        const rand = seededRng(2);
        for (const s of SURFACES) for (let i = 0; i < 20; i++) {
            for (const ls of [footstep(s, rand, i & 1, i % 3 === 0), landing(s, rand, (i % 5) / 4), pushOff(s, rand)]) {
                const tones = pitched(ls);
                if (s === 'water') for (const t of tones) { expect(t.detail).toBe(true); expect(t.vol).toBeLessThan(0.004); }
                else if (s === 'metal') for (const t of tones) expect(t.vol).toBeLessThan(0.007);
                else expect(tones, `${s} has an oscillator in it`).toEqual([]);
            }
        }
        // grass: no knock at all, just a soft press, the blades' rustle and a swish
        const grass = footstep('grass', rand, 0, false);
        expect(grass.some((l) => l.noise === 'crackle')).toBe(true);
        expect(grass.some((l) => l.filter?.type === 'bandpass' && l.filter.f < 600)).toBe(false);
        // the road: a muted sole (a lowpassed pat) and grit, no hard click on the front
        const road = footstep('asphalt', rand, 0, false);
        expect(road.some((l) => l.noise === 'pink' && l.filter?.type === 'lowpass' && l.filter.f < 1300)).toBe(true);
        expect(road.some((l) => l.noise === 'crackle')).toBe(true);
        expect(road.some((l) => l.noise === 'white' && l.dur < 0.01)).toBe(false);
    });

    it('a walking step is a heel and then the ball of the foot; a sprint lands both almost at once', () => {
        const rand = seededRng(4);
        const firstOnset = (ls: readonly Layer[]) => Math.max(...ls.map((l) => l.delay ?? 0));
        for (const s of ['grass', 'asphalt', 'wood', 'tile'] as const) {
            const walk = firstOnset(footstep(s, rand, 0, false)), run = firstOnset(footstep(s, rand, 0, true));
            expect(walk).toBeGreaterThan(0.04);
            expect(run).toBeLessThan(walk);
        }
    });

    it('every ground sounds like itself: grass, road, sand, wood, tile and the rest are all told apart', () => {
        const rand = seededRng(5);
        const take = (s: Surface) => heard(footstep(s, () => 0.5, 0, false), rand);
        const f = new Map(SURFACES.map((s) => [s, take(s)] as const));
        for (const a of SURFACES) for (const b of SURFACES) {
            if (a >= b) continue;
            expect(distance(f.get(a)!, f.get(b)!), `${a} vs ${b}`).toBeGreaterThan(0.25);
        }
        // grass rustles bright and airy; the road's pat is darker and shorter; wood and carpet are darkest
        expect(f.get('grass')!.centroid).toBeGreaterThan(f.get('stone')!.centroid);
        expect(f.get('grass')!.dur).toBeGreaterThan(f.get('asphalt')!.dur);
        expect(f.get('wood')!.centroid).toBeLessThan(f.get('tile')!.centroid);
        expect(f.get('carpet')!.centroid).toBeLessThan(f.get('asphalt')!.centroid);
        // and no two steps on the same ground are the same
        expect(footstep('sand', rand, 0, false)).not.toEqual(footstep('sand', rand, 0, false));
    });

    it('are subtle: about -63 dB A-weighted at the default volume, every ground within a few dB of the rest', () => {
        const rand = seededRng(6);
        const walk = new Map(SURFACES.map((s) => [s, avgLoud(() => footstep(s, rand, 0, false), 10, rand)] as const));
        for (const [s, db] of walk) {
            expect(db, s).toBeLessThan(s === 'carpet' ? -64 : -60.5);
            expect(db, s).toBeGreaterThan(-68);
        }
        const vals = [...walk.values()];
        expect(Math.max(...vals) - Math.min(...vals)).toBeLessThan(5);
        // and their peaks stay down too: a sprint under -33 dBFS (a grain of grit is a tenth of a millisecond, so its
        // peak says little about loudness), the hardest landing under -34 (the old pitched ones reached -30 in Edge)
        for (const s of SURFACES) for (let i = 0; i < 6; i++) {
            expect(heard(footstep(s, rand, i & 1, true), rand).peakDb, s).toBeLessThan(-33);
            expect(heard(landing(s, rand, 1), rand).peakDb, s).toBeLessThan(-34);
        }
    });

    it('keep the dynamics: sprinting is a little louder, a hop lands about as softly as a step, a long fall clearly louder', () => {
        const rand = seededRng(7);
        for (const s of ['grass', 'asphalt', 'stone', 'wood', 'sand', 'water'] as const) {
            const walk = avgLoud(() => footstep(s, rand, 0, false), 10, rand), run = avgLoud(() => footstep(s, rand, 0, true), 10, rand);
            const soft = avgLoud(() => landing(s, rand, impactOf(50)), 8, rand), hard = avgLoud(() => landing(s, rand, impactOf(200)), 8, rand);
            expect(run - walk, s).toBeGreaterThan(1);
            expect(run - walk, s).toBeLessThan(5);
            expect(Math.abs(soft - walk), s).toBeLessThan(4);
            expect(hard - soft, s).toBeGreaterThan(3);
            expect(hard - walk, s).toBeLessThan(9);
        }
        expect(impactOf(30)).toBe(0);
        expect(impactOf(500)).toBe(1);
        // water splashes back down after the landing
        expect(landing('water', rand, 0.5).some((l) => (l.delay ?? 0) > 0.08)).toBe(true);
    });

    it('sit well under the cues that matter, and well under the old pitched steps', () => {
        const rand = seededRng(8);
        const click = avgLoud(() => townCue('click', rand), 6, rand), step = avgLoud(() => footstep('asphalt', rand, 0, false), 10, rand);
        expect(click - step).toBeGreaterThan(12);
        // the old road step (a wood mallet at 125 Hz and two noise bursts, at the old straight 0.7) for comparison
        const oldRoad = (): Layer[] => asTownHits([
            { k: 't', f: 125, f2: 95, dur: 0.035, vol: 0.006 * 1.4 },
            { k: 'n', freq: 1000, q: 0.8, dur: 0.038, vol: 0.014 * 1.4 }, { k: 'n', freq: 3000, q: 1.2, dur: 0.02, vol: 0.004 * 1.4, delay: 0.01 },
        ], rand);
        const old = avgLoud(oldRoad, 10, rand) + 20 * Math.log10(0.7 / volumeGain(0.7));
        expect(old - step).toBeGreaterThan(5);
    });

    it('push off the ground by what it is, and the jump itself is a soft rush of air', () => {
        const rand = seededRng(9);
        expect(pushOff('carpet', rand)).toEqual([]);
        expect(pushOff('sand', rand).length).toBeGreaterThan(0);
        expect(pushOff('grass', rand).some((l) => l.noise === 'crackle')).toBe(true);
        for (const s of ['stone', 'asphalt', 'tile'] as const) expect(avgLoud(() => pushOff(s, rand), 4, rand)).toBeLessThan(avgLoud(() => footstep(s, rand, 0, false), 4, rand));
        const air = jumpAir(rand);
        expect(air.every((l) => l.noise === 'pink')).toBe(true);
    });
});

describe('the wildlife and the venues', () => {
    it('no bird sings the same kind of song twice running, and no two songs are the same', () => {
        const rand = seededRng(11);
        let last = birdsong(rand);
        for (let i = 0; i < 200; i++) {
            const next = birdsong(rand, last.kind);
            expect(next.kind).not.toBe(last.kind);
            expect(next.hits).not.toEqual(last.hits);
            for (const h of next.hits) expect(h.vol).toBeLessThan(0.015);
            last = next;
        }
    });
    it('each venue has a few sounds of its own, never the same one twice running', () => {
        const rand = seededRng(5);
        for (const v of Object.keys(VENUE_GAP) as Venue[]) {
            let last = -1;
            const kinds = new Set<number>();
            for (let i = 0; i < 60; i++) {
                const out = venueSound(v, rand, last);
                expect(out.variant).not.toBe(last);
                expect(out.hits.length).toBeGreaterThan(0);
                for (const h of out.hits) expect(h.vol).toBeLessThan(0.02);
                kinds.add(out.variant); last = out.variant;
            }
            expect(kinds.size).toBeGreaterThanOrEqual(2);
        }
    });
    it('using things sounds like the thing', () => {
        const rand = seededRng(1);
        expect(useSound('Drive', 'Car', rand)).toBe('quiet');
        expect(useSound('Race', 'Festival Dash', rand)).toBe('quiet');
        expect(useSound('Next channel', 'Wobble TV', rand)).toBe('click');
        expect(Array.isArray(useSound('Sit', 'Bench', rand))).toBe(true);
        const a = useSound('Play', 'Wobble Kart', rand) as Hit[], b = useSound('Play', 'Prop Hunt', rand) as Hit[];
        expect(shape(a)).not.toBe(shape(b));
    });
    it("the Dash's gates climb as the run goes on", () => {
        let prev = 0;
        for (let i = 1; i <= 10; i++) { const c = gateChime(i, 11, true); expect(c.f).toBeGreaterThanOrEqual(prev); prev = c.f; }
        expect(gateChime(10, 11, true).f).toBeGreaterThan(gateChime(1, 11, true).f);
        const up = gateChime(3, 11, true), down = gateChime(3, 11, false);
        expect(up.f2! / up.f).toBeGreaterThan(down.f2! / down.f);
    });
    it('play() passes the pan along and skips what would be inaudible', () => {
        const s = new FakeSound();
        play(s, [{ k: 't', f: 440, dur: 0.1, vol: 0.01 }, { k: 'n', freq: 900, q: 1, dur: 0.1, vol: 0.0001 }], 1, 0.4);
        expect(s.tones).toHaveLength(1);
        expect(s.tones[0]!.pan).toBe(0.4);
        expect(s.noises).toHaveLength(0);
        play(s, [{ k: 't', f: 440, dur: 0.1, vol: 0.01 }], 0);
        expect(s.tones).toHaveLength(1);
    });
});

// ---------- timing ----------

describe('now-and-then sounds', () => {
    it('answer quickly when you arrive, then space themselves out the longer you stay', () => {
        const rand = seededRng(7), ev = new Occasional([4, 8]);
        const times: number[] = [];
        for (let t = 0; t < 600; t += 0.1) if (ev.due(0.1, 1, rand)) times.push(t);
        expect(times[0]!).toBeLessThan(4);
        const gaps = times.slice(1).map((t, i) => t - times[i]!);
        const early = gaps.slice(0, 5).reduce((a, b) => a + b, 0) / 5, late = gaps.slice(-5).reduce((a, b) => a + b, 0) / 5;
        expect(late).toBeGreaterThan(early * 1.5);
        // never closer than the shortest wait, never further than the longest worn-out one
        for (const g of gaps) { expect(g).toBeGreaterThanOrEqual(4 - 0.11); expect(g).toBeLessThanOrEqual(8 * 2.5 + 0.11); }
    });
    it('never happen where they do not belong', () => {
        const ev = new Occasional([1, 2]), rand = seededRng(1);
        for (let t = 0; t < 100; t += 0.1) expect(ev.due(0.1, 0, rand)).toBe(false);
    });
    it('the sea breathes: one break per wave, every 7 to 11 seconds', () => {
        const sw = new Swell(seededRng(2));
        const crests: number[] = [];
        let lo = 1, hi = 0;
        for (let t = 0; t < 300; t += 0.1) { if (sw.step(0.1)) crests.push(t); lo = Math.min(lo, sw.level); hi = Math.max(hi, sw.level); }
        const gaps = crests.slice(1).map((t, i) => t - crests[i]!);
        expect(crests.length).toBeGreaterThan(25);
        for (const g of gaps) { expect(g).toBeGreaterThan(3.4); expect(g).toBeLessThan(11.5); }
        expect(lo).toBeLessThan(0.35); expect(hi).toBeGreaterThan(0.9);
    });
});

// ---------- the soundscape ----------

describe('the soundscape', () => {
    const shore = (): Ear => { const [x, z] = COAST[2]!; return ear(x, z + 15); };

    it('waits for audio to start, then plays its beds and stops them when you leave', () => {
        const s = new FakeSound(); s.ready = false;
        const sc = new Soundscape(() => s, { rand: seededRng(1) });
        run(sc, shore(), 2);
        expect(s.loops).toHaveLength(0);
        s.ready = true;
        run(sc, shore(), 2);
        expect(s.live).toHaveLength(3);
        sc.stop();
        expect(s.live).toHaveLength(0);
        // back in town: new beds
        run(sc, shore(), 1);
        expect(s.live).toHaveLength(3);
    });

    it('low-end devices get two beds and no fountain drips', () => {
        const s = new FakeSound(), sc = new Soundscape(() => s, { lowEnd: true, rand: seededRng(1) });
        // at night, so no birdsong gets counted as a drip (a drip: a 30 to 50 ms bloop under 2.2 kHz)
        run(sc, ear(PLAZA.x + 12, PLAZA.z, { dayK: 0 }), 60);
        expect(s.live).toHaveLength(2);
        expect(s.tones.filter(isDrip).length).toBe(0);
    });

    it('the surf is loud on the shore and gone in the plaza; the fountain the other way round', () => {
        const s = new FakeSound(), sc = new Soundscape(() => s, { rand: seededRng(4) });
        run(sc, shore(), 12);
        const [surf, water] = s.live;
        const surfAtShore = surf!.gain;
        expect(surfAtShore).toBeGreaterThan(0.02);
        run(sc, ear(PLAZA.x + 12, PLAZA.z), 3);
        expect(surf!.gain).toBeLessThan(surfAtShore * 0.05);
        expect(water!.gain).toBeGreaterThan(0.01);
    });

    it('the shops block the surf: silent on the promenade in front of them, back on the shore behind them', () => {
        const s = new FakeSound(), sc = new Soundscape(() => s, { rand: seededRng(4) });
        // just outside the pizza place, then along the promenade and inside
        for (const at of [ear(75, -12, { y: 0.5 }), ear(-30, -5, { y: 0.5 }), ear(0, 5), ear(75, -40, { y: 0.5 }), ear(180, -10, { y: 0.5 })]) {
            run(sc, at, 4);
            expect(s.live[0]!.gain).toBeLessThan(1e-4);
        }
        // behind the row, by the water
        run(sc, ear(0, -75), 12);
        expect(s.live[0]!.gain).toBeGreaterThan(0.01);
        // round the row's west end, the waves come back
        run(sc, ear(-150, -10), 12);
        expect(s.live[0]!.gain).toBeGreaterThan(0.002);
    });

    it('follows the ambience setting live, and stops altogether at zero', () => {
        const s = new FakeSound(), sc = new Soundscape(() => s, { rand: seededRng(9) });
        const at = ear(PLAZA.x + 12, PLAZA.z);
        run(sc, at, 3);
        const water = s.live[1]!, full = water.gain;
        s.ambienceVolume = 0.325;
        run(sc, at, 0.5);
        expect(water.gain / full).toBeGreaterThan(0.4);
        expect(water.gain / full).toBeLessThan(0.6);
        s.ambienceVolume = 0;
        run(sc, at, 0.5);
        expect(s.live).toHaveLength(0);
        s.clear();
        run(sc, at, 120);
        expect(s.shots).toBe(0);
        expect(s.live).toHaveLength(0);
    });

    it('a full hush is silence too', () => {
        const s = new FakeSound(), sc = new Soundscape(() => s, { rand: seededRng(9) });
        run(sc, ear(-90, 200), 120, 0);
        expect(s.shots + s.live.length).toBe(0);
    });

    it('never chatters: a long stay anywhere stays sparse', () => {
        const spots: Ear[] = [
            ear(PLAZA.x + 20, PLAZA.z - 45), ear(-90, 200), shore(), ear(-90, 200, { dayK: 0 }), ear(-45, -40, { y: 0.5 }), ear(45, -40, { y: 0.5 }),
            ear(180, -50, { y: 0.5 }), ear(-150, 160), ear(PLAZA.x + 12, PLAZA.z),
        ];
        for (const at of spots) {
            const s = new FakeSound(), sc = new Soundscape(() => s, { rand: seededRng(21) });
            run(sc, at, 600);
            const all = [...s.tones, ...s.noises];
            for (const h of all) expect(h.vol).toBeLessThan(0.05);
            expect(all.length).toBeGreaterThan(0);
            // at most about one note every second on average, even right by the fountain or in the arcade
            expect(all.length / 600).toBeLessThan(at.x === PLAZA.x + 12 ? 2 : 1.6);
        }
    });

    it('each shop answers soon after you walk in, and the sounds stop once you are far away', () => {
        const s = new FakeSound(), sc = new Soundscape(() => s, { rand: seededRng(13) });
        run(sc, ear(-90, 200, { dayK: 0 }), 5);
        s.clear();
        run(sc, ear(-45, -40, { y: 0.5, dayK: 0 }), 6);
        expect(s.shots).toBeGreaterThan(0);
        s.clear();
        // night, inland, away from the shops, the shore and the lava: crickets and a far buoy (tones), no clinks or foam
        run(sc, ear(-60, 30, { dayK: 0 }), 60);
        expect(s.noises).toHaveLength(0);
    });

    it('birds sing by day, crickets by night', () => {
        const day = new FakeSound(), night = new FakeSound();
        run(new Soundscape(() => day, { rand: seededRng(3) }), ear(-90, 200), 120);
        run(new Soundscape(() => night, { rand: seededRng(3) }), ear(-90, 200, { dayK: 0 }), 120);
        const high = (s: FakeSound) => s.tones.filter((t) => t.f > 4000 && t.dur < 0.015).length;
        expect(day.tones.length).toBeGreaterThan(0);
        expect(high(night)).toBeGreaterThan(0);
        expect(high(day)).toBe(0);
    });

    it('pans a sound toward where it is', () => {
        const s = new FakeSound(), sc = new Soundscape(() => s, { rand: seededRng(17) });
        // just east of the fountain, facing north (right = +x): the drips are to the left
        run(sc, ear(PLAZA.x + 12, PLAZA.z, { rx: 1, rz: 0, dayK: 0 }), 60);
        const drips = s.tones.filter(isDrip);
        expect(drips.length).toBeGreaterThan(0);
        expect(drips.reduce((a, t) => a + t.pan!, 0) / drips.length).toBeLessThan(-0.3);
    });
});

describe('TownAudio', () => {
    it('steps by surface, alternating feet, and leaves the ambience setting out of it', () => {
        const s = new FakeSound(), a = new TownAudio(() => s, { rand: seededRng(1) });
        s.ambienceVolume = 0;
        a.step(-45, 0.5, -40, false); a.step(-45, 0.5, -40, false);
        // raw layers only: nothing goes through tone() or noise(), where the scene would make it a mallet
        expect(s.shots).toBe(0);
        expect(new Set(s.raw.map((r) => r.o.pan))).toEqual(new Set([0.08, -0.08]));
        // the café's boards keep a touch of the room; the island's grass is close and dry
        expect(s.raw[0]!.o.dry).toBe(false);
        s.clear();
        a.step(-90, 0, 200, true);
        expect(s.raw[0]!.o.dry).toBe(true);
        expect(DRY.grass && DRY.sand && !DRY.asphalt).toBe(true);
        s.clear();
        a.land(POND.x, 0, POND.z, 120);
        expect(s.raw).toHaveLength(1);
        expect(s.raw[0]!.ls.length).toBeGreaterThan(4);
        s.clear();
        // the whole jump: the ground's push-off and the air; in mid-air, just the air
        a.jump(-112, 0, 180); const onSand = s.raw[0]!.ls.length;
        s.clear();
        a.jump(-112, 30, 180, false);
        expect(s.raw[0]!.ls.length).toBeLessThan(onSand);
        s.clear();
        a.use('Drive', 'Car'); expect(s.shots + s.clicks).toBe(0);
        a.use('Next channel', 'TV'); expect(s.clicks).toBe(1);
        a.use('Sit', 'Bench'); expect(s.shots).toBeGreaterThan(0);
    });
    it('does nothing before the engine has a sound', () => {
        const a = new TownAudio(() => null);
        expect(() => { a.step(0, 0, 0, true); a.land(0, 0, 0, 90); a.push(0, 0, 0); a.jump(0, 0, 0); a.use('Sit', 'Bench'); a.frame(1, ear(0, 0), 1); a.stop(); }).not.toThrow();
    });
});
