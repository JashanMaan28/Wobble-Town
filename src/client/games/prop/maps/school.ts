// Wobble Elementary: a large school round one long hallway. North of it: two classrooms, the cafeteria and the gym
// (with bleachers to climb). South of it: the science lab, the library (with a balcony up a staircase), the front
// lobby with the trophy case, the art room and the music room. Out the front, the playground. The seekers wait in
// the teachers' lounge at the west end.

import type { MaterialLib } from '../../../engine/materials';
import type { World } from '../../../engine/world';
import type { PropType } from '../props';
import { grid, makeKit, type PropMap } from './kit';
import type { MapDef } from './index';

const IDS = [
    'desk', 'globe', 'trophy', 'bball', 'microscope', 'apple', 'abacus', 'pencils', 'tray', 'easel', 'bookcart', 'skeleton',
    'milk', 'plates', 'pot', 'backpack', 'bush', 'potion', 'piano', 'wetsign', 'skull',
    'books', 'chair', 'table', 'ball', 'cone', 'bin', 'plant', 'box', 'drum', 'mug', 'lamp', 'teddy', 'tyre', 'duck',
] as const;

/** the library balcony */
const BAL = 7;

function build(world: World, lib: MaterialLib, types: PropType[], lite: boolean): PropMap {
    const K = makeKit(world, lib, types, 8086);
    const { S, D, M, tex, cmat, wallX, wallZ, floor, slab, addProp, tryProp, scatter, onTop, onBox, stack, sign, R } = K;
    const mWall = cmat('#fdf3dc', { map: tex.plaster, tile: 8, noShadow: true }), mWall2 = cmat('#dcefff', { map: tex.plaster, tile: 8, noShadow: true });
    const mOut = cmat('#e8875a', { map: tex.brick, tile: 9, noShadow: true }), mRoof = cmat('#7d848e', { rough: 0.9, noShadow: true });
    const mLocker = cmat('#3d8fe8', { metal: 0.3, rough: 0.5 }), mWood = cmat('#c9965a', { map: tex.wood, tile: 5 }), mBoard = cmat('#2e5a46', { rough: 0.9 });
    const mShelf = cmat('#8e5a34', { rough: 0.8 }), mTrim = cmat('#ffcf3a', { rough: 0.5 }), mBench = cmat('#e9edf1', { rough: 0.4 }), mGlass = cmat('#bfe8ff', { opacity: 0.3, rough: 0.05, noShadow: true });

    // the ground, the playground, the floors
    D(-220, -0.45, -220, 220, -0.08, 220, cmat('#ffffff', { map: tex.grass, tile: 18 }));
    floor(-70, -58, 70, -30, M.asphalt);
    for (let x = -60; x <= 60; x += 20) D(x - 6, 0, -50, x + 6, 0.04, -49.6, M.yellow);
    floor(-70, -30, 70, 40, cmat('#f2ead8', { map: tex.tile, tile: 5 }));
    floor(-70, -5, 70, 5, cmat('#ffffff', { map: tex.checker, tile: 5 }), 0.03);
    floor(30, 5, 70, 40, cmat('#d9a45e', { map: tex.wood, tile: 6 }), 0.03);
    floor(-30, -30, 10, -5, cmat('#8e4a5a', { map: tex.carpet, tile: 6 }), 0.03);
    for (const [a, b] of [[-71, -40], [-40, 71]] as const) D(a, 0, -58.6, b, 3, -58.3, M.metal);
    K.block(-76, -64, -70.5, -30); K.block(70.5, -64, 76, -30); K.block(-76, -64, 76, -58.5);

    // the shell, the roof, the front doors
    wallX(40.5, -71, 71, mOut, 14); wallZ(-70.5, -31, 41, mOut, 14); wallZ(70.5, -31, 41, mOut, 14);
    wallX(-30.5, -71, 71, mOut, 14, [[13, 21]], 10);
    S(-71, 14, -31, 71, 15.5, 41, mRoof);
    for (const x of [-60, -42, -12, 30, 50, 62]) D(x - 4, 4, -31.1, x + 4, 10, -30.9, M.glass);
    sign(17, 12, -31.2, 14, 2.6, 'WOBBLE ELEMENTARY', 'HOME OF THE WOBBLERS', '#3d8fe8', Math.PI);
    K.lamps(-70, -30, 70, 40, 14, 14);
    // the hallway walls (doors 6 wide, 11 high) with lockers between the doors
    const north = [[-60, -54], [-30, -24], [-2, 6], [18, 24], [40, 48], [58, 64]] as const;
    const south = [[-66, -60], [-48, -42], [-22, -14], [0, 6], [12, 22], [28, 34], [52, 58]] as const;
    wallX(5, -70, 70, mWall, 14, north); wallX(-5, -70, 70, mWall, 14, south);
    const lockers = (z0: number, z1: number, doors: readonly (readonly [number, number])[], skip: (a: number, b: number) => boolean) => {
        let a = -70;
        for (const [d0, d1] of [...doors, [70, 70] as const]) { if (d0 - a > 3 && !skip(a, d0)) S(a + 0.5, 0, z0, d0 - 0.5, 7, z1, mLocker); a = d1; }
    };
    lockers(3.7, 4.5, north, () => false);
    lockers(-4.5, -3.7, south, (a, b) => b <= -60 || (a >= 6 && b <= 12) || a >= 58);
    // the rooms north of the hallway
    wallZ(-40, 5, 40, mWall2, 14, [[20, 26]]); wallZ(-10, 5, 40, mWall2, 14, [[28, 34]]); wallZ(30, 5, 40, mWall, 14, [[14, 20]]);
    // the rooms south of it
    wallZ(-56, -30, -5, mWall2, 14); wallZ(-30, -30, -5, mWall2, 14, [[-14, -8]]); wallZ(10, -30, -5, mWall, 14);
    wallZ(24, -30, -5, mWall, 14); wallZ(44, -30, -5, mWall2, 14, [[-20, -14]]);
    // the teachers' lounge, where the seekers wait
    const door = K.shutterAt(-66, 0, -5.4, -60, 10.4, -4.6, ['#c0392b', '#a93226']);
    sign(-63, 12.2, -4.4, 8, 1.6, "TEACHERS' LOUNGE", 'SEEKERS START HERE', '#c0392b', 0);
    for (const [x, t, c] of [[-57, 'CLASS 1A', '#3d8fe8'], [-27, 'CLASS 2B', '#27ae60'], [2, 'CAFETERIA', '#e67e22'], [44, 'GYM', '#c0392b']] as const) sign(x, 12.2, 4.4, 8, 1.4, t, '', c, Math.PI);
    for (const [x, t, c] of [[-45, 'SCIENCE LAB', '#8e44ad'], [-18, 'LIBRARY', '#8e4a5a'], [31, 'ART', '#ff5f7e'], [55, 'MUSIC', '#16a085']] as const) sign(x, 12.2, -4.4, 8, 1.4, t, '', c, 0);
    // the library balcony and its stairs
    slab(-30, -30, 10, -20, BAL, mWood);
    K.stairs('x', -20, -16, 6, -1, 9, BAL / 9, 1.6, mWood);
    S(-30, BAL, -20.3, -8.4, BAL + 2.2, -20, mTrim); S(-8.4, BAL, -16, -6.8, BAL + 2.2, -15.7, mTrim);
    // the gym: bleachers along the back, hoops at the ends
    K.stairs('z', 34, 66, 32, 1, 5, 0.8, 1.6, mBench);
    for (const x of [30.6, 69.4]) { D(x - 0.2, 9, 20, x + 0.2, 13, 26, M.white); D(x < 50 ? x : x - 1.6, 9.4, 22.4, x < 50 ? x + 1.6 : x, 9.6, 23.6, cmat('#ff7a1a')); }
    D(49.9, 0.04, 5, 50.1, 0.08, 40, M.white);

    K.keepOut.push([-68, -7, -58, -3], [-27, -60, -3, -38], [11, -34, 23, -26], [4, -21, 10, -15], [-9, -21, -5, -15], [33, 30, 67, 41]);
    for (const [a, b] of [...north, ...south]) K.keepOut.push([a - 1, 2, b + 1, 8], [a - 1, -8, b + 1, -2]);
    K.keepOut.push([-41.5, 19, -38.5, 27], [-11.5, 27, -8.5, 35], [28.5, 13, 31.5, 21], [-31.5, -15, -28.5, -7], [42.5, -21, 45.5, -13]);

    // ---------- the classrooms: rows of desks, the teacher's desk, a blackboard ----------
    for (const x0 of [-70, -40]) {
        D(x0 + 6, 4, 39.4, x0 + 24, 10, 39.6, mBoard); D(x0 + 6, 3.8, 39.2, x0 + 24, 4, 39.6, mWood);
        for (let c = 0; c < 4; c++) for (let r = 0; r < 3; r++) {
            const d = addProp('desk', x0 + 6 + c * 6, 0, 12 + r * 6, Math.PI);
            if (K.rng() < 0.5) onTop(d, ['apple', 'pencils', 'books', 'abacus', 'mug'], 1);
            tryProp('chair', x0 + 6 + c * 6, 0, 9.6 + r * 6, 0);
        }
        S(x0 + 9, 0, 32.5, x0 + 21, 3, 35.5, mWood); onBox(x0 + 9, 32.5, x0 + 21, 35.5, 3, ['apple', 'globe', 'books', 'pencils', 'mug', 'abacus', 'trophy'], 4);
        addProp('globe', x0 + 27, 0, 36, 0); addProp('easel', x0 + 3, 0, 34, Math.PI / 4); addProp('bookcart', x0 + 27.6, 0, 14, Math.PI / 2);
        scatter(['backpack', 'books', 'ball', 'globe', 'bin', 'plant', 'teddy', 'abacus', 'box'], 7, x0 + 1, 6, x0 + 29, 39);
    }
    // ---------- the cafeteria ----------
    S(-6, 0, 36, 26, 3.4, 39, cmat('#c8ccd2', { metal: 0.4, rough: 0.4 })); addProp('pot', 2, 3.4, 37.5, 0);
    onBox(-6, 36, 26, 39, 3.4, ['tray', 'milk', 'plates', 'apple', 'tray'], 8);
    for (const x of [-4, 8, 20]) {
        S(x, 0, 12, x + 3, 2.6, 32, mWood); onBox(x, 12, x + 3, 32, 2.6, ['tray', 'milk', 'apple', 'plates', 'mug'], 5);
        for (let z = 13.4; z <= 31; z += 4.8) { tryProp('chair', x - 1.4, 0, z, Math.PI / 2); tryProp('chair', x + 4.4, 0, z, -Math.PI / 2); }
    }
    stack('box', 27.2, 33.6, 2, 0); tryProp('bin', -8, 0, 7.6, 0); tryProp('bin', 28, 0, 7.6, 0); tryProp('wetsign', 14, 0, 8, 0.4);
    scatter(['tray', 'milk', 'bin', 'backpack', 'apple', 'chair', 'wetsign'], 6, -9, 6, 29, 34);
    // ---------- the gym ----------
    for (let k = 0; k < 5; k++) tryProp('bball', R(36, 64), 0.8 * (k + 1), 32.8 + 1.6 * k, 0);
    stack('box', 33, 8, 2, 0); addProp('cone', 40, 0, 16, 0); addProp('cone', 60, 0, 16, 0);
    scatter(['bball', 'bball', 'ball', 'cone', 'cone', 'box', 'backpack', 'tyre', 'trophy', 'drum'], 18, 32, 7, 68, 31);
    // ---------- the science lab ----------
    for (const z0 of [-26, -17]) { S(-52, 0, z0, -36, 3.2, z0 + 3, mBench); onBox(-52, z0, -36, z0 + 3, 3.2, ['microscope', 'potion', 'apple', 'globe', 'skull', 'books'], 5); }
    K.shelfX(-29.2, -54, -34, 1.6, ['potion', 'microscope', 'skull', 'books', 'globe'], [0.7, 0.6, 0.5], mShelf, mTrim, [3.1, 5.9]);
    addProp('skeleton', -54, 0, -8, Math.PI / 2); addProp('skeleton', -33, 0, -10, -Math.PI / 2);
    scatter(['microscope', 'potion', 'box', 'chair', 'bin', 'backpack', 'skull'], 6, -55, -14, -31, -6);
    // ---------- the library: shelves under and on the balcony, a reading corner ----------
    K.shelfX(-29.2, -29, 9, 1.6, ['books', 'books', 'globe', 'abacus', 'books'], [0.85, 0.85], mShelf, mTrim, [3.1]);
    K.shelfX(-29.2, -29, 9, 1.6, ['books', 'books', 'globe', 'trophy', 'books'], [0.85, 0.85, 0.7], mShelf, mTrim, [3.1], BAL);
    for (const x0 of [-28, -18]) K.shelfX(-10, x0, x0 + 8, 1.6, ['books', 'books', 'abacus', 'books', 'teddy'], [0.8, 0.8, 0.6], mShelf, mTrim, [3.1, 5.9]);
    { const tb = addProp('table', -20, 0, -23.6, 0); onTop(tb, ['books', 'globe', 'apple', 'mug', 'pencils'], 3); }
    addProp('bookcart', 0, 0, -8, 0); addProp('lamp', -27.8, 0, -7, 0); addProp('duck', 56, 0, -38, 0.5); addProp('plant', 8, 0, -7, 0);
    scatter(['books', 'bookcart', 'chair', 'teddy', 'backpack', 'globe', 'books'], 8, -29, -19, 9, -6);
    scatter(['books', 'globe', 'chair', 'teddy', 'lamp', 'books', 'backpack'], 8, -29, -27, 9, -21, BAL);
    // ---------- the lobby: the trophy case ----------
    S(21.6, 0, -27, 23.4, 3, -9, mWood); D(21.6, 3, -27, 23.4, 7.6, -9, mGlass); D(21.6, 7.6, -27, 23.4, 8, -9, mWood);
    onBox(21.6, -27, 23.4, -9, 3, ['trophy', 'trophy', 'bball', 'trophy'], 6);
    for (const [x, z] of [[12, -28.4], [12, -7]] as const) addProp('plant', x, 0, z, 0);
    scatter(['backpack', 'wetsign', 'bin', 'plant', 'trophy'], 4, 11, -28, 21, -6);
    // ---------- the art room ----------
    for (const [x, z] of [[28, -24], [36, -24], [28, -12], [40, -12]] as const) addProp('easel', x, 0, z, Math.PI + R(-0.4, 0.4));
    { S(29, 0, -20, 39, 2.8, -16, mWood); onBox(29, -20, 39, -16, 2.8, ['pencils', 'apple', 'mug', 'pencils', 'books'], 5); }
    scatter(['pencils', 'easel', 'chair', 'box', 'apple', 'teddy', 'bin'], 7, 25, -29, 43, -6);
    // ---------- the music room ----------
    addProp('piano', 57, 0, -28, 0); tryProp('chair', 57, 0, -25.2, Math.PI);
    for (const [x, z] of [[48, -12], [52, -12], [62, -12], [66, -12], [64, -20]] as const) tryProp(x > 60 && z < -15 ? 'drum' : 'chair', x, 0, z, Math.PI);
    scatter(['drum', 'drum', 'chair', 'trophy', 'books', 'box', 'lamp'], 8, 45, -29, 69, -6);
    // ---------- the hallway ----------
    for (const [x, z] of [[-69, 0], [69, 0]] as const) tryProp('plant', x, 0, z, 0);
    scatter(['bin', 'wetsign', 'backpack', 'trophy', 'bball', 'plant', 'bookcart', 'box'], 10, -55, -3.4, 69, 3.4);
    // ---------- the playground ----------
    S(-40, 0, -52, -36, 6, -48, cmat('#ff5f7e')); D(-36, 0, -51, -28, 6, -49, cmat('#ffcf3a'));
    for (const [x, z] of [[30, -50], [44, -50]] as const) { for (const sx of [-4, 4]) D(x + sx - 0.2, 0, z - 0.2, x + sx + 0.2, 9, z + 0.2, M.metal); D(x - 4, 9, z - 0.2, x + 4, 9.4, z + 0.2, M.metal); }
    D(50, 0, -42, 62, 0.4, -34, cmat('#f2d9a0', { map: tex.paving, tile: 4 }));
    K.trees([[-64, -40, 1.0], [64, -52, 1.1], [-56, -54, 0.9], [8, -55, 0.85]]);
    if (!lite) K.trees([[-90, 0, 1.2], [90, 10, 1.1], [-80, 60, 1.3], [80, 60, 1.2], [0, 70, 1.2]]);
    scatter(['ball', 'bball', 'cone', 'backpack', 'bush', 'bin', 'tyre', 'apple', 'duck', 'teddy'], 24, -69, -57, 69, -33);

    const poi: ([number, number] | [number, number, number])[] = [
        [-50, 0], [-20, 0], [10, 0], [40, 0], [64, 0], [-56, 22], [-26, 22], [-48, 36], [-14, 36], [2, 22], [14, 22], [26, 30], [40, 22], [60, 22], [50, 12],
        [-44, -20], [-44, -8], [-16, -14], [2, -12], [16, -18], [34, -20], [56, -18], [64, -8],
        [-20, -25, BAL], [0, -25, BAL], [-60, -45], [0, -36], [40, -42], [-30, -40],
    ];
    return K.finish({
        id: 'school', bounds: { x0: -69.5, x1: 69.5, z0: -58, z1: 39.5 }, floors: [0, BAL], poi,
        inStart: (x, z) => x < -56 && z < -5 && z > -30,
        hiderSpawn: grid(-24, 0, -48, 6, 5.6, 5.2), seekerSpawn: grid(-67, 0, -27, 3, 4.4, 4.4),
        hiderYaw: 0, seekerYaw: 0, view: [0, 44, -80], fallback: 'apple',
    }, door);
}

export const school: MapDef = { ids: IDS, build };
