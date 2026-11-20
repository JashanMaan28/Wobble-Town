import type { MatchEvent } from '../events/matchEvents';
import type { Piece } from '../pieces/piece';
import type { MatchState } from '../rules/matchState';
import { Ability } from './ability';

/**
 * Skeleton: the first time it is captured, it rises again at full HP on its home tile (where it was deployed), if that
 * tile is free. Rising doesn't trigger enemy zones. The captor keeps the mana; the second death is final.
 */
export class Reassemble extends Ability {
    readonly id = 'reassemble';

    override onCaptured(match: MatchState, piece: Piece, _captor: Piece, events: MatchEvent[]): void {
        if (piece.risen || match.at(piece.home) !== null || !match.stadium.isOpen(piece.home)) return;
        piece.risen = true;
        match.revive(piece, piece.home, events);
    }
}
