// What Strike's HUD draws. The match writes it (scene.ts); hud.tsx reads it. Things that change every frame
// (the crosshair gap, the red edges, the flash, the hit marker, the minimap) are in `strikeLive`, read in the
// HUD's own animation frame, so React only re-renders when something you'd see as a change happens.

import { createStore } from 'zustand/vanilla';
import type { Seg } from './model';

/** a bit of HUD text that may carry an icon (raw SVG, drawn before the text with the kit's .wk-ico) */
export type HSeg = Seg & { ic?: string };

export interface Port { idx: number; thumb: string; icon: string; col: string; name: string; dead: boolean; followed: boolean }
export interface TopView { l: string; r: string; clock: string; core: boolean; phase: string; left: Port[]; right: Port[]; info: Seg[] }
export interface FeedLine { id: number; k: string; kc: string; v: string; vc: string; w: string; head: boolean; mine: boolean }
export interface SlotView { n: number; name: string; col: string; on: boolean }
export interface AmmoView { name: string; /** raw SVG: the gun's class */ icon?: string; mag: string; res: string; low: boolean; slots: SlotView[] }
export interface AbilView { key: string; icon: string; pips: string; on: boolean; ult: boolean; col: string; name: string; /** how far it has charged, 0..1 (the ring) */ p?: number; /** E: the recharge time in seconds (the live countdown reads strikeLive.ecd) */ cd?: number }
export interface Row { idx: number; thumb: string; icon: string; col: string; name: string; net: boolean; credits: string; k: number; d: number; a: number; me: boolean; dead: boolean; gone: boolean }
export interface Group { label: string; cls: string; rows: Row[] }
export interface BuyItem { id: string; name: Seg[]; /** raw SVG of its sticker */ icon?: string; price: string; info: string; col: string; own: boolean; cant: boolean }
export interface BuyView { title: string; credits: string | null; note: string; cols: { title: string; items: BuyItem[] }[]; extra: BuyItem[] }
export interface Results { title: Seg[]; sub: string; groups: Group[]; main: string; alt: string | null; left: number | null }

export interface StrikeHud {
    open: boolean;
    watching: boolean;
    /** watching with no one followed (free camera) */
    noFollow: boolean;
    teams: boolean;
    touch: boolean;
    top: TopView | null;
    feed: FeedLine[];
    hp: number; sh: number;
    /** under the health bar: the followed fighter's agent (watching) */
    extra: HSeg[];
    /** my credits (modes with an economy; null = none) */
    credits: number | null;
    ammo: AmmoView | null;
    abil: AbilView[] | null;
    reload: string;
    hint: HSeg[];
    use: { label: string } | null;
    center: { big: Seg[]; sub: Seg[]; key: number } | null;
    /** dead in a round: the gun, health and abilities go */
    dead: boolean;
    click: boolean;
    table: Group[] | null;
    buy: BuyView | null;
    results: Results | null;
    watch: { who: Seg[]; keys: Seg[] } | null;
    toast: { text: string; key: number } | null;
}

export interface StrikeLive {
    /** the crosshair's gap (px); -1 = hidden */
    gap: number;
    scope: boolean;
    hit: number; hitKill: boolean; hitHead: boolean;
    vignette: number; flash: number; dark: number; stun: number;
    /** the planting / defusing bar (0..1) */
    use: number;
    hpColor: string;
    /** draws the minimap on the HUD's canvas */
    mini: ((cv: HTMLCanvasElement) => void) | null;
    /** the respawn countdown in the centre message (deathmatch) */
    respawn: string;
    /** the signature ability recharging: how much is left (0..1) */
    ecd: number;
}

export interface StrikeActions {
    lockMouse(): void;
    buy(id: string): void;
    closeBuy(): void;
    main(): void;
    alt(): void;
    leave(): void;
    watchNext(dir: number): void;
    watchView(): void;
}

const none = (): StrikeHud => ({
    open: false, watching: false, noFollow: false, teams: true, touch: false, top: null, feed: [], hp: 100, sh: 0, extra: [], credits: null, ammo: null, abil: null, reload: '', hint: [], use: null,
    center: null, dead: false, click: false, table: null, buy: null, results: null, watch: null, toast: null,
});

export const strikeStore = createStore<StrikeHud>(none);
export const strikeLive: StrikeLive = { gap: 9, scope: false, hit: 0, hitKill: false, hitHead: false, vignette: 0, flash: 0, dark: 0, stun: 0, use: 0, hpColor: 'var(--wk-leaf)', mini: null, respawn: '', ecd: 0 };
const noop = (): void => {};
export const strikeActions: StrikeActions = { lockMouse: noop, buy: noop, closeBuy: noop, main: noop, alt: noop, leave: noop, watchNext: noop, watchView: noop };

export function resetStrikeHud(): void {
    strikeStore.setState(none(), true);
    Object.assign(strikeLive, { gap: 9, scope: false, hit: 0, vignette: 0, flash: 0, dark: 0, stun: 0, use: 0, mini: null, respawn: '', ecd: 0 });
}

/** set only what changed (compared as JSON, so the HUD doesn't re-render for equal copies) */
export function patchHud(p: Partial<StrikeHud>): void {
    const s = strikeStore.getState() as unknown as Record<string, unknown>, out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(p)) if (JSON.stringify(s[k]) !== JSON.stringify(v)) out[k] = v;
    if (Object.keys(out).length) strikeStore.setState(out as Partial<StrikeHud>);
}
