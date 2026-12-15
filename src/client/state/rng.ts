// Wobble RNG on this screen: what the server last told me about my rolling, the reel showing the rolls it gave me
// one at a time, auto-roll, the cutscene for a rare one, and the town's feed of rare rolls. The server decides
// everything (server/rng.ts); this only asks and shows.
//
// Rolls are earned by time (shared/rng/view.ts ROLL_BANK): I keep my own guess of the bank so the button can show
// its cooldown and auto-roll can ask for a few at once (one message every few rolls). The reel shows each roll for
// about a roll's time, so auto-roll paces itself by the reel.

import { createStore } from 'zustand/vanilla';
import { AURA, BANNER_TIER, ANNOUNCE_TIER, oddsText, tierRank, type BiomeId } from '../../shared/rng/auras';
import { BIOMES, RARE_BIOMES } from '../../shared/rng/biomes';
import { boostsOf, rollMs, BONUS_EVERY } from '../../shared/rng/boosts';
import { FAST_ROLL_MS, ROLL_BANK, type RngView } from '../../shared/rng/view';
import { luckNow, type RollResult } from '../../shared/rng/roll';
import { SHOP } from '../../shared/shop';
import type { NetClient, Off } from '../net/types';
import { gameStore } from './game';
import { cutPlan } from './rngcut';
import { toast } from './hud';
import { systemLine } from './session';

export type RngPanel = 'auras' | 'potions' | 'charms' | 'index' | 'drops';

export interface FeedLine { id: number; name: string; a: string; luck: number; star?: boolean; drop?: string; me?: boolean; at: number }
export interface Reel { r: RollResult; t0: number; dur: number }

export interface RngUi {
    /** what the server last said about my rolling (null: not asked yet) */
    view: RngView | null;
    /** the server's clock minus mine (ms) */
    skew: number;
    /** the roll button and its bar are on screen (the shrine opens it; kept between visits) */
    dock: boolean;
    panel: RngPanel | null;
    auto: boolean;
    /** quick roll: no reel for anything below Rare */
    quick: boolean;
    /** put on each new best aura when it's rolled */
    autoWear: boolean;
    /** the roll on the reel now */
    reel: Reel | null;
    /** rolls the server gave me that the reel hasn't shown yet */
    queue: RollResult[];
    /** the last roll the reel landed on */
    last: RollResult | null;
    /** a rare roll's moment on screen */
    cut: { r: RollResult; t0: number; ms: number } | null;
    /** rare rolls round the town (and mine), newest last */
    feed: FeedLine[];
    /** a banner across the screen for a legendary roll or rarer by anyone */
    banner: FeedLine | null;
    /** my guess of the rolls banked */
    tok: number;
    biome: { b: BiomeId; until: number; nx: BiomeId } | null;
    /** a roll asked for and not answered yet */
    pending: boolean;
}

const KEEP = 'wt.rng';
const saved = (): Partial<Pick<RngUi, 'dock' | 'quick' | 'autoWear'>> => { try { return JSON.parse(localStorage.getItem(KEEP) ?? '{}') as Partial<RngUi>; } catch { return {}; } };

export const rngStore = createStore<RngUi>(() => ({
    view: null, skew: 0, dock: false, panel: null, auto: false, quick: false, autoWear: true,
    reel: null, queue: [], last: null, cut: null, feed: [], banner: null, tok: 1, biome: null, pending: false,
    ...saved(),
}));

rngStore.subscribe((s, p) => {
    if (s.dock !== p.dock || s.quick !== p.quick || s.autoWear !== p.autoWear) {
        try { localStorage.setItem(KEEP, JSON.stringify({ dock: s.dock, quick: s.quick, autoWear: s.autoWear })); } catch { /* private mode */ }
    }
});

/** the server's clock now */
export const serverNow = (): number => Date.now() + rngStore.getState().skew;

/** how long a roll takes to earn for me now (ms) */
export function myRollMs(): number {
    const v = rngStore.getState().view;
    if (v?.cheat?.fast) return FAST_ROLL_MS;   // an admin's fast rolls
    return v ? rollMs(boostsOf(v.s.fx, v.s.ch, serverNow()).speed) : rollMs(0);
}

/** the luck the HUD shows: potions, charms, the weather, and an admin's luck cheat */
export function myLuck(view: RngView | null, biome: BiomeId | undefined, now: number): number {
    if (!view || !biome) return 1;
    return luckNow(view.s, biome, now) * Math.max(1, view.cheat?.luck ?? 1);
}


/** rolls until the next bonus roll (1 = the next one) */
export const bonusIn = (rolls: number): number => BONUS_EVERY - (rolls % BONUS_EVERY);

/**
 * someone else's rare roll, told at the moment their orb bursts on their screen (the town's lobby events and the
 * sting for it listen: town/rng/rngtown.ts)
 */
export const rngFxHeard = new Set<(m: { id: number | string; a: string }) => void>();

let net: NetClient | null = null;
let feedId = 0;
let lastT = 0;
let wobuxChanged: () => void = () => {};

/** ask the server */
const ask = (k: Parameters<NetClient['rng']>[0], id?: string, n?: number): void => { if (net && net.status === 'on') net.rng(k, id, n); };

export const rngHi = (): void => ask('hi');
export const wearAura = (id: string): void => ask('eq', id);
export const buyPotion = (id: string, n: number): void => ask('buy', id, n);
export const drinkPotion = (id: string): void => ask('drink', id);
export const craftCharm = (id: string): void => ask('craft', id);

/** open the roll bar (the shrine does it) */
export function openRng(panel: RngPanel | null = null): void {
    rngStore.setState({ dock: true, panel });
    if (!rngStore.getState().view) rngHi();
}
export const closeRngPanel = (): void => rngStore.setState({ panel: null });
export const closeRng = (): void => rngStore.setState({ dock: false, panel: null, auto: false });

/** one roll, now (the button) */
export function rollNow(): void {
    const s = rngStore.getState();
    if (s.pending || s.queue.length >= 2 || gameStore.getState().phase !== 'town') return;
    if (s.tok + 0.15 < 1) return;
    rngStore.setState({ pending: true });
    ask('roll', undefined, 1);
}

export const setAuto = (on: boolean): void => { autoKick = on; rngStore.setState({ auto: on }); };
/** auto-roll's first ask goes straight away; after that it waits until three rolls are banked (one message for three) */
let autoKick = false;
/** end a rare roll's moment now (a click, a tap or Esc) */
export const skipCut = (): void => { if (rngStore.getState().cut) rngStore.setState({ cut: null }); };

function addFeed(l: Omit<FeedLine, 'id' | 'at'>): FeedLine {
    const line = { ...l, id: ++feedId, at: Date.now() };
    rngStore.setState((s) => ({ feed: [...s.feed, line].slice(-30) }));
    return line;
}

function rareText(name: string, a: string, drop?: string): string {
    const au = AURA.get(a)!;
    const d = drop ? ` and found ${SHOP.get(drop)?.name ?? 'something'}` : '';
    return `${name} rolled ${au.name} (${oddsText(au.n)})${d}!`;
}

/** the reel landed on a roll: show it, put it on, tell the town feed */
function land(r: RollResult): void {
    const s = rngStore.getState(), a = AURA.get(r.a);
    if (!a) return;
    const rank = tierRank(a.tier), plan = cutPlan(a.tier);
    const patch: Partial<RngUi> = { last: r, reel: null };
    if (plan) patch.cut = { r, t0: Date.now(), ms: plan.ms };
    if (rank >= tierRank(ANNOUNCE_TIER) || r.drop) {
        const line = addFeed({ name: 'You', a: r.a, luck: r.luck, ...(r.star ? { star: true } : {}), ...(r.drop ? { drop: r.drop } : {}), me: true });
        if (rank >= tierRank(BANNER_TIER)) patch.banner = line;
    }
    rngStore.setState(patch);
    if (r.drop) toast(`You found ${SHOP.get(r.drop)?.name ?? 'a cosmetic'}! It's in your Locker`, 4000);
    if (r.gift) toast('A free Clover Tonic! (every 500 rolls)', 2600);
    // the new best goes on (if I want it to)
    const eq = AURA.get(s.view?.s.eq ?? '');
    if (s.autoWear && (!eq || a.n > eq.n) && (s.view?.s.a[r.a] ?? 0) > 0) wearAura(r.a);
}

/** every 100 ms while the bar is open: the bank, the reel, auto-roll */
function tick(): void {
    const now = Date.now(), dt = lastT ? now - lastT : 0;
    lastT = now;
    const s = rngStore.getState();
    if (!s.dock && !s.reel && !s.queue.length && !s.cut) return;
    const ms = myRollMs();
    const patch: Partial<RngUi> = {};
    if (s.tok < ROLL_BANK) patch.tok = Math.min(ROLL_BANK, s.tok + dt / ms);
    // a rare roll holds the reel until its moment is over
    if (s.cut && now - s.cut.t0 > s.cut.ms) patch.cut = null;
    const holding = s.cut && now - s.cut.t0 <= s.cut.ms;
    if (s.reel && now - s.reel.t0 >= s.reel.dur) { rngStore.setState(patch); land(s.reel.r); return; }
    if (!s.reel && !holding && s.queue.length) {
        const [r, ...rest] = s.queue;
        const a = AURA.get(r!.a)!;
        const fast = s.quick && tierRank(a.tier) < tierRank('rare');
        patch.reel = { r: r!, t0: now, dur: fast ? 160 : Math.min(2000, ms * 0.85) };
        patch.queue = rest;
    }
    // auto-roll: when the reel is nearly through what it has, ask for three at once (each message costs, on the free
    // plan: one for every roll would be three times the bill)
    const tok = patch.tok ?? s.tok;
    if (s.auto && !s.pending && !(patch.queue ?? s.queue).length && gameStore.getState().phase === 'town') {
        const reel = patch.reel ?? s.reel;
        const left = reel ? reel.t0 + reel.dur - now : 0;
        if (left < 400 && tok + 0.15 >= (autoKick ? 1 : Math.min(3, ROLL_BANK))) {
            patch.pending = true;
            autoKick = false;
            ask('roll', undefined, Math.max(1, Math.min(3, Math.floor(tok + 0.15))));
        }
    }
    if (s.auto && gameStore.getState().phase !== 'town') patch.auto = false;
    rngStore.setState(patch);
}

/** connect Wobble RNG to the server */
export function bindRng(n: NetClient, opts: { wobuxChanged(): void; ownedChanged(): void }): Off {
    net = n;
    wobuxChanged = opts.wobuxChanged;
    const timer = setInterval(tick, 100);
    const waits = new Set<ReturnType<typeof setTimeout>>();
    const offs: Off[] = [
        n.on('welcome', () => {
            rngStore.setState({ view: null, pending: false, auto: false, queue: [], reel: null, tok: 1 });
            if (rngStore.getState().dock) rngHi();
        }),
        n.on('rng', (m) => {
            const s = rngStore.getState(), patch: Partial<RngUi> = {};
            if (m.v) {
                patch.view = m.v;
                patch.skew = m.v.now - Date.now();
                patch.biome = { b: m.v.biome, until: m.v.until, nx: m.v.nx };
            }
            if (m.r) {
                patch.pending = false;
                if (!m.r.length) patch.tok = Math.min(s.tok, 0.5);
                else { patch.tok = Math.max(0, s.tok - m.r.length); patch.queue = [...s.queue, ...m.r]; }
                if (m.r.some((r) => r.drop)) opts.ownedChanged();
            }
            if (m.w !== undefined) wobuxChanged();
            if (m.od) opts.ownedChanged();
            if (m.note) toast(m.note, 3000);
            if (m.e) {
                patch.pending = false;
                if (s.auto && m.r) patch.auto = false;
                toast(m.e, 2600);
            }
            rngStore.setState(patch);
        }),
        n.on('rngFx', (m) => {
            const a = AURA.get(m.a);
            if (!a) return;
            // told once the roller's own reel has landed and their moment has burst, so nobody near them hears of
            // it before they see it
            const t = setTimeout(() => {
                waits.delete(t);
                const line = addFeed({ name: m.name, a: m.a, luck: m.luck, ...(m.star ? { star: true } : {}), ...(m.drop ? { drop: m.drop } : {}) });
                for (const f of rngFxHeard) f({ id: m.id, a: m.a });
                systemLine(rareText(m.name, m.a, m.drop));
                // a banner across the screen for the rarest, but never over a match
                if (tierRank(a.tier) >= tierRank(BANNER_TIER) && gameStore.getState().phase === 'town') rngStore.setState({ banner: line });
            }, 1800 + (cutPlan(a.tier)?.burst ?? 0));
            waits.add(t);
        }),
        n.on('biome', (m) => {
            const was = rngStore.getState().biome;
            rngStore.setState({ biome: { b: m.b, until: m.until, nx: m.nx } });
            if (was && was.b !== m.b && RARE_BIOMES.has(m.b)) systemLine(`${BIOMES[m.b].name} over the Lucky Shrine! ${BIOMES[m.b].line}`);
            else if (RARE_BIOMES.has(m.nx) && (!was || was.nx !== m.nx)) systemLine(`${BIOMES[m.nx].name} coming to the Lucky Shrine in a few minutes`);
        }),
        n.on('status', (st) => { if (st !== 'on') rngStore.setState({ pending: false, auto: false }); }),
    ];
    return () => { clearInterval(timer); for (const t of waits) clearTimeout(t); for (const o of offs) o(); net = null; };
}
