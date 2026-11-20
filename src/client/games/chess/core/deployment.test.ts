import { describe, expect, it } from 'vitest';
import { Stadium } from './board/stadium';
import { Deploy } from './commands/deploy';
import { Move } from './commands/move';
import { InvalidOperationError } from './errors';
import { ManaChanged, PieceDeployed, PieceRecalled, PlayStarted } from './events/matchEvents';
import { MatchPhase } from './rules/matchPhase';
import { Side } from './side';
import { B, c, deployment, match, matchWithMana, W } from './testData';

const D = (side: Side, id: string, x: number, y: number): Deploy => new Deploy(side, id, c(x, y));

describe('DeploymentTests', () => {
    it.each([[6, 2], [8, 2], [9, 3], [12, 3], [13, 4], [18, 5]])('ZoneDepthIsQuarterHeightRoundedUp(%i, %i)', (size, depth) => {
        const stadium = new Stadium(size, size);
        expect(stadium.zoneDepth).toBe(depth);
        expect(stadium.zone(Side.White).length).toBe(size * depth);
        expect(stadium.inZone(Side.Black, c(0, size - depth))).toBe(true);
        expect(stadium.inZone(Side.Black, c(0, size - depth - 1))).toBe(false);
    });

    it('DeployingSpendsManaAndEmitsEvents', () => {
        const state = deployment();
        const events = state.applyDeploy(D(Side.White, 'queen', 3, 0));

        expect(state.mana(Side.White)).toBe(30);
        expect(state.mana(Side.Black)).toBe(39);
        expect(events).toHaveLength(2);
        expect(events[0]).toBeInstanceOf(PieceDeployed);
        expect((events[0] as PieceDeployed).definitionId).toBe('queen');
        expect(events[1]).toBeInstanceOf(ManaChanged);
        expect((events[1] as ManaChanged).mana).toBe(30);
    });

    it('BothSidesDeployInAnyOrderDuringOpening', () => {
        const state = deployment();
        state.applyDeploy(D(Side.Black, 'rook', 0, 7));
        state.applyDeploy(D(Side.Black, 'rook', 7, 7));
        state.applyDeploy(D(Side.White, 'rook', 0, 0));
        expect(state.pieces.length).toBe(3);
        expect(state.toMove).toBe(Side.White);
    });

    it.each([
        ['pawn', 0, 2],   // outside White's zone
        ['pawn', 0, 7],   // Black's zone
        ['wyvern', 0, 0], // unknown piece
    ])('InvalidDeploysAreRejected(%s, %i, %i)', (id, x, y) => {
        const state = deployment();
        expect(state.deployError(D(Side.White, id, x, y))).not.toBeNull();
        expect(() => state.applyDeploy(D(Side.White, id, x, y))).toThrow(InvalidOperationError);
        expect(state.mana(Side.White)).toBe(39);
    });

    it('CannotOverspendOrStackOrDeploySecondKing', () => {
        const state = deployment(8, 10);
        state.applyDeploy(D(Side.White, 'king', 4, 0));
        state.applyDeploy(D(Side.White, 'queen', 3, 0));
        expect(state.deployError(D(Side.White, 'rook', 0, 0))).not.toBeNull(); // 1 mana left
        expect(state.deployError(D(Side.White, 'pawn', 3, 0))).not.toBeNull(); // occupied
        expect(state.deployError(D(Side.White, 'king', 0, 0))).not.toBeNull(); // second King
        expect(state.deployError(D(Side.White, 'pawn', 0, 1))).toBeNull();
    });

    it('RecallRefundsMana', () => {
        const state = deployment();
        state.applyDeploy(D(Side.White, 'queen', 3, 0));
        const events = state.recall(Side.White, c(3, 0));

        expect(state.mana(Side.White)).toBe(39);
        expect(state.at(c(3, 0))).toBeNull();
        expect(events[0]).toBeInstanceOf(PieceRecalled);
        expect(() => state.recall(Side.Black, c(3, 0))).toThrow(InvalidOperationError);
    });

    it('ReadyNeedsKingAndOpeningSpend', () => {
        const state = deployment(8, 39, 20);
        expect(state.readyError(Side.White)).not.toBeNull(); // no King
        state.applyDeploy(D(Side.White, 'king', 4, 0));
        state.applyDeploy(D(Side.White, 'queen', 3, 0));
        expect(state.readyError(Side.White)).not.toBeNull(); // spent 9 < 20
        state.applyDeploy(D(Side.White, 'rook', 0, 0));
        state.applyDeploy(D(Side.White, 'rook', 7, 0));
        state.applyDeploy(D(Side.White, 'pawn', 0, 1));
        expect(state.readyError(Side.White)).toBeNull();    // spent 20
    });

    it('ReadyLocksSideAndBothReadyStartsPlay', () => {
        const state = deployment();
        state.applyDeploy(D(Side.White, 'king', 4, 0));
        state.applyDeploy(D(Side.Black, 'king', 4, 7));

        state.ready(Side.White);
        expect(state.phase).toBe(MatchPhase.Deployment);
        expect(state.deployError(D(Side.White, 'pawn', 0, 1))).not.toBeNull();
        expect(() => state.recall(Side.White, c(4, 0))).toThrow(InvalidOperationError);
        expect(state.legalMoves()).toEqual([]);

        const events = state.ready(Side.Black);
        expect(events.some((e) => e instanceof PlayStarted)).toBe(true);
        expect(state.phase).toBe(MatchPhase.Play);
        expect(state.toMove).toBe(Side.White);
        expect(state.legalMoves().length).toBeGreaterThan(0);
        expect(() => state.recall(Side.White, c(4, 0))).toThrow(InvalidOperationError);
    });

    it('MovesAreRejectedDuringDeployment', () => {
        const state = deployment();
        state.applyDeploy(D(Side.White, 'king', 4, 0));
        expect(() => state.applyMove(new Move(c(4, 0), c(4, 1)))).toThrow(InvalidOperationError);
    });

    it('MidMatchDeployUsesTheTurn', () => {
        const state = matchWithMana(10, W('king', 4, 0), B('king', 4, 7));
        state.applyDeploy(D(Side.White, 'rook', 0, 1));

        expect(state.toMove).toBe(Side.Black);
        expect(state.mana(Side.White)).toBe(5);
        expect(state.deployError(D(Side.White, 'pawn', 1, 1))).not.toBeNull(); // not White's turn
        expect(state.deployError(D(Side.Black, 'king', 0, 7))).not.toBeNull(); // no Kings mid-match
        expect(state.deployError(D(Side.Black, 'pawn', 0, 5))).not.toBeNull(); // outside zone
        expect(state.deployError(D(Side.Black, 'pawn', 0, 6))).toBeNull();
    });

    it.each([
        ['knight', 1], // 3 / 2
        ['rook', 2],
        ['pawn', 0],
    ])('CaptureGainsHalfTheCostRoundedDown(%s, %i)', (victim, gain) => {
        const state = match(8, 8, W('king', 0, 0), W('rook', 3, 0), B('king', 7, 7), B(victim, 3, 5));
        const events = state.applyMove(new Move(c(3, 0), c(3, 5)));

        expect(state.mana(Side.White)).toBe(gain);
        expect(events.some((e) => e instanceof ManaChanged && e.side === Side.White)).toBe(gain > 0);
    });

    it('BlockedSideWithManaIsNotADraw', () => {
        // Same position as MatchTests.NoLegalMovesIsADraw, but Black can still afford a pawn.
        const state = matchWithMana(1, W('king', 0, 0), W('pawn', 5, 3), B('pawn', 5, 5));
        state.applyMove(new Move(c(5, 3), c(5, 4)));
        expect(state.result).toBeNull();
    });
});
