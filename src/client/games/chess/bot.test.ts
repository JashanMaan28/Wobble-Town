import { describe, expect, it } from 'vitest';
import { Thinker, botTakesDraw, thinkNow, type Level } from './bot';
import { Game, fromFen, legalMoves, sqFrom, startPosition, type Position } from './rules';

/** the same "random" numbers every run */
function seeded(seed: number): () => number {
    let s = seed >>> 0;
    return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
const isLegalHere = (p: Position, from: number, to: number) => legalMoves(p).some((m) => m.from === from && m.to === to);

describe('the CPU', () => {
    for (const level of ['easy', 'normal', 'hard'] as Level[]) {
        it(`${level} always plays a legal move`, () => {
            const rnd = seeded(7);
            for (const fen of [
                'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
                'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
                'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R b KQkq - 0 1',
                '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1',
            ]) {
                const p = fromFen(fen);
                const m = thinkNow(p, level, rnd);
                expect(m).not.toBeNull();
                expect(isLegalHere(p, m!.from, m!.to)).toBe(true);
            }
        });
    }

    it('finds a mate in one', () => {
        const p = fromFen('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1');
        for (const level of ['normal', 'hard'] as Level[]) {
            const m = thinkNow(p, level, seeded(1));
            expect(m && m.to).toBe(sqFrom('a8'));
        }
    });

    it('takes a queen that is free', () => {
        const p = fromFen('4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1');
        expect(thinkNow(p, 'hard', seeded(2))!.to).toBe(sqFrom('d5'));
        expect(thinkNow(p, 'normal', seeded(2))!.to).toBe(sqFrom('d5'));
    });

    it('hard does not grab a pawn that loses the queen', () => {
        // Qxb7 is answered by Rxb7... the knight on c5 guards b7
        const p = fromFen('4k3/1p6/8/2n5/8/8/8/1Q2K3 w - - 0 1');
        const m = thinkNow(p, 'hard', seeded(3))!;
        expect(m.to).not.toBe(sqFrom('b7'));
    });

    it('stays inside its time budget and works in slices', () => {
        const p = startPosition();
        const t = new Thinker(p, 'hard', seeded(4), 150);
        let slices = 0;
        while (!t.step(5)) slices++;
        expect(t.best).not.toBeNull();
        expect(t.spent).toBeLessThan(400);
        expect(slices).toBeGreaterThan(0);
    });

    it('plays a whole game against itself without breaking the rules', () => {
        const g = new Game();
        const rnd = seeded(9);
        for (let i = 0; i < 160 && !g.over; i++) {
            const m = thinkNow(g.pos, i % 2 ? 'easy' : 'normal', rnd, 40);
            expect(m).not.toBeNull();
            expect(g.play(m!.from, m!.to, m!.promo)).not.toBeNull();
        }
    });

    it('takes a draw only when behind', () => {
        expect(botTakesDraw(fromFen('4k3/8/8/8/8/8/8/Q3K3 w - - 0 1'), false)).toBe(true);
        expect(botTakesDraw(fromFen('4k3/8/8/8/8/8/8/Q3K3 w - - 0 1'), true)).toBe(false);
        expect(botTakesDraw(startPosition(), true)).toBe(false);
    });
});
