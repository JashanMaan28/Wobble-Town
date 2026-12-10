import { describe, expect, it } from 'vitest';
import { decodeMove, encodeMove } from '../../../shared/townMove';
import { MAX_MOVE_PAYLOAD } from '../../../shared/frames';
import { carsMessage, carsMessages, parkEvent, parseVeh, readCarsMessage, readVehEvent, spawnEvent, stateSender, VEH_OWN, VEH_PLANE, VEH_SPAWNED } from './vehicleNet';

describe('vehicle numbers', () => {
    it('name the town cars, the plane, my own car and someone else\'s', () => {
        expect(parseVeh(-1)).toEqual({ kind: 'none' });
        expect(parseVeh(2)).toEqual({ kind: 'town', i: 2 });
        expect(parseVeh(3)).toEqual({ kind: 'none' });
        expect(parseVeh(VEH_PLANE)).toEqual({ kind: 'plane' });
        expect(parseVeh(VEH_OWN)).toEqual({ kind: 'own' });
        expect(parseVeh(VEH_SPAWNED + 7)).toEqual({ kind: 'spawned', n: 7 });
    });

    it('ride in the movement payload: driving, riding along and flying', () => {
        const s = [{ dt: 0, x: 100.5, y: 0.5, z: 39, yaw: 3.1, st: 'drive' as const }, { dt: 84, x: 101, y: 0.5, z: 41, yaw: 3.05, st: 'drive' as const }];
        const d = decodeMove(encodeMove({ samples: s, veh: 0, seat: 0, spd: 45 }))!;
        expect([d.veh, d.seat, d.spd]).toEqual([0, 0, 45]);
        expect(d.samples.map((x) => x.st)).toEqual(['drive', 'drive']);
        const r = decodeMove(encodeMove({ samples: [{ ...s[0]!, st: 'ride' }], veh: VEH_SPAWNED + 12, seat: 3, spd: 0 }))!;
        expect([r.veh, r.seat, r.samples[0]!.st]).toEqual([VEH_SPAWNED + 12, 3, 'ride']);
        const five = Array.from({ length: 5 }, () => ({ ...s[0]!, st: 'fly' as const }));
        const enc = encodeMove({ samples: five, veh: VEH_PLANE, seat: 0, spd: 96, pitch: 0.3, roll: -0.6 });
        expect(enc.length).toBeLessThanOrEqual(MAX_MOVE_PAYLOAD);
        const p = decodeMove(enc)!;
        expect([p.veh, p.spd]).toEqual([VEH_PLANE, 96]);
        expect(p.pitch).toBeCloseTo(0.3); expect(p.roll).toBeCloseTo(-0.6);
    });
});

describe('town events and the newcomer message', () => {
    it('round-trip and reject junk', () => {
        expect(readVehEvent(spawnEvent('#e53935', 1.234, 0, -5.678, 1.23456))).toEqual({ a: 'spawn', color: '#e53935', x: 1.23, y: 0, z: -5.68, yaw: 1.235 });
        const park = readVehEvent(parkEvent(VEH_OWN, { x: 1, y: 0.5, z: 2, yaw: 3, speed: 12.345, steer: -0.5 }));
        expect(park).toEqual({ a: 'park', veh: VEH_OWN, pose: { x: 1, y: 0.5, z: 2, yaw: 3, speed: 12.35, steer: -0.5 } });
        expect(readVehEvent({ k: 'car', a: 'spawn', c: 'red', p: [0, 0, 0, 0] })).toBeNull();
        expect(readVehEvent({ k: 'car', a: 'park', v: 0, p: [0, 0, 0] })).toBeNull();
        expect(readVehEvent({ k: 'door' })).toBeNull();
        expect(readVehEvent(null)).toBeNull();
        expect(readVehEvent([1, 2])).toBeNull();
    });

    it('carries every car to a newcomer', () => {
        const msg = carsMessage({
            town: [{ x: 100, y: 0, z: 39, yaw: Math.PI, speed: 0, steer: 0 }, { x: 140, y: 0, z: 93, yaw: 0, speed: 3, steer: 0.2 }, { x: 160, y: 0, z: 39, yaw: Math.PI, speed: 0, steer: 0 }],
            spawned: [{ owner: 'ab12cd34', color: '#43a047', x: 5, y: 0, z: 6, yaw: 1 }],
        });
        const back = readCarsMessage(JSON.parse(JSON.stringify(msg)))!;
        expect(back.town.length).toBe(3);
        expect(back.town[1]).toEqual({ x: 140, y: 0, z: 93, yaw: 0, speed: 3, steer: 0.2 });
        expect(back.spawned).toEqual([{ owner: 'ab12cd34', color: '#43a047', x: 5, y: 0, z: 6, yaw: 1 }]);
        expect(readCarsMessage({ k: 'cars', t: [[1, 2]], s: [] })).toBeNull();
        expect(readCarsMessage({ k: 'cars', t: [], s: [['x', 'nope', 1, 2, 3, 4]] })!.spawned).toEqual([]);
    });

    it('carries a kart car model with a spawn and to a newcomer', () => {
        expect(readVehEvent(spawnEvent('#e53935', 1, 0, 2, 0.5, 'buggy'))).toEqual({ a: 'spawn', color: '#e53935', x: 1, y: 0, z: 2, yaw: 0.5, model: 'buggy' });
        expect(readVehEvent({ k: 'car', a: 'spawn', c: '#e53935', p: [0, 0, 0, 0], m: '<script>' })).toEqual({ a: 'spawn', color: '#e53935', x: 0, y: 0, z: 0, yaw: 0 });
        const msg = carsMessage({ town: [], spawned: [{ owner: 'ab12cd34', color: '#43a047', x: 5, y: 0, z: 6, yaw: 1, model: 'rocket' }, { owner: 'ff00ff00', color: '#212121', x: 1, y: 0, z: 1, yaw: 0 }] });
        const back = readCarsMessage(JSON.parse(JSON.stringify(msg)))!;
        expect(back.spawned).toEqual([{ owner: 'ab12cd34', color: '#43a047', x: 5, y: 0, z: 6, yaw: 1, model: 'rocket' }, { owner: 'ff00ff00', color: '#212121', x: 1, y: 0, z: 1, yaw: 0 }]);
    });

    it('picks one player to tell a newcomer: the smallest id with an account, else the smallest guest by town event', () => {
        const P = (id: string, guest = true) => ({ id, guest });
        const nc = '00000001';   // the newcomer (the smallest id of all, and must never count)
        // all guests: the smallest id sends a town event
        expect(stateSender(P('a0000000'), [P('b0000000'), P('c0000000'), P(nc)], nc)).toBe('tev');
        expect(stateSender(P('b0000000'), [P('a0000000'), P('c0000000'), P(nc)], nc)).toBeNull();
        // someone has an account: they DM, nobody else sends
        expect(stateSender(P('c0000000', false), [P('a0000000'), P('b0000000'), P(nc)], nc)).toBe('dm');
        expect(stateSender(P('a0000000'), [P('c0000000', false), P('b0000000'), P(nc)], nc)).toBeNull();
        expect(stateSender(P(nc), [P('a0000000')], nc)).toBeNull();
    });

    it('splits a long list of spawned cars to fit the server message cap', () => {
        const town = [0, 1, 2].map((i) => ({ x: 100 + i, y: 0, z: 39, yaw: 3.142, speed: 0, steer: 0 }));
        const spawned = Array.from({ length: 40 }, (_, i) => ({ owner: (i + 1).toString(16).padStart(8, '0'), color: '#43a047', x: -123.45, y: 0.5, z: 67.89, yaw: -2.345 }));
        const msgs = carsMessages({ town, spawned });
        expect(msgs.length).toBeGreaterThan(1);
        for (const m of msgs) expect(JSON.stringify(m).length).toBeLessThanOrEqual(950);
        const back = msgs.map((m) => readCarsMessage(m)!);
        expect(back[0]!.town.length).toBe(3);
        expect(back.slice(1).every((b) => b.town.length === 0)).toBe(true);
        expect(back.flatMap((b) => b.spawned).map((c) => c.owner)).toEqual(spawned.map((c) => c.owner));
        // addressed to one newcomer: anyone else ignores it
        const tev = carsMessages({ town, spawned: [] }, 1900, 'abcd0001');
        expect(readCarsMessage(tev[0]!, 'abcd0001')).not.toBeNull();
        expect(readCarsMessage(tev[0]!, 'ffff0000')).toBeNull();
    });
});
