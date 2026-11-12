// What the Wobble Beds HUD draws. The match writes it (scene.ts), hud.tsx reads it. Things that change every
// frame (the red edges when you're hurt) are in `bedsLive`, read in the HUD's own animation frame, so React
// only re-renders when something you'd see changes.

import { createStore } from 'zustand/vanilla';
import type { Seg } from './game';

export type { Seg };
export interface TeamView { t: number; n: string; col: string; bed: boolean; elim: boolean; alive: number; left: number; mine: boolean }
export interface FeedLine { id: number; segs: Seg[] }
export interface SlotView { k: string; key: string; icon: string; block: string | null; count: string; tier: string | null; on: boolean; name: string }
export interface ShopCard { id: string; name: string; desc: string; icon: string; block: string | null; price: { n: number; r: string } | null; owned: string | null; poor: boolean; pips: string | null }
export interface ShopView { kind: 'shop' | 'upg'; title: string; cats: { cat: string; icon: string; on: boolean }[]; cards: ShopCard[]; res: Record<string, number> }
export interface ResultRow { i: number; name: string; col: string; k: number; f: number; b: number; d: number; me: boolean; win: boolean }
export interface Results { title: string; tone: 'sun' | 'berry' | 'plain'; sub: Seg[]; rows: ResultRow[]; main: string; alt: string | null; left: number | null }

export interface BedsHud {
    open: boolean;
    watching: boolean;
    touch: boolean;
    clock: string;
    next: Seg[];
    teams: TeamView[];
    feed: FeedLine[];
    center: { big: string; small: string; col: string; key: number } | null;
    intro: { n: number; sub: string } | null;
    hint: Seg[];
    /** my health, or the watched player's; null = none shown */
    hp: { hp: number; max: number; abs: number; armor: string; sprint: boolean } | null;
    hot: SlotView[];
    res: { iron: number; gold: number; dia: number; em: number } | null;
    dead: { title: string; sub: Seg[]; tone: 'berry' | 'sun' | 'sky' } | null;
    click: boolean;
    cross: boolean;
    crossFoe: boolean;
    shop: ShopView | null;
    table: ResultRow[] | null;
    results: Results | null;
    toast: { text: string; key: number } | null;
}

export interface BedsLive {
    /** the red edges (0..1) */
    hurt: number;
    /** how far a block you're mining has gone (0..1, -1 = not mining) */
    mine: number;
}

export interface BedsActions {
    lockMouse(): void;
    buy(id: string): void;
    upg(k: string): void;
    tab(cat: string): void;
    closeShop(): void;
    select(k: string): void;
    main(): void;
    alt(): void;
    watchNext(): void;
}

const none = (): BedsHud => ({
    open: false, watching: false, touch: false, clock: '', next: [], teams: [], feed: [], center: null, intro: null, hint: [], hp: null, hot: [], res: null,
    dead: null, click: false, cross: false, crossFoe: false, shop: null, table: null, results: null, toast: null,
});

export const bedsStore = createStore<BedsHud>(none);
export const bedsLive: BedsLive = { hurt: 0, mine: -1 };
const noop = (): void => {};
export const bedsActions: BedsActions = { lockMouse: noop, buy: noop, upg: noop, tab: noop, closeShop: noop, select: noop, main: noop, alt: noop, watchNext: noop };

export function resetBedsHud(): void {
    bedsStore.setState(none(), true);
    bedsLive.hurt = 0; bedsLive.mine = -1;
}

/** set only what changed (compared as JSON, so the HUD doesn't re-render for equal copies) */
export function patchHud(p: Partial<BedsHud>): void {
    const s = bedsStore.getState() as unknown as Record<string, unknown>, out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(p)) if (JSON.stringify(s[k]) !== JSON.stringify(v)) out[k] = v;
    if (Object.keys(out).length) bedsStore.setState(out as Partial<BedsHud>);
}

export function clearActions(): void { for (const k of Object.keys(bedsActions) as (keyof BedsActions)[]) (bedsActions as unknown as Record<string, () => void>)[k] = noop; }
