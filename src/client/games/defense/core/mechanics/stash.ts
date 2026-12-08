// Stash: the unit's income grows into a stash on the unit instead of the wallet (Harry's tree), until its owner
// harvests it. Every hit adds a share of the stash to its damage, so the cash is spending power or damage, never
// both. Selling harvests it.
//
// It grows every second while a wave runs (income ÷ STASH_WAVE_SECONDS a second), and when a wave ends it is
// topped up to at least one wave's income for that wave. So skipping never pays less than a per-wave farm,
// and a long wave pays a little more.

import { give } from '../economy';
import type { Placed, State } from '../state';
import type { Mechanic } from './types';
import { pct } from './util';

export interface StashSpec {
    /** it holds this many waves of income */
    waves: number;
    /** every hit gets this share of the stash added to its damage */
    scale: number;
}
declare module './types' { interface MechanicSpecs { stash: StashSpec } }

/** a wave's length when it is played out (the bot measures 36 to 40 s): income ÷ this is the growth a second */
export const STASH_WAVE_SECONDS = 37;

/** how full the stash is, on average, while it fights (sim/power.ts) */
export const STASH_FILL = 0.5;
/** the share of a stash unit's price that buys damage; the rest buys the farm half */
export const STASH_DAMAGE_SHARE = 0.4;

export const stashCap = (u: Placed, spec: StashSpec): number => Math.round(u.stats.income) * spec.waves;
/** growth a second */
export const stashRate = (u: Placed): number => Math.round(u.stats.income) / STASH_WAVE_SECONDS;
const fmtRate = (r: number): string => (r >= 10 ? String(Math.round(r)) : r.toFixed(1));

/** everything in the stash goes to the owner; returns how much */
export function harvest(s: State, u: Placed): number {
    const n = Math.floor(u.vars.stash ?? 0);
    if (n <= 0) return 0;
    u.vars.stash = 0;
    give(s, u.owner, n, 'farm');
    return n;
}

export const stash: Mechanic<'stash'> = {
    key: 'stash',
    // stashGrown: what grew this wave, so the wave's end tops up only the rest
    vars: { stash: { init: 0, net: 0 }, stashGrown: { init: 0, net: 0 } },
    hitBonus: (u, spec) => (u.vars.stash ?? 0) * spec.scale,
    tick: (s, u, spec, dt) => {
        if (s.phase !== 'run') return;
        const add = stashRate(u) * dt;
        u.vars.stash = Math.min(stashCap(u, spec), (u.vars.stash ?? 0) + add);
        u.vars.stashGrown = (u.vars.stashGrown ?? 0) + add;
    },
    wave: (_s, u, spec) => {
        const short = Math.max(0, Math.round(u.stats.income) - (u.vars.stashGrown ?? 0));
        u.vars.stash = Math.min(stashCap(u, spec), (u.vars.stash ?? 0) + short);
        u.vars.stashGrown = 0;
        return true;
    },
    sold: (s, u) => { harvest(s, u); },
    actions: {
        collect: {
            label: (u) => `Harvest · ${Math.floor(u.vars.stash ?? 0)}`,
            ready: (u) => (u.vars.stash ?? 0) >= 1,
            run: (s, u) => (harvest(s, u) > 0 ? { ok: true } : { ok: false, why: 'Nothing to harvest yet' }),
            tone: 'sun', icon: 'coins',
        },
    },
    bar: (u, spec) => ({ label: `${u.def.fruit?.[u.level] ?? 'Stash'} tree`, have: Math.floor(u.vars.stash ?? 0), cap: stashCap(u, spec) }),
    card: (u, spec) => [
        `+${fmtRate(stashRate(u))}/s into the tree (at least ${Math.round(u.stats.income)} a wave)`,
        `Hits for ${Math.round((u.stats.damage + (u.vars.stash ?? 0) * spec.scale) * u.stats.own * (1 + u.buff.damage))} now (+${pct(spec.scale)}% of the tree)`,
    ],
    describe: (spec) => `Tree holds ${spec.waves} waves; hits take ${pct(spec.scale)}% of it`,
    clips: { collect: 'harvest' },
    power: { damage: (spec, ls) => ls.income * spec.waves * STASH_FILL * spec.scale, costShare: STASH_DAMAGE_SHARE },
    bot: (s, u, spec, b) => {
        // harvest between fights when it pays for what the bot is saving for, or the tree is nearly full
        // (never while its fighter is out, or about to be called out: the fuller tree is its damage)
        if ((u.vars.summonOut ?? 0) > 0) return;
        if (u.vars.summonCd !== undefined && u.vars.summonCd <= 0 && !b.quiet && s.enemies.some((e) => !e.dead)) return;
        const cash = s.players.find((p) => p.id === b.me)?.cash ?? 0, have = u.vars.stash ?? 0, cap = stashCap(u, spec);
        if ((b.need > cash && have >= b.need - cash) || (cap > 0 && have >= cap * 0.9)) b.act(u, 'collect');
    },
};
