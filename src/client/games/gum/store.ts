// What the Wobble Gum HUD draws. The match writes it; hud.tsx reads it. No React here.

import { createStore } from 'zustand/vanilla';
import type { PetInst, Variant } from './pets';

export type ShopTab = 'flavors' | 'gum' | 'zones' | 'rebirth' | 'passes' | 'premium';
export type PetsTab = 'pets' | 'trade';

/** an egg that just hatched: what came out (codes, see petCode), which were new kinds, which were thrown away (Auto
 *  Pet Delete), and which is the rarest */
export interface Hatch { id: number; items: { code: string; isNew: boolean; gone: boolean }[]; best: number }

/** an island on the elevation bar */
export interface ElevMark { i: number; name: string; y: number; col: string; reached: boolean; here: boolean }
/** the elevation bar: the world I'm in, how high I am, its top, and its islands */
export interface Elev { world: 1 | 2 | 3; y: number; top: number; marks: ElevMark[] }

/** where the egg I'm standing at is on screen (px from the canvas's top left), for its odds card. Written every frame
 *  by the match, read by the card each frame: not React state, so a moving camera doesn't re-render the HUD. */
export const eggAnchor = { x: 0, y: 0, on: false };

export interface TradeView {
    /** 'out' = I asked and wait; 'in' = they asked me; 'open' = both choosing; 'commit' = it's going through */
    phase: 'out' | 'in' | 'open' | 'commit';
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
    /** which flavor and gum I own (indexes into FLAVORS and GUMS) */
    flavor: number;
    gum: number;
    /** the island I'm on, and the highest one I've reached */
    zone: number;
    top: number;
    /** how high the bubble I'm holding carries me (studs) */
    jump: number;
    /** the island above: its name, the bubble each hop takes, whether my flavor can hold that much, and the way up */
    next: { name: string; need: number; fits: boolean; path: string } | null;
    /** on the last island of World 1 or 2: the portal to the next world, whether it's open, and the rebirths it takes */
    portal: { open: boolean; rebirths: number; to: 2 | 3; need: number } | null;
    /** 1 once World 2 is open, and World 3 */
    w2: 0 | 1;
    w3: 0 | 1;
    /** gems (for enchanting pets), what my pets add to each one I pick up (0.5 = +50%), and gems just picked up */
    gems: number;
    gemBoost: number;
    gemGain: { id: number; text: string } | null;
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
    /** what pets and rebirths together multiply coins by, and every puff by */
    boost: number;
    puff: number;
    rebirths: number;
    /** the Wobble Gum passes I own; Auto Summon is on; the pet kinds Auto Pet Delete throws away */
    passes: string[];
    auto: boolean;
    trash: string[];
    elev: Elev | null;
    elevOn: boolean;
    /** a gust blowing (-1..1 across the way) */
    gust: number;
    petsOpen: PetsTab | null;
    trade: TradeView | null;
    /** the premium egg stand I'm at (an egg id), a premium hatch going through the server, and premium pets that
     *  wait for room in my storage */
    premNear: string | null;
    premBusy: boolean;
    premWait: number;
}

export const initialHud = (): GumHud => ({
    on: false, coins: 0, bubble: 0, cap: 25, flavor: 0, gum: 0, zone: 0, top: 0, jump: 0, next: null, portal: null, w2: 0, w3: 0, gems: 0, gemBoost: 0, gemGain: null, sell: null, egg: null, hatch: null, shop: null, msg: null, gain: null,
    players: [], inv: [], eq: [], seen: [], rolls: 0, slots: 0, maxPets: 30, boost: 1, puff: 1, rebirths: 0, passes: [], auto: false, trash: [], elev: null, elevOn: true, gust: 0,
    petsOpen: null, trade: null, premNear: null, premBusy: false, premWait: 0,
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
    /** open n eggs at the stand I'm at (1, 3, or 10 with the pass) */
    hatch: none as (n: number) => void,
    /** Auto Summon on or off; a pet kind in or out of Auto Pet Delete's bin; the elevation bar shown or hidden */
    auto: none as () => void,
    trash: none as (kind: string) => void,
    elev: none as () => void,
    equip: none as (id: number) => void,
    equipBest: none as () => void,
    release: none as (id: number) => void,
    /** five of a kind in one variant become one of the next */
    fuse: none as (kind: string, from: Variant) => void,
    buySlots: none as () => void,
    /** spend gems on a new (random) enchant for a pet */
    enchant: none as (id: number) => void,
    tradeAsk: none as (peer: string) => void,
    tradeAnswer: none as (yes: boolean) => void,
    tradeToggle: none as (id: number) => void,
    tradeReady: none as (on: boolean) => void,
    tradeCancel: none as () => void,
    /** buy and hatch n of a premium egg with Wobux: null when it went through, else what went wrong */
    buyPremium: (async () => 'Not in Wobble Gum') as (egg: string, n: number) => Promise<string | null>,
};
const fresh = { ...gumActions };
export const resetActions = (): void => { Object.assign(gumActions, fresh); };
