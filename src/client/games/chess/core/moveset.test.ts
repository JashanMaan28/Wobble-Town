import { describe, expect, it } from 'vitest';
import { Move } from './commands/move';
import { B, c, expectTiles, match, targets, W } from './testData';

describe('MovesetTests', () => {
    // Lone piece at (3,3) on an empty 8x8 board: classic move counts.
    it.each([['king', 8], ['queen', 27], ['rook', 14], ['bishop', 13], ['knight', 8]])('CenterMoveCounts(%s, %i)', (id, expected) =>
        expect(targets(match(8, 8, W(id, 3, 3)), 3, 3).size).toBe(expected));

    it.each([['king', 3], ['knight', 2], ['rook', 14], ['bishop', 7]])('CornerMoveCounts(%s, %i)', (id, expected) =>
        expect(targets(match(8, 8, W(id, 0, 0)), 0, 0).size).toBe(expected));

    it('SlidersScaleToLargeStadiums', () =>
        expect(targets(match(18, 18, W('rook', 5, 5)), 5, 5).size).toBe(34));

    it('SlideStopsBeforeOwnPieceAndOnEnemyPiece', () => {
        const state = match(8, 8, W('rook', 0, 0), W('pawn', 0, 3), B('pawn', 3, 0));
        expectTiles(targets(state, 0, 0), [[0, 1], [0, 2], [1, 0], [2, 0], [3, 0]]);
    });

    it('KnightLeapsOverPieces', () => {
        const state = match(8, 8, W('knight', 0, 0), W('pawn', 0, 1), W('pawn', 1, 0), W('pawn', 1, 1));
        expectTiles(targets(state, 0, 0), [[1, 2], [2, 1]]);
    });

    it('PawnFirstMoveIsOneOrTwo', () => {
        expectTiles(targets(match(8, 8, W('pawn', 4, 1)), 4, 1), [[4, 2], [4, 3]]);
        expectTiles(targets(match(8, 8, B('pawn', 4, 6)), 4, 6), [[4, 5], [4, 4]]);
    });

    it('PawnDoubleStepIsBlockedByPieceInFront', () => {
        const state = match(8, 8, W('pawn', 4, 1), B('knight', 4, 2));
        expect(targets(state, 4, 1).size).toBe(0);
    });

    it('PawnCapturesDiagonallyForwardOnly', () => {
        const state = match(8, 8, W('pawn', 4, 3), B('pawn', 3, 4), B('pawn', 5, 4), B('pawn', 4, 4), B('pawn', 3, 2));
        expectTiles(targets(state, 4, 3), [[3, 4], [5, 4]]);
    });

    it('PawnLosesDoubleStepAfterMoving', () => {
        const state = match(8, 8, W('pawn', 4, 1), W('king', 0, 0), B('king', 7, 7));
        state.applyMove(new Move(c(4, 1), c(4, 2)));
        state.applyMove(new Move(c(7, 7), c(7, 6)));
        expectTiles(targets(state, 4, 2), [[4, 3]]);
    });
});
