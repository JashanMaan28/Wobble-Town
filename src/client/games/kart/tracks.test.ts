// The tracks as data: every one is a clean closed loop whose road, kerbs and walls never fold over themselves or
// run into another part of the track, its boxes and pads are on the road, its rough patches slow you down (less in
// an off-road car), and bots in every car get round each of the newer tracks in a headless race.
import { describe, expect, it } from 'vitest';
import { CARS, carById, type CarId } from './cars';
import { KN, SURFACE, TRACKS, TRACK_ORDER, type TrackId } from './constants';
import { botInput } from './bots';
import { NO_INPUT, Race, type RaceHooks } from './race';
import { getTrack, wrap, type Track } from './track';

const NEW: TrackId[] = ['hayfield', 'pinewood', 'downtown', 'shores', 'summit'];

const hooks = (): RaceHooks => ({
    fx() {}, sound() {}, shake() {}, punch() {}, lap() {}, finished() {}, boxTaken() {}, oil() {}, orb() {}, hazardGone() {}, go() {}, countdownLight() {},
});

/** how much room is left between the tightest bend's centre and the inside wall (negative: the wall folds over) */
function bendMargin(T: Track): number {
    let m = Infinity;
    for (let i = 0; i < KN; i++) {
        const a = T.t[wrap(i - 3)], b = T.t[wrap(i + 3)];
        const turn = Math.abs(Math.atan2(a.x * b.z - a.z * b.x, a.x * b.x + a.z * b.z));
        m = Math.min(m, 6 * T.seg / Math.max(1e-6, turn) - T.ww[i]);
    }
    return m;
}

/** the closest that two far-apart bits of track come, wall to wall (negative: they overlap) */
function separation(T: Track): number {
    let m = Infinity;
    for (let i = 0; i < KN; i += 3) for (let j = i + 3; j < KN; j += 3) {
        const along = Math.min(j - i, KN - (j - i)) * T.seg;
        if (along < 3 * (T.ww[i] + T.ww[j])) continue;
        m = Math.min(m, Math.hypot(T.p[i].x - T.p[j].x, T.p[i].z - T.p[j].z) - T.ww[i] - T.ww[j]);
    }
    return m;
}

describe('every track', () => {
    for (const id of TRACK_ORDER) it(`${id}: a closed loop with sane widths, boxes and pads on the road`, () => {
        const T = getTrack(id);
        expect(T.p.length).toBe(KN);
        // closed: the last point runs into the first like any other gap
        expect(T.p[KN - 1].distanceTo(T.p[0])).toBeLessThan(T.seg * 1.3);
        for (let i = 0; i < KN; i += 7) {
            expect(T.rw[i]).toBeGreaterThanOrEqual(8);
            expect(T.cw[i]).toBeGreaterThan(T.rw[i]);
            expect(T.ww[i]).toBeGreaterThan(T.cw[i]);
            expect(Math.abs(T.p[wrap(i + 1)].y - T.p[i].y) / T.seg).toBeLessThan(0.8);
        }
        // the classic tracks shipped with a hairpin or two where the walls nearly meet; the newer ones keep clear
        if (NEW.includes(id)) expect(bendMargin(T)).toBeGreaterThan(0);
        expect(Math.abs(T.curve(0, 0, 60))).toBeLessThan(0.5);
        expect(T.boxes.length % 5).toBe(0);
        for (const b of T.boxes) { const i = T.nearestAll(b); expect(Math.abs(T.lateral(b, i))).toBeLessThan(T.rw[i]); }
        for (const pd of T.pads) expect(Math.abs(pd.lat) + 4).toBeLessThanOrEqual(T.rw[wrap(pd.i0)] + 0.01);
        for (const pt of T.patches) { expect(pt.n).toBeGreaterThan(0); expect(pt.l0).toBeLessThan(pt.l1); }
    });

    it('the classic tracks are just as they were: one width all round, asphalt, grass beside it', () => {
        for (const id of ['sunset', 'coast', 'canyon', 'neon'] as const) {
            const T = getTrack(id);
            expect(new Set(T.rw).size).toBe(1); expect(T.rw[0]).toBe(18); expect(T.cw[0]).toBe(20.5); expect(T.ww[0]).toBe(31);
            expect(T.surfaceAt(10, 0)).toBe('asphalt'); expect(T.surfaceAt(10, 25)).toBe('grass');
            // off the road in the kart: half speed and the old 6-of-9.5 grip
            const [top, grip] = T.drag(10, 25, 0);
            expect(top).toBeCloseTo(0.5, 5); expect(grip * 9.5).toBeCloseTo(6, 1);
        }
    });
});

describe('the newer tracks', () => {
    it('go from short and easy to long and hard; the last is clearly long, narrow in places and climbs a mountain', () => {
        const lens = NEW.map((id) => getTrack(id).len);
        for (let k = 1; k < lens.length; k++) expect(lens[k]).toBeGreaterThan(lens[k - 1] * 1.1);
        const S = getTrack('summit');
        expect(S.len).toBeGreaterThan(7000);
        expect(Math.min(...S.rw)).toBeLessThan(9);
        expect(Math.max(...S.p.map((p) => p.y)) - Math.min(...S.p.map((p) => p.y))).toBeGreaterThan(100);
        expect(S.jumpIdxs.length).toBeGreaterThan(0);
        expect(getTrack('shores').jumpIdxs.length).toBe(4);
        expect(TRACK_ORDER.slice(-5)).toEqual(NEW);
    });

    it('never run into themselves (walls clear of every other part of the lap)', () => {
        for (const id of NEW) expect(separation(getTrack(id)), id).toBeGreaterThan(10);
    });

    it('have rough patches and a dirt road where they should; off-road cars mind them less', () => {
        expect(getTrack('hayfield').surface).toBe('dirt');
        expect(getTrack('pinewood').surface).toBe('dirt');
        for (const id of NEW) if (id !== 'downtown') expect(getTrack(id).patches.length, id).toBeGreaterThan(0);
        const T = getTrack('hayfield'), mud = T.patches.find((p) => p.kind === 'mud')!;
        const i = wrap(mud.i0 + 2), lat = (mud.l0 + mud.l1) / 2 * T.rw[i];
        expect(T.surfaceAt(i, lat)).toBe('mud');
        const kart = T.drag(i, lat, carById('kart').stats.offroad), monster = T.drag(i, lat, carById('monster').stats.offroad);
        expect(kart[0]).toBeCloseTo(1 - SURFACE.mud.slow, 5);
        expect(monster[0]).toBeGreaterThan(kart[0]); expect(monster[1]).toBeGreaterThan(kart[1]);
        // smooth tarmac is the same for everyone
        expect(getTrack('downtown').drag(100, 0, 0)).toEqual([1, 1]);
    });

    it('track defs are in order: start on a straight, patches, jumps and boxes inside the lap', () => {
        for (const id of NEW) {
            const D = TRACKS[id];
            expect(D.start).toBe(0);
            for (const p of D.patches ?? []) { expect(p.from).toBeGreaterThanOrEqual(0); expect(p.to).toBeLessThanOrEqual(1); expect(p.to).toBeGreaterThan(p.from); }
            for (const j of D.jumps ?? []) { expect(j.at).toBeGreaterThan(0.05); expect(j.at).toBeLessThan(0.95); }
            const rows = D.boxes ?? []; for (let k = 1; k < rows.length; k++) expect(rows[k]).toBeGreaterThan(rows[k - 1]);
        }
    });
});

describe('bots race the newer tracks', () => {
    for (const id of NEW) it(`${id}: a field of bots in different cars all finish a lap, passing every checkpoint in order`, () => {
        const T = getTrack(id), race = new Race(T, 1, 'fast', hooks());
        const cars: CarId[] = ['kart', 'buggy', 'monster', 'rocket'];
        cars.forEach((car, n) => race.addRacer({ id: 'bot' + n, name: car, color: '#ffffff', human: false, mine: false, local: true, skill: 0.95, charge: 1.8, items: 0.8, car }));
        race.focus = race.racers[0];
        // checkpoints: tenths of the lap, which each kart must reach in order
        const next = race.racers.map(() => 1);
        let t = 0;
        while (t < 400 && !race.racers.every((k) => k.finished)) {
            race.step(1 / 60, NO_INPUT, t, (k, d) => botInput(race, k, d));
            t += 1 / 60;
            race.racers.forEach((k, n) => {
                if (k.lap === 0 && next[n] < 10 && k.idx >= next[n] * KN / 10 && k.idx < next[n] * KN / 10 + KN / 20) next[n]++;
                expect(Math.abs(k.lat)).toBeLessThan(T.ww[k.idx]);
            });
        }
        for (const [n, k] of race.racers.entries()) {
            expect(k.finished, `${id} ${k.name}`).toBe(true);
            expect(next[n], `${id} ${k.name} checkpoints`).toBe(10);
            // no faster than flat out all the way round, and not hopelessly slow either
            expect(k.finishT).toBeGreaterThan(T.len / (race.top * 1.45 * k.stats.boost));
            expect(k.finishT).toBeLessThan(T.len / (race.top * 0.3) + 10);
        }
    });
});

describe('cars on the road', () => {
    const drive = (car: CarId, lat = 0, steps = 240) => {
        const T = getTrack('hayfield'), race = new Race(T, 3, 'fast', hooks());
        const k = race.addRacer({ id: 'x', name: car, color: '#ffffff', human: false, mine: false, local: true, skill: 1, charge: 1.8, items: 0, car });
        race.phase = 'race';
        const mud = T.patches[0], i0 = wrap(mud.i0 - Math.round(20 / T.seg));
        k.idx = i0; k.h = T.heading(i0); k.pos.copy(T.p[i0]).addScaledVector(T.r[i0], lat);
        for (let s = 0; s < steps; s++) race.physics(k, { gas: true, brake: false, steer: 0, drift: false, driftDown: false }, 1 / 60);
        return k.speed;
    };
    it('pricier cars pull away faster; off-road cars keep their speed through mud', () => {
        expect(drive('rocket', 0, 90)).toBeGreaterThan(drive('kart', 0, 90));
        expect(drive('sports', 0, 90)).toBeGreaterThan(drive('pip', 0, 90));
        // flat out into the mud on the left side of the road: the monster truck shrugs it off better than the sports car
        const mudLat = -getTrack('hayfield').rw[0] * 0.55;
        const monster = drive('monster', mudLat, 200) / carById('monster').stats.top, sports = drive('sports', mudLat, 200) / carById('sports').stats.top;
        expect(monster).toBeGreaterThan(sports);
    });
    it('a bot gets only half of its car extra top speed; people get all of it', () => {
        const race = new Race(getTrack('hayfield'), 3, 'fast', hooks());
        const bot = race.addRacer({ id: 'b', name: 'b', color: '#fff', human: false, mine: false, local: true, skill: 1, charge: 1.8, items: 0, car: 'rocket' });
        const me = race.addRacer({ id: 'm', name: 'm', color: '#fff', human: true, mine: true, local: true, skill: 1, charge: 1.8, items: 0, car: 'rocket' });
        expect(bot.baseSkill * bot.stats.top).toBeCloseTo(1 + (carById('rocket').stats.top - 1) / 2, 2);
        expect(me.skill).toBe(1);
    });
    it('every car has a model rig: a seat, an exhaust and wheels (or none, for the hover car)', () => {
        for (const c of CARS) {
            expect(c.seat[1]).toBeGreaterThan(0.5);
            expect(Math.abs(c.exhaust[2])).toBeGreaterThan(2);
            expect(c.wheelR[0] === 0).toBe(c.id === 'rocket');
        }
    });
});
