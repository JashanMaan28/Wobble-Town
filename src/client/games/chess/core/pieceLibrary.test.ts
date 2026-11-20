import { describe, expect, it } from 'vitest';
import { InvalidDataError, JsonError } from './errors';
import { PieceLibrary } from './pieces/pieceLibrary';
import { Library } from './testData';

describe('PieceLibraryTests', () => {
    it('LoadsAllPieces', () =>
        expect(Library.all.map((d) => d.id).sort()).toEqual(['acolyte', 'archer', 'bishop', 'dark_knight', 'dragon', 'executioner', 'gargoyle', 'iron_beast', 'king', 'knight', 'pawn', 'queen', 'rook', 'shieldbearer', 'skeleton', 'warden', 'wraith']));

    it('OnlyTheKingIsRoyal', () => {
        const royal = Library.all.filter((d) => d.royal);
        expect(royal).toHaveLength(1);
        expect(royal[0]!.id).toBe('king');
    });

    it.each([
        '{ "tier": 1, "name": "X", "moves": [{ "offsets": [[0,1]] }] }',                                   // no id
        '{ "id": "x", "tier": 1, "name": "X", "moves": [] }',                                              // no moves
        '{ "id": "x", "tier": 1, "name": "X", "moves": [{ "offsets": [[0,0]] }] }',                        // zero offset
        '{ "id": "x", "tier": 1, "name": "X", "moves": [{ "offsets": [[1]] }] }',                          // bad offset
        '{ "id": "x", "tier": 1, "name": "X", "moves": [{ "offsets": [[0,1]], "slide": true, "range": 2 }] }',
        '{ "id": "x", "tier": 1, "name": "X", "moves": [{ "offsets": [[0,1]], "range": 0 }] }',
    ])('RejectsInvalidPieces %#', (json) => expect(() => PieceLibrary.parse(json)).toThrow(InvalidDataError));

    it.each([
        '',                // missing
        ' "tier": 0,',
        ' "tier": 5,',
    ])('RejectsMissingOrOutOfRangeTier %#', (tier) =>
        expect(() => PieceLibrary.parse('{ "id": "x", "name": "X",' + tier + ' "moves": [{ "offsets": [[0,1]] }] }')).toThrow(InvalidDataError));

    it('ShippedPiecesHaveTheDesignedTiers', () =>
        expect(Object.fromEntries(Library.all.map((d) => [d.id, d.tier]))).toEqual({
            pawn: 1, shieldbearer: 1, skeleton: 1, warden: 2, executioner: 3, dragon: 4, iron_beast: 2, archer: 2, acolyte: 2,
            gargoyle: 3, wraith: 3, knight: 2, bishop: 2, rook: 2, dark_knight: 3, queen: 4, king: 4,
        }));

    it('RejectsUnknownAbility', () =>
        expect(() => PieceLibrary.parse('{ "id": "x", "tier": 1, "name": "X", "moves": [{ "offsets": [[0,1]] }], "abilities": ["nope"] }'))
            .toThrow(InvalidDataError));

    it('RejectsUnknownFields', () =>
        expect(() => PieceLibrary.parse('{ "id": "x", "tier": 1, "name": "X", "moves": [{ "offsets": [[0,1]], "slid": true }] }'))
            .toThrow(JsonError));

    it('RejectsDuplicateIds', () => {
        const json = '{ "id": "x", "tier": 1, "name": "X", "moves": [{ "offsets": [[0,1]] }] }';
        expect(() => PieceLibrary.fromJson([json, json])).toThrow(InvalidDataError);
    });

    // Not in the C# tests: the object path used by static JSON imports checks the same way.
    it('FromObjectsMatchesFromJson', () => {
        const objs = Library.all.map((d) => ({ id: d.id, name: d.name, tier: d.tier, moves: [{ offsets: [[0, 1]] }] }));
        expect(PieceLibrary.fromObjects(objs).all.map((d) => d.id)).toEqual(Library.all.map((d) => d.id));
        expect(() => PieceLibrary.fromObjects([{ id: 'x', tier: 1, name: 'X', moves: [{ offsets: [[0, 1]], slid: true }] }])).toThrow(JsonError);
    });
});
