// What the Wobble Gum HUD draws. The match writes it; hud.tsx reads it. No React here.

import { createStore } from 'zustand/vanilla';
import type { PetInst } from './pets';

export type ShopTab = 'flavors' | 'gum' | 'zones' | 'rebirth';
export type PetsTab = 'pets' | 'trade';

/** an egg that just hatched: what came out (codes, see petCode), which were new kinds, and which is the rarest */
export interface Hatch { id: number; items: { code: string; isNew: boolean }[]; best: number }

export interface TradeView {
    /** 'out' = I asked and wait; 'in' = they asked me; 'open' = both choosing */
    phase: 'out' | 'in' | 'open';
    name: string;
    /** my pets on the table (ids), theirs (codes) */
    mine: number[];
    theirs: string[];
    ready: boolean;
    theirReady: boolean;
}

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
    /** the island above: its name, the bubble each cloud hop takes, and whether my flavour can hold that much */
    next: { name: string; need: number; fits: boolean } | null;
    /** standing at the sell stand: what the bubble is worth here */
    sell: { value: number; mult: number } | null;
    /** standing at an egg: which, and whether a hatch is going on */
    egg: { tier: number } | null;
    hatch: Hatch | null;
    shop: ShopTab | null;
    msg: { id: number; text: string } | null;
    /** coins just earned, floating up from the purse */
    gain: { id: number; text: string } | null;
    /** the other people in this world */
    players: { id: string; name: string }[];
    /** my pets, the ones walking with me (ids), kinds ever found, eggs opened, storage */
    inv: PetInst[];
    eq: number[];
    seen: string[];
    rolls: number;
    slots: number;
    maxPets: number;
    /** what pets and rebirths together multiply coins by */
    boost: number;
    rebirths: number;
    petsOpen: PetsTab | null;
    trade: TradeView | null;
}

export const initialHud = (): GumHud => ({
    on: false, coins: 0, bubble: 0, cap: 25, flavor: 0, gum: 0, zone: 0, top: 0, jump: 0, next: null, sell: null, egg: null, hatch: null, shop: null, msg: null, gain: null,
    players: [], inv: [], eq: [], seen: [], rolls: 0, slots: 0, maxPets: 30, boost: 1, rebirths: 0, petsOpen: null, trade: null,
});

export const gumHud = createStore<GumHud>(initialHud);

const none = (): void => {};
/** what the HUD's buttons do: the match fills these in while it runs */
export const gumActions = {
    sell: none as () => void,
    buyFlavor: none as (i: number) => void,
    buyGum: none as (i: number) => void,
    warp: none as (i: number) => void,
    shop: none as (tab: ShopTab | null) => void,
    rebirth: none as () => void,
    pets: none as (tab: PetsTab | null) => void,
    /** open n eggs at the stand I'm at */
    hatch: none as (n: number) => void,
    equip: none as (id: number) => void,
    equipBest: none as () => void,
    release: none as (id: number) => void,
    fuse: none as (kind: string) => void,
    buySlots: none as () => void,
    tradeAsk: none as (peer: string) => void,
    tradeAnswer: none as (yes: boolean) => void,
    tradeToggle: none as (id: number) => void,
    tradeReady: none as (on: boolean) => void,
    tradeCancel: none as () => void,
};
export const resetActions = (): void => { for (const k of Object.keys(gumActions) as (keyof typeof gumActions)[]) (gumActions as Record<string, unknown>)[k] = none; };
