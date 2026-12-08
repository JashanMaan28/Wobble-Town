// Turning a State into snapshots (on the sim) and snapshots back into a State (everyone else), and adding a
// player who drops in. A mirrored State is a real one: when the sim leaves, the next one keeps stepping it.

import { ALL_VARS, varsFor } from '../core/mechanics/index';
import { newStatus } from '../core/effects';
import type { Enemy, Placed, State } from '../core/state';
import { mechanicKeys, newPlaced, statsFor } from '../core/units';
import { actWave, infiniteHp, infiniteWave, toSpawns, waveHp, bossHp } from '../core/waves';
import { F_BLEEDING, F_BURNING, F_CHILLED, F_FLYING, F_FROZEN, F_MARKED, F_SHOCKED, F_STUNNED, type PlayerInfo, type SnapEnemy, type SnapUnit, type Snapshot } from './protocol';

const r1 = (v: number): number => Math.round(v * 10) / 10;

export function snapUnit(u: Placed): SnapUnit {
    const out: SnapUnit = { i: u.uid, o: u.owner, s: u.slot, x: r1(u.x), z: r1(u.z), l: u.level, sp: u.spent, m: u.mode, k: u.kills, d: Math.round(u.dealt) };
    for (const [name, val] of Object.entries(u.vars)) {
        const spec = ALL_VARS.get(name);
        if (!spec || val === spec.init) continue;
        const f = Math.pow(10, spec.net ?? 1);
        (out.v ??= {})[name] = Math.round(val * f) / f;
    }
    return out;
}

/** what each State last sent of each unit, so a snapshot carries only the units that changed */
const lastSent = new WeakMap<State, Map<number, string>>();

/**
 * A snapshot of the match. `units`: 'all' sends every unit (to someone who just joined), 'diff' the ones that
 * changed since the last 'diff' snapshot of this State, plus `ids` when one left.
 */
export function snapshot(s: State, units: 'all' | 'diff', ev: Snapshot['ev']): Snapshot {
    const out = snapshotBase(s, ev);
    if (units === 'all') {
        out.u = s.units.map(snapUnit);
        out.ids = s.units.map((u) => u.uid);
        return out;
    }
    let sent = lastSent.get(s);
    if (!sent) lastSent.set(s, (sent = new Map()));
    const changed: SnapUnit[] = [];
    for (const u of s.units) {
        const n = snapUnit(u), j = JSON.stringify(n);
        if (sent.get(u.uid) !== j) { changed.push(n); sent.set(u.uid, j); }
    }
    if (sent.size !== s.units.length) {
        for (const uid of [...sent.keys()]) if (!s.byUid.has(uid)) sent.delete(uid);
        out.ids = s.units.map((u) => u.uid);
    }
    if (changed.length) out.u = changed;
    return out;
}

function snapshotBase(s: State, ev: Snapshot['ev']): Snapshot {
    const cash: Record<string, number> = {};
    for (const p of s.players) cash[p.id] = Math.floor(p.cash);
    const e: SnapEnemy[] = [];
    for (const x of s.enemies) {
        if (x.dead) continue;
        const st = x.st;
        const f = (x.flying ? F_FLYING : 0) | (st.frozenT > 0 ? F_FROZEN : 0) | (st.stunT > 0 ? F_STUNNED : 0) | (st.burns.length ? F_BURNING : 0)
            | (st.shockT > 0 ? F_SHOCKED : 0) | (st.slowT > 0 ? F_CHILLED : 0) | (st.bleeds.length ? F_BLEEDING : 0) | (st.markT > 0 ? F_MARKED : 0);
        e.push([x.id, x.def.id, x.path, r1(x.dist), Math.ceil(x.hp), Math.round(x.max), x.shield, f, x.phase, x.wave, Math.round(x.scale * 100)]);
    }
    return {
        t: 'snap', time: r1(s.t), ph: s.phase, wv: s.wave, ws: s.waves, nx: isFinite(s.nextAt) ? r1(s.nextAt - s.t) : -1, sl: s.spawns.length,
        base: Math.ceil(s.base), bmax: s.baseMax, cash, skip: s.players.filter((p) => p.skip).map((p) => p.id), e,
        ev,
    };
}

/** put units into a State: update or create the ones listed, and when `ids` is given drop every unit not in it */
export function applyUnits(s: State, list: SnapUnit[], ids?: number[]): void {
    for (const n of list) {
        const p = s.players.find((q) => q.id === n.o);
        const load = p?.team[n.s];
        const def = load && s.o.catalog.unit(load.unit);
        if (!def || !load) continue;
        let u = s.byUid.get(n.i);
        if (!u || u.def !== def) {
            u = newPlaced(s, { uid: n.i, owner: n.o, slot: n.s, def, load, x: n.x, z: n.z, level: n.l, spent: n.sp, mode: n.m });
            u.cd = 0.5;
            s.byUid.set(n.i, u);
        } else if (u.level !== n.l) {
            u.level = n.l;
            u.stats = statsFor(s, u);
        }
        Object.assign(u, { x: n.x, z: n.z, spent: n.sp, mode: n.m, kills: n.k, dealt: n.d, owner: n.o, slot: n.s });
        u.vars = { ...varsFor(mechanicKeys(def)), ...n.v };
        s.nextId = Math.max(s.nextId, n.i + 1);
    }
    if (ids) {
        const keep = new Set(ids);
        for (const uid of [...s.byUid.keys()]) if (!keep.has(uid)) s.byUid.delete(uid);
    }
    s.units = [...s.byUid.values()].sort((a, b) => a.uid - b.uid);
    s.dirty = true;
}

/** bring a mirror up to a snapshot */
export function applySnapshot(s: State, n: Snapshot): void {
    s.t = n.time; s.phase = n.ph; s.wave = n.wv; s.waves = n.ws;
    s.nextAt = n.nx >= 0 ? s.t + n.nx : Infinity;
    s.spawned = n.sl === 0;
    s.base = n.base; s.baseMax = n.bmax;
    for (const p of s.players) { if (n.cash[p.id] !== undefined) p.cash = n.cash[p.id]!; p.skip = n.skip.includes(p.id); }
    if (n.u || n.ids) applyUnits(s, n.u ?? [], n.ids);
    const byId = new Map(s.enemies.map((e) => [e.id, e]));
    const next: Enemy[] = [];
    const pt: [number, number] = [0, 0];
    for (const [id, defId, path, dist, hp, max, shield, f, phase, wave, scale] of n.e) {
        const def = s.o.catalog.enemy(defId);
        const P = s.paths[path];
        if (!def || !P) continue;
        let e = byId.get(id);
        if (!e) {
            e = {
                id, def, path, dist, hp, max, shield, flying: false, regen: def.regen ?? 0, speed: def.speed * s.rules.enemySpeed,
                traits: new Set(def.traits), boss: def.traits.includes('boss'), phase, summonT: 0, st: newStatus(), x: 0, z: 0, hitBy: [], lastBy: -1,
                scale: scale / 100, wave, dead: false,
            };
        }
        e.dist = dist; e.hp = hp; e.max = max; e.shield = shield; e.phase = phase;
        e.flying = (f & F_FLYING) !== 0;
        // enough status to draw it, and to carry on roughly right if this mirror becomes the sim
        e.st.frozenT = f & F_FROZEN ? Math.max(e.st.frozenT, 0.3) : 0;
        e.st.stunT = f & F_STUNNED ? Math.max(e.st.stunT, 0.3) : 0;
        e.st.shockT = f & F_SHOCKED ? Math.max(e.st.shockT, 0.3) : 0;
        e.st.slowT = f & F_CHILLED ? Math.max(e.st.slowT, 0.3) : 0;
        if (!(f & F_BURNING)) e.st.burns.length = 0;
        if (!(f & F_BLEEDING)) e.st.bleeds.length = 0;
        e.st.markT = f & F_MARKED ? Math.max(e.st.markT, 0.3) : 0;
        P.pos(dist, pt); e.x = pt[0]; e.z = pt[1];
        next.push(e);
        s.nextId = Math.max(s.nextId, id + 1);
    }
    for (const e of s.enemies) if (!next.includes(e)) e.dead = true;
    s.enemies = next;
    pendingSpawns.set(s, n.sl);
}

/** spawns the old sim still had queued, kept so a new sim can rebuild them */
const pendingSpawns = new WeakMap<State, number>();

/** this mirror becomes the sim: rebuild the spawns still to come in the current wave */
export function takeOver(s: State): void {
    const left = pendingSpawns.get(s) ?? 0;
    s.spawns = [];
    if (s.phase !== 'run' || left <= 0 || s.wave <= 0) return;
    const o = s.o, cat = o.catalog;
    const wave = o.act ? actWave(o.world, o.act, s.wave, cat) : infiniteWave(o.world, s.wave, cat);
    const hp = o.act ? waveHp(o.act, s.wave, o.hard) : infiniteHp(o.world, s.wave);
    const all = toSpawns(wave, 0, hp, s.wave, cat, s.paths.length, o.act ? bossHp(o.act, o.hard) : hp);
    const rest = all.slice(Math.max(0, all.length - left));
    const t0 = rest[0]?.at ?? 0;
    for (const sp of rest) s.spawns.push({ ...sp, at: s.t + 0.5 + (sp.at - t0) });
    s.spawned = s.spawns.length === 0;
}

/** someone drops into a running match: they start with the cash of the act's start and the waves so far */
export function addPlayer(s: State, p: PlayerInfo): void {
    if (s.players.some((q) => q.id === p.id)) { s.players.find((q) => q.id === p.id)!.team = p.team.slice(0, s.rules.slots); return; }
    let cash = s.o.world.cash.start;
    const c = s.o.world.cash.wave;
    for (let w = 1; w < s.wave; w++) cash += Math.round((c[0] + c[1] * (w - 1)) * s.rules.waveCash);
    s.players.push({ id: p.id, name: p.name, cash, team: p.team.slice(0, s.rules.slots), skip: false });
    s.report.players[p.id] ??= { units: [], maxPlaced: 0, farms: 0, kills: 0, takedowns: {} };
}
