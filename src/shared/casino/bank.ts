// The casino's money: Gold Chips (GC), the casino's own currency. Chips are earned by working jobs around town (and on
// the free track of the Wobble Pass), never bought: not with cash, and not with Wobux. Wobux are the town's premium
// currency (supporters' perks pay them), so if Wobux could buy chips, cash would turn into bets. Chips go one way only:
// whole chips cash out into Wobux at the cashier, 10 GC for 1 Wobux, up to CASHOUT_DAY Wobux a day.
// Chips are kept in cents (1 GC = 100, the `credits` column), so a bet can be GC 0.01.
//
// The server keeps both. It rolls the slots and Plinko itself. A table game runs in the players' browsers, so a seat
// takes all your credits onto the table (escrow) and the server pays back what you stand up with, checked against
// what you sat down with and a daily cap on table winnings.

/** the casino's currency, by name */
export const CHIP_NAME = 'Gold Chips';
/** chips (in cents) one Wobux costs when cashing out: 10 GC */
export const CENTS_PER_WOBUX = 1000;
/** the most Wobux one exchange may move */
export const MAX_EXCHANGE = 1_000_000;
/** the most Wobux anyone can cash out of the casino in a day (UTC) */
export const CASHOUT_DAY = 50;
/** the most credits (cents) anyone can hold: keeps every sum a safe integer */
export const MAX_CREDITS = 100_000_000_000;
/** the most (cents) the tables may pay out above what you sat down with, per account per day (10,000 credits) */
export const TABLE_DAY_CAP = 1_000_000;
/** the most balls one Plinko request may drop */
export const PLINKO_BATCH = 10;
/** the casino table games: the ones that seat you with your credits */
export const TABLE_GAMES = ['blackjack', 'poker', 'roulette'] as const;
export type TableGame = (typeof TABLE_GAMES)[number];
export const isTableGame = (g: unknown): g is TableGame => typeof g === 'string' && (TABLE_GAMES as readonly string[]).includes(g);

/** what the server says about my casino money */
export interface CasinoView {
    /** my Wobux (whole) */
    wobux: number;
    /** my credits, in cents (0 while I'm seated at a table: they're on it) */
    credits: number;
    /** the table holding my credits, or null */
    table: TableGame | null;
    /** what's on that table (cents): what I sat down with */
    esc: number;
    /** how much more (cents) the tables may still pay me today above what I sat down with */
    capLeft: number;
    /** how many more Wobux I can cash out today */
    outLeft: number;
}

/** today, for the daily cap (UTC) */
export const casinoDay = (now = Date.now()): string => new Date(now).toISOString().slice(0, 10);

/** what a table pays back for a stack: never below 0, never more than the escrow plus what's left of today's cap */
export function tablePayback(stack: number, esc: number, capLeft: number): number {
    const s = Number.isFinite(stack) ? Math.floor(stack) : 0;
    return Math.max(0, Math.min(s, esc + Math.max(0, capLeft)));
}

/** the games a win on the board can come from */
export type BoardGame = 'slots' | 'plinko' | 'mines' | TableGame;
/** how many of the day's biggest wins the board above the cashier lists */
export const BOARD_WINS = 6;

/** the board above the cashier: the day's biggest wins, and what everyone won and lost today (all in cents, UTC day) */
export interface CasinoBoard {
    day: string;
    /** biggest first: who (null: a name still waiting for an admin), the game, the win above the bet, when (ms) */
    wins: { u: string | null; g: BoardGame; amt: number; at: number }[];
    /** what players won on winning plays, and lost on losing ones, today */
    won: number;
    lost: number;
    /** spins, Plinko drops, Mines rounds and table sittings settled today */
    plays: number;
}
