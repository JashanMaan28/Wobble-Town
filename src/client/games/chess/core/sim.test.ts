import { describe, expect, it } from 'vitest';
import { ArmyBuilder } from './ai/armyBuilder';
import { CpuPlayer } from './ai/cpuPlayer';
import type { Coord } from './board/coord';
import { Stadium } from './board/stadium';
import { StadiumGenerator } from './board/stadiumGenerator';
import { Deploy } from './commands/deploy';
import type { PieceDefinition } from './pieces/pieceDefinition';
import type { PieceLibrary } from './pieces/pieceLibrary';
import { MatchSetup } from './rules/matchSetup';
import { MatchState } from './rules/matchState';
import { SeededRandom } from './seededRandom';
import { Side } from './side';
import { B, Library, matchWithMana, W } from './testData';

/**
 * CAG's tools/Sim Balance.WithFeatured, ported only for these tests: the baseline army with pieces removed to pay for
 * one `featured` (placed on the tile of the priciest piece removed). Null if the army can't afford it.
 */
function withFeatured(baseline: readonly Deploy[], featured: PieceDefinition, library: PieceLibrary): { army: Deploy[]; surplus: number } | null {
    const army = baseline.slice();
    const side = army.length > 0 ? army[0]!.side : Side.White;
    let freed = 0;
    let spot: { cost: number; at: Coord } | null = null;

    const remove = (d: Deploy): void => {
        const cost = library.get(d.pieceId).cost;
        army.splice(army.findIndex((x) => x.equals(d)), 1);
        freed += cost;
        if (spot === null || cost > spot.cost) spot = { cost, at: d.at };
    };

    if (MatchState.isElite(featured))
        for (const elite of army.filter((d) => MatchState.isElite(library.get(d.pieceId)))) remove(elite);

    while (freed < featured.cost) {
        const rest = featured.cost - freed;
        const pick = army.filter((d) => !library.get(d.pieceId).royal)
            .map((d) => ({ deploy: d, cost: library.get(d.pieceId).cost, pawn: d.pieceId === 'pawn' }))
            .sort((a, b) => Number(a.pawn) - Number(b.pawn)
                || (a.cost >= rest ? 0 : 1) - (b.cost >= rest ? 0 : 1)
                || (a.cost >= rest ? a.cost : -a.cost) - (b.cost >= rest ? b.cost : -b.cost) // smallest that covers the rest, else the biggest
                || a.deploy.at.y - b.deploy.at.y || a.deploy.at.x - b.deploy.at.x)[0]?.deploy;
        if (!pick) return null;
        remove(pick);
    }

    const surplus = freed - featured.cost;
    const s = spot as { cost: number; at: Coord } | null;
    if (s === null) return null; // free piece: nothing to swap
    army.push(new Deploy(side, featured.id, s.at));
    return { army, surplus };
}

/** Balance simulator plumbing: army swap and the opt-in piece filters. No balance games are played here. */
describe('SimTests', () => {
    const featured = Library.all.filter((d) => !d.royal && d.id !== 'pawn').map((d) => d.id).sort();

    it.each(featured)('SwapsInExactlyOneCopyAtNoExtraCost(%s)', (id) => {
        for (const stadium of [new Stadium(8, 8), StadiumGenerator.generate(1), StadiumGenerator.generate(77)])
            for (const side of [Side.White, Side.Black]) {
                const setup = MatchSetup.hotseat(stadium);
                const baseline = ArmyBuilder.plan(setup, Library, side, new SeededRandom(5), (d) => d.id !== id);
                expect(baseline.some((d) => d.pieceId === id)).toBe(false);

                const swapped = withFeatured(baseline, Library.get(id), Library);
                expect(swapped).not.toBeNull();
                const { army, surplus } = swapped!;
                expect(army.filter((d) => d.pieceId === id)).toHaveLength(1);
                expect(surplus).toBeGreaterThanOrEqual(0);
                const cost = (ds: readonly Deploy[]): number => ds.reduce((n, d) => n + Library.get(d.pieceId).cost, 0);
                expect(cost(baseline)).toBe(cost(army) + surplus);
                expect(army.filter((d) => Library.get(d.pieceId).royal)).toHaveLength(1);
                expect(army.filter((d) => MatchState.isElite(Library.get(d.pieceId))).length).toBeLessThanOrEqual(1);

                const state = MatchState.create(setup, Library); // the swapped army must deploy and ready up legally
                for (const d of army) {
                    expect(state.deployError(d)).toBeNull();
                    state.applyDeploy(d);
                }
                expect(state.readyError(side)).toBeNull();
            }
    });

    it('CpuNeverDeploysABannedPiece', () => {
        const s = matchWithMana(10, W('king', 4, 0), B('king', 4, 7));
        const cpu = new CpuPlayer(30_000, 2, (_, d) => d.id === 'pawn');
        for (let ply = 0; ply < 6 && s.result === null; ply++) {
            const action = cpu.chooseAction(s);
            if (action.deploy !== null) expect(action.deploy.pieceId).toBe('pawn');
            action.applyTo(s);
        }
    });
});
