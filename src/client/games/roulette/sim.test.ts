import { describe, expect, it } from 'vitest';
import { seededRng } from '../../engine/math';
import { BET_SECS, HIST_N, isRoulettePub, RES_SECS, RouletteTable } from './sim';
import { spinSecs } from './spin';
import { tutOn } from '../casinokit/tutorial';

const T0 = 1e12;

function table(max = 1_000_000) {
    const t = new RouletteTable(max, seededRng(1));
    return t;
}

/** run the clock from `now` until the phase changes (or a minute goes by) */
function runTo(t: RouletteTable, now: number, ph: string): number {
    for (let k = 0; k < 6000 && t.s.ph !== ph; k++) { now += 16; t.tick(now); }
    return now;
}

describe('seating', () => {
    it('seats people in the chair they want, or the first free one', () => {
        const t = table();
        expect(t.seat('a', 'Ann', 5000, 3)).toBe(3);
        expect(t.seat('b', 'Bo', 5000, 3)).toBe(0);
        expect(t.seat('c', 'Cy', 5000, -1)).toBe(1);
        expect(t.seat('a', 'Ann', 99, 5)).toBe(3);                 // already there: keeps seat and stack
        expect(t.s.seats[3]!.stack).toBe(5000);
        expect(t.seat('d', 'Di', 5000, 2, (i) => i === 2)).toBe(4);  // someone in town sits on chair 2
        expect(t.seat('e', 'Ed', 5000, 9)).toBe(2);
        expect(t.seat('f', 'Fi', 5000, 0)).toBe(5);
        expect(t.seat('g', 'Gus', 5000, 0)).toBe(-1);               // full
        const sits = t.s.seats.map((s) => s!.sit);
        expect(new Set(sits).size).toBe(6);
    });

    it('frees the seat and loses the bets of someone who leaves', () => {
        const t = table();
        t.seat('a', 'Ann', 5000, 0);
        expect(t.place('a', { red: 1000 })).toBeNull();
        expect(t.leave('a')).toBe(true);
        expect(t.s.seats[0]).toBeNull();
        expect(t.s.bets[0]).toEqual({});
        expect(t.leave('a')).toBe(false);
    });
});

describe('betting', () => {
    it('takes chips off the stack and checks the limits', () => {
        const t = table(10_000);
        t.seat('a', 'Ann', 8000, 0);
        expect(t.place('a', { n17: 1 })).toBeNull();
        expect(t.s.seats[0]!.stack).toBe(7999);
        expect(t.place('a', { n17: 499, red: 500 })).toBeNull();
        expect(t.s.bets[0]).toEqual({ n17: 500, red: 500 });
        expect(t.s.seats[0]!.stack).toBe(7000);
        expect(t.place('a', { black: 7001 })).toBe('no-money');
        expect(t.place('a', { black: 7000 })).toBeNull();
        expect(t.place('a', { odd: 1 })).toBe('no-money');
        expect(t.place('x', { odd: 1 })).toBe('no-seat');
        expect(t.place('a', { n99: 1 })).toBe('bad-bet');
    });

    it('keeps a player under the table max', () => {
        const t = table(10_000);
        t.seat('a', 'Ann', 1e8, 0);
        expect(t.place('a', { red: 9_999 })).toBeNull();
        expect(t.place('a', { black: 2 })).toBe('over-max');
        expect(t.place('a', { black: 1 })).toBeNull();
        // each player has their own limit
        t.seat('b', 'Bo', 1e8, 1);
        expect(t.place('b', { red: 10_000 })).toBeNull();
    });

    it('takes chips back, a spot or everything', () => {
        const t = table();
        t.seat('a', 'Ann', 5000, 0);
        t.place('a', { n1: 300, n2: 200 });
        expect(t.take('a', 'n1', 100)).toBeNull();
        expect(t.s.bets[0]).toEqual({ n1: 200, n2: 200 });
        expect(t.take('a', 'n1')).toBeNull();
        expect(t.s.bets[0]).toEqual({ n2: 200 });
        expect(t.take('a', 'n5')).toBe('bad-bet');
        expect(t.clear('a')).toBeNull();
        expect(t.s.bets[0]).toEqual({});
        expect(t.s.seats[0]!.stack).toBe(5000);
    });

    it('starts the countdown with the first chip and stops it when the layout is empty again', () => {
        const t = table();
        t.seat('a', 'Ann', 5000, 0);
        t.tick(T0);
        expect(t.s.dl).toBe(0);
        t.place('a', { red: 100 });
        t.tick(T0);
        expect(t.s.dl).toBe(T0 + BET_SECS * 1000);
        t.take('a', 'red');
        t.tick(T0 + 10);
        expect(t.s.dl).toBe(0);
        expect(t.s.ph).toBe('bet');
    });

    it('spins when the countdown ends', () => {
        const t = table();
        t.seat('a', 'Ann', 5000, 0);
        t.place('a', { red: 100 });
        t.tick(T0);
        t.tick(T0 + BET_SECS * 1000 - 1);
        expect(t.s.ph).toBe('bet');
        t.tick(T0 + BET_SECS * 1000);
        expect(t.s.ph).toBe('spin');
        expect(t.place('a', { black: 100 })).toBe('closed');
        expect(t.take('a', 'red')).toBe('closed');
    });

    it('spins at once when everyone seated presses Spin', () => {
        const t = table();
        t.seat('a', 'Ann', 5000, 0);
        t.seat('b', 'Bo', 5000, 1);
        t.place('a', { red: 100 });
        t.tick(T0);
        t.go('a', T0 + 1);
        expect(t.s.ph).toBe('bet');
        t.go('b', T0 + 2);
        expect(t.s.ph).toBe('spin');
    });

    it('spins when the last player who hadn\'t pressed Spin leaves', () => {
        const t = table();
        t.seat('a', 'Ann', 5000, 0);
        t.seat('b', 'Bo', 5000, 1);
        t.place('a', { red: 100 });
        t.go('a', T0);
        t.leave('b');
        t.tick(T0 + 5);
        expect(t.s.ph).toBe('spin');
    });

    it('doesn\'t spin an empty layout', () => {
        const t = table();
        t.seat('a', 'Ann', 5000, 0);
        t.go('a', T0);
        expect(t.s.ph).toBe('bet');
    });
});

describe('a round', () => {
    it('pays the winners at the result and opens the next round', () => {
        const t = table();
        t.seat('a', 'Ann', 10_000, 0);
        t.seat('b', 'Bo', 10_000, 1);
        t.place('a', { n17: 100, red: 1000 });
        t.place('b', { black: 2000, n0: 50 });
        t.spin(T0, 17);
        expect(t.s.ph).toBe('spin');
        expect(t.s.sp!.n).toBe(17);
        expect(t.s.dl).toBeGreaterThanOrEqual(T0 + spinSecs(t.s.sp!) * 1000);
        let now = runTo(t, T0, 'res');
        expect(t.s.res!.n).toBe(17);
        expect(t.s.res!.ret[0]).toBe(3600);
        expect(t.s.res!.ret[1]).toBe(4000);
        expect(t.s.res!.bet.slice(0, 2)).toEqual([1100, 2050]);
        expect(t.s.seats[0]!.stack).toBe(10_000 - 1100 + 3600);
        expect(t.s.seats[1]!.stack).toBe(10_000 - 2050 + 4000);
        expect(t.s.hist).toEqual([17]);
        // the bets stay on the layout through the result, then go
        expect(t.s.bets[0]).toEqual({ n17: 100, red: 1000 });
        now = runTo(t, now, 'bet');
        expect(now).toBeGreaterThanOrEqual(T0 + RES_SECS * 1000);
        expect(t.s.bets[0]).toEqual({});
        expect(t.s.res).toBeNull();
        expect(t.s.rd).toBe(2);
    });

    it('takes everything on zero except bets covering zero', () => {
        const t = table();
        t.seat('a', 'Ann', 10_000, 0);
        t.place('a', { red: 1000, black: 1000, doz1: 1000, 's0-1': 100 });
        t.spin(T0, 0);
        runTo(t, T0, 'res');
        expect(t.s.res!.ret[0]).toBe(1800);
        expect(t.s.seats[0]!.stack).toBe(10_000 - 3100 + 1800);
    });

    it('keeps the last twelve numbers, newest first', () => {
        const t = table();
        t.seat('a', 'Ann', 1e8, 0);
        let now = T0;
        for (let k = 0; k < 15; k++) {
            t.place('a', { red: 1 });
            t.spin(now, k);
            now = runTo(t, now, 'res');
            now = runTo(t, now, 'bet');
        }
        expect(t.s.hist).toHaveLength(HIST_N);
        expect(t.s.hist[0]).toBe(14);
        expect(t.s.hist[11]).toBe(3);
    });

    it('picks every number now and then', () => {
        const t = table();
        t.seat('a', 'Ann', 1e9, 0);
        const seen = new Set<number>();
        let now = T0;
        for (let k = 0; k < 400 && seen.size < 37; k++) {
            t.place('a', { red: 1 });
            t.spin(now);
            seen.add(t.s.sp!.n);
            now = runTo(t, now, 'res');
            now = runTo(t, now, 'bet');
        }
        expect(seen.size).toBe(37);
    });
});

describe('a new sim', () => {
    it('carries on from the public state, mid-spin on the same number', () => {
        const t = table();
        t.seat('a', 'Ann', 10_000, 0);
        t.place('a', { n5: 100 });
        t.spin(T0, 5);
        const pub = t.pub();
        expect(isRoulettePub(pub)).toBe(true);
        const t2 = RouletteTable.from(JSON.parse(JSON.stringify(pub)), seededRng(99));
        runTo(t2, T0 + 1000, 'res');
        expect(t2.s.res!.n).toBe(5);
        expect(t2.s.seats[0]!.stack).toBe(10_000 - 100 + 3600);
    });

    it('refuses broken public states', () => {
        const t = table();
        const pub = t.pub();
        expect(isRoulettePub(pub)).toBe(true);
        expect(isRoulettePub({ ...pub, seats: [] })).toBe(false);
        expect(isRoulettePub({ ...pub, bets: pub.bets.map(() => ({ n99: 1 })) })).toBe(false);
        expect(isRoulettePub({ ...pub, ph: 'spin' })).toBe(false);   // a spin with no spin
        expect(isRoulettePub({ ...pub, ph: 'nap' })).toBe(false);
        expect(isRoulettePub(null)).toBe(false);
    });
});

describe('the croupier\'s tutorial', () => {
    /** run the lesson to its end on its own clock; returns the time it ended */
    function lessonOut(t: RouletteTable, now: number): number {
        for (let k = 0; k < 40 && tutOn(t.s.tut); k++) { now = Math.max(now, t.s.tut.dl); t.tick(now); }
        return now;
    }

    it('alone: it starts at once in the betting; no chips go down and the wheel waits', () => {
        const t = table();
        t.seat('a', 'Ann', 5000, 0);
        expect(t.tutVote('a', 'want', T0)).toBeNull();
        t.tick(T0);
        expect(tutOn(t.s.tut)).toBe(true);
        expect(t.place('a', { red: 100 })).toBe('lesson');
        expect(t.go('a', T0)).toBe('lesson');
        expect(t.s.seats[0]!.stack).toBe(5000);
        for (let now = T0; now < T0 + 30_000; now += 250) t.tick(now);
        expect(t.s.ph).toBe('bet');
        const end = lessonOut(t, T0 + 30_000);
        expect(tutOn(t.s.tut)).toBe(false);
        expect(t.place('a', { red: 100 })).toBeNull();
        expect(t.go('a', end)).toBeNull();
        expect(t.s.ph).toBe('spin');
    });

    it('chips already down stay; the countdown stands still and comes back', () => {
        const t = table();
        t.seat('a', 'Ann', 5000, 0); t.seat('b', 'Bo', 5000, 1);
        t.place('a', { n17: 500 });
        t.tick(T0);
        expect(t.s.dl).toBe(T0 + BET_SECS * 1000);
        t.tutVote('a', 'want', T0 + 1000);
        t.tutVote('b', 'want', T0 + 1000);
        t.tick(T0 + 5000);
        expect(tutOn(t.s.tut)).toBe(true);
        expect(t.s.dl).toBe(0);
        expect(t.s.tut.hold).toBe(BET_SECS * 1000 - 5000);
        expect(t.s.bets[0]).toEqual({ n17: 500 });
        // way past the old deadline: still betting
        t.tick(T0 + BET_SECS * 1000 + 60_000);
        expect(t.s.ph).toBe('bet');
        // nobody puts chips down, but taking your own back is still fine
        expect(t.place('b', { red: 100 })).toBe('lesson');
        expect(t.take('a', 'n17', 100)).toBeNull();
        expect(t.s.seats[0]!.stack).toBe(4600);
        const end = lessonOut(t, T0 + 100_000);
        expect(t.s.dl).toBe(end + BET_SECS * 1000 - 5000);
        expect(t.s.bets[0]).toEqual({ n17: 400 });
        const now = runTo(t, end, 'spin');
        expect(now).toBeGreaterThanOrEqual(t.s.dl - (spinSecs(t.s.sp!) + 0.6) * 1000 - 20);
    });

    it('a vote while the wheel spins waits for the next betting', () => {
        const t = table();
        t.seat('a', 'Ann', 5000, 0);
        t.place('a', { red: 100 });
        t.go('a', T0);
        expect(t.s.ph).toBe('spin');
        t.tutVote('a', 'want', T0 + 10);
        expect(t.s.tut.due).toBe(true);
        let now = runTo(t, T0, 'res');
        expect(tutOn(t.s.tut)).toBe(false);
        now = runTo(t, now, 'bet');
        t.tick(now + 16);
        expect(tutOn(t.s.tut)).toBe(true);
    });

    it('standing up takes the vote back; the next sim carries the lesson on', () => {
        const t = table();
        t.seat('a', 'Ann', 5000, 0); t.seat('b', 'Bo', 5000, 1); t.seat('c', 'Cy', 5000, 2);
        t.tutVote('a', 'want', T0);
        t.leave('a');
        t.tick(T0);
        expect(t.s.tut.want).toEqual([]);
        t.tutVote('b', 'want', T0); t.tutVote('c', 'want', T0);
        t.tick(T0 + 1);
        expect(tutOn(t.s.tut)).toBe(true);
        const p = JSON.parse(JSON.stringify(t.pub()));
        expect(isRoulettePub(p)).toBe(true);
        expect(isRoulettePub({ ...p, tut: undefined })).toBe(false);
        const u = RouletteTable.from(p);
        expect(u.s.tut).toEqual(t.s.tut);
        expect(u.place('b', { red: 1 })).toBe('lesson');
    });
});
