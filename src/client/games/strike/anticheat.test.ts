// What a modified client can't do to anyone else in Wobble Strike: hurt fighters it doesn't run or from where it
// couldn't, die over and over to feed someone kills (or win the match), spam abilities anywhere, take down other
// people's gadgets, set off their traps, or plant the Core from across the map. Each attack sits next to the honest
// version of the same thing, which still works.

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { Json } from '../../../shared/protocol';
import { randomAvatar } from '../../engine/avatar/items';
import type { TiledMaterial } from '../../engine/world';
import { World } from '../../engine/world';
import type { LobbyPlayer } from '../types';
import { castAbility, castFx } from './abilities';
import { AB_REACH } from './guard';
import { buildMap, type MapKit } from './mapbuild';
import { cellWorld, PLANT } from './maps';
import type { Fighter } from './model';
import { buildRoster, mapOf, normCfg } from './rules';
import { Strike, type Fx, type SimHooks } from './sim';
import { AGENTS, WEAPONS } from './weapons';

const V = THREE.Vector3;
const nullFx: Fx = { beam() {}, sparks() {}, hole() {}, boom() {}, flashLight() {} };
const player = (id: string, agent: string): LobbyPlayer => ({ id, name: 'P ' + id, pick: { agent }, party: null, av: randomAvatar(id, () => 0.5) });

/** four players' games joined by a hub ('a' runs the match and the bots) */
function net(cfgIn: Record<string, Json>) {
    const ids = ['a', 'b', 'c', 'd'] as const, agents = { a: 'jolt', b: 'mira', c: 'grit', d: 'jolt' };
    const cfg = normCfg(cfgIn), roster = buildRoster({ cfg: cfgIn, players: ids.map((id) => player(id, agents[id])), seed: 7 });
    const q: { from: string; to: string; d: Json }[] = [];
    let clock = 0;
    const games = {} as Record<(typeof ids)[number], Strike>;
    for (const id of ids) {
        const world = new World();
        const kit: MapKit = { world, cmat: () => Object.assign(new THREE.MeshBasicMaterial(), { userData: {} }) as unknown as TiledMaterial, tex: null, sign: null, parent: new THREE.Group(), low: true };
        const barriers = buildMap(mapOf(cfg), kit);
        const hooks: SimHooks = {
            fx: nullFx, snd: () => {}, center: () => {}, toast: () => {}, shake: () => {}, hurt: () => {}, hitMark: () => {}, shot: () => {}, say: () => {},
            send: (d, to) => { for (const t of ids) if (t !== id && (!to || to === t)) q.push({ from: id, to: t, d: JSON.parse(JSON.stringify(d)) }); },
            isSim: () => id === 'a', now: () => clock,
        };
        games[id] = new Strike({ roster, cfg, world, barriers, me: id, watching: false, sim: 'a' }, hooks);
    }
    const deliver = () => { for (let r = 0; r < 6 && q.length; r++) for (const m of q.splice(0, q.length)) games[m.to as 'a'].got(m.from, m.d as Record<string, Json>); };
    /** every game sends the fighters it runs; the others draw them there (as their buffers would a moment later) */
    const tell = () => {
        clock += 50;
        for (const id of ids) {
            const g = games[id], list = g.fighters.filter((f) => f.local).map((f) => g.stateOf(f));
            for (const t of ids) if (t !== id) { games[t].gotStates(id, clock, clock, list); for (const s of list) games[t].fighters[s.i]!.pos.set(s.x, s.y, s.z); }
        }
    };
    /** the fighter of player `id`, as game `on` has it */
    const F = (on: (typeof ids)[number], id: string): Fighter => games[on].fighters.find((f) => f.id === id)!;
    for (const id of ids) games[id].start();
    for (const id of ids) for (const f of games[id].fighters) f.ff = 0;
    return { games, deliver, tell, F, q, ids };
}
type Net = ReturnType<typeof net>;
/** an enemy pair: the victim's player and an attacker's player on the other team, and someone else who is neither */
function cast(n: Net) {
    const team = (id: string) => n.F('a', id).team;
    const victim = 'b' as const, attacker = (['c', 'd', 'a'] as const).find((id) => team(id) !== team(victim))!;
    const witness = (['c', 'd', 'a'] as const).find((id) => id !== attacker)!;
    return { victim, attacker, witness };
}
/** place someone (on their own game) and let everyone know */
function put(n: Net, id: 'a' | 'b' | 'c' | 'd', p: THREE.Vector3): void { const f = n.F(id, id); f.pos.copy(p); f.body.set(p.x, p.y, p.z); n.tell(); }

describe('strike: hits from other games', () => {
    it('a hit only counts from the attacker\'s own game, with a real weapon, no more than it does, at most as fast as it fires', () => {
        const n = net({ mode: 'tdm', size: 3 }), { victim, attacker, witness } = cast(n);
        const G = n.games[victim], me = G.me!, foe = n.F(victim, attacker), p0 = cellWorld(5, 5);
        put(n, victim, p0); put(n, attacker, cellWorld(6, 5));
        me.shield = 0;
        G.got(witness, { k: 'dmg', ti: me.idx, ai: foe.idx, n: 30, p: 1, w: 'reaper' });   // someone else's game says foe hit me
        G.got(attacker, { k: 'dmg', ti: me.idx, ai: -1, n: 30, p: 1, w: 'reaper' });       // nobody hit me
        G.got(attacker, { k: 'dmg', ti: me.idx, ai: foe.idx, n: 30, p: 1, w: 'constructor' });
        expect(me.hp).toBe(100);
        G.got(attacker, { k: 'dmg', ti: me.idx, ai: foe.idx, n: 2000, p: 0, w: 'pip' });   // a pip does 78 at most
        expect(me.hp).toBe(100 - WEAPONS.pip!.dmg[0]);
        // a hail of hits at once: only a few shots' worth land
        me.hp = 100;
        for (let k = 0; k < 50; k++) G.got(attacker, { k: 'dmg', ti: me.idx, ai: foe.idx, n: 1, p: 1, w: 'pip' });
        expect(100 - me.hp).toBeLessThanOrEqual(5);
    });

    it('friendly fire stays off, and a teammate can\'t be named to get round it', () => {
        const n = net({ mode: 'tdm', size: 3 }), { victim } = cast(n);
        const G = n.games[victim], me = G.me!;
        const mate = n.ids.find((id) => id !== victim && n.F('a', id).team === n.F('a', victim).team)!;
        expect(mate).toBeTruthy();   // four people in six places: two a side
        put(n, victim, cellWorld(5, 5)); put(n, mate, cellWorld(6, 5));
        me.shield = 0;
        G.got(mate, { k: 'dmg', ti: me.idx, ai: n.F(victim, mate).idx, n: 30, p: 1, w: 'reaper' });
        expect(me.hp).toBe(100);
    });

    it('a hit has to come from where the attacker could have made it: a knife from across the map or a shot through walls don\'t count', () => {
        const n = net({ mode: 'tdm', size: 3 }), { victim, attacker } = cast(n);
        const G = n.games[victim], me = G.me!, foe = n.F(victim, attacker);
        put(n, victim, cellWorld(5, 5)); put(n, attacker, cellWorld(20, 20));
        me.shield = 0;
        G.got(attacker, { k: 'dmg', ti: me.idx, ai: foe.idx, n: 50, p: 1, w: 'knife' });
        expect(me.hp).toBe(100);
        put(n, attacker, cellWorld(0, 0).setY(0).add(new V(-20, 0, 0)));   // outside, behind the wall
        G.got(attacker, { k: 'dmg', ti: me.idx, ai: foe.idx, n: 40, p: 1, w: 'reaper' });
        expect(me.hp).toBe(100);
        // the honest version: in the open, and a knife from right behind
        put(n, attacker, cellWorld(6, 5));
        G.got(attacker, { k: 'dmg', ti: me.idx, ai: foe.idx, n: 40, p: 1, w: 'reaper' });
        expect(me.hp).toBe(60);
        put(n, attacker, cellWorld(5, 5).add(new V(0, 0, 3)));
        G.got(attacker, { k: 'dmg', ti: me.idx, ai: foe.idx, n: 50, p: 1, w: 'knife' });
        expect(me.hp).toBe(10);
    });
});

describe('strike: kills', () => {
    it('a real kill counts for the killer on every screen', () => {
        const n = net({ mode: 'tdm', size: 3 }), { victim, attacker, witness } = cast(n);
        put(n, victim, cellWorld(5, 5)); put(n, attacker, cellWorld(6, 5));
        const A = n.games[attacker], sh = A.me!, tgt = n.F(attacker, victim);
        n.games[victim].me!.shield = 0;
        const eye = sh.pos.clone().add(new V(0, 4.55, 0)), head = tgt.pos.clone().add(new V(0, 4.68, 0));
        A.fireShot(sh, 'reaper', eye, head.clone().sub(eye).normalize(), 0, eye);
        n.deliver();
        expect(n.games[victim].me!.dead).toBe(true);
        for (const on of [attacker, witness, victim] as const) expect(n.F(on, attacker).akills, on).toBe(1);
    });

    it('a death can\'t name someone who never hurt the victim, and dying over and over counts once a life', () => {
        const n = net({ mode: 'tdm', size: 3 }), { victim, attacker, witness } = cast(n);
        const kill = { k: 'kill', ti: n.F('a', victim).idx, ai: n.F('a', attacker).idx, p: 0, w: 'reaper' };
        for (let k = 0; k < 100; k++) for (const on of [attacker, witness] as const) n.games[on].got(victim, kill);
        for (const on of [attacker, witness] as const) {
            expect(n.F(on, attacker).akills).toBe(0);
            expect(n.F(on, victim).adeaths).toBe(1);
        }
        expect(n.games.a.over).toBe(false);
        // a respawn later it can die again (still with nobody to credit)
        for (let k = 0; k < 150; k++) n.games[witness].step(1 / 60);
        n.games[witness].got(victim, kill);
        expect(n.F(witness, victim).adeaths).toBe(2);
        // and a cause no game knows doesn't trip anything up
        for (let k = 0; k < 150; k++) n.games[witness].step(1 / 60);
        expect(() => n.games[witness].got(victim, { ...kill, w: 'constructor:X' })).not.toThrow();
    });
});

describe('strike: abilities', () => {
    it('casts from another game: no more often than the ability comes back, from where the caster is, within its reach', () => {
        const n = net({ mode: 'tdm', size: 3 }), A = n.games.a, b = n.F('a', 'b');
        put(n, 'b', cellWorld(5, 5));
        const eye = b.pos.clone().add(new V(0, 4.55, 0));
        const msg = (o: Record<string, Json> = {}) => ({ k: 'ab', i: b.idx, key: 'C', e: [eye.x, eye.y, eye.z], d: [0, 0, -1], x: { p: [eye.x, 0, eye.z - 8], yaw: 0 }, id: 'w' + Math.random(), ...o });
        const walls = () => A.ents.filter((e) => e.type === 'wall' && !e.dead).length;
        A.got('b', msg({ x: { p: [eye.x + 1000, 0, eye.z] } }));             // far past its reach
        A.got('b', msg({ e: [eye.x + 500, eye.y, eye.z] }));                 // not where b is
        A.got('b', msg({ d: [0, 0, -50] }));                                 // a throw fifty times as hard
        A.got('c', msg());                                                   // someone else casting for b
        expect(walls()).toBe(0);
        for (let k = 0; k < 10; k++) A.got('b', msg());
        expect(walls()).toBe(AGENTS.mira.ab.C.max + 1);
        expect(AB_REACH['mira:C']).toBeLessThan(1000);
    });

    it('an honest cast shows on the other screens', () => {
        const n = net({ mode: 'tdm', size: 3 }), B = n.games.b, me = B.me!;
        put(n, 'b', cellWorld(5, 5));
        me.ab.C = 1;
        expect(castAbility(B, me, 'C', B.myEye(), new V(0, -0.3, -1).normalize())).toBe(true);
        n.deliver();
        for (const on of ['a', 'c', 'd'] as const) expect(n.games[on].ents.some((e) => e.type === 'wall')).toBe(true);
    });
});

describe('strike: gadgets, traps and the Core', () => {
    it('a wall comes down on other screens only once shots we saw could have taken it down', () => {
        const n = net({ mode: 'tdm', size: 3 });
        const shooter = n.ids.find((id) => id !== 'b' && n.F('a', id).team !== n.F('a', 'b').team)!;
        const on = n.ids.find((id) => id !== 'b' && id !== shooter)!, G = n.games[on], b = n.F(on, 'b');
        expect(shooter).toBeTruthy();
        put(n, 'b', cellWorld(5, 5));
        const eye = b.pos.clone().add(new V(0, 4.55, 0));
        castFx(G, b, 'C', eye, new V(0, 0, -1), { p: [eye.x, 0, eye.z - 8], yaw: 0 }, 'wall1');
        const wall = G.ents.find((e) => e.id === 'wall1')!;
        G.got(shooter, { k: 'entx', id: 'wall1' });
        expect(wall.dead).toBe(false);
        // shots that land on it, as everyone sees them: half of 800 is ten Reaper body shots
        const sh = n.F(on, shooter), c = wall.box!, mid = [(c[0].x + c[1].x) / 2, (c[0].y + c[1].y) / 2, (c[0].z + c[1].z) / 2];
        for (let k = 0; k < 5; k++) G.got(shooter, { k: 'shot', i: sh.idx, w: 'reaper', f: [mid[0]!, mid[1]!, mid[2]! + 20], p: [mid] });
        G.got(shooter, { k: 'entx', id: 'wall1' });
        expect(wall.dead).toBe(false);
        for (let k = 0; k < 6; k++) G.got(shooter, { k: 'shot', i: sh.idx, w: 'reaper', f: [mid[0]!, mid[1]!, mid[2]! + 20], p: [mid] });
        G.got(shooter, { k: 'entx', id: 'wall1' });
        expect(wall.dead).toBe(true);
    });

    it('a trap goes off only on the game of whoever walks into it, next to it', () => {
        const n = net({ mode: 'tdm', size: 3 });
        const intruder = n.ids.find((id) => id !== 'b' && n.F('a', id).team !== n.F('a', 'b').team)!;
        const on = n.ids.find((id) => id !== 'b' && id !== intruder)!, G = n.games[on], b = n.F(on, 'b');
        put(n, 'b', cellWorld(5, 5));
        const eye = b.pos.clone().add(new V(0, 4.55, 0)), spot = new V(eye.x, 0, eye.z - 6);
        castFx(G, b, 'Q', eye, new V(0, 0, -1), { p: [spot.x, spot.y, spot.z] }, 'alarm1');
        const alarm = G.ents.find((e) => e.id === 'alarm1')!;
        expect(alarm.kind).toBe('alarm');
        const o = n.F(on, intruder);
        G.got('b', { k: 'trig', id: 'alarm1', ti: o.idx });            // not b's to say
        put(n, intruder, cellWorld(25, 20));
        G.got(intruder, { k: 'trig', id: 'alarm1', ti: o.idx });       // from across the map
        expect(alarm.dead).toBe(false);
        put(n, intruder, spot.clone().add(new V(3, 0, 0)));
        G.got(intruder, { k: 'trig', id: 'alarm1', ti: o.idx });
        expect(alarm.dead).toBe(true);
    });

    it('the sim plants the Core only on a site, where it sees the carrier', () => {
        const n = net({ mode: 'std', size: 3 }), A = n.games.a;
        A.setPhase('live', 100);
        const carrier = n.F('a', 'b'), C = A.core!;
        C.state = 'carried'; C.carrier = carrier;
        const site = cellWorld(PLANT.A[0]![0], PLANT.A[0]![1]).setY(0), off = cellWorld(15, 12).setY(0);
        put(n, 'b', off);
        A.got('b', { k: 'plq', i: carrier.idx, p: [site.x, 0, site.z] });   // on a site, but not where b is
        A.got('b', { k: 'plq', i: carrier.idx, p: [off.x, 0, off.z] });     // where b is, but not a site
        expect(C.state).toBe('carried');
        put(n, 'b', site);
        A.got('b', { k: 'plq', i: carrier.idx, p: [site.x, 0, site.z] });
        expect(C.state).toBe('planted');
    });
});
