import type { Side } from '../side';

/** Winner is null for a draw; `reason` says why (null = a win or a plain no-legal-action draw). */
export class MatchResult {
    constructor(readonly winner: Side | null, readonly reason: string | null = null) {}

    equals(other: MatchResult | null | undefined): boolean {
        return other != null && other.winner === this.winner && other.reason === this.reason;
    }
}
