import { Coord } from '../board/coord';
import { RangedAttack, type MatchEvent } from '../events/matchEvents';
import type { Piece } from '../pieces/piece';
import type { MatchState } from '../rules/matchState';
import { Ability } from './ability';

/**
 * Archer: after it steps along a line (orthogonal or diagonal), it looses an arrow in that direction at the first
 * piece within ArrowVolley.range tiles, if that piece is an enemy: 1 damage, a capture if that finishes it. Pieces
 * and obstacles block the arrow; voids don't. Doesn't fire after a shot or an attack that didn't move it.
 */
export class ArrowVolley extends Ability {
    static readonly range = 3;

    readonly id = 'volley';

    override onActed(match: MatchState, piece: Piece, from: Coord, _target: Piece | null, events: MatchEvent[]): void {
        const dx = piece.position.x - from.x, dy = piece.position.y - from.y;
        if ((dx === 0 && dy === 0) || (dx !== 0 && dy !== 0 && Math.abs(dx) !== Math.abs(dy))) return;
        const dir = new Coord(Math.sign(dx), Math.sign(dy));
        for (let i = 1; i <= ArrowVolley.range; i++) {
            const at = piece.position.plus(dir.times(i));
            if (!match.stadium.inBounds(at) || match.stadium.obstacles.has(at)) return;
            if (match.stadium.voids.has(at)) continue;
            const hit = match.at(at);
            if (!hit) continue;
            if (hit.side === piece.side || hit.stone) return; // stone blocks the arrow
            events.push(new RangedAttack(piece.id, piece.position, at));
            match.strike(piece, hit, 1, events);
            return;
        }
    }
}
