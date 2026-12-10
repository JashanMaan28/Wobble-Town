// What Wobble Chess's HUD shows. The match writes it; hud.tsx reads it. Both the 2D board (drawn by the HUD)
// and the 3D board (drawn by the match) show this same state.

import { createStore } from 'zustand/vanilla';
import type { Color } from './rules';

export type ViewMode = '2d' | '3d';

export interface SideCard {
    name: string;
    bot: boolean;
    /** the kinds of the pieces this side has taken */
    taken: number[];
    /** the material lead in pawns (0 when behind or level) */
    lead: number;
}

export interface ChessResult {
    title: string;
    sub: string;
    tone: 'win' | 'lose' | 'draw';
}

export interface ChessHud {
    view: ViewMode;
    /** 64 squares, a1 first (see rules.ts) */
    board: number[];
    turn: Color;
    /** my colour, or null when watching */
    me: Color | null;
    /** the colour drawn at the bottom of the 2D board */
    bottom: Color;
    selected: number;
    /** where the selected piece can go */
    targets: number[];
    last: [number, number] | null;
    /** the square of a king in check, or -1 */
    check: number;
    white: SideCard;
    black: SideCard;
    /** the moves so far, in standard notation */
    moves: string[];
    /** clocks are on */
    clock: boolean;
    status: string;
    /** a pawn reached the last rank: pick what it becomes */
    promo: boolean;
    /** 'in' = the other side offers a draw, 'out' = I offered one */
    draw: 'in' | 'out' | null;
    /** I may offer a draw right now */
    canOffer: boolean;
    result: ChessResult | null;
    /** online: seconds until everyone goes back to the lobby */
    backIn: number;
    online: boolean;
    watching: boolean;
    /** counts moves, so the 2D board can pop the piece that just landed */
    ply: number;
}

const blankSide = (): SideCard => ({ name: '', bot: false, taken: [], lead: 0 });

export const initialHud = (): ChessHud => ({
    view: '3d', board: new Array<number>(64).fill(0), turn: 'w', me: 'w', bottom: 'w', selected: -1, targets: [], last: null, check: -1,
    white: blankSide(), black: blankSide(), moves: [], clock: false, status: '', promo: false, draw: null, canOffer: false,
    result: null, backIn: 0, online: false, watching: false, ply: 0,
});

export const chessStore = createStore<ChessHud>(() => initialHud());

/** the clocks, in milliseconds left; they change every frame, so the HUD reads them in its own animation loop */
export const chessClocks = { w: 0, b: 0, running: null as Color | null };

/** what the HUD's buttons call; the match fills these in */
export const chessActions = {
    tap: (_sq: number) => {},
    promote: (_kind: number) => {},
    cancelPromo: () => {},
    toggleView: () => {},
    resign: () => {},
    offerDraw: () => {},
    answerDraw: (_yes: boolean) => {},
    again: () => {},
    leave: () => {},
};

export function resetChessHud(): void {
    chessStore.setState(initialHud(), true);
    for (const k of Object.keys(chessActions) as (keyof typeof chessActions)[]) (chessActions as Record<string, unknown>)[k] = () => {};
    chessClocks.w = chessClocks.b = 0;
    chessClocks.running = null;
}
