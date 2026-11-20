import { Coord } from '../board/coord';
import { PieceHealed, type MatchEvent } from '../events/matchEvents';
import type { Piece } from '../pieces/piece';
import type { MatchState } from '../rules/matchState';
import { Ability } from './ability';

/** Acolyte: at the start of its side's turn, heals every wounded friendly piece next to it (8 tiles) by 1. */
export class Mend extends Ability {
    readonly id = 'mend';

    override onTurnStart(match: MatchState, owner: Piece, events: MatchEvent[]): void {
        for (let dy = -1; dy <= 1; dy++)
            for (let dx = -1; dx <= 1; dx++) {
                if (dx === 0 && dy === 0) continue;
                const ally = match.at(owner.position.plus(new Coord(dx, dy)));
                if (!ally) continue;
                if (ally.side !== owner.side || ally.hp >= ally.maxHp) continue;
                ally.hp++;
                events.push(new PieceHealed(ally.id, ally.position, ally.hp));
            }
    }
}
