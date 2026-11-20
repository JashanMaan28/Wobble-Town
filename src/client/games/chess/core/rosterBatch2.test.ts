import { describe, expect, it } from 'vitest';
import { ArmyBuilder } from './ai/armyBuilder';
import { Perk } from './board/perk';
import { Stadium } from './board/stadium';
import { Deploy } from './commands/deploy';
import { Move } from './commands/move';
import { InvalidDataError } from './errors';
import { BreathAttack, PieceDamaged, PiecePulled, PieceRose, ZoneTriggered } from './events/matchEvents';
import { PieceLibrary } from './pieces/pieceLibrary';
import { MatchSetup } from './rules/matchSetup';
import { MatchState } from './rules/matchState';
import type { Placement } from './rules/placement';
import { SeededRandom } from './seededRandom';
import { Side } from './side';
import { B, c, expectTiles, hasTile, Library, match, matchWithMana, targets, W } from './testData';

describe('EliteLimitTests', () => {
    it('OnlyOneEliteOnTheBoardPerSide', () => {
        const s = matchWithMana(99, W('king', 0, 0), B('king', 7, 7), W('queen', 5, 0));
        expect(s.deployError(new Deploy(Side.White, 'dragon', c(3, 0)))).toContain('Elite');
        const theirs = matchWithMana(99, W('king', 0, 0), B('king', 7, 7), B('queen', 5, 7));
        expect(theirs.deployError(new Deploy(Side.White, 'dragon', c(3, 0)))).toBeNull();
    });

    it('AnotherEliteMayComeOnceTheFirstIsGone', () => {
        const s = matchWithMana(99, W('king', 0, 0), B('king', 7, 7), W('queen', 3, 4), B('executioner', 3, 5));
        s.applyMove(new Move(c(0, 0), c(1, 0)));
        s.applyMove(new Move(c(3, 5), c(3, 4)));                    // the executioner fells the queen
        expect(s.deployError(new Deploy(Side.White, 'dragon', c(3, 0)))).toBeNull();
    });

    it('CpuArmiesNeverPlanTwoElites', () => {
        for (let seed = 1; seed <= 20; seed++) {
            const plan = ArmyBuilder.plan(new MatchSetup(new Stadium(10, 10), 200), Library, Side.White, new SeededRandom(seed));
            expect(plan.filter((d) => MatchState.isElite(Library.get(d.pieceId))).length, `seed ${seed}`).toBeLessThanOrEqual(1);
        }
    });
});

describe('FootsoldierTests', () => {
    const M = (...p: Placement[]): MatchState => match(8, 8, W('king', 0, 0), B('king', 7, 7), ...p);

    it('ShieldbearerStepsForwardOrSidewaysAndStrikesOnlyAhead', () => {
        const t = targets(M(W('shieldbearer', 3, 3), B('pawn', 3, 4), B('pawn', 4, 4)), 3, 3);
        expectTiles(t, [[3, 4], [2, 3], [4, 3]]);
    });

    it('SkeletonRisesOnceOnItsHomeTile', () => {
        const s = M(W('rook', 0, 5), B('skeleton', 3, 6));
        s.applyMove(new Move(c(0, 0), c(1, 0)));
        s.applyMove(new Move(c(3, 6), c(3, 5)));
        let events = s.applyMove(new Move(c(0, 5), c(3, 5)));       // captured away from home: rises
        expect(events.some((e) => e instanceof PieceRose && e.at.x === 3 && e.at.y === 6)).toBe(true);
        const risen = s.at(c(3, 6))!;
        expect(risen.definition.id).toBe('skeleton');
        expect(risen.risen).toBe(true);
        s.applyMove(new Move(c(7, 7), c(7, 6)));
        events = s.applyMove(new Move(c(3, 5), c(3, 6)));          // second death is final
        expect(events.some((e) => e instanceof PieceRose)).toBe(false);
        expect(s.pieces.some((p) => p.definition.id === 'skeleton')).toBe(false);
    });

    it('SkeletonStaysDownIfItsHomeIsTaken', () => {
        const s = M(W('rook', 3, 0), B('skeleton', 3, 6));
        const events = s.applyMove(new Move(c(3, 0), c(3, 6)));      // the rook now stands on its home tile
        expect(events.some((e) => e instanceof PieceRose)).toBe(false);
        expect(s.at(c(3, 6))!.definition.id).toBe('rook');
    });
});

describe('WardenTests', () => {
    const M = (...p: Placement[]): MatchState => match(8, 8, W('king', 0, 0), B('king', 7, 7), ...p);

    it('PullsTheFirstEnemyInLineToItsSide', () => {
        const s = M(W('warden', 3, 1), B('rook', 3, 4));
        const events = s.applyMove(new Move(c(3, 1), c(3, 4)));
        expect(events[0]!.equals(new PiecePulled(s.at(c(3, 2))!.id, c(3, 4), c(3, 2), s.at(c(3, 1))!.id))).toBe(true);
        expect(s.at(c(3, 1))!.definition.id).toBe('warden');    // the warden never moves
        expect(s.at(c(3, 2))!.hp).toBe(1);                       // no damage
    });

    it('AdjacentEnemiesAreStruckNotPulled', () => {
        const s = M(W('warden', 3, 1), B('pawn', 3, 2));
        const events = s.applyMove(new Move(c(3, 1), c(3, 2)));
        expect(events.some((e) => e instanceof PiecePulled)).toBe(false);
        expect(s.at(c(3, 2))!.definition.id).toBe('warden');
    });

    it('PullSkipsVoidsAndNeedsALandingTile', () => {
        const withVoid = new Stadium(8, 8, [c(3, 2)]);
        const far = MatchState.create(withVoid, Library, [W('king', 0, 0), B('king', 7, 7), W('warden', 3, 1), B('pawn', 3, 4)]);
        far.applyMove(new Move(c(3, 1), c(3, 4)));
        expect(far.at(c(3, 3))).not.toBeNull();                           // lands past the void
        const near = MatchState.create(withVoid, Library, [W('king', 0, 0), B('king', 7, 7), W('warden', 3, 1), B('pawn', 3, 3)]);
        expect(hasTile(targets(near, 3, 1), 3, 3)).toBe(false); // only a void between: nowhere to land
    });

    it('CannotPullStone', () => {
        const s = M(W('warden', 3, 1), B('gargoyle', 4, 5));
        s.applyMove(new Move(c(0, 0), c(1, 0)));
        s.applyMove(new Move(c(4, 5), c(3, 5)));                    // plain move: stone
        expect(hasTile(targets(s, 3, 1), 3, 5)).toBe(false);
    });

    it('DraggedIntoAShadowZoneItIsStruck', () => {
        const s = M(W('warden', 3, 2), W('dark_knight', 2, 1), B('pawn', 3, 5)); // zone (1,3) and (3,3)
        const events = s.applyMove(new Move(c(3, 2), c(3, 5)));
        expect(events.some((e) => e instanceof ZoneTriggered && e.at.x === 3 && e.at.y === 3)).toBe(true);
        expect(s.at(c(3, 3))).toBeNull();
    });

    it('PulledPiecesDoNotTakePerks', () => {
        const stadium = new Stadium(8, 8, null, null, [[c(3, 2), Perk.ManaShrine]]);
        const s = MatchState.create(stadium, Library, [W('king', 0, 0), B('king', 7, 7), W('warden', 3, 1), B('pawn', 3, 4)]);
        s.applyMove(new Move(c(3, 1), c(3, 4)));
        expect(s.perks.containsKey(c(3, 2))).toBe(true);
    });

    it('PullCannotPhaseOrUseLongOffsets', () => {
        expect(() => PieceLibrary.fromJson(['{ "id": "x", "name": "X", "tier": 1, "moves": [{ "offsets": [[0, 1]], "mode": "pull", "phase": true }] }']))
            .toThrow(InvalidDataError);
        expect(() => PieceLibrary.fromJson(['{ "id": "x", "name": "X", "tier": 1, "moves": [{ "offsets": [[1, 2]], "mode": "pull", "range": 2 }] }']))
            .toThrow(InvalidDataError);
    });
});

describe('HeavyTests', () => {
    const M = (...p: Placement[]): MatchState => match(8, 8, W('king', 0, 0), B('king', 7, 7), ...p);

    it('ExecutionerFellsAFullHpQueenInOneBlow', () => {
        const s = M(W('executioner', 3, 3), B('queen', 4, 4));
        s.applyMove(new Move(c(3, 3), c(4, 4)));
        expect(s.at(c(4, 4))!.definition.id).toBe('executioner');
    });

    it('DragonBreathBurnsEveryEnemyInTheNextThreeTiles', () => {
        const s = M(W('dragon', 3, 1), B('pawn', 3, 3), W('pawn', 3, 4), B('knight', 3, 5), B('pawn', 3, 6));
        const events = s.applyMove(new Move(c(3, 1), c(3, 2)));
        const breaths = events.filter((e) => e instanceof BreathAttack) as BreathAttack[];
        expect(breaths).toHaveLength(1);
        expect(breaths[0]!.tiles).toEqual([c(3, 3), c(3, 4), c(3, 5)]);
        expect(s.at(c(3, 3))).toBeNull();
        expect(s.at(c(3, 5))).toBeNull();
        expect(s.at(c(3, 4))).not.toBeNull();                             // friends unharmed
        expect(s.at(c(3, 6))).not.toBeNull();                             // out of reach
    });

    it('BreathStopsAtObstaclesAndNeverFollowsALeap', () => {
        const stadium = new Stadium(8, 8, null, [c(3, 4)]);
        const s = MatchState.create(stadium, Library, [W('king', 0, 0), B('king', 7, 7), W('dragon', 3, 1), B('pawn', 3, 3), B('pawn', 3, 5)]);
        s.applyMove(new Move(c(3, 1), c(3, 2)));
        expect(s.at(c(3, 3))).toBeNull();
        expect(s.at(c(3, 5))).not.toBeNull();

        const leap = M(W('dragon', 3, 1), B('pawn', 4, 4));
        expect(leap.applyMove(new Move(c(3, 1), c(4, 3))).some((e) => e instanceof BreathAttack)).toBe(false);
    });

    it('BreathOnTheKingWins', () => {
        const s = match(8, 8, W('king', 0, 0), W('dragon', 5, 3), B('king', 5, 6));
        s.applyMove(new Move(c(5, 3), c(5, 4)));
        expect(s.result!.winner).toBe(Side.White);
    });

    it('StoneShrugsOffBreath', () => {
        const s = M(W('dragon', 3, 1), B('gargoyle', 4, 5));
        s.applyMove(new Move(c(0, 0), c(1, 0)));
        s.applyMove(new Move(c(4, 5), c(3, 5)));                     // plain move: stone
        const events = s.applyMove(new Move(c(3, 1), c(3, 2)));
        expect(events.some((e) => e instanceof PieceDamaged)).toBe(false);
        expect(s.at(c(3, 5))!.hp).toBe(2);
    });

    it('IronBeastChargesAlongItsFileAndHitsForTwo', () => {
        const s = M(W('iron_beast', 3, 3), B('queen', 3, 6), W('pawn', 3, 1), B('pawn', 4, 3));
        expectTiles(targets(s, 3, 3), [[3, 4], [3, 5], [3, 6], [3, 2]]);
        s.applyMove(new Move(c(3, 3), c(3, 6)));
        expect(s.at(c(3, 6))!.hp).toBe(1);                       // 3-HP queen survives on 1
    });
});
