// Wobble Strike's rules without a screen: damage and shields, the economy, rounds and sides, planting, defusing
// and the explosion, teams with parties, the roster, the state frames, sight and smoke, and the bots' decisions.

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { Json } from '../../../shared/protocol';
import { randomAvatar } from '../../engine/avatar/items';
import type { TiledMaterial } from '../../engine/world';
import { World } from '../../engine/world';
import type { LobbyPlayer, RosterEntry } from '../types';
import { castAbility, mineDamage } from './abilities';
import { bestSlot, fightMove, shouldShoot } from './bots';
import { buildMap, type MapKit } from './mapbuild';
import { cellWorld, PLANT, siteAt } from './maps';
import type { Ent, Fighter } from './model';
import { decodeState, emptyState, encodeState, FL, InterpBuffer, isState, type NetState } from './netcode';
import {
    absorb, addCredits, blastDamage, botBuy, buildRoster, coreBeepGap, damageFor, ECON, flashTime, knifeDamage, mapOf, matchWinner, normCfg, resetsLoadouts, roundByElim, roundCredits, roundEnd,
    roundStart, slotsOf, teamSplit, TIMES, useStep, type Sides, type StrikeCfg,
} from './rules';
import { strikeCheats } from './cheats';
import { Strike, type Fx, type SimHooks } from './sim';
import { canSee, losClear, smokeBlocks, traceShot } from './trace';
import { AGENTS, WEAPONS } from './weapons';

const V = THREE.Vector3;
const player = (id: string, agent = 'jolt', party: string | null = null): LobbyPlayer => ({ id, name: 'P ' + id, pick: { agent }, party, av: randomAvatar(id, () => 0.5) });
const nullFx: Fx = { beam() {}, sparks() {}, hole() {}, boom() {}, flashLight() {} };
function worldFor(map: 'ridge' | 'sand') {
    const world = new World();
    const kit: MapKit = { world, cmat: () => Object.assign(new THREE.MeshBasicMaterial(), { userData: {} }) as unknown as TiledMaterial, tex: null, sign: null, parent: new THREE.Group(), low: true };
    const barriers = buildMap(map, kit);
    return { world, barriers };
}

interface Sent { d: Json; to?: string }
function makeSim(cfgIn: Partial<StrikeCfg> & Record<string, Json>, o: { players?: LobbyPlayer[]; me?: string; sim?: string | null; isSim?: boolean; watching?: boolean; seed?: number } = {}) {
    const cfg = normCfg(cfgIn as Record<string, Json>);
    const players = o.players ?? [player('me')];
    const roster = buildRoster({ cfg: cfgIn as Record<string, Json>, players, seed: o.seed ?? 7 });
    const { world, barriers } = worldFor(mapOf(cfg));
    const sent: Sent[] = [], center: string[] = [];
    let now = 0, isSim = o.isSim ?? true;
    const hooks: SimHooks = {
        fx: nullFx, snd: () => {}, center: (b, s) => { center.push([...b, ...s].map((x) => x.t).join('')); }, toast: () => {}, shake: () => {}, hurt: () => {}, hitMark: () => {}, shot: () => {}, say: () => {},
        send: o.sim ? (d, to) => { sent.push({ d, to }); } : null, isSim: () => isSim, now: () => now,
    };
    const S = new Strike({ roster, cfg, world, barriers, me: o.me ?? players[0]!.id, watching: !!o.watching, sim: o.sim ?? null }, hooks);
    return { S, sent, center, roster, tick: (ms: number) => { now += ms; }, setSim: (v: boolean) => { isSim = v; } };
}
/** run the match for `secs` (no player input: you stand still) */
const run = (S: Strike, secs: number) => { for (let i = 0; i < secs * 60; i++) S.step(1 / 60); };
const enemiesOf = (S: Strike, f: Fighter) => S.fighters.filter((o) => o.team !== f.team);

describe('damage and shields', () => {
    it('shields soak damage before health', () => {
        expect(absorb(100, 50, 30)).toEqual({ hp: 100, shield: 20 });
        expect(absorb(100, 25, 60)).toEqual({ hp: 65, shield: 0 });
        expect(absorb(40, 0, 50)).toEqual({ hp: -10, shield: 0 });
    });
    it('guns hit the head, body and legs for their own damage, and fall off at range', () => {
        const w = WEAPONS.reaper!;
        expect(damageFor(w, 0, 10)).toBe(w.dmg[0]);
        expect(damageFor(w, 2, 10)).toBe(w.dmg[2]);
        const f = Object.values(WEAPONS).find((x) => x.fall)!;
        expect(damageFor(f, 1, f.fall![0] + 1)).toBeCloseTo(f.dmg[1] * f.fall![1]);
        expect(knifeDamage(true)).toBe(150);
        expect(knifeDamage(false)).toBe(WEAPONS.knife!.dmg[1]);
    });
    it('the sim applies hits to my fighter: shields first, no friendly fire, none in the buy phase', () => {
        const { S } = makeSim({ mode: 'tdm', size: 3 });
        S.start();
        const me = S.me!, foe = enemiesOf(S, me)[0]!, mate = S.fighters.find((f) => f !== me && f.team === me.team)!;
        me.ff = 0; me.shield = 25; me.hp = 100;
        S.damage(me, 40, foe, 1, 'reaper');
        expect(me.shield).toBe(0); expect(me.hp).toBe(85);
        S.damage(me, 40, mate, 1, 'reaper');
        expect(me.hp).toBe(85);
        me.ff = 1;
        S.damage(me, 40, foe, 1, 'reaper');
        expect(me.hp).toBe(85);
        const r = makeSim({ mode: 'std', size: 3 }).S; r.start();
        const m2 = r.me!, f2 = enemiesOf(r, m2)[0]!; m2.ff = 0;
        r.damage(m2, 50, f2, 1, 'reaper');
        expect(m2.hp).toBe(100);   // buy phase
    });
    it('a kill gives the killer credits and ult, assists to whoever else hurt them, and a feed line', () => {
        const { S } = makeSim({ mode: 'std', size: 3 });
        S.start();
        S.setPhase('live', 100);
        const me = S.me!, [a, b] = enemiesOf(S, me) as [Fighter, Fighter];
        const mate = S.fighters.find((f) => f !== me && f.team === me.team)!;
        for (const f of S.fighters) f.ff = 0;
        const c0 = me.credits;
        S.damage(a, 30, mate, 1, 'reaper');
        S.damage(a, 200, me, 0, 'reaper');
        expect(a.dead).toBe(true);
        expect(me.akills).toBe(1); expect(mate.aassists).toBe(1); expect(a.adeaths).toBe(1);
        expect(me.credits).toBe(c0 + ECON.kill);
        expect(me.ult).toBe(1);
        expect(S.feed[0]).toMatchObject({ k: me.name, v: a.name, head: true });
        void b;
    });
    it('the knife hurts more in the back', () => {
        const { S } = makeSim({ mode: 'dm', dmN: 6, dmMap: 'sand' });
        S.start();
        const me = S.me!, o = S.fighters[1]!;
        me.pos.set(0, 0, 0); me.yaw = 0; o.pos.set(0, 0, 3); o.ff = 0; o.hp = 100; o.shield = 0;
        o.yaw = 0;   // facing away
        S.meleeHit(me);
        expect(o.dead).toBe(true);
        const p = S.fighters[2]!; p.pos.set(0, 0, 3); p.yaw = Math.PI; p.ff = 0; p.shield = 0; p.hp = 100; p.dead = false;
        S.meleeHit(me);
        expect(p.hp).toBe(100 - WEAPONS.knife!.dmg[1]);
    });
    it('a hit on someone else\'s fighter goes to their game instead', () => {
        const { S, sent } = makeSim({ mode: 'tdm', size: 1 }, { players: [player('a'), player('b')], me: 'a', sim: 'a' });
        S.start();
        const b = S.fighters.find((f) => f.id === 'b')!;
        expect(b.local).toBe(false);
        b.ff = 0;
        S.damage(b, 30, S.me, 1, 'reaper');
        expect(b.hp).toBe(100);
        expect(sent.find((s) => (s.d as any).k === 'dmg')).toMatchObject({ to: 'b', d: { ti: b.idx, n: 30 } });
    });
});

describe('the economy', () => {
    it('winners get 3000, losers 1900 + 500 a round lost in a row (up to 2900), never past 9000', () => {
        expect(roundCredits(true, 0)).toBe(3000);
        expect(roundCredits(false, 1)).toBe(1900);
        expect(roundCredits(false, 2)).toBe(2400);
        expect(roundCredits(false, 3)).toBe(2900);
        expect(roundCredits(false, 6)).toBe(2900);
        expect(addCredits(8800, 800)).toBe(9000);
        expect(addCredits(100, -300)).toBe(0);
    });
    it('buying and selling back this round', () => {
        const { S } = makeSim({ mode: 'std', size: 3 });
        S.start();
        const me = S.me!;
        me.credits = 4000;
        S.buy('reaper');
        expect(me.lo.primary).toBe('reaper'); expect(me.credits).toBe(4000 - WEAPONS.reaper!.cost);
        S.buy('sh:heavy');
        expect(me.shield).toBe(50);
        S.buy('reaper');   // sold back
        expect(me.lo.primary).toBeNull(); expect(me.credits).toBe(4000 - 1000);
        S.buy('sh:heavy');
        expect(me.shield).toBe(0); expect(me.credits).toBe(4000);
        S.buy('ab:C');
        expect(me.ab.C).toBe(1);
        expect(me.credits).toBe(4000 - AGENTS[me.agent].ab.C.cost);
        S.setPhase('live', 100);
        S.buy('halo');
        expect(me.lo.primary).toBeNull();   // only in the buy phase
    });
    it('free modes pick guns for every respawn', () => {
        const { S } = makeSim({ mode: 'dm', dmN: 6, dmMap: 'ridge' });
        S.start();
        S.buy('pike');
        expect(S.dmPick.primary).toBe('pike');
        expect(S.me!.lo.primary).toBe('pike');
        expect(S.buyBlocked()).toBeNull();
    });
    it('bots buy pistols in pistol rounds, save together, and buy rifles and shields when rich', () => {
        const mk = (credits: number) => ({ credits, lo: { primary: null as string | null, secondary: 'pip' as string | null }, mag: { primary: 0, secondary: 12 }, res: { primary: 0, secondary: 36 }, ws: { cur: 'secondary' as const }, shield: 0, ab: { C: 0, Q: 0, E: 0 }, agent: 'jolt' as const });
        const a = mk(800); botBuy(a as any, { econ: true, round: 1, half: 4, teamBank: 800 }, () => 0.9);
        expect(a.credits).toBeLessThan(800);
        const s = mk(2000); botBuy(s as any, { econ: true, round: 3, half: 4, teamBank: 2000 }, () => 0.9);
        expect(s.lo.primary).toBeNull(); expect(s.credits).toBe(2000);
        const r = mk(5000); botBuy(r as any, { econ: true, round: 3, half: 4, teamBank: 5000 }, () => 0.2);
        expect(r.lo.primary).toBe('reaper'); expect(r.shield).toBe(50);
    });
});

describe('rounds and sides', () => {
    const cfg = normCfg({ mode: 'std', first: 5 });
    it('sides swap at halftime, the decider comes at 4–4, and loadouts reset then', () => {
        const sd: Sides = ['atk', 'def'];
        expect(roundStart(cfg, 2, sd, [1, 0]).sd).toEqual(['atk', 'def']);
        const h = roundStart(cfg, 5, sd, [2, 2]);
        expect(h.half).toBe(true); expect(h.sd).toEqual(['def', 'atk']);
        expect(roundStart(cfg, 9, ['def', 'atk'], [4, 4]).ot).toBe(true);
        expect(resetsLoadouts(1, false, false, false)).toBe(true);
        expect(resetsLoadouts(5, true, false, false)).toBe(true);
        expect(resetsLoadouts(9, false, true, false)).toBe(true);
        expect(resetsLoadouts(10, false, true, true)).toBe(false);
        expect(resetsLoadouts(3, false, false, false)).toBe(false);
    });
    it('the score, the loss streaks, elimination and the winner', () => {
        expect(roundEnd([2, 1], [0, 1], 1)).toEqual({ sc: [2, 2], ls: [1, 0] });
        expect(roundByElim('live', ['atk', 'def'], 0, 3)).toBe(1);
        expect(roundByElim('live', ['atk', 'def'], 2, 0)).toBe(0);
        expect(roundByElim('planted', ['atk', 'def'], 0, 2)).toBeNull();   // the Core can still go off
        expect(roundByElim('planted', ['def', 'atk'], 1, 0)).toBe(1);
        expect(matchWinner([5, 3], 5)).toBe(0);
        expect(matchWinner([4, 4], 5)).toBe(-1);
    });
    it('a whole round: buy phase, live, wiping out the defenders ends it, the next starts', () => {
        const { S } = makeSim({ mode: 'std', size: 3 });
        S.start();
        expect(S.rd).toMatchObject({ n: 1, phase: 'buy' });
        expect(S.rd!.t).toBe(TIMES.buyEcon);
        S.rd!.t = 0.01; S.step(1 / 60);
        expect(S.rd!.phase).toBe('live');
        expect(S.barriers.every((b) => !b.mesh.visible)).toBe(true);
        const me = S.me!;
        for (const f of S.fighters) f.ff = 0;
        for (const f of enemiesOf(S, me)) S.damage(f, 999, me, 1, 'reaper');
        expect(S.rd!.phase).toBe('end');
        expect(S.score[me.team]).toBe(1);
        run(S, TIMES.end + 0.1);
        expect(S.rd).toMatchObject({ n: 2, phase: 'buy' });
        expect(me.credits).toBeGreaterThan(ECON.start);
    });
    it('time running out gives the round to the defenders', () => {
        const { S } = makeSim({ mode: 'quick', size: 3 });
        S.start();
        expect(S.rd!.t).toBe(TIMES.buyQuick);
        S.setPhase('live', 0.02);
        for (const b of S.bots) b.f.lockT = 99;
        S.step(1 / 30);
        expect(S.rd!.phase).toBe('end');
        expect(S.rd!.win).toBe(1);
    });
    it('quick plant: everyone gets the same gun and full abilities', () => {
        const { S } = makeSim({ mode: 'quick', size: 3 });
        S.start();
        const guns = new Set(S.fighters.map((f) => f.lo.primary));
        expect(guns.size).toBe(1);
        expect(S.me!.ab.C).toBe(AGENTS[S.me!.agent].ab.C.max);
    });
    it('reaching the rounds needed ends the match', () => {
        const { S } = makeSim({ mode: 'quick', size: 3 });
        let ended = -1;
        (S.hooks as any).ended = (w: number) => { ended = w; };
        S.start();
        S.score = [3, 0];
        S.setPhase('live', 100);
        for (const f of S.fighters) f.ff = 0;
        for (const f of enemiesOf(S, S.me!)) S.damage(f, 999, S.me, 1, 'reaper');
        run(S, TIMES.end + 0.1);
        expect(S.over).toBe(true); expect(ended).toBe(S.me!.team);
    });
    it('deathmatch: first to the goal wins, you come back 3 s after dying', () => {
        const { S } = makeSim({ mode: 'dm', dmN: 6, dmMap: 'sand' });
        S.start();
        const me = S.me!; me.ff = 0;
        S.damage(me, 999, S.fighters[1]!, 1, 'reaper');
        expect(me.dead).toBe(true);
        for (const b of S.bots) b.f.lockT = 99;
        run(S, 3.1);
        expect(me.dead).toBe(false);
        S.fighters[1]!.akills = 29; S.fighters[1]!.ff = 0; S.fighters[2]!.ff = 0;
        S.damage(S.fighters[2]!, 999, S.fighters[1]!, 1, 'reaper');
        expect(S.over).toBe(true); expect(S.winner).toBe(1);
    });
});

describe('planting, defusing and the explosion', () => {
    it('holding F: 4 s to plant, 7 s to defuse, and a defuser keeps the halfway point', () => {
        const u = { useT: 0, useAct: null as 'plant' | 'defuse' | null };
        let ev = null as string | null;
        for (let i = 0; i < 239; i++) ev = useStep(u, 'plant', 1 / 60, false);
        expect(ev).toBeNull();
        expect(useStep(u, 'plant', 2 / 60, false)).toBe('plantDone');
        const d = { useT: 0, useAct: null as 'plant' | 'defuse' | null };
        expect(useStep(d, 'defuse', 1 / 60, false)).toBe('defuseStart');
        let half = false; for (let i = 0; i < 215; i++) if (useStep(d, 'defuse', 1 / 60, false) === 'half') half = true;
        expect(half).toBe(true);
        expect(useStep(d, null, 1 / 60, true)).toBe('defuseStop');
        useStep(d, 'defuse', 1 / 60, true);
        expect(d.useT).toBeGreaterThan(TIMES.half);
        let done = false; for (let i = 0; i < 60 * 3.6 && !done; i++) done = useStep(d, 'defuse', 1 / 60, true) === 'defuseDone';
        expect(done).toBe(true);
    });
    it('the blast and the beeps', () => {
        expect(blastDamage(0)).toBe(400);
        expect(blastDamage(30)).toBeCloseTo(400 * (1 - 30 / 75));
        expect(blastDamage(61)).toBe(0);
        expect(coreBeepGap(30)).toBe(1); expect(coreBeepGap(15)).toBe(0.5); expect(coreBeepGap(5)).toBe(0.25); expect(coreBeepGap(2)).toBe(0.12);
        expect(mineDamage(0)).toBe(70); expect(mineDamage(9)).toBe(0);
        expect(flashTime(0.2)).toBe(1.9); expect(flashTime(1.4)).toBe(0.6); expect(flashTime(2)).toBe(0);
    });
    it('a plant on site A, 45 s, then it goes off and the attackers win the round', () => {
        const { S } = makeSim({ mode: 'std', size: 3 });
        S.start();
        S.rd!.t = 0.01; S.step(1 / 60);
        const me = S.me!, C = S.core!;
        C.carrier = me; C.state = 'carried';
        const spot = cellWorld(PLANT.A[0]![0], PLANT.A[0]![1]);
        expect(siteAt('ridge', spot.x, spot.z)).toBe('A');
        me.pos.set(spot.x, 0, spot.z); me.body.set(spot.x, 0, spot.z); me.body.grounded = true;
        for (const b of S.bots) b.f.lockT = 99;
        const c0 = me.credits;
        S.playerInput = () => ({ wx: 0, wz: 0, jump: false, crouch: false, walk: false, use: true, firing: false, click: false, ads: false });
        run(S, 4.1);
        expect(C.state).toBe('planted');
        expect(S.rd!.phase).toBe('planted');
        expect(me.credits).toBe(c0 + ECON.plant);
        S.playerInput = null;
        // someone standing next to it when it goes off
        const near = enemiesOf(S, me)[0]!; near.pos.copy(C.pos!).add(new V(5, 0, 0)); near.body.set(near.pos.x, 0, near.pos.z); near.ff = 0; near.shield = 0;
        run(S, TIMES.planted + 0.1);
        expect(C.state).toBe('exploded');
        expect(near.dead).toBe(true);
        expect(S.rd!.phase).toBe('end');
        expect(S.rd!.win).toBe(me.team);
    });
    it('a defender defuses: 7 s next to it ends the round for the defenders', () => {
        const { S } = makeSim({ mode: 'std', size: 3 });
        S.start();
        S.rd!.t = 0.01; S.step(1 / 60);
        const me = S.me!;
        S.side = me.team === 0 ? ['def', 'atk'] : ['atk', 'def'];
        const p = cellWorld(5, 5);
        S.applyPlant({ i: enemiesOf(S, me)[0]!.idx, p: [p.x, 0, p.z], s: 'A' });
        me.pos.set(p.x + 2, 0, p.z); me.body.set(p.x + 2, 0, p.z); me.body.grounded = true;
        for (const b of S.bots) b.f.lockT = 99;
        S.playerInput = () => ({ wx: 0, wz: 0, jump: false, crouch: false, walk: false, use: true, firing: false, click: false, ads: false });
        run(S, 7.2);
        expect(S.core!.state).toBe('defused');
        expect(S.rd!.phase).toBe('end'); expect(S.rd!.win).toBe(me.team);
    });
    it('the carrier dying drops the Core; an attacker walking over it picks it up', () => {
        const { S } = makeSim({ mode: 'std', size: 3 });
        S.start();
        S.rd!.t = 0.01; S.step(1 / 60);
        const C = S.core!, car = C.carrier!;
        car.ff = 0;
        S.damage(car, 999, enemiesOf(S, car)[0]!, 1, 'reaper');
        expect(C.state).toBe('dropped');
        const mate = S.fighters.find((f) => f.team === car.team && !f.dead)!;
        mate.pos.copy(C.pos!);
        S.step(1 / 60);
        expect(C.state).toBe('carried'); expect(C.carrier).toBe(mate);
    });
});

describe('teams, parties and the roster', () => {
    it('a party stays together; the rest fill in evenly', () => {
        const t = teamSplit(['a', 'b', 'c', 'd'], { a: 'p', b: 'p', c: 'p' }, 3);
        expect(t.a).toBe(t.b); expect(t.b).toBe(t.c); expect(t.d).not.toBe(t.a);
        const u = teamSplit(['a', 'b'], {}, 1);
        expect(u.a).not.toBe(u.b);
    });
    it('team modes: people split, bots fill with agents their team doesn\'t have; the same everywhere', () => {
        const players = [player('a', 'nyx', 'x'), player('b', 'mira', 'x'), player('c', 'nyx')];
        const r = buildRoster({ cfg: { mode: 'std', size: 3 }, players, seed: 42 });
        expect(r).toHaveLength(6);
        expect(r.find((e) => e.id === 'a')!.team).toBe(r.find((e) => e.id === 'b')!.team);
        for (const t of [0, 1]) { const ag = r.filter((e) => e.team === t).map((e) => (e.pick as any).agent); if (t === r.find((e) => e.id === 'c')!.team) expect(ag.filter((x: string) => x === 'nyx').length).toBe(1); }
        expect(r.slice(0, 3).every((e) => e.team === 0)).toBe(true);
        expect(buildRoster({ cfg: { mode: 'std', size: 3 }, players, seed: 42 })).toEqual(r);
        expect(r.filter((e) => e.bot).every((e) => /^bot\d+$/.test(e.id))).toBe(true);
    });
    it('co-op puts every person on one team against bots; deathmatch puts everyone on their own', () => {
        const players = [player('a'), player('b')];
        const co = buildRoster({ cfg: { mode: 'tdm', size: 5, coop: true }, players, seed: 1 });
        expect(co.filter((e) => !e.bot).every((e) => e.team === 0)).toBe(true);
        expect(co).toHaveLength(10);
        const dm = buildRoster({ cfg: { mode: 'dm', dmN: 8 }, players, seed: 1 });
        expect(dm).toHaveLength(8);
        expect(new Set(dm.map((e) => e.team)).size).toBe(8);
        expect(slotsOf(normCfg({ mode: 'std', size: 5 }))).toBe(10);
    });
    it('settings are cleaned up', () => {
        expect(normCfg({ mode: 'nope', size: 99, first: 3 } as any)).toMatchObject({ mode: 'std', size: 5, first: 7 });
        expect(normCfg({ mode: 'quick', size: 3, first: 13 })).toMatchObject({ mode: 'quick', size: 3, first: 13 });
        expect(mapOf(normCfg({ mode: 'dm', dmMap: 'sand' }))).toBe('sand');
        expect(mapOf(normCfg({ mode: 'tdm', dmMap: 'sand' }))).toBe('ridge');
    });
});

describe('state frames', () => {
    const s = (i: number, o: Partial<NetState> = {}): NetState => ({ ...emptyState(), i, x: 12.5, y: 3.25, z: -80.125, vx: 4, vy: -9.5, vz: 1, yaw: 2.5, elev: -0.4, hp: 73, shield: 25, fl: FL.crouch | FL.ground, wid: 3, pri: 7, sec: 1, credits: 4350, abC: 1, abQ: 2, abE: 1, ult: 5, ...o });
    it('round-trip within the frame\'s precision', () => {
        const buf = encodeState(123456, [s(0), s(4, { fl: FL.dead, wid: -1, pri: -1 })]);
        expect(isState(buf)).toBe(true);
        expect(buf.length).toBe(6 + 2 * 32);
        const d = decodeState(buf)!;
        expect(d.t).toBe(123456);
        const a = d.list[0]!;
        expect(a.x).toBeCloseTo(12.5, 1); expect(a.z).toBeCloseTo(-80.125, 1); expect(a.yaw).toBeCloseTo(2.5, 3); expect(a.elev).toBeCloseTo(-0.4, 3);
        expect(a).toMatchObject({ i: 0, hp: 73, shield: 25, fl: FL.crouch | FL.ground, wid: 3, pri: 7, sec: 1, credits: 4350, abC: 1, abQ: 2, abE: 1, ult: 5 });
        expect(d.list[1]).toMatchObject({ i: 4, fl: FL.dead, wid: -1, pri: -1 });
        expect(decodeState(new Uint8Array([1, 2, 3]))).toBeNull();
    });
    it('remote fighters are drawn between the states either side', () => {
        const b = new InterpBuffer(), out = emptyState();
        for (let k = 0; k < 10; k++) b.push('p', k * 50, 1000 + k * 50, s(0, { x: k }));
        expect(b.sample(1000 + 9 * 50, out)).toBe(true);
        expect(out.x).toBeGreaterThan(5); expect(out.x).toBeLessThan(9);
        expect(new InterpBuffer().sample(0, out)).toBe(false);
    });
    it('another game\'s fighter follows its states; a dead flag kills it there too', () => {
        const { S, tick } = makeSim({ mode: 'tdm', size: 1 }, { players: [player('a'), player('b')], me: 'a', sim: 'a' });
        S.start();
        const b = S.fighters.find((f) => f.id === 'b')!;
        for (let k = 0; k < 8; k++) { tick(50); S.gotStates('b', k * 50, k * 50, [s(b.idx, { x: 10 + k, z: 5, fl: FL.ground, hp: 90 })]); }
        tick(300); S.step(1 / 60);
        expect(b.pos.x).toBeGreaterThan(12); expect(b.hp).toBe(90);
        tick(50); S.gotStates('b', 450, 450, [s(b.idx, { fl: FL.dead })]);
        tick(400); S.step(1 / 60);
        expect(b.dead).toBe(true);
        // states for it from someone else are ignored
        S.gotStates('c', 999, 999, [s(b.idx, { x: 500 })]);
    });
});

describe('sight, smoke and shots', () => {
    const { world } = worldFor('ridge');
    it('walls block sight; open floor doesn\'t', () => {
        const a = cellWorld(5, 5).setY(4), b = cellWorld(6, 5).setY(4);
        expect(losClear(world, a, b)).toBe(true);
        expect(losClear(world, cellWorld(0, 0).setY(4).add(new V(-20, 0, 0)), a)).toBe(false);
    });
    it('a smoke blocks sight but not bullets', () => {
        const a = new V(0, 4, 0), b = new V(40, 4, 0);
        const smoke = { id: 's', type: 'smoke', owner: null as any, p: new V(20, 4, 0), t: 0, dead: false, smoke: 8, grow: 1 } as Ent;
        expect(smokeBlocks([smoke], a, b)).toBe(true);
        expect(smokeBlocks([smoke], a, new V(0, 4, 40))).toBe(false);
        const empty = new World();
        expect(canSee(empty, [smoke], a, b)).toBe(false);
        expect(canSee(empty, [], a, b)).toBe(true);
    });
    it('a shot finds the head, the body or the wall first', () => {
        const { S } = makeSim({ mode: 'dm', dmN: 2, dmMap: 'ridge' });
        const me = S.me!, o = S.fighters[1]!;
        const p = cellWorld(5, 5); o.pos.copy(p); o.crouch = false;
        const eye = p.clone().add(new V(-20, 4.68, 0));
        const head = traceShot(S.world, S.fighters, S.ents, me, eye, new V(1, 0, 0), 600);
        expect(head.who).toBe(o); expect(head.part).toBe(0);
        const body = traceShot(S.world, S.fighters, S.ents, me, eye.clone().setY(3), new V(1, 0, 0), 600);
        expect(body.part).toBe(1);
        const miss = traceShot(S.world, S.fighters, S.ents, me, eye.clone().setY(9), new V(1, 0, 0), 600);
        expect(miss.who).toBeNull();
        // nobody shoots through a teammate's... they don't block: teammates are ignored
        o.team = me.team;
        expect(traceShot(S.world, S.fighters, S.ents, me, eye, new V(1, 0, 0), 600).who).toBeNull();
    });
});

describe('abilities', () => {
    it('casting spends a charge, tells everyone, and leaves its effect on every screen', () => {
        const { S, sent } = makeSim({ mode: 'tdm', size: 1 }, { players: [player('a', 'nyx'), player('b')], me: 'a', sim: 'a' });
        S.start();
        const me = S.me!; me.ab.E = 1;
        expect(castAbility(S, me, 'E', S.myEye(), new V(0, 0, -1))).toBe(true);
        expect(me.ab.E).toBe(0);
        expect(S.ents.some((e) => e.type === 'smoke')).toBe(true);
        const msg = sent.find((x) => (x.d as any).k === 'ab')!.d as any;
        expect(msg).toMatchObject({ i: me.idx, key: 'E' });
        // the other game builds the same smoke from the message
        const other = makeSim({ mode: 'tdm', size: 1 }, { players: [player('a', 'nyx'), player('b')], me: 'b', sim: 'a' }).S;
        other.start();
        other.gotStates('a', 0, 0, [S.stateOf(me)]);   // it knows where the caster is (states come 20 times a second)
        other.got('a', msg);
        const sm = other.ents.find((e) => e.type === 'smoke')!;
        expect(sm.p.distanceTo(S.ents.find((e) => e.type === 'smoke')!.p)).toBeLessThan(0.05);
        expect(castAbility(S, me, 'E', S.myEye(), new V(0, 0, -1))).toBe(false);
    });
    it('every agent\'s every ability casts', () => {
        for (const agent of ['jolt', 'nyx', 'mira', 'hawk', 'ember', 'grit']) {
            const { S } = makeSim({ mode: 'tdm', size: 3 }, { players: [player('me', agent)] });
            S.start();
            const me = S.me!;
            for (const k of ['C', 'Q', 'E', 'X'] as const) {
                me.ab.C = 2; me.ab.Q = 2; me.ab.E = 1; me.ult = 9; me.lockT = 0;
                expect(castAbility(S, me, k, S.myEye(), new V(0, -0.2, -1).normalize()), agent + ' ' + k).toBe(true);
            }
            run(S, 4);
        }
    });
    it('Mira\'s wall is something you can stand behind, and it can be shot down', () => {
        const { S } = makeSim({ mode: 'tdm', size: 3 }, { players: [player('me', 'mira')] });
        S.start();
        const me = S.me!; me.ab.C = 1;
        const n0 = S.world.solids.length;
        castAbility(S, me, 'C', S.myEye(), new V(0, -0.3, -1).normalize());
        const wall = S.ents.find((e) => e.type === 'wall')!;
        expect(S.world.solids.length).toBe(n0 + 1);
        S.removeEnt(wall);
        expect(S.world.solids.length).toBe(n0);
    });
});

describe('the bots', () => {
    it('strafe while they line up a shot, close in with shotguns, back off up close', () => {
        expect(fightMove({ dist: 30, close: false, sniper: false, pausing: false, strafe: 1, fx: 1, fz: 0 })).toMatchObject({ wz: 1, moving: true });
        expect(fightMove({ dist: 30, close: true, sniper: false, pausing: true, strafe: 1, fx: 1, fz: 0 })).toMatchObject({ wx: 1, moving: false });
        expect(fightMove({ dist: 8, close: false, sniper: false, pausing: true, strafe: 1, fx: 1, fz: 0 }).wx).toBe(-0.6);
        expect(fightMove({ dist: 40, close: false, sniper: true, pausing: false, strafe: 1, fx: 1, fz: 0 }).moving).toBe(false);
    });
    it('shoot only once they\'ve reacted, lined up and can see', () => {
        expect(shouldShoot(0.5, 0.42, true, false)).toBe(true);
        expect(shouldShoot(0.3, 0.42, true, false)).toBe(false);
        expect(shouldShoot(0.5, 0.42, false, false)).toBe(false);
        expect(shouldShoot(0.5, 0.42, true, true)).toBe(false);
    });
    it('hold the best gun that has ammo', () => {
        expect(bestSlot({ lo: { primary: 'reaper', secondary: 'pip' }, mag: { primary: 3, secondary: 0 }, res: { primary: 0, secondary: 0 } })).toBe('primary');
        expect(bestSlot({ lo: { primary: 'reaper', secondary: 'pip' }, mag: { primary: 0, secondary: 2 }, res: { primary: 0, secondary: 0 } })).toBe('secondary');
        expect(bestSlot({ lo: { primary: null, secondary: 'pip' }, mag: { primary: 0, secondary: 0 }, res: { primary: 0, secondary: 0 } })).toBe('melee');
    });
    it('bots left alone play: they walk, see each other and shoot until someone falls', () => {
        const { S } = makeSim({ mode: 'dm', dmN: 6, dmMap: 'sand', diff: 'hard' }, { seed: 3 });
        S.start();
        S.auto = true;
        const p0 = S.fighters.map((f) => f.pos.clone());
        let kills = 0;
        for (let i = 0; i < 60 * 40 && !kills; i++) { S.step(1 / 60); kills = S.fighters.reduce((s, f) => s + f.akills, 0); }
        expect(S.fighters.some((f, i) => f.pos.distanceTo(p0[i]!) > 10)).toBe(true);
        expect(kills).toBeGreaterThan(0);
    });
    it('attackers take the Core to a site and plant it', () => {
        const { S } = makeSim({ mode: 'std', size: 3, diff: 'normal' }, { seed: 5 });
        S.start();
        S.auto = true;
        // the defenders stay in their spawn: the attackers get to plant
        S.rd!.t = 0.01;
        let planted = false;
        for (let i = 0; i < 60 * 100 && !planted; i++) {
            for (const f of S.fighters) if (S.sideOf(f) === 'def') { f.lockT = 1; f.pos.set(0, 0, 400); }
            S.step(1 / 60);
            planted = S.core!.state === 'planted';
            if (S.rd!.phase === 'end') break;
        }
        expect(planted).toBe(true);
    });
});

describe('admin powers', () => {
    it('god mode keeps me from being hurt, one-hit kills drop an enemy in one hit', () => {
        const { S } = makeSim({ mode: 'tdm', size: 3 }); S.start();
        const me = S.me!, foe = enemiesOf(S, me)[0]!;
        me.ff = 0; foe.ff = 0;
        S.cheat.god = true;
        S.damage(me, 80, foe, 1, 'reaper');
        expect(me.hp).toBe(100);
        S.cheat.oneHit = true;
        S.damage(foe, 5, me, 2, 'pip');
        expect(foe.dead).toBe(true);
    });

    it('lists the powers over bots, rounds and the end only on the sim, and none when watching', () => {
        const { S } = makeSim({ mode: 'std', size: 3 }); S.start();
        const ids = (sim: boolean) => strikeCheats(S, sim).map((c) => c.id);
        expect(ids(false)).toContain('god');
        for (const id of ['winMatch', 'winRound', 'freeze', 'killBots', 'skip']) { expect(ids(true)).toContain(id); expect(ids(false)).not.toContain(id); }
        const god = strikeCheats(S, false).find((c) => c.id === 'god')!;
        expect(god.on?.()).toBe(false); god.act(); expect(god.on?.()).toBe(true);
        strikeCheats(S, true).find((c) => c.id === 'winMatch')!.act();
        expect(S.over).toBe(true);
        expect(S.winner).toBe(S.me!.team);
        expect(strikeCheats(makeSim({ mode: 'std', size: 3 }, { watching: true }).S, true)).toEqual([]);
    });
});
