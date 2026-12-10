import { describe, expect, it } from 'vitest';
import type { LobbyPlayer } from '../types';
import { ext, rayObb, wrapAng } from './geom';
import { decodeStates, emptyState, encodeStates, InterpBuffer, type NetState } from './netcode';
import { hpFor } from './props';
import {
    buildRoster, DMG, FOUND_STUN, fmtTime, HEAL, isSimMsg, makeEnt, MISS, parseMsg, pickSeekers, POST_T, PropRules, PTS, readCfg, readEntry,
    STUN_T, SURV_EVERY, type PEnt, type PropCfg, type SimMsg,
} from './rules';

const seq = (...v: number[]) => { let i = 0; return () => v[i++ % v.length]!; };
const player = (id: string, party: string | null = null): LobbyPlayer => ({ id, name: 'P ' + id, party } as LobbyPlayer);

function game(n: number, cfg: Partial<PropCfg> = {}, seekers: number[] = [0]) {
    const c: PropCfg = { ...readCfg({}), rounds: 2, hide: 10, hunt: 60, ...cfg };
    const ents: PEnt[] = Array.from({ length: n }, (_, i) => makeEnt(i, { id: 'p' + i, name: 'P' + i, bot: i > 0, user: 'p' + i, party: null, seek: seekers.includes(i) }));
    const sent: SimMsg[] = [];
    const hp = [100, 50, 140];
    const r: PropRules = new PropRules(c, ents, hp, (m) => { sent.push(m); r.apply(m, () => 0.5); });
    r.startRound(1, new Set(seekers));
    return { r, ents, sent, c };
}

describe('settings', () => {
    it('reads the host settings and falls back on junk', () => {
        expect(readCfg({})).toEqual({ rounds: 3, n: 8, hide: 30, hunt: 180, diff: 'normal', auto: 30, lock: true, found: 'seek', map: 'depot' });
        const c = readCfg({ rounds: 4, n: 10, hide: 45, hunt: 240, diff: 'hard', auto: 0, lock: false, found: 'spec', map: 'ship' });
        expect(c).toEqual({ rounds: 4, n: 10, hide: 45, hunt: 240, diff: 'hard', auto: 0, lock: false, found: 'spec', map: 'ship' });
        expect(readCfg({ map: 'random' }).map).toBe('random');
        expect(readCfg({ rounds: 99, n: 'x', hide: -1, hunt: 7, diff: 'insane', auto: 13, map: 'moon' })).toMatchObject({ rounds: 3, n: 8, hide: 30, hunt: 180, diff: 'normal', auto: 30, map: 'depot' });
    });
});

describe('roster and roles', () => {
    it('fills with bots to the player count, about a third seek', () => {
        const r = buildRoster({ cfg: { n: 6 }, players: [player('a')], seed: 7 });
        expect(r).toHaveLength(6);
        expect(r[0]).toMatchObject({ id: 'a', bot: false });
        expect(r.slice(1).every((e) => e.bot)).toBe(true);
        expect(new Set(r.map((e) => e.name)).size).toBe(6);
        expect(r.filter((e) => e.seek)).toHaveLength(2);
        // the same seed, the same roster
        expect(buildRoster({ cfg: { n: 6 }, players: [player('a')], seed: 7 })).toEqual(r);
    });
    it('never drops a player when there are more than the setting', () => {
        const ps = Array.from({ length: 5 }, (_, i) => player('h' + i));
        const r = buildRoster({ cfg: { n: 2 }, players: ps, seed: 1 });
        expect(r).toHaveLength(5);
        expect(r.every((e) => !e.bot)).toBe(true);
    });
    it('reads entries back from the network', () => {
        const e = readEntry({ id: 'x', name: 'Bob', bot: false, seek: 'yes', party: 5 } as never);
        expect(e).toMatchObject({ id: 'x', name: 'Bob', seek: false, party: null, user: 'Bob' });
    });
    it('picks those who sought least, and keeps parties together', () => {
        const list = [0, 1, 2, 3, 4, 5].map((i) => ({ seekN: i < 4 ? 1 : 0, party: null as string | null, gone: false }));
        expect([...pickSeekers(list, Math.random)].sort()).toEqual([4, 5]);
        const party = [0, 1, 2, 3, 4, 5].map((i) => ({ seekN: 0, party: i < 2 ? 'P' : null, gone: false }));
        for (let s = 0; s < 20; s++) {
            const got = pickSeekers(party, seq(Math.random(), Math.random(), Math.random(), Math.random(), Math.random(), Math.random(), Math.random()));
            expect(got.size).toBe(2);
            expect(got.has(0)).toBe(got.has(1));
        }
        // the gone don't seek
        const gone = [0, 1, 2].map((i) => ({ seekN: 0, party: null, gone: i !== 2 }));
        expect([...pickSeekers(gone, Math.random)]).toEqual([2]);
    });
});

describe('phases and the clock', () => {
    it('hide, then hunt, then the round ends when time runs out with hiders winning', () => {
        const { r, ents, sent } = game(4);
        expect(r.phase).toBe('hide');
        expect(r.t).toBe(10);
        expect(ents[0]!.role).toBe('seeker');
        expect(r.hTotal).toBe(3);
        r.tick(10); r.simStep(1 / 60, Math.random, false);
        expect(r.phase).toBe('hunt');
        expect(r.t).toBe(60);
        r.tick(SURV_EVERY); r.simStep(SURV_EVERY, Math.random, false);
        expect(ents[1]!.score).toBe(PTS.tick);
        r.tick(60); r.simStep(1 / 60, Math.random, false);
        expect(r.phase).toBe('post');
        expect(sent.at(-1)).toMatchObject({ k: 're', w: 'h', t: POST_T });
        expect(ents[1]!.score).toBe(PTS.tick + PTS.survive);
        expect(ents[1]!.surv).toBe(1);
        // the next round has new seekers (whoever sought least), then the game ends
        r.tick(POST_T); r.simStep(1 / 60, () => 0.3, false);
        expect(r.round).toBe(2);
        expect(r.phase).toBe('hide');
        expect(ents[0]!.role).toBe('hider');
        expect(ents.filter((e) => e.role === 'seeker')).toHaveLength(1);
        r.tick(10); r.simStep(0.01, Math.random, false); r.tick(60); r.simStep(0.01, Math.random, false); r.tick(POST_T); r.simStep(0.01, Math.random, false);
        expect(r.phase).toBe('over');
        expect(r.over?.rounds).toBe(2);
    });
    it('sends a sync twice a second online only', () => {
        const { r, sent } = game(3);
        const n = sent.length;
        r.simStep(0.1, Math.random, false); expect(sent.length).toBe(n);
        r.simStep(0.1, Math.random, true); expect(sent.at(-1)?.k).toBe('sy');
        r.simStep(0.1, Math.random, true); expect(sent.filter((m) => m.k === 'sy')).toHaveLength(1);
    });
    it('formats the timer', () => {
        expect(fmtTime(180)).toBe('3:00'); expect(fmtTime(59.2)).toBe('1:00'); expect(fmtTime(-3)).toBe('0:00'); expect(fmtTime(9)).toBe('0:09');
    });
});

describe('shots, damage and penalties', () => {
    const hunting = (cfg: Partial<PropCfg> = {}) => { const g = game(3, cfg); g.r.tick(10); g.r.simStep(0.01, Math.random, false); return g; };
    it('nothing counts while hiding', () => {
        const { r, ents } = game(3);
        r.shot(ents[0], 2, 1);
        expect(ents[1]!.hp).toBe(100);
    });
    it('a hit hurts the hider, heals the seeker and scores', () => {
        const { r, ents } = hunting();
        ents[0]!.hp = 90;
        r.shot(ents[0], 2, 1);
        expect(ents[1]!.hp).toBe(100 - DMG);
        expect(ents[0]!.hp).toBe(90 + HEAL);
        expect(ents[0]!.score).toBe(PTS.hit);
        // hiders can't shoot, and seekers aren't targets
        r.shot(ents[1], 2, 2); r.shot(ents[0], 2, 0);
        expect(ents[2]!.hp).toBe(100); expect(ents[0]!.hp).toBe(90 + HEAL);
    });
    it('a wrong hit costs health and stuns at zero, then comes back with half', () => {
        const { r, ents, sent } = hunting();
        r.shot(ents[0], 1, -1);
        expect(ents[0]!.hp).toBe(100 - MISS);
        ents[0]!.hp = MISS;
        r.shot(ents[0], 1, -1);
        expect(sent.at(-1)).toEqual({ k: 'stun', i: 0 });
        expect(ents[0]!.stunT).toBe(STUN_T);
        r.shot(ents[0], 2, 1);
        expect(ents[1]!.hp).toBe(100); // stunned seekers can't shoot
        r.tick(STUN_T - 0.01); r.simStep(0.02, Math.random, false);
        expect(ents[0]!.hp).toBe(50);
    });
    it('finding a hider makes them a seeker (or a spectator) and ends the round when none are left', () => {
        const { r, ents, sent } = hunting();
        ents[1]!.hp = DMG;
        r.shot(ents[0], 2, 1);
        expect(sent.find((m) => m.k === 'fd')).toEqual({ k: 'fd', t: 1, by: 0, v: 0 });
        expect(ents[1]).toMatchObject({ role: 'seeker', caught: true, hp: 100, stunT: FOUND_STUN });
        expect(ents[0]!.finds).toBe(1);
        expect(ents[0]!.score).toBe(PTS.hit + PTS.find);
        ents[2]!.hp = 1; ents[1]!.stunT = 0; // the found one is dizzy for a moment first
        r.shot(ents[1], 2, 2);
        expect(sent.at(-1)).toMatchObject({ k: 're', w: 's' });
        // the seeker who started it gets the seekers' win, the found one doesn't
        expect(ents[0]!.score).toBe(PTS.hit + PTS.find + PTS.seekWin);
        expect(ents[1]!.score).toBe(PTS.hit + PTS.find);
        const s = hunting({ found: 'spec' });
        s.ents[1]!.hp = 1; s.r.shot(s.ents[0], 2, 1);
        expect(s.ents[1]!.role).toBe('spec');
    });
    it('hiders win when every seeker leaves', () => {
        const { r, ents, sent } = hunting();
        r.left(ents[0]!); r.simStep(0.01, Math.random, false);
        expect(sent.at(-1)).toMatchObject({ k: 're', w: 'h' });
    });
    it('changing prop keeps the health proportion; taunts score in the hunt only', () => {
        const { r, ents } = hunting();
        ents[1]!.prop = 0; ents[1]!.hp = 50;
        r.propChanged(ents[1]!, 0, 2); ents[1]!.prop = 2;
        expect(ents[1]!.hp).toBe(70);
        expect(r.maxHp(ents[1]!)).toBe(140);
        r.taunted(ents[1], false); r.taunted(ents[1], true);
        expect(ents[1]!.score).toBe(PTS.taunt); expect(ents[1]!.taunts).toBe(1);
    });
});

describe('scoring and the winner', () => {
    it('ranks by score then finds; ties share the win', () => {
        const rows = [{ i: 0, name: 'a', sc: 10, fd: 0, sv: 0, ta: 0, gone: 0 as const }, { i: 1, name: 'b', sc: 30, fd: 1, sv: 0, ta: 0, gone: 0 as const }, { i: 2, name: 'c', sc: 30, fd: 2, sv: 0, ta: 0, gone: 0 as const }];
        expect(PropRules.ranked(rows).map((x) => x.i)).toEqual([2, 1, 0]);
        expect(PropRules.won(rows, 1)).toBe(true);
        expect(PropRules.won(rows, 0)).toBe(false);
    });
    it('prop health grows with size, within bounds', () => {
        expect(hpFor(1, 1, 1)).toBe(37);
        expect(hpFor(0.1, 0.1, 0.1)).toBe(25);
        expect(hpFor(100, 100, 100)).toBe(140);
    });
});

describe('the messages', () => {
    it('a screen that missed everything catches up from a sync', () => {
        const { r } = game(3);
        r.tick(10); r.simStep(0.01, Math.random, false);
        r.ents[1]!.hp = 40; r.ents[2]!.role = 'spec'; r.ents[2]!.caught = true;
        const s = r.sync();
        const fresh = game(3, {}, [0]).r;
        fresh.apply({ ...s, n: 2 });
        expect(fresh.phase).toBe('hunt');
        expect(fresh.round).toBe(2);
        expect(fresh.ents[1]!.hp).toBe(40);
        expect(fresh.ents[2]!.role).toBe('spec');
    });
    it('every message survives JSON and parsing; junk is refused', () => {
        const { r, sent } = game(3);
        r.tick(10); r.simStep(0.01, Math.random, true);
        r.ents[1]!.hp = 1; r.shot(r.ents[0], 2, 1); r.endGame();
        const all: unknown[] = [...sent, { k: 'sh', i: 0, f: [1, 2, 3], e: [4, 5, 6], r: 2, x: 1 }, { k: 'ta', i: 1, s: 3, a: 1 }, { k: 'sp', i: 1 }, { k: 'snap', sy: r.sync(), over: r.over }];
        for (const m of all) expect(parseMsg(JSON.parse(JSON.stringify(m)))).toEqual(m);
        expect(sent.every((m) => isSimMsg(m))).toBe(true);
        expect(parseMsg({ k: 'ta', i: 0, s: 99, a: 0 })).toEqual({ k: 'ta', i: 0, s: 4, a: 0 });
        for (const bad of [null, 5, [], { k: 'nope' }, { k: 'rs', n: 1, ro: 'q', t: 1, sc: [1] }, { k: 'sy', ph: 'party', t: 1, n: 1, ro: '' }, { k: 'sh', i: 0, f: [1, 2], e: [1, 2, 3], r: 1, x: 0 }, { k: 'over', rows: [{ i: 0 }], rounds: 1 }]) {
            expect(parseMsg(bad as never)).toBeNull();
        }
    });
    it('the binary state frame round-trips', () => {
        const a: NetState = { i: 3, x: 12.5, y: 1.25, z: -40.75, yaw: 2.5, prop: 7, pyaw: -1.2, locked: true, anim: 2, sp: 18.25, aim: -0.4 };
        const b: NetState = { ...emptyState(), i: 0, x: -80, z: 60 };
        const buf = encodeStates(123456, [a, b]);
        expect(buf.length).toBe(6 + 2 * 15);
        const d = decodeStates(buf)!;
        expect(d.t).toBe(123456);
        expect(d.list[0]!.i).toBe(3); expect(d.list[0]!.prop).toBe(7); expect(d.list[0]!.locked).toBe(true); expect(d.list[0]!.anim).toBe(2);
        expect(d.list[0]!.x).toBeCloseTo(12.5, 1); expect(d.list[0]!.z).toBeCloseTo(-40.75, 1); expect(d.list[0]!.yaw).toBeCloseTo(2.5, 3);
        expect(d.list[0]!.pyaw).toBeCloseTo(-1.2, 3); expect(d.list[0]!.sp).toBeCloseTo(18.25, 0); expect(d.list[0]!.aim).toBeCloseTo(-0.4, 2);
        expect(d.list[1]!.prop).toBe(-1); expect(d.list[1]!.locked).toBe(false);
        expect(decodeStates(new Uint8Array([1, 2, 3]))).toBeNull();
        expect(decodeStates(buf.slice(0, buf.length - 3))).toBeNull();
    });
    it('remote players are drawn between states and jump on teleports', () => {
        const ib = new InterpBuffer(), out = emptyState();
        for (let k = 0; k < 6; k++) ib.push('p', k * 50, 1000 + k * 50, { ...emptyState(), x: k });
        ib.sample(1000 + 250, out);
        expect(out.x).toBeGreaterThan(1); expect(out.x).toBeLessThan(5);
        ib.push('p', 300, 1300, { ...emptyState(), x: 100 }); ib.push('p', 350, 1350, { ...emptyState(), x: 100 });
        ib.sample(1350 + ib.delay - 25, out);
        expect([5, 100]).toContain(out.x);
    });
});

describe('geometry', () => {
    it('turned boxes and rays', () => {
        const [hx, hz] = ext({ w: 4, h: 1, d: 2 }, Math.PI / 2, 1);
        expect(hx).toBeCloseTo(1); expect(hz).toBeCloseTo(2);
        expect(rayObb({ x: -10, y: 0.5, z: 0 }, { x: 1, y: 0, z: 0 }, 0, 0, 0, 0, 2, 1, 1)).toBeCloseTo(8);
        expect(rayObb({ x: -10, y: 5, z: 0 }, { x: 1, y: 0, z: 0 }, 0, 0, 0, 0, 2, 1, 1)).toBe(-1);
        expect(wrapAng(3 * Math.PI)).toBeCloseTo(Math.PI);
    });
});
