// What another screen may tell this one (guard.ts): each attack is turned away, and the honest version still works.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { botInput } from './bots';
import { CAR_IDS } from './cars';
import { ITEM } from './items';
import {
    FIN_LATE, HZ_BURST, HZ_PER_KART, KartGuard, applyEvent, maxProgress, minRaceTime, vmax, type EventOut,
} from './guard';
import type { KartMsg } from './net';
import { NO_INPUT, Race, type RaceHooks, type RacerSpec } from './race';
import { RemoteKart, type KartState } from './remote';
import { getTrack } from './track';

const hooks = (): RaceHooks => ({
    fx() {}, sound() {}, shake() {}, punch() {}, lap() {}, finished() {}, boxTaken() {}, oil() {}, orb() {}, hazardGone() {}, go() {}, countdownLight() {},
});
const spec = (o: Partial<RacerSpec>): RacerSpec => ({ id: 'x', name: 'X', color: '#fff', human: true, mine: false, local: false, skill: 1, charge: 1.8, items: 0.8, ...o });

/** my screen (not the sim): me, the sim player 'host', a cheater 'evil', and a bot the host drives */
function setup(laps = 3) {
    const race = new Race(getTrack('sunset'), laps, 'fast', hooks());
    const me = race.addRacer(spec({ id: 'me', mine: true, local: true }));
    const host = race.addRacer(spec({ id: 'host' }));
    const evil = race.addRacer(spec({ id: 'evil' }));
    const bot = race.addRacer(spec({ id: 'bot1', human: false }));
    for (const k of [host, evil, bot]) k.remote = new RemoteKart();
    race.phase = 'race'; race.raceT = 30;
    const G = new KartGuard(race, () => 'host');
    const log: string[] = [];
    const out: EventOut = { over: () => log.push('over'), box: (b) => log.push('box:' + b), snapped: () => log.push('snap') };
    const send = (from: string, m: KartMsg) => applyEvent(G, m, from, out);
    return { race, me, host, evil, bot, G, log, send };
}

/** kart k's latest update says it's this far round */
function at(k: { remote: RemoteKart | null; progress: number }, progress: number) {
    const s: KartState = { ridx: 0, t: 1, x: 0, y: 0, z: 0, h: 0, speed: 0, vx: 0, vz: 0, vy: 0, flags: 0, driftDir: 0, tier: 0, progress, lap: 0, idx: 0 };
    k.remote!.last = s; k.progress = progress;
}
const v = (p: THREE.Vector3): [number, number, number] => [p.x, p.y, p.z];

describe('kart: only the sim ends the race or sends snapshots (findings 1, 2)', () => {
    it('`over` from a player is ignored; from the sim it ends the race', () => {
        const { send, log } = setup();
        send('evil', { k: 'over' });
        expect(log).toEqual([]);
        send('host', { k: 'over' });
        expect(log).toEqual(['over']);
    });

    it('a snapshot from a player is ignored: it can\'t kick anyone, finish anyone or end the race', () => {
        const { race, send, log, host } = setup();
        send('evil', { k: 'snap', fin: race.racers.map((k) => [k.ridx, 50] as [number, number]), left: [0, 1, 3], box: [0, 1], oil: [], orb: [], over: true });
        expect(race.racers.some((k) => k.finished || k.left)).toBe(false);
        expect(race.boxActive.every(Boolean)).toBe(true);
        expect(log).toEqual([]);
        expect(host.left).toBe(false);
    });

    it('the sim\'s snapshot catches a watcher up, but never finishes or removes the kart this screen drives', () => {
        const { race, send, me, evil, bot } = setup();
        send('host', { k: 'snap', fin: [[me.ridx, 40], [bot.ridx, 41]], left: [me.ridx, evil.ridx], box: [0], oil: [], orb: [], over: false });
        expect(me.finished).toBe(false); expect(me.left).toBe(false);
        expect(bot.finished).toBe(true); expect(bot.finishT).toBe(41);
        expect(evil.left).toBe(true);
        expect(race.boxActive[0]).toBe(false);
    });

    it('a snapshot\'s oil lasts no longer than oil does (life 1e300 is clamped), and a huge list is cut short', () => {
        const { race, send } = setup();
        const p = v(race.track.p[100]);
        const oil = Array.from({ length: 300 }, (_, i) => ({ id: 'host:' + i, p, i: 100, life: 1e300 }));
        send('host', { k: 'snap', fin: [], left: [], box: [], oil, orb: [], over: false });
        expect(race.oils.length).toBeLessThanOrEqual(64);
        expect(race.oils.every((o) => o.life <= ITEM.oilLife)).toBe(true);
    });
});

describe('kart: finishes (findings 1, 4)', () => {
    const full = (race: Race) => race.laps * race.track.len;

    it('nobody can finish someone else\'s kart; the sim can finish its bots', () => {
        const { race, send, host, bot, me } = setup(1);
        race.raceT = 100; at(host, full(race) + 5); at(bot, full(race) + 5);
        send('evil', { k: 'fin', i: host.ridx, t: 99 });
        send('evil', { k: 'fin', i: me.ridx, t: 99 });
        send('evil', { k: 'fin', i: bot.ridx, t: 99 });
        expect(host.finished || me.finished || bot.finished).toBe(false);
        send('host', { k: 'fin', i: bot.ridx, t: 99 });
        expect(bot.finished).toBe(true); expect(bot.finishT).toBe(99);
    });

    it('a finish at t = 0, faster than any kart could go, or ahead of the race clock is refused', () => {
        const { race, send, evil } = setup(1);
        race.raceT = 100; at(evil, full(race) + 5);
        send('evil', { k: 'fin', i: evil.ridx, t: 0 });
        send('evil', { k: 'fin', i: evil.ridx, t: minRaceTime(race.laps, race.track.len, race.top) - 1 });
        send('evil', { k: 'fin', i: evil.ridx, t: 1e9 });
        expect(evil.finished).toBe(false);
    });

    it('a finish with the kart\'s updates still short of the line waits, and counts once they get round', () => {
        const { race, send, G, evil } = setup(1);
        race.raceT = 100; at(evil, full(race) * 0.5);
        send('evil', { k: 'fin', i: evil.ridx, t: 99.5 });
        expect(evil.finished).toBe(false);
        expect(G.waiting(evil.ridx)).toBe(true);
        // the updates (sent unreliable) catch up a moment later: the honest case
        at(evil, full(race) + 3);
        const t = G.recheck(evil.ridx);
        expect(t).toBe(99.5);
    });

    it('a waiting claim the updates never back up is dropped', () => {
        const { race, send, G, evil } = setup(1);
        race.raceT = 100; at(evil, 10);
        send('evil', { k: 'fin', i: evil.ridx, t: 99.5 });
        race.raceT = 130;
        expect(G.recheck(evil.ridx)).toBeNull();
        expect(G.waiting(evil.ridx)).toBe(false);
    });

    it('a finish time claimed well before the news came is moved up to when it could have been', () => {
        const { race, send, evil } = setup(1);
        race.raceT = 100; at(evil, full(race) + 5);
        send('evil', { k: 'fin', i: evil.ridx, t: 80 });
        expect(evil.finished).toBe(true);
        expect(evil.finishT).toBe(100 - FIN_LATE);
    });

    it('honest: a player\'s own finish, sent the moment it happens, counts at their time', () => {
        const { race, send, host } = setup(1);
        race.raceT = 100.2; at(host, full(race) + 2);
        send('host', { k: 'fin', i: host.ridx, t: 100 });
        expect(host.finished).toBe(true); expect(host.finishT).toBe(100);
    });

    it('progress in an update can\'t be further round than the fastest kart could be by now (or not a number)', () => {
        const { race, G } = setup();
        race.raceT = 10;
        expect(G.progress(1e9, 0)).toBe(maxProgress(10, race.top));
        expect(G.progress(Number.NaN, 123)).toBe(123);
        expect(G.progress(500, 0)).toBe(500);
    });

    it('honest bots on every speed never go faster than the guard allows, nor finish sooner', () => {
        for (const speed of ['normal', 'fast', 'insane'] as const) {
            const race = new Race(getTrack('sunset'), 1, speed, hooks());
            for (let i = 0; i < 4; i++) race.addRacer(spec({ id: 'bot' + i, human: false, local: true, skill: 1.08, car: CAR_IDS[CAR_IDS.length - 1] }));
            race.focus = race.racers[0];
            let t = 0, worst = 0;
            while (t < 240 && !race.racers.every((k) => k.finished)) {
                race.step(1 / 60, NO_INPUT, t, (k, d) => botInput(race, k, d)); t += 1 / 60;
                for (const k of race.racers) { worst = Math.max(worst, Math.abs(k.speed) / vmax(race.top)); if (!k.finished) expect(k.progress).toBeLessThanOrEqual(maxProgress(race.raceT, race.top)); }
            }
            expect(worst).toBeLessThan(1);
            for (const k of race.racers) expect(k.finishT).toBeGreaterThan(minRaceTime(race.laps, race.track.len, race.top));
        }
    });
});

describe('kart: hazards (finding 3)', () => {
    it('oil under someone else\'s name, or far from the sender\'s own kart, is refused; their own oil behind their kart is fine', () => {
        const { race, send, evil, me } = setup();
        evil.pos.copy(race.track.p[400]); me.pos.copy(race.track.p[900]);
        send('evil', { k: 'oil', id: 'host:1', p: v(evil.pos), i: 400 });
        send('evil', { k: 'oil', id: 'evil:1', p: v(me.pos), i: 900 });   // dropped on my kart, far from theirs
        expect(race.oils.length).toBe(0);
        const behind = evil.pos.clone().add(new THREE.Vector3(0, 0, -6));
        send('evil', { k: 'oil', id: 'evil:2', p: v(behind), i: 400 });
        expect(race.oils.map((o) => o.id)).toEqual(['evil:2']);
        expect(race.oils[0].life).toBe(ITEM.oilLife);
    });

    it('a flood of oil is cut to how fast items come, and how many can be out at once', () => {
        const { race, send, evil } = setup();
        evil.pos.copy(race.track.p[400]);
        for (let i = 0; i < 500; i++) send('evil', { k: 'oil', id: 'evil:' + i, p: v(evil.pos), i: 400 });
        expect(race.oils.length).toBe(HZ_BURST);
        // a long time of dropping one every half second: never more than the cap alive
        for (let i = 0; i < 400; i++) { race.raceT += 0.5; send('evil', { k: 'oil', id: 'evil:x' + i, p: v(evil.pos), i: 400 }); }
        expect(race.oils.length).toBeLessThanOrEqual(HZ_PER_KART);
    });

    it('the sim drops oil for its bots; an orb must be fired from a kart the sender drives, no faster than orbs go', () => {
        const { race, send, bot, me, evil } = setup();
        bot.pos.copy(race.track.p[300]); me.pos.copy(race.track.p[310]); evil.pos.copy(race.track.p[1200]);
        send('host', { k: 'oil', id: 'host:7', p: v(bot.pos), i: 300 });
        expect(race.oils.length).toBe(1);
        send('evil', { k: 'orb', id: 'evil:1', p: v(me.pos), v: [0, 0, 1e9], i: 310, o: me.ridx });   // "my" orb, fired from my kart
        send('evil', { k: 'orb', id: 'evil:2', p: v(me.pos), v: [0, 0, 1e9], i: 310, o: evil.ridx });  // theirs, but nowhere near their kart
        expect(race.orbs.length).toBe(0);
        send('evil', { k: 'orb', id: 'evil:3', p: v(evil.pos), v: [0, 0, 1e9], i: 1200, o: evil.ridx });
        expect(race.orbs.length).toBe(1);
        expect(race.orbs[0].v.length()).toBeLessThanOrEqual(Math.max(race.top * 1.6, vmax(race.top) + 55) + 1e-6);
        expect(race.orbs[0].life).toBe(ITEM.orbLife);
    });

    it('a hazard is cleared only by its owner, the sim, or someone whose kart just ran into it', () => {
        const { race, send, evil, me } = setup();
        const p = race.track.p[600].clone();
        race.addOil('me:1', p.clone(), 600);
        evil.pos.copy(race.track.p[1500]);
        send('evil', { k: 'hz', id: 'me:1' });
        expect(race.oils.length).toBe(1);
        evil.pos.copy(p);   // they drove over it
        send('evil', { k: 'hz', id: 'me:1' });
        expect(race.oils.length).toBe(0);
        race.addOil('me:2', p.clone(), 600); me.pos.copy(race.track.p[1500]);
        send('host', { k: 'hz', id: 'me:2' });
        expect(race.oils.length).toBe(0);
    });

    it('an item box is taken only by the sim or someone at it', () => {
        const { race, send, evil, log } = setup();
        evil.pos.copy(race.boxPos(0)).add(new THREE.Vector3(500, 0, 0));
        send('evil', { k: 'box', b: 0 });
        send('evil', { k: 'box', b: 1e9 });
        expect(race.boxActive[0]).toBe(true);
        evil.pos.copy(race.boxPos(0));
        send('evil', { k: 'box', b: 0 });
        expect(race.boxActive[0]).toBe(false);
        send('host', { k: 'box', b: 1 });
        expect(race.boxActive[1]).toBe(false);
        expect(log).toEqual(['box:0', 'box:1']);
    });
});
