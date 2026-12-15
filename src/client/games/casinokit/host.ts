// A casino table's dealer: the one place that holds the truth (the cards, the wheel, every stack) and checks every
// action. Each table game has one (poker/host.ts, blackjack/host.ts, roulette/host.ts).
//
// Online the server runs it (src/server/tables.ts, inside the World): stacks are real credits, so no player's browser
// may decide them. The server seats each player with the credits it holds for them (never what a browser says it
// has), deals with crypto randomness, and pays out the stacks it saw when they stand up. Alone (no network) the
// browser runs the same host itself (casinokit/link.ts), so a game is written once.
//
// No DOM, no three.js, no town: the server imports these files.

import type { Json } from '../../../shared/protocol';

export type Msg = Record<string, Json>;
export interface PubBase { v: number }

/** what a host needs from where it runs */
export interface HostEnv {
    /** random numbers: crypto on the server */
    rng: () => number;
    /** a player's display name */
    nameOf(id: string): string;
    /** someone in town is sitting in chair i (alone only: the server doesn't know the town's chairs) */
    blocked?(i: number): boolean;
}

/** one seated player's chips, for the money: `sit` is new each time they sit down (or buy in again) */
export interface SeatMoney { id: string; sit: number; stack: number }

export interface TableHost<Pub extends PubBase = PubBase> {
    /** someone sat down (or asked again). `d.w` is the credits they have: the server puts in what it holds. */
    hello(id: string, d: Msg, now: number): void;
    /** an action from a seated player (a rebuy's `w` is set by the server too) */
    act(id: string, a: Msg, now: number): void;
    /** someone left the table */
    gone(id: string, now: number): void;
    /** the clock moved on */
    step(now: number): void;
    /** the public state, when it changed since the last call (null when it didn't). `v` is set by the caller. */
    takePub(): Pub | null;
    /** private messages to send: a poker hand, an error */
    takeTells(): { id: string; d: Msg }[];
    /** the people (not bots) seated in a public state, and their stacks */
    money(pub: Pub): SeatMoney[];
    /**
     * An admin decides the next round (the server's admin power, src/server/tables.ts). Used up by that round;
     * `{ clear: true }` takes it back. Says what will happen, or why it can't.
     *   roulette   { n }                     the number the ball lands on
     *   blackjack  { dealer?: 'bust' | 'blackjack', bj?: id }   how the dealer's hand goes; a blackjack for player id
     *   poker      { win: id }               player id is dealt a royal flush (nobody can beat it)
     */
    rig?(r: Msg): RigResult;
}

export interface RigResult { ok: boolean; note: string }

export const isObj = (d: unknown): d is Record<string, unknown> => !!d && typeof d === 'object' && !Array.isArray(d) && !(d instanceof Uint8Array);
export const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** the most chips anyone can hold (cents): shared/casino/bank.ts MAX_CREDITS */
export const MAX_STACK = 100_000_000_000;
/** a stack from the network, or null when it can't be one */
export const okStack = (n: unknown): boolean => isNum(n) && n >= 0 && n <= MAX_STACK && Number.isInteger(n);
