import type { Coord } from '../board/coord';
import type { Side } from '../side';

/** Spend mana to place a piece in the side's placement zone. Side is explicit because opening deployment is simultaneous. */
export class Deploy {
    constructor(readonly side: Side, readonly pieceId: string, readonly at: Coord) {}

    equals(other: Deploy | null | undefined): boolean {
        return other != null && other.side === this.side && other.pieceId === this.pieceId && other.at.equals(this.at);
    }
}
