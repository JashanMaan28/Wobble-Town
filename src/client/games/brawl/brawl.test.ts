import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { Json } from '../../../shared/protocol';
import type { AvatarConfig } from '../../engine/avatar';
import { randomAvatar } from '../../engine/avatar/items';
import type { LobbyPlayer, RosterEntry } from '../types';
import { NullFx } from './fx';
import { CHAMP_ORDER, type ChampId } from './info';
import type { Fighter } from './model';
import { decodeState, emptyState, encodeState, FL, InterpBuffer, isState, type NetState } from './netcode';
import { brawlSlots, buildRoster, champOf, damageOf, decideEnd, hitStun, knockback, launch, modeOf, normCfg, STOCKS, teamSplit } from './rules';
import { brawlCheats } from './cheats';
import { Brawl, type SimHooks } from './sim';
import { edgeDist, platUnder, stageData, teamSpawn } from './stagedata';

const av = (name: string): AvatarConfig => randomAvatar(name, () => 0.5);
const player = (id: string, champ: ChampId = 'blaze', party: string | null = null): LobbyPlayer => ({ id, name: 'P ' + id, pick: { champ }, party, av: av(id) });

interface Sent { d: Json; to?: string }
function makeSim(roster: RosterEntry[], o: { me?: string; sim?: string | null; watching?: boolean; isSim?: boolean; mode?: 'solo' | '2v2' | '3v3'; stage?: 'temple' | 'twin' | 'roof' } = {}) {
    const sent: Sent[] = [], msgs: string[] = [];
    let now = 0;
    const hooks: SimHooks = {
        fx: new NullFx(), snd: () => {}, msg: (t) => { msgs.push(t); }, feed: () => {}, hurt: () => {},
        send: o.sim === undefined || o.sim === null ? null : (d, to) => { sent.push({ d, to }); },
        isSim: () => o.isSim ?? true, now: () => now,
    };
    const S = stageData(o.stage ?? 'temple', 'small');
    const B = new Brawl({ roster, mode: o.mode ?? 'solo', stage: S, me: o.me ?? roster[0].id, watching: !!o.watching, sim: o.sim ?? null, order: S.spawns }, hooks);
    return { B, sent, msgs, tick: (ms: number) => { now += ms; } };
}

/** run the sim; `until` stops early */
function run(B: Brawl, secs: number, until?: () => boolean): number {
    const n = Math.round(secs * 60);
    for (let i = 0; i < n; i++) { B.step(1 / 60); if (until?.()) return (i + 1) / 60; }
    return secs;
}

const fight = (B: Brawl) => { B.phase = 'fight'; B.cd = 0; };

describe('settings', () => {
    it('cleans anything into valid settings with the old defaults', () => {
        expect(normCfg({})).toEqual({ mode: 'solo', count: 4, stage: 'temple', size: 'small', diff: 'normal' });
        expect(normCfg({ mode: '3v3', count: 5, stage: 'roof', size: 'big', diff: 'hard' })).toEqual({ mode: '3v3', count: 4, stage: 'roof', size: 'big', diff: 'hard' });
        expect(normCfg({ mode: 'x', count: 6, stage: 'moon' }).count).toBe(6);
        expect(modeOf(normCfg({ mode: '2v2' }), 6)).toBe('3v3');
        expect(modeOf(normCfg({ mode: '2v2' }), 4)).toBe('2v2');
    });
});

describe('damage and knockback', () => {
    it('stone skin takes 40% off the damage and 75% off the knockback', () => {
        expect(damageOf(10, false)).toBe(10);
        expect(damageOf(10, true)).toBeCloseTo(6);
        expect(knockback({ dmg: 5, kb: 20, g: 0.5 }, 100, 1, true)).toBeCloseTo(knockback({ dmg: 5, kb: 20, g: 0.5 }, 100, 1, false) * 0.25);
    });

    it('launches farther the more damage you have, and less if you are heavy', () => {
        const s = { dmg: 8, kb: 14, g: 0.3 };
        expect(knockback(s, 0, 1, false)).toBeCloseTo(14);
        expect(knockback(s, 100, 1, false)).toBeCloseTo(44);
        expect(knockback(s, 100, 1.32, false)).toBeLessThan(knockback(s, 100, 0.88, false));
    });

    it('stuns longer for harder hits (clamped), never through stone skin', () => {
        expect(hitStun(0, undefined, false)).toBeCloseTo(0.2);
        expect(hitStun(1000, undefined, false)).toBeCloseTo(1.3);
        expect(hitStun(50, 0.5, false)).toBe(0.5);
        expect(hitStun(50, undefined, true)).toBe(0);
    });

    it('a launch goes along the direction, tilted up; weak hits do nothing; hard hits lift you off the floor', () => {
        expect(launch(1, 0, 0.4)).toBeNull();
        const v = launch(1, 0, 40, 0.45)!;
        expect(v.x).toBeCloseTo(40 * Math.cos(0.45)); expect(v.y).toBeCloseTo(40 * Math.sin(0.45)); expect(v.z).toBeCloseTo(0);
        expect(launch(0, 1, 20, 0.1, true)!.y).toBe(9);
    });

    it('a hit in the fight adds damage %, launches the target and fills the ultimate meters', () => {
        const roster = buildRoster({ cfg: { count: 2 }, players: [player('me')], seed: 1 });
        const { B } = makeSim(roster);
        fight(B);
        const [a, t] = B.fighters;
        t.pos.set(0, 0, 0); a.pos.set(-3, 0, 0);
        expect(B.applyHit(a, t, { dmg: 10, kb: 30, g: 0.2 }, a.pos.clone())).toBe(true);
        expect(t.pct).toBe(10); expect(a.dealt).toBe(10);
        expect(a.ult).toBe(10); expect(t.ult).toBe(5);
        expect(t.vel.x).toBeGreaterThan(0);
        expect(t.lastHit).toBe(a);
        // invulnerable (just respawned) or blocking toward the hit
        t.inv = 1; expect(B.hit(a, t, { dmg: 10 }, a.pos.clone())).toBe(false); t.inv = 0;
        t.block = true; t.yaw = -Math.PI / 2; const en = t.en, pct = t.pct;
        expect(B.hit(a, t, { dmg: 10, kb: 30 }, a.pos.clone())).toBe(true);
        expect(t.pct).toBeCloseTo(pct + 1.5); expect(t.en).toBeCloseTo(en - 26);
    });

    it('no hits before the fight starts', () => {
        const { B } = makeSim(buildRoster({ cfg: { count: 2 }, players: [player('me')], seed: 1 }));
        const [a, t] = B.fighters;
        expect(B.hit(a, t, { dmg: 10 }, a.pos.clone())).toBe(false);
    });
});

describe('lives and the end', () => {
    it('falling past the blast zone costs a life, then you come back', () => {
        const { B } = makeSim(buildRoster({ cfg: { count: 2 }, players: [player('me')], seed: 3 }));
        fight(B);
        B.auto = true;
        const f = B.fighters[0];
        f.pos.set(0, -80, 0);
        B.step(1 / 60);
        expect(f.dead).toBe(true); expect(f.stocks).toBe(STOCKS - 1); expect(f.falls).toBe(1);
        run(B, 2.5);
        expect(f.dead).toBe(false); expect(f.pct).toBe(0);
    });

    it('a KO counts for whoever hit you in the last 8 seconds', () => {
        const { B } = makeSim(buildRoster({ cfg: { count: 2 }, players: [player('me')], seed: 3 }));
        fight(B);
        const [a, t] = B.fighters;
        B.hit(a, t, { dmg: 5 }, a.pos.clone());
        B.ko(t);
        expect(a.kos).toBe(1);
        t.dead = false; t.lastHitT = B.t - 9;
        B.ko(t);
        expect(a.kos).toBe(1);
    });

    it('losing the last life puts you out; the last one standing wins', () => {
        const { B, msgs } = makeSim(buildRoster({ cfg: { count: 3 }, players: [player('me')], seed: 4 }));
        fight(B);
        const [a, b, c] = B.fighters;
        b.stocks = 1; B.ko(b);
        expect(b.out).toBe(true); expect(B.phase).toBe('fight');
        c.stocks = 1; B.ko(c);
        expect(B.phase).toBe('over'); expect(B.winner).toBe(a);
        expect(msgs).toContain('GAME!');
    });

    it('decides teams by who is still in', () => {
        expect(decideEnd([{ idx: 0, team: 0, out: false }, { idx: 1, team: 1, out: false }], false)).toBeNull();
        expect(decideEnd([{ idx: 0, team: 0, out: false }, { idx: 1, team: 1, out: true }, { idx: 2, team: 0, out: true }], false)).toEqual({ winner: 0, team: 0 });
        expect(decideEnd([{ idx: 0, team: 0, out: true }, { idx: 1, team: 0, out: true }], true)).toEqual({ winner: -1, team: -1 });
    });

    it('online, only the sim ends the match', () => {
        const roster = buildRoster({ cfg: { count: 2 }, players: [player('a'), player('b')], seed: 2 });
        const { B } = makeSim(roster, { me: 'b', sim: 'a', isSim: false });
        fight(B);
        B.fighters[0].stocks = 1; B.ko(B.fighters[0], { by: 1, st: 0 });
        expect(B.phase).toBe('fight');
        B.got('b', { k: 'end', w: 1, wt: 1 }, 'a');       // not from the sim: ignored
        expect(B.phase).toBe('fight');
        B.got('a', { k: 'end', w: 1, wt: 1 }, 'a');
        expect(B.phase).toBe('over'); expect(B.winner).toBe(B.fighters[1]);
    });
});

describe('bots', () => {
    it('fight each other: damage is dealt and someone gets knocked out', () => {
        const { B } = makeSim(buildRoster({ cfg: { count: 4, diff: 'hard' }, players: [player('me')], seed: 9 }));
        B.auto = true;
        run(B, 3.5);
        expect(B.phase).toBe('fight');
        run(B, 60, () => B.fighters.some((f) => f.falls > 0));
        expect(B.fighters.reduce((s, f) => s + f.dealt, 0)).toBeGreaterThan(50);
        expect(B.fighters.some((f) => f.falls > 0)).toBe(true);
    });

    it('a match of bots ends', () => {
        const { B } = makeSim(buildRoster({ cfg: { count: 2, diff: 'hard', stage: 'twin' }, players: [player('me')], seed: 5 }), { stage: 'twin' });
        B.auto = true;
        run(B, 600, () => B.phase === 'over');
        expect(B.phase).toBe('over');
        expect(B.winner).not.toBeNull();
    });

    it('every champion can use every power and the ultimate', () => {
        for (const champ of CHAMP_ORDER) {
            const { B } = makeSim(buildRoster({ cfg: { count: 2 }, players: [player('me', champ)], seed: 1 }));
            fight(B);
            const me = B.me!, foe = B.fighters[1];
            foe.pos.set(me.pos.x + Math.sin(me.yaw) * 6, 0, me.pos.z + Math.cos(me.yaw) * 6);
            for (let i = 0; i < 4; i++) {
                me.cds[i] = 0; me.act = null; me.stun = 0;
                B.use(me, i, B.aimAt(me, foe));
                expect(me.cds[i], `${champ} power ${i}`).toBeGreaterThan(0);
                run(B, 1.5);
            }
            me.ult = 100; me.act = null; me.stun = 0; me.dead = false;
            B.ultimate(me, B.aimAt(me, foe));
            expect(me.ult, `${champ} ultimate`).toBe(0);
            run(B, 4);
        }
    });
});

describe('who plays', () => {
    it('free for all: humans first, bots fill to the count with champions nobody picked', () => {
        const r = buildRoster({ cfg: { mode: 'solo', count: 4 }, players: [player('a', 'volt'), player('b', 'titan')], seed: 7 });
        expect(r.length).toBe(4);
        expect(r.map((e) => e.team)).toEqual([0, 1, 2, 3]);
        expect(r.slice(0, 2).map((e) => e.id)).toEqual(['a', 'b']);
        expect(r.slice(2).every((e) => e.bot && e.id.startsWith('bot'))).toBe(true);
        const botChamps = r.slice(2).map((e) => champOf(e));
        expect(botChamps).not.toContain('volt'); expect(botChamps).not.toContain('titan');
        expect(new Set(r.map((e) => e.name)).size).toBe(4);
        for (const e of r.slice(2)) { expect(typeof e.skill).toBe('number'); expect(Number(e.skill)).toBeGreaterThanOrEqual(0.55); expect(Number(e.skill)).toBeLessThanOrEqual(0.72); }
    });

    it('is the same for everyone with the same seed', () => {
        const a = buildRoster({ cfg: { count: 6 }, players: [player('a')], seed: 99 });
        const b = buildRoster({ cfg: { count: 6 }, players: [player('a')], seed: 99 });
        expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    });

    it('free for all grows to fit everyone, at most 6 people', () => {
        const ps = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => player(id));
        const r = buildRoster({ cfg: { count: 2 }, players: ps.slice(0, 3), seed: 1 });
        expect(r.length).toBe(3);
        const r7 = buildRoster({ cfg: { count: 2 }, players: ps, seed: 1 });
        expect(r7.length).toBe(6); expect(r7.every((e) => !e.bot)).toBe(true);
    });

    it('2v2 alternates teams; five or more people make it 3v3', () => {
        const r = buildRoster({ cfg: { mode: '2v2' }, players: [player('a')], seed: 1 });
        expect(r.map((e) => e.team)).toEqual([0, 1, 0, 1]);
        const r5 = buildRoster({ cfg: { mode: '2v2' }, players: ['a', 'b', 'c', 'd', 'e'].map((id) => player(id)), seed: 1 });
        expect(r5.map((e) => e.team)).toEqual([0, 1, 0, 1, 0, 1]);
        expect(r5.filter((e) => e.bot).length).toBe(1);
    });

    it('keeps a party on one team', () => {
        const ps = [player('a'), player('b', 'frost', 'P1'), player('c'), player('d', 'gale', 'P1')];
        const r = buildRoster({ cfg: { mode: '2v2' }, players: ps, seed: 3 });
        const team = (id: string) => r.find((e) => e.id === id)!.team;
        expect(team('b')).toBe(team('d'));
        expect(team('a')).toBe(team('c'));
        expect(team('a')).not.toBe(team('b'));
        const r3 = buildRoster({ cfg: { mode: '3v3' }, players: [player('x', 'blaze', 'Q'), player('y', 'blaze', 'Q'), player('z', 'blaze', 'Q'), player('w')], seed: 3 });
        const t3 = (id: string) => r3.find((e) => e.id === id)!.team;
        expect(t3('x')).toBe(t3('y')); expect(t3('y')).toBe(t3('z')); expect(t3('w')).not.toBe(t3('x'));
    });

    it('splits teams with at most `per` a side, parties together when they fit', () => {
        const s = teamSplit(['a', 'b', 'c', 'd', 'e', 'f'], { a: 'p', b: 'p', c: 'p', d: 'p' }, 3);
        const n0 = Object.values(s).filter((t) => t === 0).length;
        expect(n0).toBe(3);
        expect(brawlSlots(['a', 'b'], {}, [0, 1, 2, 3], false)).toEqual(['a', 'b', null, null]);
        const sl = brawlSlots(['a', 'b'], { a: 'p', b: 'p' }, [0, 1, 0, 1], true);
        expect(sl[0]).toBe('a'); expect(sl[2]).toBe('b');
    });
});

describe('stages', () => {
    it('every stage has ground under its spawns, and the big size is bigger', () => {
        for (const id of ['temple', 'twin', 'roof'] as const) {
            const S = stageData(id, 'small'), L = stageData(id, 'big');
            for (const [x, z] of S.spawns) expect(platUnder(S, x, 5, z), `${id} spawn ${x},${z}`).not.toBeNull();
            for (const t of [0, 1]) for (let k = 0; k < 3; k++) { const [x, z] = teamSpawn(S, t, k); expect(platUnder(S, x, 5, z), `${id} team ${t} #${k}`).not.toBeNull(); }
            expect(L.R).toBeCloseTo(S.R * 1.55);
            const [sx, sz] = S.spawns[0], P = platUnder(S, sx, 5, sz)!; expect(edgeDist(P, sx, sz)).toBeGreaterThan(0);
        }
    });
});

describe('state frames', () => {
    const st = (o: Partial<NetState> = {}): NetState => ({ ...emptyState(), i: 3, x: -123.45, y: 17.5, z: 88.8, vx: -40.2, vy: 30.1, vz: 12.3, yaw: 2.9, pct: 145.6, stocks: 2, fl: FL.block | FL.ground | FL.sprint, ult: 77, en: 42.5, dealt: 233, ...o });

    it('round-trips fighter states closely enough to draw, in 24 bytes each', () => {
        const a = st(), b = st({ i: 5, yaw: -3.1, fl: FL.dead | FL.out, stocks: 0 });
        const buf = encodeState(123456.7, [a, b]);
        expect(isState(buf)).toBe(true);
        expect(buf.length).toBe(6 + 2 * 24);
        const out = decodeState(buf)!;
        expect(out.t).toBeCloseTo(123456.7, -1);
        const [x, y] = out.list;
        expect(x.i).toBe(3);
        for (const k of ['x', 'y', 'z'] as const) expect(Math.abs(x[k] - a[k])).toBeLessThan(1 / 64);
        for (const k of ['vx', 'vy', 'vz'] as const) expect(Math.abs(x[k] - a[k])).toBeLessThan(1 / 16);
        expect(Math.abs(x.yaw - a.yaw)).toBeLessThan(0.001);
        expect(Math.round(x.pct)).toBe(Math.round(a.pct)); expect(x.stocks).toBe(2); expect(x.fl).toBe(a.fl);
        expect(Math.round(x.ult)).toBe(77); expect(Math.round(x.en)).toBe(Math.round(42.5)); expect(Math.round(x.dealt)).toBe(233);
        expect(y.i).toBe(5); expect(y.fl).toBe(FL.dead | FL.out); expect(y.stocks).toBe(0);
    });

    it('turns away junk', () => {
        expect(decodeState(new Uint8Array([1, 2, 3]))).toBeNull();
        expect(decodeState(new Uint8Array([0xb7, 0, 0, 0, 0, 3, 1, 2]))).toBeNull();
        expect(isState(new Uint8Array([9, 0, 0, 0, 0, 0]))).toBe(false);
    });

    it('only takes a fighter state from the game that runs it', () => {
        const roster = buildRoster({ cfg: { count: 3 }, players: [player('a'), player('b')], seed: 2 });
        const { B } = makeSim(roster, { me: 'a', sim: 'a' });
        const fb = B.fighters.find((f) => f.id === 'b')!, bot = B.fighters.find((f) => !f.human)!;
        expect(fb.local).toBe(false); expect(bot.local).toBe(true);
        B.gotStates('c', 0, 0, [st({ i: fb.idx })]);
        expect(fb.nbuf.size).toBe(0);
        B.gotStates('b', 0, 0, [st({ i: fb.idx }), st({ i: bot.idx })]);
        expect(fb.nbuf.size).toBe(1); expect(bot.nbuf.size).toBe(0);
    });
});

describe('remote interpolation', () => {
    const at = (x: number): NetState => ({ ...emptyState(), x, vx: 30 });

    it('draws between the two states around the render time', () => {
        const b = new InterpBuffer(), out = emptyState();
        for (let k = 0; k < 10; k++) b.push('p', k * 33, 1000 + k * 33, at(k));       // 30 Hz, steady link
        const d = b.delay;
        expect(d).toBeGreaterThan(60); expect(d).toBeLessThan(100);
        expect(b.sample(1000 + 9 * 33, out)).toBe(true);
        // render time = newest - delay
        const want = (9 * 33 - d) / 33;
        expect(out.x).toBeCloseTo(want, 1);
    });

    it('copes with a relay link thinned to 10 Hz: a longer delay and still smooth', () => {
        const b = new InterpBuffer(), out = emptyState();
        for (let k = 0; k < 30; k++) b.push('p', k * 100, 5000 + k * 100 + (k % 3) * 15, at(k * 3));   // 10 Hz, jittery
        expect(b.delay).toBeGreaterThan(150);
        let last = -Infinity;
        for (let now = 5000 + 2000; now < 5000 + 2900; now += 16) {
            b.sample(now, out);
            expect(out.x).toBeGreaterThanOrEqual(last - 1e-6);
            if (last > -Infinity) expect(out.x - last).toBeLessThan(1.5);   // no jumps between frames
            last = out.x;
        }
    });

    it('extrapolates a little when states stop, then holds', () => {
        const b = new InterpBuffer(), out = emptyState();
        for (let k = 0; k < 10; k++) b.push('p', k * 33, k * 33, at(k));
        b.sample(9 * 33 + 5000, out);
        expect(out.x).toBeCloseTo(9 + 30 * 0.15, 3);
    });

    it('snaps instead of sliding across the stage after a respawn', () => {
        const b = new InterpBuffer(), out = emptyState();
        b.push('p', 0, 0, at(0)); b.push('p', 33, 33, at(0)); b.push('p', 66, 66, at(40)); b.push('p', 99, 99, at(40));
        b.sample(66 + b.delay - 10, out);
        expect([0, 40]).toContain(out.x);
    });

    it('ignores old and duplicate states', () => {
        const b = new InterpBuffer();
        b.push('p', 100, 100, at(1)); b.push('p', 100, 100, at(2)); b.push('p', 50, 50, at(3));
        expect(b.size).toBe(1);
    });

    it('a remote fighter in the sim follows its buffer', () => {
        const roster = buildRoster({ cfg: { count: 2 }, players: [player('a'), player('b')], seed: 2 });
        const { B, tick } = makeSim(roster, { me: 'a', sim: 'a' });
        fight(B);
        const fb = B.fighters[1] as Fighter;
        for (let k = 0; k < 10; k++) B.gotStates('b', k * 33, k * 33, [{ ...emptyState(), i: 1, x: k, y: 0, z: 5, pct: 50, stocks: 2, fl: FL.ground }]);
        tick(9 * 33);
        B.step(1 / 60);
        expect(fb.pos.z).toBeCloseTo(5); expect(fb.pos.x).toBeGreaterThan(5); expect(fb.pos.x).toBeLessThan(9.1);
        expect(fb.pct).toBe(50); expect(fb.stocks).toBe(2); expect(fb.ground).toBe(true);
    });
});

describe('hits across the network', () => {
    it('a hit on someone else\'s fighter is sent to its owner, who applies it', () => {
        const roster = buildRoster({ cfg: { count: 2 }, players: [player('a'), player('b')], seed: 2 });
        const A = makeSim(roster, { me: 'a', sim: 'a' }), Bb = makeSim(roster, { me: 'b', sim: 'a', isSim: false });
        fight(A.B); fight(Bb.B);
        const [fa, fb] = A.B.fighters;
        fb.pos.set(4, 0, 0); fa.pos.set(0, 0, 0);
        expect(A.B.applyHit(fa, fb, { dmg: 12, kb: 25, g: 0.3 }, fa.pos.clone())).toBe(true);
        expect(fb.pct).toBe(0);                                 // not ours: we don't change it
        const m = A.sent.find((s) => (s.d as Record<string, Json>).k === 'hit')!;
        expect(m.to).toBe('b');
        // b's game applies it to its own fighter
        const mine = Bb.B.fighters[1];
        mine.pos.set(4, 0, 0);
        Bb.B.got('a', m.d as Record<string, Json>, 'a');
        expect(mine.pct).toBe(12);
        expect(mine.vel.length()).toBeGreaterThan(0);
        expect(new THREE.Vector3(mine.vel.x, 0, mine.vel.z).normalize().x).toBeCloseTo(1, 1);
        // a stranger can't hit b's fighter for someone else
        Bb.B.got('c', { k: 'ko', i: 0, by: 1, st: 0 }, 'a');
        expect(Bb.B.fighters[0].dead).toBe(false);
    });

    it('when the sim leaves, the new sim takes the bots over', () => {
        const roster = buildRoster({ cfg: { count: 3 }, players: [player('a'), player('b')], seed: 2 });
        const { B } = makeSim(roster, { me: 'b', sim: 'a', isSim: false });
        const bot = B.fighters.find((f) => !f.human)!, fa = B.fighters.find((f) => f.id === 'a')!;
        expect(bot.local).toBe(false);
        B.playerLeft('a');
        B.simChanged('b', true, false);
        expect(bot.local).toBe(true); expect(bot.owner).toBe('b');
        expect(fa.out).toBe(true);             // the leaver is out of the match (as in the old game)
    });
});

describe('admin powers', () => {
    it('god mode: hits miss me, and falling off costs no life', () => {
        const { B } = makeSim(buildRoster({ cfg: { count: 2 }, players: [player('me')], seed: 1 })); fight(B);
        const me = B.me!, foe = B.fighters.find((f) => f !== me)!;
        me.inv = 0; B.cheat.god = true;
        expect(B.hit(foe, me, { dmg: 20, kb: 40 }, foe.pos)).toBe(false);
        expect(me.pct).toBe(0);
        me.pos.y = -100; B.step(1 / 60);
        expect(me.stocks).toBe(STOCKS);
        expect(me.dead).toBe(false);
    });

    it('mega hits launch hard; winning ends the match; bot powers only on the sim', () => {
        const { B } = makeSim(buildRoster({ cfg: { count: 2 }, players: [player('me')], seed: 1 })); fight(B);
        const me = B.me!, foe = B.fighters.find((f) => f !== me)!;
        foe.inv = 0; B.cheat.mega = true;
        B.applyHit(me, foe, { dmg: 3, kb: 4, g: 0.02 }, me.pos);
        expect(foe.vel.length()).toBeGreaterThan(40);
        const ids = (sim: boolean) => brawlCheats(B, sim).map((c) => c.id);
        for (const id of ['win', 'freeze', 'koBots']) { expect(ids(true)).toContain(id); expect(ids(false)).not.toContain(id); }
        brawlCheats(B, true).find((c) => c.id === 'win')!.act();
        expect(B.phase).toBe('over');
        expect(B.winner).toBe(me);
    });
});
