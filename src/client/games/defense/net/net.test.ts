import { describe, expect, it } from 'vitest';
import { MAX_MSG_BYTES } from '../../../../shared/games';
import { applyCommand } from '../core/commands';
import { canPlace } from '../core/placement';
import { resolveRules } from '../core/rules';
import { createState, step } from '../core/sim';
import type { State } from '../core/state';
import { CATALOG, worldOf } from '../content/index';
import { SIM_DT, load } from '../sim/autoplayer';
import { addPlayer, applySnapshot, snapshot, takeOver } from './mirror';
import { cleanTeam, isMsg, type Snapshot } from './protocol';

const world = worldOf('blossom')!;
const team = ['kenji', 'mina', 'taro', 'aya', 'harry', 'bo'].map((u) => load(u, 10, 2));
const players = [{ id: 'a', name: 'A', team }, { id: 'b', name: 'B', team }];
const make = (seed: number): State => createState({ world, act: world.acts[1]!, hard: false, seed, catalog: CATALOG, rules: resolveRules([]), players });

/** place a slot's unit at the first spot it may go near the road */
function place(s: State, p: string, slot: number): void {
    const pl = s.players.find((q) => q.id === p)!;
    const path = s.paths[0]!;
    for (let d = 20; d < path.length; d += 3) for (const off of [5, -5, 7, -7]) {
        const pt: [number, number] = [0, 0];
        path.pos(d, pt);
        const x = pt[0] + off, z = pt[1] + off;
        if (canPlace(s, pl, slot, x, z).ok) { expect(applyCommand(s, { c: 'place', p, slot, x, z }).ok).toBe(true); return; }
    }
    throw new Error('no spot');
}

/** run the sim for a while, the way match.ts does */
function run(s: State, secs: number): void {
    for (let t = 0; t < secs; t += SIM_DT) { step(s, SIM_DT); s.events.length = 0; }
}

/** a snapshot as it arrives: through JSON, as the network sends it */
const wire = (n: Snapshot): Snapshot => JSON.parse(JSON.stringify(n)) as Snapshot;

describe('co-op mirror', () => {
    it('a mirror rebuilds the sim\'s match from snapshots', () => {
        const sim = make(3), mirror = make(99);
        place(sim, 'a', 0); place(sim, 'a', 1); place(sim, 'b', 2);
        expect(applyCommand(sim, { c: 'skip', p: 'a' }).ok).toBe(true);
        expect(applyCommand(sim, { c: 'skip', p: 'b' }).ok).toBe(true);
        run(sim, 25);
        expect(sim.enemies.some((e) => !e.dead)).toBe(true);
        const n = wire(snapshot(sim, 'all', []));
        expect(isMsg(n)).toBe(true);
        applySnapshot(mirror, n);
        expect(mirror.units.map((u) => [u.uid, u.def.id, u.level, u.owner])).toEqual(sim.units.map((u) => [u.uid, u.def.id, u.level, u.owner]));
        expect(mirror.enemies.length).toBe(sim.enemies.filter((e) => !e.dead).length);
        expect(mirror.wave).toBe(sim.wave);
        expect(mirror.players.map((p) => p.cash)).toEqual(sim.players.map((p) => Math.floor(p.cash)));
        for (const e of mirror.enemies) {
            const o = sim.enemies.find((x) => x.id === e.id)!;
            expect(Math.abs(e.x - o.x) + Math.abs(e.z - o.z)).toBeLessThan(0.5);
            expect(e.hp).toBe(Math.ceil(o.hp));
        }
        // a later snapshot without units keeps the units, and drops the dead
        run(sim, 2);
        applySnapshot(mirror, wire(snapshot(sim, 'diff', [])));
        expect(mirror.units.length).toBe(sim.units.length);
        expect(mirror.enemies.length).toBe(sim.enemies.filter((e) => !e.dead).length);
        // nothing changed: the next diff carries no units; a sale carries only the ids
        expect(snapshot(sim, 'diff', []).u).toBeUndefined();
        const gone = sim.units[0]!;
        expect(applyCommand(sim, { c: 'sell', p: gone.owner, uid: gone.uid }).ok).toBe(true);
        const sold = wire(snapshot(sim, 'diff', []));
        expect(sold.ids).toEqual(sim.units.map((u) => u.uid));
        applySnapshot(mirror, sold);
        expect(mirror.units.map((u) => u.uid)).toEqual(sim.units.map((u) => u.uid));
    });

    it('mechanic vars travel in snapshots', () => {
        const sim = make(4), mirror = make(8);
        place(sim, 'a', 4);
        const u = sim.units[0]!;
        expect(Object.keys(u.vars).length).toBeGreaterThan(0);
        u.vars.probe = 0; // vars the unit's mechanics do not declare are not sent
        for (const name of Object.keys(u.vars)) if (name !== 'probe') u.vars[name] = 3.14159;
        applySnapshot(mirror, wire(snapshot(sim, 'diff', [])));
        const m = mirror.byUid.get(u.uid)!;
        for (const name of Object.keys(u.vars)) if (name !== 'probe') expect(Math.abs(m.vars[name]! - 3.14159)).toBeLessThan(0.6);
    });

    it('a mirror that takes over finishes the wave', () => {
        const sim = make(5), mirror = make(6);
        place(sim, 'a', 0); place(sim, 'a', 1); place(sim, 'b', 3);
        applyCommand(sim, { c: 'skip', p: 'a' }); applyCommand(sim, { c: 'skip', p: 'b' });
        run(sim, 1.5);
        expect(sim.phase).toBe('run');
        const left = sim.spawns.length;
        expect(left).toBeGreaterThan(0);
        applySnapshot(mirror, wire(snapshot(sim, 'all', [])));
        takeOver(mirror);
        expect(mirror.spawns.length).toBe(left);
        const wave = mirror.wave;
        for (let t = 0; t < 240 && mirror.wave === wave && mirror.phase === 'run'; t += SIM_DT) { step(mirror, SIM_DT); mirror.events.length = 0; }
        expect(mirror.wave > wave || mirror.phase !== 'run').toBe(true);
        expect(mirror.spawns.some((x) => x.wave === wave)).toBe(false);
    });

    it('someone who drops in gets the cash of the waves so far', () => {
        const s = make(1);
        run(s, 0.1);
        s.wave = 4;
        addPlayer(s, { id: 'c', name: 'C', team });
        const c = world.cash;
        expect(s.players.find((p) => p.id === 'c')!.cash).toBe(c.start + (c.wave[0]) + (c.wave[0] + c.wave[1]) + (c.wave[0] + 2 * c.wave[1]));
        addPlayer(s, { id: 'c', name: 'C', team });
        expect(s.players.filter((p) => p.id === 'c').length).toBe(1);
    });

    it('a big snapshot fits in one message', () => {
        const s = make(2);
        for (const p of ['a', 'b']) for (let i = 0; i < 6; i++) try { place(s, p, i); } catch { /* full */ }
        // a crowded field: 200 enemies
        const proto = CATALOG.enemy('grunt')!;
        for (let i = 0; i < 200; i++) s.spawns.push({ at: i * 0.01, enemy: proto.id, hp: 1000, path: 0, boss: false, wave: 1 });
        s.phase = 'run'; s.wave = 1;
        run(s, 3);
        const n = snapshot(s, 'all', []);
        expect(JSON.stringify({ t: 'game', d: n }).length).toBeLessThan(MAX_MSG_BYTES);
    });

    it('teams from the network are cleaned', () => {
        const ok = cleanTeam([{ unit: 'kenji', level: 10, stars: 2, trait: null }, { unit: 'nobody' }, 'x', null], (id) => CATALOG.unit(id) !== undefined);
        expect(ok.map((l) => l.unit)).toEqual(['kenji']);
        expect(cleanTeam('junk', () => true)).toEqual([]);
    });
});
