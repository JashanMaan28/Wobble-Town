import type { PieceDefinition } from '../pieces/pieceDefinition';
import type { MatchState } from '../rules/matchState';
import { opponent, Side } from '../side';

const PAWN_VALUE = 100;
const MANA_VALUE = 100;         // at par with piece value: deploying is materially neutral, so the CPU
                                // deploys for tactics/position, not by default (keeps its reserve)
const CENTRE_BONUS = 4;         // per step closer to the centre, non-royal pieces
const PAWN_ADVANCE_BONUS = 8;   // per rank advanced
const KING_GUARD_BONUS = 10;    // per friendly piece next to the king

/**
 * Static score of a position in centipawns, from the side to move's point of view. Cheap on purpose: the search
 * sees tactics (captures, shadow zones, perks), so this only needs material and a few positional nudges.
 */
export const Evaluator = {
    pawnValue: PAWN_VALUE,

    /** Material value of a piece type, used by evaluation and move ordering. */
    value(def: PieceDefinition): number {
        return def.royal ? 0 : Math.max(def.cost, 1) * PAWN_VALUE;
    },

    evaluate(state: MatchState): number {
        let score = 0;
        const s = state.stadium;
        const cx = (s.width - 1) / 2, cy = (s.height - 1) / 2;
        const pieces = state.pieces;

        for (const p of pieces) {
            let v = 0;
            if (p.definition.royal) {
                for (const other of pieces)
                    if (other.side === p.side && other !== p && Math.abs(other.position.x - p.position.x) <= 1 && Math.abs(other.position.y - p.position.y) <= 1)
                        v += KING_GUARD_BONUS;
            } else {
                v += Math.trunc(Evaluator.value(p.definition) * p.hp / p.maxHp);
                const fromCentre = Math.abs(p.position.x - cx) + Math.abs(p.position.y - cy);
                v += Math.trunc((s.width + s.height) / 2 - fromCentre) * CENTRE_BONUS;
                if (p.definition.id === 'pawn')
                    v += (p.side === Side.White ? p.position.y : s.height - 1 - p.position.y) * PAWN_ADVANCE_BONUS;
            }
            score += p.side === state.toMove ? v : -v;
        }

        score += (state.mana(state.toMove) - state.mana(opponent(state.toMove))) * MANA_VALUE;
        return score;
    },
} as const;
