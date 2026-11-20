// What Wobble Chess's HUD draws (CAG's Godot HUD: status label, tier dropdowns, Ready, Standard army, the piece-card
// strip, the hotseat handoff cover and the promotion choice). The match writes it; hud.tsx reads it.

import { createStore } from 'zustand/vanilla';

export interface PaletteItem { id: string; label: string; desc: string; disabled: boolean }
export interface PaletteTier { tier: string; items: PaletteItem[]; shown: string | null }

export interface PieceCard { key: number; name: string; desc: string; hp: number; maxHp: number; lines: string[]; stone: boolean }

export interface Cards { side: string; mana: number; bounties: number; pieces: PieceCard[] }

export interface PromotionChoice { id: string; name: string; desc: string }

export interface ChessHud {
    /** 'home' = CAG's main page (its own DOM in `homeUi`), 'match' = the board, 'loading' = building one */
    screen: 'loading' | 'home' | 'match';
    status: string;
    /** null hides the tier dropdowns */
    palette: PaletteTier[] | null;
    /** the Ready button: its text (an error explains why it's disabled) */
    ready: { text: string; disabled: boolean } | null;
    standardArmy: boolean;
    cards: Cards | null;
    /** the full-screen cover between White's and Black's hidden deployment */
    handoff: string | null;
    promotion: PromotionChoice[] | null;
    /** solo on a touch screen: buttons for R (new board) and M (main page) */
    keys: boolean;
    /** a line under the status, online: who you are, back to the lobby in… */
    note: string;
}

export const initialHud = (): ChessHud => ({
    screen: 'loading', status: '', palette: null, ready: null, standardArmy: false, cards: null,
    handoff: null, promotion: null, keys: false, note: '',
});

export const chessStore = createStore<ChessHud>(() => initialHud());

/** what the HUD's buttons call; the match fills these in */
export const chessActions = {
    pick: (_id: string) => {},
    ready: () => {},
    standardArmy: () => {},
    handoff: () => {},
    promote: (_id: string) => {},
    newBoard: () => {},
    mainPage: () => {},
};

/** the main page draws its panels into this element; the HUD puts it on screen */
export const chessUi = { el: null as HTMLDivElement | null };

export function resetChessHud(): void {
    chessStore.setState(initialHud(), true);
    for (const k of Object.keys(chessActions) as (keyof typeof chessActions)[]) (chessActions as Record<string, unknown>)[k] = () => {};
    chessUi.el = null;
}
