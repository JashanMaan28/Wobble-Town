import { describe, expect, it } from 'vitest';
import { ShadowZone } from './abilities';
import { Stadium } from './board/stadium';
import { Deploy } from './commands/deploy';
import { ArgumentError } from './errors';
import { MatchState } from './rules/matchState';
import type { Placement } from './rules/placement';
import { Side } from './side';
import { B, c, hasTile, Library, targets, W } from './testData';

describe('StadiumTests', () => {
    const holed = new Stadium(8, 8, [c(3, 3), c(4, 3), c(2, 1)]);
    const M = (...p: Placement[]): MatchState => MatchState.create(holed, Library, p, 10);

    it('VoidsAreNotPartOfTheStadium', () => {
        expect(holed.contains(c(3, 3))).toBe(false);
        expect(holed.contains(c(5, 3))).toBe(true);
        expect(() => new Stadium(8, 8, [c(8, 0)])).toThrow(ArgumentError);
    });

    it('SlidesPassOverVoidsButNeverLandInThem', () => {
        const t = targets(M(W('king', 0, 0), W('rook', 0, 3), B('king', 7, 7)), 0, 3);
        expect(hasTile(t, 2, 3)).toBe(true);
        expect(hasTile(t, 3, 3)).toBe(false);
        expect(hasTile(t, 4, 3)).toBe(false);
        expect(hasTile(t, 5, 3)).toBe(true); // across the 2-wide gap
        expect(hasTile(t, 7, 3)).toBe(true);
    });

    it('ShortMovesCannotReachAcrossAVoid', () => {
        // King at (2,3) steps 1: (3,3) is a void, so nothing beyond it is reachable that way.
        const t = targets(M(W('king', 2, 3), B('king', 7, 7)), 2, 3);
        expect(hasTile(t, 3, 3)).toBe(false);
        expect(hasTile(t, 4, 3)).toBe(false);
    });

    it('SlidesCaptureAcrossAVoid', () => {
        const s = M(W('king', 0, 0), W('rook', 0, 3), B('king', 7, 7), B('pawn', 6, 3));
        expect(hasTile(targets(s, 0, 3), 6, 3)).toBe(true);
        expect(hasTile(targets(s, 0, 3), 7, 3)).toBe(false); // still blocked by the piece it can capture
    });

    it('LeapsJumpOverVoidsButNeverLandInThem', () => {
        const t = targets(M(W('king', 0, 0), W('knight', 2, 2), B('king', 7, 7)), 2, 2);
        expect(hasTile(t, 3, 4)).toBe(true);        // jumps past the (3,3) void
        expect(hasTile(t, 4, 3)).toBe(false);       // void landing
    });

    it('CannotDeployIntoAVoid', () => {
        const s = M(W('king', 0, 0), B('king', 7, 7));
        expect(s.deployError(new Deploy(Side.White, 'pawn', c(2, 1)))).not.toBeNull();
        expect(hasTile(holed.zone(Side.White), 2, 1)).toBe(false);
    });

    it('ShadowZoneSkipsVoidTiles', () => {
        const s = M(W('king', 0, 0), W('dark_knight', 3, 1), B('king', 7, 7)); // zone would be (2,3) and (4,3)
        expect(ShadowZone.tiles(s.stadium, s.at(c(3, 1))!)).toEqual([c(2, 3)]);
    });
});

describe('ObstacleTests', () => {
    // Boulders at (3,3) and (2,1).
    const rocky = new Stadium(8, 8, null, [c(3, 3), c(2, 1)]);
    const M = (...p: Placement[]): MatchState => MatchState.create(rocky, Library, p, 10);

    it('BoulderTileExistsButIsNotOpen', () => {
        expect(rocky.contains(c(3, 3))).toBe(true);
        expect(rocky.isOpen(c(3, 3))).toBe(false);
        expect(() => new Stadium(8, 8, [c(1, 1)], [c(1, 1)])).toThrow(ArgumentError);
    });

    it('SlidesStopBeforeBoulders', () => {
        const t = targets(M(W('king', 0, 0), W('rook', 0, 3), B('king', 7, 7)), 0, 3);
        expect(hasTile(t, 2, 3)).toBe(true);
        expect(hasTile(t, 3, 3)).toBe(false);
        expect(hasTile(t, 4, 3)).toBe(false);
    });

    it('LeapsPassOverButNeverLandOnBoulders', () => {
        // Knight at (3,2) sits between boulders (3,3) and (2,1); its jumps over them still land.
        const t = targets(M(W('king', 0, 0), W('knight', 3, 2), B('king', 7, 7)), 3, 2);
        expect(hasTile(t, 2, 4)).toBe(true);
        expect(hasTile(t, 1, 1)).toBe(true);
        const onBoulder = targets(M(W('king', 0, 0), W('knight', 1, 2), B('king', 7, 7)), 1, 2);
        expect(hasTile(onBoulder, 3, 3)).toBe(false); // (1,2)+(2,1) is a boulder
    });

    it('CannotDeployOrPlaceOnABoulder', () => {
        const s = M(W('king', 0, 0), B('king', 7, 7));
        expect(s.deployError(new Deploy(Side.White, 'pawn', c(2, 1)))).not.toBeNull();
        expect(() => M(W('king', 2, 1), B('king', 7, 7))).toThrow(ArgumentError);
    });
});
