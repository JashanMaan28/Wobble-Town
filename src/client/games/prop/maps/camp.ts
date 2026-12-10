// Pinecone Camp: a large outdoor map in a pine forest. The campfire circle with its tents, three bunk cabins, the
// mess hall, the picnic meadow, the lake with its dock and canoes, a lookout tower you can climb, and thick woods
// full of rocks, logs and bushes. The seekers wait in the ranger station.

import type { MaterialLib } from '../../../engine/materials';
import type { World } from '../../../engine/world';
import type { PropType } from '../props';
import { grid, makeKit, type PropMap } from './kit';
import type { MapDef } from './index';

const IDS = [
    'tent', 'log', 'stump', 'rock', 'bush', 'campfire', 'cooler', 'lantern', 'backpack', 'canoe', 'mushroom', 'bedroll', 'trailsign', 'firewood',
    'stove', 'pot', 'kettle', 'plates', 'burger', 'fridge',
    'table', 'chair', 'crate', 'barrel', 'box', 'bin', 'mug', 'books', 'ball', 'duck', 'teddy', 'drum', 'tyre',
] as const;

/** the lookout tower's platform */
const TOWER = 8;

type Rect = readonly [number, number, number, number];
const inR = (x: number, z: number, [a, b, c, d]: Rect, m = 0) => x > a - m && x < c + m && z > b - m && z < d + m;

function build(world: World, lib: MaterialLib, types: PropType[], lite: boolean): PropMap {
    const K = makeKit(world, lib, types, 2024);
    const { S, D, M, tex, cmat, wallX, wallZ, floor, slab, addProp, tryProp, scatter, onBox, stack, sign, R, rng } = K;
    const mLog = cmat('#a8693a', { map: tex.wood, tile: 5 }), mLogDark = cmat('#6b4426', { map: tex.wood, tile: 5 }), mRoof = cmat('#4f6b3a', { map: tex.shingle, tile: 6, noShadow: true });
    const mPlank = cmat('#c79a62', { map: tex.wood, tile: 4 }), mPath = cmat('#c9a77a', { map: tex.paving, tile: 10 }), mRanger = cmat('#7a8f5a', { map: tex.wood, tile: 5 });
    const mBunk = cmat('#8e5a34', { rough: 0.8 }), mBlanket = cmat('#d65a4a'), mBlanket2 = cmat('#4a7ad6');

    // the ground, the paths, the lake
    D(-240, -0.45, -240, 240, -0.08, 240, cmat('#8fbf5a', { map: tex.grass, tile: 18 }));
    floor(-3, 18, 3, 60, mPath); floor(-60, 9, 60, 15, mPath); floor(-50, -30, -44, 9, mPath); floor(50, 15, 56, 47, mPath);
    D(30, -0.3, -60, 80, 0.02, -12, M.water);
    D(30, -0.3, -13, 80, 0.05, -12, cmat('#d9c48a'));
    K.block(30, -60, 41, -14); K.block(49, -60, 80, -14); K.block(41, -60, 49, -40);
    S(41, 0, -40, 49, 0.6, -14, mPlank);
    for (const x of [41.2, 48.8]) for (let z = -38; z <= -16; z += 6) D(x - 0.3, -1, z - 0.3, x + 0.3, 1.6, z + 0.3, mLogDark);
    K.block(-82, -62, -80, 62); K.block(80, -62, 82, 62); K.block(-82, -62, 82, -60); K.block(-82, 60, 82, 62);
    // a wooden fence round the camp, the gate with its sign
    for (let x = -79; x <= 79; x += 4) if (Math.abs(x) > 5) D(x - 0.2, 0, 59.4, x + 0.2, 3.4, 59.8, mLogDark);
    D(-79, 2.6, 59.4, -5, 3, 59.8, mLog); D(5, 2.6, 59.4, 79, 3, 59.8, mLog);
    for (const x of [-5.5, 5.5]) S(x - 0.6, 0, 58.4, x + 0.6, 14, 59.6, mLogDark);
    D(-6.5, 12, 58.4, 6.5, 13, 59.6, mLog);
    sign(0, 10.5, 58.3, 10, 2.4, 'PINECONE CAMP', 'NO BEARS ALLOWED', '#4f6b3a', Math.PI);

    // the ranger station, where the seekers wait (door on its west side)
    wallX(37.5, 55, 77, mRanger, 12); wallX(56.5, 55, 77, mRanger, 12); wallZ(76.5, 37, 57, mRanger, 12);
    wallZ(55.5, 37, 57, mRanger, 12, [[44, 50]], 10.4);
    S(54.5, 12, 36.5, 77.5, 13, 57.5, mRoof);
    floor(56, 38, 76, 56, cmat('#b48a5a', { map: tex.wood, tile: 5 }), 0.05);
    const door = K.shutterAt(55.1, 0, 44, 55.9, 10.4, 50, ['#7a8f5a', '#5f7346']);
    sign(54.9, 11.2, 47, 8, 1.6, 'RANGER STATION', 'SEEKERS START HERE', '#4f6b3a', -Math.PI / 2);

    // the mess hall
    const HALL: Rect = [-66, -54, -36, -30];
    wallX(-54.5, -67, -35, mLog, 12); wallX(-29.5, -67, -35, mLog, 12, [[-54, -46]], 10);
    wallZ(-66.5, -55, -29, mLog, 12); wallZ(-35.5, -55, -29, mLog, 12);
    S(-67.5, 12, -55.5, -34.5, 13, -28.5, mRoof);
    floor(-66, -54, -36, -30, cmat('#d8b78a', { map: tex.wood, tile: 6 }), 0.05);
    K.lamps(-66, -54, -36, -30, 12, 12, cmat('#ffe6b0', { emissive: '#ffb347', ei: 0.9, noShadow: true }));
    sign(-50, 11, -29.1, 10, 1.6, 'MESS HALL', 'GRUB AT SIX', '#a8693a', 0);
    // the bunk cabins
    const CABINS = [-14, 6, 26];
    for (const [k, cz] of CABINS.entries()) {
        wallZ(-76.5, cz - 7, cz + 7, mLog, 11); wallX(cz - 6.5, -77, -61, mLog, 11); wallX(cz + 6.5, -77, -61, mLog, 11);
        wallZ(-61.5, cz - 7, cz + 7, mLog, 11, [[cz - 3, cz + 3]], 8.5);
        S(-78, 11, cz - 7.5, -60, 12, cz + 7.5, mRoof);
        floor(-76, cz - 6, -62, cz + 6, cmat('#c9a06a', { map: tex.wood, tile: 4 }), 0.05);
        for (const s of [-1, 1]) {
            const z0 = s < 0 ? cz - 5.8 : cz + 2.6, z1 = s < 0 ? cz - 2.6 : cz + 5.8;
            S(-75.8, 0, z0, -68, 2, z1, mBunk); D(-75.6, 2, z0 + 0.2, -68.2, 2.2, z1 - 0.2, k % 2 ? mBlanket2 : mBlanket);
            D(-75.8, 5.4, z0, -68, 5.8, z1, mBunk);
            for (const x of [-75.6, -68.2]) for (const z of [z0 + 0.2, z1 - 0.2]) D(x - 0.2, 2, z - 0.2, x + 0.2, 5.4, z + 0.2, mBunk);
            onBox(-75.8, z0, -68, z1, 2.2, ['bedroll', 'backpack', 'lantern', 'books', 'teddy', 'mug'], 3);
        }
        sign(-61, 9.6, cz, 6, 1.2, ['BEAR CABIN', 'OWL CABIN', 'FOX CABIN'][k]!, '', '#a8693a', Math.PI / 2);
    }
    // the lookout tower: a platform on posts, stairs up from the lake shore
    slab(56, -6, 70, 6, TOWER, mPlank);
    for (const x of [56.4, 69.6]) for (const z of [-5.6, 5.6]) S(x - 0.4, 0, z - 0.4, x + 0.4, TOWER - 0.6, z + 0.4, mLogDark);
    K.stairs('x', -6, -2, 40, 1, 10, TOWER / 10, 1.6, mPlank);
    S(56, TOWER, 5.7, 70, TOWER + 2, 6, mLogDark); S(56, TOWER, -6, 70, TOWER + 2, -5.7, mLogDark); S(69.7, TOWER, -6, 70, TOWER + 2, 6, mLogDark); S(56, TOWER, -2, 56.3, TOWER + 2, 6, mLogDark);
    for (const x of [56.2, 69.8]) for (const z of [-5.8, 5.8]) D(x - 0.2, TOWER + 2, z - 0.2, x + 0.2, TOWER + 7, z + 0.2, mLogDark);
    D(55.5, TOWER + 7, -6.5, 70.5, TOWER + 7.6, 6.5, mRoof);

    const ROOMS: Rect[] = [[54, 36, 80, 58], HALL, [-78, -22, -60, 34], [30, -60, 80, -12], [38, -8, 72, 8]];
    K.keepOut.push([54, 36, 80, 58], [-18, 32, 18, 52], [-7, 52, 7, 60], [44, 40, 56, 54], [-56, -30, -44, -24], [55, -7, 59, -1], [36, -7, 41, -1]);
    for (const cz of CABINS) K.keepOut.push([-64, cz - 3.5, -58, cz + 3.5]);

    // the pines, kept off the buildings, the paths, the lake and the camp in the middle
    const clear: Rect[] = [...ROOMS, [-20, 30, 20, 60], [-52, -10, 52, 34], [-6, -60, 6, 60], [-52, -32, -42, 10], [16, 20, 48, 56], [48, 12, 58, 50], [24, -46, 32, -18]];
    const spots: [number, number, number][] = [];
    for (let k = 0; k < 400 && spots.length < 60; k++) {
        const x = R(-78, 78), z = R(-58, 58), s = R(0.8, 1.25);
        if (clear.some((r) => inR(x, z, r, 3))) continue;
        if (spots.some(([a, b]) => Math.hypot(a - x, b - z) < 8)) continue;
        spots.push([x, z, s]);
    }
    K.pines(spots);
    K.trees([[-30, 40, 1.0], [30, -4, 0.9], [-36, -4, 1.1]], '#4f9b3a');

    // the campfire circle: logs to sit on, tents round it
    addProp('campfire', 0, 0, 22, 0);
    for (const [x, z, y] of [[0, 16.6, 0], [0, 27.4, 0], [-5.4, 22, Math.PI / 2], [5.4, 22, Math.PI / 2]] as const) addProp('log', x, 0, z, y);
    for (const [x, z] of [[-30, 2], [-30, 24], [-42, 13], [30, 2], [30, 24], [42, 13], [-16, -4], [16, -4]] as const) addProp('tent', x, 0, z, Math.atan2(-x, 22 - z) + Math.PI);
    addProp('firewood', 8, 0, 30, 0.3); addProp('cooler', -8, 0, 30, -0.4); stack('firewood', -10, 16, 2, 0.2);
    for (const [x, z] of [[-12, 8], [12, 8], [-46, 2], [46, 2]] as const) tryProp('trailsign', x, 0, z, Math.PI);
    scatter(['backpack', 'bedroll', 'lantern', 'cooler', 'stump', 'firewood', 'log', 'mug', 'ball', 'drum', 'bush'], 30, -50, -8, 50, 32);
    // the mess hall: the kitchen along the back, two long tables with benches of chairs
    S(-66, 0, -54, -52, 3.4, -51, mPlank); onBox(-66, -54, -52, -51, 3.4, ['pot', 'kettle', 'plates', 'mug', 'burger'], 6);
    for (const x of [-48.6, -44.4]) addProp('stove', x, 0, -52.4, 0);
    addProp('fridge', -38.2, 0, -52.4, 0);
    S(-62, 0, -44, -44, 2.8, -41, mPlank);
    onBox(-62, -44, -44, -41, 2.8, ['plates', 'burger', 'mug', 'lantern', 'pot', 'kettle'], 8);
    for (let x = -60; x <= -46; x += 4.8) { tryProp('chair', x, 0, -45.4, 0); tryProp('chair', x, 0, -39.6, Math.PI); }
    for (const [x, z] of [[-40, -36], [-54, -34]] as const) { const tb = tryProp('table', x, 0, z, 0); if (tb) K.onTop(tb, ['plates', 'burger', 'mug'], 2); }
    stack('crate', -63.6, -33, 2, 0.1); addProp('barrel', -38, -32, 0); addProp('cooler', -38.4, -47.5, Math.PI / 2);
    scatter(['crate', 'barrel', 'box', 'cooler', 'bin'], 4, -65, -50, -37, -31);
    // the bunk cabins' floors
    for (const cz of CABINS) scatter(['backpack', 'bedroll', 'lantern', 'teddy', 'books', 'ball', 'box', 'drum'], 5, -67.6, cz - 5.6, -62.6, cz + 5.6);
    // the picnic meadow: tables with lunch, coolers, bins
    for (const [x, z] of [[24, 28], [36, 28], [24, 42], [36, 42], [24, 54]] as const) {
        const tb = addProp('table', x, 0, z, 0);
        K.onTop(tb, ['plates', 'burger', 'mug', 'lantern'], 2);
        tryProp('chair', x - 2.8, 0, z, Math.PI / 2); tryProp('chair', x + 2.8, 0, z, -Math.PI / 2);
    }
    for (const [x, z] of [[18, 22], [46, 24]] as const) tryProp('bin', x, 0, z, 0);
    scatter(['cooler', 'ball', 'backpack', 'bush', 'stump', 'bin', 'lantern'], 10, 16, 20, 52, 58);
    // the lake shore: canoes, a dock with crates, ducks, the tower
    for (const [x, z, y] of [[54, -9.4, 0], [66, -9.6, 0.1], [28, -26, Math.PI / 2], [28, -40, Math.PI / 2 + 0.1]] as const) addProp('canoe', x, 0, z, y);
    tryProp('box', 43, 0.6, -38, 0.3); tryProp('crate', 46.6, 0.6, -37.6, 0);
    addProp('duck', 46.4, 0.6, -28, 0.4); addProp('duck', 36, 0, -10, 2); tryProp('barrel', 42, 0.6, -20, 0);
    scatter(['cooler', 'firewood', 'barrel', 'crate', 'backpack', 'lantern'], 5, 41, -1, 69, 5);
    scatter(['lantern', 'backpack', 'cooler', 'bedroll', 'books', 'box'], 7, 57, -5, 69, 5, TOWER);
    scatter(['rock', 'bush', 'stump', 'duck', 'log', 'tyre'], 10, 20, -12, 76.5, -7);
    // the woods: rocks, logs, stumps, bushes and mushrooms everywhere
    scatter(['rock', 'bush', 'bush', 'stump', 'log', 'mushroom', 'mushroom', 'firewood', 'trailsign', 'lantern', 'backpack', 'tent'], 70, -76.5, -57, 32, -10);
    scatter(['rock', 'bush', 'stump', 'log', 'mushroom', 'tent', 'cooler'], 34, -58, 30, -20, 58);
    scatter(['rock', 'bush', 'stump', 'log', 'mushroom', 'firewood'], 24, -76.5, 34, 76.5, 58);
    scatter(['rock', 'bush', 'stump', 'mushroom', 'log'], 20, -58, -28, -20, 9);
    scatter(['rock', 'bush', 'stump', 'mushroom', 'log', 'barrel'], 14, 58, 8, 76.5, 36);

    const poi: ([number, number] | [number, number, number])[] = [
        [0, 22], [-20, 14], [20, 14], [-36, 10], [36, 10], [-30, -10], [30, -10], [-50, -32], [-39, -40], [-52, -48], [-68, -14], [-68, 6], [-68, 26],
        [30, 36], [40, 50], [-40, 46], [-60, 50], [60, 26], [70, 20], [-20, -40], [0, -50], [20, -30], [-30, -52], [45, -30], [50, -9], [62, 0, TOWER], [66, 3, TOWER],
    ];
    return K.finish({
        id: 'camp', bounds: { x0: -79.5, x1: 79.5, z0: -59.5, z1: 59 }, floors: [0, TOWER], poi,
        inStart: (x, z) => x > 56 && z > 38 && z < 56,
        hiderSpawn: grid(-14, 0, 36, 6, 5.6, 6), seekerSpawn: grid(60, 0, 41, 3, 4.6, 4.4),
        hiderYaw: Math.PI, seekerYaw: -Math.PI / 2, view: [0, 40, 80], fallback: 'mushroom',
        light: {
            top: '#5fa0e0', bot: '#ffe2b8', gnd: '#5a6a3a', fog: '#cfe2d6', near: 200, far: 900, sun: '#ffe2b0', sunInt: 2.2, elev: 0.8, az: 1.1,
            hemiSky: '#e0efff', hemiGnd: '#6a7a4a', hemi: 1.1, env: 0.75, exposure: 1.0, bloom: [0.22, 1.0],
        },
    }, door);
}

export const camp: MapDef = { ids: IDS, build };
