import type { MatchEvent } from '../events/matchEvents';
import type { Piece } from '../pieces/piece';
import type { MatchState } from '../rules/matchState';
import { Ability } from './ability';

/** Wraith: each time it is damaged or captured, its own side gains 1 mana. */
export class SoulTithe extends Ability {
    static readonly mana = 1;

    readonly id = 'soul_tithe';

    override onDamaged(match: MatchState, piece: Piece, _attacker: Piece, _damage: number, events: MatchEvent[]): void {
        match.gainMana(piece.side, SoulTithe.mana, events);
    }

    override onCaptured(match: MatchState, piece: Piece, _captor: Piece, events: MatchEvent[]): void {
        match.gainMana(piece.side, SoulTithe.mana, events);
    }
}
