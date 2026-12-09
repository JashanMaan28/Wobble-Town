// What Wobble Roulette's HUD draws. The match writes it; hud.tsx reads it with useStore. The countdown is in
// `rouletteLive`, read in the HUD's own animation frame, so React only re-renders when something really changes.

import { createStore } from 'zustand/vanilla';
import { noTutView, type TutView, type TutVote } from '../casinokit/tutorial';
import type { Phase } from './sim';

/** one player's chips on one spot of the layout */
export interface BoardChip { key: string; s: number; c: number; me: boolean }

/** someone at the table */
export interface SeatTag { s: number; nm: string; stack: number; on: number; me: boolean; go: boolean }

export interface ResultBanner {
    n: number;
    /** what my bets gave back, and what I had on (0 = I didn't bet) */
    ret: number; bet: number;
    key: number;
}

export interface RouletteHud {
    open: boolean;
    watching: boolean;
    /** my seat (-1 = not seated: waiting for the sim, or the table is full) */
    seat: number;
    full: boolean;
    /** 'wait' = no public state yet */
    ph: Phase | 'wait';
    /** the countdown is running */
    timer: boolean;
    chips: BoardChip[];
    seats: SeatTag[];
    /** my total on the layout, everyone's, the table max, my chips off the layout */
    mine: number; table: number; max: number; stack: number;
    /** what one click on the board puts down */
    chip: number;
    /** clicks take chips off instead */
    remove: boolean;
    /** I can put chips down now */
    canBet: boolean;
    canUndo: boolean;
    /** what Rebet and Double would put down (0 = nothing to repeat) */
    rebet: number;
    /** I pressed Spin; how many of the players seated have */
    went: boolean; ready: number; seated: number;
    hist: number[];
    result: ResultBanner | null;
    /** the winning number while the result is up */
    win: number | null;
    /** the board steps aside (the wheel is spinning or the result is up), or I hid it */
    away: boolean;
    hidden: boolean;
    /** a short line for a moment (a bet refused, the table max) */
    note: { text: string; key: number } | null;
    /** the croupier's tutorial: the vote, the step showing */
    tut: TutView;
}

export interface RouletteLive { left: number; total: number }

export interface RouletteActions {
    place(key: string): void;
    take(key: string): void;
    undo(): void;
    clear(): void;
    rebet(): void;
    double(): void;
    spin(): void;
    stand(): void;
    setChip(c: number): void;
    toggleRemove(): void;
    toggleBoard(): void;
    /** a vote on the croupier's tutorial */
    tut(v: TutVote): void;
}

const none = (): RouletteHud => ({
    open: false, watching: false, seat: -1, full: false, ph: 'wait', timer: false, chips: [], seats: [], mine: 0, table: 0, max: 0, stack: 0,
    chip: 100, remove: false, canBet: false, canUndo: false, rebet: 0, went: false, ready: 0, seated: 0, hist: [], result: null, win: null,
    away: false, hidden: false, note: null, tut: noTutView(),
});

export const rouletteStore = createStore<RouletteHud>(none);
export const rouletteLive: RouletteLive = { left: 0, total: 20 };
export const rouletteActions: RouletteActions = {
    place() {}, take() {}, undo() {}, clear() {}, rebet() {}, double() {}, spin() {}, stand() {}, setChip() {}, toggleRemove() {}, toggleBoard() {}, tut() {},
};
/** the table's clock (ms), for the tutorial's bar */
export const rouletteClock = { now: (): number => 0 };

export function resetRouletteHud(): void {
    rouletteStore.setState(none(), true);
    rouletteLive.left = 0;
    rouletteClock.now = () => 0;
}
