import type { Coord } from '../board/coord';
import type { Side } from '../side';
import type { PieceDefinition } from './pieceDefinition';

/**
 * A piece instance in a match. Only MatchState (and abilities, through it) should change it; the fields are
 * writable because TypeScript has no `internal`.
 */
export class Piece {
    /** Changes only on promotion. */
    definition: PieceDefinition;
    position: Coord;
    hasMoved = false;

    /** Remaining hitpoints; the piece is captured when an attack would take it to 0. */
    hp: number;

    /** Extra max HP from Heartwood perks; kept through promotion, lost when the piece dies. */
    hpBonus = 0;

    /** Gargoyle's stone skin: can't be attacked, shot or damaged. Set and cleared by its ability. */
    stone = false;

    /** Where the piece entered the match (deploy or placement tile); the Skeleton rises here. */
    home: Coord;

    /** Skeleton: it has already risen once. */
    risen = false;

    constructor(readonly id: number, definition: PieceDefinition, readonly side: Side, position: Coord) {
        this.definition = definition;
        this.position = position;
        this.home = position;
        this.hp = definition.hp;
    }

    get maxHp(): number {
        return this.definition.hp + this.hpBonus;
    }
}
