import type { Coord } from '../board/coord';
import { Deploy } from '../commands/deploy';
import { ArgumentError, InvalidOperationError } from '../errors';
import type { PieceDefinition } from '../pieces/pieceDefinition';
import type { PieceLibrary } from '../pieces/pieceLibrary';
import type { MatchSetup } from '../rules/matchSetup';
import { MatchState } from '../rules/matchState';
import type { SeededRandom } from '../seededRandom';
import { Side } from '../side';
import { ordinal } from './cpuPlayer';

const RESERVE_SHARE = 0.2;
const PAWN_SHARE = 0.25; // of the spend, roughly a pawn screen

/**
 * Plans the CPU's opening army from the match setup alone, never the opponent's (hidden) deployment.
 * King at the back centre, a pawn screen on the front rank, then a varied mix of pieces, keeping ~20% of the
 * mana in reserve for mid-match deploys (but always meeting the opening spend minimum).
 */
export const ArmyBuilder = {
    /** @param allow Optional filter on which non-royal pieces may be used (the balance simulator bans the piece under test). */
    plan(setup: MatchSetup, library: PieceLibrary, side: Side, rng: SeededRandom, allow?: ((def: PieceDefinition) => boolean) | null): Deploy[] {
        const allowed = allow ?? (() => true);
        const stadium = setup.stadium;
        const fwd = (c: Coord): number => (side === Side.White ? c.y : stadium.height - 1 - c.y); // 0 = own back rank
        const fromCentre = (c: Coord): number => Math.abs(c.x - (stadium.width - 1) / 2);

        const free = new Map<number, Coord>(stadium.zone(side).map((c) => [c.key, c]));
        const plan: Deploy[] = [];
        let mana = setup.startingMana;
        const reserve = clamp(roundHalfEven(mana * RESERVE_SHARE), 0, mana - setup.openingSpend);
        let spendable = mana - reserve;

        const take = (def: PieceDefinition, at: Coord): boolean => {
            if (def.cost > spendable || !free.delete(at.key)) return false;
            plan.push(new Deploy(side, def.id, at));
            spendable -= def.cost;
            mana -= def.cost;
            return true;
        };

        // Back rank first, centre first; the king goes in the most sheltered tile available.
        const backFirst = (): Coord[] => [...free.values()].sort((a, b) => fwd(a) - fwd(b) || fromCentre(a) - fromCentre(b) || a.x - b.x);
        const kings = library.all.filter((d) => d.royal);
        if (kings.length !== 1) throw new InvalidOperationError('The piece library needs exactly one royal piece.');
        take(kings[0]!, backFirst()[0]!);

        // Pawn screen across the front rank (or the most forward free tiles), centre outwards.
        const pawn = library.tryGet('pawn');
        if (pawn && pawn.cost > 0 && allowed(pawn)) {
            const count = Math.trunc(spendable * PAWN_SHARE / pawn.cost);
            const screen = [...free.values()].sort((a, b) => fwd(b) - fwd(a) || fromCentre(a) - fromCentre(b) || a.x - b.x);
            for (const c of screen.slice(0, Math.max(0, count))) take(pawn, c);
        }

        // A varied mix: favour value, discount types already taken, a little randomness so armies differ.
        const pieces = library.all.filter((d) => !d.royal && d.id !== 'pawn' && d.cost > 0 && allowed(d)).slice().sort((a, b) => ordinal(a.id, b.id));
        const taken = new Map<string, number>();
        while (free.size > 0) {
            const hasElite = plan.some((p) => MatchState.isElite(library.get(p.pieceId)));
            const affordable = pieces.filter((d) => d.cost <= spendable && !(MatchState.isElite(d) && hasElite));
            if (affordable.length === 0) break;
            let pick: PieceDefinition | null = null;
            let best = -Infinity;
            for (const d of affordable) { // LINQ MaxBy: one random draw per candidate, first of equal scores wins
                const score = d.cost / (1.0 + 1.5 * (taken.get(d.id) ?? 0)) * (0.8 + 0.4 * rng.next(0, 1000) / 1000.0);
                if (pick === null || score > best) { pick = d; best = score; }
            }
            take(pick!, backFirst()[0]!);
            taken.set(pick!.id, (taken.get(pick!.id) ?? 0) + 1);
        }

        // Never fall short of the opening minimum: top up with the cheapest pieces.
        spendable += reserve;
        const cheapest = library.all.filter((d) => !d.royal && !MatchState.isElite(d) && allowed(d)).slice()
            .sort((a, b) => a.cost - b.cost || ordinal(a.id, b.id));
        while (setup.startingMana - mana < setup.openingSpend && free.size > 0) {
            const filler = cheapest.find((d) => d.cost <= spendable);
            if (!filler || !take(filler, backFirst()[0]!)) break;
        }

        return plan;
    },
} as const;

/** C# Math.Round: halves go to the even neighbour. */
export function roundHalfEven(v: number): number {
    const r = Math.round(v);
    return Math.abs(v - Math.trunc(v)) === 0.5 && r % 2 !== 0 ? r - 1 : r;
}

/** C# Math.Clamp, which throws when max < min. */
function clamp(v: number, min: number, max: number): number {
    if (max < min) throw new ArgumentError(`'${min}' cannot be greater than ${max}.`);
    return Math.min(max, Math.max(min, v));
}
