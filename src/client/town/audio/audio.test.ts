import { describe, expect, it } from 'vitest';
import type { LoopOptions, SoundLoop } from '../../engine/sound';
import { seededRng } from '../../engine/math';
import { COAST, PLAZA, RING } from '../layout';
import { birdsong, footstep, gateChime, impactOf, landing, play, pushOff, useSound, venueSound, VENUE_GAP, type Hit } from './cues';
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
    tone(f: number, dur: number, _type?: OscillatorType, vol = 0.1, _f2?: number | null, delay = 0, pan?: number): void { this.tones.push({ f, dur, vol, delay, pan }); }
    noise(dur: number, vol = 0.1, freq = 1000, _q?: number, delay = 0, pan?: number): void { this.noises.push({ freq, dur, vol, delay, pan }); }
    click(): void { this.clicks++; }
    loop(o: LoopOptions): SoundLoop | null { if (!this.ready) return null; const l = new FakeLoop(o); this.loops.push(l); return l; }
    get live(): FakeLoop[] { return this.loops.filter((l) => !l.stopped); }
    get shots(): number { return this.tones.length + this.noises.length; }
    clear(): void { this.tones = []; this.noises = []; this.clicks = 0; }
}

const ear = (x: number, z: number, o: Partial<Ear> = {}): Ear => ({ x, y: 0, z, rx: 1, rz: 0, dayK: 1, dawn: 0, ...o });

/** run the soundscape for `secs` at 60 frames a second */
function run(sc: Soundscape, e: Ear, secs: number, hush = 1): void {
    for (let i = 0, n = Math.round(secs * 60); i < n; i++) sc.frame(1 / 60, e, hush);
}

const isDrip = (t: { f: number; dur: number }): boolean => t.dur >= 0.03 && t.dur <= 0.05 && t.f >= 850 && t.f < 2200;
const loudness = (hits: readonly Hit[]): number => hits.reduce((a, h) => a + h.vol, 0);
/** a recipe's shape without its random wobble: what kinds of sound, roughly where in pitch */
const shape = (hits: readonly Hit[]): string => hits.map((h) => (h.k === 't' ? `t${Math.round(Math.log2(h.f) * 2)}` : `n${Math.round(Math.log2(h.freq) * 2)}`)).join(' ');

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
    it('every surface sounds different', () => {
        const seen = new Map<string, Surface>();
        for (const s of SURFACES) {
            const k = shape(footstep(s, () => 0.5, 0, false));
            expect(seen.get(k), `${s} sounds like ${seen.get(k)}`).toBeUndefined();
            seen.set(k, s);
        }
    });
    it('stay quiet, vary step to step, and get louder when you sprint', () => {
        const rand = seededRng(3);
        for (const s of SURFACES) {
            const walk = footstep(s, rand, 0, false), sprint = footstep(s, () => 0.5, 0, true), calm = footstep(s, () => 0.5, 0, false);
            for (const h of walk) { expect(h.vol).toBeGreaterThan(0); expect(h.vol).toBeLessThan(0.03); }
            expect(loudness(sprint)).toBeGreaterThan(loudness(calm));
        }
        const a = footstep('sand', rand, 0, false), b = footstep('sand', rand, 0, false);
        expect(a).not.toEqual(b);
        // grass is a swish, no knock
        expect(footstep('grass', rand, 0, false).every((h) => h.k === 'n')).toBe(true);
    });
    it('land harder the faster you hit the ground, and water splashes back down', () => {
        expect(impactOf(30)).toBe(0);
        expect(impactOf(500)).toBe(1);
        const soft = loudness(landing('wood', () => 0.5, 0)), hard = loudness(landing('wood', () => 0.5, 1));
        expect(hard).toBeGreaterThan(soft * 1.5);
        expect(landing('water', () => 0.5, 0.5).some((h) => (h.delay ?? 0) > 0.1)).toBe(true);
        expect(pushOff('stone', () => 0.5)).toEqual([]);
        expect(pushOff('sand', () => 0.5).length).toBeGreaterThan(0);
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
        const pans = new Set([...s.tones, ...s.noises].map((h) => h.pan));
        expect(pans).toEqual(new Set([0.1, -0.1]));
        s.clear();
        a.land(POND.x, 0, POND.z, 120);
        expect(s.shots).toBeGreaterThan(2);
        s.clear();
        a.use('Drive', 'Car'); expect(s.shots + s.clicks).toBe(0);
        a.use('Next channel', 'TV'); expect(s.clicks).toBe(1);
        a.use('Sit', 'Bench'); expect(s.shots).toBeGreaterThan(0);
    });
    it('does nothing before the engine has a sound', () => {
        const a = new TownAudio(() => null);
        expect(() => { a.step(0, 0, 0, true); a.land(0, 0, 0, 90); a.push(0, 0, 0); a.use('Sit', 'Bench'); a.frame(1, ear(0, 0), 1); a.stop(); }).not.toThrow();
    });
});
