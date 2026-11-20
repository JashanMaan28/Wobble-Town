import { describe, expect, it } from 'vitest';
import { CpuPlayer } from './ai/cpuPlayer';
import { Move } from './commands/move';
import { InvalidOperationError } from './errors';
import { PieceCaptured, PiecePromoted } from './events/matchEvents';
import type { MatchState } from './rules/matchState';
import { Side } from './side';
import { B, c, match, W } from './testData';

describe('PromotionTests', () => {
    const pawnMoves = (s: MatchState, x: number, y: number): Move[] => s.movesFor(s.at(c(x, y))!);

    it('PawnOnTheLastStepOffersEachPromotionPiece', () => {
        const s = match(8, 8, W('king', 0, 0), W('pawn', 3, 6), B('king', 7, 7));
        const moves = pawnMoves(s, 3, 6);
        expect(moves.map((m) => m.promotion!).sort()).toEqual(['bishop', 'knight', 'rook']);
        for (const m of moves) expect(m.to).toEqual(c(3, 7));
    });

    it('NoQueenByDefault', () =>
        expect(pawnMoves(match(8, 8, W('king', 0, 0), W('pawn', 3, 6), B('king', 7, 7)), 3, 6).some((m) => m.promotion === 'queen')).toBe(false));

    it('PromotingReplacesThePawnAndRestoresHp', () => {
        const s = match(8, 8, W('king', 0, 0), W('pawn', 3, 6), B('king', 7, 7));
        const events = s.applyMove(new Move(c(3, 6), c(3, 7), 'rook'));
        const piece = s.at(c(3, 7))!;
        expect(piece.definition.id).toBe('rook');
        expect(events.some((e) => e instanceof PiecePromoted && e.definitionId === 'rook')).toBe(true);
        expect(s.toMove).toBe(Side.Black);
        expect(s.movesFor(piece).length).toBeGreaterThan(0); // moves like a rook now (slides along the last rank)
    });

    it('MovingWithoutAPromotionChoiceIsIllegal', () => {
        const s = match(8, 8, W('king', 0, 0), W('pawn', 3, 6), B('king', 7, 7));
        expect(() => s.applyMove(new Move(c(3, 6), c(3, 7)))).toThrow(InvalidOperationError);
        expect(() => s.applyMove(new Move(c(3, 6), c(3, 7), 'queen'))).toThrow(InvalidOperationError);
    });

    it('PromotionOnlyOnAPromotingMove', () => {
        const s = match(8, 8, W('king', 0, 0), W('pawn', 3, 4), B('king', 7, 7));
        expect(() => s.applyMove(new Move(c(3, 4), c(3, 5), 'rook'))).toThrow(InvalidOperationError);
        for (const m of pawnMoves(s, 3, 4)) expect(m.promotion).toBeNull();
    });

    it('CapturingOntoTheLastStepCanPromote', () => {
        const s = match(8, 8, W('king', 0, 0), W('pawn', 3, 6), B('king', 7, 7), B('rook', 4, 7));
        const events = s.applyMove(new Move(c(3, 6), c(4, 7), 'knight'));
        expect(s.at(c(4, 7))!.definition.id).toBe('knight');
        expect(events.some((e) => e instanceof PieceCaptured)).toBe(true);
    });

    it('BlackPromotesAtTheLowEnd', () => {
        const s = match(8, 8, W('king', 0, 0), B('pawn', 5, 1), B('king', 7, 7));
        s.applyMove(new Move(c(0, 0), c(0, 1)));
        expect(pawnMoves(s, 5, 1).filter((m) => m.to.equals(c(5, 0))).length).toBe(3);
    });

    it('OtherPiecesNeverPromote', () => {
        const s = match(8, 8, W('king', 0, 0), W('rook', 3, 0), B('king', 7, 7));
        for (const m of s.movesFor(s.at(c(3, 0))!)) expect(m.promotion).toBeNull();
    });

    it('CpuPromotes', () => {
        const s = match(8, 8, W('king', 0, 0), W('pawn', 3, 6), B('king', 7, 7));
        const action = CpuPlayer.default.chooseAction(s);
        expect(action.move!.from).toEqual(c(3, 6));
        expect(action.move!.promotion).not.toBeNull();
    });
});
