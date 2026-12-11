// What the Wobble Wilds HUD draws. The match writes it (match.ts), hud.tsx reads it. Things that change every
// frame (the red edges when you're hurt, the digging ring) live in `wildsLive`, read in the HUD's own animation
// frame, so React only re-renders when something you'd see changes.

import { createStore } from 'zustand/vanilla';
import type { Station } from './blocks';

export interface SlotView { id: number; n: number; /** wear left, 0..1 (tools) */ wear: number | null; name: string }
export interface NeedView { id: number; n: number; have: number }
export interface RecipeView { id: string; out: number; n: number; name: string; need: NeedView[]; at: Station; ok: boolean; here: boolean }
export interface IconsView { url: string; cols: number; rows: number; cell: Record<number, number> }

export interface WildsHud {
    open: boolean;
    watching: boolean;
    touch: boolean;
    creative: boolean;
    loading: string | null;
    hot: (SlotView | null)[];
    sel: number;
    hp: number; food: number;
    clock: string; night: boolean; day: number;
    /** the inventory screen: the bag, the crafting list, the creative palette */
    inv: boolean;
    bag: (SlotView | null)[];
    /** the slot picked up in the inventory screen (-1 = none) */
    pick: number;
    recipes: RecipeView[];
    stations: { bench: boolean; kiln: boolean };
    palette: number[];
    /** what you're looking at */
    look: string | null;
    toast: { text: string; key: number } | null;
    dead: string | null;
    players: number;
    icons: IconsView | null;
    help: boolean;
}

export interface WildsLive { hurt: number; dig: number }

export interface WildsActions {
    lockMouse(): void;
    select(i: number): void;
    clickSlot(i: number, shift: boolean): void;
    craft(id: string, all: boolean): void;
    take(id: number): void;
    trash(): void;
    closeInv(): void;
    openInv(): void;
    respawn(): void;
    hideHelp(): void;
}

const none = (): WildsHud => ({
    open: false, watching: false, touch: false, creative: false, loading: null, hot: [], sel: 0, hp: 20, food: 20, clock: '', night: false, day: 1,
    inv: false, bag: [], pick: -1, recipes: [], stations: { bench: false, kiln: false }, palette: [], look: null, toast: null, dead: null, players: 1, icons: null, help: false,
});

export const wildsStore = createStore<WildsHud>(none);
export const wildsLive: WildsLive = { hurt: 0, dig: -1 };
const noop = (): void => {};
export const wildsActions: WildsActions = { lockMouse: noop, select: noop, clickSlot: noop, craft: noop, take: noop, trash: noop, closeInv: noop, openInv: noop, respawn: noop, hideHelp: noop };

export function resetWildsHud(): void { wildsStore.setState(none(), true); wildsLive.hurt = 0; wildsLive.dig = -1; }
export function clearActions(): void { for (const k of Object.keys(wildsActions) as (keyof WildsActions)[]) wildsActions[k] = noop as never; }

/** set only what changed (compared as JSON, so the HUD doesn't re-render for equal copies) */
export function patchHud(p: Partial<WildsHud>): void {
    const s = wildsStore.getState() as unknown as Record<string, unknown>, out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(p)) if (JSON.stringify(s[k]) !== JSON.stringify(v)) out[k] = v;
    if (Object.keys(out).length) wildsStore.setState(out as Partial<WildsHud>);
}
