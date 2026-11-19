// The Vehicles hub without a browser: a remote driver's samples move a town car, a remote passenger is drawn in
// their seat, a car left by a driver rolls on from their park event, and two people grabbing one car end the same way.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CameraRig } from '../../engine/camera';
import { World } from '../../engine/world';
import type { Character } from '../../engine/character';
import { TOWN_RENDER_DELAY_MS, TOWN_SAMPLE_MS, TOWN_SEND_MS } from '../../../shared/games';
import type { MoveSample } from '../../../shared/townMove';
import { MoveBuffer, type Pose } from '../move';
import type { Remote, Remotes } from '../remotes';
import { Vehicles } from './index';
import { parkEvent } from './vehicleNet';

function fakeChar(name: string) {
    const body = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, grounded: true, set(x: number, y: number, z: number) { this.x = x; this.y = y; this.z = z; } };
    return {
        name, body, yaw: 0, netState: null as string | null, netSpeed: 0, emote: null, dead: false, seat: null, cfg: { user: name },
        av: { root: new THREE.Group(), body: new THREE.Group() }, data: {} as Record<string, unknown>,
        get x() { return body.x; }, get y() { return body.y; }, get z() { return body.z; },
        snap() {}, place(x: number, y: number, z: number, yaw = 0) { body.set(x, y, z); this.yaw = yaw; },
        distanceTo(x: number, y: number, z: number) { return Math.hypot(body.x - x, body.y - y, body.z - z); },
    };
}

function setup() {
    const list = new Map<string, Remote>();
    const me = fakeChar('Me');
    const v = new Vehicles({
        root: new THREE.Group(), world: new World(), rig: new CameraRig(),
        remotes: { list, resend() {} } as unknown as Remotes,
        me: () => me as unknown as Character, engine: () => null, bots: () => [], dayK: () => 1, confetti() {},
    });
    v.build();
    const remote = (id: string, n: number, name: string): Remote => {
        const r = { id, p: { id, n, name, user: name, zone: 'town' }, ch: fakeChar(name), buf: new MoveBuffer(), avKey: '', seat: null } as unknown as Remote;
        list.set(id, r);
        return r;
    };
    return { v, me, list, remote };
}

/** a driver going along +x at 20 studs a second from (100, 39), in car `veh` */
function driveBatches(veh: number, n: number, st: 'drive' | 'ride' = 'drive', seat = 0) {
    let x = 100;
    const out = [];
    for (let k = 0; k < n; k++) {
        const samples: MoveSample[] = [];
        for (let i = 0; i < 3; i++) { x += 20 * TOWN_SAMPLE_MS / 1000; samples.push({ dt: i ? TOWN_SAMPLE_MS : 0, x, y: 0, z: 39, yaw: Math.PI / 2, st }); }
        out.push({ samples, veh, seat, spd: st === 'drive' ? 20 : 0 });
    }
    return out;
}

describe('cars online', () => {
    it('places a remote driver\'s car from their samples, in the past, like a character', () => {
        const { v, remote } = setup();
        const r = remote('ab12cd34', 1, 'Rita');
        const car = v.townCars[0]!;
        const bs = driveBatches(0, 12);
        const t0 = 10_000, pose: Pose = { x: 0, y: 0, z: 0, yaw: 0, st: 'idle', speed: 0, teleported: false };
        let prev = -1, k = 0;
        for (let t = t0; t < t0 + 12 * TOWN_SEND_MS; t += 16) {
            while (k < bs.length && t0 + k * TOWN_SEND_MS <= t) r.buf.push(bs[k++]!, t);
            v.frame(t, 0.016, 1);
            if (t > t0 + TOWN_RENDER_DELAY_MS + 100) {
                expect(car.netDriver).toBe(r);
                r.buf.sample(t, pose);
                expect(car.body.x).toBeCloseTo(pose.x, 5);       // exactly where their samples say
                expect(car.body.x).toBeGreaterThanOrEqual(prev - 1e-6);
                expect(car.body.speed).toBe(20);                 // the wheels turn from their speed
                prev = car.body.x;
            }
        }
        expect(prev).toBeGreaterThan(130);
        // the driver is drawn in the driver's seat (front right of the car)
        expect(v.remoteHook.place(r, pose, true, 0.016)).toBe(true);
        expect(r.ch.netState).toBe('drive');
        expect(Math.hypot(r.ch.body.x - car.drawn.x, r.ch.body.z - car.drawn.z)).toBeCloseTo(Math.hypot(1.3, 0.8), 3);
    });

    it('draws a passenger in their seat, and settles who sits where the same way for everyone', () => {
        const { v, remote } = setup();
        const d = remote('d0000000', 1, 'Dan'), a = remote('a0000000', 2, 'Ann'), b = remote('b0000000', 3, 'Bea');
        const t = 5000;
        d.buf.push(driveBatches(1, 1)[0]!, t);
        // two passengers ask for seat 2 at once: the smaller id gets it, the other the first free seat
        b.buf.push(driveBatches(1, 1, 'ride', 2)[0]!, t);
        a.buf.push(driveBatches(1, 1, 'ride', 2)[0]!, t);
        v.frame(t + 1000, 0.016, 1);
        const car = v.townCars[1]!;
        expect(car.seatOf.get('a0000000')).toBe(2);
        expect(car.seatOf.get('b0000000')).toBe(1);
        const pose: Pose = { x: 0, y: 0, z: 0, yaw: 0, st: 'idle', speed: 0, teleported: false };
        a.buf.sample(t + 1000, pose);
        expect(v.remoteHook.place(a, pose, true, 0.016)).toBe(true);
        expect(a.ch.netState).toBe('ride');
        const back = { x: 0, y: 0, z: 0 };
        car.seatFeet(2, back);
        expect([a.ch.body.x, a.ch.body.z]).toEqual([back.x, back.z]);
        expect(car.freeSeats()).toBe(1);
    });

    it('lets a car roll on from where its driver left it', () => {
        const { v, remote } = setup();
        const r = remote('ab12cd34', 1, 'Rita');
        const car = v.townCars[2]!;
        (v as unknown as { onEvent(f: string, d: unknown): void }).onEvent('ab12cd34', parkEvent(2, { x: 50, y: 0, z: 60, yaw: 0, speed: 10, steer: 0 }));
        expect(car.pendingPark).not.toBeNull();
        v.frame(performance.now() + TOWN_RENDER_DELAY_MS + 10, 0.016, 1);
        expect(car.body.x).toBe(50);
        for (let i = 0; i < 120; i++) v.fixedUpdate(1 / 60);
        expect(car.body.speed).toBe(0);
        expect(car.body.z).toBeGreaterThan(62);   // coasted on along +z
        void r;
    });

    it('gives a car two people grabbed at once to the smaller id, on both computers', () => {
        // on my computer I'm 'me' unless a net says otherwise: pretend my id is c0000000
        const { v, remote } = setup();
        (v as unknown as { net: unknown }).net = { id: 'c0000000', status: 'off', players: new Map() };
        const car = v.townCars[0]!;
        car.drivePrompt.act();
        expect(v.myCar).toBe(car);
        // someone with a bigger id claims it too: I keep it
        const big = remote('f0000000', 1, 'Fay');
        big.buf.push(driveBatches(0, 1)[0]!, 1000);
        v.frame(1100, 0.016, 1);
        expect(v.myCar).toBe(car);
        expect(car.netDriver).toBeNull();
        // someone with a smaller id claims it: they win, I'm out
        const small = remote('a0000000', 2, 'Ann');
        small.buf.push(driveBatches(0, 1)[0]!, 1000);
        v.frame(1200, 0.016, 1);
        expect(v.myCar).toBeNull();
        expect(car.winner).toBe('a0000000');
        expect(car.netDriver).toBe(small);
    });

    it('draws someone flying in a plane of their own colour, tilted with it, and takes it away when they land', () => {
        const { v, remote } = setup();
        const r = remote('ab12cd34', 1, 'Rita');
        const pose: Pose = { x: 10, y: 80, z: 20, yaw: 1, st: 'fly', speed: 90, teleported: false, veh: 50, seat: 0, spd: 90, pitch: 0.3, roll: -0.5 };
        expect(v.remoteHook.place(r, pose, true, 0.016)).toBe(true);
        expect(r.ch.netState).toBe('sit');
        expect([r.ch.body.x, r.ch.body.y, r.ch.body.z]).toEqual([10, 80, 20]);
        expect(v.planes.flyingRemote('ab12cd34')).toBe(true);
        v.remoteHook.after(r);
        expect(r.ch.av.root.rotation.order).toBe('YXZ');
        expect(r.ch.av.root.rotation.z).toBeLessThan(0);
        // landed and walking: no plane, upright again
        expect(v.remoteHook.place(r, { ...pose, st: 'walk', veh: -1 }, true, 0.016)).toBe(false);
        expect(v.planes.flyingRemote('ab12cd34')).toBe(false);
        expect(r.ch.av.root.rotation.z).toBe(0);
    });
});
