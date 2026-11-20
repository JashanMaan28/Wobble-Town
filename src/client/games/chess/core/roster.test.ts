import { describe, expect, it } from 'vitest';
import { Stadium } from './board/stadium';
import { Move } from './commands/move';
import { InvalidDataError } from './errors';
import { PieceHealed, PieceStoned, ZoneTriggered } from './events/matchEvents';
import { PieceLibrary } from './pieces/pieceLibrary';
import { MatchState } from './rules/matchState';
import type { Placement } from './rules/placement';
import { Side } from './side';
import { B, c, expectTiles, hasTile, Library, match, targets, W } from './testData';

describe('AcolyteTests', () => {
    const M = (...p: Placement[]): MatchState => match(8, 8, W('king', 0, 0), B('king', 7, 7), ...p);

    it('GlidesUpToTwoDiagonally', () => {
        const t = targets(M(W('acolyte', 3, 3)), 3, 3);
        expectTiles(t, [[2, 2], [1, 1], [4, 4], [5, 5], [2, 4], [1, 5], [4, 2], [5, 1]]);
    });

    it('HealsWoundedAdjacentAlliesAtTheStartOfItsTurn', () => {
        const s = M(W('acolyte', 3, 3), W('acolyte', 4, 4), W('acolyte', 6, 3), B('acolyte', 2, 2));
        s.at(c(4, 4))!.hp = 1; s.at(c(6, 3))!.hp = 1; s.at(c(2, 2))!.hp = 1;
        s.applyMove(new Move(c(0, 0), c(0, 1)));                 // Black's turn: Black acolyte has no wounded ally
        expect(s.at(c(4, 4))!.hp).toBe(1);
        const events = s.applyMove(new Move(c(7, 7), c(7, 6)));  // White's turn starts
        expect(s.at(c(4, 4))!.hp).toBe(2);                       // adjacent ally: healed
        expect(s.at(c(6, 3))!.hp).toBe(1);                       // two tiles away: not
        expect(s.at(c(2, 2))!.hp).toBe(1);                       // adjacent enemy: not
        expect(events.filter((e) => e instanceof PieceHealed)).toHaveLength(1); // (3,3) is full HP, (4,4) heals it not
    });
});

describe('GargoyleTests', () => {
    const M = (...p: Placement[]): MatchState => match(8, 8, W('king', 0, 0), B('king', 7, 7), ...p);

    it('StepsStraightOrLeapsTwoDiagonally', () => {
        const t = targets(M(W('gargoyle', 3, 3), W('pawn', 4, 4)), 3, 3);
        expectTiles(t, [[3, 4], [3, 2], [2, 3], [4, 3], [1, 1], [5, 5], [1, 5], [5, 1]]);
    });

    it('PlainMoveTurnsItToStoneUntilItsNextTurn', () => {
        const s = M(W('gargoyle', 3, 2), B('rook', 3, 7));
        let events = s.applyMove(new Move(c(3, 2), c(3, 3)));
        expect(events.some((e) => e instanceof PieceStoned && e.stone)).toBe(true);
        expect(s.at(c(3, 3))!.stone).toBe(true);
        expect(hasTile(targets(s, 3, 7), 3, 3)).toBe(false);  // rook can't attack it...
        expect(hasTile(targets(s, 3, 7), 3, 2)).toBe(false);  // ...and it still blocks the file
        events = s.applyMove(new Move(c(7, 7), c(7, 6)));
        expect(events.some((e) => e instanceof PieceStoned && !e.stone)).toBe(true);
        expect(s.at(c(3, 3))!.stone).toBe(false);
    });

    it('AttackingLeavesItVulnerable', () => {
        const s = M(W('gargoyle', 3, 3), B('rook', 3, 4));
        s.applyMove(new Move(c(3, 3), c(3, 4)));
        expect(s.at(c(3, 4))!.stone).toBe(false);
    });

    it('StoneBlocksArrowsAndShadowZones', () => {
        const s = M(W('gargoyle', 3, 2), B('archer', 3, 6), B('dark_knight', 2, 5));
        const events = s.applyMove(new Move(c(3, 2), c(3, 3)));       // lands in the dark knight's zone (2±1, 5-2)
        expect(s.at(c(3, 3))!.hp).toBe(2);
        expect(events.some((e) => e instanceof ZoneTriggered)).toBe(false);
        expect(hasTile(targets(s, 3, 6), 3, 3)).toBe(false);  // archer can't shoot it
    });

    it('ShufflingTheGargoyleStillDrawsByRepetition', () => {
        const s = M(W('gargoyle', 3, 3));
        const moves = [[[3, 3], [3, 4]], [[7, 7], [7, 6]], [[3, 4], [3, 3]], [[7, 6], [7, 7]]] as const;
        for (let i = 0; i < 12 && s.result === null; i++) {
            const [[fx, fy], [tx, ty]] = moves[i % 4]!;
            s.applyMove(new Move(c(fx, fy), c(tx, ty)));
        }
        expect(s.result?.reason).toBe('repetition');
    });
});

describe('WraithTests', () => {
    const M = (...p: Placement[]): MatchState => match(8, 8, W('king', 0, 7), B('king', 7, 0), ...p);

    it('DriftsThroughPiecesButNotObstaclesAndCannotLandOnFriends', () => {
        const s = M(W('wraith', 0, 0), W('pawn', 1, 1), B('pawn', 3, 3));
        const t = targets(s, 0, 0);
        expect(hasTile(t, 1, 1)).toBe(false);                  // friend: pass, don't land
        expect(hasTile(t, 2, 2)).toBe(true);
        expect(hasTile(t, 3, 3)).toBe(true);                   // enemy: attackable, and reachable since it's the only piece phased through

        const blocked = M(W('wraith', 0, 0), W('pawn', 1, 1), B('pawn', 2, 2));
        expect(hasTile(targets(blocked, 0, 0), 3, 3)).toBe(false); // can only phase through one piece per move

        const walled = MatchState.create(new Stadium(8, 8, null, [c(2, 2)]), Library,
            [W('king', 0, 7), B('king', 7, 0), W('wraith', 0, 0)]);
        expectTiles(targets(walled, 0, 0), [[1, 1]]);
    });

    it('BeingStruckAndSlainPaysItsOwner', () => {
        const s = M(B('wraith', 3, 5), W('rook', 3, 0));
        s.applyMove(new Move(c(3, 0), c(3, 5)));                    // 1 damage: wraith survives
        expect(s.mana(Side.Black)).toBe(1);
        s.applyMove(new Move(c(7, 0), c(7, 1)));
        s.applyMove(new Move(c(3, 0), c(3, 5)));                    // captured
        expect(s.mana(Side.Black)).toBe(2);
        expect(s.mana(Side.White)).toBe(2);                        // captor still gets half of 5
    });

    it('PhaseCannotBeRanged', () =>
        expect(() => PieceLibrary.fromJson(['{ "id": "x", "name": "X", "tier": 1, "moves": [{ "offsets": [[0, 1]], "mode": "ranged", "phase": true }] }']))
            .toThrow(InvalidDataError));
});
