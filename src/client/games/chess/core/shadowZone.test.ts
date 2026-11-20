import { describe, expect, it } from 'vitest';
import { ShadowZone } from './abilities';
import { Stadium } from './board/stadium';
import { Deploy } from './commands/deploy';
import { Move } from './commands/move';
import { ManaChanged, PieceCaptured, PieceDamaged, PieceMoved, ZoneTriggered } from './events/matchEvents';
import { MatchState } from './rules/matchState';
import type { Placement } from './rules/placement';
import { Side } from './side';
import { B, c, eventTypes, expectTiles, libraryWith, match, targets, W } from './testData';

/** Dark Knight shadow zone. White DK at (3,2) covers (2,4) and (4,4). */
describe('ShadowZoneTests', () => {
    const lib = libraryWith('{ "id": "golem", "tier": 1, "name": "Golem", "cost": 6, "hp": 2, "moves": [{ "offsets": [[0, 1]], "symmetry": "all", "slide": true }] }');

    const M = (mana: number, ...p: Placement[]): MatchState => MatchState.create(new Stadium(8, 8), lib, p, mana);

    const pass = (s: MatchState): void => { s.applyMove(new Move(c(0, 0), c(0, 1))); }; // White king shuffles

    it('DarkKnightMovesLikeAKnight', () => {
        const knight = targets(match(8, 8, W('knight', 3, 3), W('king', 7, 0), B('king', 7, 7)), 3, 3);
        const dark = targets(match(8, 8, W('dark_knight', 3, 3), W('king', 7, 0), B('king', 7, 7)), 3, 3);
        expectTiles(dark, knight.toArray().map((t) => [t.x, t.y] as const));
    });

    it('EnemyEnteringZoneIsCapturedAndCaptorGainsMana', () => {
        const s = M(0, W('king', 0, 0), W('dark_knight', 3, 2), B('king', 7, 7), B('rook', 2, 7));
        pass(s);
        const events = s.applyMove(new Move(c(2, 7), c(2, 4)));

        expect(events).toHaveLength(4);
        expect(events[0]).toBeInstanceOf(PieceMoved);
        expect(events[1]!.equals(new ZoneTriggered(2, c(2, 4)))).toBe(true);
        expect(events[2]).toBeInstanceOf(PieceCaptured);
        expect(events[3]!.equals(new ManaChanged(Side.White, 2))).toBe(true); // rook 5 / 2
    });

    it('SurvivorIsDamagedAndStaysOnlyEntryFires', () => {
        const s = M(0, W('king', 0, 0), W('dark_knight', 3, 2), B('king', 7, 7), B('golem', 2, 7));
        pass(s);
        const events = s.applyMove(new Move(c(2, 7), c(2, 4)));

        expect(events.some((e) => e instanceof PieceDamaged && e.damage === 1 && e.hpLeft === 1)).toBe(true);
        expect(s.at(c(2, 4))!.hp).toBe(1);
        s.applyMove(new Move(c(0, 1), c(0, 0)));
        s.applyMove(new Move(c(7, 7), c(7, 6))); // golem stays in the zone: no new trigger
        expect(s.at(c(2, 4))!.hp).toBe(1);
    });

    it.each([
        [3, 4], // straight ahead
        [1, 3], // a forward-ish jump that isn't 2 ahead
    ])('TilesOutsideTheZoneDoNothing(%i, %i)', (x, y) => {
        const s = M(0, W('king', 0, 0), W('dark_knight', 3, 2), B('king', 7, 7), B('queen', x, 6));
        pass(s);
        const events = s.applyMove(new Move(c(x, 6), c(x, y)));
        expect(events.some((e) => e instanceof ZoneTriggered)).toBe(false);
    });

    it('ZoneTilesAreTheTwoForwardJumpsAndFlipForBlack', () => {
        const s = M(0, W('king', 0, 0), W('dark_knight', 3, 2), B('king', 7, 7), B('dark_knight', 4, 5));
        expect(ShadowZone.tiles(s.stadium, s.at(c(3, 2))!)).toEqual([c(2, 4), c(4, 4)]);
        expect(ShadowZone.tiles(s.stadium, s.at(c(4, 5))!)).toEqual([c(3, 3), c(5, 3)]);
        const edge = M(0, W('king', 7, 0), W('dark_knight', 0, 6), B('king', 7, 7));
        expect(ShadowZone.tiles(edge.stadium, edge.at(c(0, 6))!)).toEqual([]); // off the far edge
        const side = M(0, W('king', 7, 0), W('dark_knight', 0, 2), B('king', 7, 7));
        expect(ShadowZone.tiles(side.stadium, side.at(c(0, 2))!)).toEqual([c(1, 4)]);
    });

    it('CapturingIntoTheZoneStillTriggers', () => {
        const s = M(0, W('king', 0, 0), W('dark_knight', 3, 2), W('pawn', 2, 4), B('king', 7, 7), B('rook', 2, 7));
        pass(s);
        const events = s.applyMove(new Move(c(2, 7), c(2, 4)));

        // rook takes the pawn, then the zone takes the rook
        expect(eventTypes(events)).toEqual(['PieceMoved', 'PieceCaptured', 'ZoneTriggered', 'PieceCaptured', 'ManaChanged']);
        expect(s.at(c(2, 4))).toBeNull();
    });

    it('DeployingIntoTheZoneTriggers', () => {
        // Black DK at (3,3) covers (2,1) and (4,1), inside White's placement zone.
        const s = M(10, W('king', 0, 0), B('king', 7, 7), B('dark_knight', 3, 3));
        const events = s.applyDeploy(new Deploy(Side.White, 'pawn', c(2, 1)));

        expect(events.some((e) => e instanceof ZoneTriggered)).toBe(true);
        expect(s.at(c(2, 1))).toBeNull();
        expect(s.toMove).toBe(Side.Black);
    });

    it('OverlappingZonesEachFireUntilThePieceIsGone', () => {
        // DKs at (3,2) and (1,2) both cover (2,4).
        const golem = M(0, W('king', 0, 0), W('dark_knight', 3, 2), W('dark_knight', 1, 2), B('king', 7, 7), B('golem', 2, 7));
        pass(golem);
        let events = golem.applyMove(new Move(c(2, 7), c(2, 4)));
        expect(events.filter((e) => e instanceof ZoneTriggered)).toHaveLength(2);
        expect(golem.at(c(2, 4))).toBeNull();

        const rook = M(0, W('king', 0, 0), W('dark_knight', 3, 2), W('dark_knight', 1, 2), B('king', 7, 7), B('rook', 2, 7));
        pass(rook);
        events = rook.applyMove(new Move(c(2, 7), c(2, 4)));
        const zones = events.filter((e) => e instanceof ZoneTriggered) as ZoneTriggered[];
        expect(zones).toHaveLength(1);
        expect(zones[0]!.ownerId).toBe(2); // lower id first
    });

    it('KingEnteringTheZoneLosesTheMatch', () => {
        const s = M(0, W('king', 0, 0), W('dark_knight', 3, 2), B('king', 2, 5));
        pass(s);
        s.applyMove(new Move(c(2, 5), c(2, 4)));
        expect(s.result!.winner).toBe(Side.White);
    });
});
