// The unit manager: everything the unit card does, for all my placed units at once, plus the autopilot that
// upgrades, harvests, calls abilities and skips for me. Pure: it reads a State and says what to do; match.ts
// turns that into the same commands the card sends, so it works the same alone, as the sim and as a mirror.

import type { TargetMode } from './core/defs';
import { upgradeCostAt, isFarm } from './core/placement';
import type { Placed, State } from './core/state';
import { maxLevel } from './core/stats';

/** how the autopilot picks the next upgrade: the cheapest one, the lowest level, or the biggest damage gain per cash */
export type AutoPlan = 'cheap' | 'even' | 'power';
export const AUTO_PLANS: readonly AutoPlan[] = ['cheap', 'even', 'power'];

export interface AutoSettings {
    upgrade: boolean;
    /** stash units: harvest the tree when it is full (it grows no more) */
    harvest: boolean;
    /** call abilities as soon as they are ready and there is something to hit */
    ability: boolean;
    /** vote to skip as soon as I can */
    skip: boolean;
    plan: AutoPlan;
    /** cash the autopilot leaves alone */
    reserve: number;
}

export const RESERVES: readonly number[] = [0, 100, 250, 500, 1000, 2500, 5000];
/** kept on the account next to the save (the runner names it wobbleTown.defense.auto) */
export const AUTO_KEY = 'auto';
export const autoOff = (): AutoSettings => ({ upgrade: false, harvest: false, ability: false, skip: false, plan: 'cheap', reserve: 0 });

/** read saved autopilot settings, trusting nothing */
export function readAuto(raw: string | null): AutoSettings {
    const a = autoOff();
    if (!raw) return a;
    try {
        const o = JSON.parse(raw) as Record<string, unknown>;
        if (!o || typeof o !== 'object') return a;
        for (const k of ['upgrade', 'harvest', 'ability', 'skip'] as const) if (typeof o[k] === 'boolean') a[k] = o[k];
        if (AUTO_PLANS.includes(o.plan as AutoPlan)) a.plan = o.plan as AutoPlan;
        if (RESERVES.includes(o.reserve as number)) a.reserve = o.reserve as number;
    } catch { /* a broken save starts over */ }
    return a;
}

/**
 * per-unit switches the manager keeps for one match: put in auto-upgrade (units start held: the autopilot
 * only upgrades the ones I add), and upgraded before anything else (a focused unit is always in auto-upgrade)
 */
export interface UnitFlags { auto: Set<number>; focus: Set<number> }
export const newFlags = (): UnitFlags => ({ auto: new Set(), focus: new Set() });

/** one line of the manager */
export interface ManagerRow {
    uid: number;
    unit: string;
    mine: boolean;
    owner: string;
    slot: number;
    level: number;
    top: number;
    /** the next upgrade's price, or null at the top */
    next: number | null;
    /** how many upgrades the cash I have buys right now, and what they cost together */
    max: { n: number; cost: number };
    sell: number;
    spent: number;
    mode: TargetMode;
    /** farms and stash trees don't pick targets */
    targets: boolean;
    kills: number;
    dealt: number;
    /** damage a second against one target, with buffs */
    dps: number;
    /** seconds between attacks, with buffs (0 = doesn't attack) */
    every: number;
    income: number;
    ability: { name: string; ready: boolean; wait: number; cooldown: number; out: number } | null;
    tree: { have: number; cap: number } | null;
    /** seconds left asleep (dozers) */
    sleep: number;
    auto: boolean;
    focus: boolean;
}

/** damage a second against one target, with the buffs it has now */
export function dpsOf(u: Pick<Placed, 'stats' | 'buff'>): number {
    const st = u.stats;
    if (st.damage <= 0) return 0;
    return (st.damage * st.own * (1 + u.buff.damage) * st.hits) / Math.max(0.05, st.cooldown / (1 + u.buff.speed));
}

/** how many upgrades in a row `cash` pays for, and what they cost together */
export function upgradesWithin(s: State, u: Placed, cash: number): { n: number; cost: number } {
    let n = 0, cost = 0;
    for (let lv = u.level; ; lv++) {
        const c = upgradeCostAt(s, u, lv);
        if (c === null || cost + c > cash) break;
        cost += c; n++;
    }
    return { n, cost };
}

const abilityName = (u: Placed): string => u.def.name.split(' & ')[0]!;

/** an ability the autopilot (or "all abilities") should fire now: ready, nothing out, a wave on and enemies about */
export function abilityDue(s: State, u: Placed): boolean {
    return !!u.stats.ability && s.phase === 'run' && u.abil <= 0 && u.active <= 0 && s.enemies.some((e) => !e.dead);
}

/**
 * should auto-skip vote now? A skip vote is a toggle and a mirror sees it counted only after a snapshot, so
 * it votes once per wave (votes reset when a wave starts) and never again: voting twice would take it back.
 * Unvoting by hand also sticks until the next wave.
 */
export function skipDue(s: State, voted: boolean, votedWave: number): boolean {
    return !voted && votedWave !== s.wave && (s.phase === 'prep' || s.phase === 'run');
}

export const treeCap = (u: Placed): number => (u.stats.stash ? Math.round(u.stats.income) * u.stats.stash.waves : 0);
/** a stash tree that grows no more until it is harvested */
export const treeFull = (u: Placed): boolean => !!u.stats.stash && u.stash > 0 && Math.floor(u.stash) >= treeCap(u);

/** the 'power' plan's order: the most damage a second per cash first (negative keys), then farms and supports, cheapest first */
function powerKey(u: Placed, cost: number, statsAt: (u: Placed, level: number) => Placed['stats']): number {
    const gain = dpsOf({ stats: statsAt(u, u.level + 1), buff: u.buff }) - dpsOf(u);
    return gain > 0 ? -gain / cost : cost;
}

/**
 * the unit the autopilot upgrades next, or null to wait. Focused units come first and are saved up for;
 * otherwise the first affordable one in the plan's order. Only units put in auto-upgrade are touched.
 */
export function pickUpgrade(s: State, owner: string, cash: number, a: AutoSettings, f: UnitFlags,
    statsAt: (u: Placed, level: number) => Placed['stats']): Placed | null {
    const budget = cash - a.reserve;
    const cands: { u: Placed; cost: number; key: number }[] = [];
    for (const u of s.units) {
        if (u.owner !== owner || !f.auto.has(u.uid)) continue;
        const cost = upgradeCostAt(s, u, u.level);
        if (cost === null) continue;
        const key = a.plan === 'cheap' ? cost : a.plan === 'even' ? u.level * 1e6 + cost : powerKey(u, cost, statsAt);
        cands.push({ u, cost, key });
    }
    if (!cands.length) return null;
    cands.sort((x, y) => x.key - y.key || x.u.uid - y.u.uid);
    const focus = cands.filter((c) => f.focus.has(c.u.uid));
    if (focus.length) return focus[0]!.cost <= budget ? focus[0]!.u : null;
    return cands.find((c) => c.cost <= budget)?.u ?? null;
}

/** the manager's line for a unit */
export function rowOf(s: State, u: Placed, me: string, cash: number, f: UnitFlags, refund: number): ManagerRow {
    const st = u.stats, awake = u.load.awakened && !s.rules.basics;
    const mine = u.owner === me;
    return {
        uid: u.uid, unit: u.def.id, mine, owner: s.players.find((p) => p.id === u.owner)?.name ?? '', slot: u.slot,
        level: u.level, top: maxLevel(u.def, awake), next: upgradeCostAt(s, u, u.level),
        max: mine ? upgradesWithin(s, u, cash) : { n: 0, cost: 0 },
        sell: refund, spent: Math.round(u.spent), mode: u.mode, targets: !isFarm(u.def),
        kills: u.kills, dealt: Math.round(u.dealt), dps: Math.round(dpsOf(u)),
        every: st.damage > 0 ? st.cooldown / (1 + u.buff.speed) : 0, income: Math.round(st.income),
        ability: st.ability ? { name: abilityName(u), ready: u.abil <= 0, wait: Math.ceil(u.abil), cooldown: st.ability.cooldown, out: Math.ceil(u.active) } : null,
        tree: st.stash ? { have: Math.floor(u.stash), cap: treeCap(u) } : null,
        sleep: Math.ceil(u.sleep),
        auto: f.auto.has(u.uid), focus: f.focus.has(u.uid),
    };
}
