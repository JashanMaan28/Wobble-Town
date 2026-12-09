// What the Wobble Defense HUD draws. The match writes it; hud.tsx reads it. No React here.

import { createStore } from 'zustand/vanilla';
import type { TargetMode } from './core/defs';
import type { Selection } from './net/protocol';
import type { Rewards } from './meta/rewards';
import type { Pull } from './meta/summon';
import { newSave, type Save } from './meta/save';
import { autoOff, type AutoSettings, type ManagerRow } from './manager';

export type Panel = 'play' | 'summon' | 'units' | 'quests' | null;

export interface SlotView { slot: number; unit: string; cost: number; placed: number; cap: number; can: boolean }

export interface CardView {
    uid: number;
    unit: string;
    mine: boolean;
    owner: string;
    level: number;
    top: number;
    next: number | null;
    nextNote: string | null;
    sell: number;
    mode: TargetMode;
    lines: string[];
    kills: number;
    dealt: number;
    /** stash units: cash in the tree and what it holds at most, the fruit it is growing, and AJ's state */
    tree: { have: number; cap: number; fruit: string } | null;
    aj: { name: string; ready: boolean; wait: number; out: number } | null;
}

export interface MatchView {
    phase: 'prep' | 'run' | 'won' | 'lost';
    wave: number;
    waves: number;
    /** seconds until the next wave starts by itself, or -1 */
    next: number;
    base: number;
    baseMax: number;
    cash: number;
    skips: number;
    players: number;
    mySkip: boolean;
    boss: { name: string; hp: number; max: number; shield: number } | null;
    title: string;
}

export interface DefenseHud {
    on: boolean;
    screen: 'hub' | 'match';
    panel: Panel;
    save: Save;
    /** am I the one who picks what to play (the sim) */
    host: boolean;
    sel: Selection;
    others: { id: string; name: string }[];
    now: number;
    match: MatchView | null;
    slots: SlotView[];
    picked: number;
    card: CardView | null;
    msg: { id: number; text: string } | null;
    banner: { id: number; title: string; sub: string } | null;
    results: { won: boolean; waves: number; title: string; rewards: Rewards } | null;
    reveal: { id: number; pulls: Pull[] } | null;
    touch: boolean;
    /** the unit whose page is open in the Units panel */
    unitPage: string | null;
    /** the unit manager: open or not, its lines (filled only while open), my totals, and the autopilot */
    mgr: boolean;
    rows: ManagerRow[];
    army: { placed: number; maxPlaced: number; dps: number; income: number; worth: number; ready: number; full: number; upgrades: number };
    auto: AutoSettings;
    /** match speed (speed.ts): what the sim runs at, and whether 3x to 5x are open */
    speed: number;
}

export const defaultSel = (): Selection => ({ mode: 'story', world: 'blossom', act: 'blossom-1', hard: false, curses: [], challenge: null, mod: null });

export const initialHud = (): DefenseHud => ({
    on: false, screen: 'hub', panel: 'play', save: newSave(), host: true, sel: defaultSel(), others: [], now: Date.now(),
    match: null, slots: [], picked: -1, card: null, msg: null, banner: null, results: null, reveal: null, touch: false, unitPage: null,
    mgr: false, rows: [], army: { placed: 0, maxPlaced: 0, dps: 0, income: 0, worth: 0, ready: 0, full: 0, upgrades: 0 }, auto: autoOff(), speed: 1,
});

export const defenseHud = createStore<DefenseHud>(initialHud);

/** what the HUD's buttons do: the match fills these in while it runs */
export const defenseActions = {
    panel: (_p: Panel): void => {},
    select: (_sel: Selection): void => {},
    start: (): void => {},
    summon: (_n: 1 | 10): void => {},
    closeReveal: (): void => {},
    setTeam: (_slot: number, _id: string | null): void => {},
    train: (_id: string, _levels: number): void => {},
    reroll: (_id: string): void => {},
    awaken: (_id: string): void => {},
    perk: (_id: string, _tier: number, _p: 0 | 1): void => {},
    buyEcho: (_id: string): void => {},
    unitPage: (_id: string | null): void => {},
    pick: (_slot: number): void => {},
    place: (): void => {},
    upgrade: (): void => {},
    sell: (): void => {},
    harvest: (): void => {},
    callAj: (): void => {},
    target: (_mode: TargetMode): void => {},
    closeCard: (): void => {},
    skip: (): void => {},
    /** the unit manager: open or close it, and everything the card does, by uid */
    manager: (_open?: boolean): void => {},
    mUpgrade: (_uid: number, _max?: boolean): void => {},
    mSell: (_uid: number): void => {},
    mTarget: (_uid: number, _mode: TargetMode): void => {},
    mHarvest: (_uid: number): void => {},
    mAbility: (_uid: number): void => {},
    /** open the unit's card and swing the camera to it */
    mLocate: (_uid: number): void => {},
    /** put a unit in auto-upgrade (units start held) or take it out */
    mAuto: (_uid: number): void => {},
    /** upgrade this unit before anything else */
    mFocus: (_uid: number): void => {},
    /** the same, for a list of units (the ones the manager shows) */
    allUpgrade: (_uids: number[]): void => {},
    allHarvest: (_uids: number[]): void => {},
    allAbility: (_uids: number[]): void => {},
    allTarget: (_uids: number[], _mode: TargetMode): void => {},
    allSell: (_uids: number[]): void => {},
    allAuto: (_uids: number[], _on: boolean): void => {},
    setAuto: (_patch: Partial<AutoSettings>): void => {},
    /** set the match speed (the sim only; 3x and up need the speed pass) */
    setSpeed: (_v: number): void => {},
    /** buy the speed pass with Wobux; resolves to an error, or null when bought */
    buySpeedPass: async (): Promise<string | null> => null,
    closeResults: (): void => {},
};
