// The rules of chess as plain data and functions: the board, legal moves (check, castling, en passant,
// promotion), how a game ends (mate, stalemate, the draws) and move names (SAN). No three.js and no DOM,
// so it is tested on its own and every client runs exactly the same rules.
//
// Squares are numbered 0..63: a1 = 0, b1 = 1, ... h1 = 7, a2 = 8, ... h8 = 63 (file = sq & 7, rank = sq >> 3).
// A piece is a number: its kind (1..6) plus 8 when it is black; 0 is an empty square.

export const PAWN = 1, KNIGHT = 2, BISHOP = 3, ROOK = 4, QUEEN = 5, KING = 6;
export const BLACK_BIT = 8;

export type Color = 'w' | 'b';
export type Kind = typeof PAWN | typeof KNIGHT | typeof BISHOP | typeof ROOK | typeof QUEEN | typeof KING;

export const kindOf = (p: number): number => p & 7;
export const colorOf = (p: number): Color => (p & BLACK_BIT ? 'b' : 'w');
export const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');
export const fileOf = (sq: number): number => sq & 7;
export const rankOf = (sq: number): number => sq >> 3;
export const sqName = (sq: number): string => 'abcdefgh'[sq & 7]! + String((sq >> 3) + 1);
export function sqFrom(name: string): number {
    const f = name.charCodeAt(0) - 97, r = name.charCodeAt(1) - 49;
    return f >= 0 && f < 8 && r >= 0 && r < 8 && name.length === 2 ? r * 8 + f : -1;
}

/** castling rights, as bits */
export const WK = 1, WQ = 2, BK = 4, BQ = 8;

export interface Position {
    /** 64 squares, a1 first */
    board: number[];
    turn: Color;
    /** castling rights still left (WK | WQ | BK | BQ) */
    castle: number;
    /** the square a pawn just jumped over (where an en passant capture lands), or -1 */
    ep: number;
    /** half moves since the last capture or pawn move (the 50-move rule) */
    half: number;
    /** the move number, starting at 1 and going up after Black moves */
    full: number;
}

/** what a move does besides moving one piece */
export const F_NONE = 0, F_DOUBLE = 1, F_EP = 2, F_CASTLE_K = 3, F_CASTLE_Q = 4;

export interface Move {
    from: number;
    to: number;
    /** the kind a pawn becomes on the last rank (KNIGHT..QUEEN), or 0 */
    promo: number;
    flag: number;
    /** the piece taken (0 = none); for en passant it is the pawn beside */
    cap: number;
    /** the piece that moved */
    piece: number;
}

// ---------- tables made once ----------

const KNIGHT_TO: number[][] = [], KING_TO: number[][] = [];
/** RAYS[dir][sq]: the squares in that direction, nearest first. 0..3 straight (N S E W), 4..7 diagonal */
const RAYS: number[][][] = [[], [], [], [], [], [], [], []];
/** PAWN_HITS[0 white | 1 black][sq]: the squares a pawn there attacks */
const PAWN_HITS: number[][][] = [[], []];
const DIRS: [number, number][] = [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]];
/** which castling rights survive a move from or to this square */
const CASTLE_KEEP: number[] = [];

for (let sq = 0; sq < 64; sq++) {
    const f = sq & 7, r = sq >> 3;
    const on = (x: number, y: number) => x >= 0 && x < 8 && y >= 0 && y < 8;
    KNIGHT_TO[sq] = [];
    for (const [dx, dy] of [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]] as const) if (on(f + dx, r + dy)) KNIGHT_TO[sq]!.push((r + dy) * 8 + f + dx);
    KING_TO[sq] = [];
    for (const [dx, dy] of DIRS) if (on(f + dx, r + dy)) KING_TO[sq]!.push((r + dy) * 8 + f + dx);
    DIRS.forEach(([dx, dy], d) => {
        const ray: number[] = [];
        for (let x = f + dx, y = r + dy; on(x, y); x += dx, y += dy) ray.push(y * 8 + x);
        RAYS[d]![sq] = ray;
    });
    PAWN_HITS[0]![sq] = [];
    PAWN_HITS[1]![sq] = [];
    for (const dx of [-1, 1]) {
        if (on(f + dx, r + 1)) PAWN_HITS[0]![sq]!.push((r + 1) * 8 + f + dx);
        if (on(f + dx, r - 1)) PAWN_HITS[1]![sq]!.push((r - 1) * 8 + f + dx);
    }
    CASTLE_KEEP[sq] = 15;
}
CASTLE_KEEP[0] = 15 & ~WQ; CASTLE_KEEP[7] = 15 & ~WK; CASTLE_KEEP[4] = 15 & ~(WK | WQ);
CASTLE_KEEP[56] = 15 & ~BQ; CASTLE_KEEP[63] = 15 & ~BK; CASTLE_KEEP[60] = 15 & ~(BK | BQ);

// ---------- positions ----------

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const LETTERS = ' pnbrqk';

/** read a position from FEN; throws on nonsense */
export function fromFen(fen: string): Position {
    const [rows, turn, castle, ep, half, full] = fen.trim().split(/\s+/);
    const board = new Array<number>(64).fill(0);
    const ranks = (rows ?? '').split('/');
    if (ranks.length !== 8) throw new Error('bad FEN: ' + fen);
    ranks.forEach((row, i) => {
        let f = 0;
        const r = 7 - i;
        for (const ch of row) {
            if (/\d/.test(ch)) { f += Number(ch); continue; }
            const k = LETTERS.indexOf(ch.toLowerCase());
            if (k < 1 || f > 7) throw new Error('bad FEN: ' + fen);
            board[r * 8 + f] = k | (ch === ch.toLowerCase() ? BLACK_BIT : 0);
            f++;
        }
        if (f !== 8) throw new Error('bad FEN: ' + fen);
    });
    let c = 0;
    for (const ch of castle ?? '-') c |= ch === 'K' ? WK : ch === 'Q' ? WQ : ch === 'k' ? BK : ch === 'q' ? BQ : 0;
    return { board, turn: turn === 'b' ? 'b' : 'w', castle: c, ep: ep && ep !== '-' ? sqFrom(ep) : -1, half: Number(half) || 0, full: Number(full) || 1 };
}

export function toFen(p: Position): string {
    const rows: string[] = [];
    for (let r = 7; r >= 0; r--) {
        let row = '', gap = 0;
        for (let f = 0; f < 8; f++) {
            const x = p.board[r * 8 + f]!;
            if (!x) { gap++; continue; }
            if (gap) { row += gap; gap = 0; }
            const l = LETTERS[kindOf(x)]!;
            row += x & BLACK_BIT ? l : l.toUpperCase();
        }
        rows.push(row + (gap ? gap : ''));
    }
    const c = (p.castle & WK ? 'K' : '') + (p.castle & WQ ? 'Q' : '') + (p.castle & BK ? 'k' : '') + (p.castle & BQ ? 'q' : '');
    return `${rows.join('/')} ${p.turn} ${c || '-'} ${p.ep >= 0 ? sqName(p.ep) : '-'} ${p.half} ${p.full}`;
}

export const startPosition = (): Position => fromFen(START_FEN);
export const clonePosition = (p: Position): Position => ({ ...p, board: p.board.slice() });

// ---------- attacks ----------

/** is `sq` attacked by any piece of colour `by`? */
export function attacked(board: number[], sq: number, by: Color): boolean {
    const bit = by === 'b' ? BLACK_BIT : 0;
    // a pawn of `by` attacks sq from the squares a pawn of the other colour on sq would attack
    for (const s of PAWN_HITS[by === 'w' ? 1 : 0]![sq]!) if (board[s] === (PAWN | bit)) return true;
    for (const s of KNIGHT_TO[sq]!) if (board[s] === (KNIGHT | bit)) return true;
    for (const s of KING_TO[sq]!) if (board[s] === (KING | bit)) return true;
    for (let d = 0; d < 8; d++) {
        for (const s of RAYS[d]![sq]!) {
            const x = board[s]!;
            if (!x) continue;
            if ((x & BLACK_BIT) === bit) {
                const k = x & 7;
                if (k === QUEEN || (d < 4 ? k === ROOK : k === BISHOP)) return true;
            }
            break;
        }
    }
    return false;
}

export function kingSquare(board: number[], c: Color): number {
    const k = KING | (c === 'b' ? BLACK_BIT : 0);
    for (let i = 0; i < 64; i++) if (board[i] === k) return i;
    return -1;
}

export function inCheck(p: Position, c: Color = p.turn): boolean {
    const k = kingSquare(p.board, c);
    return k >= 0 && attacked(p.board, k, other(c));
}

// ---------- making moves ----------

export interface Undo { castle: number; ep: number; half: number; full: number }

const mv = (from: number, to: number, piece: number, cap: number, flag = F_NONE, promo = 0): Move => ({ from, to, piece, cap, flag, promo });

/** play a move on the position itself (fast, for searching). Give the returned Undo to unmake() to take it back. */
export function make(p: Position, m: Move): Undo {
    const u: Undo = { castle: p.castle, ep: p.ep, half: p.half, full: p.full };
    const b = p.board, bit = m.piece & BLACK_BIT;
    if (m.flag === F_EP) b[m.to + (bit ? 8 : -8)] = 0;
    b[m.to] = m.promo ? m.promo | bit : m.piece;
    b[m.from] = 0;
    if (m.flag === F_CASTLE_K) { b[m.from + 1] = b[m.from + 3]!; b[m.from + 3] = 0; }
    else if (m.flag === F_CASTLE_Q) { b[m.from - 1] = b[m.from - 4]!; b[m.from - 4] = 0; }
    p.castle &= CASTLE_KEEP[m.from]! & CASTLE_KEEP[m.to]!;
    p.ep = m.flag === F_DOUBLE ? (m.from + m.to) >> 1 : -1;
    p.half = (m.piece & 7) === PAWN || m.cap ? 0 : p.half + 1;
    if (bit) p.full++;
    p.turn = bit ? 'w' : 'b';
    return u;
}

export function unmake(p: Position, m: Move, u: Undo): void {
    const b = p.board, bit = m.piece & BLACK_BIT;
    b[m.from] = m.piece;
    if (m.flag === F_EP) { b[m.to] = 0; b[m.to + (bit ? 8 : -8)] = m.cap; }
    else b[m.to] = m.cap;
    if (m.flag === F_CASTLE_K) { b[m.from + 3] = b[m.from + 1]!; b[m.from + 1] = 0; }
    else if (m.flag === F_CASTLE_Q) { b[m.from - 4] = b[m.from - 1]!; b[m.from - 1] = 0; }
    p.castle = u.castle; p.ep = u.ep; p.half = u.half; p.full = u.full;
    p.turn = bit ? 'b' : 'w';
}

/** a new position with the move played (the old one is left alone) */
export function play(p: Position, m: Move): Position {
    const q = clonePosition(p);
    make(q, m);
    return q;
}

// ---------- move generation ----------

/** every move by the side to move that follows how pieces move, before checking whether it leaves the king in check */
export function pseudoMoves(p: Position, capturesOnly = false): Move[] {
    const out: Move[] = [], b = p.board, us = p.turn, bit = us === 'b' ? BLACK_BIT : 0;
    const enemy = (x: number) => x !== 0 && (x & BLACK_BIT) !== bit;
    for (let sq = 0; sq < 64; sq++) {
        const x = b[sq]!;
        if (!x || (x & BLACK_BIT) !== bit) continue;
        const k = x & 7;
        if (k === PAWN) {
            const fwd = bit ? -8 : 8, startRank = bit ? 6 : 1, lastRank = bit ? 0 : 7;
            const push = (to: number, cap: number, flag: number) => {
                if (rankOf(to) === lastRank) for (const pr of [QUEEN, KNIGHT, ROOK, BISHOP]) out.push(mv(sq, to, x, cap, flag, pr));
                else out.push(mv(sq, to, x, cap, flag));
            };
            const one = sq + fwd;
            if (one < 0 || one > 63) continue;
            if (!b[one] &&(!capturesOnly || rankOf(one) === lastRank)) {
                push(one, 0, F_NONE);
                if (!capturesOnly && rankOf(sq) === startRank && !b[one + fwd]) out.push(mv(sq, one + fwd, x, 0, F_DOUBLE));
            }
            for (const t of PAWN_HITS[bit ? 1 : 0]![sq]!) {
                if (enemy(b[t]!)) push(t, b[t]!, F_NONE);
                else if (t === p.ep && !b[t]) out.push(mv(sq, t, x, PAWN | (bit ^ BLACK_BIT), F_EP));
            }
        } else if (k === KNIGHT || k === KING) {
            for (const t of (k === KNIGHT ? KNIGHT_TO : KING_TO)[sq]!) {
                const y = b[t]!;
                if (y ? enemy(y) : !capturesOnly) out.push(mv(sq, t, x, y));
            }
            if (k === KING && !capturesOnly) castles(p, sq, x, out);
        } else {
            const d0 = k === BISHOP ? 4 : 0, d1 = k === ROOK ? 4 : 8;
            for (let d = d0; d < d1; d++) {
                for (const t of RAYS[d]![sq]!) {
                    const y = b[t]!;
                    if (!y) { if (!capturesOnly) out.push(mv(sq, t, x, 0)); continue; }
                    if (enemy(y)) out.push(mv(sq, t, x, y));
                    break;
                }
            }
        }
    }
    return out;
}

function castles(p: Position, sq: number, king: number, out: Move[]): void {
    const b = p.board, white = !(king & BLACK_BIT), home = white ? 4 : 60, them: Color = white ? 'b' : 'w';
    if (sq !== home) return;
    const rook = ROOK | (king & BLACK_BIT);
    const kRight = white ? WK : BK, qRight = white ? WQ : BQ;
    if (!(p.castle & (kRight | qRight)) || attacked(b, home, them)) return;
    if (p.castle & kRight && b[home + 3] === rook && !b[home + 1] && !b[home + 2] && !attacked(b, home + 1, them) && !attacked(b, home + 2, them)) {
        out.push(mv(home, home + 2, king, 0, F_CASTLE_K));
    }
    if (p.castle & qRight && b[home - 4] === rook && !b[home - 1] && !b[home - 2] && !b[home - 3] && !attacked(b, home - 1, them) && !attacked(b, home - 2, them)) {
        out.push(mv(home, home - 2, king, 0, F_CASTLE_Q));
    }
}

/** does this pseudo-legal move leave the mover's own king safe? (plays and takes it back) */
export function isLegal(p: Position, m: Move): boolean {
    const us = p.turn, u = make(p, m);
    const k = (m.piece & 7) === KING ? m.to : kingSquare(p.board, us);
    const ok = !attacked(p.board, k, p.turn);
    unmake(p, m, u);
    return ok;
}

/** every legal move for the side to move */
export function legalMoves(p: Position): Move[] {
    return pseudoMoves(p).filter((m) => isLegal(p, m));
}

/** how many move sequences of this length there are (the standard check that move generation is right) */
export function perft(p: Position, depth: number): number {
    if (depth === 0) return 1;
    let n = 0;
    for (const m of pseudoMoves(p)) {
        if (!isLegal(p, m)) continue;
        if (depth === 1) { n++; continue; }
        const u = make(p, m);
        n += perft(p, depth - 1);
        unmake(p, m, u);
    }
    return n;
}

/** find the legal move from → to (with this promotion; a missing one means a queen), or null */
export function findMove(p: Position, from: number, to: number, promo = 0): Move | null {
    const list = legalMoves(p).filter((m) => m.from === from && m.to === to);
    if (!list.length) return null;
    if (list[0]!.promo === 0) return list[0]!;
    return list.find((m) => m.promo === (promo || QUEEN)) ?? null;
}

// ---------- the end of the game ----------

/** neither side can ever mate: kings alone, or with one minor piece, or with bishops all on squares of one colour */
export function insufficientMaterial(board: number[]): boolean {
    let minors = 0, knights = 0, light = 0, dark = 0;
    for (let sq = 0; sq < 64; sq++) {
        const k = board[sq]! & 7;
        if (!k || k === KING) continue;
        if (k === PAWN || k === ROOK || k === QUEEN) return false;
        minors++;
        if (k === KNIGHT) knights++;
        else if ((fileOf(sq) + rankOf(sq)) % 2) light++; else dark++;
    }
    if (minors <= 1) return true;
    return knights === 0 && (light === 0 || dark === 0);
}

/** could this side mate the other at all, given only its own pieces (for running out of time)? */
export function canEverMate(board: number[], c: Color): boolean {
    let minors = 0;
    for (const x of board) {
        if (!x || colorOf(x) !== c) continue;
        const k = x & 7;
        if (k === PAWN || k === ROOK || k === QUEEN) return true;
        if (k === KNIGHT || k === BISHOP) minors++;
    }
    return minors >= 2;
}

/** the part of a position that counts for repetition: pieces, side to move, castling, and en passant only if it can be taken */
export function positionKey(p: Position): string {
    let ep = -1;
    if (p.ep >= 0) {
        const pawn = PAWN | (p.turn === 'b' ? BLACK_BIT : 0);
        // a pawn of the side to move that could take en passant (its hits from the other colour's view)
        for (const s of PAWN_HITS[p.turn === 'w' ? 1 : 0]![p.ep]!) if (p.board[s] === pawn) { ep = p.ep; break; }
    }
    return String.fromCharCode(...p.board.map((x) => x + 65)) + p.turn + p.castle + ':' + ep;
}

export type EndWhy = 'mate' | 'stalemate' | 'material' | 'repetition' | 'fifty' | 'resign' | 'agreed' | 'time' | 'left';

export interface Result {
    /** null = a draw */
    winner: Color | null;
    why: EndWhy;
}

// ---------- names ----------

/** the move in standard notation, like Nf3, exd5, O-O, e8=Q+ (pass the position before the move) */
export function san(p: Position, m: Move): string {
    let s: string;
    const k = m.piece & 7;
    if (m.flag === F_CASTLE_K) s = 'O-O';
    else if (m.flag === F_CASTLE_Q) s = 'O-O-O';
    else if (k === PAWN) {
        s = m.cap ? 'abcdefgh'[fileOf(m.from)] + 'x' + sqName(m.to) : sqName(m.to);
        if (m.promo) s += '=' + ' PNBRQK'[m.promo];
    } else {
        // another piece of the same kind that could go to the same square
        const twins = legalMoves(p).filter((o) => o.piece === m.piece && o.to === m.to && o.from !== m.from);
        let dis = '';
        if (twins.length) {
            if (twins.every((o) => fileOf(o.from) !== fileOf(m.from))) dis = 'abcdefgh'[fileOf(m.from)]!;
            else if (twins.every((o) => rankOf(o.from) !== rankOf(m.from))) dis = String(rankOf(m.from) + 1);
            else dis = sqName(m.from);
        }
        s = ' PNBRQK'[k] + dis + (m.cap ? 'x' : '') + sqName(m.to);
    }
    const q = play(p, m);
    if (inCheck(q)) s += legalMoves(q).length ? '+' : '#';
    return s;
}

// ---------- a whole game ----------

/** a game from the start: the position, the moves so far, what's been taken and how it ended */
export class Game {
    pos: Position;
    readonly moves: Move[] = [];
    readonly sans: string[] = [];
    /** the pieces each side has taken (the other side's pieces) */
    readonly taken: { w: number[]; b: number[] } = { w: [], b: [] };
    result: Result | null = null;
    private seen = new Map<string, number>();
    private legalCache: Move[] | null = null;

    constructor(fen = START_FEN) {
        this.pos = fromFen(fen);
        this.count();
        this.judge();
    }

    get turn(): Color { return this.pos.turn; }
    get over(): boolean { return this.result !== null; }
    get last(): Move | null { return this.moves[this.moves.length - 1] ?? null; }

    legal(): Move[] {
        return this.legalCache ??= this.result ? [] : legalMoves(this.pos);
    }

    /** the legal moves of the piece on `from` */
    movesFrom(from: number): Move[] { return this.legal().filter((m) => m.from === from); }

    /** play from → to (promo: the kind to promote to, a queen if left out). Returns the move, or null if it isn't legal now. */
    play(from: number, to: number, promo = 0): Move | null {
        if (this.result) return null;
        const list = this.legal().filter((m) => m.from === from && m.to === to);
        if (!list.length) return null;
        const m = list[0]!.promo ? list.find((x) => x.promo === (promo || QUEEN)) : list[0];
        if (!m) return null;
        this.sans.push(san(this.pos, m));
        make(this.pos, m);
        this.moves.push(m);
        if (m.cap) this.taken[colorOf(m.piece)].push(m.cap & 7);
        this.legalCache = null;
        this.count();
        this.judge();
        return m;
    }

    /** how many times the current position has come up */
    repeats(): number { return this.seen.get(positionKey(this.pos)) ?? 0; }

    /** end the game for a reason that isn't on the board (resigning, a draw agreed, time, leaving) */
    finish(r: Result): void {
        if (this.result) return;
        this.result = r;
        this.legalCache = null;
    }

    /** `c` ran out of time: the other side wins, unless it has nothing left that could ever mate */
    timeout(c: Color): void {
        this.finish(canEverMate(this.pos.board, other(c)) ? { winner: other(c), why: 'time' } : { winner: null, why: 'material' });
    }

    private count(): void {
        const k = positionKey(this.pos);
        this.seen.set(k, (this.seen.get(k) ?? 0) + 1);
    }

    private judge(): void {
        const p = this.pos;
        if (!legalMoves(p).length) this.result = inCheck(p) ? { winner: other(p.turn), why: 'mate' } : { winner: null, why: 'stalemate' };
        else if (insufficientMaterial(p.board)) this.result = { winner: null, why: 'material' };
        else if (this.repeats() >= 3) this.result = { winner: null, why: 'repetition' };
        else if (p.half >= 100) this.result = { winner: null, why: 'fifty' };
    }
}
