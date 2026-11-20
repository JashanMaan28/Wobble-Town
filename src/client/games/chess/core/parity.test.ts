import { describe, expect, it } from 'vitest';
import { ArmyBuilder } from './ai/armyBuilder';
import { CpuPlayer } from './ai/cpuPlayer';
import type { CpuAction } from './ai/cpuAction';
import type { Coord } from './board/coord';
import { Perk } from './board/perk';
import { Stadium } from './board/stadium';
import { StadiumGenerator } from './board/stadiumGenerator';
import { MatchSetup } from './rules/matchSetup';
import { MatchState } from './rules/matchState';
import { SeededRandom } from './seededRandom';
import { Side } from './side';
import { classic, Library } from './testData';

// Values printed by the C# Core (CAG, .NET 8) for the same inputs. If one of these breaks, the port no longer
// generates the same stadiums, armies or CPU choices as the original game.

const C = (c: Coord): string => `${c.x},${c.y}`;
const act = (a: CpuAction): string =>
    a.move ? `move ${C(a.move.from)}>${C(a.move.to)}${a.move.promotion === null ? '' : '=' + a.move.promotion}` : `deploy ${a.deploy!.side} ${a.deploy!.pieceId}@${C(a.deploy!.at)}`;

describe('Same results as the C# game', () => {
    it('SeededRandom', () => {
        const r = new SeededRandom(12345);
        expect(Array.from({ length: 4 }, () => r.nextULong().toString()))
            .toEqual(['2454886589211414944', '3778200017661327597', '2205171434679333405', '3248800117070709450']);
        const r2 = new SeededRandom(-7);
        expect(Array.from({ length: 12 }, (_, i) => r2.next(-3, 3 + i))).toEqual([-3, 2, -2, -2, 0, 3, -3, 7, 4, 3, -3, 2]);
    });

    it.each([
        { seed: 42, extra: false, size: 11, voids: ['0,3', '1,3', '10,7', '9,7'], obstacles: ['4,4', '6,6', '8,4', '2,6'], perks: ['10,3:HealingSpring', '0,7:HealingSpring'] },
        { seed: -1000, extra: true, size: 10, voids: ['3,3', '4,3', '5,3', '3,4', '6,6', '5,6', '4,6', '6,5'], obstacles: ['4,4', '5,5', '2,3', '7,6'], perks: ['9,3:ManaShrine', '0,6:ManaShrine', '6,3:Heartwood', '3,6:Heartwood'] },
        { seed: 31, extra: true, size: 8, voids: [], obstacles: ['1,2', '6,5', '4,3', '3,4'], perks: ['5,2:Heartwood', '2,5:Heartwood', '7,2:Heartwood', '0,5:Heartwood'] },
        { seed: -2147483648, extra: false, size: 11, voids: [], obstacles: ['1,5', '9,5', '6,4', '4,6'], perks: ['4,3:ManaShrine', '6,7:ManaShrine', '7,3:ManaShrine', '3,7:ManaShrine'] },
        { seed: 9001, extra: false, size: 11, voids: ['0,3', '0,4', '0,5', '10,7', '10,6', '10,5'], obstacles: ['10,3', '0,7', '9,3', '1,7'], perks: ['2,4:ManaShrine', '8,6:ManaShrine', '9,4:ManaShrine', '1,6:ManaShrine'] },
    ])('StadiumGenerator seed $seed (heartwood $extra)', (want) => {
        const s = StadiumGenerator.generate(want.seed, want.extra ? [Perk.Heartwood] : null);
        expect({
            seed: want.seed, extra: want.extra, size: s.width,
            voids: s.voids.toArray().map(C), obstacles: s.obstacles.toArray().map(C), perks: [...s.perks].map(([c, p]) => `${C(c)}:${p}`),
        }).toEqual(want);
    });

    it('ArmyBuilder', () => {
        const plan = (setup: MatchSetup, side: Side, seed: number): string[] =>
            ArmyBuilder.plan(setup, Library, side, new SeededRandom(seed)).map((d) => `${d.pieceId}@${C(d.at)}`);
        expect(plan(MatchSetup.hotseat(new Stadium(8, 8)), Side.White, 7))
            .toEqual(['king@3,0', 'pawn@3,1', 'pawn@4,1', 'pawn@2,1', 'pawn@5,1', 'pawn@1,1', 'pawn@6,1', 'pawn@0,1', 'dragon@4,0', 'rook@2,0', 'dark_knight@5,0']);
        expect(plan(MatchSetup.hotseat(StadiumGenerator.generate(31, [Perk.Heartwood])), Side.Black, 3))
            .toEqual(['king@3,7', 'pawn@3,6', 'pawn@4,6', 'pawn@2,6', 'pawn@5,6', 'pawn@1,6', 'pawn@6,6', 'pawn@0,6', 'dragon@4,7', 'executioner@2,7', 'archer@5,7']);
        expect(plan(new MatchSetup(StadiumGenerator.generate(9001), 57, 33), Side.White, 0))
            .toEqual(['king@5,0', 'pawn@5,2', 'pawn@4,2', 'pawn@6,2', 'pawn@3,2', 'pawn@7,2', 'pawn@2,2', 'pawn@8,2', 'pawn@1,2', 'pawn@9,2', 'pawn@0,2', 'pawn@10,2',
                'dragon@4,0', 'wraith@6,0', 'executioner@3,0', 'dark_knight@7,0', 'iron_beast@2,0']);
    });

    it('CpuPlayer on the classic opening at depths 1 to 3', () =>
        expect([1, 2, 3].map((d) => act(new CpuPlayer(1e12, d).chooseAction(classic())))).toEqual(['move 0,1>0,3', 'move 0,1>0,3', 'move 0,1>0,3']));

    it('A whole CPU-vs-CPU game at depth 2', () => {
        const s = MatchState.create(MatchSetup.hotseat(StadiumGenerator.generate(31, [Perk.Heartwood])), Library);
        for (const [side, seed] of [[Side.White, 1], [Side.Black, 2]] as const) {
            for (const d of ArmyBuilder.plan(s.setup, Library, side, new SeededRandom(seed))) s.applyDeploy(d);
            s.ready(side);
        }
        const cpu = new CpuPlayer(1e12, 2);
        const actions: string[] = [];
        while (s.result === null && actions.length < 80) {
            const a = cpu.chooseAction(s);
            actions.push(act(a));
            a.applyTo(s);
        }
        expect(actions).toEqual([
            'move 5,1>5,3', 'move 5,6>5,4', 'move 0,1>0,3', 'move 0,6>0,4', 'deploy White pawn@5,1', 'deploy Black pawn@5,6', 'move 5,0>4,2',
            'deploy Black gargoyle@7,6', 'move 4,2>2,3', 'deploy Black pawn@0,6', 'move 3,1>3,3', 'move 5,6>5,5', 'deploy White wraith@3,1',
            'deploy Black pawn@5,6', 'move 3,1>0,4', 'move 3,6>3,5', 'move 0,4>3,7',
        ]);
        expect(s.result!.winner).toBe(Side.White);
    });
});
