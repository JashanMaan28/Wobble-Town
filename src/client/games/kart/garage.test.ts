// The garage and the cars as data: prices and stats that rise together, buying and picking, what a race pays, and
// the save that goes round ctx.save / ctx.load.
import { describe, expect, it } from 'vitest';
import { CARS, CAR_IDS, STARTER, carBars, carById, carRating, isCarId } from './cars';
import {
    DIFF_PAY, SOLO_SHARE, addCoins, buyCar, newGarage, nextCar, parseGarage, placeShare, raceEarnings, resolveCar, saveGarage, selectCar, type RaceForPay,
} from './garage';
import { decodeStates, encodeStates } from './net';
import type { KartState } from './remote';
import { buildKartRoster, readEntry } from './roster';

describe('cars', () => {
    it('the Wobble Kart is free; every car after it costs more and rates higher', () => {
        expect(CARS[0].id).toBe(STARTER); expect(CARS[0].price).toBe(0);
        expect(new Set(CAR_IDS).size).toBe(CARS.length);
        expect(CARS.length).toBeGreaterThanOrEqual(7);
        for (let i = 1; i < CARS.length; i++) {
            expect(CARS[i].price).toBeGreaterThan(CARS[i - 1].price);
            expect(carRating(CARS[i].stats)).toBeGreaterThan(carRating(CARS[i - 1].stats));
        }
    });

    it('stats stay within reach of the starter, so it can still win', () => {
        for (const c of CARS) {
            const s = c.stats;
            expect(s.top).toBeGreaterThanOrEqual(0.98); expect(s.top).toBeLessThanOrEqual(1.1);
            expect(s.accel).toBeGreaterThanOrEqual(1); expect(s.accel).toBeLessThanOrEqual(1.25);
            expect(s.handling).toBeGreaterThanOrEqual(0.92); expect(s.handling).toBeLessThanOrEqual(1.15);
            expect(s.grip).toBeGreaterThanOrEqual(0.95); expect(s.grip).toBeLessThanOrEqual(1.2);
            expect(s.offroad).toBeGreaterThanOrEqual(0); expect(s.offroad).toBeLessThanOrEqual(0.9);
            expect(s.weight).toBeGreaterThan(0.5); expect(s.weight).toBeLessThan(2);
            expect(s.boost).toBeGreaterThanOrEqual(1); expect(s.boost).toBeLessThanOrEqual(1.15);
            expect(c.color).toMatch(/^#[0-9a-f]{6}$/i);
            const b = carBars(s); for (const v of Object.values(b)) { expect(v).toBeGreaterThanOrEqual(1); expect(v).toBeLessThanOrEqual(10); }
        }
        expect(carById('nope').id).toBe(STARTER); expect(isCarId('rocket')).toBe(true); expect(isCarId('tank')).toBe(false);
    });

    it('bots pick cars by difficulty and get only half a better car\'s top speed; the roster carries every car', () => {
        const players = [{ id: 'p1', name: 'Me', pick: { car: 'rocket', color: 2 }, party: null, av: {} as never }];
        const easy = buildKartRoster({ cfg: { racers: 8, diff: 'easy' }, players, seed: 7 }).map(readEntry);
        const hard = buildKartRoster({ cfg: { racers: 8, diff: 'hard' }, players, seed: 7 }).map(readEntry);
        // the player's lobby pick goes in the roster as it is (their own screen checks they own it)
        expect(easy.find((e) => e.id === 'p1')!.car).toBe('rocket');
        for (const e of easy.filter((x) => x.bot)) expect(CAR_IDS.indexOf(e.car)).toBeLessThan(3);
        for (const e of hard.filter((x) => x.bot)) expect(isCarId(e.car)).toBe(true);
        // the same seed builds the same grid
        expect(buildKartRoster({ cfg: { racers: 8, diff: 'hard' }, players, seed: 7 })).toEqual(buildKartRoster({ cfg: { racers: 8, diff: 'hard' }, players, seed: 7 }));
    });
});

describe('the garage', () => {
    it('saves and loads round trip (the text ctx.save keeps)', () => {
        let g = addCoins(newGarage(), 2000);
        const r = buyCar(g, 'buggy'); expect(r.ok).toBe(true); g = r.g;
        g = selectCar(g, 'kart');
        const back = parseGarage(saveGarage(g));
        expect(back).toEqual(g);
        expect(back).toEqual({ coins: 1400, owned: ['kart', 'buggy'], car: 'kart', earned: 2000 });
    });

    it('anything broken or tampered with loads safely: the starter is always there', () => {
        expect(parseGarage(null)).toEqual(newGarage());
        expect(parseGarage('not json')).toEqual(newGarage());
        expect(parseGarage('[1,2]')).toEqual(newGarage());
        const odd = parseGarage(JSON.stringify({ coins: -50, owned: ['tank', 'rocket', 'rocket'], car: 'sports', earned: 'lots' }));
        expect(odd.coins).toBe(0); expect(odd.owned).toEqual(['kart', 'rocket']); expect(odd.car).toBe('kart'); expect(odd.earned).toBe(0);
        expect(parseGarage(JSON.stringify({ coins: 1e15 })).coins).toBeLessThan(1e8);
        expect(parseGarage(JSON.stringify({ coins: 12.7 })).coins).toBe(12);
    });

    it('buying: needs the coins, can\'t buy twice, and you start driving it', () => {
        let g = addCoins(newGarage(), 300);
        const poor = buyCar(g, 'muscle'); expect(poor).toMatchObject({ ok: false, why: 'coins' });
        const pip = buyCar(g, 'pip'); expect(pip.ok).toBe(true); g = pip.g;
        expect(g.coins).toBe(300 - carById('pip').price); expect(g.car).toBe('pip');
        expect(buyCar(g, 'pip')).toMatchObject({ ok: false, why: 'owned' });
        expect(buyCar(g, 'tank')).toMatchObject({ ok: false, why: 'unknown' });
        expect(selectCar(g, 'rocket')).toBe(g);   // not owned: no change
        expect(nextCar(g)).toBe('buggy');
    });

    it('the car you race: the lobby pick if you own it, else the garage\'s, else the starter', () => {
        const g = { ...newGarage(), owned: ['kart' as const, 'rally' as const], car: 'rally' as const };
        expect(resolveCar(g, 'kart')).toBe('kart');
        expect(resolveCar(g, 'rocket')).toBe('rally');
        expect(resolveCar(g, 'garage')).toBe('rally');
        expect(resolveCar(newGarage(), 'rocket')).toBe('kart');
    });
});

describe('what a race pays', () => {
    const base: RaceForPay = { lapLen: 3000, laps: 3, place: 1, racers: 8, humans: 2, diff: 'normal' };
    it('10 coins a km for a win against people in a full field', () => {
        expect(raceEarnings(base)).toBe(90);
        expect(raceEarnings({ ...base, humans: 1 })).toBe(Math.round(90 * SOLO_SHARE));
        expect(raceEarnings({ ...base, diff: 'hard' })).toBe(Math.round(90 * DIFF_PAY.hard));
    });
    it('a better place, a longer race and a bigger field pay more; always at least a coin', () => {
        for (let p = 2; p <= 8; p++) expect(raceEarnings({ ...base, place: p })).toBeLessThan(raceEarnings({ ...base, place: p - 1 }));
        expect(placeShare(8, 8)).toBe(0.25);
        expect(raceEarnings({ ...base, lapLen: 7700 })).toBeGreaterThan(raceEarnings(base) * 2);
        expect(raceEarnings({ ...base, laps: 5 })).toBeGreaterThan(raceEarnings(base));
        expect(raceEarnings({ ...base, racers: 4 })).toBeLessThan(raceEarnings(base));
        expect(raceEarnings({ ...base, lapLen: 10, laps: 1, place: 8, humans: 1, diff: 'easy' })).toBe(1);
    });
    it('alone against bots, the top car takes well over a hundred wins on a short track', () => {
        const win = raceEarnings({ lapLen: 2300, laps: 3, place: 1, racers: 8, humans: 1, diff: 'normal' });
        expect(carById('rocket').price / win).toBeGreaterThan(100);
        // and the first new car comes within a dozen or so
        expect(carById('pip').price / win).toBeLessThan(15);
    });
});

describe('other screens see your car', () => {
    it('the car rides in the state frame beside the boost tier', () => {
        const st = (car: number, tier: number): KartState => ({ ridx: 1, t: 0, x: 1, y: 2, z: 3, h: 0.5, speed: 40, vx: 0, vz: 40, vy: 0, flags: 0, driftDir: 0, tier, progress: 10, lap: 0, idx: 5, car });
        const out = decodeStates(encodeStates(CAR_IDS.map((_, n) => st(n, n % 4)), 0))!;
        expect(out.map((s) => CAR_IDS[s.car!])).toEqual(CAR_IDS);
        expect(out.map((s) => s.tier)).toEqual(CAR_IDS.map((_, n) => n % 4));
    });
});
