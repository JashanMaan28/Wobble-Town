// A modified client can send anything. These check that events from other screens are held to what the plane they
// are about could really do, and that the honest version of each still works.
import { describe, expect, it } from 'vitest';
import type { Json } from '../../../shared/protocol';
import { RING_R, WG_FIRE, WG_GUN_DMG, WG_HP, WG_MIS_CD, WG_MIS_DMG, WG_RESPAWN } from './constants';
import { makePlane } from './flight';
import { GUN_REACH, WingsInbox } from './inbox';
import { parseMsg, type WingsMsg } from './net';
import { Dogfight } from './rules';
import { getMap } from './terrain';

/** my screen ('me' flies plane 0, and is the sim unless `sim` says otherwise); p1..p3 fly planes 1..3, plane 4 is a bot */
function setup(mode: 'ffa' | 'teams' = 'ffa') {
    const w = new Dogfight({ map: getMap('isles'), mode, diff: 'normal', kills: 3, isSim: () => sim === 'me', rnd: () => 0.5, idPrefix: 'me' });
    const ids = ['me', 'p1', 'p2', 'p3', 'bot1'];
    let sim = 'me', now = 100;
    ids.forEach((id, i) => w.add(makePlane({ i, id, name: id, team: i % 2, human: i < 4, mine: i === 0, local: i === 0, color: '#fff' })));
    for (const p of w.planes) { p.pos.set(p.i * 200, 1300, 0); p.invT = 0; }
    w.phase = 'fight';
    const sent: WingsMsg[] = [];
    w.hooks = { send: (m) => sent.push(m) };
    const ib = new WingsInbox(w, { simId: () => sim, now: () => now });
    const got = (from: string, d: Record<string, Json>) => { const m = parseMsg(d); expect(m).not.toBeNull(); return ib.event(from, m!); };
    return { w, ib, got, sent, tick: (s: number) => { now += s; }, setSim: (s: string) => { sim = s; } };
}

describe('wings: kills and respawns from the network (H4)', () => {
    it('shooting yourself down and respawning in a loop credits nobody and is held to the respawn wait', () => {
        const { w, got, tick } = setup();
        const p1 = w.planes[1], p2 = w.planes[2];
        for (let k = 0; k < 10; k++) {
            got('p1', { k: 'x', i: 1, by: 2, p: [0, 0, 0] });
            got('p1', { k: 'r', i: 1 });
            tick(0.1);
        }
        expect(p2.kills).toBe(0);
        expect(p1.deaths).toBe(1);              // the respawns came too early: still down, no more deaths
        expect(p1.alive).toBe(false);
        expect(w.phase).toBe('fight');
        tick(WG_RESPAWN);
        got('p1', { k: 'r', i: 1 });
        expect(p1.alive).toBe(true);             // after the real wait it's back
        expect(p1.hp).toBe(WG_HP);
    });

    it('an honest kill counts: the shooter hit it, then its screen says it went down', () => {
        const { w, got } = setup('teams');
        const p1 = w.planes[1], p2 = w.planes[2];
        got('p2', { k: 'h', t: 1, d: WG_GUN_DMG, by: 2 });
        got('p1', { k: 'x', i: 1, by: 2, p: [0, 0, 0] });
        expect(p2.kills).toBe(1);
        expect(w.score[0]).toBe(1);
        expect(p1.alive).toBe(false);
    });

    it('the kill message may beat the hit that caused it: it counts when the hit turns up', () => {
        const { w, got, tick } = setup();
        got('p1', { k: 'x', i: 1, by: 2, p: [0, 0, 0] });
        expect(w.planes[2].kills).toBe(0);
        tick(0.2); w.time += 0.2;
        got('p2', { k: 'h', t: 1, d: WG_GUN_DMG, by: 2 });
        expect(w.planes[2].kills).toBe(1);
    });

    it('a missile fired at the plane is evidence too; a team-mate never gets the kill', () => {
        const { w, got } = setup('teams');
        got('p3', { k: 'm', id: '3:p3:1', i: 3, t: 0, p: [600, 1300, 0], v: [-300, 0, 0] });
        expect(w.missiles).toHaveLength(1);
        // plane 1 (team 1) goes down "by" plane 3 (team 1, its team-mate)
        got('p1', { k: 'x', i: 1, by: 3, p: [0, 0, 0] });
        expect(w.planes[3].kills).toBe(0);
        expect(w.score).toEqual([0, 0]);
    });

    it('a kill or respawn for a plane the sender does not fly is ignored', () => {
        const { w, got } = setup();
        got('p2', { k: 'x', i: 1, by: 2, p: [0, 0, 0] });
        expect(w.planes[1].alive).toBe(true);
    });
});

describe('wings: gun hits (M11)', () => {
    it('honest hits at the gun\'s rate all land', () => {
        const { w, got, tick } = setup();
        for (let k = 0; k < 5; k++) { got('p1', { k: 'h', t: 0, d: WG_GUN_DMG, by: 1 }); tick(WG_FIRE); }
        expect(w.planes[0].hp).toBe(WG_HP - 5 * WG_GUN_DMG);
    });

    it('a flood of hits is held to the gun\'s rate', () => {
        const { w, got } = setup();
        for (let k = 0; k < 100; k++) got('p1', { k: 'h', t: 0, d: WG_GUN_DMG, by: 1 });
        expect(w.planes[0].alive).toBe(true);
        expect(w.planes[0].hp).toBeGreaterThanOrEqual(WG_HP - 10 * WG_GUN_DMG);
    });

    it('not for someone else\'s plane, not missile damage, not from out of range', () => {
        const { w, got } = setup();
        got('p2', { k: 'h', t: 0, d: WG_GUN_DMG, by: 1 });
        got('p1', { k: 'h', t: 0, d: WG_MIS_DMG, by: 1 });
        w.planes[1].pos.set(GUN_REACH + 100, 1300, 0);
        got('p1', { k: 'h', t: 0, d: WG_GUN_DMG, by: 1 });
        expect(w.planes[0].hp).toBe(WG_HP);
    });
});

describe('wings: missiles (M12)', () => {
    const mis = (id: string, o: Partial<Record<string, Json>> = {}): Record<string, Json> => ({ k: 'm', id, i: 1, t: 0, p: [200, 1300, 10], v: [-280, 0, 0], ...o });

    it('one per cooldown, from the plane, at a real speed, with its own ids, a few at a time', () => {
        const { w, got, tick } = setup();
        expect(got('p1', mis('1:p1:1'))?.missile).toBeTruthy();       // honest
        expect(got('p1', mis('1:p1:2'))).toBeNull();                   // too soon
        tick(WG_MIS_CD);
        expect(got('p1', mis('1:p1:3', { p: [5000, 1300, 0] }))).toBeNull();   // far from the plane
        expect(got('p1', mis('1:p1:4', { v: [-5000, 0, 0] }))).toBeNull();     // too fast
        expect(got('p1', mis('1:me:5'))).toBeNull();                   // someone else's ids
        expect(got('p2', mis('1:p2:6'))).toBeNull();                   // not their plane
        expect(got('p1', mis('1:p1:7'))?.missile).toBeTruthy();
        tick(WG_MIS_CD); expect(got('p1', mis('1:p1:8'))?.missile).toBeTruthy();
        tick(WG_MIS_CD); expect(got('p1', mis('1:p1:9'))).toBeNull();   // three already in the air
        expect(w.missiles).toHaveLength(3);
    });
});

describe('wings: rings and the sim (low)', () => {
    it('a ring is only taken by a plane the sender flies that is at the ring', () => {
        const { w, got } = setup();
        const r = w.rings[0];
        got('p1', { k: 'rg', r: 0 });
        expect(r.off).toBe(0);
        w.planes[1].pos.set(r.p.x + RING_R, r.p.y, r.p.z);
        got('p1', { k: 'rg', r: 0 });
        expect(r.off).toBeGreaterThan(0);
    });

    it('only the current sim speaks for the bots and the end; a past sim has no say', () => {
        const { w, got, setSim } = setup();
        setSim('old');
        got('old', { k: 'x', i: 4, by: -1, p: [0, 0, 0] });
        expect(w.planes[4].alive).toBe(false);                         // the sim then: fine
        setSim('new');
        w.planes[4].alive = true;
        got('old', { k: 'x', i: 4, by: -1, p: [0, 0, 0] });
        expect(w.planes[4].alive).toBe(true);
        got('old', { k: 'over', rows: [[0, 9, 0]], sc: [0, 0] });
        got('p1', { k: 'over', rows: [[1, 9, 0]], sc: [0, 0] });
        expect(w.phase).toBe('fight');
        got('new', { k: 'over', rows: [[0, 1, 0]], sc: [0, 0] });
        expect(w.phase).toBe('over');
    });
});
