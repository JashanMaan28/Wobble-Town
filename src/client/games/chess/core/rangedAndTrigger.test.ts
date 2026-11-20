import { beforeAll, describe, expect, it } from 'vitest';
import { Ability } from './abilities';
import { CpuPlayer } from './ai/cpuPlayer';
import type { Coord } from './board/coord';
import { Perk } from './board/perk';
import { Stadium } from './board/stadium';
import { Move } from './commands/move';
import { PieceCaptured, PieceHealed, RangedAttack, type MatchEvent } from './events/matchEvents';
import type { Piece } from './pieces/piece';
import type { PieceLibrary } from './pieces/pieceLibrary';
import { MatchState } from './rules/matchState';
import type { Placement } from './rules/placement';
import { Side } from './side';
import { B, c, hasTile, Library, libraryWith, match, targets, W } from './testData';

describe('RangedTests', () => {
    const M = (...p: Placement[]): MatchState => match(8, 8, W('king', 0, 0), B('king', 7, 7), ...p);

    it('ShootsTheFirstEnemyAlongEachLineWithoutMovingToEmptyTiles', () => {
        const s = M(W('archer', 3, 3), B('pawn', 3, 5), B('pawn', 5, 5));
        const t = targets(s, 3, 3);
        expect(hasTile(t, 3, 5)).toBe(true);   // orthogonal, 2 away
        expect(hasTile(t, 5, 5)).toBe(true);   // diagonal, 2 away
        expect(hasTile(t, 3, 4)).toBe(true);   // plain step
        expect(hasTile(t, 3, 6)).toBe(false);  // empty: neither step nor shot
    });

    it('RangeIsThreeAndAnyPieceBlocks', () => {
        const s = M(W('archer', 0, 3), B('rook', 4, 3), B('pawn', 3, 3), B('knight', 0, 7), W('pawn', 0, 5), B('pawn', 0, 6));
        const t = targets(s, 0, 3);
        expect(hasTile(t, 3, 3)).toBe(true);    // 3 away: in range
        expect(hasTile(t, 4, 3)).toBe(false);   // out of range and behind the pawn
        expect(hasTile(t, 0, 6)).toBe(false);   // friendly pawn on (0,5) blocks the shot
    });

    it('KillingShotLeavesTheArcherInPlaceAndPaysMana', () => {
        const s = M(W('archer', 3, 3), B('knight', 3, 5));
        const events = s.applyMove(new Move(c(3, 3), c(3, 5)));
        expect(s.at(c(3, 3))!.definition.id).toBe('archer');
        expect(s.at(c(3, 5))).toBeNull();
        expect(events[0]).toBeInstanceOf(RangedAttack);
        expect((events[0] as RangedAttack).from).toEqual(c(3, 3));
        expect(events.some((e) => e instanceof PieceCaptured && e.at.x === 3 && e.at.y === 5)).toBe(true);
        expect(s.mana(Side.White)).toBe(1); // knight 3 / 2
        expect(s.at(c(3, 3))!.hasMoved).toBe(false);
    });

    it('DoesNotShootOverObstaclesOrFriends', () => {
        const s = match(8, 8, W('king', 0, 0), W('archer', 3, 3), B('king', 7, 7), B('pawn', 3, 5));
        const withBoulder = MatchState.create(new Stadium(8, 8, null, [c(3, 4)]), Library,
            [W('king', 0, 0), W('archer', 3, 3), B('king', 7, 7), B('pawn', 3, 5)]);
        expect(hasTile(targets(s, 3, 3), 3, 5)).toBe(true);
        expect(hasTile(targets(withBoulder, 3, 3), 3, 5)).toBe(false);
    });

    it('CpuTakesAShotAtAKnight', () => {
        const s = M(W('archer', 1, 3), B('knight', 1, 6)); // a direct shot, or a step forward that volleys, both work
        CpuPlayer.default.chooseAction(s).applyTo(s);
        expect(s.pieces.some((p) => p.definition.id === 'knight')).toBe(false);
    });
});

class Regen extends Ability {
    readonly id = 'test_regen';
    override onTurnStart(_match: MatchState, owner: Piece, events: MatchEvent[]): void {
        if (owner.hp >= owner.definition.hp) return;
        owner.hp++;
        events.push(new PieceHealed(owner.id, owner.position, owner.hp));
    }
}

class Echo extends Ability {
    static readonly calls: { from: Coord; at: Coord; target: number | null }[] = [];
    readonly id = 'test_echo';
    override onActed(_match: MatchState, piece: Piece, from: Coord, target: Piece | null): void {
        Echo.calls.push({ from, at: piece.position, target: target?.id ?? null });
    }
}

describe('TriggerTests', () => {
    let lib: PieceLibrary;
    beforeAll(() => {
        Ability.register(new Regen());
        Ability.register(new Echo());
        lib = libraryWith(
            '{ "id": "mender", "tier": 3, "name": "Mender", "hp": 2, "cost": 5, "abilities": ["test_regen"], "moves": [{ "offsets": [[0, 1]], "symmetry": "all", "slide": true }] }',
            '{ "id": "echoer", "tier": 3, "name": "Echoer", "cost": 5, "abilities": ["test_echo"], "moves": [{ "offsets": [[0, 1]], "symmetry": "all", "slide": true }, { "offsets": [[1, 1]], "mode": "ranged", "range": 2 }] }');
    });

    const M = (...p: Placement[]): MatchState => MatchState.create(new Stadium(8, 8), lib, [W('king', 0, 0), B('king', 7, 7), ...p]);

    it('TurnStartFiresForTheSideAboutToMoveOnly', () => {
        const s = M(W('mender', 3, 3), B('mender', 5, 5));
        s.at(c(3, 3))!.hp = 1; s.at(c(5, 5))!.hp = 1;
        const events = s.applyMove(new Move(c(0, 0), c(0, 1)));      // White moves; Black's turn starts
        expect(s.at(c(5, 5))!.hp).toBe(2);
        expect(s.at(c(3, 3))!.hp).toBe(1);
        expect(events.some((e) => e instanceof PieceHealed && e.hp === 2)).toBe(true);
        s.applyMove(new Move(c(7, 7), c(7, 6)));                       // Black moves; White's turn starts
        expect(s.at(c(3, 3))!.hp).toBe(2);
    });

    it('TurnStartEffectsResetTheQuietCounter', () => {
        const s = M(W('mender', 3, 3), B('mender', 5, 5));
        s.at(c(5, 5))!.hp = 1;
        s.applyMove(new Move(c(0, 0), c(0, 1)));
        expect(s.pieces.some((p) => p.hp === 2 && p.side === Side.Black)).toBe(true);
        expect(s.result).toBeNull();
    });

    it('OnActedFiresAfterOwnMovesAndAttacksNotAfterOthers', () => {
        Echo.calls.length = 0;
        const s = M(W('echoer', 3, 3), B('pawn', 5, 5), B('pawn', 3, 6));
        s.applyMove(new Move(c(3, 3), c(3, 4)));                     // plain move
        s.applyMove(new Move(c(7, 7), c(7, 6)));                      // enemy move: no call
        s.applyMove(new Move(c(3, 4), c(3, 6)));                      // capture
        expect(Echo.calls).toHaveLength(2);
        expect(Echo.calls[0]).toEqual({ from: c(3, 3), at: c(3, 4), target: null });
        expect(Echo.calls[1]!.from).toEqual(c(3, 4));
        expect(Echo.calls[1]!.at).toEqual(c(3, 6));
        expect(Echo.calls[1]!.target).not.toBeNull();
    });

    it('OnActedAlsoFiresForShotsWhereFromEqualsPosition', () => {
        Echo.calls.length = 0;
        const s = M(W('echoer', 3, 3), B('pawn', 5, 5));
        s.applyMove(new Move(c(3, 3), c(5, 5)));
        expect(Echo.calls).toHaveLength(1);
        expect(Echo.calls[0]!.from).toEqual(Echo.calls[0]!.at);
    });
});

describe('ArrowVolleyTests', () => {
    const M = (...p: Placement[]): MatchState => match(8, 8, W('king', 0, 0), B('king', 7, 7), ...p);

    it('SteppingTowardAnEnemyShootsItInThatDirection', () => {
        const s = M(W('archer', 3, 2), B('knight', 3, 5));
        const events = s.applyMove(new Move(c(3, 2), c(3, 3)));            // step forward; knight now 2 tiles ahead
        expect(s.at(c(3, 3))!.position).toEqual(c(3, 3));
        expect(s.at(c(3, 5))).toBeNull();
        const shot = events.find((e) => e instanceof RangedAttack) as RangedAttack;
        expect(shot).toBeInstanceOf(RangedAttack);
        expect(shot.at).toEqual(c(3, 5));
        expect(s.mana(Side.White)).toBe(1);
    });

    it('WorksDiagonallyAndOnlyAlongTheStepDirection', () => {
        const s = M(W('archer', 2, 2), B('pawn', 5, 5), B('pawn', 2, 5));
        s.applyMove(new Move(c(2, 2), c(3, 3)));                           // diagonal step: hits the pawn on (5,5)
        expect(s.at(c(5, 5))).toBeNull();
        expect(s.at(c(2, 5))).not.toBeNull();                               // the other pawn was not in the line
    });

    it('OutOfRangeBlockedOrFriendlyDoesNothing', () => {
        const far = M(W('archer', 3, 1), B('pawn', 3, 6));                   // steps to (3,2): pawn is 4 away
        expect(far.applyMove(new Move(c(3, 1), c(3, 2))).some((e) => e instanceof RangedAttack)).toBe(false);
        const friend = M(W('archer', 3, 1), W('pawn', 3, 3), B('pawn', 3, 4));
        expect(friend.applyMove(new Move(c(3, 1), c(3, 2))).some((e) => e instanceof RangedAttack)).toBe(false);
        const wall = MatchState.create(new Stadium(8, 8, null, [c(3, 3)]), Library,
            [W('king', 0, 0), W('archer', 3, 1), B('king', 7, 7), B('pawn', 3, 4)]);
        expect(wall.applyMove(new Move(c(3, 1), c(3, 2))).some((e) => e instanceof RangedAttack)).toBe(false);
    });

    it('DirectShotDoesNotFireASecondVolley', () => {
        const s = M(W('archer', 3, 3), B('pawn', 3, 5), B('pawn', 5, 5));
        const events = s.applyMove(new Move(c(3, 3), c(3, 5)));              // direct shot, no step
        expect(events.filter((e) => e instanceof RangedAttack)).toHaveLength(1);
    });

    it('ShotsOnTheKingEndTheMatch', () => {
        const s = match(8, 8, W('king', 0, 0), W('archer', 7, 2), B('king', 7, 5));
        s.applyMove(new Move(c(7, 2), c(7, 3)));
        expect(s.result!.winner).toBe(Side.White);
    });
});

/** Hits back for 1 whenever it survives damage. */
class Thorns extends Ability {
    readonly id = 'test_thorns';
    override onDamaged(match: MatchState, piece: Piece, attacker: Piece, _damage: number, events: MatchEvent[]): void {
        if (match.pieces.includes(attacker)) match.strike(piece, attacker, 1, events);
    }
}

/** Deals 1 to its captor on death. */
class Spite extends Ability {
    static readonly fell: Coord[] = [];
    readonly id = 'test_spite';
    override onCaptured(match: MatchState, piece: Piece, captor: Piece, events: MatchEvent[]): void {
        Spite.fell.push(piece.position);
        if (match.pieces.includes(captor)) match.strike(piece, captor, 1, events);
    }
}

describe('DamageTriggerTests', () => {
    let lib: PieceLibrary;
    beforeAll(() => {
        Ability.register(new Thorns());
        Ability.register(new Spite());
        lib = libraryWith(
            '{ "id": "thorn", "tier": 3, "name": "Thorn", "hp": 3, "cost": 4, "abilities": ["test_thorns"], "moves": [{ "offsets": [[0, 1]], "symmetry": "all" }] }',
            '{ "id": "spite", "tier": 1, "name": "Spite", "cost": 2, "abilities": ["test_spite"], "moves": [{ "offsets": [[0, 1]], "symmetry": "all" }] }');
    });

    const M = (...p: Placement[]): MatchState => MatchState.create(new Stadium(8, 8), lib, [W('king', 0, 0), B('king', 7, 7), ...p]);

    it('OnDamagedHitsBackAndCanKillTheAttacker', () => {
        const s = M(W('rook', 3, 0), B('thorn', 3, 5));                // rook deals 1, thorn survives with 2
        const events = s.applyMove(new Move(c(3, 0), c(3, 5)));
        expect(s.at(c(3, 5))!.hp).toBe(2);
        expect(s.at(c(3, 0))).toBeNull();                                // rook (1 HP) died to the thorns
        expect(events.some((e) => e instanceof PieceCaptured && e.at.x === 3 && e.at.y === 0)).toBe(true);
    });

    it('OnCapturedFiresWhereItFellAndCanKillTheCaptor', () => {
        Spite.fell.length = 0;
        const s = M(W('rook', 3, 0), B('spite', 3, 5), B('pawn', 6, 6));
        s.applyMove(new Move(c(3, 0), c(3, 5)));
        expect(Spite.fell).toEqual([c(3, 5)]);
        expect(s.at(c(3, 5))).toBeNull();                                // the capturing rook died on arrival
        expect(s.pieces.some((p) => p.definition.id === 'rook' || p.definition.id === 'spite')).toBe(false);
        expect(s.toMove).toBe(Side.Black);
    });

    it('DeadCapturerDoesNotTakeThePerk', () => {
        const stadium = new Stadium(8, 8, null, null, [[c(3, 5), Perk.ManaShrine]]);
        const s = MatchState.create(stadium, lib, [W('king', 0, 0), B('king', 7, 7), W('rook', 3, 0), B('spite', 3, 5)]);
        s.applyMove(new Move(c(3, 0), c(3, 5)));
        expect(s.perks.containsKey(c(3, 5))).toBe(true);
    });
});
