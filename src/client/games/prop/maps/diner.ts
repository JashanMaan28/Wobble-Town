// Rosie's Diner: a small map. The dining room (booths along the windows, the counter with its stools, tables in the
// middle, a jukebox), the kitchen behind the counter, the storeroom, the party room, and the car park out front.
// The seekers wait in the walk-in freezer at the back of the storeroom.

import type { MaterialLib } from '../../../engine/materials';
import type { World } from '../../../engine/world';
import type { PropType } from '../props';
import { grid, makeKit, type PropMap } from './kit';
import type { MapDef } from './index';

const IDS = [
    'fridge', 'stove', 'pot', 'toaster', 'kettle', 'stool', 'milkshake', 'burger', 'ketchup', 'cake', 'jukebox', 'coffeepot', 'plates',
    'can', 'cereal', 'soda', 'milk', 'bread', 'eggs', 'wetsign',
    'table', 'chair', 'crate', 'box', 'barrel', 'bin', 'cone', 'tyre', 'plant', 'mug', 'ball', 'teddy', 'drum', 'lamp',
] as const;

function build(world: World, lib: MaterialLib, types: PropType[]): PropMap {
    const K = makeKit(world, lib, types, 1955);
    const { S, D, M, tex, cmat, wallX, wallZ, floor, addProp, tryProp, scatter, onTop, onBox, stack, sign, R, rng } = K;
    const mWall = cmat('#fff4e0', { map: tex.plaster, tile: 8, noShadow: true }), mOut = cmat('#f2a7b6', { map: tex.plaster, tile: 8, noShadow: true });
    const mTeal = cmat('#3bc4b4'), mRed = cmat('#e23b3b', { rough: 0.45 }), mTop = cmat('#f7f2ea'), mChrome = cmat('#c8ccd2', { metal: 0.6, rough: 0.3 });
    const mKitchen = cmat('#dfe6ea', { map: tex.tile, tile: 5 }), mShelf = cmat('#8a96a3', { metal: 0.3, rough: 0.5 }), mTrim = cmat('#ff9a3c', { rough: 0.5 });
    const mRoof = cmat('#7d848e', { rough: 0.9, noShadow: true }), mIce = cmat('#cfefff', { rough: 0.3 });

    // ground and floors
    D(-200, -0.45, -200, 200, -0.08, 200, cmat('#ffffff', { map: tex.grass, tile: 18 }));
    floor(-46, 14, 46, 36, M.asphalt);
    floor(-40, -12, 14, 14, cmat('#ffffff', { map: tex.checker, tile: 6 }));
    floor(-40, -30, 14, -12, mKitchen);
    floor(14, -30, 40, -8, cmat('#d6d8db', { map: tex.sidewalk, tile: 10 }));
    floor(14, -8, 40, 14, cmat('#ffffff', { map: tex.carpet, tile: 8 }));
    floor(30, -30, 40, -18, mIce, 0.05);
    for (let x = -36; x <= 40; x += 8) D(x, 0, 22, x + 0.4, 0.04, 32, M.white);
    // the shell: pink walls, a glass front with the door, a flat roof
    wallX(-30.5, -41, 41, mOut, 15);
    wallZ(-40.5, -30, 14, mOut, 15);
    wallZ(40.5, -30, 14, mOut, 15);
    wallX(14.5, -41, 41, mOut, 15, [[-4, 2]], 10);
    for (const [a, b] of [[-39, -6], [4, 12], [16, 39]] as const) { D(a, 3, 14.9, b, 10, 15.1, M.glass); D(a, 3, 13.9, b, 10, 14.1, M.glass); }
    D(-41, 0, 15, 41, 1.2, 15.4, mTeal); D(-41, 10, 15, 41, 11, 15.6, mTeal);
    S(-41, 15, -31, 41, 16.5, 15, mRoof);
    K.lamps(-40, -30, 40, 14, 15, 14);
    sign(-16, 13, 15.7, 22, 3.2, "ROSIE'S DINER", 'BURGERS · SHAKES · PIE', '#e23b3b', 0);
    // invisible walls: the diner and its car park are the whole map
    K.block(-48, -36, -46, 38); K.block(46, -36, 48, 38); K.block(-48, -36, 48, -34); K.block(-48, 36, 48, 38);

    // inside walls (kitchen, east wing, the freezer)
    wallX(-12, -40, 14, mWall, 15, [[-40, -33], [6, 14]], 10);
    wallZ(14, -30, 14, mWall, 15, [[-26, -20], [-1, 6]], 10);
    wallX(-8, 14, 40, mWall, 15, [[18, 25]], 10);
    wallX(-18, 30, 40, mIce, 15, [[32, 38]], 10.4);
    wallZ(30, -30, -18, mIce, 15);
    const door = K.shutterAt(32, 0, -18.4, 38, 10.4, -17.6, ['#d8f3ff', '#a9d8ee']);
    sign(35, 12, -17.4, 8, 1.6, 'WALK-IN FREEZER', 'SEEKERS START HERE', '#2e86de', 0);
    sign(17.5, 12.5, -12.6, 7, 1.4, 'STOREROOM', '', '#5d6670', Math.PI);
    sign(14.6, 11.6, 2.5, 7, 1.4, 'PARTY ROOM', '', '#8e44ad', Math.PI / 2);

    // keep these clear of scattered props: doors and spawns
    K.keepOut.push([-6, 10, 4, 40], [-24, 17, 6, 31], [30, -20, 40, -15], [12, -27, 16, -19], [12, -2, 16, 7], [-42, -14, -30, -10], [4, -14, 16, -10], [16, -10, 27, -6]);

    // the counter and its stools
    S(-30, 0, -9, 2, 3.4, -6, mRed); D(-30.2, 3.4, -9.2, 2.2, 3.6, -5.8, mTop);
    D(-30, 0.2, -6.05, 2, 0.5, -5.95, mChrome);
    onBox(-30, -9, 2, -6, 3.6, ['milkshake', 'ketchup', 'coffeepot', 'plates', 'mug', 'burger', 'cake'], 9);
    for (let x = -28; x < 2; x += 3.4) if (rng() < 0.85) addProp('stool', x, 0, -3.8, R(0, 6));
    // booths along the windows
    for (const a of [-38, -28, -18]) {
        for (const [x0, bx] of [[a, a], [a + 6, a + 7.4]] as const) { S(x0, 0, 6.4, x0 + 2, 1.8, 13.4, mRed); S(bx, 0, 6.4, bx + 0.6, 4.4, 13.4, mTeal); }
        const tb = addProp('table', a + 4, 0, 9.9, Math.PI / 2); onTop(tb, ['milkshake', 'burger', 'ketchup', 'plates', 'mug'], 3);
    }
    // tables in the middle, the jukebox, plants
    for (const [x, z] of [[-30, 1.6], [-18, 1.6], [-6, 1.6], [6, 1.6]] as const) {
        const tb = addProp('table', x, 0, z, 0); onTop(tb, ['milkshake', 'burger', 'ketchup', 'mug', 'plates'], 3);
        for (const dz of [-2.9, 2.9]) if (rng() < 0.85) tryProp('chair', x + R(-1, 1), 0, z + dz, dz > 0 ? Math.PI : 0);
    }
    addProp('jukebox', -38.6, 0, -2, Math.PI / 2); addProp('jukebox', 38.6, 0, 6, -Math.PI / 2);
    for (const [x, z] of [[-38, 3], [11, 12], [11, -9.5]] as const) tryProp('plant', x, 0, z, R(0, 6));
    tryProp('bin', -8, 0, 12.6, 0); tryProp('wetsign', 4.5, 0, 8, 0.5); addProp('lamp', 12, 0, 7.5, 0);
    scatter(['stool', 'chair', 'wetsign', 'bin', 'plant', 'box'], 6, -38, -4, 12, 5);

    // the kitchen: stoves and fridges along the walls, a prep island, a shelf of pots
    for (let x = -33.6; x <= -11; x += 4.4) addProp('stove', x, 0, -27.8, 0);
    for (const z of [-26, -22, -18]) addProp('fridge', -38.2, 0, z, Math.PI / 2);
    S(-26, 0, -22, -8, 3.4, -17, mChrome); D(-26.2, 3.4, -22.2, -7.8, 3.6, -16.8, mTop);
    onBox(-26, -22, -8, -17, 3.6, ['pot', 'kettle', 'toaster', 'plates', 'bread', 'eggs', 'milk', 'mug'], 9);
    K.shelfZ(4.5, -28, -16, 2.6, ['pot', 'plates', 'can', 'kettle', 'ketchup', 'cereal', 'soda', 'milk'], [0.7, 0.7, 0.6, 0.4], mShelf, mTrim, [3.1, 5.9]);
    tryProp('bin', -2, 0, -28, 0); tryProp('barrel', 8, 0, -28.4, 0); tryProp('wetsign', -4, 0, -14.5, 1.2);
    scatter(['pot', 'box', 'bin', 'wetsign', 'crate', 'milk'], 6, -36, -25, 8, -14);

    // the storeroom: shelves of food, crates and boxes
    K.shelfZ(21, -28, -13, 2.6, ['can', 'cereal', 'soda', 'milk', 'bread', 'eggs', 'box'], [0.8, 0.75, 0.65, 0.4], mShelf, mTrim, [3.1, 5.9, 8.7]);
    K.shelfZ(26.5, -28, -13, 2.6, ['can', 'cereal', 'soda', 'ketchup', 'plates', 'box'], [0.8, 0.75, 0.65, 0.4], mShelf, mTrim, [3.1, 5.9, 8.7]);
    stack('box', 38.2, -10.4, 3, Math.PI / 2); tryProp('barrel', 38.6, -14.5, 0);

    // the party room: tables with cake, toys, balloons
    for (const [x, z] of [[21, -2], [33, -1], [22, 9]] as const) {
        const tb = addProp('table', x, 0, z, 0); onTop(tb, ['cake'], 1); onTop(tb, ['milkshake', 'plates', 'mug', 'burger'], 2);
        for (const dz of [-2.9, 2.9]) if (rng() < 0.7) tryProp('chair', x + R(-1, 1), 0, z + dz, dz > 0 ? Math.PI : 0);
    }
    addProp('teddy', 34, 0, 12.6, Math.PI); addProp('teddy', 16.4, 0, -6.2, 0.6); addProp('drum', 28, 0, 12.4, 0); addProp('ball', 38.4, 0, -6.2, 0);
    scatter(['ball', 'ball', 'teddy', 'drum', 'box', 'plant', 'stool'], 10, 16, -7, 39, 13);

    // the car park: a car, a dumpster, cones, tyres, bins, a picnic table
    const mCar = cmat('#3d8fe8', { rough: 0.35, metal: 0.2 });
    S(20, 1.2, 22, 34, 4.4, 29, mCar); S(23, 4.4, 22.6, 31, 7.4, 28.4, mCar); D(23.2, 4.8, 22.4, 30.8, 7.0, 28.6, M.glass);
    for (const [x, z] of [[22.5, 21.8], [31.5, 21.8], [22.5, 29.2], [31.5, 29.2]] as const) S(x - 1.2, 0, z - 0.4, x + 1.2, 2.4, z + 0.4, M.black);
    S(-44, 0, 18, -36, 5, 24, cmat('#2f7a45')); D(-44.2, 5, 17.8, -35.8, 5.4, 24.2, cmat('#255f37'));
    S(34, 0, 31, 42, 2.6, 34, M.woodDark); S(34, 0, 29.4, 42, 1.6, 30.4, M.woodDark);
    for (const [x, z] of [[-33, 17.5], [-30, 17.6], [8, 17.6]] as const) tryProp('bin', x, 0, z, 0);
    for (let x = -40; x < 44; x += 9) if (rng() < 0.6) tryProp('cone', x + R(-1, 1), 0, 33.5, R(0, 6));
    stack('tyre', 43, 20, 2, 0); stack('crate', -40, 29, 2, 0.3); tryProp('barrel', -43, 27, 0); tryProp('barrel', -43, 31, 0);
    scatter(['cone', 'tyre', 'box', 'barrel', 'bin', 'crate', 'wetsign'], 10, -44, 16, 44, 34);
    K.trees([[-60, 0, 1.1], [60, -10, 1.0], [-58, 40, 1.2], [58, 42, 1.0], [0, -48, 1.15]]);

    const poi: [number, number][] = [[-30, -2], [-14, 4], [0, 8], [-30, 9], [-34, -20], [-18, -25], [0, -20], [20, -20], [26, -14], [22, 2], [33, 8], [-30, 26], [0, 28], [30, 25], [-40, 30], [38, 30]];
    return K.finish({
        id: 'diner', bounds: { x0: -45.5, x1: 45.5, z0: -29.5, z1: 35.5 }, floors: [0], poi,
        inStart: (x, z) => x > 30 && z < -18,
        hiderSpawn: grid(-22, 0, 19.5, 6, 4.6, 5.2), seekerSpawn: grid(32.5, 0, -28, 3, 2.8, 3.4),
        hiderYaw: Math.PI, seekerYaw: 0, view: [0, 32, 44], fallback: 'ketchup',
        light: { hemi: 1.25 },
    }, door);
}

export const diner: MapDef = { ids: IDS, build };
