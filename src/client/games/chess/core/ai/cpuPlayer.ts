import { Deploy } from '../commands/deploy';
import type { Move } from '../commands/move';
import { InvalidOperationError } from '../errors';
import type { PieceDefinition } from '../pieces/pieceDefinition';
import { MatchPhase } from '../rules/matchPhase';
import type { MatchResult } from '../rules/matchResult';
import type { MatchState } from '../rules/matchState';
import { Side } from '../side';
import { CpuAction } from './cpuAction';
import { Evaluator } from './evaluator';

const WIN = 1_000_000;
const QUIESCENCE_DEPTH = 4;
const DEPLOY_TILES_PER_PIECE = 3;
const INT_MAX = 2147483647;

export type MayDeploy = (side: Side, def: PieceDefinition) => boolean;

/** Milliseconds from any fixed point; performance.now by default. */
export type Clock = () => number;

const defaultClock: Clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/**
 * CPU opponent: iterative-deepening negamax with alpha-beta pruning over moves and mid-match deploys, plus a
 * capture-only quiescence search so it doesn't stop looking in the middle of an exchange. Works on clones, so the
 * match passed in is never changed. Rules quirks it relies on: capturing the king wins outright (no check rule),
 * and no legal action is a draw. Docs: docs/ARCHITECTURE.md (CPU opponent) in the CAG repo.
 *
 * `budgetMs` is wall-clock time, read from `clock` (injectable for tests and replays). `mayDeploy` optionally
 * restricts which piece types a side may deploy mid-match; it applies to both sides inside the search.
 */
export class CpuPlayer {
    private start = 0;
    private outOfTime = false;
    private mayStop = false; // false during depth 1, which always finishes so there is a legal answer

    /** Depth reached by the last chooseAction call (for tests and tuning). */
    lastDepth = 0;

    constructor(
        readonly budgetMs: number,
        readonly maxDepth: number = 8,
        private readonly mayDeploy: MayDeploy | null = null,
        private readonly clock: Clock = defaultClock,
    ) {}

    /** The game's own CPU: 1.2 seconds a move. */
    static get default(): CpuPlayer {
        return new CpuPlayer(1200);
    }

    private elapsed(): number {
        return this.clock() - this.start;
    }

    chooseAction(state: MatchState): CpuAction {
        if (state.result !== null || state.phase !== MatchPhase.Play) throw new InvalidOperationError('Nothing to choose: not in play.');
        const actions = actionsWith(state, this.mayDeploy);
        if (actions.length === 0) throw new InvalidOperationError('No legal action.');

        this.start = this.clock();
        this.outOfTime = false;
        this.lastDepth = 0;
        let best = actions[0]!;
        for (let depth = 1; depth <= this.maxDepth; depth++) {
            this.mayStop = depth > 1;
            const [move] = this.root(state, actions, depth);
            if (this.outOfTime) break; // a cut-off iteration can't be trusted; keep the last complete one
            best = move;
            this.lastDepth = depth;
            // Search the previous best first next time: it makes alpha-beta cut far more.
            const i = actions.findIndex((a) => a.equals(best));
            if (i >= 0) actions.splice(i, 1);
            actions.unshift(best);
            if (this.elapsed() > this.budgetMs / 2) break; // the next depth would not finish in time
        }
        return best;
    }

    private root(state: MatchState, actions: CpuAction[], depth: number): [CpuAction, number] {
        let alpha = -WIN - 1;
        const beta = WIN + 1;
        let best = actions[0]!;
        for (const action of actions) {
            const score = -this.search(child(state, action), depth - 1, -beta, -alpha, 1);
            if (this.outOfTime) break;
            if (score > alpha) { alpha = score; best = action; }
        }
        return [best, alpha];
    }

    private search(state: MatchState, depth: number, alpha: number, beta: number, ply: number): number {
        if (state.result !== null) return terminal(state, state.result, ply);
        if (depth <= 0) return this.quiesce(state, alpha, beta, QUIESCENCE_DEPTH, ply);
        if (this.timeUp()) return 0;

        const actions = actionsWith(state, this.mayDeploy);
        if (actions.length === 0) return 0;
        for (const action of actions) {
            const score = -this.search(child(state, action), depth - 1, -beta, -alpha, ply + 1);
            if (this.outOfTime) return 0;
            if (score >= beta) return beta;
            if (score > alpha) alpha = score;
        }
        return alpha;
    }

    /** Only captures, so a quiet-looking leaf isn't really mid-exchange. Standing pat is allowed. */
    private quiesce(state: MatchState, alpha: number, beta: number, depth: number, ply: number): number {
        if (state.result !== null) return terminal(state, state.result, ply);
        const stand = Evaluator.evaluate(state);
        if (depth === 0 || stand >= beta) return stand;
        if (stand > alpha) alpha = stand;
        if (this.timeUp()) return alpha;

        for (const move of captures(state)) {
            const score = -this.quiesce(childMove(state, move), -beta, -alpha, depth - 1, ply + 1);
            if (this.outOfTime) return alpha;
            if (score >= beta) return beta;
            if (score > alpha) alpha = score;
        }
        return alpha;
    }

    private timeUp(): boolean {
        if (this.mayStop && this.elapsed() > this.budgetMs) this.outOfTime = true;
        return this.outOfTime;
    }

    /** All moves plus a few sensible deploys, best-looking first (captures by victim value, then quiet moves, then deploys). */
    static actionsFor(state: MatchState): CpuAction[] {
        return actionsWith(state, null);
    }
}

/** The side that just moved ended the match; score it from the side to move. Faster wins score higher. */
function terminal(state: MatchState, result: MatchResult, ply: number): number {
    return result.winner === null ? 0 : result.winner === state.toMove ? WIN - ply : -WIN + ply;
}

function child(state: MatchState, action: CpuAction): MatchState {
    const c = state.clone();
    action.applyTo(c);
    return c;
}

function childMove(state: MatchState, move: Move): MatchState {
    const c = state.clone();
    c.applyMove(move);
    return c;
}

function actionsWith(state: MatchState, mayDeploy: MayDeploy | null): CpuAction[] {
    const moves = state.legalMoves()
        .map((m) => ({ action: CpuAction.fromMove(m), order: captureOrder(state, m) }))
        .sort((a, b) => b.order - a.order) // stable, like LINQ OrderByDescending
        .map((x) => x.action);
    moves.push(...deploys(state, mayDeploy));
    return moves;
}

function captures(state: MatchState): Move[] {
    return state.legalMoves()
        .filter((m) => state.at(m.to) !== null)
        .map((m) => ({ m, order: captureOrder(state, m) }))
        .sort((a, b) => b.order - a.order)
        .map((x) => x.m);
}

/** Most valuable victim first, least valuable attacker as tie-break; quiet moves score 0. King captures first of all. */
function captureOrder(state: MatchState, m: Move): number {
    const victim = state.at(m.to);
    if (victim === null) return 0;
    if (victim.definition.royal) return INT_MAX;
    return Evaluator.value(victim.definition) * 10 - Math.trunc(Evaluator.value(state.at(m.from)!.definition) / 10) + 1;
}

/**
 * Deploys are a big branching factor (every piece type x every free zone tile), so only the most forward,
 * central tiles are tried per affordable piece type.
 */
function deploys(state: MatchState, mayDeploy: MayDeploy | null): CpuAction[] {
    const side = state.toMove;
    const s = state.stadium;
    const centre = (s.width - 1) / 2;
    const tiles = s.zone(side).filter((c) => state.at(c) === null)
        .map((c) => ({ c, fwd: side === Side.White ? c.y : s.height - 1 - c.y, off: Math.abs(c.x - centre) }))
        .sort((a, b) => b.fwd - a.fwd || a.off - b.off)
        .map((x) => x.c);
    const out: CpuAction[] = [];
    if (tiles.length === 0) return out;
    for (const def of affordableTypes(state, side)) {
        if (mayDeploy !== null && !mayDeploy(side, def)) continue;
        for (const at of tiles.slice(0, DEPLOY_TILES_PER_PIECE)) {
            const d = new Deploy(side, def.id, at);
            if (state.deployError(d) === null) out.push(CpuAction.fromDeploy(d));
        }
    }
    return out;
}

function affordableTypes(state: MatchState, side: Side): PieceDefinition[] {
    const mana = state.mana(side);
    return state.library.all.filter((d) => !d.royal && d.cost <= mana)
        .slice()
        .sort((a, b) => b.cost - a.cost || ordinal(a.id, b.id));
}

/** Ordinal string order (C# sorted with the culture comparer; the two agree on lowercase ids like these). */
export function ordinal(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
}
