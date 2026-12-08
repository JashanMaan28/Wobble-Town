// The balance bot: plays a match headless with a fixed team and a plain greedy plan, so tests can check
// that acts are winnable (and not trivially) by the teams they are meant for. It only uses commands, the
// same way a player does.

import type { UnitDef, WorldDef, ActDef, ModifierDef } from '../core/defs';
import { applyCommand } from '../core/commands';
import { placeCost, upgradeCost, canPlace, isFarm } from '../core/placement';
import { resolveRules } from '../core/rules';
import { createState, step } from '../core/sim';
import type { Catalog, MatchReport, Placed, State } from '../core/state';
import { NO_BONUS, levelStats, type Loadout } from '../core/stats';
import { areaFactor } from './power';

export const SIM_DT = 1 / 30;

/** the bot's idea of what a unit is worth at a level: damage a second with splash, plus support value */
function worth(s: State, def: UnitDef, level: number, owner: string, auras = true, flyers = 1): number {
    const st = levelStats(def, level);
    let v = (st.damage * st.hits * areaFactor(st.shape, st.targets)) / st.cooldown;
    // once flyers have turned up, what can hit them is worth more until there is enough of it
    if (st.hybrid || def.terrain === 'hill') v *= flyers;
    for (const fx of st.applies) v *= fx.kind === 'chill' || fx.kind === 'stun' ? 1.3 : 1.1;
    for (const a of auras ? st.auras : []) {
        if (a.kind === 'buff') {
            let team = 0;
            for (const u of s.units) if (u.owner === owner && (a.school === 'all' || u.def.school === a.school)) team += worth(s, u.def, u.level, owner, false);
            v += team * ((a.damage ?? 0) + (a.speed ?? 0)) * 0.8;
        } else if (a.kind === 'burnAmp') v *= 1 + a.amount;
    }
    return v;
}

/** spots worth placing on: covering as much path as possible from a given range */
function spots(s: State, range: number, hill: boolean | null): [number, number][] {
    const m = s.map, out: [number, number, number][] = [];
    for (let x = m.bounds.x0 + 1; x <= m.bounds.x1 - 1; x += 1.5) {
        for (let z = m.bounds.z0 + 1; z <= m.bounds.z1 - 1; z += 1.5) {
            const onHill = s.hills.some((h) => x >= h.x0 && x <= h.x1 && z >= h.z0 && z <= h.z1);
            if (hill !== null && onHill !== hill) continue;
            let cover = 0;
            for (const p of s.paths) {
                // later path (nearer the gate) counts a little more
                for (let d = 0; d < p.length; d += 2) {
                    const pt = p.pos(d, [0, 0]);
                    if ((pt[0] - x) ** 2 + (pt[1] - z) ** 2 <= range * range) cover += 1 + d / p.length * 0.5;
                }
            }
            if (cover > 0) out.push([x, z, cover]);
        }
    }
    out.sort((a, b) => b[2] - a[2]);
    return out.map(([x, z]) => [x, z]);
}

export interface BotPlayer { id: string; team: Loadout[] }

/** a Loadout at a level and stars, no trait */
export function load(unit: string, level = 1, stars = 1, awakened = false): Loadout {
    return { unit, level, stars, awakened, bonus: { ...NO_BONUS } };
}

class Bot {
    private spotCache = new Map<string, [number, number][]>();
    private farmUntil: number;
    /** how much more anti-air is worth right now */
    private flyers = 1;
    /** what the best thing it is saving for costs (0 = nothing), so it knows when a harvest is worth it */
    private need = 0;
    constructor(private s: State, private p: BotPlayer) {
        this.farmUntil = Math.max(3, Math.floor((s.waves || 30) * 0.45));
    }

    /** a farm buy is worth it when it earns its cost back at least twice before the end */
    private farmPays(income: number, cost: number): boolean {
        const left = (this.s.waves || 40) - this.s.wave;
        return income * left >= cost * 2.5;
    }

    private spotsFor(def: UnitDef): [number, number][] {
        const key = `${def.terrain}:${def.kind === 'farm' ? 'far' : Math.round(levelStats(def, 0).range)}`;
        let l = this.spotCache.get(key);
        if (!l) {
            const hill = def.terrain === 'hill' ? true : def.terrain === 'ground' ? false : null;
            // farms and supports: anywhere off the path, best near the action anyway
            l = spots(this.s, def.kind === 'farm' ? 30 : levelStats(def, 0).range * 0.9 + 1, hill);
            this.spotCache.set(key, l);
        }
        return l;
    }

    /**
     * stash units: call AJ out while enemies are on the road, and harvest between waves when the cash is
     * what it is saving for (or the tree is nearly full and would start to rot)
     */
    tend(): void {
        const s = this.s, me = s.players.find((x) => x.id === this.p.id)!;
        const quiet = !s.enemies.length && !s.spawns.length;
        for (const u of s.units) {
            if (u.owner !== me.id || !u.stats.stash) continue;
            if (!quiet && u.abil <= 0 && s.enemies.some((e) => !e.dead)) applyCommand(s, { c: 'summon', p: me.id, uid: u.uid });
            const cap = Math.round(u.stats.income) * u.stats.stash.waves;
            const wanted = this.need > me.cash && u.stash >= this.need - me.cash;
            if (u.active <= 0 && (wanted || (cap > 0 && u.stash >= cap * 0.9))) applyCommand(s, { c: 'collect', p: me.id, uid: u.uid });
        }
    }

    /** one decision: buy the best value we can afford, or save for it */
    act(): void {
        const s = this.s, me = s.players.find((x) => x.id === this.p.id)!;
        const deep = s.enemies.some((e) => e.flying && !e.dead && e.dist > s.paths[e.path]!.length * 0.5);
        if (deep) this.flyers = 3;
        else if (this.flyers < 1.8 && s.enemies.some((e) => e.flying && !e.dead)) this.flyers = 1.8;
        type Choice = { gain: number; cost: number; run: () => boolean };
        const choices: Choice[] = [];
        const mine = s.units.filter((u) => u.owner === me.id);
        // farm while it has time to pay, and never with more than half as much in farms as in defence
        let farmSpend = 0, defSpend = 0;
        for (const u of mine) if (isFarm(u.def)) farmSpend += u.spent; else defSpend += u.spent;
        const farming = (s.wave <= this.farmUntil || (s.waves === 0 && s.wave < 15)) && defSpend > 0 && farmSpend < defSpend * 0.5;
        me.team.forEach((l, slot) => {
            const def = s.o.catalog.unit(l.unit);
            if (!def) return;
            if (isFarm(def) && (!farming || s.rules.noFarms)) return;
            const n = mine.filter((u) => u.def.id === def.id).length;
            if (n >= def.cap) return;
            const cost = placeCost(s, def, l);
            if (isFarm(def) && !this.farmPays(levelStats(def, 0).income, cost)) return;
            const gain = isFarm(def) ? Infinity : worth(s, def, 0, me.id, true, this.flyers) * (1.15 - n * 0.03);
            choices.push({ gain, cost, run: () => this.place(slot, def) });
        });
        for (const u of mine) {
            const c = upgradeCost(s, u);
            if (c === null) continue;
            if (isFarm(u.def)) {
                if (!farming || !this.farmPays(levelStats(u.def, u.level + 1).income - levelStats(u.def, u.level).income, c)) continue;
                choices.push({ gain: Infinity, cost: c, run: () => applyCommand(s, { c: 'upgrade', p: me.id, uid: u.uid }).ok });
                continue;
            }
            const gain = worth(s, u.def, u.level + 1, me.id, true, this.flyers) - worth(s, u.def, u.level, me.id, true, this.flyers);
            choices.push({ gain, cost: c, run: () => applyCommand(s, { c: 'upgrade', p: me.id, uid: u.uid }).ok });
        }
        this.need = 0;
        if (!choices.length) return;
        choices.sort((a, b) => (b.gain === Infinity ? 1 : 0) - (a.gain === Infinity ? 1 : 0) || b.gain / b.cost - a.gain / a.cost);
        // nothing placed yet: take the cheapest damage dealer we can
        if (!mine.some((u) => !isFarm(u.def))) {
            const first = choices.filter((c) => c.cost <= me.cash).sort((a, b) => a.cost - b.cost);
            for (const c of first) if (c.run()) return;
            return;
        }
        for (const c of choices.slice(0, 3)) {
            if (c.cost <= me.cash) { if (c.run()) return; }
            else { this.need = c.cost; return; } // save up for the best
        }
    }

    private place(slot: number, def: UnitDef): boolean {
        const s = this.s, me = s.players.find((x) => x.id === this.p.id)!;
        for (const [x, z] of this.spotsFor(def)) {
            if (canPlace(s, me, slot, x, z).ok) return applyCommand(s, { c: 'place', p: me.id, slot, x, z }).ok;
        }
        return false;
    }
}

export interface BotMatch {
    world: WorldDef;
    act: ActDef | null;
    hard?: boolean;
    players: BotPlayer[];
    mods?: ModifierDef[];
    catalog: Catalog;
    seed?: number;
    /** Infinite: stop after this many waves */
    maxWaves?: number;
    /** vote to skip every wave as soon as it is spawned */
    skip?: boolean;
}

export interface BotResult { report: MatchReport; base: number; baseMax: number; wave: number; state: State }

export function playMatch(m: BotMatch): BotResult {
    const rules = resolveRules([...(m.mods ?? [])]);
    const s = createState({
        world: m.world, act: m.act, hard: m.hard ?? false, seed: m.seed ?? 1, rules, catalog: m.catalog,
        players: m.players.map((p) => ({ id: p.id, name: p.id, team: p.team })),
    });
    const bots = m.players.map((p) => new Bot(s, p));
    let think = 0;
    const limit = 60 * 60; // an hour of match time at most
    while (s.phase !== 'won' && s.phase !== 'lost' && s.t < limit) {
        step(s, SIM_DT);
        s.events.length = 0;
        think -= SIM_DT;
        if (think <= 0) {
            think = 0.5;
            for (const b of bots) { b.tend(); b.act(); }
            if (s.phase === 'prep' && s.units.length) for (const p of m.players) applyCommand(s, { c: 'skip', p: p.id });
            if (m.skip && s.spawned && s.phase === 'run') for (const p of m.players) if (!s.players.find((x) => x.id === p.id)!.skip) applyCommand(s, { c: 'skip', p: p.id });
        }
        if (m.maxWaves && s.wave > m.maxWaves) break;
    }
    return { report: s.report, base: s.base, baseMax: s.baseMax, wave: s.wave, state: s };
}

/** the placed units, for debugging a run */
export const describe = (s: State): string => s.units.map((u: Placed) => `${u.def.id}@${u.level}`).join(' ');
