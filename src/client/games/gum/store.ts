// What the Wobble Gum HUD draws. The match writes it; hud.tsx reads it. No React here.

import { createStore } from 'zustand/vanilla';

export type ShopTab = 'flavors' | 'gum' | 'zones';

export interface GumHud {
    on: boolean;
    coins: number;
    bubble: number;
    cap: number;
    /** which flavour and gum I own (indexes into FLAVORS and GUMS) */
    flavor: number;
    gum: number;
    /** the island I'm on, and the highest one I've reached */
    zone: number;
    top: number;
    /** how high the bubble I'm holding carries me (studs) */
    jump: number;
    /** the island above: its name, the bubble it takes, and whether my flavour can hold that much */
    next: { name: string; need: number; fits: boolean } | null;
    /** standing at the sell stand: what the bubble is worth here */
    sell: { value: number; mult: number } | null;
    shop: ShopTab | null;
    msg: { id: number; text: string } | null;
    /** coins just earned, floating up from the purse */
    gain: { id: number; text: string } | null;
    /** other people in this world */
    others: number;
    /** pets I own (id -> how many), the ones walking with me, what they multiply coins by, and summons so far */
    pets: Record<string, number>;
    eq: string[];
    mult: number;
    rolls: number;
    petsOpen: boolean;
    /** a summon being shown: what came out, which were new, and which is the rarest */
    reveal: Reveal | null;
}

export interface Reveal { id: number; tier: number; items: { pet: string; isNew: boolean }[]; best: number }

export const initialHud = (): GumHud => ({
    on: false, coins: 0, bubble: 0, cap: 25, flavor: 0, gum: 0, zone: 0, top: 0, jump: 0, next: null, sell: null, shop: null, msg: null, gain: null, others: 0,
    pets: {}, eq: [], mult: 1, rolls: 0, petsOpen: false, reveal: null,
});

export const gumHud = createStore<GumHud>(initialHud);

/** what the HUD's buttons do: the match fills these in while it runs */
export const gumActions = {
    sell: (): void => {},
    buyFlavor: (_i: number): void => {},
    buyGum: (_i: number): void => {},
    warp: (_i: number): void => {},
    shop: (_tab: ShopTab | null): void => {},
    pets: (_open: boolean): void => {},
    summon: (_tier: number, _n: number): void => {},
    equip: (_id: string): void => {},
    equipBest: (): void => {},
    closeReveal: (): void => {},
    /** the on-screen blow button (touch): held or let go */
    blow: (_on: boolean): void => {},
};
