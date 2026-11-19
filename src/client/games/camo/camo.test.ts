import { describe, expect, it } from 'vitest';
import type { Json } from '../../../shared/protocol';
import { randomAvatar } from '../../engine/avatar/items';
import type { LobbyPlayer } from '../types';
import { ColorBoxes } from './boxes';
import { hexHsv, hsvHex, isHex } from './colors';
import { ACC, INTRO_T, NC, REVEAL_T, SCORE } from './constants';
import { decodeStates, encodeStates, InterpBuffer, emptyState, type NetState } from './netcode';
import { applyChanges, decodePaint, diffPaint, encodePaint, newCopy, takeChanges, takeFull, white } from './paint';
import { buildRoster, fmt, newPlayer, pickedBody, readCfg, readPhaseMsg, Rules, seekOrder, seekersFor, seekersPer, type CamoCfg, type Player } from './rules';

const lp = (id: string, body?: string): LobbyPlayer => ({ id, name: 'P ' + id, pick: body ? { body } : {}, party: null, av: randomAvatar(id, () => 0.5) });
const cfg = (o: Partial<CamoCfg> = {}): CamoCfg => ({ ...readCfg({}), ...o });
const players = (bots: boolean[]): Player[] => bots.map((b, i) => newPlayer(i, { id: b ? '' : 'h' + i, name: 'N' + i, bot: b }));

describe('settings and roster', () => {
    it('reads the settings, replacing odd values with defaults', () => {
        expect(readCfg({})).toEqual({ players: 6, rounds: 3, hide: 75, hunt: 150, seekers: 0, found: 'seek', diff: 'normal' });
        expect(readCfg({ players: 10, rounds: 0, hide: 45, hunt: 210, seekers: 2, found: 'spec', diff: 'hard' })).toEqual({ players: 10, rounds: 0, hide: 45, hunt: 210, seekers: 2, found: 'spec', diff: 'hard' });
        expect(readCfg({ players: 7, rounds: 9, hide: 'x', found: 'nope', diff: 3 } as Record<string, Json>).players).toBe(6);
    });
    it('puts the people first, then bots up to the player count', () => {
        const r = buildRoster({ cfg: { players: 6 }, players: [lp('a', 'tiny'), lp('b')], seed: 5 });
        expect(r.length).toBe(6);
        expect(r.slice(0, 2).map((e) => e.id)).toEqual(['a', 'b']);
        expect(r.slice(2).every((e) => e.bot && e.av)).toBe(true);
        expect(new Set(r.map((e) => e.name)).size).toBe(6);
        expect(pickedBody(r[0]!)).toBe('tiny');
        expect(pickedBody(r[1]!)).toBe('small');
        // the same seed gives the same bots
        expect(buildRoster({ cfg: { players: 6 }, players: [lp('a')], seed: 5 }).map((e) => e.name)).toEqual(buildRoster({ cfg: { players: 6 }, players: [lp('a')], seed: 5 }).map((e) => e.name));
    });
    it('never has fewer spots than people, and at most 12', () => {
        const many = Array.from({ length: 14 }, (_, i) => lp('p' + i));
        expect(buildRoster({ cfg: { players: 4 }, players: many.slice(0, 7), seed: 1 }).length).toBe(7);
        expect(buildRoster({ cfg: { players: 10 }, players: many, seed: 1 }).length).toBe(12);
    });
});

describe('who seeks', () => {
    it('picks 2 seekers with 7 or more, else 1, never everyone', () => {
        expect(seekersPer(6, 0)).toBe(1);
        expect(seekersPer(7, 0)).toBe(2);
        expect(seekersPer(4, 2)).toBe(2);
        expect(seekersPer(2, 2)).toBe(1);
    });
    it('goes first bot, then people, then the other bots', () => {
        expect(seekOrder([false, false, true, true, true])).toEqual([2, 0, 1, 3, 4]);
        expect(seekOrder([false, false])).toEqual([0, 1]);
        expect(seekersFor(0, [2, 0, 1], 1)).toEqual([2]);
        expect(seekersFor(1, [2, 0, 1], 2)).toEqual([1, 2]);
    });
    it('"everyone seeks" plays one round per seeker group', () => {
        expect(new Rules(players([false, true, true, true, true, true]), cfg({ rounds: 0 })).rounds).toBe(6);
        expect(new Rules(players(Array(8).fill(true)), cfg({ rounds: 0 })).rounds).toBe(4);
        expect(new Rules(players(Array(8).fill(true)), cfg({ rounds: 2 })).rounds).toBe(2);
    });
});

/** a sim's rules ticked in steps */
function run(r: Rules, secs: number, sim = true): void { for (let t = 0; t < secs; t += 0.1) r.tick(0.1, sim); }

describe('phases and the clock', () => {
    it('goes intro, hide, hunt, reveal, then the next round, then over', () => {
        const seen: string[] = [], rounds: number[] = [];
        const r = new Rules(players([false, true, true, true]), cfg({ rounds: 2, hide: 45, hunt: 120 }), { phase: (p) => seen.push(p), round: (n) => rounds.push(n) });
        r.start();
        expect(r.phase).toBe('intro'); expect(r.t).toBe(INTRO_T); expect(r.sk).toEqual([1]);
        expect(r.players[1]!.role).toBe('seeker'); expect(r.players[0]!.role).toBe('hider');
        run(r, INTRO_T + 0.05); expect(r.phase).toBe('hide'); expect(r.t).toBeCloseTo(45, 0);
        run(r, 45); expect(r.phase).toBe('hunt');
        run(r, 120); expect(r.phase).toBe('reveal');
        run(r, REVEAL_T); expect(r.phase).toBe('intro'); expect(r.round).toBe(1); expect(r.sk).toEqual([0]);
        expect(r.players[0]!.role).toBe('seeker');
        run(r, INTRO_T + 45 + 120 + REVEAL_T + 1);
        expect(r.phase).toBe('over');
        expect(seen).toEqual(['intro', 'hide', 'hunt', 'reveal', 'intro', 'hide', 'hunt', 'reveal', 'over']);
        expect(rounds).toEqual([0, 1]);
    });
    it('a game that isn\'t the sim only runs the clock down', () => {
        const r = new Rules(players([false, true]), cfg());
        r.enterPhase('hide', 0, [1], 3);
        run(r, 5, false);
        expect(r.phase).toBe('hide'); expect(r.t).toBe(0);
    });
    it('ends the hunt early when every hider is found', () => {
        const r = new Rules(players([false, true, true]), cfg({ found: 'spec' }));
        r.start(); run(r, INTRO_T + 75 + 0.2);
        expect(r.phase).toBe('hunt');
        const sk = r.sk[0]!, hs = r.players.filter((p) => p.role === 'hider').map((p) => p.i);
        for (const h of hs) expect(r.find(h, sk)).toBe(true);
        r.tick(0.1, true);
        expect(r.phase).toBe('reveal');
    });
    it('formats the clock', () => { expect(fmt(65)).toBe('1:05'); expect(fmt(0.2)).toBe('0:01'); expect(fmt(-3)).toBe('0:00'); });
});

describe('finds, misses and scores', () => {
    const hunting = (o: Partial<CamoCfg> = {}) => { const r = new Rules(players([false, true, true, true]), cfg(o)); r.start(); run(r, INTRO_T + 75 + 0.2); return r; };
    it('a find scores 100, and the hider joins the seekers', () => {
        const r = hunting(), s = r.sk[0]!, h = r.players.find((p) => p.role === 'hider')!;
        const before = r.players[s]!.score;
        expect(r.find(h.i, s)).toBe(true);
        expect(r.players[s]!.score).toBe(before + SCORE.find);
        expect(r.players[s]!.finds).toBe(1);
        expect(h.found).toBe(true); expect(h.role).toBe('seeker'); expect(h.wasHider).toBe(true);
        // they can't be found twice, and a found hider finding someone gets 60
        expect(r.find(h.i, s)).toBe(false);
        const h2 = r.players.find((p) => p.role === 'hider' && !p.found)!;
        const b2 = h.score;
        expect(r.find(h2.i, h.i)).toBe(true);
        expect(h.score).toBe(b2 + SCORE.findFound);
    });
    it('found hiders watch with found = spec', () => {
        const r = hunting({ found: 'spec' }), s = r.sk[0]!, h = r.players.find((p) => p.role === 'hider')!;
        r.find(h.i, s);
        expect(h.role).toBe('hider'); expect(h.spect).toBe(true);
    });
    it('a find only counts in the hunt, by a seeker, on a hider', () => {
        const r = new Rules(players([false, true, true]), cfg()); r.start();
        const s = r.sk[0]!, h = r.players.find((p) => p.role === 'hider')!;
        expect(r.find(h.i, s)).toBe(false);          // intro
        run(r, INTRO_T + 75 + 0.2);
        const h2 = r.players.find((p) => p.role === 'hider' && p !== h)!;
        expect(r.find(h.i, h2.i)).toBe(false);       // a hider can't tag
        expect(r.find(s, s)).toBe(false);            // a seeker isn't a hider
        expect(r.find(99, s)).toBe(false);
    });
    it('a miss costs 10, never below 0', () => {
        const r = hunting(), s = r.sk[0]!;
        r.players[s]!.score = 15;
        r.miss(s); expect(r.players[s]!.score).toBe(5); expect(r.players[s]!.misses).toBe(1);
        r.miss(s); expect(r.players[s]!.score).toBe(0);
    });
    it('hiders get a point a second while hidden, and 75 for lasting the round', () => {
        const r = hunting({ hunt: 120 }), h = r.players.find((p) => p.role === 'hider')!;
        run(r, 10);
        expect(h.score).toBeCloseTo(10, 0); expect(h.hidT).toBeCloseTo(10, 0);
        run(r, 111);
        expect(r.phase).toBe('reveal');
        expect(h.score).toBeCloseTo(120 + SCORE.survive, 0);
    });
    it('ranks by score, then finds', () => {
        const r = new Rules(players([false, true, true]), cfg());
        r.players[0]!.score = 50; r.players[1]!.score = 80; r.players[2]!.score = 80; r.players[2]!.finds = 2;
        expect(r.ranked().map((p) => p.i)).toEqual([2, 1, 0]);
        expect(r.winner()!.i).toBe(2);
    });
    it('someone leaving ends the hunt when no seekers are left', () => {
        const r = hunting(); r.left(r.sk[0]!); r.tick(0.1, true);
        expect(r.phase).toBe('reveal');
    });
});

describe('phase messages', () => {
    it('carry the round to another game', () => {
        const a = new Rules(players([false, true, true, true]), cfg()); a.start(); run(a, INTRO_T + 75 + 0.2);
        const s = a.sk[0]!, h = a.players.find((p) => p.role === 'hider')!;
        a.find(h.i, s); a.miss(s);
        const msg = JSON.parse(JSON.stringify(a.phaseMsg())) as Record<string, Json>;
        const found: number[] = [];
        const b = new Rules(players([false, true, true, true]), cfg(), { found: (i) => found.push(i) });
        const m = readPhaseMsg(msg, 4)!;
        expect(m).not.toBeNull();
        b.applyPhase(m);
        expect(b.phase).toBe('hunt'); expect(b.round).toBe(0); expect(b.sk).toEqual(a.sk);
        expect(b.players.map((p) => p.score)).toEqual(a.players.map((p) => Math.round(p.score)));
        expect(b.players[s]!.misses).toBe(1); expect(b.players[s]!.finds).toBe(1);
        expect(found).toEqual([h.i]); expect(b.players[h.i]!.found).toBe(true);
    });
    it('rejects broken ones', () => {
        expect(readPhaseMsg({ k: 'ph', r: 0, ph: 'nope', t: 1, sk: [], sc: [], fo: [], st: [] }, 4)).toBeNull();
        expect(readPhaseMsg({ k: 'ph', r: 0, ph: 'hunt', t: 1, sk: [9], sc: [], fo: [], st: [] }, 4)).toBeNull();
        expect(readPhaseMsg({ k: 'ph', r: 0, ph: 'hunt', t: 1, sk: [0], sc: [1, 2], fo: [], st: [[1, 2]] }, 4)).toBeNull();
    });
});

describe('paint', () => {
    const coat = () => { const P = white(); for (let i = 0; i < 300; i++) P[i] = '#ff4b4b'; P[500] = '#123456'; P[ACC] = '#00ff00'; return P; };
    it('encodes and decodes a whole coat', () => {
        const P = coat(), d = encodePaint(P);
        expect(d.s.length).toBe(NC); expect(d.p.length).toBe(4);
        expect(decodePaint(JSON.parse(JSON.stringify(d)))).toEqual(P);
        expect(decodePaint({ p: [], s: 'x' })).toBeNull();
        expect(decodePaint(null)).toBeNull();
    });
    it('keeps the nearest colour past 64', () => {
        const P = white(); for (let i = 0; i < 100; i++) P[i] = '#' + (i * 2).toString(16).padStart(2, '0') + '0000';
        const d = encodePaint(P); expect(d.p.length).toBe(64);
        const back = decodePaint(d)!; expect(back[99]).toBe('#7e0000');
    });
    it('sends only what changed, and applies it', () => {
        const a = white(), b = coat();
        const d = diffPaint(a, b)!;
        expect(JSON.stringify(d).length).toBeLessThan(80);
        const c = white(); expect(applyChanges(c, JSON.parse(JSON.stringify(d)))).toBe(true);
        expect(c).toEqual(b);
        expect(diffPaint(b, b)).toBeNull();
    });
    it('refuses malformed changes without changing anything', () => {
        const c = white();
        expect(applyChanges(c, [['zzzzzz', 'AAA']])).toBe(false);
        expect(applyChanges(c, [['ff0000', 'AA']])).toBe(false);
        expect(applyChanges(c, [['ff0000', 'AAA'], ['00ff00', '///']])).toBe(false);
        expect(applyChanges(c, 'x')).toBe(false);
        expect(c).toEqual(white());
    });
    it('keeps copies in step: old, gap, full', () => {
        const c = newCopy(0), P = coat();
        expect(takeChanges(c, 0, 2, diffPaint(white(), P))).toBe('gap');
        expect(takeChanges(c, 0, 1, diffPaint(white(), P))).toBe('ok');
        expect(c.paint).toEqual(P);
        expect(takeChanges(c, 0, 1, diffPaint(white(), P))).toBe('old');
        expect(takeChanges(c, 1, 1, diffPaint(white(), P))).toBe('gap');
        expect(takeFull(c, 0, 0, white())).toBe(false);
        expect(takeFull(c, 1, 3, white())).toBe(true);
        expect(c.round).toBe(1); expect(c.ver).toBe(3);
        expect(takeChanges(c, 1, 4, [['bad']])).toBe('bad');
    });
});

describe('position states', () => {
    it('encode and decode', () => {
        const s: NetState[] = [{ i: 3, x: 12.5, y: 3.25, z: -40.75, yaw: 2.5, st: 1, pose: 4, cl: 2, body: 5 }, { i: 11, x: -120, y: 0, z: 110, yaw: -3, st: 3, pose: 0, cl: 0, body: 0 }];
        const d = decodeStates(encodeStates(12345, s))!;
        expect(d.t).toBe(12345);
        expect(d.list.length).toBe(2);
        for (let k = 0; k < 2; k++) { const a = s[k]!, b = d.list[k]!; expect(b.i).toBe(a.i); expect(b.x).toBeCloseTo(a.x, 1); expect(b.z).toBeCloseTo(a.z, 1); expect(b.yaw).toBeCloseTo(a.yaw, 3); expect([b.st, b.pose, b.cl, b.body]).toEqual([a.st, a.pose, a.cl, a.body]); }
        expect(decodeStates(new Uint8Array([1, 2, 3]))).toBeNull();
        expect(decodeStates(new Uint8Array([0xc4, 0, 0, 0, 0, 5]))).toBeNull();
    });
    it('interpolate between states, and jump over long gaps', () => {
        const b = new InterpBuffer(), st = (x: number): NetState => ({ ...emptyState(), x });
        for (let k = 0; k < 5; k++) b.push('p', k * 80, 1000 + k * 80, st(k));
        const o = emptyState();
        expect(b.sample(1000 + 4 * 80, o)).toBe(true);
        expect(o.x).toBeGreaterThan(1); expect(o.x).toBeLessThan(4);
        b.push('p', 400, 1400, st(100));
        b.sample(1400 + 1000, o); expect(o.x).toBe(100);
    });
});

describe('colours and boxes', () => {
    it('hsv round trips', () => {
        for (const c of ['#ff4b4b', '#2ec4f1', '#123456', '#ffffff', '#000000']) expect(hsvHex(...hexHsv(c))).toBe(c);
        expect(isHex('#a1b2c3')).toBe(true); expect(isHex('red')).toBe(false);
    });
    it('a ray finds the nearest coloured box', () => {
        const B = new ColorBoxes();
        B.add(10, 0, -5, 12, 10, 5, '#ff0000'); B.add(20, 0, -5, 22, 10, 5, '#00ff00');
        const h = B.ray({ x: 0, y: 2, z: 0 }, { x: 1, y: 0, z: 0 }, 90)!;
        expect(h.hex).toBe('#ff0000'); expect(h.t).toBeCloseTo(10); expect(h.ax).toBe(0);
        expect(B.ray({ x: 0, y: 2, z: 0 }, { x: -1, y: 0, z: 0 }, 90)).toBeNull();
        expect(B.ray({ x: 0, y: 2, z: 0 }, { x: 1, y: 0, z: 0 }, 5)).toBeNull();
    });
});
