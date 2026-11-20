import type { Coord } from '../board/coord';

/** A move. `promotion` is the piece id a promoting pawn becomes (only on a promoting move; see MatchState.movesFor). */
export class Move {
    constructor(readonly from: Coord, readonly to: Coord, readonly promotion: string | null = null) {}

    /** C# `move with { Promotion = id }`. */
    withPromotion(promotion: string | null): Move {
        return new Move(this.from, this.to, promotion);
    }

    equals(other: Move | null | undefined): boolean {
        return other != null && other.from.equals(this.from) && other.to.equals(this.to) && other.promotion === this.promotion;
    }

    toString(): string {
        return `${this.from}->${this.to}${this.promotion === null ? '' : `=${this.promotion}`}`;
    }
}
