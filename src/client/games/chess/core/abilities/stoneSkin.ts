import type { Coord } from '../board/coord';
import { PieceStoned, type MatchEvent } from '../events/matchEvents';
import type { Piece } from '../pieces/piece';
import type { MatchState } from '../rules/matchState';
import { Ability } from './ability';

/**
 * Gargoyle: after a plain move (no attack), it turns to stone until its side's next turn starts. Stone pieces can't
 * be attacked or shot (they still block) and ignore damage from abilities. Attacking leaves it vulnerable.
 */
export class StoneSkin extends Ability {
    readonly id = 'stone_skin';

    override onActed(_match: MatchState, piece: Piece, from: Coord, target: Piece | null, events: MatchEvent[]): void {
        if (target !== null || piece.position.equals(from)) return;
        piece.stone = true;
        events.push(new PieceStoned(piece.id, piece.position, true));
    }

    override onTurnStart(_match: MatchState, owner: Piece, events: MatchEvent[]): void {
        if (!owner.stone) return;
        owner.stone = false;
        events.push(new PieceStoned(owner.id, owner.position, false));
    }
}
