import type { Coord } from '../board/coord';
import type { Perk } from '../board/perk';
import type { MatchResult } from '../rules/matchResult';
import type { Side } from '../side';

/**
 * What happened as a result of a command, in order. The client plays these back as visuals. Each event is a class
 * (match with `instanceof`, as C# matched on the record type) and also carries `type`, its class name, for a
 * `switch`. `equals` compares field by field, like C# record equality.
 */
export abstract class MatchEvent {
    abstract readonly type: MatchEventType;

    equals(other: MatchEvent | null | undefined): boolean {
        return other != null && valuesEqual(this, other);
    }
}

export class PieceMoved extends MatchEvent {
    readonly type = 'PieceMoved';
    constructor(readonly pieceId: number, readonly from: Coord, readonly to: Coord) { super(); }
}

export class PieceCaptured extends MatchEvent {
    readonly type = 'PieceCaptured';
    constructor(readonly pieceId: number, readonly at: Coord, readonly capturedById: number) { super(); }
}

/** An attack that didn't finish the target: the attacker stays where it is. */
export class PieceDamaged extends MatchEvent {
    readonly type = 'PieceDamaged';
    constructor(readonly pieceId: number, readonly at: Coord, readonly attackerId: number, readonly damage: number, readonly hpLeft: number) { super(); }
}

/** A triggered zone fired on the tile; the strike (PieceDamaged or PieceCaptured) follows. */
export class ZoneTriggered extends MatchEvent {
    readonly type = 'ZoneTriggered';
    constructor(readonly ownerId: number, readonly at: Coord) { super(); }
}

/** A perk was taken and removed from the tile; its effect (ManaChanged / PieceHealed) follows. */
export class PerkTaken extends MatchEvent {
    readonly type = 'PerkTaken';
    constructor(readonly at: Coord, readonly perk: Perk, readonly pieceId: number) { super(); }
}

/** A pawn reached the far end and became `definitionId` (same piece id, full HP of the new type). */
export class PiecePromoted extends MatchEvent {
    readonly type = 'PiecePromoted';
    constructor(readonly pieceId: number, readonly at: Coord, readonly definitionId: string) { super(); }
}

/** A ranged shot at the piece on `at`; its PieceDamaged / PieceCaptured follows. The shooter never moves. */
export class RangedAttack extends MatchEvent {
    readonly type = 'RangedAttack';
    constructor(readonly attackerId: number, readonly from: Coord, readonly at: Coord) { super(); }
}

/** Gargoyle's stone skin turned on (after a plain move) or off (at its side's next turn). */
export class PieceStoned extends MatchEvent {
    readonly type = 'PieceStoned';
    constructor(readonly pieceId: number, readonly at: Coord, readonly stone: boolean) { super(); }
}

/** A pull (Warden's chain): `pieceId` was dragged from `from` to `to`. */
export class PiecePulled extends MatchEvent {
    readonly type = 'PiecePulled';
    constructor(readonly pieceId: number, readonly from: Coord, readonly to: Coord, readonly pullerId: number) { super(); }
}

/** A Skeleton rose again on its home tile (same piece id, full HP). */
export class PieceRose extends MatchEvent {
    readonly type = 'PieceRose';
    constructor(readonly pieceId: number, readonly definitionId: string, readonly side: Side, readonly at: Coord) { super(); }
}

/** Dragon's fire breath over `tiles`; PieceDamaged / PieceCaptured for each enemy hit follow. */
export class BreathAttack extends MatchEvent {
    readonly type = 'BreathAttack';
    constructor(readonly attackerId: number, readonly from: Coord, readonly tiles: readonly Coord[]) { super(); }
}

export class PieceHealed extends MatchEvent {
    readonly type = 'PieceHealed';
    constructor(readonly pieceId: number, readonly at: Coord, readonly hp: number) { super(); }
}

/** A Bounty Notice perk posted a bounty for `side` (now `pending` unclaimed). */
export class BountyPosted extends MatchEvent {
    readonly type = 'BountyPosted';
    constructor(readonly side: Side, readonly pending: number) { super(); }
}

/** A capture on `at` cashed one of `side`'s bounties; its ManaChanged (capture + bounty) follows. */
export class BountyCashed extends MatchEvent {
    readonly type = 'BountyCashed';
    constructor(readonly side: Side, readonly at: Coord) { super(); }
}

export class MatchEnded extends MatchEvent {
    readonly type = 'MatchEnded';
    constructor(readonly result: MatchResult) { super(); }
}

export class PieceDeployed extends MatchEvent {
    readonly type = 'PieceDeployed';
    constructor(readonly pieceId: number, readonly definitionId: string, readonly side: Side, readonly at: Coord) { super(); }
}

/** Opening deployment only: the piece is taken back and its mana refunded. */
export class PieceRecalled extends MatchEvent {
    readonly type = 'PieceRecalled';
    constructor(readonly pieceId: number, readonly at: Coord) { super(); }
}

export class ManaChanged extends MatchEvent {
    readonly type = 'ManaChanged';
    constructor(readonly side: Side, readonly mana: number) { super(); }
}

export class SideReady extends MatchEvent {
    readonly type = 'SideReady';
    constructor(readonly side: Side) { super(); }
}

/** Both sides are ready; opening deployment is over and White moves first. */
export class PlayStarted extends MatchEvent {
    readonly type = 'PlayStarted';
}

export type MatchEventType =
    | 'PieceMoved' | 'PieceCaptured' | 'PieceDamaged' | 'ZoneTriggered' | 'PerkTaken' | 'PiecePromoted'
    | 'RangedAttack' | 'PieceStoned' | 'PiecePulled' | 'PieceRose' | 'BreathAttack' | 'PieceHealed'
    | 'BountyPosted' | 'BountyCashed' | 'MatchEnded' | 'PieceDeployed' | 'PieceRecalled' | 'ManaChanged'
    | 'SideReady' | 'PlayStarted';

/** Every concrete event, for exhaustive `switch (e.type)`. */
export type AnyMatchEvent =
    | PieceMoved | PieceCaptured | PieceDamaged | ZoneTriggered | PerkTaken | PiecePromoted
    | RangedAttack | PieceStoned | PiecePulled | PieceRose | BreathAttack | PieceHealed
    | BountyPosted | BountyCashed | MatchEnded | PieceDeployed | PieceRecalled | ManaChanged
    | SideReady | PlayStarted;

/** Structural equality for event fields: Coords and results by value, arrays element by element. */
function valuesEqual(a: unknown, b: unknown): boolean {
    if (a === b) return true;
    if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
    if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
    if (Array.isArray(a)) {
        const bb = b as unknown[];
        return a.length === bb.length && a.every((v, i) => valuesEqual(v, bb[i]));
    }
    const ka = Object.keys(a), kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    const ra = a as Record<string, unknown>, rb = b as Record<string, unknown>;
    return ka.every((k) => valuesEqual(ra[k], rb[k]));
}
