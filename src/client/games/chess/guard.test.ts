// Cheats over the network, and that honest play still goes through: a mover's clock can't be wound up, early moves
// can't pile up, the sim (when it's the opponent) can't call a time loss my clock doesn't agree with, and a snapshot
// can't hand a player a result they'd know is false.
import { describe, expect, it } from 'vitest';
import type { Json } from '../../../shared/protocol';
import type { Mesh } from '../../net/types';
import type { MatchContext, RosterEntry } from '../types';
import { CLOCK_SLACK_MS, mayWait, moverClock, snapResultOk, TIME_TOLERANCE_MS, timeLoss } from './guard';
import { ChessMatch } from './match';
import { buildRoster } from './roster';
import { Game, sqFrom } from './rules';

type Note = { from: string; to: string; data: Json };

function net() {
    const queue: Note[] = [];
    const handlers = new Map<string, (from: string, d: Json) => void>();
    const peers: string[] = [];
    const meshFor = (id: string): Mesh => {
        if (!peers.includes(id)) peers.push(id);
        return {
            room: 'r', links: new Map(),
            send(data: Json | Uint8Array, opts?: { to?: string | string[] }) {
                const to = opts?.to === undefined ? peers.filter((p) => p !== id) : Array.isArray(opts.to) ? opts.to : [opts.to];
                for (const t of to) queue.push({ from: id, to: t, data: data as Json });
            },
            on(_ev: string, fn: (from: string, d: Json) => void) { handlers.set(id, fn); return () => handlers.delete(id); },
            ready: async () => {},
            ping: () => 0,
        } as unknown as Mesh;
    };
    const flush = () => { while (queue.length) { const n = queue.shift()!; handlers.get(n.to)?.(n.from, n.data); } };
    /** a message from `from` (who may be anyone, in or out of the game) to everyone */
    const forge = (from: string, data: Json) => { for (const t of peers) if (t !== from) queue.push({ from, to: t, data }); flush(); };
    return { meshFor, flush, forge, queue };
}

function ctxFor(id: string, roster: RosterEntry[], o: { mesh: Mesh; sim: () => string; watching?: boolean; cfg: Record<string, Json> }): MatchContext {
    return {
        engine: null as never, town: null as never, net: null, mesh: o.mesh, room: null, me: id, roster, cfg: o.cfg, seed: 1,
        watching: !!o.watching, isSim: () => o.sim() === id, simId: o.sim, watchers: () => [],
        myAvatar: null as never, nameOf: (x) => x, avatarOf: () => null as never,
        end: () => {}, leave: () => {}, stats: () => {}, save: () => {}, load: () => null,
    };
}

type Inside = { tap(sq: number): void; tickClock(): void; clocks: { w: number; b: number }; pending: Map<number, unknown> };
const inside = (m: ChessMatch) => m as unknown as Inside;
const tapMove = (m: ChessMatch, mv: string) => { inside(m).tap(sqFrom(mv.slice(0, 2))); inside(m).tap(sqFrom(mv.slice(2, 4))); };
const MIN5 = 5 * 60000;

/** A (White, the sim) and B (Black) with 5-minute clocks, and a watcher W */
function pair() {
    const n = net();
    const cfg = { side: 'white', clock: 5 };
    const lobby = [{ id: 'A', name: 'Ann', pick: {}, party: null, av: null as never }, { id: 'B', name: 'Bo', pick: {}, party: null, av: null as never }];
    const roster = buildRoster({ cfg, players: lobby, seed: 3 });
    const sim = () => 'A';
    const a = new ChessMatch(ctxFor('A', roster, { mesh: n.meshFor('A'), sim, cfg }));
    const b = new ChessMatch(ctxFor('B', roster, { mesh: n.meshFor('B'), sim, cfg }));
    const w = new ChessMatch(ctxFor('W', roster, { mesh: n.meshFor('W'), sim, cfg, watching: true }));
    return { n, a, b, w };
}

describe('chess clocks from the network', () => {
    it('moverClock: what they say, never more than at the turn start or much more than my count', () => {
        expect(moverClock(1e12, MIN5, 200_000)).toBe(200_000 + CLOCK_SLACK_MS);
        expect(moverClock(1e12, MIN5, MIN5)).toBe(MIN5);
        expect(moverClock(199_000, MIN5, 200_000)).toBe(199_000);   // honest: a little less than my count
        expect(moverClock(201_500, MIN5, 200_000)).toBe(201_500);   // honest: latency
        expect(moverClock(Number.NaN, MIN5, 200_000)).toBe(200_000);
    });

    it('a move saying c: 1e12 does not wind the mover\'s clock up; an honest one goes through', () => {
        const { n, a, b, w } = pair();
        tapMove(a, 'e2e4'); n.flush();
        // B's modified client plays e5 but says its clock is at 1e12
        tapMove(b, 'e7e5');
        for (const q of n.queue) (q.data as { c: number }).c = 1e12;
        n.flush();
        expect(a.game.sans).toEqual(['e4', 'e5']);
        expect(inside(a).clocks.b).toBeLessThanOrEqual(MIN5);
        expect(inside(w).clocks.b).toBeLessThanOrEqual(MIN5);
        // the next honest move: the time it says stands
        tapMove(a, 'g1f3'); n.flush();
        tapMove(b, 'b8c6'); n.flush();
        expect(a.game.sans).toEqual(['e4', 'e5', 'Nf3', 'Nc6']);
        expect(Math.abs(inside(a).clocks.b - inside(b).clocks.b)).toBeLessThan(50);
    });
});

describe('early moves', () => {
    it('only near ones from whoever may make them wait; honest early moves still go in order', () => {
        expect(mayWait(1, 0)).toBe(true);
        expect(mayWait(1_000_000, 0)).toBe(false);
        const { n, a, w } = pair();
        // far ahead, or from someone who may not make that move: dropped
        n.forge('B', { t: 'mv', n: 999_999, f: 0, to: 1, p: 0, c: -1 });
        n.forge('X', { t: 'mv', n: 1, f: sqFrom('e7'), to: sqFrom('e5'), p: 0, c: -1 });
        n.forge('A', { t: 'mv', n: 1, f: sqFrom('e7'), to: sqFrom('e5'), p: 0, c: -1 });   // White can't make Black's move
        expect(inside(w).pending.size).toBe(0);
        // Black's honest reply arriving before White's move waits and goes in after it
        n.forge('B', { t: 'mv', n: 1, f: sqFrom('c7'), to: sqFrom('c5'), p: 0, c: -1 });
        expect(inside(w).pending.size).toBe(1);
        tapMove(a, 'e2e4'); n.flush();
        expect(w.game.sans).toEqual(['e4', 'c5']);
    });
});

describe('the sim calling the end', () => {
    it('timeLoss: only the side to move, after the first move, when my count is about empty', () => {
        const g = new Game();
        expect(timeLoss(g, 'w', MIN5, 0)).toBe('no');   // the clocks haven't started
        g.play(sqFrom('e2'), sqFrom('e4'), 0);
        expect(timeLoss(g, 'w', MIN5, 0)).toBe('no');   // not their turn
        expect(timeLoss(g, 'b', 0, 0)).toBe('no');      // no clock
        expect(timeLoss(g, 'b', MIN5, MIN5)).toBe('later');
        expect(timeLoss(g, 'b', MIN5, TIME_TOLERANCE_MS - 1)).toBe('yes');
    });

    it('a time loss my clock doesn\'t agree with is not taken; it stands once my clock does run out', () => {
        const { n, a, b, w } = pair();
        // before any move, and on a full clock
        n.forge('A', { t: 'over', why: 'time', loser: 'b' });
        tapMove(a, 'e2e4'); n.flush();
        n.forge('A', { t: 'over', why: 'time', loser: 'b' });
        expect(b.game.over).toBe(false);
        expect(w.game.over).toBe(false);
        // a lie never comes true; but if my clock really runs out, the sim's word stands
        inside(b).clocks.b = 0;
        inside(b).tickClock();
        expect(b.game.result).toEqual({ winner: 'w', why: 'time' });
    });

    it('an honest time loss (my count about empty) is taken at once', () => {
        const { n, a, b } = pair();
        tapMove(a, 'e2e4'); n.flush();
        inside(b).clocks.b = 800;
        n.forge('A', { t: 'over', why: 'time', loser: 'b' });
        expect(b.game.result).toEqual({ winner: 'w', why: 'time' });
    });

    it('"you left" about me, or a resignation for me from someone else, is not taken', () => {
        const { n, a, b } = pair();
        tapMove(a, 'e2e4'); n.flush();
        n.forge('A', { t: 'over', why: 'left', loser: 'b' });
        n.forge('A', { t: 'resign', side: 'b' });
        n.forge('X', { t: 'resign', side: 'w' });
        expect(b.game.over).toBe(false);
        expect(a.game.over).toBe(false);
        // the side itself resigning: everyone takes it
        n.forge('B', { t: 'resign', side: 'b' });
        expect(a.game.result).toEqual({ winner: 'w', why: 'resign' });
    });
});

describe('snapshots', () => {
    it('snapResultOk: results from the moves come from the replay; others must make sense', () => {
        const g = new Game(), full = { w: MIN5, b: MIN5 };
        expect(snapResultOk(g, { winner: 'w', why: 'mate' }, null, full, MIN5)).toBe(false);
        expect(snapResultOk(g, { winner: 'w', why: 'time' }, null, { w: MIN5, b: 0 }, MIN5)).toBe(false);   // no move yet
        expect(snapResultOk(g, { winner: 'w', why: 'resign' }, 'b', full, MIN5)).toBe(false);   // I'd know
        expect(snapResultOk(g, { winner: null, why: 'agreed' }, 'b', full, MIN5)).toBe(false);
        expect(snapResultOk(g, { winner: 'w', why: 'nonsense' }, null, full, MIN5)).toBe(false);
        expect(snapResultOk(g, { winner: 'w', why: 'resign' }, null, full, MIN5)).toBe(true);   // a watcher
        g.play(sqFrom('e2'), sqFrom('e4'), 0);
        expect(snapResultOk(g, { winner: 'w', why: 'time' }, null, { w: MIN5, b: MIN5 }, MIN5)).toBe(false);
        expect(snapResultOk(g, { winner: 'w', why: 'time' }, null, { w: MIN5, b: 0 }, MIN5)).toBe(true);
    });

    it('a player won\'t take a snapshot that says they lost, or that moves for them', () => {
        const { n, b } = pair();
        n.forge('A', { t: 'snap', moves: [], clocks: [MIN5, MIN5], result: { winner: 'w', why: 'resign' }, draw: null });
        expect(b.game.over).toBe(false);
        n.forge('A', { t: 'snap', moves: [[sqFrom('e2'), sqFrom('e4'), 0], [sqFrom('e7'), sqFrom('e5'), 0]], clocks: [MIN5, 0], result: null, draw: null });
        expect(b.game.moves.length).toBe(0);
        // one honest snapshot with only White's first move still comes through
        n.forge('A', { t: 'snap', moves: [[sqFrom('e2'), sqFrom('e4'), 0]], clocks: [MIN5, 1], result: null, draw: null });
        expect(b.game.sans).toEqual(['e4']);
        expect(inside(b).clocks.b).toBe(MIN5);   // my own clock is my own count
    });

    it('a watcher still gets an honest finished game', () => {
        const { n, w } = pair();
        n.forge('A', { t: 'snap', moves: [[sqFrom('e2'), sqFrom('e4'), 0]], clocks: [MIN5, MIN5], result: { winner: 'w', why: 'resign' }, draw: null });
        expect(w.game.result).toEqual({ winner: 'w', why: 'resign' });
    });
});
