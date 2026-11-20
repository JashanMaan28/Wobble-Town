import type { Coord } from '../board/coord';
import type { Side } from '../side';

/** A piece put straight onto the board by MatchState.createPlaced (no deployment, no mana). */
export class Placement {
    constructor(readonly pieceId: string, readonly side: Side, readonly at: Coord) {}
}
