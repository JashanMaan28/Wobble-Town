// The match over a pretend mesh: moves reach the other player and watchers, only from whoever may make them,
// and the end (resigning, leaving, the CPU) comes out the same everywhere. No engine: the 3D board isn't built.
import { describe, expect, it } from 'vitest';
import type { Json } from '../../../shared/protocol';
import type { Mesh } from '../../net/types';
import type { MatchContext, RosterEntry } from '../types';
import { ChessMatch } from './match';
import { buildRoster } from './roster';
import { sqFrom } from './rules';

type Note = { from: string; to: string; data: Json };

/** a mesh for each peer; messages wait in a queue until flush() */
function net() {
    const queue: Note[] = [];
    const handlers = new Map<string, (from: string, d: Json) => void>();
    const peers: string[] = [];
    const meshFor = (id: string): Mesh => {
        peers.push(id);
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
    const flush = (drop?: (n: Note) => boolean) => {
        while (queue.length) { const n = queue.shift()!; if (drop?.(n)) continue; handlers.get(n.to)?.(n.from, n.data); }
    };
    return { meshFor, flush, queue };
}

function ctxFor(id: string, roster: RosterEntry[], o: { mesh: Mesh | null; sim: () => string; watching?: boolean; stats?: Record<string, number>[]; cfg?: Record<string, Json> }): MatchContext {
    return {
        engine: null as never, town: null as never, net: null, mesh: o.mesh, room: null, me: id, roster, cfg: o.cfg ?? {}, seed: 1,
        watching: !!o.watching, isSim: () => o.sim() === id, simId: o.sim, watchers: () => [],
        myAvatar: null as never, nameOf: (x) => x, avatarOf: () => null as never,
        end: () => {}, leave: () => {}, stats: (s) => { o.stats?.push(s); }, save: () => {}, load: () => null,
    };
}

/** the private parts a test may poke */
type Inside = { tap(sq: number): void; driveBot(dt: number): void; resign(): void };
const inside = (m: ChessMatch) => m as unknown as Inside;
const tapMove = (m: ChessMatch, mv: string) => { inside(m).tap(sqFrom(mv.slice(0, 2))); inside(m).tap(sqFrom(mv.slice(2, 4))); };

function pair() {
    const n = net();
    const lobby = [{ id: 'A', name: 'Ann', pick: {}, party: null, av: null as never }, { id: 'B', name: 'Bo', pick: {}, party: null, av: null as never }];
    const roster = buildRoster({ cfg: { side: 'white' }, players: lobby, seed: 3 });
    let sim = 'A';
    const statsA: Record<string, number>[] = [], statsB: Record<string, number>[] = [];
    const a = new ChessMatch(ctxFor('A', roster, { mesh: n.meshFor('A'), sim: () => sim, stats: statsA }));
    const b = new ChessMatch(ctxFor('B', roster, { mesh: n.meshFor('B'), sim: () => sim, stats: statsB }));
    const w = new ChessMatch(ctxFor('W', roster, { mesh: n.meshFor('W'), sim: () => sim, watching: true }));
    return { n, a, b, w, statsA, statsB, setSim: (s: string) => { sim = s; } };
}

describe('online chess', () => {
    it('moves go both ways and watchers follow', () => {
        const { n, a, b, w } = pair();
        tapMove(a, 'e2e4');
        // Black can't move for White, and White can't move twice
        tapMove(b, 'd2d4');
        n.flush();
        expect(b.game.sans).toEqual(['e4']);
        expect(w.game.sans).toEqual(['e4']);
        tapMove(a, 'd2d4');
        tapMove(b, 'e7e5');
        n.flush();
        expect(a.game.sans).toEqual(['e4', 'e5']);
        expect(w.game.sans).toEqual(['e4', 'e5']);
    });

    it('ignores moves from someone who may not make them, and puts early ones in order', () => {
        const { n, a, b, w } = pair();
        // a watcher (or anyone) pretending to be White
        n.meshFor('X').send({ t: 'mv', n: 0, f: sqFrom('e2'), to: sqFrom('e4'), p: 0, c: -1 });
        n.flush();
        expect(a.game.moves.length + b.game.moves.length + w.game.moves.length).toBe(0);
        // Black's reply reaches the watcher before White's move does
        tapMove(a, 'e2e4');
        const toW = n.queue.splice(n.queue.findIndex((q) => q.to === 'W'), 1)[0]!;
        n.flush();
        tapMove(b, 'c7c5');
        n.flush();
        expect(w.game.moves.length).toBe(0);
        n.queue.push(toW);
        n.flush();
        expect(w.game.sans).toEqual(['e4', 'c5']);
    });

    it('a watcher arriving late gets the game so far', () => {
        const { n, a, b } = pair();
        tapMove(a, 'g1f3'); n.flush();
        tapMove(b, 'g8f6'); n.flush();
        const late = new ChessMatch(ctxFor('L', a.ctx.roster, { mesh: n.meshFor('L'), sim: () => 'A', watching: true }));
        a.onWatcher('L');
        n.flush();
        expect(late.game.sans).toEqual(['Nf3', 'Nf6']);
    });

    it('resigning ends it for everyone, and the winner gets the win', () => {
        const { n, a, b, w, statsA, statsB } = pair();
        inside(b).resign();
        n.flush();
        for (const m of [a, b, w]) expect(m.game.result).toEqual({ winner: 'w', why: 'resign' });
        expect(statsA).toEqual([{ wins: 1, w_chess: 1 }]);
        expect(statsB).toEqual([]);
    });

    it('the other player leaving is a win', () => {
        const { a, w, statsA } = pair();
        a.onPeerLeft('B');
        w.onPeerLeft('B');
        expect(a.game.result).toEqual({ winner: 'w', why: 'left' });
        expect(w.game.result).toEqual({ winner: 'w', why: 'left' });
        expect(statsA).toEqual([{ wins: 1, w_chess: 1 }]);
    });
});

describe('against the CPU', () => {
    it('the CPU answers with a legal move', () => {
        const roster = buildRoster({ cfg: { side: 'white', bot: 'hard' }, players: [{ id: 'me', name: 'Me', pick: {}, party: null, av: null as never }], seed: 1 });
        expect(roster.map((e) => [e.bot, e.color])).toEqual([[false, 'w'], [true, 'b']]);
        const m = new ChessMatch(ctxFor('me', roster, { mesh: null, sim: () => 'me', cfg: { bot: 'hard' } }));
        tapMove(m, 'e2e4');
        expect(m.game.moves.length).toBe(1);
        for (let i = 0; i < 400 && m.game.moves.length < 2; i++) inside(m).driveBot(0.016);
        expect(m.game.moves.length).toBe(2);
        expect(m.game.turn).toBe('w');
    });

    it('the host can play Black, and random follows the seed', () => {
        const lobby = [{ id: 'A', name: 'Ann', pick: {}, party: null, av: null as never }, { id: 'B', name: 'Bo', pick: {}, party: null, av: null as never }];
        expect(buildRoster({ cfg: { side: 'black' }, players: lobby, seed: 0 }).map((e) => e.color)).toEqual(['b', 'w']);
        const r1 = buildRoster({ cfg: { side: 'random' }, players: lobby, seed: 7 });
        expect(buildRoster({ cfg: { side: 'random' }, players: lobby, seed: 7 })).toEqual(r1);
    });
});
