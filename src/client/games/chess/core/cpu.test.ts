import { describe, expect, it } from 'vitest';
import { ArmyBuilder } from './ai/armyBuilder';
import type { CpuAction } from './ai/cpuAction';
import { CpuPlayer } from './ai/cpuPlayer';
import { Perk } from './board/perk';
import { Stadium } from './board/stadium';
import { StadiumGenerator } from './board/stadiumGenerator';
import { Move } from './commands/move';
import { MatchPhase } from './rules/matchPhase';
import { MatchSetup } from './rules/matchSetup';
import { MatchState } from './rules/matchState';
import { SeededRandom } from './seededRandom';
import { Side } from './side';
import { B, c, classic, Library, matchWithMana, W } from './testData';

describe('CpuTests', () => {
    // Fixed depth (generous time) so tactical tests don't depend on machine speed.
    const choose = (s: MatchState, depth = 3): CpuAction => new CpuPlayer(30_000, depth).chooseAction(s);
    const M = (fx: number, fy: number, tx: number, ty: number): Move => new Move(c(fx, fy), c(tx, ty));

    it('CapturesTheKingWhenItCan', () => {
        const s = matchWithMana(0, W('king', 4, 0), W('rook', 0, 7), B('king', 7, 7), B('queen', 7, 6));
        expect(choose(s).move).toEqual(M(0, 7, 7, 7));
    });

    it('TakesAHangingQueen', () => {
        const s = matchWithMana(0, W('king', 0, 0), W('executioner', 3, 4), B('king', 7, 7), B('queen', 3, 5)); // 3 damage fells her 3 HP
        expect(choose(s).move).toEqual(M(3, 4, 3, 5));
    });

    it('DoesNotTradeItsQueenForADefendedPawn', () => {
        // Black pawn (3,5) is defended by the pawn on (2,6).
        const s = matchWithMana(0, W('king', 0, 0), W('queen', 3, 3), B('king', 7, 7), B('pawn', 3, 5), B('pawn', 2, 6));
        expect(choose(s).move).not.toEqual(M(3, 3, 3, 5));
    });

    it('MovesAnAttackedQueenOutOfDanger', () => {
        // Black pawn (4,4) attacks the queen on (3,3) and is itself defended by (5,5).
        const s = matchWithMana(0, W('king', 0, 0), W('queen', 3, 3), B('king', 7, 7), B('pawn', 4, 4), B('pawn', 5, 5));
        const move = choose(s).move!;
        expect(move.from).toEqual(c(3, 3));
        expect(move.to).not.toEqual(c(4, 4));
    });

    it('WillNotStepIntoAShadowZoneForAPawn', () => {
        // Black Dark Knight (3,6) covers (4,4); taking the pawn there costs the queen.
        const s = matchWithMana(0, W('king', 0, 0), W('queen', 4, 1), B('king', 7, 7), B('dark_knight', 3, 6), B('pawn', 4, 4));
        expect(choose(s).move).not.toEqual(M(4, 1, 4, 4));
    });

    it('ConsidersDeploysWhenItHasMana', () => {
        const s = matchWithMana(10, W('king', 4, 0), B('king', 4, 7));
        expect(CpuPlayer.actionsFor(s).some((a) => a.deploy !== null)).toBe(true);
        for (const a of CpuPlayer.actionsFor(s).filter((x) => x.deploy !== null)) expect(s.deployError(a.deploy!)).toBeNull();
    });

    it('StaysRoughlyWithinItsTimeBudget', () => {
        const s = classic();
        const start = performance.now();
        new CpuPlayer(200).chooseAction(s);
        const took = performance.now() - start;
        expect(took, `took ${took} ms`).toBeLessThan(1000);
    });

    it('NeverChangesTheMatchItIsGiven', () => {
        const s = classic();
        const before = s.legalMoves();
        choose(s, 2);
        expect(s.legalMoves()).toEqual(before);
        expect(s.toMove).toBe(Side.White);
    });

    it('CpuVsCpuPlaysLegalGamesOnEveryStadium', () => {
        const stadiums = [new Stadium(8, 8), StadiumGenerator.generate(7), StadiumGenerator.generate(31, [Perk.Heartwood])];
        const cpu = new CpuPlayer(30, 2);

        for (const stadium of stadiums) {
            const s = MatchState.create(MatchSetup.hotseat(stadium), Library);
            for (const side of [Side.White, Side.Black]) {
                for (const d of ArmyBuilder.plan(s.setup, Library, side, new SeededRandom(3))) s.applyDeploy(d);
                s.ready(side);
            }
            expect(s.phase).toBe(MatchPhase.Play);
            for (let ply = 0; ply < 40 && s.result === null; ply++)
                cpu.chooseAction(s).applyTo(s); // throws if the CPU ever picks an illegal action
        }
    });

    // Not in the C# tests: the wall clock is injectable, so a budget can be tested without waiting.
    it('UsesTheInjectedClock', () => {
        let now = 0;
        const cpu = new CpuPlayer(100, 8, null, () => (now += 30));
        cpu.chooseAction(classic());
        expect(cpu.lastDepth).toBeGreaterThanOrEqual(1);
        expect(cpu.lastDepth).toBeLessThan(8);
    });
});

describe('ArmyBuilderTests', () => {
    const setups: [string, () => Stadium][] = [
        ['plain 8x8', () => new Stadium(8, 8)],
        ...[1, 77, 4242, 9001].map((seed): [string, () => Stadium] => [`random ${seed}`, () => StadiumGenerator.generate(seed)]),
    ];

    it.each(setups)('PlansALegalVariedArmyThatCanReadyUp(%s)', (name, make) => {
        const stadium = make();
        for (const side of [Side.White, Side.Black]) {
            const s = MatchState.create(MatchSetup.hotseat(stadium), Library);
            const plan = ArmyBuilder.plan(s.setup, Library, side, new SeededRandom(5));
            for (const d of plan) s.applyDeploy(d); // throws on an illegal deploy

            expect(s.readyError(side)).toBeNull();
            expect(plan.filter((d) => d.pieceId === 'king')).toHaveLength(1);
            const mana = s.mana(side);
            expect(mana).toBeGreaterThanOrEqual(1);
            expect(mana).toBeLessThanOrEqual(s.setup.startingMana - s.setup.openingSpend); // keeps a reserve
            expect(new Set(plan.filter((d) => d.pieceId !== 'king' && d.pieceId !== 'pawn').map((d) => d.pieceId)).size, name).toBeGreaterThanOrEqual(3);
            expect(plan.some((d) => d.pieceId === 'pawn')).toBe(true);
        }
    });

    it('DifferentSeedsGiveDifferentArmies', () => {
        const setup = MatchSetup.hotseat(new Stadium(8, 8));
        const armies = new Set(Array.from({ length: 10 }, (_, i) =>
            ArmyBuilder.plan(setup, Library, Side.Black, new SeededRandom(i)).map((d) => d.pieceId).sort().join(',')));
        expect(armies.size).toBeGreaterThan(1);
    });
});
