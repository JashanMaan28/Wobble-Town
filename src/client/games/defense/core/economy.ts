// Cash in a match: per wave, per kill, from farms, for skipping, and back when selling. Also the supports'
// auras, which are worked out again whenever units change.

import type { Enemy, Placed, State } from './state';
import { isFarm } from './placement';

/** the killer's owner gets this share of the kill cash; the rest is split between all players */
export const KILLER_SHARE = 0.7;
export const SELL_REFUND = 0.5;
export const FARM_REFUND = 0.25;
/** skipping to the next wave early pays this share of a wave's cash */
export const SKIP_BONUS = 0.15;
/** kill cash grows this much each wave */
export const KILL_GROWTH = 0.04;

export function waveCash(s: State, w: number): number {
    const c = s.o.world.cash.wave;
    return Math.round((c[0] + c[1] * (w - 1)) * s.rules.waveCash);
}

/** pay every player for wave `w` and run the farms and healers */
export function payWave(s: State, w: number): void {
    const cash = waveCash(s, w);
    for (const p of s.players) give(s, p.id, cash, 'wave');
    for (const u of s.units) {
        const st = u.stats.stash;
        if (st) u.stash = Math.min(Math.round(u.stats.income) * st.waves, u.stash + Math.round(u.stats.income));
        else if (u.stats.income > 0) give(s, u.owner, Math.round(u.stats.income), 'farm');
        if (u.stats.heal > 0) s.base = Math.min(s.baseMax, s.base + u.stats.heal);
    }
}

export function give(s: State, owner: string, amount: number, why: 'wave' | 'skip' | 'kill' | 'farm'): void {
    const p = s.players.find((x) => x.id === owner);
    if (!p || amount <= 0) return;
    p.cash += amount;
    if (why !== 'kill') s.events.push({ k: 'cash', owner, amount, why });
}

/** cash for a kill: most to the killer's owner, the rest shared */
export function payKill(s: State, e: Enemy, killer: Placed | undefined): void {
    const total = e.def.cash * (1 + KILL_GROWTH * (e.wave - 1));
    const n = s.players.length;
    if (!killer || n === 1) {
        const owner = killer?.owner ?? s.players[0]?.id;
        if (owner) give(s, owner, Math.round(total * (1 + (killer && !s.rules.basics ? killer.load.bonus.killCash : 0))), 'kill');
        return;
    }
    give(s, killer.owner, Math.round(total * KILLER_SHARE * (1 + (s.rules.basics ? 0 : killer.load.bonus.killCash))), 'kill');
    const each = Math.round((total * (1 - KILLER_SHARE)) / n);
    for (const p of s.players) give(s, p.id, each, 'kill');
}

/** harvest a stash unit: everything in the tree goes to its owner */
export function harvest(s: State, u: Placed): number {
    const n = Math.floor(u.stash);
    if (n <= 0) return 0;
    u.stash = 0;
    give(s, u.owner, n, 'farm');
    return n;
}

export const refund = (u: Placed): number => Math.round(u.spent * (isFarm(u.def) ? FARM_REFUND : SELL_REFUND));

/** work out every unit's buffs and upgrade discount from the supports in range (any player's) */
export function applySupports(s: State): void {
    // the same kind of support doesn't stack with itself: keep the best of each kind per unit
    const best = new Map<Placed, Map<string, [number, number]>>();
    for (const u of s.units) { u.buff.damage = 0; u.buff.speed = 0; u.discount = 0; }
    for (const sup of s.units) {
        const auras = sup.stats.auras;
        if (!auras.length) continue;
        const r2 = sup.stats.range * sup.stats.range;
        for (const u of s.units) {
            if ((u.x - sup.x) ** 2 + (u.z - sup.z) ** 2 > r2) continue;
            for (const a of auras) {
                if (a.kind === 'discount') u.discount = Math.max(u.discount, a.amount);
                else if (a.kind === 'buff' && u !== sup && (a.school === 'all' || a.school === u.def.school)) {
                    let kinds = best.get(u);
                    if (!kinds) best.set(u, (kinds = new Map()));
                    const key = sup.def.id + ':' + a.school, old = kinds.get(key) ?? [0, 0];
                    kinds.set(key, [Math.max(old[0], a.damage ?? 0), Math.max(old[1], a.speed ?? 0)]);
                }
            }
        }
    }
    for (const [u, kinds] of best) for (const [d, sp] of kinds.values()) { u.buff.damage += d; u.buff.speed += sp; }
    s.dirty = false;
}
