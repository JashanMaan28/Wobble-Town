import type { Deploy } from '../commands/deploy';
import type { Move } from '../commands/move';
import type { MatchEvent } from '../events/matchEvents';
import type { MatchState } from '../rules/matchState';

/** One turn's worth of action: a move or a mid-match deploy (exactly one is set). */
export class CpuAction {
    constructor(readonly move: Move | null, readonly deploy: Deploy | null) {}

    /** C# implicit conversion from Move. */
    static fromMove(m: Move): CpuAction {
        return new CpuAction(m, null);
    }

    /** C# implicit conversion from Deploy. */
    static fromDeploy(d: Deploy): CpuAction {
        return new CpuAction(null, d);
    }

    applyTo(state: MatchState): MatchEvent[] {
        return this.move !== null ? state.applyMove(this.move) : state.applyDeploy(this.deploy!);
    }

    equals(other: CpuAction | null | undefined): boolean {
        if (other == null) return false;
        if (this.move !== null) return other.move !== null && this.move.equals(other.move);
        return other.move === null && (this.deploy === null ? other.deploy === null : this.deploy.equals(other.deploy));
    }

    toString(): string {
        return this.move !== null ? `${this.move.from}->${this.move.to}` : `deploy ${this.deploy!.pieceId} at ${this.deploy!.at}`;
    }
}
