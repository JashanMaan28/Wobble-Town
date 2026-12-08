// What the Wobble Defense HUD draws. The match writes it; hud.tsx reads it. No React here.

import { createStore } from 'zustand/vanilla';
import type { TargetMode } from './core/defs';
import type { Selection } from './net/protocol';
import type { Rewards } from './meta/rewards';
import type { Pull } from './meta/summon';
import { newSave, type Save } from './meta/save';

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
    /** its mechanics' bars (a stash tree filling up) */
    bars: { label: string; have: number; cap: number }[];
    /** its mechanics' buttons (only its owner can use them); the first two get the C and V keys */
    actions: CardAction[];
}

export interface CardAction {
    id: string;
    label: string;
    ready: boolean;
    tone: 'sun' | 'leaf' | 'sky' | 'grape';
    icon: 'coins' | 'fast' | 'sparkle' | 'up';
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
}

export const defaultSel = (): Selection => ({ mode: 'story', world: 'blossom', act: 'blossom-1', hard: false, curses: [], challenge: null, mod: null });

export const initialHud = (): DefenseHud => ({
    on: false, screen: 'hub', panel: 'play', save: newSave(), host: true, sel: defaultSel(), others: [], now: Date.now(),
    match: null, slots: [], picked: -1, card: null, msg: null, banner: null, results: null, reveal: null, touch: false, unitPage: null,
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
    /** use one of the picked unit's mechanic actions (CardAction.id) */
    act: (_id: string): void => {},
    target: (_mode: TargetMode): void => {},
    closeCard: (): void => {},
    skip: (): void => {},
    closeResults: (): void => {},
};
