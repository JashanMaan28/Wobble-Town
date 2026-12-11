import { describe, expect, it } from 'vitest';
import { seededRng } from '../../engine/math';
import { botMove, suspicion } from './bots';
import { CS_TURN } from './consts';
import { buildRoster, seatOf, turnTable } from './roster';
import { claimWords, DECK, isOk, rankOf, sortHand, Table, TIMES, type Ev, type SeatIn } from './rules';
import { readReport, rebuild, type Report } from './takeover';
import { tutOn } from '../casinokit/tutorial';

const four: SeatIn[] = [
    { s: 0, id: 'a', nm: 'Ann', bot: false },
    { s: 1, id: 'b', nm: 'Ben', bot: false },
    { s: 2, id: 'bot1', nm: 'Pixel Panda', bot: true },
    { s: 3, id: 'bot2', nm: 'Toasty', bot: true },
];
const humans: SeatIn[] = four.map((r) => ({ ...r, bot: false }));
/** an rng that always says x */
const fixed = (x: number) => () => x;

/** a table that has dealt and is waiting on seat `turn` */
function dealt(roster = humans, seed = 7, turn = 0): Table {
    const T = new Table(roster, seededRng(seed));
    T.start();
    T.step(TIMES.start + 0.01);
    T.step(TIMES.deal + 0.01);
    expect(T.d.ph).toBe('turn');
    T.d.turn = turn;
    return T;
}
const evs = (T: Table): Ev[] => T.flush()?.e ?? [];

describe('cards and words', () => {
    it('has 6 of each rank and 2 wild Wobbles', () => {
        const n = [0, 0, 0, 0];
        for (let c = 0; c < DECK; c++) n[rankOf(c)]!++;
        expect(n).toEqual([6, 6, 6, 2]);
        expect(isOk(0, 0)).toBe(true); expect(isOk(6, 0)).toBe(false); expect(isOk(18, 2)).toBe(true); expect(isOk(19, 1)).toBe(true);
        expect(claimWords(1, 0)).toBe('One Sun'); expect(claimWords(3, 2)).toBe('Three Stars');
        expect(sortHand([19, 7, 2, 13, 0])).toEqual([0, 2, 7, 13, 19]);
    });
});

describe('dealing', () => {
    it('starts with a short wait, then deals 5 cards each from one deck and shows a rank', () => {
        const T = new Table(four, seededRng(1));
        T.start();
        expect(T.d.ph).toBe('start');
        T.step(TIMES.start - 0.1); expect(T.d.ph).toBe('start');
        T.step(0.2);
        expect(T.d.ph).toBe('deal'); expect(T.d.rd).toBe(1);
        const all = T.players.flatMap((p) => p.hand);
        expect(T.players.every((p) => p.hand.length === 5)).toBe(true);
        expect(new Set(all).size).toBe(20);
        expect(T.d.rank).toBeGreaterThanOrEqual(0); expect(T.d.rank).toBeLessThan(3);
        const e = evs(T);
        expect(e.map((x) => x.e)).toEqual(['start', 'round']);
        // humans are told their hands, bots aren't
        expect([...T.handDirty].sort()).toEqual([0, 1]);
        T.step(TIMES.deal);
        expect(T.d.ph).toBe('turn'); expect(T.d.tl).toBe(CS_TURN);
    });
    it('deals nothing to players who are out', () => {
        const T = dealt();
        T.d.pl[3]!.out = 1;
        T.d.pl[0]!.hand = [0]; T.play(0, [0]);   // last cards... next round starts when only one holds cards
        T.call(1);
        // a call: the round is over after the reveal, spin, dunk
        T.step(TIMES.reveal); T.step(TIMES.spin); T.step(TIMES.dunk);
        expect(T.d.pl[3]!.hand).toEqual([]);
    });
});

describe('plays', () => {
    it('takes 1 to 3 of your own cards, only on your turn', () => {
        const T = dealt();
        const h = T.d.pl[0]!.hand.slice();
        expect(T.play(1, [T.d.pl[1]!.hand[0]])).toBe(false);          // not your turn
        expect(T.play(0, [])).toBe(false);
        expect(T.play(0, h.slice(0, 4))).toBe(false);                  // too many
        expect(T.play(0, [T.d.pl[1]!.hand[0]])).toBe(false);          // not your card
        expect(T.play(0, ['x'])).toBe(false);
        expect(T.play(0, [h[0], h[0]])).toBe(true);                    // the same card twice counts once
        expect(T.d.pl[0]!.hand).toHaveLength(4);
        expect(T.d.pile).toEqual([{ s: 0, cards: [h[0]] }]);
        expect(T.d.turn).toBe(1);
        expect(T.pub().last).toEqual({ s: 0, n: 1 });
        expect(T.pub().claims).toEqual([[0, 1]]);
    });
    it('a player\'s action is checked by their id; a refused one sends their hand again', () => {
        const T = dealt();
        T.handDirty.clear();
        expect(T.act('b', { a: 'play', c: [T.d.pl[1]!.hand[0]] })).toBe(false);
        expect(T.handDirty.has(1)).toBe(true);
        expect(T.act('a', { a: 'play', c: [T.d.pl[0]!.hand[0]] })).toBe(true);
        expect(T.act('nobody', { a: 'call' })).toBe(false);
    });
    it('the public state never has the cards', () => {
        const T = dealt();
        T.play(0, T.d.pl[0]!.hand.slice(0, 2));
        const s = JSON.stringify(T.flush());
        expect(s).not.toContain('hand');
        expect(s).not.toContain('cards');
    });
    it('out of cards = safe; if only one player still holds cards they must call', () => {
        const T = dealt(humans.slice(0, 2));
        T.d.pl[0]!.hand = [0, 1]; T.d.pl[1]!.hand = [6, 7, 8];
        T.play(0, [0, 1]);
        expect(evs(T).find((e) => e.e === 'play')).toEqual({ e: 'play', s: 0, n: 2, emp: 1 });
        expect(T.d.turn).toBe(1); expect(T.d.must).toBe(true);
        expect(T.play(1, [6])).toBe(false);
        expect(T.call(1)).toBe(true);
    });
    it('everyone out of cards: a new round', () => {
        const T = dealt(humans.slice(0, 2));
        T.d.pl[0]!.hand = [0]; T.d.pl[1]!.hand = [];
        T.play(0, [0]);
        expect(T.d.rd).toBe(2); expect(T.d.ph).toBe('deal');
    });
});

describe('bluff calls', () => {
    it('a true claim: the caller spins', () => {
        const T = dealt();
        T.d.rank = 0; T.d.pl[0]!.hand = [0, 18, 7];
        T.play(0, [0, 18]);                   // a Sun and a wild: true
        expect(T.call(0)).toBe(false);         // not your own play (and not your turn)
        expect(T.call(1)).toBe(true);
        const call = evs(T).find((e) => e.e === 'call');
        expect(call).toEqual({ e: 'call', s: 1, t: 0, c: [0, 18], liar: 0, rank: 0 });
        expect(T.d.ph).toBe('reveal'); expect(T.d.lo).toBe(1);
    });
    it('a lie: the player who lied spins', () => {
        const T = dealt();
        T.d.rank = 1; T.d.pl[0]!.hand = [6, 0, 2];
        T.play(0, [6, 0]);                    // a Moon and a Sun, said to be Moons
        T.call(1);
        expect(evs(T).find((e) => e.e === 'call')).toMatchObject({ liar: 1, t: 0 });
        expect(T.d.lo).toBe(0);
    });
    it('nothing to call before anyone played', () => {
        const T = dealt();
        expect(T.call(0)).toBe(false);
    });
});

describe('the Jelly Dial', () => {
    it('1 in 6, then 2 in 6...; a hit is out, a miss is safe', () => {
        const T = dealt(humans, 3);
        T.d.rank = 0; T.d.pl[0]!.hand = [6, 7]; T.play(0, [6]); T.call(1);
        T.step(TIMES.reveal + 0.01);
        expect(T.d.ph).toBe('spin');
        const sp = T.d.sp!;
        expect(sp.s).toBe(0); expect(sp.k).toBe(1);
        expect(sp.hit ? sp.slot < sp.k : sp.slot >= sp.k).toBe(true);
        expect(T.d.pl[0]!.dk).toBe(1);
        T.step(TIMES.spin + 0.01);
        expect(T.d.ph).toBe('dunk');
        expect(evs(T).some((e) => e.e === (sp.hit ? 'dunk' : 'safe'))).toBe(true);
    });
    it('the chance grows each time, and a sure hit at six', () => {
        const hit = new Table(humans, fixed(0.999));
        hit.d.pl[2]!.dk = 5;
        // force a spin for seat 2
        hit.d.ph = 'reveal'; hit.d.lo = 2; hit.d.tl = 0;
        hit.step(0.01);
        expect(hit.d.sp).toMatchObject({ s: 2, k: 6, hit: 1 });
        hit.step(TIMES.spin + 0.01);
        expect(hit.d.pl[2]!.out).toBe(1);
        expect(hit.d.order).toEqual(['Ben'.replace('Ben', hit.d.pl[2]!.nm)]);
        const miss = new Table(humans, fixed(0.5));
        miss.d.pl[1]!.dk = 2;   // 3 in 6 next: 0.5 < 0.5 is a miss
        miss.d.ph = 'reveal'; miss.d.lo = 1; miss.d.tl = 0;
        miss.step(0.01);
        expect(miss.d.sp).toMatchObject({ s: 1, k: 3, hit: 0 });
        miss.step(TIMES.spin + 0.01);
        expect(miss.d.pl[1]!.out).toBe(0);
        expect(miss.d.tl).toBeCloseTo(TIMES.safe, 5);
    });
    it('after the dial a new round starts with the one who spun (if still in)', () => {
        const T = new Table(humans, fixed(0.99));
        T.d.ph = 'dunk'; T.d.lo = 2; T.d.tl = 0; T.d.sp = { s: 2, k: 1, hit: 0, slot: 3 };
        T.step(0.01);
        expect(T.d.ph).toBe('deal'); expect(T.d.turn).toBe(2); expect(T.d.rd).toBe(1);
        T.d.pl[2]!.out = 1; T.d.ph = 'dunk'; T.d.lo = 2; T.d.tl = 0;
        T.step(0.01);
        expect(T.d.turn).toBe(3);
    });
});

describe('turn order and people leaving', () => {
    it('goes round the table, skipping players who are out or have no cards', () => {
        const T = dealt();
        T.d.pl[1]!.out = 1; T.d.pl[1]!.hand = [];
        T.d.pl[2]!.hand = [];
        T.play(0, [T.d.pl[0]!.hand[0]]);
        expect(T.d.turn).toBe(3);
        expect(T.nextSeat(3)).toBe(0);
        expect(T.nextSeat(3, false)).toBe(0);
    });
    it('someone leaving mid-round is out and a fresh round is dealt', () => {
        const T = dealt();
        const rd = T.d.rd;
        T.leave(1);
        expect(T.d.pl[1]!.out).toBe(1); expect(T.d.pl[1]!.left).toBe(1); expect(T.d.pl[1]!.hand).toEqual([]);
        expect(T.d.rd).toBe(rd + 1);
        expect(T.d.order).toEqual(['Ben']);
        T.leave(1);
        expect(T.d.order).toEqual(['Ben']);   // only once
        T.step(TIMES.deal + 0.01);
        // the leaver never gets a turn
        for (let i = 0; i < 6; i++) { expect(T.d.turn).not.toBe(1); T.play(T.d.turn, [T.d.pl[T.d.turn]!.hand[0]]); }
    });
    it('leaving during the dial doesn\'t deal again; the last one left wins', () => {
        const T = dealt(humans.slice(0, 2));
        T.d.ph = 'spin'; T.d.sp = { s: 0, k: 1, hit: 0, slot: 4 }; T.d.lo = 0;
        const rd = T.d.rd;
        T.leave(1);
        expect(T.d.rd).toBe(rd);
        expect(T.d.ph).toBe('over'); expect(T.d.winner).toBe(0);
        expect(T.result()).toEqual({ w: 'Ann', ws: 0, order: ['Ann', 'Ben'] });
    });
    it('a human who runs out of time plays a card (or calls when they must)', () => {
        const T = dealt();
        T.d.rank = 0; T.d.pl[0]!.hand = [7, 3, 12];
        T.step(CS_TURN + 0.1);
        expect(evs(T).filter((e) => e.e === 'auto' || e.e === 'play').map((e) => e.e)).toEqual(['auto', 'play']);
        expect(T.d.pile[0]).toEqual({ s: 0, cards: [3] });
        const M = dealt(humans.slice(0, 2));
        M.d.pl[0]!.hand = [0]; M.play(0, [0]);
        expect(M.d.must).toBe(true);
        M.step(CS_TURN + 0.1);
        expect(M.d.ph).toBe('reveal');
    });
});

describe('the end', () => {
    it('last one standing wins; the results stay up, then it\'s finished', () => {
        const T = new Table(humans.slice(0, 3), fixed(0.999), { resultsFor: 15 });
        T.d.pl[1]!.out = 1; T.d.order = ['Ben'];
        T.d.ph = 'reveal'; T.d.lo = 2; T.d.tl = 0; T.d.pl[2]!.dk = 5;
        T.step(0.01); T.step(TIMES.spin + 0.01);   // SPLAT
        T.step(TIMES.dunk + 0.01);
        expect(T.d.ph).toBe('over');
        expect(T.d.winner).toBe(0);
        expect(evs(T).at(-1)).toEqual({ e: 'over', s: 0 });
        T.step(TIMES.over + 0.01);
        expect(T.d.ph).toBe('res'); expect(T.finished).toBe(false);
        T.step(14); expect(T.finished).toBe(false);
        T.step(1.1); expect(T.finished).toBe(true);
        expect(T.result().order).toEqual([T.d.pl[0]!.nm, T.d.pl[2]!.nm, 'Ben']);
    });
    it('alone the results wait for you', () => {
        const T = new Table(humans.slice(0, 2), fixed(0.5));
        T.d.ph = 'over'; T.d.tl = 0; T.step(0.01);
        T.step(1000);
        expect(T.d.ph).toBe('res'); expect(T.finished).toBe(false);
        expect(T.pub().tl).toBe(-1);
    });
});

describe('bots', () => {
    const botTable = (rank: number, mine: number[]) => {
        const T = dealt(four, 5, 2);
        T.d.rank = rank; T.d.pl[2]!.hand = mine;
        return T;
    };
    it('plays its rank cards when it has them, sometimes sneaking a bad one in', () => {
        let sneaks = 0;
        for (let i = 0; i < 200; i++) {
            const T = botTable(0, [0, 1, 7, 8, 13]);
            const m = botMove(T, T.d.pl[2]!, seededRng(i));
            expect(m.a).toBe('play');
            if (m.a !== 'play') continue;
            expect(m.c.length).toBeGreaterThanOrEqual(1); expect(m.c.length).toBeLessThanOrEqual(3);
            expect(isOk(m.c[0]!, 0)).toBe(true);
            if (m.c.some((c) => !isOk(c, 0))) sneaks++;
        }
        expect(sneaks).toBeGreaterThan(10); expect(sneaks).toBeLessThan(120);
    });
    it('with nothing good it has to bluff', () => {
        const T = botTable(2, [0, 1, 6]);
        const m = botMove(T, T.d.pl[2]!, fixed(0.5));
        expect(m).toEqual({ a: 'play', c: [0] });
    });
    it('must call when it\'s the only one left with cards', () => {
        const T = botTable(0, [0, 1]);
        T.d.pile.push({ s: 1, cards: [6] }); T.d.must = true;
        expect(botMove(T, T.d.pl[2]!, fixed(0.99))).toEqual({ a: 'call' });
    });
    it('calls a claim that can\'t be true, and is less sure about a small one', () => {
        const T = botTable(0, [0, 1, 2, 3, 18]);   // it holds 5 of the 8 Sun-or-wild cards
        T.d.pl[2]!.played = 0; T.d.pl[2]!.mood = 0.5;
        T.d.pile.push({ s: 1, cards: [4, 5, 6, 7] });  // 4 claimed: only 3 could be out there
        expect(suspicion(T, T.d.pl[2]!)).toBe(1);
        let calls = 0;
        for (let i = 0; i < 100; i++) if (botMove(T, T.d.pl[2]!, seededRng(i)).a === 'call') calls++;
        expect(calls).toBeGreaterThan(90);
        const U = botTable(0, [0, 7, 8, 9, 13]);
        U.d.pl[2]!.mood = 0.5;
        U.d.pile.push({ s: 1, cards: [1] });
        const s = suspicion(U, U.d.pl[2]!);
        expect(s).toBeGreaterThan(0.05); expect(s).toBeLessThan(0.2);
    });
    it('a whole game of bots plays itself out to a winner', () => {
        for (let seed = 1; seed <= 20; seed++) {
            const T = new Table(four.map((r) => ({ ...r, bot: true })), seededRng(seed), { resultsFor: 3 });
            T.start();
            let t = 0;
            while (!T.finished && t < 5000) { T.step(1 / 60); t += 1 / 60; }
            expect(T.finished, 'seed ' + seed).toBe(true);
            expect(T.alive()).toHaveLength(1);
            expect(T.result().order).toHaveLength(4);
            expect(T.result().w).toBe(T.alive()[0]!.nm);
        }
    });
});

describe('roster', () => {
    const P = (id: string, name = id) => ({ id, name, pick: {}, party: null, av: {} as never });
    it('humans spread round the table, bots fill the rest; always the same for the same seed', () => {
        const r = buildRoster({ cfg: { bots: 3 }, players: [P('x', 'Xa'), P('y', 'Yo')], seed: 9 });
        expect(r.map((e) => [e.id.startsWith('bot') ? 'bot' : e.id, e.seat])).toEqual([['x', 0], ['bot', 1], ['y', 2], ['bot', 3]]);
        expect(buildRoster({ cfg: { bots: 3 }, players: [P('x', 'Xa'), P('y', 'Yo')], seed: 9 })).toEqual(r);
        expect(new Set(r.map((e) => e.name)).size).toBe(4);
    });
    it('bots setting, and at least one bot when alone', () => {
        expect(buildRoster({ cfg: { bots: 1 }, players: [P('x'), P('y'), P('z')], seed: 1 })).toHaveLength(4);
        expect(buildRoster({ cfg: { bots: 0 }, players: [P('x'), P('y')], seed: 1 })).toHaveLength(2);
        expect(buildRoster({ cfg: { bots: 0 }, players: [P('x')], seed: 1 })).toHaveLength(2);
    });
    it('alone, the table turns so I sit in the chair I picked', () => {
        const r = turnTable(buildRoster({ cfg: { bots: 2 }, players: [P('me')], seed: 3 }), 'me', 3);
        expect(seatOf(r.find((e) => e.id === 'me')!)).toBe(3);
        expect(new Set(r.map(seatOf)).size).toBe(3);
    });
});

describe('a new sim takes over', () => {
    /** play a little, then hand over: the humans report, the bots' cards are dealt again */
    function midRound() {
        const T = dealt(four, 11, 0);
        T.play(0, T.d.pl[0]!.hand.slice(0, 2));
        T.play(1, T.d.pl[1]!.hand.slice(0, 1));
        T.play(2, T.d.pl[2]!.hand.slice(0, 1));
        T.flush();
        return T;
    }
    const reportOf = (T: Table, s: number): Report => ({ rd: T.d.rd, gid: T.d.gid, h: T.d.pl[s]!.hand.slice(), p: T.pileOf(s) });
    it('keeps the round, the claims, the turn, the dials and the humans\' own cards', () => {
        const T = midRound();
        T.d.pl[3]!.dk = 2;
        const pub = T.pub();
        const reps = new Map([[0, reportOf(T, 0)], [1, reportOf(T, 1)]]);
        const N = rebuild(pub, reps, seededRng(4), { elapsed: 1, resultsFor: 15, gone: new Set() });
        expect(N.d.rd).toBe(T.d.rd); expect(N.d.rank).toBe(T.d.rank); expect(N.d.turn).toBe(T.d.turn); expect(N.d.ph).toBe('turn');
        expect(N.d.pl[0]!.hand).toEqual(T.d.pl[0]!.hand); expect(N.d.pl[1]!.hand).toEqual(T.d.pl[1]!.hand);
        expect(N.pileOf(0)).toEqual(T.pileOf(0)); expect(N.pileOf(1)).toEqual(T.pileOf(1));
        expect(N.d.pl[3]!.dk).toBe(2);
        expect(N.pub().claims).toEqual(pub.claims);
        expect(N.players.map((p) => p.hand.length)).toEqual(T.players.map((p) => p.hand.length));
        // every card exactly once
        const all = [...N.players.flatMap((p) => p.hand), ...N.d.pile.flatMap((q) => q.cards)];
        expect(new Set(all).size).toBe(all.length);
        expect(N.d.tl).toBeLessThanOrEqual(CS_TURN); expect(N.d.tl).toBeGreaterThanOrEqual(3);
        // and the game goes on from there to a winner
        N.flush();
        for (let i = 0; i < 20000 && !(N.d.ph === 'over' || N.d.ph === 'res'); i++) { N.step(1 / 60); const p = N.d.pl[N.d.turn]; if (N.d.ph === 'turn' && p && !p.bot) { if (!N.call(p.s)) N.play(p.s, [p.hand[0]]); } }
        expect(N.alive()).toHaveLength(1);
    });
    it('a missing or wrong report is dealt again at random; nobody\'s cards come out twice', () => {
        const T = midRound();
        const pub = T.pub();
        const bad = { ...reportOf(T, 1), h: T.d.pl[0]!.hand.slice() };   // claims to hold seat 0's cards
        // seat 0 is the new sim: its own cards stand, and a report holding any of them is not believed
        const N = rebuild(pub, new Map([[0, reportOf(T, 0)], [1, bad]]), seededRng(2), { elapsed: 0, resultsFor: 15, gone: new Set(), first: 0 });
        expect(N.d.pl[0]!.hand).toEqual(T.d.pl[0]!.hand);
        expect(N.d.pl[1]!.hand).toHaveLength(T.d.pl[1]!.hand.length);
        const all = [...N.players.flatMap((p) => p.hand), ...N.d.pile.flatMap((q) => q.cards)];
        expect(new Set(all).size).toBe(all.length);
        const old = rebuild(pub, new Map([[0, { ...reportOf(T, 0), rd: 0 }]]), seededRng(2), { elapsed: 0, resultsFor: 15, gone: new Set() });
        expect(old.d.pl[0]!.hand).toHaveLength(T.d.pl[0]!.hand.length);
    });
    it('the one who left (the old sim) is out, and a fresh round goes on', () => {
        const T = midRound();
        const N = rebuild(T.pub(), new Map([[0, reportOf(T, 0)]]), seededRng(1), { elapsed: 0, resultsFor: 15, gone: new Set(['b']) });
        expect(N.d.pl[1]!.left).toBe(1); expect(N.d.pl[1]!.out).toBe(1);
        expect(N.d.rd).toBe(T.d.rd + 1);
        expect(N.flush()!.e.map((e) => e.e)).toEqual(['left', 'round']);
    });
    it('mid-dial the result everyone saw stands', () => {
        const T = midRound();
        T.call(T.d.turn);
        T.step(TIMES.reveal + 0.01);
        const pub = T.pub();
        const N = rebuild(pub, new Map(), seededRng(1), { elapsed: 0.5, resultsFor: 15, gone: new Set() });
        expect(N.d.sp).toEqual(pub.sp);
        N.step(TIMES.spin);
        expect(N.flush()!.e[0]!.e).toBe(pub.sp!.hit ? 'dunk' : 'safe');
    });
    it('checks a report before using it', () => {
        expect(readReport({ h: [1, 2], p: [], rd: 1, gid: 5 })).toEqual({ h: [1, 2], p: [], rd: 1, gid: 5 });
        expect(readReport({ h: [1, 99], p: [], rd: 1, gid: 5 })).toBeNull();
        expect(readReport({ h: 'x', p: [], rd: 1, gid: 5 })).toBeNull();
        expect(readReport({ h: [], p: [], gid: 5 })).toBeNull();
    });
});

describe('the host\'s tutorial', () => {
    /** run the lesson to its end on the table's own clock */
    function lessonOut(T: Table): void {
        for (let k = 0; k < 40 && tutOn(T.d.tut); k++) T.step(Math.max(0.001, (T.d.tut.dl - T.d.ms) / 1000 + 0.001));
    }

    it('alone with bots: it starts before the deal, the timeline waits, then the game goes on', () => {
        const T = new Table(four.map((r) => (r.s === 1 ? { ...r, id: 'bot0', bot: true } : r)), seededRng(3));
        T.start();
        expect(T.act('bot1', { a: 'tut', v: 'want' })).toBe(false);   // bots never vote
        expect(T.act('a', { a: 'tut', v: 'nap' })).toBe(false);
        expect(T.act('a', { a: 'tut', v: 'want' })).toBe(true);
        T.step(0.01);
        expect(tutOn(T.d.tut)).toBe(true);
        expect(T.pub().tut.i).toBe(0);
        const ph = T.d.ph, tl = T.d.tl, hands = T.players.map((p) => p.hand.length);
        for (let k = 0; k < 120; k++) T.step(0.25);   // 30 s
        expect(T.d.ph).toBe(ph); expect(T.d.tl).toBe(tl);
        expect(T.players.map((p) => p.hand.length)).toEqual(hands);
        lessonOut(T);
        expect(tutOn(T.d.tut)).toBe(false);
        for (let k = 0; k < 40 && T.d.ph !== 'turn'; k++) T.step(0.1);
        expect(T.d.ph).toBe('turn');
    });

    it('a vote during a turn waits for the next deal; Stop needs more than half', () => {
        const T = dealt(four, 11, 0);
        T.act('a', { a: 'tut', v: 'want' });
        T.act('b', { a: 'tut', v: 'want' });
        expect(T.d.tut.due).toBe(true);
        T.step(0.1);
        expect(tutOn(T.d.tut)).toBe(false);   // the round goes on
        T.play(0, T.d.pl[0]!.hand.slice(0, 1));
        T.call(1);
        for (let k = 0; k < 400 && !tutOn(T.d.tut); k++) T.step(0.1);
        expect(tutOn(T.d.tut)).toBe(true);
        expect(T.d.ph).toBe('deal');
        T.act('a', { a: 'tut', v: 'stop' });
        T.step(0.1);
        expect(tutOn(T.d.tut)).toBe(true);
        T.act('b', { a: 'tut', v: 'stop' });
        expect(tutOn(T.d.tut)).toBe(false);
        for (let k = 0; k < 40 && T.d.ph !== 'turn'; k++) T.step(0.1);
        expect(T.d.ph).toBe('turn');
    });

    it('someone leaving takes their vote back; the game moving on under it ends it', () => {
        const T = new Table(humans, seededRng(5));
        T.start();
        T.act('a', { a: 'tut', v: 'want' });
        T.act('b', { a: 'tut', v: 'want' });
        T.leave(1);
        T.step(0.01);
        expect(T.d.tut.want).toEqual(['a']);
        expect(tutOn(T.d.tut)).toBe(false);
        T.act('bot1', { a: 'tut', v: 'want' });   // all four are people here
        T.step(0.01);
        expect(tutOn(T.d.tut)).toBe(true);
        T.d.ph = 'turn';   // an admin's power pushed the game on
        T.step(0.01);
        expect(tutOn(T.d.tut)).toBe(false);
    });

    it('a new sim carries on with the lesson, on a clock that ran on meanwhile', () => {
        const T = new Table(four, seededRng(6));
        T.start();
        T.act('a', { a: 'tut', v: 'want' });
        T.act('b', { a: 'tut', v: 'want' });
        T.step(0.5);
        expect(tutOn(T.d.tut)).toBe(true);
        const pub = JSON.parse(JSON.stringify(T.pub())) as ReturnType<Table['pub']>;
        expect(pub.ck).toBe(500);
        const N = rebuild(pub, new Map(), seededRng(1), { elapsed: 2, resultsFor: 15, gone: new Set() });
        expect(N.d.tut).toEqual(T.d.tut);
        expect(N.d.ms).toBe(2500);
        N.step(0.1);
        expect(tutOn(N.d.tut)).toBe(true);
        expect(N.d.ph).toBe(T.d.ph);
    });
});
