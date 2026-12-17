// Wobble RNG's sound, without a speaker: the recipes are rendered offline and measured (rarer must be bigger, nothing
// may clip), and the cutscene and the lobby events are run against a fake Sound to see that every cue makes a sound,
// that distance works, and that nothing is left humming.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AURA, AURAS, TIER_ORDER, tierRank } from '../../../shared/rng/auras';
import type { Layer } from '../../engine/audio-kit';
import { renderLayers } from '../../engine/audio-render';
import type { LayerOpts, LoopOptions, Sound } from '../../engine/sound';
import { cutPlan } from '../../state/rngcut';
import { EVENT_IDS, eventPlan, type HitKind } from '../../town/rng/eventplan';
import { EVENT_SFX_IDS, auraZap, cutSfx, farGain, farLp, flavour, hitLayers, landLayers, reelTicker, remoteRollSting, revealLayers, startEventSfx, stepLayers, themeOf, type CutPhase } from './sfx';

// the recipes are random (detune, scatter, noise); a seeded generator keeps the loudness comparisons steady run to run
beforeEach(() => {
    let a = 0x9e3779b9;
    vi.spyOn(Math, 'random').mockImplementation(() => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    });
});
afterEach(() => { vi.mocked(Math.random).mockRestore(); });

interface FakeLoop { o: LoopOptions; stopped: boolean; gain: number; top: number; pan?: number; sets: number }
function fake() {
    const calls: { ls: Layer[]; o: LayerOpts }[] = [], loops: FakeLoop[] = [];
    let ducks = 0;
    const s = {
        ready: true, now: () => 0, music: { duck() { ducks++; } },
        layers(ls: Layer[], o: LayerOpts = {}) { calls.push({ ls, o }); },
        loop(o: LoopOptions) {
            const l: FakeLoop = { o, stopped: false, gain: o.gain, top: o.gain, pan: o.pan, sets: 0 };
            loops.push(l);
            return { set(p: { gain?: number; pan?: number }) { l.sets++; if (p.gain !== undefined) { l.gain = p.gain; l.top = Math.max(l.top, p.gain); } if (p.pan !== undefined) l.pan = p.pan; }, stop() { l.stopped = true; } };
        },
    };
    return { s: s as unknown as Sound, calls, loops, ducks: () => ducks };
}
const peakOf = (ls: readonly Layer[]): number => { let p = 0; for (const v of renderLayers(ls, { rate: 11025 })) p = Math.max(p, Math.abs(v)); return p; };
const energy = (ls: readonly Layer[]): number => { let e = 0; for (const v of renderLayers(ls, { rate: 11025 })) e += v * v; return e; };
const sane = (ls: readonly Layer[]): void => { for (const l of ls) { expect(l.vol).toBeGreaterThan(0); expect(l.dur).toBeGreaterThan(0); expect(Number.isFinite(l.vol + l.dur + (l.delay ?? 0) + (l.f ?? 1))).toBe(true); expect(l.noise || l.f! > 15).toBeTruthy(); } };
const HERE = { dist: 5, pan: 0 };

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(1_000_000); });
afterEach(() => { vi.useRealTimers(); });

describe('distance', () => {
    it('is full close by, about -12 dB at 80 m, and still there at 200 m when nothing limits its reach', () => {
        expect(farGain(0)).toBe(1);
        expect(farGain(15)).toBe(1);
        expect(20 * Math.log10(farGain(80))).toBeGreaterThan(-13);
        expect(20 * Math.log10(farGain(80))).toBeLessThan(-11);
        expect(farGain(200)).toBeGreaterThan(0.08);
        for (let d = 0; d < 400; d += 7) expect(farGain(d + 7)).toBeLessThanOrEqual(farGain(d));
    });
    it('fades to nothing at a tier\'s reach, and takes the top off far sounds', () => {
        expect(farGain(80, 220)).toBeCloseTo(farGain(80));
        expect(farGain(220, 220)).toBe(0);
        expect(farGain(NaN)).toBe(1);
        expect(farLp(5)).toBeGreaterThan(15000);
        expect(farLp(80)).toBeLessThan(5000);
        expect(farLp(1000)).toBeGreaterThanOrEqual(700);
    });
});

describe('a rare roll\'s moment', () => {
    const rarest = (tier: string) => AURAS.filter((a) => a.tier === tier);

    it('gets bigger with every tier, and never clips', () => {
        let last = 0;
        for (const tier of TIER_ORDER.slice(2)) {
            let e = Infinity;
            for (const a of rarest(tier)) {
                const ls = revealLayers(a);
                sane(ls);
                expect(peakOf(ls), a.id).toBeLessThan(tier === 'impossible' ? 1 : 0.6);
                e = Math.min(e, energy(ls));
            }
            expect(e, tier).toBeGreaterThan(last);
            last = e;
        }
    }, 30_000); // renders every reveal offline: slow when the whole suite shares the machine
    it('the Impossible detonation dwarfs everything under it', () => {
        expect(peakOf(revealLayers(AURA.get('zeropoint')!))).toBeGreaterThan(peakOf(revealLayers(AURA.get('halcyon')!)) * 1.4);
    });
    it('keeps to a budget of layers (fewer on a phone)', () => {
        for (const a of AURAS) {
            const ls = revealLayers(a);
            expect(ls.length, a.id).toBeLessThanOrEqual(72);
            expect(ls.filter((l) => !l.detail).length, a.id).toBeLessThanOrEqual(42);
        }
        expect(revealLayers(AURA.get('fizz')!)).toEqual([]);
    });
    it('every aura with a moment has a theme, and its flavour is a real sound', () => {
        for (const a of AURAS) {
            if (tierRank(a.tier) < 2) continue;
            const th = themeOf(a);
            expect(th, a.id).not.toBeNull();
            const ls = flavour(th, 0.04);
            expect(ls.length).toBeGreaterThan(0);
            sane(ls);
        }
        expect(flavour(null, 0.04)).toEqual([]);
    });
    it('the orb\'s steps climb in pitch and weight', () => {
        let last = 0;
        for (let k = 0; k < 8; k++) { const ls = stepLayers(k, k === 7); sane(ls); const e = energy(ls); expect(e).toBeGreaterThan(last * 0.9); last = e; expect(peakOf(ls)).toBeLessThan(0.3); }
        expect(energy(stepLayers(7))).toBeGreaterThan(energy(stepLayers(0)) * 3);
    });
    it('the landing is a tick for a Common and a thud for anything with a moment', () => {
        expect(peakOf(landLayers('common'))).toBeLessThan(0.05);
        expect(peakOf(landLayers('legendary'))).toBeGreaterThan(peakOf(landLayers('common')) * 2);
        expect(landLayers('common', true).length).toBeGreaterThan(landLayers('common').length);
    });

    it('plays through every tier\'s plan and leaves nothing running, skipped or not', () => {
        for (const tier of TIER_ORDER.slice(2)) {
            const plan = cutPlan(tier)!, a = rarest(tier)[0]!;
            for (const skipAt of [Infinity, plan.burst - 300, 600]) {
                const f = fake(), cs = cutSfx(f.s, a, plan);
                let ph: CutPhase = 'charge', st = -1;
                for (let t = 0; t <= plan.ms && t < skipAt; t += 16) {
                    const np: CutPhase = t >= plan.burst ? 'reveal' : plan.crack !== null && t >= plan.crack ? 'crack' : plan.scene && t >= plan.scene[0] ? 'scene' : plan.blackout && t >= plan.blackout[0] ? 'blackout'
                        : plan.fizzle && t >= plan.fizzle[0] && t < plan.fizzle[1] ? 'fizzle' : 'charge';
                    if (np !== ph) { cs.phase(np, ph); ph = np; }
                    if (ph === 'charge' || ph === 'fizzle') { let k = -1; plan.steps.forEach((s2, i) => { if (t >= s2.t) k = i; }); if (k !== st) { st = k; if (k >= 0) cs.step(k); } }
                    if (ph === 'blackout' && t % 400 < 16) cs.glitch();
                    cs.frame(t);
                }
                cs.stop();
                expect(f.loops.length, tier).toBeGreaterThanOrEqual(2);
                expect(f.loops.every((l) => l.stopped), `${tier} skipped at ${skipAt}`).toBe(true);
                for (const l of f.loops) expect(l.top).toBeLessThan(0.1);
                for (const c of f.calls) sane(c.ls);
                // nothing after it's stopped
                const n = f.calls.length; cs.step(1); cs.frame(plan.ms); cs.phase('reveal', 'charge');
                expect(f.calls.length).toBe(n);
                if (skipAt === Infinity) {
                    expect(f.calls.some((c) => c.o.key === 'rng.reveal' && (c.o.hall ?? 0) > 0)).toBe(true);
                    expect(f.ducks() > 0).toBe(tierRank(tier) >= 4);
                }
            }
        }
    });
    it('Impossible has a heartbeat in the dark, cracks that speed up, and a hush before the burst', () => {
        const plan = cutPlan('impossible')!, f = fake(), cs = cutSfx(f.s, AURA.get('tear')!, plan);
        const [b0, b1] = plan.blackout!;
        for (let t = 0; t < b0; t += 16) cs.frame(t);
        const rising = f.loops.length;
        expect(rising).toBe(3);
        cs.phase('blackout', 'charge');
        expect(f.loops.slice(0, rising).every((l) => l.stopped)).toBe(true);
        let n = f.calls.length;
        for (let t = b0; t < b1; t += 16) cs.frame(t);
        expect(f.calls.length - n).toBeGreaterThanOrEqual(3);
        cs.phase('scene', 'blackout');
        const [s0, s1] = plan.scene!;
        for (let t = s0; t < s1; t += 16) cs.frame(t);
        cs.phase('crack', 'scene');
        n = f.calls.length;
        for (let t = s1; t < plan.burst - 270; t += 16) cs.frame(t);
        expect(f.calls.length - n).toBeGreaterThanOrEqual(5);
        const live = () => f.loops.filter((l) => !l.stopped).length;
        expect(live()).toBe(2);
        for (let t = plan.burst - 270; t < plan.burst; t += 16) cs.frame(t);
        expect(live()).toBe(0);
        cs.stop();
    });
});

describe('the reel', () => {
    it('ticks on each flick, higher as it goes, and lands once', () => {
        const f = fake(), t0 = Date.now(), tick = reelTicker(f.s, { r: { a: 'fizz' }, t0, dur: 1600 });
        for (let i = 0; i < 120; i++) { vi.advanceTimersByTime(16); tick(); }
        const ticks = f.calls.filter((c) => c.o.key === 'rng.reel'), lands = f.calls.filter((c) => c.o.key === 'rng.land');
        expect(ticks.length).toBeGreaterThan(8);
        expect(ticks.length).toBeLessThanOrEqual(16);
        expect(ticks[ticks.length - 1]!.ls[1]!.f!).toBeGreaterThan(ticks[0]!.ls[1]!.f!);
        expect(lands.length).toBe(1);
    });
    it('a quick roll only lands', () => {
        const f = fake(), tick = reelTicker(f.s, { r: { a: 'fizz' }, t0: Date.now(), dur: 160 });
        tick(); tick();
        expect(f.calls.map((c) => c.o.key)).toEqual(['rng.land']);
    });
});

describe('the lobby events', () => {
    it('every event in the plan has a sound world of its own', () => {
        expect(EVENT_IDS.length).toBe(20);
        expect([...EVENT_SFX_IDS].sort()).toEqual([...EVENT_IDS].sort());
        expect(startEventSfx(fake().s, 'fizz', HERE, true)).toBeNull();
        expect(startEventSfx(fake().s, 'nope', HERE, true)).toBeNull();
    });

    for (const id of EVENT_IDS) {
        it(`${id}: every cue sounds, nothing clips, and it all stops`, () => {
            const f = fake(), plan = eventPlan(id)!, e = startEventSfx(f.s, id, HERE, false)!;
            let t = 0;
            for (const [at, cue] of plan.cues) {
                vi.advanceTimersByTime(at - t); t = at;
                const n = f.calls.length, sets = f.loops.reduce((a, l) => a + l.sets, 0) + f.loops.length;
                e.cue(cue, HERE);
                for (const kind of plan.hits) e.hit(kind, { dist: 30, pan: 0.5 });
                // a cue is heard: a one-shot, or a change to a bed (the end only has to let go)
                if (cue !== 'end') expect(f.calls.length - n - plan.hits.length > 0 || f.loops.reduce((a, l) => a + l.sets, 0) + f.loops.length > sets, cue).toBe(true);
            }
            expect(f.loops.length, 'beds').toBeGreaterThan(0);
            for (const l of f.loops) expect(l.top).toBeLessThan(0.1);
            for (const c of f.calls) { sane(c.ls); expect(peakOf(c.ls)).toBeLessThan(AURA.get(id)!.tier === 'impossible' ? 1 : 0.6); }
            // 'end' lets the beds go by themselves
            vi.advanceTimersByTime(2000);
            expect(f.loops.every((l) => l.stopped)).toBe(true);
            e.stop();
            const n = f.calls.length;
            vi.advanceTimersByTime(60_000);
            e.cue('start', HERE); e.hit(plan.hits[0]!, HERE);
            expect(f.calls.length).toBe(n);
            expect(vi.getTimerCount()).toBe(0);
        });
    }

    it('stop() mid-event stops every bed and every timer at once', () => {
        for (const id of EVENT_IDS) {
            const f = fake(), plan = eventPlan(id)!, e = startEventSfx(f.s, id, HERE, true)!;
            let t = 0;
            for (const [at, cue] of plan.cues.slice(0, -2)) { vi.advanceTimersByTime(at - t); t = at; e.cue(cue, HERE); }
            vi.advanceTimersByTime(500);
            e.stop();
            expect(f.loops.every((l) => l.stopped), id).toBe(true);
            expect(vi.getTimerCount(), id).toBe(0);
        }
    });
    it('an event nobody ends still stops by itself', () => {
        const f = fake(), e = startEventSfx(f.s, 'zeropoint', HERE, true)!;
        e.cue('start', HERE); e.cue('open', HERE); e.cue('pull', HERE);
        expect(f.loops.some((l) => !l.stopped)).toBe(true);
        vi.advanceTimersByTime(eventPlan('zeropoint')!.ms + 6000);
        expect(f.loops.every((l) => l.stopped)).toBe(true);
        expect(vi.getTimerCount()).toBe(0);
    });
    it('is quieter, duller and to one side from far away; an Impossible one still carries across town', () => {
        const top = (c: { ls: Layer[] }) => Math.max(...c.ls.map((l) => l.vol));
        const at = (id: string, cue: string, w: { dist: number; pan: number }) => { const f = fake(), e = startEventSfx(f.s, id, w, true)!; e.cue('start', w); const n = f.calls.length; e.cue(cue, w); const c = f.calls[n]; e.stop(); return { c, f }; };
        const near = at('leviathan', 'breach', HERE), far = at('leviathan', 'breach', { dist: 80, pan: 1 });
        expect(top(far.c!) / top(near.c!)).toBeCloseTo(farGain(80), 1);
        expect(near.c!.o.lp).toBeUndefined();
        expect(far.c!.o.lp).toBeLessThan(5000);
        expect(far.c!.o.pan).toBeGreaterThan(0.5);
        expect(far.f.loops[0]!.pan).toBeGreaterThan(0.5);
        expect(far.f.loops[0]!.gain).toBeLessThan(near.f.loops[0]!.gain * 0.4);
        expect(at('leviathan', 'breach', { dist: 260, pan: 0 }).c).toBeUndefined();
        expect(top(at('zeropoint', 'bang', { dist: 200, pan: 0 }).c!)).toBeGreaterThan(0.03);
    });
    it('move() follows the listener without touching the beds every frame', () => {
        const f = fake(), e = startEventSfx(f.s, 'leviathan', HERE, true)!;
        e.cue('start', HERE);
        const bed = f.loops[0]!, g = bed.gain;
        for (let i = 0; i < 100; i++) e.move({ dist: 5.001 + i * 0.0001, pan: 0 });
        expect(bed.sets).toBe(0);
        e.move({ dist: 120, pan: -1 });
        expect(bed.sets).toBe(1);
        expect(bed.gain).toBeLessThan(g * 0.3);
        expect(bed.pan).toBeLessThan(-0.5);
        e.stop();
    });
    it('hits are cheap, and sized', () => {
        for (const kind of ['meteor', 'thunder', 'splash', 'shock', 'chime', 'glitch', 'ice', 'strike', 'bloom', 'coin'] as HitKind[]) {
            const ls = hitLayers(kind, 0.6);
            sane(ls);
            expect(ls.length, kind).toBeLessThanOrEqual(8);
            expect(ls.filter((l) => !l.detail).length, kind).toBeLessThanOrEqual(7);
            expect(peakOf(ls), kind).toBeLessThan(0.3);
            expect(Math.max(...hitLayers(kind, 1).map((l) => l.vol))).toBeGreaterThan(Math.max(...hitLayers(kind, 0).map((l) => l.vol)));
        }
    });
    it('the roller\'s own event skips the far-off announcement (their reveal already was one)', () => {
        const mine = fake(), theirs = fake();
        startEventSfx(mine.s, 'monarch', HERE, true)!.cue('start', HERE);
        startEventSfx(theirs.s, 'monarch', HERE, false)!.cue('start', HERE);
        expect(theirs.calls.length).toBe(mine.calls.length + 1);
    });
});

describe('the small sounds', () => {
    it('an aura\'s own zap is quiet, close by only, and at most one every 400 ms', () => {
        const f = fake();
        vi.advanceTimersByTime(1000);
        auraZap(f.s, 'voltage', { dist: 80, pan: 0 });
        expect(f.calls.length).toBe(0);
        auraZap(f.s, 'voltage', { dist: 10, pan: 0.5 });
        auraZap(f.s, 'thunderclap', { dist: 10, pan: 0.5 });
        expect(f.calls.length).toBe(1);
        expect(peakOf(f.calls[0]!.ls)).toBeLessThan(0.06);
        vi.advanceTimersByTime(401);
        auraZap(f.s, 'thunderclap', { dist: 10, pan: 0.5 });
        expect(f.calls.length).toBe(2);
    });
    it('someone else\'s roll rings from Legendary up, bigger by tier', () => {
        const f = fake();
        remoteRollSting(f.s, 'epic');
        expect(f.calls.length).toBe(0);
        remoteRollSting(f.s, 'legendary'); remoteRollSting(f.s, 'impossible');
        expect(f.calls.length).toBe(2);
        expect(energy(f.calls[1]!.ls)).toBeGreaterThan(energy(f.calls[0]!.ls));
        expect(peakOf(f.calls[1]!.ls)).toBeLessThan(0.4);
    });
});
