import { describe, expect, it } from 'vitest';
import { Stadium } from './board/stadium';
import { Move } from './commands/move';
import { InvalidDataError } from './errors';
import { PieceCaptured, PieceDamaged } from './events/matchEvents';
import { PieceLibrary } from './pieces/pieceLibrary';
import { MatchState } from './rules/matchState';
import type { Placement } from './rules/placement';
import { Side } from './side';
import { B, c, Library, libraryWith, W } from './testData';

describe('DamageTests', () => {
    // Test-only pieces: a 2 HP rook-mover and a rook-mover that hits for 2.
    const lib = libraryWith(
        '{ "id": "golem", "tier": 1, "name": "Golem", "cost": 6, "hp": 2, "moves": [{ "offsets": [[0, 1]], "symmetry": "all", "slide": true }] }',
        '{ "id": "ram", "tier": 1, "name": "Ram", "cost": 6, "moves": [{ "offsets": [[0, 1]], "symmetry": "all", "slide": true, "damage": 2 }] }');

    const M = (...p: Placement[]): MatchState => MatchState.create(new Stadium(8, 8), lib, p);

    it('ClassicPiecesHaveTheirDesignedHp', () =>
        expect(Object.fromEntries(['pawn', 'knight', 'rook', 'king', 'bishop', 'queen'].map((id) => [id, Library.get(id).hp])))
            .toEqual({ pawn: 1, knight: 1, rook: 1, king: 1, bishop: 1, queen: 3 }));

    it('SurvivingTargetTakesDamageAndAttackerStaysPut', () => {
        const state = M(W('king', 0, 0), W('rook', 3, 0), B('king', 7, 7), B('golem', 3, 5));
        const events = state.applyMove(new Move(c(3, 0), c(3, 5)));

        expect(events).toHaveLength(1);
        const hit = events[0] as PieceDamaged;
        expect(hit).toBeInstanceOf(PieceDamaged);
        expect([hit.damage, hit.hpLeft]).toEqual([1, 1]);
        expect(state.at(c(3, 0))!.definition.id).toBe('rook');
        expect(state.at(c(3, 5))!.hp).toBe(1);
        expect(state.toMove).toBe(Side.Black);
        expect(state.mana(Side.White)).toBe(0); // no mana for damage, only for captures
    });

    it('SecondHitCapturesAndAttackerMovesIn', () => {
        const state = M(W('king', 0, 0), W('rook', 3, 0), B('king', 7, 7), B('golem', 3, 5));
        state.applyMove(new Move(c(3, 0), c(3, 5)));
        state.applyMove(new Move(c(7, 7), c(7, 6)));
        const events = state.applyMove(new Move(c(3, 0), c(3, 5)));

        expect(events.some((e) => e instanceof PieceCaptured)).toBe(true);
        expect(state.at(c(3, 5))!.definition.id).toBe('rook');
        expect(state.mana(Side.White)).toBe(3); // golem 6 / 2
    });

    it('DamageFieldCanFinishInOneHit', () => {
        const state = M(W('king', 0, 0), W('ram', 3, 0), B('king', 7, 7), B('golem', 3, 5));
        const events = state.applyMove(new Move(c(3, 0), c(3, 5)));
        expect(events.some((e) => e instanceof PieceCaptured)).toBe(true);
    });

    it.each([
        '{ "id": "x", "tier": 1, "name": "X", "hp": 0, "moves": [{ "offsets": [[0, 1]] }] }',
        '{ "id": "x", "tier": 1, "name": "X", "hp": 4, "moves": [{ "offsets": [[0, 1]] }] }',
        '{ "id": "x", "tier": 1, "name": "X", "moves": [{ "offsets": [[0, 1]], "damage": 0 }] }',
    ])('InvalidHpOrDamageIsRejected %#', (json) =>
        expect(() => PieceLibrary.parse(json)).toThrow(InvalidDataError));
});
