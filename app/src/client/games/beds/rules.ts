// The rules that are just numbers and lists: what you carry, the shop and the team upgrades, prices, damage,
// armour, how long a block takes to break, the generators, the events over a match, and who's still in.
// Pure functions on plain objects (no three.js, no DOM), so they're unit tested as they are.

import { BLOCKS, BREAK, HP, RES, type Res } from './constants';

export const HOT = ['sword', 'stick', 'pick', 'axe', 'shears', 'bow', 'wool', 'planks', 'brick', 'glass', 'obsidian', 'fireball', 'tnt', 'apple', 'pearl'] as const;
export type Item = (typeof HOT)[number];
export const isItem = (k: unknown): k is Item => typeof k === 'string' && (HOT as readonly string[]).includes(k);

export interface Inv {
    sword: number; stick: number; pick: number; axe: number; shears: number; bow: number; arrows: number;
    wool: number; planks: number; brick: number; glass: number; obsidian: number; fireball: number; tnt: number; apple: number; pearl: number;
}
export const INV_KEYS: readonly (keyof Inv)[] = ['sword', 'stick', 'pick', 'axe', 'shears', 'bow', 'arrows', 'wool', 'planks', 'brick', 'glass', 'obsidian', 'fireball', 'tnt', 'apple', 'pearl'];
export const newInv = (): Inv => ({ sword: 0, stick: 0, pick: 0, axe: 0, shears: 0, bow: 0, arrows: 0, wool: 0, planks: 0, brick: 0, glass: 0, obsidian: 0, fireball: 0, tnt: 0, apple: 0, pearl: 0 });
export type Wallet = Record<Res, number>;
export const newRes = (): Wallet => ({ iron: 0, gold: 0, dia: 0, em: 0 });

export interface Ups { sharp: number; prot: number; forge: number; haste: number; heal: number; trap: number }
export type UpKey = keyof Ups;
export const newUps = (): Ups => ({ sharp: 0, prot: 0, forge: 0, haste: 0, heal: 0, trap: 0 });

/** what the shop, damage and mining need to know about someone */
export interface Holder { alive: boolean; inv: Inv; res: Wallet; armor: number; held: Item; team: number }

export const has = (e: { inv: Inv }, k: Item): boolean => k === 'sword' || e.inv[k] > 0;
export const hotbar = (e: { inv: Inv }): Item[] => HOT.filter((k) => has(e, k));
/** tools and weapons show no count */
export const TOOLS: readonly Item[] = ['sword', 'stick', 'pick', 'axe', 'shears', 'bow'];

export const SWORD_N = ['Wood Sword', 'Stone Sword', 'Iron Sword', 'Diamond Sword'];
export const PICK_N = ['', 'Wood Pickaxe', 'Iron Pickaxe', 'Gold Pickaxe', 'Diamond Pickaxe'];
export const AXE_N = ['', 'Wood Axe', 'Stone Axe', 'Iron Axe', 'Diamond Axe'];
export const ARMOR_N = ['Leather', 'Chain', 'Iron', 'Diamond'];
export const TOOL_COST: ([Res, number] | null)[] = [null, ['iron', 10], ['iron', 10], ['gold', 3], ['gold', 6]];

export interface ShopItem {
    id: string;
    k: Item | 'armor' | 'arrows';
    give?: number; tier?: number; tool?: number;
    cost?: [Res, number];
    n: string; d: string;
}
export interface ShopCat { cat: string; /** an icon name from ./icons */ icon: string; items: ShopItem[] }
export const SHOP: readonly ShopCat[] = [
    { cat: 'Blocks', icon: 'blocks', items: [
        { id: 'wool', k: 'wool', give: 16, cost: ['iron', 4], n: 'Wool', d: 'Quick to place, quick to break' },
        { id: 'planks', k: 'planks', give: 16, cost: ['gold', 4], n: 'Planks', d: 'Tougher · axes chop it fast' },
        { id: 'brick', k: 'brick', give: 12, cost: ['iron', 24], n: 'Stone Brick', d: 'Needs a pickaxe · only TNT blows it up' },
        { id: 'glass', k: 'glass', give: 4, cost: ['iron', 12], n: 'Blast Glass', d: 'Explosions can\'t break it or reach past it' },
        { id: 'obsidian', k: 'obsidian', give: 4, cost: ['em', 4], n: 'Obsidian', d: 'Takes ages to mine, even with diamond' }] },
    { cat: 'Melee', icon: 'sword', items: [
        { id: 'sword1', k: 'sword', tier: 1, cost: ['iron', 10], n: 'Stone Sword', d: '5 damage' },
        { id: 'sword2', k: 'sword', tier: 2, cost: ['gold', 7], n: 'Iron Sword', d: '6 damage' },
        { id: 'sword3', k: 'sword', tier: 3, cost: ['em', 4], n: 'Diamond Sword', d: '7 damage' },
        { id: 'stick', k: 'stick', give: 1, cost: ['gold', 5], n: 'Bonk Stick', d: 'Barely hurts, sends them flying' }] },
    { cat: 'Armor', icon: 'armor', items: [
        { id: 'armor1', k: 'armor', tier: 1, cost: ['iron', 24], n: 'Chain Armor', d: 'Kept when you die' },
        { id: 'armor2', k: 'armor', tier: 2, cost: ['gold', 12], n: 'Iron Armor', d: 'Kept when you die' },
        { id: 'armor3', k: 'armor', tier: 3, cost: ['em', 6], n: 'Diamond Armor', d: 'Kept when you die' }] },
    { cat: 'Tools', icon: 'tools', items: [
        { id: 'pick', k: 'pick', tool: 1, n: 'Pickaxe', d: 'Stone brick and obsidian · drops a tier when you die' },
        { id: 'axe', k: 'axe', tool: 1, n: 'Axe', d: 'Planks · drops a tier when you die' },
        { id: 'shears', k: 'shears', give: 1, cost: ['iron', 20], n: 'Shears', d: 'Snip through wool · kept when you die' }] },
    { cat: 'Ranged', icon: 'ranged', items: [
        { id: 'bow', k: 'bow', give: 1, cost: ['gold', 12], n: 'Bow', d: 'Hold right click to draw' },
        { id: 'arrows', k: 'arrows', give: 8, cost: ['gold', 2], n: 'Arrows', d: '8 arrows' }] },
    { cat: 'Utility', icon: 'utility', items: [
        { id: 'apple', k: 'apple', give: 1, cost: ['gold', 3], n: 'Golden Apple', d: 'Heal 8 and get 4 extra health' },
        { id: 'fireball', k: 'fireball', give: 1, cost: ['iron', 40], n: 'Fireball', d: 'Blows up wool and planks · knocks people flying' },
        { id: 'tnt', k: 'tnt', give: 1, cost: ['gold', 4], n: 'TNT', d: 'Place it, run · breaks wool, planks and brick' },
        { id: 'pearl', k: 'pearl', give: 1, cost: ['em', 4], n: 'Warp Pearl', d: 'Throw it and teleport where it lands' }] },
];
export const SHOP_BY: Record<string, ShopItem> = {};
for (const c of SHOP) for (const it of c.items) SHOP_BY[it.id] = it;

export interface UpgDef { k: UpKey; n: string; max: number; cost: number[]; d: string }
export const UPG: readonly UpgDef[] = [
    { k: 'sharp', n: 'Sharp Blades', max: 1, cost: [4], d: '+1 damage on every sword your team swings' },
    { k: 'prot', n: 'Reinforced Armor', max: 3, cost: [2, 4, 8], d: 'Your team takes 8% less damage per level' },
    { k: 'forge', n: 'Forge', max: 3, cost: [2, 4, 6], d: 'Your island generator runs 50% · 100% · 160% faster' },
    { k: 'haste', n: 'Quick Hands', max: 2, cost: [2, 4], d: 'Your team mines 25% faster per level' },
    { k: 'heal', n: 'Heal Pool', max: 1, cost: [1], d: 'Heal faster while you\'re on your island' },
    { k: 'trap', n: 'Alarm Trap', max: 1, cost: [1], d: 'The next enemy on your island gets slowed and you get warned' },
];
export const FORGE = [1, 1.5, 2, 2.6];

/** what an item in the shop costs you right now (null = can't buy: you have it already / maxed) */
export function price(e: Holder, it: ShopItem): [Res, number] | null {
    if (it.k === 'sword') return e.inv.sword >= (it.tier ?? 0) ? null : it.cost!;
    if (it.k === 'armor') return e.armor >= (it.tier ?? 0) ? null : it.cost!;
    if (it.tool) { const t = e.inv[it.k as 'pick' | 'axe']; return t >= 4 ? null : TOOL_COST[t + 1]!; }
    if (it.k === 'shears' || it.k === 'bow' || it.k === 'stick') return e.inv[it.k] ? null : it.cost!;
    return it.cost!;
}
export function shopName(e: Holder, it: ShopItem): string {
    if (it.tool) { const t = Math.min(4, e.inv[it.k as 'pick' | 'axe'] + 1); return (it.k === 'pick' ? PICK_N : AXE_N)[t]!; }
    return it.n;
}
const resName = (r: Res) => RES[r].n.toLowerCase();

/** spend and give; returns '' or why not */
export function buy(e: Holder, id: string): string {
    const it = SHOP_BY[id]; if (!it || !e.alive) return 'Can\'t buy that';
    const p = price(e, it); if (!p) return 'You already have that';
    const [r, n] = p; if (e.res[r] < n) return `You need ${n - e.res[r]} more ${resName(r)}`;
    e.res[r] -= n;
    if (it.k === 'sword') e.inv.sword = it.tier!;
    else if (it.k === 'armor') e.armor = it.tier!;
    else if (it.tool) { const k = it.k as 'pick' | 'axe'; e.inv[k] = Math.min(4, e.inv[k] + 1); }
    else if (it.k === 'shears' || it.k === 'bow' || it.k === 'stick') e.inv[it.k] = 1;
    else e.inv[it.k as keyof Inv] += it.give ?? 1;
    return '';
}

export const upgPrice = (ups: Ups, u: UpgDef): number | null => { const l = ups[u.k]; return l >= u.max ? null : u.cost[l]!; };
/** a team upgrade bought with diamonds; returns '' or why not */
export function buyUpg(e: Holder, ups: Ups, k: string): string {
    const u = UPG.find((x) => x.k === k); if (!u || !e.alive) return 'Can\'t buy that';
    const p = upgPrice(ups, u); if (p === null) return 'Already maxed';
    if (e.res.dia < p) return `You need ${p - e.res.dia} more diamond${p - e.res.dia === 1 ? '' : 's'}`;
    e.res.dia -= p; ups[u.k]++;
    return '';
}

// ---------- dying ----------
/** what you keep: armour, shears, and one tier less of each tool; everything you carried goes */
export function afterDeath(inv: Inv): Inv {
    return { ...newInv(), pick: Math.max(inv.pick > 1 ? inv.pick - 1 : inv.pick, 0), axe: inv.axe > 1 ? inv.axe - 1 : inv.axe, shears: inv.shears };
}

// ---------- combat numbers ----------
export const SWORD_DMG = [4, 5, 6, 7];
export function meleeDmg(e: Holder, ups: Ups): number { return e.held === 'sword' ? SWORD_DMG[e.inv.sword]! + ups.sharp : 1; }
export function armorRed(armor: number, ups: Ups): number { return Math.min(0.85, [0.2, 0.36, 0.5, 0.62][armor]! + 0.08 * ups.prot); }
/** the damage that gets through: armour doesn't help against falls and the void, extra (golden apple) health goes first */
export function takeDamage(t: { hp: number; abs: number; armor: number }, dmg: number, kind: string, ups: Ups): number {
    let d = kind === 'fall' || kind === 'void' ? dmg : dmg * (1 - armorRed(t.armor, ups));
    if (t.abs > 0) { const a = Math.min(t.abs, d); t.abs -= a; d -= a; }
    t.hp -= d;
    return d;
}
/** a melee hit's push: further when you sprint, much further with the bonk stick; 1.5x damage when falling (a critical) */
export function meleeHit(a: { held: Item; sprint: boolean; grounded: boolean; vy: number }, dmg: number, dx: number, dz: number): { dmg: number; crit: boolean; kx: number; ky: number; kz: number } {
    let d = dmg, crit = false;
    if (!a.grounded && a.vy < -1) { d *= 1.5; crit = true; }
    const dl = Math.hypot(dx, dz) || 1;
    let kb = 7.0 + (a.sprint ? 2.6 : 0), up = 6.2;
    if (a.held === 'stick') { kb = 17; up = 8.5; }
    return { dmg: d, crit, kx: dx / dl * kb, ky: up, kz: dz / dl * kb };
}

/** seconds to break a block with what e is holding (Infinity = can't) */
export function breakTime(e: Holder, id: number, ups: Ups): number {
    const B = BLOCKS[id]; if (!B || B.kind === 'map') return Infinity;
    if (B.kind === 'bed' && B.team === e.team) return Infinity;
    const R = BREAK[B.kind]; let t = R.hand;
    if (R.tool && e.held === R.tool) { const tier = R.tool === 'shears' ? 1 : e.inv[R.tool]; if (tier > 0) t = R.t![tier - 1]!; }
    else if (R.sword && e.held === 'sword') t = R.sword;
    return t / (1 + 0.25 * ups.haste);
}

// ---------- generators ----------
export type GenKind = 'team' | 'dia' | 'em';
export const GEN_CAP: Wallet = { iron: 48, gold: 12, dia: 4, em: 2 };
/** seconds between two of resource r from a generator */
export function genRate(kind: GenKind, r: Res, time: number, forge: number): number {
    if (kind === 'team') { const f = FORGE[forge]!; return r === 'iron' ? 1.0 / f : 5.5 / f; }
    const tier = kind === 'dia' ? (time >= 540 ? 2 : time >= 180 ? 1 : 0) : (time >= 720 ? 2 : time >= 360 ? 1 : 0);
    return kind === 'dia' ? [28, 21, 14][tier]! : [52, 40, 28][tier]!;
}

/** what happens over a match (seconds after GO) */
export const EVENTS: readonly { t: number; k: string; n: string }[] = [
    { t: 180, k: 'dia2', n: 'Diamond II' }, { t: 360, k: 'em2', n: 'Emerald II' }, { t: 540, k: 'dia3', n: 'Diamond III' },
    { t: 720, k: 'em3', n: 'Emerald III' }, { t: 1080, k: 'beds', n: 'Beds break' }, { t: 1440, k: 'end', n: 'Game over' },
];
export const eventIndex = (time: number): number => { let i = 0; while (EVENTS[i] && EVENTS[i]!.t <= time) i++; return i; };

// ---------- who's still in ----------
export interface TeamState { t: number; bedAlive: boolean; elim: boolean }
export interface Member { team: number; out: boolean; gone: boolean; alive: boolean }
/** a team is in while its bed stands or anyone on it can still come back */
export const teamAlive = (T: TeamState, ents: readonly Member[]): boolean => T.bedAlive || ents.some((e) => e.team === T.t && !e.out && !e.gone);
/** the teams that just went out */
export function newlyOut(teams: readonly TeamState[], ents: readonly Member[]): number[] {
    return teams.filter((T) => !T.elim && !teamAlive(T, ents)).map((T) => T.t);
}
/** the winner once at most one team is left (-1 = nobody); null while it's still going */
export function winnerNow(teams: readonly TeamState[]): number | null {
    const left = teams.filter((T) => !T.elim);
    return left.length <= 1 ? (left[0]?.t ?? -1) : null;
}
/** time's up: the team with the most people still standing, or a draw */
export function winnerAtTime(teams: readonly TeamState[], ents: readonly Member[]): number {
    const left = teams.filter((T) => !T.elim).map((T) => ({ t: T.t, n: ents.filter((e) => e.team === T.t && e.alive && !e.out && !e.gone).length })).sort((a, b) => b.n - a.n);
    return left.length && (left.length === 1 || left[0]!.n > left[1]!.n) ? left[0]!.t : -1;
}

/** healing: slowly after a few quiet seconds, faster in your heal pool */
export function regenRate(quietFor: number, inPool: boolean): number { return (quietFor > 4 ? 1 / 3 : 0) + (inPool ? 0.7 : 0); }
export const MAX_HP = HP;
