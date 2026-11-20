import { expect } from 'vitest';
import { Coord } from './board/coord';
import { CoordSet } from './board/coordCollections';
import { Stadium } from './board/stadium';
import { PIECE_JSON } from './data';
import type { MatchEvent } from './events/matchEvents';
import { PieceLibrary } from './pieces/pieceLibrary';
import { MatchSetup } from './rules/matchSetup';
import { MatchState } from './rules/matchState';
import { Placement } from './rules/placement';
import { Side } from './side';

// Shared helpers for the tests ported from CAG's tests/Core.Tests (TestData.cs).

export const Library = PieceLibrary.fromJson(PIECE_JSON);

/** The shipped pieces plus test-only ones. */
export function libraryWith(...extra: string[]): PieceLibrary {
    return PieceLibrary.fromJson([...PIECE_JSON, ...extra]);
}

export function c(x: number, y: number): Coord {
    return new Coord(x, y);
}

export function match(width: number, height: number, ...placements: Placement[]): MatchState {
    return MatchState.create(new Stadium(width, height), Library, placements);
}

/** Classic 8x8 start position, placed directly (skips deployment). */
export function classic(): MatchState {
    return MatchState.create(new Stadium(8, 8), Library, classicPlacements());
}

export function classicPlacements(): Placement[] {
    const backRank = ['rook', 'knight', 'bishop', 'queen', 'king', 'bishop', 'knight', 'rook'];
    const out: Placement[] = [];
    for (let x = 0; x < 8; x++) {
        out.push(W(backRank[x]!, x, 0));
        out.push(W('pawn', x, 1));
        out.push(B('pawn', x, 6));
        out.push(B(backRank[x]!, x, 7));
    }
    return out;
}

/** Fresh match in opening deployment. */
export function deployment(size = 8, mana = 39, openingSpend = 0): MatchState {
    return MatchState.create(new MatchSetup(new Stadium(size, size), mana, openingSpend), Library);
}

/** Placed directly into play with the given mana each. */
export function matchWithMana(mana: number, ...placements: Placement[]): MatchState {
    return MatchState.create(new Stadium(8, 8), Library, placements, mana);
}

export function W(id: string, x: number, y: number): Placement {
    return new Placement(id, Side.White, new Coord(x, y));
}

export function B(id: string, x: number, y: number): Placement {
    return new Placement(id, Side.Black, new Coord(x, y));
}

export function targets(state: MatchState, x: number, y: number): CoordSet {
    return new CoordSet(state.movesFor(state.at(new Coord(x, y))!).map((m) => m.to));
}

/** Set equality on tiles, like Assert.Equal on two HashSet<Coord>. */
export function expectTiles(actual: Iterable<Coord>, expected: readonly (readonly [number, number])[]): void {
    const key = (x: number, y: number): string => `${x},${y}`;
    const a = [...new Set([...actual].map((t) => key(t.x, t.y)))].sort();
    const e = [...new Set(expected.map(([x, y]) => key(x, y)))].sort();
    expect(a).toEqual(e);
}

export function hasTile(set: Iterable<Coord>, x: number, y: number): boolean {
    for (const t of set) if (t.x === x && t.y === y) return true;
    return false;
}

/** The event class names, in order. */
export function eventTypes(events: readonly MatchEvent[]): string[] {
    return events.map((e) => e.type);
}

/** Assert.Contains(event, events) with record equality. */
export function containsEvent(events: readonly MatchEvent[], expected: MatchEvent): boolean {
    return events.some((e) => e.equals(expected));
}
