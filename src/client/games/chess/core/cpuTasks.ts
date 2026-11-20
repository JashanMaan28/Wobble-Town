import { ArmyBuilder } from './ai/armyBuilder';
import { CpuPlayer, type Clock } from './ai/cpuPlayer';
import { defaultLibrary } from './data';
import { InvalidOperationError } from './errors';
import { actionToCommand, armyCommand, replay, setupFromJson, type ArmyCommand, type MatchCommand, type MatchLog, type MatchSetupJson } from './matchCommands';
import type { PieceLibrary } from './pieces/pieceLibrary';
import { MatchSetup } from './rules/matchSetup';
import type { MatchState } from './rules/matchState';
import { SeededRandom } from './seededRandom';
import type { Side } from './side';

// The CPU as plain functions over serializable inputs, so a Web Worker (cpu.worker.ts) or a test can run it.

export interface CpuOptions {
    /** Wall-clock budget per move; the C# game's CPU uses 1200. */
    readonly budgetMs?: number;
    /** Deepest iteration of the search; 8 by default. With a huge budget the choice depends only on this. */
    readonly maxDepth?: number;
    /** Time source; performance.now by default. */
    readonly clock?: Clock;
}

export interface CpuChoice {
    readonly command: MatchCommand;
    /** Depth of the last full search iteration. */
    readonly depth: number;
}

/** The CPU's action for `side` (which must be the side to move) in the match the log rebuilds. */
export function cpuChooseAction(log: MatchLog, side: Side, options: CpuOptions = {}, library: PieceLibrary = defaultLibrary()): CpuChoice {
    return cpuChooseActionFor(replay(log, library), side, options);
}

/** The same, from a state already at hand (never changed). */
export function cpuChooseActionFor(state: MatchState, side: Side, options: CpuOptions = {}): CpuChoice {
    if (state.toMove !== side) throw new InvalidOperationError(`It is ${state.toMove}'s turn, not ${side}'s.`);
    const cpu = new CpuPlayer(options.budgetMs ?? 1200, options.maxDepth ?? 8, null, options.clock);
    const action = cpu.chooseAction(state);
    return { command: actionToCommand(action, side), depth: cpu.lastDepth };
}

/** The CPU's hidden opening army for `side`, as an `army` command. Same setup + seed, same army as the C# game. */
export function cpuPlanArmy(setup: MatchSetupJson | MatchSetup, side: Side, seed: number | bigint, library: PieceLibrary = defaultLibrary()): ArmyCommand {
    const s = setup instanceof MatchSetup ? setup : setupFromJson(setup);
    return armyCommand(side, ArmyBuilder.plan(s, library, side, new SeededRandom(seed)));
}

/** What the main thread posts to cpu.worker.ts. `id` comes back on the answer. */
export type CpuRequest =
    | { readonly id: number; readonly kind: 'action'; readonly log: MatchLog; readonly side: Side; readonly budgetMs?: number; readonly maxDepth?: number }
    | { readonly id: number; readonly kind: 'army'; readonly setup: MatchSetupJson; readonly side: Side; readonly seed: number };

/** What cpu.worker.ts posts back. */
export type CpuResponse =
    | { readonly id: number; readonly kind: 'action'; readonly command: MatchCommand; readonly depth: number }
    | { readonly id: number; readonly kind: 'army'; readonly command: ArmyCommand }
    | { readonly id: number; readonly kind: 'error'; readonly message: string };

/** Answers one request (what the worker runs for each message). Never throws: failures come back as `error`. */
export function handleCpuRequest(req: CpuRequest, library: PieceLibrary = defaultLibrary()): CpuResponse {
    try {
        if (req.kind === 'army') return { id: req.id, kind: 'army', command: cpuPlanArmy(req.setup, req.side, req.seed, library) };
        const choice = cpuChooseAction(req.log, req.side, { budgetMs: req.budgetMs, maxDepth: req.maxDepth }, library);
        return { id: req.id, kind: 'action', command: choice.command, depth: choice.depth };
    } catch (e) {
        return { id: req.id, kind: 'error', message: e instanceof Error ? e.message : String(e) };
    }
}
