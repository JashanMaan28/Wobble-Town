import { Coord } from '../board/coord';
import { BreathAttack, type MatchEvent } from '../events/matchEvents';
import type { Piece } from '../pieces/piece';
import type { MatchState } from '../rules/matchState';
import { Ability } from './ability';

/**
 * Dragon: after it moves along a line (orthogonal or diagonal step, capture included; not a leap), it breathes fire
 * over the next FireBreath.range tiles in that direction: 1 damage to every enemy there. Fire passes over pieces
 * and voids and stops at obstacles and the stadium edge. Friends and stone pieces are unharmed.
 */
export class FireBreath extends Ability {
    static readonly range = 3;

    readonly id = 'fire_breath';

    override onActed(match: MatchState, piece: Piece, from: Coord, _target: Piece | null, events: MatchEvent[]): void {
        const dx = piece.position.x - from.x, dy = piece.position.y - from.y;
        if ((dx === 0 && dy === 0) || (dx !== 0 && dy !== 0 && Math.abs(dx) !== Math.abs(dy))) return;
        const dir = new Coord(Math.sign(dx), Math.sign(dy));

        const tiles: Coord[] = [];
        for (let i = 1; i <= FireBreath.range; i++) {
            const at = piece.position.plus(dir.times(i));
            if (!match.stadium.inBounds(at) || match.stadium.obstacles.has(at)) break;
            tiles.push(at);
        }
        if (tiles.length === 0) return;
        events.push(new BreathAttack(piece.id, piece.position, tiles));
        for (const at of tiles) {
            if (match.result !== null) return;
            const hit = match.at(at);
            if (hit && hit.side !== piece.side) match.strike(piece, hit, 1, events);
        }
    }
}
