import { describe, expect, it } from 'vitest';
import { readCode } from './pets';
import { SHOUT_GAP, rateOk } from './gate';
import { ASK_GAP, ASK_WAIT, COMMIT_WAIT, Trader, readTradeMsg, type TradeMsg } from './trade';

/** one player: their pets (id -> code), and a Trader wired to a mailbox */
class Side {
    pets = new Map<number, string>();
    next = 100;
    said: string[] = [];
    out: { to: string; m: TradeMsg }[] = [];
    trades = 0;
    cap = 50;
    /** a modified client: takes what it's given and never hands its own pets over */
    cheat = false;
    /** is a code one that exists? (any word with up to three stars, unless a test wants the match's own check) */
    check = (c: string): boolean => /^[a-z]+\*{0,3}$/.test(c);
    t: Trader;
    constructor(public id: string, codes: string[]) {
        codes.forEach((c, i) => this.pets.set(i + 1, c));
        this.t = new Trader(id, {
            send: (to, m) => { this.out.push({ to, m: JSON.parse(JSON.stringify(m)) as TradeMsg }); },
            codeOf: (q) => this.pets.get(q) ?? null,
            valid: (c) => this.check(c),
            room: (give, get) => this.pets.size - give + get <= this.cap,
            exec: (give, get) => { if (this.cheat) { for (const c of get) this.pets.set(this.next++, c); return; } for (const q of give) this.pets.delete(q); for (const c of get) this.pets.set(this.next++, c); this.trades++; },
            say: (s) => { this.said.push(s); },
            nameOf: (p) => p,
        });
    }
    codes(): string[] { return [...this.pets.values()].sort(); }
}

/** deliver everything in flight, in order, until both mailboxes are empty */
function flush(a: Side, b: Side, now = 0): void {
    for (let n = 0; n < 100 && (a.out.length || b.out.length); n++) {
        const ma = a.out.splice(0), mb = b.out.splice(0);
        for (const x of ma) b.t.receive(a.id, x.m, now);
        for (const x of mb) a.t.receive(b.id, x.m, now);
    }
}

describe('wobble gum trading', () => {
    it('a trade goes through whichever of the two asked, whatever their ids', () => {
        for (const [ia, ib] of [['p1', 'p2'], ['p2', 'p1'], ['zed', 'abe']]) {
            const a = new Side(ia!, ['fox', 'pup']), b = new Side(ib!, ['cat']);
            a.t.ask(b.id, 0); flush(a, b);
            expect(b.t.state?.phase).toBe('in');
            b.t.answer(true, 0); flush(a, b);
            a.t.toggle(1); b.t.toggle(1); flush(a, b);
            // the one who was asked says ready first, then the asker; and the other way round
            b.t.setReady(true, 0); flush(a, b); a.t.setReady(true, 0); flush(a, b);
            expect(a.codes()).toEqual(['cat', 'pup']); expect(b.codes()).toEqual(['fox']);
            expect(a.t.state).toBeNull(); expect(b.t.state).toBeNull();
            b.t.ask(a.id, 0); flush(a, b); a.t.answer(true, 0); flush(a, b);
            a.t.toggle(a.codes().indexOf('pup') >= 0 ? [...a.pets].find(([, c]) => c === 'pup')![0] : 0); flush(a, b);
            a.t.setReady(true, 0); flush(a, b); b.t.setReady(true, 0); flush(a, b);
            expect(a.codes()).toEqual(['cat']); expect(b.codes()).toEqual(['fox', 'pup']);
        }
    });

    it('a gift (pets one way only) works', () => {
        const a = new Side('a', ['fox']), b = new Side('b', []);
        a.t.ask('b', 0); flush(a, b); b.t.answer(true, 0); flush(a, b);
        a.t.toggle(1); flush(a, b);
        a.t.setReady(true, 0); b.t.setReady(true, 0); flush(a, b);
        expect(a.codes()).toEqual([]); expect(b.codes()).toEqual(['fox']);
    });

    it('changing the offer after saying ready means neither side trades the old table', () => {
        const a = new Side('a', ['fox', 'owl']), b = new Side('b', ['cat', 'bee']);
        a.t.ask('b', 0); flush(a, b); b.t.answer(true, 0); flush(a, b);
        a.t.toggle(1); b.t.toggle(1); flush(a, b);
        b.t.setReady(true, 0); flush(a, b);
        // the leader says ready, and at the same moment the other side adds a pet: the messages cross
        a.t.setReady(true, 0); b.t.toggle(2);
        flush(a, b);
        expect(a.codes()).toEqual(['fox', 'owl']); expect(b.codes()).toEqual(['bee', 'cat']);
        expect(a.t.state?.phase).toBe('open'); expect(b.t.state?.phase).toBe('open');
        expect(a.t.state?.theirs).toEqual(['cat', 'bee']);
        // and then it goes through with the new table
        a.t.setReady(true, 0); b.t.setReady(true, 0); flush(a, b);
        expect(a.codes()).toEqual(['bee', 'cat', 'owl']); expect(b.codes()).toEqual(['fox']);
    });

    it('both sides always end up agreeing, however the messages and clicks interleave', () => {
        let seed = 11;
        const rnd = (): number => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
        for (let run = 0; run < 400; run++) {
            const a = new Side(run % 2 ? 'x9' : 'a1', ['fox', 'owl', 'pup']), b = new Side(run % 3 ? 'b2' : 'a0', ['cat', 'bee']);
            const before = [...a.codes(), ...b.codes()].sort();
            a.t.ask(b.id, 0); flush(a, b); b.t.answer(true, 0); flush(a, b);
            for (let step = 0; step < 40; step++) {
                const who = rnd() < 0.5 ? a : b, r = rnd();
                if (r < 0.3) who.t.toggle(1 + Math.floor(rnd() * 3));
                else if (r < 0.75) who.t.setReady(true, 0);
                else if (r < 0.8) who.t.setReady(false, 0);
                // deliver one message, from either side, at random
                const from = rnd() < 0.5 ? a : b, to = from === a ? b : a;
                if (from.out.length) { const x = from.out.shift()!; to.t.receive(from.id, x.m, 0); }
            }
            flush(a, b);
            // no pet made or lost, and both traded together or neither did
            expect([...a.codes(), ...b.codes()].sort(), `run ${run}`).toEqual(before);
            expect(a.trades, `run ${run}`).toBe(b.trades);
            if (a.trades) { expect(a.t.state).toBeNull(); expect(b.t.state).toBeNull(); }
        }
    });

    it('asking each other at the same moment opens one trade with one leader', () => {
        const a = new Side('a', ['fox']), b = new Side('b', ['cat']);
        a.t.ask('b', 0); b.t.ask('a', 0); flush(a, b);
        expect(a.t.state?.phase).toBe('open'); expect(b.t.state?.phase).toBe('open');
        expect(a.t.state!.lead).not.toBe(b.t.state!.lead);
        a.t.toggle(1); b.t.toggle(1); flush(a, b);
        a.t.setReady(true, 0); b.t.setReady(true, 0); flush(a, b);
        expect(a.codes()).toEqual(['cat']); expect(b.codes()).toEqual(['fox']);
    });

    it('a busy player says no; a no, a cancel and a timeout end it cleanly', () => {
        const a = new Side('a', ['fox']), b = new Side('b', ['cat']), c = new Side('c', []);
        a.t.ask('b', 0); flush(a, b);
        c.t.ask('b', 0); flush(c, b);
        expect(c.t.state).toBeNull(); expect(c.said).toContain("b can't trade right now");
        b.t.answer(false, 0); flush(a, b);
        expect(a.t.state).toBeNull(); expect(b.t.state).toBeNull();
        // asking again a moment later (asks from one player count once every ASK_GAP)
        const t1 = ASK_GAP + 1;
        a.t.ask('b', t1); flush(a, b, t1); b.t.answer(true, t1); flush(a, b, t1);
        b.t.cancel(); flush(a, b, t1);
        expect(a.t.state).toBeNull(); expect(a.said).toContain('b cancelled the trade');
        // nobody answers
        a.t.ask('c', 0);
        expect(a.t.tick(ASK_WAIT - 1)).toBe(false);
        expect(a.t.tick(ASK_WAIT + 1)).toBe(true);
        expect(a.t.state).toBeNull();
        a.out.length = 0;   // what went to c (flush hands everything to b)
        // a go that's never confirmed
        const t2 = t1 + ASK_GAP + 1;
        a.t.ask('b', t2); flush(a, b, t2); b.t.answer(true, t2); flush(a, b, t2);
        a.t.toggle(1); flush(a, b, t2); b.t.setReady(true, t2); flush(a, b, t2);
        a.t.setReady(true, t2);
        expect(a.t.state?.phase).toBe('commit');
        expect(a.t.cancel()).toBe(false);
        expect(a.t.tick(t2 + COMMIT_WAIT + 1)).toBe(true);
        expect(a.codes()).toEqual(['fox']);
    });

    it('a full storage blocks ready, and the follower checks again before taking', () => {
        const a = new Side('a', ['fox', 'owl']), b = new Side('b', ['cat']);
        b.cap = 1;
        a.t.ask('b', 0); flush(a, b); b.t.answer(true, 0); flush(a, b);
        a.t.toggle(1); a.t.toggle(2); flush(a, b);
        b.t.setReady(true, 0);
        expect(b.t.state?.ready).toBe(false);
        expect(b.said).toContain('Not enough room in your pet storage for this trade');
    });

    it('rainbows, cosmics, levels and enchants change hands as they are; made-up variants never arrive', () => {
        const a = new Side('a', ['fox**@40~c3', 'owl******', 'pup']), b = new Side('b', ['cat*']);
        a.check = b.check = (code) => readCode(code) !== null;
        a.t.ask('b', 0); flush(a, b); b.t.answer(true, 0); flush(a, b);
        a.t.toggle(1); a.t.toggle(2); b.t.toggle(1); flush(a, b);
        expect(b.t.state?.theirs).toEqual(['fox**@40~c3', 'owl******']);
        a.t.setReady(true, 0); b.t.setReady(true, 0); flush(a, b);
        expect(a.codes()).toEqual(['cat*', 'pup']);
        expect(b.codes()).toEqual(['fox**@40~c3', 'owl******']);
        // an offer with a seventh star (or a kind that isn't) is dropped on arrival, so it can't be agreed to
        const c = new Side('c', ['fox']), d = new Side('d', ['cat']);
        // the match's own check: a real kind, plain up to divine, a level to 100 and a real enchant
        d.check = (code) => readCode(code) !== null;
        c.t.ask('d', 0); flush(c, d); d.t.answer(true, 0); flush(c, d);
        d.t.receive('c', { t: 'off', o: ['fox*******', 'dragon***', 'nope*', 'cat@101', 'cat~z1'] }, 0);
        expect(d.t.state?.theirs).toEqual(['dragon***']);
    });

    it('reads only well-formed messages off the wire', () => {
        expect(readTradeMsg({ t: 'off', o: ['fox', 3, 'x'.repeat(41)] })).toEqual({ t: 'off', o: ['fox'] });
        expect(readTradeMsg({ t: 'rdy', on: 'yes', sig: 5 })).toEqual({ t: 'rdy', on: false, sig: '' });
        expect(readTradeMsg({ t: 'nope' })).toBeNull();
        expect(readTradeMsg(null)).toBeNull();
        expect(readTradeMsg({ t: 'done', sig: 'a|b' })).toEqual({ t: 'done', sig: 'a|b' });
    });

    it('trade-ask spam pops one window and gets at most one no back per ASK_GAP', () => {
        const b = new Side('b', ['cat']);
        b.t.receive('c', { t: 'req' }, 0);
        expect(b.t.state?.phase).toBe('in');
        for (let i = 0; i < 50; i++) expect(b.t.receive('c', { t: 'req' }, 0.5)).toBe(false);
        expect(b.out.filter((x) => x.m.t === 'no').length).toBe(1);
        // cancel and ask again at once: no new window
        b.t.receive('c', { t: 'end' }, 1);
        expect(b.t.receive('c', { t: 'req' }, 1)).toBe(false);
        expect(b.t.state).toBeNull();
        // other players aren't held up by c's spam, and c may ask again later
        expect(b.t.receive('d', { t: 'req' }, 1)).toBe(true);
        b.t.answer(false, 1);
        expect(b.t.receive('c', { t: 'req' }, 1 + ASK_GAP)).toBe(true);
        expect(b.t.state?.phase).toBe('in');
    });

    it('an honest player always gets the whole agreed table, whoever cheats or vanishes', () => {
        // a cheating leader keeps its own pets after `done`: the honest follower still gave and got exactly the table
        let a = new Side('a', ['fox', 'owl']), b = new Side('b', ['cat']);
        a.cheat = true;
        a.t.ask('b', 0); flush(a, b); b.t.answer(true, 0); flush(a, b);
        a.t.toggle(1); b.t.toggle(1); flush(a, b);
        b.t.setReady(true, 0); a.t.setReady(true, 0); flush(a, b);
        expect(b.codes()).toEqual(['fox']);
        // a cheating follower: the honest leader likewise
        a = new Side('a', ['fox', 'owl']); b = new Side('b', ['cat']);
        b.cheat = true;
        a.t.ask('b', 0); flush(a, b); b.t.answer(true, 0); flush(a, b);
        a.t.toggle(1); b.t.toggle(1); flush(a, b);
        b.t.setReady(true, 0); a.t.setReady(true, 0); flush(a, b);
        expect(a.codes()).toEqual(['cat', 'owl']);
        // a `done` for some other table, or from someone else, moves nothing
        a = new Side('a', ['fox']); b = new Side('b', ['cat']);
        a.t.ask('b', 0); flush(a, b); b.t.answer(true, 0); flush(a, b);
        a.t.toggle(1); b.t.toggle(1); flush(a, b);
        b.t.setReady(true, 0); flush(a, b); a.t.setReady(true, 0);
        expect(a.t.state?.phase).toBe('commit');
        a.out.length = 0;   // the follower vanishes: the `go` never arrives
        expect(a.t.receive('b', { t: 'done', sig: 'cat|fox' }, 0)).toBe(false);
        expect(a.t.receive('z', { t: 'done', sig: a.t.sig() }, 0)).toBe(false);
        expect(a.t.left('b')).toBe(true);
        expect(a.codes()).toEqual(['fox']); expect(a.trades).toBe(0);
    });

    it('rare-pet shouts are limited per player', () => {
        const m = new Map<string, number>();
        expect(rateOk(m, 'p', 0, SHOUT_GAP)).toBe(true);
        for (let i = 1; i < 20; i++) expect(rateOk(m, 'p', i * 100, SHOUT_GAP)).toBe(false);
        expect(rateOk(m, 'q', 500, SHOUT_GAP)).toBe(true);
        expect(rateOk(m, 'p', SHOUT_GAP, SHOUT_GAP)).toBe(true);
    });
});
