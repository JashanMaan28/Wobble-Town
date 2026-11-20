import type { Coord } from '../board/coord';
import { KeyNotFoundError } from '../errors';
import type { MatchEvent } from '../events/matchEvents';
import type { Piece } from '../pieces/piece';
import type { MatchState } from '../rules/matchState';

const registry = new Map<string, Ability>();

/**
 * Behaviour data can't express, keyed by id from a piece's `abilities` list. Stateless: one shared instance per
 * id; per-piece state lives on Piece. The built-in abilities are registered by `abilities/index.ts`, which the
 * piece library and the match import.
 */
export abstract class Ability {
    /** Adds an ability so piece JSON can use it (built-ins and tests). */
    static register(ability: Ability): void {
        registry.set(ability.id, ability);
    }

    abstract readonly id: string;

    static exists(id: string): boolean {
        return registry.has(id);
    }

    static get(id: string): Ability {
        const a = registry.get(id);
        if (!a) throw new KeyNotFoundError(`Unknown ability '${id}'.`);
        return a;
    }

    /**
     * The start of the owner's side's turn (also the very first turn of play), for each of its pieces in id order.
     * Fires before any action that turn; effects that change the board count as progress for the draw rules.
     */
    onTurnStart(_match: MatchState, _owner: Piece, _events: MatchEvent[]): void {}

    /**
     * `piece` just finished its own move or attack (not a deploy): after its capture, damage, promotion and perk,
     * before enemy enter-tile triggers. `from` is where it started (equal to its position for ranged and
     * non-finishing attacks); `target` is the piece it attacked, if any (it may already be captured). Only fires
     * while the piece is alive and the match is on.
     */
    onActed(_match: MatchState, _piece: Piece, _from: Coord, _target: Piece | null, _events: MatchEvent[]): void {}

    /**
     * `piece` just took `damage` from `attacker` and survived (any source: attacks, shots, other abilities). Fires
     * inside MatchState.strike, before the rest of the attacker's action resolves; only while the match is on.
     * Damage dealt here can chain into further triggers.
     */
    onDamaged(_match: MatchState, _piece: Piece, _attacker: Piece, _damage: number, _events: MatchEvent[]): void {}

    /**
     * `piece` was just captured by `captor` (any source) and is already off the board; `piece.position` is the
     * tile it fell on (the captor may now stand there). Fires after the mana payout, only if the match is still on
     * (capturing a King ends it first). The captor may already be gone.
     */
    onCaptured(_match: MatchState, _piece: Piece, _captor: Piece, _events: MatchEvent[]): void {}

    /** An enemy just moved or was deployed (during play) onto `enemy.position`. */
    onEnemyEnteredTile(_match: MatchState, _owner: Piece, _enemy: Piece, _events: MatchEvent[]): void {}
}
