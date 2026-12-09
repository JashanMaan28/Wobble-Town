// What the Wobble Hold'em HUD draws. The match writes it; hud.tsx reads it with useStore. The turn timer counts down in
// `pokerLive` (read in the HUD's own animation frame), so React only re-renders when something changes.

import { createStore } from 'zustand/vanilla';
import { noTutView, type TutView, type TutVote } from '../casinokit/tutorial';

export interface SeatRow {
    s: number;
    nm: string;
    bot: boolean;
    me: boolean;
    stack: number;
    bet: number;
    last: string;
    btn: boolean;
    turn: boolean;
    fold: boolean;
    allIn: boolean;
    /** not in this hand (just sat down, or busted) */
    waiting: boolean;
    out: boolean;
    /** won this hand: how much */
    won: number;
}

/** my options when it's my turn */
export interface MyTurn {
    toCall: number;
    canCheck: boolean;
    canRaise: boolean;
    minTo: number;
    maxTo: number;
    /** the bet to match and what I've put in on this street */
    cur: number;
    bet: number;
    /** everything in the middle, bets included */
    pot: number;
}

export interface PokerBanner { text: string; sub: string; tone: 'sun' | 'leaf' | 'berry' | 'grape' | 'sky'; key: number }

export interface PokerHud {
    open: boolean;
    watching: boolean;
    /** I have a chair */
    seated: boolean;
    blinds: [number, number];
    seats: SeatRow[];
    board: number[];
    pots: number[];
    /** my two cards (empty = none this hand) */
    hole: number[];
    /** what they make: "Two Pair, Kings and Sevens" */
    handName: string;
    /** the cards that make it (to light up) */
    best: number[];
    turn: MyTurn | null;
    /** the raise-to amount in the bet box */
    raiseTo: number;
    /** a line about what's going on: "Ann is thinking", "Next hand in 4" */
    status: string;
    banner: PokerBanner | null;
    log: { id: number; text: string }[];
    /** I busted: Rebuy (or not enough credits) */
    rebuy: 'can' | 'broke' | null;
    /** taking over the table after the sim left */
    wait: boolean;
    /** the dealer's tutorial: the vote, the step showing */
    tut: TutView;
}

export interface PokerLive {
    /** seconds left for whoever's turn it is, and of how many */
    left: number;
    total: number;
    /** whose turn (seat), -1 = nobody's */
    turn: number;
}

export interface PokerActions {
    fold(): void;
    checkCall(): void;
    raise(to: number): void;
    allIn(): void;
    setRaise(to: number): void;
    rebuy(): void;
    stand(): void;
    /** a vote on the dealer's tutorial */
    tut(v: TutVote): void;
}

const none = (): PokerHud => ({
    open: false, watching: false, seated: false, blinds: [0, 0], seats: [], board: [], pots: [], hole: [], handName: '', best: [], turn: null,
    raiseTo: 0, status: '', banner: null, log: [], rebuy: null, wait: false, tut: noTutView(),
});

export const pokerStore = createStore<PokerHud>(none);
export const pokerLive: PokerLive = { left: 0, total: 25, turn: -1 };
export const pokerActions: PokerActions = { fold() {}, checkCall() {}, raise() {}, allIn() {}, setRaise() {}, rebuy() {}, stand() {}, tut() {} };
/** the table's clock (ms), for the tutorial's bar */
export const pokerClock = { now: (): number => 0 };

export function resetPokerHud(): void {
    pokerStore.setState(none(), true);
    pokerLive.left = 0; pokerLive.turn = -1;
    pokerClock.now = () => 0;
}
