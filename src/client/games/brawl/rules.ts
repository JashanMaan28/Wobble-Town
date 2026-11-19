// Wobble Brawl's rules as plain numbers and functions (no three.js, no DOM), so they can be tested:
// the hand-tuned constants, damage and knockback, energy costs, who has won, and who plays on which team.

import { clamp, lerp, seededRng, type Rng } from '../../engine/math';
import { randomAvatar } from '../../engine/avatar/items';
import type { Json } from '../../../shared/protocol';
import type { LobbyPlayer, RosterEntry } from '../types';
import { CHAMP_ORDER, isChamp, isStage, type ChampId, type Diff, type Mode, type Size, type StageId } from './info';

// ---------- the hand-tuned numbers ----------
/** gravity and the fastest fall */
export const BG = 95, BFALL = 100;
/** Energy: one bar that pays for sprinting, dashing, jumping and blocking. It refills on the ground (slowly in the air). */
export const EN = { regen: 32, airRegen: 6, delay: 0.55, jump: 5, airJump: 14, airJumpUp: 6, dash: 20, airDashUp: 6, sprint: 16, block: 12, blockHit: 2.6, jumpGap: 0.35, dashGap: 0.5 } as const;
/** Big maps are the same stages stretched sideways */
export const BSIZE: Record<Size, number> = { small: 1, big: 1.55 };
/** bot skill (0..1) is picked between these */
export const BDIFF: Record<Diff, { skill: [number, number] }> = { easy: { skill: [0.3, 0.45] }, normal: { skill: [0.55, 0.72] }, hard: { skill: [0.85, 1] } };
export const TEAM_COL = ['#3b8cff', '#ff4b4b'] as const;
export const FFA_COL = ['#ffd23f', '#3b8cff', '#ff4b4b', '#3bd97a', '#c86bff', '#ff9a3c'] as const;
export const STOCKS = 3;
/** seconds from the last KO to the results, and how long the results stay up before everyone goes back */
export const RESULTS_AT = 3, RESULTS_FOR = 20;

// ---------- settings ----------
export interface BrawlCfg { mode: Mode; count: number; stage: StageId; size: Size; diff: Diff }

/** anything from the lobby made into valid settings (the old defaults: Free for all, 4 fighters, Sky Temple, small, normal) */
export function normCfg(c: Record<string, Json>): BrawlCfg {
    const mode: Mode = c.mode === '2v2' || c.mode === '3v3' ? c.mode : 'solo';
    const n = Number(c.count);
    return {
        mode, count: [2, 3, 4, 6].includes(n) ? n : 4,
        stage: isStage(c.stage) ? c.stage : 'temple',
        size: c.size === 'big' ? 'big' : 'small',
        diff: c.diff === 'easy' || c.diff === 'hard' ? c.diff : 'normal',
    };
}

// ---------- damage and knockback ----------
export interface HitNumbers { dmg: number; kb?: number; g?: number; ang?: number; stun?: number }

/** the damage a hit adds (stone skin takes 40% off) */
export const damageOf = (dmg: number, armored: boolean): number => dmg * (armored ? 0.6 : 1);

/** how hard a hit launches: its base plus damage % times its growth, over the target's weight (stone skin takes 75% off) */
export function knockback(s: HitNumbers, pct: number, weight: number, armored: boolean): number {
    const kb = ((s.kb || 0) + pct * (s.g || 0)) / weight;
    return armored ? kb * 0.25 : kb;
}

/** how long a hit stuns: the move's own number, else more for harder hits */
export const hitStun = (kb: number, stun: number | undefined, armored: boolean): number => armored ? 0 : (stun ?? clamp(0.16 + kb * 0.0068, 0.2, 1.3));

/**
 * The launch velocity: `kb` along the flat direction (dx, dz) tilted up by `ang`. A grounded fighter hit hard always
 * leaves the floor. Returns null for a hit too weak to move anyone.
 */
export function launch(dx: number, dz: number, kb: number, ang = 0.45, ground = false): { x: number; y: number; z: number } | null {
    if (kb <= 0.5) return null;
    const v = { x: dx * Math.cos(ang) * kb, y: Math.sin(ang) * kb, z: dz * Math.cos(ang) * kb };
    if (ground && v.y < 9 && kb > 16) v.y = 9;
    return v;
}

/** a big hit: more particles, a flash, hit stop; past 42 the target tumbles */
export const BIG_HIT = 40, TUMBLE_KB = 42;
/** the freeze-frame a big hit gets */
export const hitStop = (kb: number): number => Math.min(0.11, 0.035 + kb * 0.0007);

// ---------- energy ----------
/** air jumps get pricier each time (14, 20, 26...) so recovering is possible but not endless */
export const airJumpCost = (jumps: number): number => EN.airJump + EN.airJumpUp * jumps;
export const airDashCost = (ground: boolean, airDashes: number): number => EN.dash + (ground ? 0 : EN.airDashUp * airDashes);

// ---------- the damage colours: white -> yellow -> orange -> blood red by 110% ----------
export const pctCol = (p: number): string => p < 1 ? '#ffffff' : p >= 110 ? '#ff1a1a' : `hsl(${Math.max(0, 58 - p * 0.55)}, 100%, ${lerp(92, 52, Math.min(1, p / 110))}%)`;

// ---------- stocks and the end ----------
export interface SideInfo { idx: number; team: number; out: boolean }

/** null while two or more sides still have someone in; else who won (-1 = nobody survived) */
export function decideEnd(fs: readonly SideInfo[], solo: boolean): { winner: number; team: number } | null {
    const alive = fs.filter((f) => !f.out);
    const sides = new Set(alive.map((f) => solo ? f.idx : f.team));
    if (sides.size > 1) return null;
    return { winner: alive[0] ? alive[0].idx : -1, team: alive[0] ? alive[0].team : -1 };
}

/** a KO counts for whoever hit you last, if it was in the last 8 seconds */
export const KILL_WINDOW = 8;

// ---------- teams: keep a party together ----------
/** ids -> team (0 or 1) with at most `per` per team; a party goes on one team when it fits */
export function teamSplit(ids: readonly string[], parties: Readonly<Record<string, string | null | undefined>>, per: number): Record<string, number> {
    const groups = new Map<string, string[]>();
    for (const id of ids) { const k = parties[id] || 'solo:' + id; if (!groups.has(k)) groups.set(k, []); groups.get(k)!.push(id); }
    const gs = [...groups.values()].sort((a, b) => b.length - a.length), cnt = [0, 0], out: Record<string, number> = {};
    for (const g of gs) {
        let t = cnt[0] <= cnt[1] ? 0 : 1;
        if (g.length > 1 && cnt[t] + g.length > per && cnt[1 - t] + g.length <= per) t = 1 - t;
        for (const id of g) { if (cnt[t] >= per) t = 1 - t; out[id] = t; cnt[t]++; }
    }
    return out;
}

/** Brawl's slots have fixed teams: put each player in a slot of their party's team (in free for all, in join order) */
export function brawlSlots(humans: readonly string[], parties: Readonly<Record<string, string | null | undefined>>, teams: readonly number[], grouped: boolean): (string | null)[] {
    const slots: (string | null)[] = new Array(teams.length).fill(null);
    if (!grouped) { humans.forEach((id, i) => { if (i < slots.length) slots[i] = id; }); return slots; }
    const split = teamSplit(humans, parties, Math.floor(teams.length / 2));
    for (const id of humans) {
        const i = teams.findIndex((t, j) => t === split[id] && !slots[j]);
        const k = i >= 0 ? i : slots.indexOf(null);
        if (k >= 0) slots[k] = id;
    }
    return slots;
}

// ---------- who plays ----------
export const BOT_NAMES: readonly (readonly [string, string])[] = [
    ['Pixel Panda', 'PixelPanda22'], ['cookie crumbz', 'cookie_crumbz'], ['Block Builder', 'xXBlockBuilderXx'], ['Starry Noodle', 'StarryNoodle'], ['Toasty', 'Toasty_Bean'],
    ['Mango Muffin', 'MangoMuffin7'], ['Zoomy', 'ZoomyZebra'], ['Luna', 'LunaLlama_'], ['Captain Crumpet', 'captain_crumpet'], ['Frosty Fern', 'FrostyFern'], ['Jellybean', 'jellyb3an'], ['Nova', 'NovaNightowl'],
    ['Laser Larry', 'LaserLarry'], ['ZapZilla', 'zapzilla99'], ['Neon Ninja', 'NeonNinja_'], ['Captain Pew', 'CaptainPew'], ['Sandy', 'sandy_shoots'], ['Volt', 'VoltRunner'],
    ['Pixel Sniper', 'PxlSniper'], ['Blaze', 'blaze_ttv'], ['Dusty', 'DustyDunes'], ['Glitch', 'gl1tch'], ['Rico', 'RicoRail'], ['Kiwi', 'kiwi_kills'],
];

export function shuffle<T>(a: T[], rng: Rng): T[] {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
}

/** the mode a roster really plays: 2v2 grows to 3v3 when more than four people came */
export const modeOf = (cfg: BrawlCfg, rosterSize: number): Mode => cfg.mode === 'solo' ? 'solo' : rosterSize > 4 ? '3v3' : cfg.mode;

export const champOf = (e: { pick?: Json }): ChampId => {
    const p = e.pick;
    const c = p && typeof p === 'object' && !Array.isArray(p) ? p.champ : undefined;
    return isChamp(c) ? c : 'blaze';
};

/**
 * Who fights: people first (at most six; split across the teams so parties stay together), bots fill the rest with
 * champions nobody picked. The same for everyone, since it only uses its arguments.
 */
export function buildRoster(a: { cfg: Record<string, Json>; players: LobbyPlayer[]; seed: number }): RosterEntry[] {
    const cfg = normCfg(a.cfg), rng = seededRng(a.seed), humans = a.players.slice(0, 6);
    let mode = cfg.mode;
    if (mode === '2v2' && humans.length > 4) mode = '3v3';
    const teams = mode === 'solo' ? Array.from({ length: Math.min(6, Math.max(cfg.count, humans.length, 2)) }, (_, i) => i) : mode === '2v2' ? [0, 1, 0, 1] : [0, 1, 0, 1, 0, 1];
    const names = shuffle(BOT_NAMES.filter(([n]) => !humans.some((h) => h.name === n)), rng);
    const taken = humans.map((h) => champOf(h));
    const pool = shuffle(CHAMP_ORDER.filter((c) => !taken.includes(c)), rng);
    const D = BDIFF[cfg.diff], parties: Record<string, string | null> = {};
    for (const h of humans) parties[h.id] = h.party;
    const slots = brawlSlots(humans.map((h) => h.id), parties, teams, mode !== 'solo');
    let bi = 0;
    return teams.map((team, i): RosterEntry => {
        const id = slots[i];
        const h = id ? humans.find((x) => x.id === id) : undefined;
        if (h) return { id: h.id, name: h.name, bot: false, team, pick: { champ: champOf(h) }, av: h.av as unknown as Json };
        const [name, user] = names.pop() ?? ['Bot', 'bot'];
        const n = ++bi, av = { ...randomAvatar(name, rng), user };
        const champ = pool.length ? pool[(n - 1) % pool.length] : CHAMP_ORDER[Math.floor(rng() * CHAMP_ORDER.length)];
        return { id: 'bot' + n, name, bot: true, team, pick: { champ }, av: av as unknown as Json, skill: Math.round((D.skill[0] + rng() * (D.skill[1] - D.skill[0])) * 100) / 100 };
    });
}
