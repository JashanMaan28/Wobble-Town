// The CPU player. Plain functions over rules.ts, so it is tested on its own and runs the same everywhere.
//
//   easy    picks almost at random, but grabs captures (the bigger the better) and takes a mate in one when it sees it
//   normal  looks two half-moves ahead (alpha-beta) counting material, with a little noise so games differ
//   hard    looks three half-moves ahead (alpha-beta, deepening one level at a time) with piece-square tables and a
//           short capture search at the end, so it doesn't leave pieces hanging
//
// The search is cut into slices: Thinker.step() searches root moves until its slice of time is used up and then
// returns, so the match can call it once a frame and the screen never freezes. Total thinking is capped (BUDGET_MS);
// when the time runs out it plays the best move of the deepest search it finished.

import {
    BISHOP, KING, KNIGHT, PAWN, QUEEN, ROOK, BLACK_BIT, inCheck, isLegal, legalMoves, make, pseudoMoves, unmake, clonePosition,
    type Move, type Position,
} from './rules';

export type Level = 'easy' | 'normal' | 'hard';

/** most milliseconds of searching for one move */
export const BUDGET_MS = 280;
const MATE = 100000;
const VALUE = [0, 100, 320, 330, 500, 900, 0];

// ---------- piece-square tables, made from simple rules (from White's side; Black's are mirrored) ----------

/** 0 in the middle four squares, 3 in the corners */
const centre = (sq: number) => Math.max(Math.abs((sq & 7) - 3.5), Math.abs((sq >> 3) - 3.5)) - 0.5;
const PST: number[][] = [[]];
const KING_END: number[] = [];
for (let k = 1; k <= 6; k++) PST[k] = [];
for (let sq = 0; sq < 64; sq++) {
    const f = sq & 7, r = sq >> 3, c = centre(sq);
    const midFile = f === 3 || f === 4;
    PST[PAWN]![sq] = [0, 0, 4, 10, 22, 36, 60, 0][r]! + (midFile && (r === 3 || r === 4) ? 14 : 0) - (midFile && r === 1 ? 8 : 0);
    PST[KNIGHT]![sq] = 18 - c * 12;
    PST[BISHOP]![sq] = 9 - c * 6;
    PST[ROOK]![sq] = (r === 6 ? 16 : 0) + (f === 3 || f === 4 ? 4 : 0);
    PST[QUEEN]![sq] = 5 - c * 3;
    // early on the king hides on the back rank, near a corner
    PST[KING]![sq] = r === 0 ? [18, 26, 8, -4, -4, 8, 28, 18][f]! : -14 * r;
    // in the endgame it walks to the middle
    KING_END[sq] = 24 - c * 14;
}
const mirror = (sq: number) => sq ^ 56;

/** how good the position is for the side to move, in hundredths of a pawn */
export function evaluate(p: Position, tables = true): number {
    const b = p.board;
    let score = 0, heavy = 0;
    if (tables) for (let sq = 0; sq < 64; sq++) { const k = b[sq]! & 7; if (k >= KNIGHT && k <= QUEEN) heavy += VALUE[k]!; }
    const end = heavy <= 1600;
    for (let sq = 0; sq < 64; sq++) {
        const x = b[sq]!;
        if (!x) continue;
        const k = x & 7, black = x & BLACK_BIT, s = black ? mirror(sq) : sq;
        let v = VALUE[k]!;
        if (tables) v += k === KING && end ? KING_END[s]! : PST[k]![s]!;
        score += black ? -v : v;
    }
    return p.turn === 'w' ? score : -score;
}

/** captures first, the biggest victim taken by the smallest attacker; promotions with them */
function order(list: Move[], first?: Move | null): Move[] {
    const key = (m: Move) => (first && m.from === first.from && m.to === first.to && m.promo === first.promo ? 1e6 : 0)
        + (m.cap ? 10 * VALUE[m.cap & 7]! - VALUE[m.piece & 7]! / 10 + 1000 : 0) + (m.promo ? VALUE[m.promo]! : 0);
    return list.map((m) => [key(m), m] as const).sort((a, b) => b[0] - a[0]).map((x) => x[1]);
}

interface Settings { depth: number; tables: boolean; quiesce: number; noise: number }
const LEVELS: Record<Exclude<Level, 'easy'>, Settings> = {
    normal: { depth: 2, tables: false, quiesce: 0, noise: 30 },
    hard: { depth: 3, tables: true, quiesce: 4, noise: 4 },
};

class Search {
    nodes = 0;
    constructor(readonly p: Position, readonly s: Settings) {}

    score(): number { return evaluate(this.p, this.s.tables); }

    quiesce(alpha: number, beta: number, left: number): number {
        this.nodes++;
        const stand = this.score();
        if (left <= 0 || stand >= beta) return stand >= beta ? beta : stand;
        if (stand > alpha) alpha = stand;
        for (const m of order(pseudoMoves(this.p, true))) {
            if (!isLegal(this.p, m)) continue;
            const u = make(this.p, m);
            const v = -this.quiesce(-beta, -alpha, left - 1);
            unmake(this.p, m, u);
            if (v >= beta) return beta;
            if (v > alpha) alpha = v;
        }
        return alpha;
    }

    negamax(depth: number, alpha: number, beta: number, ply: number): number {
        this.nodes++;
        if (depth <= 0) return this.s.quiesce ? this.quiesce(alpha, beta, this.s.quiesce) : this.score();
        let any = false;
        for (const m of order(pseudoMoves(this.p))) {
            if (!isLegal(this.p, m)) continue;
            any = true;
            const u = make(this.p, m);
            const v = -this.negamax(depth - 1, -beta, -alpha, ply + 1);
            unmake(this.p, m, u);
            if (v >= beta) return beta;
            if (v > alpha) alpha = v;
        }
        if (!any) return inCheck(this.p) ? -MATE + ply : 0;
        return alpha;
    }
}

/** easy: a mate in one if there is one, often a capture (bigger first), otherwise anything */
function easyMove(p: Position, rnd: () => number): Move {
    const list = legalMoves(p);
    const q = clonePosition(p);
    for (const m of list) {
        const u = make(q, m);
        const mate = legalMoves(q).length === 0 && inCheck(q);
        unmake(q, m, u);
        if (mate && rnd() < 0.7) return m;
    }
    const caps = list.filter((m) => m.cap).sort((a, b) => VALUE[b.cap & 7]! - VALUE[a.cap & 7]!);
    if (caps.length && rnd() < 0.65) return caps[Math.floor(rnd() * Math.min(2, caps.length))]!;
    return list[Math.floor(rnd() * list.length)]!;
}

/** thinks about one move, a slice at a time */
export class Thinker {
    /** the move to play (the best found so far); null only when there are no legal moves */
    best: Move | null = null;
    done = false;
    /** milliseconds spent so far */
    spent = 0;
    private root: Move[] = [];
    private search: Search | null = null;
    private depth = 1;
    private i = 0;
    private alpha = -Infinity;
    private bestNow: Move | null = null;
    private scores: number[] = [];

    constructor(pos: Position, readonly level: Level, private rnd: () => number = Math.random, private budget = BUDGET_MS) {
        const p = clonePosition(pos);
        this.root = legalMoves(p);
        if (this.root.length <= 1 || level === 'easy') {
            this.best = this.root.length ? (level === 'easy' ? easyMove(p, rnd) : this.root[0]!) : null;
            this.done = true;
            return;
        }
        this.search = new Search(p, LEVELS[level]);
        this.root = order(this.root);
        this.best = this.root[0]!;
    }

    /** search for up to `sliceMs`; true once a move is chosen */
    step(sliceMs = 10): boolean {
        if (this.done || !this.search) return true;
        const t0 = now(), s = this.search;
        while (now() - t0 < sliceMs) {
            const m = this.root[this.i]!;
            const u = make(s.p, m);
            // a bit of noise at the root so the same position doesn't always get the same answer
            const v = -s.negamax(this.depth - 1, -Infinity, this.alpha === -Infinity ? Infinity : -this.alpha + s.s.noise, 1) + (this.rnd() - 0.5) * s.s.noise;
            unmake(s.p, m, u);
            this.scores[this.i] = v;
            if (v > this.alpha) { this.alpha = v; this.bestNow = m; }
            this.i++;
            if (this.i >= this.root.length) {
                // this depth is finished: its best move is the answer so far, and the next depth looks at it first
                this.best = this.bestNow ?? this.best;
                const sc = this.scores;
                this.root = this.root.map((x, k) => [sc[k] ?? -Infinity, x] as const).sort((a, b) => b[0] - a[0]).map((x) => x[1]);
                if (this.depth >= s.s.depth || this.alpha >= MATE - 100) { this.finish(t0); return true; }
                this.depth++; this.i = 0; this.alpha = -Infinity; this.bestNow = null; this.scores = [];
            }
            if (this.spent + (now() - t0) >= this.budget) {
                // out of time. This depth searched the last answer first, so whatever it found best so far is at least as good
                if (this.bestNow && this.i > 0) this.best = this.bestNow;
                this.finish(t0);
                return true;
            }
        }
        this.spent += now() - t0;
        return false;
    }

    private finish(t0: number): void {
        this.spent += now() - t0;
        this.done = true;
        this.search = null;
    }
}

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** think about one move all at once (tests, and anywhere a short pause is fine) */
export function thinkNow(p: Position, level: Level, rnd: () => number = Math.random, budget = BUDGET_MS): Move | null {
    const t = new Thinker(p, level, rnd, budget);
    while (!t.step(50)) { /* keep going */ }
    return t.best;
}

/** should the CPU take a draw? Only when it is behind by about a pawn or more. */
export function botTakesDraw(p: Position, botIsWhite: boolean): boolean {
    const forWhite = evaluate({ ...p, turn: 'w' }, false);
    return (botIsWhite ? forWhite : -forWhite) <= -100;
}
