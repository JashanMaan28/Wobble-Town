import { Coord } from '../board/coord';
import type { Stadium } from '../board/stadium';
import { ZoneTriggered, type MatchEvent } from '../events/matchEvents';
import type { Piece } from '../pieces/piece';
import type { MatchState } from '../rules/matchState';
import { forward } from '../side';
import { Ability } from './ability';

/**
 * Dark Knight: the two forward knight-jump tiles (2 ahead, 1 to either side) strike any enemy that enters them
 * for 1 damage, a capture if that finishes it. Ignores blocking pieces. Rules: docs/GAME_DESIGN.md section 6.4.
 */
export class ShadowZone extends Ability {
    readonly id = 'shadow_zone';

    static tiles(stadium: Stadium, owner: Piece): Coord[] {
        const f = forward(owner.side);
        return [new Coord(-1, 2 * f), new Coord(1, 2 * f)].map((o) => owner.position.plus(o)).filter((c) => stadium.contains(c));
    }

    override onEnemyEnteredTile(match: MatchState, owner: Piece, enemy: Piece, events: MatchEvent[]): void {
        if (enemy.stone || !ShadowZone.tiles(match.stadium, owner).some((c) => c.equals(enemy.position))) return;
        events.push(new ZoneTriggered(owner.id, enemy.position));
        match.strike(owner, enemy, 1, events);
    }
}
