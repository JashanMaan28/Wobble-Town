import { describe, expect, it } from 'vitest';
import { applyCommand } from '../core/commands';
import { canPlace } from '../core/placement';
import { resolveRules } from '../core/rules';
import { createState, step } from '../core/sim';
import type { MatchReport, State } from '../core/state';
import { CATALOG, worldOf } from '../content/index';
import { applyMatch } from '../meta/rewards';
import { readSave } from '../meta/save';
import { SIM_DT, load } from '../sim/autoplayer';
import { addPlayer, applySnapshot, snapshot } from './mirror';
import type { Snapshot } from './protocol';
import { ReplyGate, cleanSay, cleanSel, newEndView, observeSnap, rateOk, settleEnd } from './verify';

const world = worldOf('blossom')!;
const team = ['kenji', 'mina', 'taro', 'aya', 'hana', 'bo'].map((u) => load(u, 10, 2));
const players = [{ id: 'a', name: 'A', team }, { id: 'b', name: 'B', team }];
const make = (seed: number): State => createState({ world, act: world.acts[0]!, hard: false, seed, catalog: CATALOG, rules: resolveRules([]), players });
const wire = (n: Snapshot): Snapshot => JSON.parse(JSON.stringify(n)) as Snapshot;
const run = (s: State, secs: number): void => { for (let t = 0; t < secs; t += SIM_DT) { step(s, SIM_DT); s.events.length = 0; } };
const ids = team.map((l) => l.unit);

function place(s: State, p: string, slot: number): void {
    const pl = s.players.find((q) => q.id === p)!;
    const path = s.paths[0]!;
    for (let d = 20; d < path.length; d += 3) for (const off of [5, -5, 7, -7]) {
        const pt: [number, number] = [0, 0];
        path.pos(d, pt);
        if (canPlace(s, pl, slot, pt[0] + off, pt[1] + off).ok) { applyCommand(s, { c: 'place', p, slot, x: pt[0] + off, z: pt[1] + off }); return; }
    }
}

const report = (over: Partial<MatchReport> = {}): MatchReport => ({
    won: true, waves: 10, leaks: 0, kills: 999999, bossKills: 50, skips: 0, seconds: 1,
    players: { b: { units: ['kenji'], maxPlaced: 0, farms: 0, kills: 1e9, takedowns: { kenji: 1e9 } } }, effects: { burn: 1e12, ['x'.repeat(40)]: 5 }, ...over,
});

describe('defense: a guest checks the sim', () => {
    it('cleanSel keeps a real selection and refuses made-up or oversized ones', () => {
        const good = { mode: 'story', world: 'blossom', act: 'blossom-1', hard: false, curses: [], challenge: null, mod: null };
        expect(cleanSel(good)).toEqual(good);
        expect(cleanSel({ ...good, world: 'nowhere' })).toBeNull();
        expect(cleanSel({ ...good, act: 'nope' })).toBeNull();
        expect(cleanSel({ ...good, curses: ['constructor', '__proto__', 'x'.repeat(1e5)] })!.curses).toEqual([]);
        expect(cleanSel({ ...good, mode: 'challenge', challenge: '1'.repeat(10_000) })).toBeNull();
        expect(cleanSel({ ...good, mode: 'challenge', challenge: '123:1' })!.challenge).toBe('123:1');
    });

    it('a forged win at wave 1 pays nothing beyond what the guest saw', () => {
        const v = newEndView(10);
        v.wave = 1; v.maxId = 4; v.leaks = 2;
        const r = settleEnd(report(), 10, v, 'b', ids);
        expect(r.report.won).toBe(false);
        expect(r.waves).toBe(1);
        expect(r.report.kills).toBe(5);
        expect(r.report.bossKills).toBe(0);
        expect(r.report.leaks).toBe(2);
        expect(r.report.players.b!.kills).toBe(5);
        expect(r.report.players.b!.takedowns.kenji).toBe(5);
        expect(r.report.effects.burn).toBeLessThanOrEqual(5 * 40);
        expect(Object.keys(r.report.effects).every((k) => k.length <= 16)).toBe(true);
        // and the rewards that follow: no first clear, no win gold
        const s = readSave(null);
        const rw = applyMatch(s, { mode: 'story', world: 'blossom', act: 'blossom-1', hard: false, curses: [], challenge: null, report: r.report, me: 'b', waves: r.waves, players: 2, team: ids, now: Date.now() });
        expect(rw.firstClear).toBe(false);
        expect(s.clears['blossom-1'] ?? 0).toBe(0);
    });

    it('a waves claim is capped by the waves seen; Infinite never "wins"', () => {
        const v = newEndView(0);
        v.wave = 7;
        const r = settleEnd(report({ won: true }), 500, v, 'b', ids);
        expect(r.report.won).toBe(false);
        expect(r.waves).toBe(7);
        expect(settleEnd(report({ won: false }), 6, v, 'b', ids).waves).toBe(6);
    });

    it('an honest win, seen through snapshots, is paid in full', () => {
        const sim = make(4), mirror = make(4);
        const v = newEndView(mirror.waves);
        place(sim, 'b', 0); place(sim, 'b', 1);
        run(sim, 25);
        applySnapshot(mirror, wire(snapshot(sim, true, [{ k: 'leak', eid: 0, dmg: 1 }])));
        observeSnap(v, wire(snapshot(sim, true, [])), mirror, 'b');
        expect(v.myMax).toBe(sim.units.filter((u) => u.owner === 'b').length);
        expect(v.maxId).toBeGreaterThanOrEqual(0);
        // the sim reaches the last wave and wins
        sim.wave = sim.waves; mirror.wave = sim.waves;
        observeSnap(v, wire(snapshot(sim, false, [])), mirror, 'b');
        const honest = report({ won: true, waves: 10, kills: v.maxId + 1, bossKills: 0, leaks: 1, players: { b: { units: ['kenji', 'mina'], maxPlaced: 2, farms: 0, kills: 3, takedowns: { kenji: 2 } } }, effects: { burn: 3 } });
        const r = settleEnd(honest, 10, v, 'b', ids);
        expect(r.report.won).toBe(true);
        expect(r.waves).toBe(10);
        expect(r.report.kills).toBe(honest.kills);
        expect(r.report.players.b!.kills).toBe(3);
        expect(r.report.players.b!.takedowns.kenji).toBe(2);
        expect(r.report.effects.burn).toBe(3);
        expect(r.report.leaks).toBe(1);
    });

    it('a hello mid-match cannot swap a player\'s team', () => {
        const s = make(1);
        const weak = [load('kenji', 1, 1)];
        addPlayer(s, { id: 'b', name: 'B', team: weak });
        expect(s.players.find((p) => p.id === 'b')!.team).toEqual(team);
        addPlayer(s, { id: 'c', name: 'C', team: weak });
        expect(s.players.find((p) => p.id === 'c')!.team).toEqual(weak);
    });

    it('toasts: only replies to my commands, sanitized; Mythic shouts are rate limited', () => {
        const g = new ReplyGate(5000);
        expect(g.take(0)).toBe(false);   // nothing asked: a fake system message is dropped
        g.sent(100);
        expect(g.take(200)).toBe(true);
        expect(g.take(300)).toBe(false);   // one reply per command
        g.sent(1000);
        expect(g.take(7000)).toBe(false);   // too late
        expect(cleanSay('Not enough cash')).toBe('Not enough cash');
        expect(cleanSay('a‮\nb'.padEnd(500, 'x'))!.length).toBeLessThanOrEqual(80);
        expect(cleanSay(42)).toBeNull();
        const m = new Map<string, number>();
        expect(rateOk(m, 'p', 0, 10_000)).toBe(true);
        expect(rateOk(m, 'p', 5_000, 10_000)).toBe(false);
        expect(rateOk(m, 'q', 5_000, 10_000)).toBe(true);
        expect(rateOk(m, 'p', 10_001, 10_000)).toBe(true);
    });
});
