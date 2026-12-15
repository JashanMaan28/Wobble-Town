// Listening to every scene: each cue, tone and noise is rendered offline (audio-render.ts follows WebAudio's
// envelopes and filters) and measured, so these check how things actually sound, not just which nodes get built:
// every scene's cues differ from every other scene's, levels stay in a considered range, game notes keep their pitch,
// repeats vary without turning into something else, and the menus get a dry soft button and a page flick.

import { describe, expect, it } from 'vitest';
import { GAME_IDS } from '../../shared/games';
import type { Layer } from './audio-kit';
import { roomImpulse } from './audio-mix';
import { distance, measure, pitchOf, renderLayers, type Features } from './audio-render';
import { CUES, DEFAULT_SCENE, SCENES, cueCtx, sceneProfile, type CueName } from './audio-scenes';

const RATE = 22050;
const seeded = (s = 7) => () => ((s = (s * 16807) % 2147483647) / 2147483647);
const IDS = Object.keys(SCENES);
const DESK = new Set(['title', 'menu']);
const isDeskPair = (a: string, b: string) => DESK.has(a) && DESK.has(b);

const render = (ls: Layer[], rand = seeded(), lowEnd = false) => renderLayers(ls, { rate: RATE, rand, lowEnd });
const cueLayers = (id: string, cue: CueName, rand = seeded(), rep = false) => { const p = SCENES[id]!; return p.cues[cue](cueCtx(p, rand, rep, 0)); };

const memo = new Map<string, Features>();
const cueF = (id: string, cue: CueName): Features => {
    const k = id + ':' + cue;
    let f = memo.get(k);
    if (!f) { f = measure(render(cueLayers(id, cue)), RATE); memo.set(k, f); }
    return f;
};
const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s[s.length >> 1]!; };

describe('scenes', () => {
    it('has a sound for every game, the town, the title and the menu; anything else plays as the town', () => {
        for (const id of [...GAME_IDS, 'town', 'title', 'menu']) expect(SCENES[id], id).toBeDefined();
        expect(sceneProfile('nowhere').id).toBe(DEFAULT_SCENE);
        expect(sceneProfile('toString').id).toBe(DEFAULT_SCENE);
        expect(sceneProfile('kart').id).toBe('kart');
    });

    it('every cue in every scene is well formed', () => {
        for (const id of IDS) for (const cue of CUES) for (const rep of [false, true]) {
            const ls = cueLayers(id, cue, seeded(3), rep);
            expect(ls.length, `${id} ${cue}`).toBeGreaterThan(0);
            for (const l of ls) {
                const where = `${id} ${cue} ${JSON.stringify(l)}`;
                expect(l.vol > 0 && l.vol < 0.12, where).toBe(true);
                expect(l.dur > 0 && l.dur <= 2.5, where).toBe(true);
                expect((l.delay ?? 0) >= 0 && (l.delay ?? 0) < 2, where).toBe(true);
                expect(!!l.noise !== (l.f !== undefined), where).toBe(true);
                if (l.f !== undefined) expect(l.f >= 20 && l.f <= 16000, where).toBe(true);
                if (l.f2) expect(l.f2 >= 20 && l.f2 <= 16000, where).toBe(true);
                if (l.filter) expect(l.filter.f >= 20 && (!l.filter.to || l.filter.to >= 20), where).toBe(true);
                if (l.fm) expect(l.fm.ratio > 0 && l.fm.index > 0, where).toBe(true);
            }
        }
    });

    it('every cue renders audibly, without anything near clipping', () => {
        for (const id of IDS) for (const cue of CUES) {
            const f = cueF(id, cue);
            expect(f.peak, `${id} ${cue}`).toBeLessThan(0.3);
            expect(f.loudA, `${id} ${cue}`).toBeGreaterThan(-72);
            expect(Number.isFinite(f.centroid)).toBe(true);
        }
    });

    it('levels are considered: each cue sits within 12 dB of the same cue elsewhere, and the menus are never louder', () => {
        for (const cue of CUES) {
            const lv = Object.fromEntries(IDS.map((id) => [id, cueF(id, cue).loudA]));
            const mid = median(IDS.filter((id) => !DESK.has(id)).map((id) => lv[id]!));
            for (const id of IDS) {
                if (DESK.has(id)) { expect(lv[id]!, `${id} ${cue}`).toBeLessThan(mid + 3); expect(lv[id]!, `${id} ${cue}`).toBeGreaterThan(mid - 16); }
                else expect(Math.abs(lv[id]! - mid), `${id} ${cue}: ${lv[id]!.toFixed(1)} vs ${mid.toFixed(1)}`).toBeLessThan(12);
            }
        }
    });

    it('no two scenes share a cue: every pair sounds measurably different', () => {
        for (const cue of CUES) for (let i = 0; i < IDS.length; i++) for (let k = i + 1; k < IDS.length; k++) {
            const a = IDS[i]!, b = IDS[k]!;
            if (isDeskPair(a, b)) continue;
            expect(distance(cueF(a, cue), cueF(b, cue)), `${cue}: ${a} vs ${b}`).toBeGreaterThan(0.15);
        }
    });

    it('no scene is a reskin of another: its ten cues together are far from every other scene', () => {
        for (let i = 0; i < IDS.length; i++) for (let k = i + 1; k < IDS.length; k++) {
            const a = IDS[i]!, b = IDS[k]!;
            if (isDeskPair(a, b)) continue;
            const total = CUES.reduce((s, cue) => s + distance(cueF(a, cue), cueF(b, cue)), 0);
            expect(total, `${a} vs ${b}`).toBeGreaterThan(4);
        }
    });

    it('the menus click like a soft physical button, dry, and pop like a page being flicked', () => {
        const town = cueF('town', 'click');
        for (const id of ['title', 'menu']) {
            expect(SCENES[id]!.room).toBeNull();
            const c = cueF(id, 'click');
            expect(c.dur, `${id} click`).toBeLessThan(0.09);
            expect(c.attack, `${id} click`).toBeLessThan(0.012);
            // a muffled press, not a ping: dark, and quieter than the town's wooden peg
            expect(c.centroid, `${id} click`).toBeLessThan(1500);
            expect(c.loudA, `${id} click`).toBeLessThan(town.loudA);
            const p = cueF(id, 'pop');
            // paper: noisy, bright and quick, with a flutter rather than a single tick
            expect(p.flat, `${id} pop`).toBeGreaterThan(0.25);
            expect(p.centroid, `${id} pop`).toBeGreaterThan(2000);
            expect(p.dur, `${id} pop`).toBeLessThan(0.15);
            expect(p.dur, `${id} pop`).toBeGreaterThan(0.03);
        }
    });

    it("a game's notes keep their pitch (and glide) in every scene, whatever the instrument", () => {
        const rand = seeded(11);
        for (const id of IDS) for (const w of ['sine', 'triangle', 'square', 'sawtooth'] as const) {
            for (const f of [196, 440, 880]) {
                const x = render(SCENES[id]!.tone[w]({ f, f2: null, dur: 0.4, vol: 0.05, delay: 0 }, rand));
                expect(pitchOf(x, RATE) / f, `${id} ${w} ${f}`).toBeGreaterThan(0.97);
                expect(pitchOf(x, RATE) / f, `${id} ${w} ${f}`).toBeLessThan(1.03);
            }
            // the note's own layer carries the asked pitch, glide and timing exactly
            const ls = SCENES[id]!.tone[w]({ f: 523.25, f2: 784, dur: 0.3, vol: 0.05, delay: 0.25 }, rand);
            expect(ls.some((l) => l.f === 523.25 && l.f2 === 784 && l.delay === 0.25 && l.dur === 0.3), `${id} ${w}`).toBe(true);
            expect(ls.every((l) => (l.delay ?? 0) >= 0.25), `${id} ${w}`).toBe(true);
        }
    });

    it("each scene voices a game's tone() and noise() its own way", () => {
        const sig = (id: string): Features[] => {
            const p = SCENES[id]!, out: Features[] = [];
            for (const w of ['sine', 'triangle', 'square', 'sawtooth'] as const) out.push(measure(render(p.tone[w]({ f: 440, f2: null, dur: 0.25, vol: 0.05, delay: 0 }, seeded(5))), RATE));
            out.push(measure(render(p.noise({ dur: 0.1, vol: 0.05, freq: 1500, q: 1, delay: 0 }, seeded(5))), RATE));
            return out;
        };
        const sigs = Object.fromEntries(IDS.map((id) => [id, sig(id)]));
        for (let i = 0; i < IDS.length; i++) for (let k = i + 1; k < IDS.length; k++) {
            const a = IDS[i]!, b = IDS[k]!;
            const d = sigs[a]!.reduce((s, f, n) => s + distance(f, sigs[b]![n]!), 0);
            expect(d, `${a} vs ${b}`).toBeGreaterThan(0.3);
        }
    });

    it('repeats vary, but stay recognisably the same sound', () => {
        for (const cue of ['step', 'click', 'pop', 'jump', 'land'] as const) {
            let inside = 0, across = 0, ni = 0, na = 0;
            for (const id of IDS) {
                const rand = seeded(id.length * 31 + 1);
                const takes = [0, 1, 2, 3].map(() => render(cueLayers(id, cue, rand, true), rand));
                // never sample-identical copies
                for (let t = 1; t < takes.length; t++) {
                    const a = takes[0]!, b = takes[t]!;
                    let diff = 0; for (let i = 0; i < Math.min(a.length, b.length); i++) diff = Math.max(diff, Math.abs(a[i]! - b[i]!));
                    expect(diff, `${id} ${cue}`).toBeGreaterThan(1e-5);
                }
                const fs = takes.map((x) => measure(x, RATE));
                for (let t = 1; t < fs.length; t++) { inside += distance(fs[0]!, fs[t]!); ni++; }
                for (const other of IDS) if (other !== id && !isDeskPair(id, other)) { across += distance(fs[0]!, cueF(other, cue)); na++; }
            }
            expect(inside / ni, cue).toBeLessThan((across / na) * 0.5);
        }
    });

    it('a phone skips the details but keeps the character and the level', () => {
        for (const id of IDS) for (const cue of CUES) {
            const full = cueF(id, cue), low = measure(render(cueLayers(id, cue), seeded(), true), RATE);
            expect(Math.abs(full.loudA - low.loudA), `${id} ${cue}`).toBeLessThan(4);
        }
        const total = (low: boolean) => IDS.reduce((s, id) => s + CUES.reduce((t, cue) => t + cueLayers(id, cue).filter((l) => !(low && l.detail)).length, 0), 0);
        expect(total(true)).toBeLessThan(total(false) * 0.9);
    });

    it('each scene rings in its own room (or none), and every room dies away', () => {
        const rooms = new Map<string, NonNullable<(typeof SCENES)[string]['room']>>();
        for (const id of IDS) { const r = SCENES[id]!.room; if (r) rooms.set(r.name, r); else expect(SCENES[id]!.send).toBe(0); }
        expect(rooms.size).toBeGreaterThanOrEqual(16);
        const tails: number[] = [];
        for (const spec of rooms.values()) {
            const [l, r] = roomImpulse(8000, spec, seeded(2));
            expect(Math.max(...l.map(Math.abs), ...r.map(Math.abs)), spec.name).toBeLessThanOrEqual(0.95);
            const e = (a: Float32Array, from: number, to: number) => { let s = 0; for (let i = Math.floor(from * a.length); i < Math.floor(to * a.length); i++) s += a[i]! * a[i]!; return s; };
            expect(e(l, 0, 0.3), spec.name).toBeGreaterThan(e(l, 0.7, 1) * 8);
            tails.push(l.length / 8000);
        }
        // from a tight back room to the open sky
        expect(Math.max(...tails) / Math.min(...tails)).toBeGreaterThan(4);
    });
});
