// Everything a player can do in a match, as plain objects. The HUD, the balance bot, the tests and the
// network all go through `applyCommand`, so there is one place that checks and changes the state.

import { TARGET_MODES, type TargetMode } from './defs';
import { applySupports, refund } from './economy';
import { canPlace, isFarm, upgradeCost } from './placement';
import type { State } from './state';
import { newPlaced, statsFor } from './units';

export { statsFor };

export type Command =
    | { c: 'place'; p: string; slot: number; x: number; z: number }
    | { c: 'upgrade'; p: string; uid: number }
    | { c: 'sell'; p: string; uid: number }
    | { c: 'target'; p: string; uid: number; mode: TargetMode }
    /** use one of the unit's mechanic actions (core/mechanics/): 'collect' (harvest a stash), 'summon' (call a fighter out) */
    | { c: 'act'; p: string; uid: number; act: string }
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
        case 'upgrade': case 'sell': return num(o.uid);
        case 'act': return num(o.uid) && typeof o.act === 'string' && o.act.length < 32;
        case 'target': return num(o.uid) && TARGET_MODES.includes(o.mode as TargetMode);
        case 'skip': return true;
        default: return false;
    }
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
            const u = newPlaced(s, { uid: s.nextId++, owner: p.id, slot: cmd.slot, def, load, x: cmd.x, z: cmd.z, spent: chk.cost });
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
            for (const { m, spec } of u.stats.mechs) m.sold?.(s, u, spec);
            p.cash += refund(u);
            s.units.splice(s.units.indexOf(u), 1); s.byUid.delete(u.uid);
            s.dirty = true;
            s.events.push({ k: 'sell', uid: u.uid, owner: p.id });
            return { ok: true };
        }
        case 'act': {
            const u = s.byUid.get(cmd.uid);
            if (!u || u.owner !== p.id) return { ok: false, why: 'Not your unit' };
            // own keys only: a name like 'constructor' must not find Object's
            const use = u.stats.mechs.find(({ m }) => !!m.actions && Object.hasOwn(m.actions, cmd.act));
            if (!use) return { ok: false, why: "It can't do that" };
            const action = use.m.actions![cmd.act]!;
            if (!action.ready(u, use.spec, s)) return { ok: false, why: 'Not ready yet' };
            const r = action.run(s, u, use.spec);
            if (!r.ok) return r;
            s.events.push({ k: 'act', uid: u.uid, owner: p.id, act: cmd.act });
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
