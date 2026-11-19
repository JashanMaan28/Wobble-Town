import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { LobbyPlayer } from '../types';
import type { AvatarConfig } from '../../engine';
import { botPlan } from './bots';
import { WG_BOOST, WG_CEIL, WG_GUN_DMG, WG_HP, WG_LOCK_T, WG_MAX, WG_MIN, WG_MIS_DMG, WG_R, WG_RESPAWN } from './constants';
import { fly, fwd, makePlane, type Plane } from './flight';
import { decodeStates, encodeStates, parseMsg, type WingsMsg } from './net';
import { RemotePlane, type PlaneState } from './remote';
import { buildWingsRoster, mapOf, readCfg } from './roster';
import { Dogfight, NO_INPUT, sortRows, winners, type PlaneInput } from './rules';
import { buildMapData, getMap, heightOf } from './terrain';

const flat = () => 0;
const plane = (o: Partial<Plane> = {}) => Object.assign(makePlane({ i: 0, id: 'a', name: 'A', team: 0, human: true, mine: true, local: true, color: '#fff' }), o);

/** a dogfight on the sea map with planes placed by hand, high up in open sky */
function fight(n = 2, mode: 'ffa' | 'teams' = 'ffa', opts: { local?: boolean[]; sim?: boolean } = {}) {
    const map = getMap('isles'), sent: WingsMsg[] = [];
    const w = new Dogfight({ map, mode, diff: 'normal', kills: 2, isSim: () => opts.sim ?? true, rnd: () => 0.5 });
    for (let i = 0; i < n; i++) w.add(makePlane({ i, id: i === 0 ? 'me' : 'bot' + i, name: 'P' + i, team: i % 2, human: i === 0, mine: i === 0, local: opts.local?.[i] ?? true, color: '#fff' }));
    for (const p of w.planes) { p.pos.set(p.i * 200, 1300, 0); p.yaw = 0; p.pitch = 0; p.invT = 0; fwd(0, 0, p.vel).multiplyScalar(p.speed); }
    w.phase = 'fight';
    w.hooks = { send: (m) => sent.push(m) };
    return { w, sent };
}

describe('flight', () => {
    it('throttle eases the speed toward its target, boost goes faster and drains the tank', () => {
        const p = plane();
        p.thr = 1;
        for (let i = 0; i < 120; i++) fly(p, 1 / 60, 0, 0, 0, false, flat);
        expect(p.speed).toBeCloseTo(WG_MAX, 0);
        for (let i = 0; i < 120; i++) fly(p, 1 / 60, 0, 0, -1, false, flat);
        expect(p.thr).toBe(0);
        for (let i = 0; i < 240; i++) fly(p, 1 / 60, 0, 0, 0, false, flat);
        expect(p.speed).toBeCloseTo(WG_MIN, 0);
        for (let i = 0; i < 120; i++) fly(p, 1 / 60, 0, 0, 0, true, flat);
        expect(p.boosting).toBe(true);
        expect(p.speed).toBeGreaterThan(WG_MAX + 20);
        expect(p.speed).toBeLessThanOrEqual(WG_BOOST);
        expect(p.boost).toBeLessThan(0.4);
    });

    it('turning right lowers the yaw and banks; pitch holds while pulled and eases back to level after', () => {
        const p = plane(); p.pos.set(0, 500, 0);
        for (let i = 0; i < 60; i++) fly(p, 1 / 60, 1, 0, 0, false, flat);
        expect(p.yaw).toBeCloseTo(-1.15, 2);
        expect(p.roll).toBeLessThan(-0.8);
        for (let i = 0; i < 30; i++) fly(p, 1 / 60, 0, 1, 0, false, flat);
        expect(p.pitch).toBeCloseTo(0.625, 2);
        const y0 = p.pos.y;
        for (let i = 0; i < 60; i++) fly(p, 1 / 60, 0, 0, 0, false, flat);
        expect(p.pos.y).toBeGreaterThan(y0);
        expect(p.pitch).toBeLessThan(0.625 * 0.7);
        for (let i = 0; i < 200; i++) fly(p, 1 / 60, 0, 2, 0, false, flat);
        expect(p.pitch).toBe(1.25);   // the steepest climb
    });

    it('the ceiling pushes the nose down, past the edge it turns back, and the ground is a crash', () => {
        const p = plane(); p.pos.set(0, WG_CEIL - 1, 0); p.pitch = 1;
        fly(p, 1 / 60, 0, 1, 0, false, flat);
        expect(p.pos.y).toBe(WG_CEIL);
        expect(p.pitch).toBeLessThan(0);
        const q = plane(); q.pos.set(0, 500, WG_R + 10); q.yaw = 0;   // flying out along +z
        let ev: string | null = null;
        for (let i = 0; i < 60; i++) ev = fly(q, 1 / 60, 0, 0, 0, false, flat) ?? ev;
        expect(ev).toBe('edge');
        expect(Math.abs(Math.atan2(Math.sin(q.yaw), Math.cos(q.yaw)))).toBeGreaterThan(1);   // swinging round toward the middle
        const r = plane(); r.pos.set(0, 3, 0); r.pitch = -0.5;
        expect(fly(r, 1 / 60, 0, -1, 0, false, flat)).toBe('crash');
    });
});

describe('maps', () => {
    it('come out the same every time, with their shapes, rings and clouds', () => {
        for (const id of ['isles', 'canyon', 'peaks'] as const) {
            const a = buildMapData(id), b = buildMapData(id);
            expect(a.rings.map((r) => [r.x, r.y, r.z])).toEqual(b.rings.map((r) => [r.x, r.y, r.z]));
            expect(a.rings.length).toBe(16);
            expect(a.clouds.length).toBe(46);
            expect(a.shapes.length).toBeGreaterThan(30);
            // the grid lookup agrees with checking every shape
            for (let k = 0; k < 200; k++) { const x = (k * 97) % 3600 - 1800, z = (k * 53) % 3600 - 1800; expect(a.height(x, z)).toBeCloseTo(heightOf(a.shapes, x, z), 6); }
            // every ring floats above the ground under it
            for (const r of a.rings) expect(r.y).toBeGreaterThan(a.height(r.x, r.z) + 100);
        }
        expect(getMap('isles').height(0, 0)).toBeCloseTo(560, 0);   // the volcano's peak
        expect(getMap('peaks').height(0, 0)).toBeCloseTo(1100, 0);
    });
});

describe('guns, lock-on, missiles, damage', () => {
    it('a bullet hits the enemy in front, the target takes the damage', () => {
        const { w } = fight();
        const [a, b] = w.planes as [Plane, Plane];
        b.pos.set(0, 1300, 300);
        const bul = w.shoot(a);
        expect(bul.check).toBe(true);
        for (let i = 0; i < 40 && w.bullets.length; i++) w.step(1 / 60, NO_INPUT);
        expect(b.hp).toBe(WG_HP - WG_GUN_DMG);
        expect(b.lastHitBy).toBe(0);
    });

    it('a hit on a plane another screen flies is sent to it, not applied here; spawn protection blocks damage', () => {
        const { w, sent } = fight(2, 'ffa', { local: [true, false] });
        const [a, b] = w.planes as [Plane, Plane];
        w.damage(b, WG_GUN_DMG, a);
        expect(b.hp).toBe(WG_HP);
        expect(sent).toContainEqual({ k: 'h', t: 1, d: WG_GUN_DMG, by: 0 });
        const { w: w2 } = fight();
        const c = w2.planes[1]!; c.invT = 1;
        w2.damage(c, WG_GUN_DMG, w2.planes[0]!);
        expect(c.hp).toBe(WG_HP);
    });

    it('team-mates are not enemies: no lock, no hits', () => {
        const { w } = fight(3, 'teams');
        const [a, , mate] = w.planes as [Plane, Plane, Plane];
        expect(mate.team).toBe(a.team);
        mate.pos.set(0, 1300, 300);
        w.planes[1]!.pos.set(0, 1300, -3000);
        expect(w.best(a, 0.27, 1300)).toBeNull();
        expect(w.bulletHit(new THREE.Vector3(0, 1300, 290), new THREE.Vector3(0, 1300, 310), a)).toBeNull();
    });

    it('keeping an enemy near the nose builds a lock, then a missile homes in and does missile damage', () => {
        const { w, sent } = fight();
        const [a, b] = w.planes as [Plane, Plane];
        b.pos.set(30, 1300, 600); b.yaw = 0;
        const hold: PlaneInput = { ...NO_INPUT };
        let t = 0;
        while (a.lockT < 1 && t < 3) { w.step(1 / 60, hold); t += 1 / 60; b.pos.set(a.pos.x + 30, 1300, a.pos.z + 600); }
        expect(a.lockC).toBe(b);
        expect(t).toBeGreaterThan(WG_LOCK_T - 0.05);
        expect(t).toBeLessThan(WG_LOCK_T + 0.1);
        a.misCd = 0;
        w.step(1 / 60, { ...hold, missile: true });
        expect(w.missiles.length).toBe(1);
        expect(sent.some((m) => m.k === 'm' && m.t === 1)).toBe(true);
        // the target keeps flying straight: the missile catches it
        b.invT = 0;
        for (let i = 0; i < 400 && w.missiles.length; i++) w.step(1 / 60, NO_INPUT);
        expect(w.missiles.length).toBe(0);
        expect(b.hp).toBeLessThanOrEqual(WG_HP - WG_MIS_DMG);
        expect(sent.some((m) => m.k === 'mx')).toBe(true);
    });

    it('no missile without a lock; it says why', () => {
        const { w } = fight();
        const said: string[] = [];
        w.hooks.msg = (_b, s) => said.push(s);
        w.planes[1]!.pos.set(0, 1300, -2000);
        w.planes[0]!.misCd = 0;
        w.step(1 / 60, { ...NO_INPUT, missile: true });
        expect(w.missiles.length).toBe(0);
        expect(said[0]).toMatch(/Lock on first/);
    });

    it('flares fool a missile only on the target owner\'s screen, and it tells everyone', () => {
        const { w, sent } = fight();
        const [a, b] = w.planes as [Plane, Plane];
        w.rnd = () => 0.01;
        w.addMissile('x1', a, b, b.pos.clone().add(new THREE.Vector3(0, 0, -300)), new THREE.Vector3(0, 0, 300));
        b.flaresT = 2;
        w.step(1 / 60, NO_INPUT);
        expect(w.missiles[0]!.dumb).toBe(true);
        expect(sent).toContainEqual({ k: 'md', id: 'x1' });
        // a missile at a plane flown elsewhere: no dice rolled here
        const o = fight(2, 'ffa', { local: [true, false] });
        o.w.rnd = () => 0.01;
        const t = o.w.planes[1]!; t.flaresT = 2;
        o.w.addMissile('x2', o.w.planes[0]!, t, t.pos.clone().add(new THREE.Vector3(0, 0, -300)), new THREE.Vector3(0, 0, 300));
        o.w.step(1 / 60, NO_INPUT);
        expect(o.w.missiles[0]!.dumb).toBe(false);
    });
});

describe('kills, respawns, score and the end', () => {
    it('shot down: the killer scores, the victim respawns after a while and says so', () => {
        const { w, sent } = fight();
        const [a, b] = w.planes as [Plane, Plane];
        w.applyDamage(b, 200, a.i);
        expect(b.alive).toBe(false);
        expect(a.kills).toBe(1);
        expect(b.deaths).toBe(1);
        expect(sent.find((m) => m.k === 'x')).toMatchObject({ k: 'x', i: 1, by: 0 });
        for (let i = 0; i < Math.ceil(WG_RESPAWN * 60) + 2; i++) w.step(1 / 60, NO_INPUT);
        expect(b.alive).toBe(true);
        expect(b.hp).toBe(WG_HP);
        expect(b.invT).toBeGreaterThan(0);
        expect(sent).toContainEqual({ k: 'r', i: 1 });
    });

    it('flying into the ground under fire is the shooter\'s kill', () => {
        const { w } = fight();
        const [a, b] = w.planes as [Plane, Plane];
        w.applyDamage(b, WG_GUN_DMG, a.i);
        b.pos.set(5000 * 0, 3, 3000); b.pitch = -1;   // over the sea, about to hit it
        w.step(1 / 60, NO_INPUT);
        expect(b.alive).toBe(false);
        expect(a.kills).toBe(1);
    });

    it('FFA: first to the kill target ends it; the sim sends the results', () => {
        const { w, sent } = fight(3);
        let over = false; w.hooks.over = () => { over = true; }; w.hooks.send = (m) => sent.push(m);
        w.onDeath(1, 0, [0, 0, 0]);
        expect(w.phase).toBe('fight');
        w.planes[1]!.alive = true;
        w.onDeath(1, 0, [0, 0, 0]);
        expect(w.phase).toBe('over');
        expect(over).toBe(true);
        const o = sent.find((m) => m.k === 'over') as Extract<WingsMsg, { k: 'over' }>;
        expect(sortRows(o.rows)[0]).toEqual([0, 2, 0]);
        expect(winners('ffa', o.rows, o.sc).top).toBe(2);
    });

    it('teams: kills add to the team score, double the target to win; a player who isn\'t the sim never ends it', () => {
        const { w } = fight(4, 'teams', { sim: false });
        expect(w.target).toBe(4);
        for (let k = 0; k < 4; k++) { w.planes[1]!.alive = true; w.onDeath(1, 0, [0, 0, 0]); }
        expect(w.score).toEqual([4, 0]);
        expect(w.phase).toBe('fight');
        w.isSim = () => true;
        w.checkEnd();
        expect(w.phase).toBe('over');
        expect(winners('teams', w.rows(), w.score).team).toBe(0);
        expect(winners('teams', w.rows(), [3, 3]).team).toBe(-1);
    });

    it('the time limit ends it', () => {
        const { w } = fight();
        w.clock = w.limit - 0.01;
        w.step(1 / 30, NO_INPUT);
        expect(w.phase).toBe('over');
    });

    it('rings: boost fills the tank and the speed, repair heals, then the ring is gone for a while', () => {
        const { w, sent } = fight();
        const a = w.planes[0]!, boost = w.rings.find((r) => r.kind === 'boost')!, fix = w.rings.find((r) => r.kind === 'fix')!;
        a.boost = 0.1; a.pos.copy(boost.p); a.pitch = 0; a.speed = 0.01;
        w.step(1 / 60, NO_INPUT);
        expect(a.boost).toBe(1);
        expect(boost.off).toBeGreaterThan(7);
        expect(sent).toContainEqual({ k: 'rg', r: boost.i });
        a.hp = 30; a.pos.copy(fix.p);
        w.step(1 / 60, NO_INPUT);
        expect(a.hp).toBe(70);
    });
});

describe('bots', () => {
    it('chase the nearest enemy, pull up near the ground, head home near the edge', () => {
        const { w } = fight(3);
        const bot = w.planes[1]!, near = w.planes[2]!;
        bot.human = false; bot.mine = false;
        bot.pos.set(0, 1000, 0); bot.yaw = 0; fwd(0, 0, bot.vel).multiplyScalar(bot.speed);
        near.pos.set(400, 1000, 100); w.planes[0]!.pos.set(-1500, 1000, 0);
        const p = botPlan(w, bot, 1 / 60);
        expect(bot.bot.target).toBe(near);
        expect(p.turn).toBeLessThan(0);   // the target is off to the left (+x): turn left
        expect(p.danger).toBe(false);
        // low over the sea, diving: pull up and throttle back
        bot.pos.set(0, 60, 3000); bot.pitch = -0.4; fwd(0, -0.4, bot.vel).multiplyScalar(bot.speed);
        const q = botPlan(w, bot, 1 / 60);
        expect(q.danger).toBe(true);
        expect(q.pitch).toBe(1.5);
        expect(q.thr).toBe(-1);
        // far out: back toward the middle
        bot.pos.set(WG_R * 0.95, 1000, 0); bot.pitch = 0; bot.yaw = Math.PI / 2; fwd(bot.yaw, 0, bot.vel).multiplyScalar(bot.speed);
        bot.bot.t = 1;
        const r = botPlan(w, bot, 1 / 60);
        expect(Math.atan2(r.want.x, r.want.z)).toBeCloseTo(-Math.PI / 2, 1);
    });

    it('a few bots left alone dogfight: they shoot each other down over time', () => {
        const map = getMap('canyon');
        const w = new Dogfight({ map, mode: 'ffa', diff: 'hard', kills: 99, isSim: () => true });
        for (let i = 0; i < 4; i++) w.add(makePlane({ i, id: 'bot' + i, name: 'B' + i, team: i % 2, human: false, mine: false, local: true, color: '#fff' }));
        for (const p of w.planes) w.spawnAt(p);
        for (let i = 0; i < 60 * 90; i++) w.step(1 / 60, NO_INPUT);
        const kills = w.planes.reduce((s, p) => s + p.kills, 0), deaths = w.planes.reduce((s, p) => s + p.deaths, 0);
        expect(deaths).toBeGreaterThan(0);
        expect(kills).toBeGreaterThan(0);
    });
});

describe('roster', () => {
    const av = {} as AvatarConfig;
    const P = (id: string, party: string | null = null): LobbyPlayer => ({ id, name: id.toUpperCase(), pick: {}, party, av });
    it('fills up to the pilot count with bots, the same for the same seed', () => {
        const a = buildWingsRoster({ cfg: { n: 6, mode: 'ffa' }, players: [P('a')], seed: 7 });
        expect(a.length).toBe(6);
        expect(a.filter((e) => e.bot).length).toBe(5);
        expect(buildWingsRoster({ cfg: { n: 6, mode: 'ffa' }, players: [P('a')], seed: 7 })).toEqual(a);
        expect(new Set(a.map((e) => e.name)).size).toBe(6);
    });
    it('teams: parties stay together and the teams come out even', () => {
        const r = buildWingsRoster({ cfg: { n: 8, mode: 'teams' }, players: [P('a', 'p1'), P('b', 'p1'), P('c', 'p1'), P('d'), P('e')], seed: 3 });
        const team = (id: string) => r.find((e) => e.id === id)!.team;
        expect(team('a')).toBe(team('b')); expect(team('b')).toBe(team('c'));
        expect(team('d')).not.toBe(team('a'));
        expect(r.filter((e) => e.team === 0).length).toBe(4);
        expect(r.filter((e) => e.team === 1).length).toBe(4);
    });
    it('reads settings safely, and picks a random map from the seed', () => {
        expect(readCfg({ mode: 'x', kills: 3, n: 99 })).toEqual({ mode: 'ffa', map: 'isles', kills: 15, n: 6, diff: 'normal' });
        expect(mapOf(readCfg({ map: 'random' }), 5)).toBe(mapOf(readCfg({ map: 'random' }), 5));
        expect(mapOf(readCfg({ map: 'canyon' }), 5)).toBe('canyon');
    });
});

describe('network', () => {
    const st = (o: Partial<PlaneState> = {}): PlaneState => ({ i: 3, t: 1.5, x: 120.5, y: 800.25, z: -1500.75, yaw: 2.5, pitch: -0.3, roll: 0.4, speed: 157.3, hp: 64, flags: 5, boost: 0.5, heat: 0.25, lock: 1, lockT: 0.6, ...o });
    it('plane states round-trip through a binary frame', () => {
        const [s] = decodeStates(encodeStates([st(), st({ i: 4, lock: -1 })], 1500))!;
        expect(s!.i).toBe(3); expect(s!.t).toBe(1.5);
        expect(s!.x).toBeCloseTo(120.5, 3); expect(s!.y).toBeCloseTo(800.25, 3); expect(s!.z).toBeCloseTo(-1500.75, 3);
        expect(s!.yaw).toBeCloseTo(2.5, 3); expect(s!.pitch).toBeCloseTo(-0.3, 3); expect(s!.roll).toBeCloseTo(0.4, 3);
        expect(s!.speed).toBeCloseTo(157.3, 1); expect(s!.hp).toBe(64); expect(s!.flags).toBe(5);
        expect(s!.boost).toBeCloseTo(0.5, 2); expect(s!.lock).toBe(1); expect(s!.lockT).toBeCloseTo(0.6, 2);
        expect(decodeStates(encodeStates([st({ lock: -1 })], 0))![0]!.lock).toBe(-1);
        expect(decodeStates(new Uint8Array([1, 2, 3]))).toBeNull();
        expect(decodeStates(encodeStates([st()], 0).slice(0, 10))).toBeNull();
    });
    it('events are checked before they are trusted', () => {
        expect(parseMsg({ k: 'h', t: 1, d: 6, by: 0 })).toEqual({ k: 'h', t: 1, d: 6, by: 0 });
        expect(parseMsg({ k: 'h', t: 'x', d: 6, by: 0 })).toBeNull();
        expect(parseMsg({ k: 'm', id: 'a', i: 0, t: 1, p: [0, 0, 0], v: [1, 2, 3] })).not.toBeNull();
        expect(parseMsg({ k: 'm', id: 'a', i: 0, t: 1, p: [0, 0], v: [1, 2, 3] })).toBeNull();
        expect(parseMsg({ k: 'over', rows: [[0, 1, 2]], sc: [1, 0] })).toEqual({ k: 'over', rows: [[0, 1, 2]], sc: [1, 0] });
        expect(parseMsg({ k: 'nope' })).toBeNull();
        expect(parseMsg(new Uint8Array([1]))).toBeNull();
        const s = parseMsg({ k: 'snap', c: 12, sc: [0, 0], e: [[1, 0, 1, 0], 'bad'], rg: [2, 'x'], over: null });
        expect(s).toEqual({ k: 'snap', c: 12, sc: [0, 0], e: [[1, 0, 1, 0]], rg: [2], over: null });
    });
    it('remote planes are drawn where they are now: carried forward along their heading, glide on corrections', () => {
        const r = new RemotePlane();
        // flying +z at 150 m/s, the update arrived 0.1 s after it was taken (the fastest seen)
        r.push(st({ t: 10, x: 0, y: 500, z: 0, yaw: 0, pitch: 0, speed: 150 }), 10.1, 'p');
        const p0 = r.pose(10.2);   // 0.1 s later: 15 m further on
        expect(p0.z).toBeCloseTo(15, 0);
        r.push(st({ t: 10.1, x: 0, y: 500, z: 15, yaw: 0, pitch: 0, speed: 150 }), 10.2, 'p');
        const p1 = r.pose(10.2);
        expect(p1.z).toBeCloseTo(15, 0);
        // a turn: the prediction swings with it
        r.push(st({ t: 10.2, x: 0, y: 500, z: 30, yaw: 0.2, pitch: 0, speed: 150 }), 10.3, 'p');
        const p2 = r.pose(10.5);
        expect(p2.yaw).toBeGreaterThan(0.2);
        expect(p2.x).toBeGreaterThan(0);
        // never carried more than MAX_AGE
        const far = r.pose(20);
        expect(far.z).toBeLessThan(30 + 150 * 0.4);
        // a respawn far away snaps, it doesn't glide across the map
        r.push(st({ t: 10.3, x: 1500, y: 500, z: 0, yaw: 0, speed: 125 }), 10.4, 'p');
        expect(r.pose(10.4).x).toBeCloseTo(1500, 0);
    });
});
