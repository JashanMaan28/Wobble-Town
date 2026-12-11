// What a client checks before believing the network about clocks and endings. Moves themselves are checked by the
// rules (rules.ts) and by who may make them (match.ts); these are the numbers and results that come with them.
//
// - A mover's clock: they say how much time they had left when they moved. I take it, but never more than they had
//   when their turn began, nor much more than my own count (a little more is latency: they saw the turn start later).
// - Running out of time: the sim says so. The side out of time must be the side to move, after the first move (the
//   clocks don't run before it), and my own count must agree, give or take latency. If my count still has time, the
//   claim waits until my clock runs out too (an honest sim with a slow link); a lie never comes true.
// - A snapshot's result: the results that follow from the moves (mate, stalemate, the draws) come from replaying them,
//   never from the snapshot. A player only takes a snapshot with none of their own moves in it, and never one that
//   says they resigned, ran out of time, left or agreed to a draw: they'd know.

import { other, type Color, type Game, type Result } from './rules';

/** how much more time a mover may say they have than my count of their clock (ms): the latency both ways */
export const CLOCK_SLACK_MS = 3000;
/** how much time my count may still show when the sim says a clock ran out (ms) */
export const TIME_TOLERANCE_MS = 3000;
/** how far ahead of the current half-move a move may arrive and wait its turn */
export const PENDING_AHEAD = 4;
/** the most half-moves a snapshot may hold (the fifty-move rule ends any game long before) */
export const MAX_PLIES = 6000;

const WHYS: ReadonlySet<string> = new Set(['mate', 'stalemate', 'material', 'repetition', 'fifty', 'resign', 'agreed', 'time', 'left']);
/** results that come from the moves alone: a replay finds them, a snapshot can't add them */
const FROM_MOVES: ReadonlySet<string> = new Set(['mate', 'stalemate', 'repetition', 'fifty']);

/** the mover's clock after their move, from what they say (`claimed`), what they had when their turn began, and my count */
export function moverClock(claimed: number, atTurnStart: number, local: number): number {
    if (!Number.isFinite(claimed) || claimed < 0) return local;
    return Math.max(0, Math.min(claimed, atTurnStart, local + CLOCK_SLACK_MS));
}

/** may a move numbered n wait for the ones before it? (`ply` = moves played so far) */
export const mayWait = (n: number, ply: number): boolean => n > ply && n <= ply + PENDING_AHEAD;

/** the side to move at half-move n */
export const sideAt = (n: number): Color => (n % 2 === 0 ? 'w' : 'b');

/**
 * The sim says `loser` ran out of time. yes = it did; later = my count still has time (wait for it to run out);
 * no = it can't have (not their turn, no clock, the clocks haven't started).
 */
export function timeLoss(g: Game, loser: Color, clockMs: number, localLeft: number): 'yes' | 'later' | 'no' {
    if (clockMs <= 0 || g.over || g.moves.length < 1 || loser !== g.turn) return 'no';
    return localLeft > TIME_TOLERANCE_MS ? 'later' : 'yes';
}

/** is this a well-formed result? */
export function isResult(r: unknown): r is Result {
    if (!r || typeof r !== 'object' || Array.isArray(r)) return false;
    const o = r as Record<string, unknown>;
    return (o.winner === null || o.winner === 'w' || o.winner === 'b') && typeof o.why === 'string' && WHYS.has(o.why);
}

/** may a player (`mine`) load a snapshot with these moves? Not one with any move of their own in it */
export function snapFitsPlayer(plies: number, mine: Color): boolean {
    return mine === 'w' ? plies === 0 : plies <= 1;
}

/**
 * May the result a snapshot says stand on the game `g` replayed from its moves? `mine` = my colour (null watching),
 * `clocks` = the snapshot's clocks (ms), `clockMs` = the time control (0 = none).
 */
export function snapResultOk(g: Game, r: unknown, mine: Color | null, clocks: { w: number; b: number }, clockMs: number): r is Result {
    if (!isResult(r) || g.over || FROM_MOVES.has(r.why)) return false;
    const loser = r.winner ? other(r.winner) : null;
    switch (r.why) {
        case 'time':
            // only the side to move can run out, after the first move, with a clock that is (about) empty
            return !!r.winner && clockMs > 0 && g.moves.length >= 1 && loser === g.turn && loser !== mine && clocks[loser] <= TIME_TOLERANCE_MS;
        case 'material':
            // a time-out against a side that can't mate: a draw, only once the clocks run
            return r.winner === null && clockMs > 0 && g.moves.length >= 1;
        case 'resign':
        case 'left':
            return !!r.winner && loser !== mine;
        case 'agreed':
            return r.winner === null && !mine;
        default:
            return false;
    }
}
