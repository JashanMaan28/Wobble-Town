// The roulette table, built into the town with the casino (it's there whether or not a game is on): a mahogany table
// with a burgundy padded rail, the felt with the layout printed in gold, the wheel set into the east end (a wooden
// bowl with its ball track and brass diamonds, the turning head with 37 numbered pockets, frets, the cone and the
// brass turret), the ball, six red velvet chairs on gold stands, the croupier, and a brass lamp over it all.
//
// While no game drives it (IDLE.driven false) the wheel idles round from the town's frame hook, only when someone is
// near, with the ball lying in the last number's pocket. rouletteOf(town) gives the match the moving parts.

import * as THREE from 'three';
import { roundedBox } from '../../engine/avatar';
import type { TownBuildContext, TownScene } from '../../town/town';
import { addDealer } from '../casinokit/people';
import { feltCanvasRoulette, layoutCanvas, wheelCanvas } from './art';
import { BOARD_H, BOARD_W } from './board';
import { BALL_R, DEALER, FLOOR, GEO, LAY, layX, layZ, POCKET_R, RAIL, SEAT_Y, TABLE, TOP, TRACK_R, WHEEL_AT } from './geo';
import { IDLE as IDLE_SPEED, numberAngle } from './spin';
import { POCKETS } from './rules';

export interface RouletteProps {
    root: THREE.Group;
    /** the wheel's group, at its middle on the felt (doesn't turn) */
    bowl: THREE.Group;
    /** the turning head: rotation.y is the wheel's angle */
    rotor: THREE.Group;
    ball: THREE.Mesh;
    /** the lamp shades' glow (brighter while the wheel spins) */
    glow: THREE.MeshBasicMaterial;
}

/** the wheel when no game drives it: its angle `a` at `at` (seconds, performance clock), the ball in `n`'s pocket */
export const IDLE = { driven: false, a: 0, at: 0, n: 0 };

/** where the idle wheel is now */
export const idleAngle = (now = performance.now() / 1000): number => IDLE.a + IDLE_SPEED * (now - IDLE.at);

const built = new WeakMap<TownScene, RouletteProps>();
const asked = new WeakSet<TownScene>();

export const rouletteOf = (town: TownScene): RouletteProps | null => built.get(town) ?? null;

/** build the table into the town (once), with its croupier, and keep the wheel idling */
export function addTable(town: TownScene): void {
    if (asked.has(town)) return;
    asked.add(town);
    town.addBuilder((c) => {
        built.set(town, buildTable(c, town.engine?.quality === 'low'));
        addDealer(town, 'roulette', DEALER, 'Marco');
    });
    const hook = setInterval(() => {
        const eng = town.engine;
        if (!eng) return;
        clearInterval(hook);
        eng.onFrame(() => {
            const P = built.get(town);
            if (!P || IDLE.driven) return;
            const cam = town.camera.position, dx = cam.x - WHEEL_AT.x, dz = cam.z - WHEEL_AT.z;
            if (dx * dx + dz * dz > 110 * 110) return;
            const a = idleAngle();
            P.rotor.rotation.y = a;
            placeBall(P, a + numberAngle(IDLE.n), 0, 0);
        });
    }, 500);
}

/** the height of the bowl's surface (over the felt) at a distance from the wheel's middle */
export function surfaceAt(r: number): number {
    if (r >= 2.55) return 0.36;
    if (r >= 2.12) return 0.2 + (r - 2.12) / 0.43 * 0.16;
    return 0.15;
}

/** put the ball at angle `a` round the wheel (world), `r` 0..1 (in a pocket .. on the track), hopping `h` */
export function placeBall(P: RouletteProps, a: number, r: number, h: number): void {
    const rad = POCKET_R + (TRACK_R - POCKET_R) * r;
    P.ball.position.set(Math.cos(a) * rad, surfaceAt(rad) + BALL_R + h, -Math.sin(a) * rad);
}

function buildTable(c: TownBuildContext, low: boolean): RouletteProps {
    const W = c.world, lib = c.lib, F = FLOOR, T = TABLE;
    const own = <X extends { dispose(): void }>(x: X): X => lib.own(x);
    const std = (col: string, o: THREE.MeshStandardMaterialParameters = {}) => own(new THREE.MeshStandardMaterial({ color: col, ...o }));
    const tex = (cv: HTMLCanvasElement) => { const t = own(new THREE.CanvasTexture(cv)); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
    const seg = low ? 32 : 72;

    const wood = std('#5b2314', { roughness: 0.38 }), woodD = std('#34130a', { roughness: 0.5 });
    const gold = std('#e7b84c', { roughness: 0.28, metalness: 0.55, emissive: '#5a3c00', emissiveIntensity: 0.35 });
    const velvetRail = std('#6a0f24', { roughness: 0.92 }), velvet = std('#a3132f', { roughness: 0.88 });
    const silver = std('#e4ddcc', { roughness: 0.3, metalness: 0.5 });
    const glow = own(new THREE.MeshBasicMaterial({ color: '#fff1c4' }));

    const root = c.addMesh(new THREE.Group());
    /** a mesh that never moves, under `parent` */
    const put = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = root, o: { rx?: number; ry?: number; rz?: number; cast?: boolean } = {}) => {
        const mesh = new THREE.Mesh(g, m);
        mesh.position.set(x, y, z); mesh.rotation.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0);
        mesh.castShadow = o.cast ?? true; mesh.receiveShadow = true;
        parent.add(mesh);
        mesh.updateMatrix(); mesh.matrixAutoUpdate = false;
        return mesh;
    };
    const G = <X extends THREE.BufferGeometry>(g: X): X => own(g);

    // ---- the table: you can't walk through it; a mahogany cabinet with gold bands, the top, the padded rail ----
    W.solid(T.x0, F, T.z0, T.x1, TOP, T.z1, null);
    const cx = (T.x0 + T.x1) / 2, cz = (T.z0 + T.z1) / 2, lw = T.x1 - T.x0, ld = T.z1 - T.z0;
    W.deco(T.x0 + 0.7, F, T.z0 + 0.7, T.x1 - 0.7, TOP - 0.45, T.z1 - 0.7, c.cmat('#34130a', { rough: 0.5 }));
    const goldBox = c.cmat('#e7b84c', { rough: 0.3, metal: 0.5, emissive: '#5a3c00', ei: 0.35 });
    W.deco(T.x0 + 0.6, F, T.z0 + 0.6, T.x1 - 0.6, F + 0.16, T.z1 - 0.6, goldBox);
    W.deco(T.x0 + 0.62, TOP - 0.62, T.z0 + 0.62, T.x1 - 0.62, TOP - 0.5, T.z1 - 0.62, goldBox);
    // carved panels along the long sides, each framed in gold
    for (let x = T.x0 + 1.6; x < T.x1 - 2; x += 3.2) {
        for (const [z, dz] of [[T.z1 - 0.7, 1], [T.z0 + 0.7, -1]] as const) {
            const za = Math.min(z, z + dz * 0.06), zb = Math.max(z, z + dz * 0.06);
            W.deco(x, F + 0.45, za, x + 2.4, TOP - 0.85, zb, goldBox);
            W.deco(x + 0.1, F + 0.55, Math.min(z, z + dz * 0.1), x + 2.3, TOP - 0.95, Math.max(z, z + dz * 0.1), c.cmat('#5b2314', { rough: 0.38 }));
        }
    }
    put(G(roundedBox(lw, 0.45, ld, 0.14, 3)), wood, cx, TOP - 0.225, cz);
    // the felt, the printed layout, and a warm pool of lamplight on it
    const fw = lw - RAIL * 2, fd = ld - RAIL * 2;
    put(G(new THREE.PlaneGeometry(fw, fd)), std('#ffffff', { map: tex(feltCanvasRoulette()), roughness: 0.96 }), cx, TOP + 0.004, cz, root, { rx: -Math.PI / 2, cast: false });
    const PX = 112, lc = layoutCanvas(PX);
    const layW = lc.width / PX * LAY.cu, layD = lc.height / PX * LAY.cv;
    put(G(new THREE.PlaneGeometry(layW, layD)), own(new THREE.MeshStandardMaterial({ map: tex(lc), transparent: true, roughness: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 })),
        layX(BOARD_W / 2), TOP + 0.008, layZ(BOARD_H / 2), root, { rx: -Math.PI / 2, cast: false });
    if (!low) {
        const pool = document.createElement('canvas'); pool.width = pool.height = 256;
        const pg = pool.getContext('2d')!, gr = pg.createRadialGradient(128, 128, 8, 128, 128, 128);
        gr.addColorStop(0, 'rgba(255, 214, 140, 0.22)'); gr.addColorStop(1, 'rgba(255, 214, 140, 0)');
        pg.fillStyle = gr; pg.fillRect(0, 0, 256, 256);
        const poolM = own(new THREE.MeshBasicMaterial({ map: tex(pool), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
        put(G(new THREE.PlaneGeometry(fw, fd)), poolM, cx, TOP + 0.02, cz, root, { rx: -Math.PI / 2, cast: false });
    }
    // the padded rail, with gold piping on its inner edge
    const railH = 0.34, railY = TOP + 0.08;
    put(G(roundedBox(lw, railH, RAIL, 0.15, 3)), velvetRail, cx, railY, T.z0 + RAIL / 2);
    put(G(roundedBox(lw, railH, RAIL, 0.15, 3)), velvetRail, cx, railY, T.z1 - RAIL / 2);
    put(G(roundedBox(RAIL, railH, ld - RAIL * 2 + 0.1, 0.15, 3)), velvetRail, T.x0 + RAIL / 2, railY, cz);
    put(G(roundedBox(RAIL, railH, ld - RAIL * 2 + 0.1, 0.15, 3)), velvetRail, T.x1 - RAIL / 2, railY, cz);
    const pipeX = G(new THREE.BoxGeometry(fw, 0.05, 0.06)), pipeZ = G(new THREE.BoxGeometry(0.06, 0.05, fd));
    put(pipeX, gold, cx, TOP + 0.03, T.z0 + RAIL + 0.02, root, { cast: false }); put(pipeX, gold, cx, TOP + 0.03, T.z1 - RAIL - 0.02, root, { cast: false });
    put(pipeZ, gold, T.x0 + RAIL + 0.02, TOP + 0.03, cz, root, { cast: false }); put(pipeZ, gold, T.x1 - RAIL - 0.02, TOP + 0.03, cz, root, { cast: false });

    // ---- the wheel ----
    const bowl = new THREE.Group(); bowl.position.set(WHEEL_AT.x, TOP, WHEEL_AT.z); root.add(bowl);
    const lathe = (pts: [number, number][]) => G(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg));
    const R = WHEEL_AT.r;
    // the bowl: its outside and rim in dark mahogany, the ball track and the slope down to the head in lighter wood
    put(lathe([[R - 0.17, 0.55], [R - 0.11, 0.61], [R - 0.02, 0.6], [R + 0.02, 0.48], [R, 0.1], [R - 0.12, -0.02]]), std('#5b2314', { roughness: 0.38, side: THREE.DoubleSide }), 0, 0, 0, bowl);
    put(lathe([[2.1, 0.17], [2.55, 0.36], [R - 0.17, 0.36], [R - 0.17, 0.55]]), own(new THREE.MeshStandardMaterial({ color: '#a8693a', roughness: 0.3, side: THREE.DoubleSide })), 0, 0, 0, bowl, { cast: false });
    put(G(new THREE.TorusGeometry(R - 0.06, 0.035, 6, seg)), gold, 0, 0.61, 0, bowl, { rx: Math.PI / 2, cast: false });
    // brass diamonds on the slope, lying along it and across it by turns
    const dia = G(new THREE.OctahedronGeometry(0.1, 0));
    for (let k = 0; k < 8; k++) {
        const a = k * Math.PI / 4 + Math.PI / 8, r = 2.36;
        const d = put(dia, gold, Math.cos(a) * r, surfaceAt(r) + 0.04, -Math.sin(a) * r, bowl, { ry: a + (k % 2 ? Math.PI / 2 : 0), cast: false });
        d.scale.set(1.7, 0.55, 0.75); d.updateMatrix();
    }
    // the turning head
    const rotor = new THREE.Group(); bowl.add(rotor);
    const rotorPut = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, o: { rx?: number; ry?: number; rz?: number } = {}) => put(g, m, x, y, z, rotor, { ...o, cast: false });
    rotorPut(G(new THREE.CylinderGeometry(2.1, 2.0, 0.12, seg)), woodD, 0, 0.08, 0);
    const ringTex = tex(wheelCanvas(low ? 512 : 1024, 1.35 / 2.1, 1.78 / 2.1));
    rotorPut(G(new THREE.RingGeometry(1.35, 2.1, POCKETS * 2, 1)), std('#ffffff', { map: ringTex, roughness: 0.4 }), 0, 0.15, 0, { rx: -Math.PI / 2 });
    rotorPut(G(new THREE.TorusGeometry(2.1, 0.035, 6, seg)), gold, 0, 0.16, 0, { rx: Math.PI / 2 });
    rotorPut(G(new THREE.TorusGeometry(1.35, 0.04, 6, seg)), gold, 0, 0.17, 0, { rx: Math.PI / 2 });
    rotorPut(G(new THREE.TorusGeometry(1.78, 0.018, 4, seg)), silver, 0, 0.17, 0, { rx: Math.PI / 2 });
    // the frets between the pockets
    const frets = new THREE.InstancedMesh(G(new THREE.BoxGeometry(0.43, 0.09, 0.025)), silver, POCKETS);
    const mx = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
    for (let i = 0; i < POCKETS; i++) {
        const a = -(i + 0.5) * Math.PI * 2 / POCKETS, r = 1.565;
        mx.compose(new THREE.Vector3(Math.cos(a) * r, 0.195, -Math.sin(a) * r), q.setFromAxisAngle(up, a), one);
        frets.setMatrixAt(i, mx);
    }
    rotor.add(frets);
    // the cone, and the brass turret with its four arms
    rotorPut(lathe([[1.36, 0.14], [1.2, 0.21], [0.8, 0.37], [0.42, 0.5], [0.2, 0.54], [0, 0.545]]), std('#5b2314', { roughness: 0.35, side: THREE.DoubleSide }), 0, 0, 0);
    rotorPut(G(new THREE.TorusGeometry(0.8, 0.022, 4, seg)), gold, 0, 0.375, 0, { rx: Math.PI / 2 });
    rotorPut(G(new THREE.CylinderGeometry(0.1, 0.2, 0.5, 16)), gold, 0, 0.78, 0);
    rotorPut(G(new THREE.CylinderGeometry(0.2, 0.2, 0.07, 16)), gold, 0, 0.9, 0);
    rotorPut(G(new THREE.SphereGeometry(0.14, 16, 10)), gold, 0, 1.12, 0);
    rotorPut(G(new THREE.CylinderGeometry(0.05, 0.05, 0.22, 8)), gold, 0, 0.99, 0);
    const arm = G(new THREE.CylinderGeometry(0.035, 0.035, 1.5, 8)), knob = G(new THREE.SphereGeometry(0.075, 10, 8));
    rotorPut(arm, gold, 0, 0.9, 0, { rx: Math.PI / 2 });
    rotorPut(arm, gold, 0, 0.9, 0, { rz: Math.PI / 2 });
    for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2; rotorPut(knob, gold, Math.cos(a) * 0.75, 0.9, Math.sin(a) * 0.75); }
    // the ball (the match and the idle hook move it)
    const ball = new THREE.Mesh(G(new THREE.SphereGeometry(BALL_R, 16, 12)), std('#ffffff', { roughness: 0.15, emissive: '#ffffff', emissiveIntensity: 0.12 }));
    ball.castShadow = true;
    bowl.add(ball);

    // ---- the chairs: red velvet on gold stands; solid to bump into ----
    const baseG = G(new THREE.CylinderGeometry(0.75, 0.85, 0.12, 24)), colG = G(new THREE.CylinderGeometry(0.16, 0.2, 1.3, 12));
    const frameG = G(roundedBox(1.7, 0.14, 1.7, 0.05, 2)), cushG = G(roundedBox(1.62, 0.3, 1.62, 0.12, 3));
    const backG = G(roundedBox(1.4, 1.75, 0.22, 0.1, 3)), postG = G(new THREE.BoxGeometry(0.12, 2.2, 0.12)), topG = G(roundedBox(1.7, 0.16, 0.3, 0.06, 2));
    for (const S of GEO.seats) {
        const ch = new THREE.Group(); ch.position.set(S.x, F, S.z); ch.rotation.y = S.yaw; root.add(ch);
        put(baseG, gold, 0, 0.06, 0, ch);
        put(colG, gold, 0, 0.77, 0, ch);
        put(frameG, gold, 0, 1.43, 0, ch);
        put(cushG, velvet, 0, SEAT_Y - F - 0.15, 0, ch);
        put(backG, velvet, 0, 2.85, -0.8, ch);
        put(postG, gold, -0.76, 2.6, -0.82, ch); put(postG, gold, 0.76, 2.6, -0.82, ch);
        put(topG, gold, 0, 3.74, -0.82, ch);
        ch.updateMatrixWorld();
        W.solid(S.x - 0.9, F, S.z - 0.9, S.x + 0.9, SEAT_Y, S.z + 0.9, null);
        const bx = S.x - Math.sin(S.yaw) * 0.82, bz = S.z - Math.cos(S.yaw) * 0.82, hx = Math.abs(Math.cos(S.yaw)) * 0.8 + 0.12, hz = Math.abs(Math.sin(S.yaw)) * 0.8 + 0.12;
        W.solid(bx - hx, SEAT_Y, bz - hz, bx + hx, F + 3.8, bz + hz, null);
    }

    // ---- the lamp: a brass bar on chains over the table, three bell shades over the layout and a crown over the wheel ----
    const lampY = 12.6;
    const barG = G(roundedBox(lw - 3, 0.3, 0.5, 0.12, 2));
    put(barG, gold, cx, lampY, cz, root, { cast: false });
    const chainG = G(new THREE.CylinderGeometry(0.05, 0.05, 21.6 - lampY, 6));
    for (const x of [T.x0 + 2.5, T.x1 - 2.5]) put(chainG, gold, x, (lampY + 21.6) / 2, cz, root, { cast: false });
    const shadeG = G(new THREE.CylinderGeometry(0.45, 1.05, 0.85, low ? 12 : 24, 1, true)), bulbG = G(new THREE.SphereGeometry(0.3, 12, 8));
    const rodG = G(new THREE.CylinderGeometry(0.04, 0.04, 2.2, 6)), finG = G(new THREE.SphereGeometry(0.12, 10, 8));
    const shadeM = own(new THREE.MeshStandardMaterial({ color: '#e7b84c', roughness: 0.3, metalness: 0.55, emissive: '#5a3c00', emissiveIntensity: 0.35, side: THREE.DoubleSide }));
    const lamps: [number, number][] = [[layX(3.2), 1.25], [layX(7), 1.25], [layX(10.8), 1.25], [WHEEL_AT.x, 1.6]];
    for (const [x, s] of lamps) {
        put(rodG, gold, x, lampY - 1.1, cz, root, { cast: false });
        const sh = put(shadeG, shadeM, x, lampY - 2.4, cz, root, { cast: false }); sh.scale.setScalar(s); sh.updateMatrix();
        const b = put(bulbG, glow, x, lampY - 2.4 - 0.15 * s, cz, root, { cast: false }); b.scale.setScalar(s); b.updateMatrix();
        put(finG, gold, x, lampY + 0.25, cz, root, { cast: false });
    }
    // the crown over the wheel: a ring of little brass points
    const crownG = G(new THREE.ConeGeometry(0.09, 0.4, 6));
    for (let k = 0; k < 12; k++) { const a = k * Math.PI / 6; put(crownG, gold, WHEEL_AT.x + Math.cos(a) * 1.75, lampY - 1.75, cz + Math.sin(a) * 1.75, root, { cast: false }); }
    put(G(new THREE.TorusGeometry(1.75, 0.05, 6, 36)), gold, WHEEL_AT.x, lampY - 1.95, cz, root, { rx: Math.PI / 2, cast: false });

    return { root, bowl, rotor, ball, glow };
}
