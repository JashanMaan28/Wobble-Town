// Everything a player can do in a match, as plain objects. The HUD, the balance bot, the tests and the
// network all go through `applyCommand`, so there is one place that checks and changes the state.

import { TARGET_MODES, type TargetMode } from './defs';
import { applySupports, harvest, refund } from './economy';
import { canPlace, isFarm, upgradeCost } from './placement';
import type { Placed, State } from './state';
import { unitStats } from './stats';

export type Command =
    | { c: 'place'; p: string; slot: number; x: number; z: number }
    | { c: 'upgrade'; p: string; uid: number }
    | { c: 'sell'; p: string; uid: number }
    | { c: 'target'; p: string; uid: number; mode: TargetMode }
    /** stash units: take everything in the tree (the owner only) */
    | { c: 'collect'; p: string; uid: number }
    /** stash units: call the summoned fighter out */
    | { c: 'summon'; p: string; uid: number }
    /** vote to start the next wave now (or end the countdown before the first) */
    | { c: 'skip'; p: string };

export type Result = { ok: true; uid?: number } | { ok: false; why: string };

const num = (v: unknown): v is number => typeof v === 'number' && isFinite(v);

/** check that something that came over the network is a well-formed command */
export function isCommand(v: unknown): v is Command {
    if (!v || typeof v !== 'object') return false;
    const o = v as Record<string, unknown>;
    if (typeof o.p !== 'string') return false;
    switch (o.c) {
        case 'place': return num(o.slot) && num(o.x) && num(o.z);
        case 'upgrade': case 'sell': case 'collect': case 'summon': return num(o.uid);
        case 'target': return num(o.uid) && TARGET_MODES.includes(o.mode as TargetMode);
        case 'skip': return true;
        default: return false;
    }
}

export function statsFor(s: State, u: Pick<Placed, 'def' | 'level' | 'load'>): Placed['stats'] {
    return unitStats(u.def, u.level, u.load, { basics: s.rules.basics, range: s.rules.range, hillRange: s.rules.hillRange });
}

export function applyCommand(s: State, cmd: Command): Result {
    const p = s.players.find((x) => x.id === cmd.p);
    if (!p) return { ok: false, why: 'Not in this match' };
    if (s.phase === 'won' || s.phase === 'lost') return { ok: false, why: 'The match is over' };
    switch (cmd.c) {
        case 'place': {
            const chk = canPlace(s, p, cmd.slot, cmd.x, cmd.z);
            if (!chk.ok) return chk;
            const load = p.team[cmd.slot]!, def = s.o.catalog.unit(load.unit)!;
            p.cash -= chk.cost;
            const u: Placed = {
                uid: s.nextId++, owner: p.id, slot: cmd.slot, def, load, x: cmd.x, z: cmd.z, level: 0, spent: chk.cost, cd: 0.2,
                mode: 'first', attacks: 0, stats: statsFor(s, { def, level: 0, load }),
                buff: { damage: 0, speed: 0 }, discount: 0, kills: 0, takedowns: 0, dealt: 0, face: 0, stash: 0, abil: 0, active: 0, sleep: 0,
            };
            s.units.push(u); s.byUid.set(u.uid, u);
            s.dirty = true;
            const rp = s.report.players[p.id];
            if (rp) {
                if (!rp.units.includes(def.id)) rp.units.push(def.id);
                if (isFarm(def)) rp.farms++;
                rp.maxPlaced = Math.max(rp.maxPlaced, s.units.filter((x) => x.owner === p.id).length);
            }
            s.events.push({ k: 'place', uid: u.uid, owner: p.id });
            return { ok: true, uid: u.uid };
        }
        case 'upgrade': {
            const u = s.byUid.get(cmd.uid);
            if (!u || u.owner !== p.id) return { ok: false, why: 'Not your unit' };
            if (s.dirty) applySupports(s);
            const cost = upgradeCost(s, u);
            if (cost === null) return { ok: false, why: 'Fully upgraded' };
            if (p.cash < cost) return { ok: false, why: `Needs ${cost} cash` };
            p.cash -= cost; u.spent += cost; u.level++;
            u.stats = statsFor(s, u);
            s.dirty = true;
            s.events.push({ k: 'upgrade', uid: u.uid, owner: p.id });
            return { ok: true, uid: u.uid };
        }
        case 'sell': {
            const u = s.byUid.get(cmd.uid);
            if (!u || u.owner !== p.id) return { ok: false, why: 'Not your unit' };
            harvest(s, u);
            p.cash += refund(u);
            s.units.splice(s.units.indexOf(u), 1); s.byUid.delete(u.uid);
            s.dirty = true;
            s.events.push({ k: 'sell', uid: u.uid, owner: p.id });
            return { ok: true };
        }
        case 'collect': {
            const u = s.byUid.get(cmd.uid);
            if (!u || u.owner !== p.id) return { ok: false, why: 'Not your unit' };
            if (!u.stats.stash) return { ok: false, why: 'Nothing to harvest' };
            if (!harvest(s, u)) return { ok: false, why: 'The tree is empty' };
            s.events.push({ k: 'collect', uid: u.uid, owner: p.id });
            return { ok: true, uid: u.uid };
        }
        case 'summon': {
            const u = s.byUid.get(cmd.uid);
            if (!u || u.owner !== p.id) return { ok: false, why: 'Not your unit' };
            const ab = u.stats.ability;
            if (!ab) return { ok: false, why: 'Nothing to summon' };
            if (s.phase !== 'run') return { ok: false, why: 'Wait for a wave' };
            if (u.abil > 0) return { ok: false, why: `Ready in ${Math.ceil(u.abil)} s` };
            u.abil = ab.cooldown; u.active = ab.duration; u.cd = 0;
            s.events.push({ k: 'summon', uid: u.uid, owner: p.id });
            return { ok: true, uid: u.uid };
        }
        case 'target': {
            const u = s.byUid.get(cmd.uid);
            if (!u || u.owner !== p.id) return { ok: false, why: 'Not your unit' };
            u.mode = cmd.mode;
            return { ok: true };
        }
        case 'skip':
            p.skip = !p.skip;
            return { ok: true };
    }
}
