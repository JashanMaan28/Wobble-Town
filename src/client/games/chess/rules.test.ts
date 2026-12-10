import { describe, expect, it } from 'vitest';
import { Game, KNIGHT, QUEEN, ROOK, findMove, fromFen, insufficientMaterial, legalMoves, perft, san, sqFrom, startPosition, toFen } from './rules';

const sq = sqFrom;
/** play moves given as 'e2e4' (with a fifth letter for a promotion) */
function playAll(g: Game, list: string): void {
    for (const m of list.split(/\s+/).filter(Boolean)) {
        const promo = m[4] ? ' pnbrq'.indexOf(m[4]) : 0;
        if (!g.play(sq(m.slice(0, 2)), sq(m.slice(2, 4)), promo)) throw new Error('illegal ' + m + ' in ' + toFen(g.pos));
    }
}

describe('move generation (perft)', () => {
    it('the start position', () => {
        const p = startPosition();
        expect(perft(p, 1)).toBe(20);
        expect(perft(p, 2)).toBe(400);
        expect(perft(p, 3)).toBe(8902);
    });
    it('Kiwipete (castling, en passant, promotion, pins)', () => {
        const p = fromFen('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1');
        expect(perft(p, 1)).toBe(48);
        expect(perft(p, 2)).toBe(2039);
        expect(perft(p, 3)).toBe(97862);
    });
    it('an endgame full of en passant and checks', () => {
        const p = fromFen('8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1');
        expect(perft(p, 1)).toBe(14);
        expect(perft(p, 2)).toBe(191);
        expect(perft(p, 3)).toBe(2812);
        expect(perft(p, 4)).toBe(43238);
    });
    it('promotions with capture and castling rights lost', () => {
        const p = fromFen('r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1');
        expect(perft(p, 1)).toBe(6);
        expect(perft(p, 2)).toBe(264);
        expect(perft(p, 3)).toBe(9467);
    });
    it('position 5', () => {
        const p = fromFen('rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8');
        expect(perft(p, 1)).toBe(44);
        expect(perft(p, 2)).toBe(1486);
        expect(perft(p, 3)).toBe(62379);
    });
    it('make and unmake leave the position as it was', () => {
        const fen = 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1';
        const p = fromFen(fen);
        perft(p, 3);
        expect(toFen(p)).toBe(fen);
    });
});

describe('FEN', () => {
    it('reads and writes the same text', () => {
        for (const f of ['rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1', '8/8/8/8/8/8/8/K6k w - - 12 40']) expect(toFen(fromFen(f))).toBe(f);
    });
});

describe('a game', () => {
    it("fool's mate is checkmate", () => {
        const g = new Game();
        playAll(g, 'f2f3 e7e5 g2g4 d8h4');
        expect(g.result).toEqual({ winner: 'b', why: 'mate' });
        expect(g.sans).toEqual(['f3', 'e5', 'g4', 'Qh4#']);
        expect(g.legal()).toEqual([]);
        expect(g.play(sq('e2'), sq('e4'))).toBeNull();
    });
    it('stalemate', () => {
        const g = new Game('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
        expect(g.result).toEqual({ winner: null, why: 'stalemate' });
    });
    it('castling both ways, and not through check', () => {
        const g = new Game('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
        const kingMoves = g.movesFrom(sq('e1')).map((m) => m.to);
        expect(kingMoves).toContain(sq('g1'));
        expect(kingMoves).toContain(sq('c1'));
        playAll(g, 'e1g1');
        expect(g.pos.board[sq('f1')]).toBe(ROOK);
        expect(g.sans[0]).toBe('O-O');
        // a rook on f8 covers f1, so White can't castle king side
        const h = new Game('r3kr2/8/8/8/8/8/8/R3K2R w KQq - 0 1');
        expect(h.movesFrom(sq('e1')).map((m) => m.to)).not.toContain(sq('g1'));
        expect(h.movesFrom(sq('e1')).map((m) => m.to)).toContain(sq('c1'));
    });
    it('castling rights go when the king or a rook moves or a rook is taken', () => {
        const g = new Game('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
        playAll(g, 'a1a8');
        expect(toFen(g.pos).split(' ')[2]).toBe('Kk');
    });
    it('en passant only right after the double step', () => {
        const g = new Game();
        playAll(g, 'e2e4 a7a6 e4e5 d7d5');
        const ep = g.movesFrom(sq('e5')).find((m) => m.to === sq('d6'));
        expect(ep).toBeTruthy();
        playAll(g, 'e5d6');
        expect(g.pos.board[sq('d5')]).toBe(0);
        expect(g.sans[4]).toBe('exd6');
        expect(g.taken.w).toEqual([1]);
        const h = new Game();
        playAll(h, 'e2e4 a7a6 e4e5 d7d5 h2h3 h7h6');
        expect(h.movesFrom(sq('e5')).find((m) => m.to === sq('d6'))).toBeUndefined();
    });
    it('promotion to any piece', () => {
        const g = new Game('8/P6k/8/8/8/8/8/K7 w - - 0 1');
        expect(g.movesFrom(sq('a7')).length).toBe(4);
        expect(g.play(sq('a7'), sq('a8'), KNIGHT)).toBeTruthy();
        expect(g.pos.board[sq('a8')]).toBe(KNIGHT);
        expect(g.sans[0]).toBe('a8=N');
        const h = new Game('8/P6k/8/8/8/8/8/K7 w - - 0 1');
        h.play(sq('a7'), sq('a8'));
        expect(h.pos.board[sq('a8')]).toBe(QUEEN);
    });
    it('a pinned piece cannot move', () => {
        const p = fromFen('4k3/4r3/8/8/8/8/4B3/4K3 w - - 0 1');
        expect(legalMoves(p).filter((m) => m.from === sq('e2'))).toEqual([]);
    });
    it('insufficient material', () => {
        expect(insufficientMaterial(fromFen('8/8/8/4k3/8/8/8/4K3 w - - 0 1').board)).toBe(true);
        expect(insufficientMaterial(fromFen('8/8/8/4k3/8/8/8/4KN2 w - - 0 1').board)).toBe(true);
        expect(insufficientMaterial(fromFen('8/8/8/4k3/8/8/8/4KB2 w - - 0 1').board)).toBe(true);
        // bishops on squares of one colour (c1 and f4 are both dark)
        expect(insufficientMaterial(fromFen('8/8/8/4k3/5b2/8/8/2B1K3 w - - 0 1').board)).toBe(true);
        expect(insufficientMaterial(fromFen('8/8/8/4k3/4b3/8/8/2B1K3 w - - 0 1').board)).toBe(false);
        expect(insufficientMaterial(fromFen('8/8/8/4k3/8/8/8/3NKN2 w - - 0 1').board)).toBe(false);
        expect(insufficientMaterial(fromFen('8/8/8/4k3/8/8/4P3/4K3 w - - 0 1').board)).toBe(false);
        const g = new Game('8/8/8/4k3/8/8/3q4/4K3 w - - 0 1');
        playAll(g, 'e1d2');
        expect(g.result).toEqual({ winner: null, why: 'material' });
    });
    it('threefold repetition', () => {
        const g = new Game();
        playAll(g, 'g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1');
        expect(g.result).toBeNull();
        playAll(g, 'f6g8');
        expect(g.result).toEqual({ winner: null, why: 'repetition' });
    });
    it('the 50-move rule', () => {
        const g = new Game('8/8/8/4k3/8/8/1R6/4K3 w - - 99 80');
        expect(g.result).toBeNull();
        playAll(g, 'b2b3');
        expect(g.result).toEqual({ winner: null, why: 'fifty' });
    });
    it('mate on the 100th half move still counts as mate', () => {
        const g = new Game('7k/8/6K1/8/8/8/8/R7 w - - 99 80');
        playAll(g, 'a1a8');
        expect(g.result).toEqual({ winner: 'w', why: 'mate' });
    });
    it('running out of time loses, unless the other side has nothing left that could mate', () => {
        const g = new Game('8/8/8/4k3/8/8/4P3/4K3 b - - 0 1');
        g.timeout('b');
        expect(g.result).toEqual({ winner: 'w', why: 'time' });
        const h = new Game('8/8/8/4k3/8/8/4P3/4K3 w - - 0 1');
        h.timeout('w');
        expect(h.result).toEqual({ winner: null, why: 'material' });
    });
    it('names that need telling apart', () => {
        const p = fromFen('4k3/8/8/8/8/8/4K3/R6R w - - 0 1');
        const m = findMove(p, sq('a1'), sq('d1'))!;
        expect(san(p, m)).toBe('Rad1');
        const q = fromFen('4k3/8/8/8/R7/8/8/R3K3 w - - 0 1');
        expect(san(q, findMove(q, sq('a1'), sq('a2'))!)).toBe('R1a2');
        const b = fromFen('4k3/8/8/8/8/8/8/4K1B1 w - - 0 1');
        expect(san(b, findMove(b, sq('g1'), sq('d4'))!)).toBe('Bd4');
    });
});
