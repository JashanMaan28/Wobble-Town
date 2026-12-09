// What Wobble Blackjack's HUD draws. The match writes it from each public state; hud.tsx reads it with useStore.
// The countdown is worked out in the HUD from `dl` and bjActions.now() (the shared clock), so it needs no updates.

import { createStore } from 'zustand/vanilla';
import type { Card } from '../casinokit/cards';
import { noTutView, type TutView, type TutVote } from '../casinokit/tutorial';
import type { Move, Phase, Result } from './rules';

export interface HandView {
    cards: Card[];
    /** "17", "7/17", "BJ" */
    total: string;
    bet: number;
    dbl: boolean;
    res: Result | null;
    /** what came back (bet included), once settled */
    win: number;
    turn: boolean;
    bust: boolean;
}

export interface SeatView {
    s: number;
    nm: string;
    bot: boolean;
    me: boolean;
    bet: number;
    stack: number;
    hands: HandView[];
    turn: boolean;
}

export type Tone = 'sun' | 'leaf' | 'berry' | 'grape' | 'sky';

export interface BjBanner { text: string; sub: string; tone: Tone; key: number }

export interface BjHud {
    open: boolean;
    watching: boolean;
    /** the sim has given me a chair */
    seated: boolean;
    /** I said hello but there's no chair for me */
    full: boolean;
    ph: Phase;
    rd: number;
    dealer: { cards: (Card | null)[]; total: string; bust: boolean };
    mine: SeatView | null;
    others: SeatView[];
    /** the moves I may make right now */
    can: Record<Move, boolean>;
    myTurn: boolean;
    /** the most I can bet now (0 = can't bet) */
    betMax: number;
    tableMax: number;
    /** my last bet (Repeat) */
    last: number;
    /** what's in the bet box */
    amt: number;
    /** when the phase moves on (shared clock, 0 = no countdown) and how long it was */
    dl: number;
    dlTotal: number;
    /** one line on what's happening */
    status: string;
    banner: BjBanner | null;
    /** a chip is out: Space must be pressed again */
    standWarn: boolean;
    /** this round is from a fresh shoe */
    shuffled: boolean;
    /** the dealer's tutorial: the vote, the step showing */
    tut: TutView;
}

export interface BjActions {
    bet(c: number): void;
    repeat(): void;
    move(m: Move): void;
    stand(): void;
    setAmt(c: number): void;
    /** a vote on the dealer's tutorial */
    tut(v: TutVote): void;
    /** the shared clock (ms) */
    now(): number;
}

const none = (): BjHud => ({
    open: false, watching: false, seated: false, full: false, ph: 'bet', rd: 0,
    dealer: { cards: [], total: '', bust: false }, mine: null, others: [],
    can: { hit: false, stand: false, double: false, split: false }, myTurn: false,
    betMax: 0, tableMax: 0, last: 0, amt: 1000, dl: 0, dlTotal: 1, status: '', banner: null, standWarn: false, shuffled: false,
    tut: noTutView(),
});

export const bjStore = createStore<BjHud>(none);
export const bjActions: BjActions = { bet() {}, repeat() {}, move() {}, stand() {}, setAmt() {}, tut() {}, now: () => 0 };

export function resetBjHud(): void {
    bjStore.setState(none(), true);
}
