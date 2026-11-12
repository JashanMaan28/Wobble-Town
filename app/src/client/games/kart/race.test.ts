import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { KN, TRACK_ORDER, WALL } from './constants';
import { botInput } from './bots';
import { itemWeights, pickItem, ITEM } from './items';
import { NO_INPUT, Race, rankRacers, type RaceHooks, type RacerSpec } from './race';
import { getTrack, wrap } from './track';

const noHooks = (): RaceHooks & { log: string[] } => {
    const log: string[] = [];
    return {
        log,
        fx() {}, sound: (s) => { log.push('sound:' + s); }, shake() {}, punch() {},
        lap: (k) => { log.push(`lap:${k.ridx}:${k.lap}`); }, finished: (k) => { log.push(`fin:${k.ridx}`); },
        boxTaken: (b) => { log.push('box:' + b); }, oil: () => { log.push('oil'); }, orb: () => { log.push('orb'); }, hazardGone: () => { log.push('gone'); },
        go: () => { log.push('go'); }, countdownLight: (n) => { log.push('light:' + n); },
    };
};
const spec = (o: Partial<RacerSpec> = {}): RacerSpec => ({ id: 'bot1', name: 'Bot', color: '#e53935', human: false, mine: false, local: true, skill: 1, charge: 1.8, items: 0.8, ...o });

describe('track', () => {
    it('samples every track into evenly spaced points round a closed loop', () => {
        for (const id of TRACK_ORDER) {
            const T = getTrack(id);
            expect(T.p.length).toBe(KN);
            expect(T.len).toBeGreaterThan(2000);
            // evenly spaced: every gap is close to the average
            for (let i = 0; i < KN; i += 97) expect(Math.abs(T.p[i].distanceTo(T.p[wrap(i + 1)]) - T.seg)).toBeLessThan(T.seg * 0.2);
            // the start line is on a fairly straight bit
            expect(Math.abs(T.curve(0, 0, 60))).toBeLessThan(0.5);
        }
        expect(getTrack('canyon').jumpIdx).toBeDefined();
    });

    it('finds the nearest point, the ground and the side of the road', () => {
        const T = getTrack('coast'), i = 500, p = T.p[i], r = T.r[i];
        const off = p.clone().addScaledVector(r, 10);
        expect(T.nearest(off, i - 20)).toBe(i);
        expect(T.lateral(off, i)).toBeCloseTo(10, 3);
        expect(T.groundY(p, i)).toBeCloseTo(p.y, 5);
        const mid = p.clone().lerp(T.p[i + 1], 0.5);
        expect(T.groundY(mid, i)).toBeCloseTo((p.y + T.p[i + 1].y) / 2, 1);
    });
});

describe('laps and places', () => {
    it('counts a lap only after passing halfway, and backing over the line takes it away', () => {
        const race = new Race(getTrack('sunset'), 2, 'fast', noHooks());
        const k = race.addRacer(spec());
        expect(k.lap).toBe(-1);
        // over the line from the grid: lap 0 starts
        k.prevIdx = KN - 5; k.idx = 3; race.countLaps(k);
        expect(k.lap).toBe(0); expect(k.half).toBe(false);
        // straight back over the line and forward again without going round: no extra lap
        k.prevIdx = 3; k.idx = KN - 3; race.countLaps(k);
        expect(k.lap).toBe(-1);
        k.prevIdx = KN - 3; k.idx = 2; race.countLaps(k);
        expect(k.lap).toBe(0);
        k.prevIdx = 2; k.idx = 4; race.countLaps(k);
        k.prevIdx = KN - 2; k.idx = 1; race.countLaps(k);
        expect(k.lap).toBe(0);   // never got halfway
        // round properly
        k.prevIdx = 1; k.idx = KN / 2; race.countLaps(k);
        k.prevIdx = KN - 2; k.idx = 1; race.countLaps(k);
        expect(k.lap).toBe(1);
        expect(k.progress).toBeCloseTo(race.track.len + race.track.d[1], 3);
        k.prevIdx = 1; k.idx = KN / 2; race.countLaps(k);
        k.prevIdx = KN - 2; k.idx = 1; race.countLaps(k);
        expect(k.lap).toBe(2); expect(k.finished).toBe(true);
    });

    it('ranks finishers by finish order, then the rest by progress', () => {
        const r = [
            { id: 'a', finished: false, finishOrder: 0, progress: 100 },
            { id: 'b', finished: true, finishOrder: 2, progress: 50 },
            { id: 'c', finished: false, finishOrder: 0, progress: 300 },
            { id: 'd', finished: true, finishOrder: 1, progress: 10 },
        ];
        expect(rankRacers(r).map((x) => x.id)).toEqual(['d', 'b', 'c', 'a']);
    });

    it('orders finishes by time whatever order the news arrived in, and leavers come last', () => {
        const race = new Race(getTrack('sunset'), 1, 'fast', noHooks());
        const a = race.addRacer(spec({ id: 'a' })), b = race.addRacer(spec({ id: 'b' })), c = race.addRacer(spec({ id: 'c' }));
        race.finish(b, 61.2); race.finish(a, 60.5);
        expect(a.finishOrder).toBe(1); expect(b.finishOrder).toBe(2);
        race.remove(c);
        expect(c.left && c.finished).toBe(true);
        expect(race.rank().map((k) => k.id)).toEqual(['a', 'b', 'c']);
    });

    it('a whole race of bots: the countdown, GO, everyone finishes and the places match the times', () => {
        const hooks = noHooks();
        const race = new Race(getTrack('sunset'), 1, 'fast', hooks);
        for (let i = 0; i < 4; i++) race.addRacer(spec({ id: 'bot' + i, skill: 0.95 + i * 0.01 }));
        race.focus = race.racers[0];
        let t = 0;
        while (t < 240 && !race.racers.every((k) => k.finished)) { race.step(1 / 60, NO_INPUT, t, (k, d) => botInput(race, k, d)); t += 1 / 60; }
        expect(hooks.log).toContain('go');
        expect(hooks.log.filter((l) => l.startsWith('light:')).map((l) => +l.slice(6))).toEqual([0, 1, 2, 3, 4]);
        expect(race.racers.every((k) => k.finished)).toBe(true);
        const byTime = [...race.racers].sort((a, b) => a.finishT - b.finishT);
        byTime.forEach((k, i) => expect(k.finishOrder).toBe(i + 1));
        for (const k of race.racers) { expect(k.finishT).toBeGreaterThan(20); expect(Math.abs(k.lat)).toBeLessThan(WALL); }
    });
});

describe('items', () => {
    it('the further back you are, the more turbos and orbs; the leader gets more oil and shields', () => {
        const front = itemWeights(1, 8), back = itemWeights(8, 8);
        expect(back.turbo).toBeGreaterThan(front.turbo);
        expect(back.orb).toBeGreaterThan(front.orb);
        expect(front.oil).toBeGreaterThan(back.oil);
        expect(front.shield).toBeGreaterThan(back.shield);
        expect(pickItem(1, 8, () => 0)).toBe('turbo');
        expect(pickItem(1, 8, () => 0.999)).toBe('shield');
    });

    it('turbo boosts, shield protects, oil drops behind, orb flies ahead', () => {
        const hooks = noHooks(), race = new Race(getTrack('coast'), 3, 'fast', hooks);
        const k = race.addRacer(spec({ mine: true, human: true, id: 'me' }));
        k.item = 'turbo'; race.useItem(k);
        expect(k.boostT).toBe(ITEM.turbo); expect(k.item).toBeNull();
        k.item = 'shield'; race.useItem(k); expect(k.shieldT).toBe(ITEM.shield);
        k.item = 'oil'; race.useItem(k);
        const fwd = new THREE.Vector3(Math.sin(k.h), 0, Math.cos(k.h));
        expect(race.oils.length).toBe(1);
        expect(race.oils[0].p.clone().sub(k.pos).dot(fwd)).toBeLessThan(-4);
        k.item = 'orb'; race.useItem(k);
        expect(race.orbs.length).toBe(1);
        expect(race.orbs[0].p.clone().sub(k.pos).dot(fwd)).toBeGreaterThan(4);
        expect(race.orbs[0].v.dot(fwd)).toBeGreaterThan(race.top);
        expect(hooks.log).toContain('oil'); expect(hooks.log).toContain('orb');
    });

    it('a hit spins you out unless your shield takes it; other screens\' karts are left to their own screen', () => {
        const race = new Race(getTrack('coast'), 3, 'fast', noHooks());
        const k = race.addRacer(spec()), far = race.addRacer(spec({ id: 'p2', human: true, local: false }));
        k.shieldT = 5; race.hit(k);
        expect(k.shieldT).toBe(0); expect(k.spin).toBe(0); expect(k.inv).toBeGreaterThan(0);
        k.inv = 0; k.boostT = 1; race.hit(k);
        expect(k.spin).toBe(ITEM.spin); expect(k.boostT).toBe(0);
        race.hit(far); expect(far.spin).toBe(0);
    });

    it('running over oil spins you and the slick is gone; boxes come back', () => {
        const hooks = noHooks(), race = new Race(getTrack('coast'), 3, 'fast', hooks);
        const k = race.addRacer(spec());
        race.addOil('x:1', k.pos.clone(), k.idx);
        race.updateHazards(1 / 60);
        expect(k.spin).toBeGreaterThan(0); expect(race.oils.length).toBe(0); expect(hooks.log).toContain('gone');
        race.takeBox(3); expect(race.boxActive[3]).toBe(false);
        race.phase = 'race';
        for (let i = 0; i < Math.ceil(ITEM.boxBack * 60) + 2; i++) race.step(1 / 60, NO_INPUT, 0, () => NO_INPUT);
        expect(race.boxActive[3]).toBe(true);
    });

    it('driving through an item box rolls an item', () => {
        const race = new Race(getTrack('sunset'), 3, 'fast', noHooks());
        const k = race.addRacer(spec());
        const b = race.track.boxes[2]; k.pos.set(b.x, b.y - 2.3, b.z); k.idx = race.track.nearestAll(k.pos);
        race.physics(k, NO_INPUT, 1 / 60);
        expect(race.boxActive[2]).toBe(false); expect(k.rollT).toBeGreaterThan(0);
        for (let i = 0; i < 80; i++) race.physics(k, NO_INPUT, 1 / 60);
        expect(k.item).not.toBeNull();
    });
});
