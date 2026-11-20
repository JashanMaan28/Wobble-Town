import { describe, expect, it } from 'vitest';
import { Coord } from './board/coord';
import { Perk, PerkRules } from './board/perk';
import { Stadium } from './board/stadium';
import { Deploy } from './commands/deploy';
import { Move } from './commands/move';
import { ArgumentError } from './errors';
import {
    BountyCashed, BountyPosted, ManaChanged, PerkTaken, PieceCaptured, PieceHealed, PieceMoved,
} from './events/matchEvents';
import { MatchState } from './rules/matchState';
import type { Placement } from './rules/placement';
import { Side } from './side';
import { B, c, containsEvent, eventTypes, libraryWith, W } from './testData';

/** Shrine at (3,4), spring at (4,4), heartwood at (5,4) and (5,6), bounty notices at (6,4) and (6,5), and a shrine inside White's placement zone at (2,1). */
describe('PerkTests', () => {
    const lib = libraryWith('{ "id": "golem", "tier": 1, "name": "Golem", "cost": 6, "hp": 2, "moves": [{ "offsets": [[0, 1]], "symmetry": "all", "slide": true }] }');

    const perky = new Stadium(8, 8, null, null, [
        [c(3, 4), Perk.ManaShrine],
        [c(4, 4), Perk.HealingSpring],
        [c(2, 1), Perk.ManaShrine],
        [c(5, 4), Perk.Heartwood],
        [c(5, 6), Perk.Heartwood],
        [c(6, 4), Perk.BountyNotice],
        [c(6, 5), Perk.BountyNotice],
    ]);

    const M = (...p: Placement[]): MatchState => MatchState.create(perky, lib, p, 5);

    const whitePass = (s: MatchState): void => { s.applyMove(new Move(c(0, 0), c(0, 1))); };

    it('ShrineGivesManaOnceThenIsGone', () => {
        const s = M(W('king', 0, 0), W('rook', 3, 0), B('king', 7, 7));
        const events = s.applyMove(new Move(c(3, 0), c(3, 4)));

        expect(events).toHaveLength(3);
        expect(events[0]).toBeInstanceOf(PieceMoved);
        expect(events[1]!.equals(new PerkTaken(c(3, 4), Perk.ManaShrine, 2))).toBe(true);
        expect(events[2]!.equals(new ManaChanged(Side.White, 5 + PerkRules.shrineMana))).toBe(true);
        expect(s.perks.containsKey(c(3, 4))).toBe(false);

        s.applyMove(new Move(c(7, 7), c(7, 6)));
        s.applyMove(new Move(c(3, 4), c(3, 3)));
        s.applyMove(new Move(c(7, 6), c(7, 7)));
        expect(s.applyMove(new Move(c(3, 3), c(3, 4))).some((e) => e instanceof PerkTaken)).toBe(false);
    });

    it('SpringHealsAWoundedPiece', () => {
        const s = M(W('king', 0, 0), W('golem', 4, 1), B('king', 7, 7), B('rook', 4, 6));
        whitePass(s);
        s.applyMove(new Move(c(4, 6), c(4, 1))); // golem down to 1 HP
        const events = s.applyMove(new Move(c(4, 1), c(4, 4)));

        expect(containsEvent(events, new PieceHealed(2, c(4, 4), 2))).toBe(true);
        expect(s.at(c(4, 4))!.hp).toBe(2);
    });

    it('SpringIsConsumedEvenAtFullHp', () => {
        const s = M(W('king', 0, 0), W('rook', 4, 0), B('king', 7, 7));
        const events = s.applyMove(new Move(c(4, 0), c(4, 4)));

        expect(events.some((e) => e instanceof PerkTaken)).toBe(true);
        expect(events.some((e) => e instanceof PieceHealed)).toBe(false);
        expect(s.perks.containsKey(c(4, 4))).toBe(false);
    });

    it('DeployingOntoAPerkDoesNotTakeIt', () => {
        const s = M(W('king', 0, 0), B('king', 7, 7));
        const events = s.applyDeploy(new Deploy(Side.White, 'pawn', c(2, 1)));

        expect(events.some((e) => e instanceof PerkTaken)).toBe(false);
        expect(s.perks.containsKey(c(2, 1))).toBe(true);
    });

    it('PerkResolvesBeforeAShadowZoneStrike', () => {
        // Black Dark Knight at (3,6) covers (2,4) and (4,4): the spring heals first, then the zone hits.
        const s = M(W('king', 0, 0), W('golem', 4, 1), B('king', 7, 7), B('dark_knight', 3, 6), B('rook', 4, 6));
        whitePass(s);
        s.applyMove(new Move(c(4, 6), c(4, 1)));
        const events = s.applyMove(new Move(c(4, 1), c(4, 4)));

        expect(eventTypes(events)).toEqual(['PieceMoved', 'PerkTaken', 'PieceHealed', 'ZoneTriggered', 'PieceDamaged']);
        expect(s.at(c(4, 4))!.hp).toBe(1); // survived thanks to the spring
    });

    it('HeartwoodRaisesMaxHpAndStacks', () => {
        const s = M(W('king', 0, 0), W('golem', 5, 1), B('king', 7, 7));
        const events = s.applyMove(new Move(c(5, 1), c(5, 4)));

        expect(containsEvent(events, new PieceHealed(2, c(5, 4), 3))).toBe(true);
        s.applyMove(new Move(c(7, 7), c(7, 6)));
        s.applyMove(new Move(c(5, 4), c(5, 6)));
        const golem = s.at(c(5, 6))!;
        expect([golem.hp, golem.maxHp, golem.hpBonus]).toEqual([4, 4, 2]);
    });

    it('SpringHealsUpToTheHeartwoodMax', () => {
        const s = M(W('king', 0, 0), W('golem', 5, 1), B('king', 7, 7), B('rook', 5, 7));
        s.applyMove(new Move(c(5, 1), c(5, 4))); // heartwood: 3/3
        s.applyMove(new Move(c(5, 7), c(5, 4))); // rook hits: 2/3
        const events = s.applyMove(new Move(c(5, 4), c(4, 4))); // spring

        expect(containsEvent(events, new PieceHealed(2, c(4, 4), 3))).toBe(true);
        expect(s.at(c(4, 4))!.maxHp).toBe(3);
    });

    it('HeartwoodBonusSurvivesPromotion', () => {
        const s = M(W('king', 0, 0), W('pawn', 5, 3), B('king', 7, 7));
        s.applyMove(new Move(c(5, 3), c(5, 4))); // pawn 2/2
        s.applyMove(new Move(c(7, 7), c(7, 6)));
        s.applyMove(new Move(c(5, 4), c(5, 5)));
        s.applyMove(new Move(c(7, 6), c(7, 7)));
        s.applyMove(new Move(c(5, 5), c(5, 6))); // second heartwood: 3/3
        s.applyMove(new Move(c(7, 7), c(7, 6)));
        s.applyMove(new Move(c(5, 6), c(5, 7), 'rook'));
        const rook = s.at(c(5, 7))!;
        expect([rook.hp, rook.maxHp]).toEqual([rook.definition.hp + 2, rook.definition.hp + 2]);
    });

    it('BountyPaysExtraManaOnTheNextCaptureOnly', () => {
        // White rook takes the bounty at (6,4), then captures two Black pawns: only the first pays the bounty.
        const s = M(W('king', 0, 0), W('rook', 6, 0), B('king', 7, 7), B('pawn', 2, 4), B('pawn', 2, 6));
        const posted = s.applyMove(new Move(c(6, 0), c(6, 4)));
        expect(containsEvent(posted, new BountyPosted(Side.White, 1))).toBe(true);
        expect(s.bounties(Side.White)).toBe(1);

        s.applyMove(new Move(c(7, 7), c(7, 6)));
        const first = s.applyMove(new Move(c(6, 4), c(2, 4)));
        expect(containsEvent(first, new BountyCashed(Side.White, c(2, 4)))).toBe(true);
        expect(s.mana(Side.White)).toBe(5 + Math.trunc(lib.get('pawn').cost / 2) + PerkRules.bountyMana);
        expect(s.bounties(Side.White)).toBe(0);

        s.applyMove(new Move(c(7, 6), c(7, 7)));
        const second = s.applyMove(new Move(c(2, 4), c(2, 6)));
        expect(second.some((e) => e instanceof BountyCashed)).toBe(false);
    });

    it('BountiesStackAndBelongToTheTakersSide', () => {
        const s = M(W('king', 0, 0), W('rook', 6, 0), B('king', 7, 7), B('rook', 0, 5));
        s.applyMove(new Move(c(6, 0), c(6, 4)));
        s.applyMove(new Move(c(7, 7), c(7, 6)));
        s.applyMove(new Move(c(6, 4), c(6, 5)));
        expect([s.bounties(Side.White), s.bounties(Side.Black)]).toEqual([2, 0]);

        const events = s.applyMove(new Move(c(0, 5), c(6, 5))); // Black captures White's rook: White's bounties stay posted
        expect(events.some((e) => e instanceof PieceCaptured)).toBe(true);
        expect(events.some((e) => e instanceof BountyCashed)).toBe(false);
        expect(s.bounties(Side.White)).toBe(2);
    });

    it('PerkMustBeOnAnOpenTile', () =>
        expect(() => new Stadium(8, 8, null, [new Coord(1, 1)], [[new Coord(1, 1), Perk.ManaShrine]])).toThrow(ArgumentError));
});
