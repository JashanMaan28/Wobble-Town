// Wobble Mart: a large supermarket. Seven long aisles of shelves, the checkouts by the doors, the fruit and veg
// stands, the bakery, a row of freezers along the back, and the car park full of carts. The seekers wait in the
// stockroom at the back.

import type { MaterialLib } from '../../../engine/materials';
import type { World } from '../../../engine/world';
import type { PropType } from '../props';
import { grid, makeKit, type PropMap } from './kit';
import type { MapDef } from './index';

const IDS = [
    'cart', 'basket', 'melon', 'cereal', 'can', 'milk', 'bread', 'bananas', 'soda', 'cheese', 'wetsign', 'eggs', 'detergent', 'veggies',
    'fridge', 'cake', 'plates', 'pot', 'kettle', 'toaster',
    'teddy', 'ball', 'duck', 'drum', 'mug', 'books', 'plant', 'cactus', 'box', 'crate', 'barrel', 'cone', 'bin', 'table', 'chair', 'lamp', 'tyre',
] as const;

function build(world: World, lib: MaterialLib, types: PropType[]): PropMap {
    const K = makeKit(world, lib, types, 4417);
    const { S, D, M, tex, cmat, wallX, wallZ, floor, addProp, tryProp, scatter, onTop, onBox, stack, sign, R, rng } = K;
    const mWall = cmat('#eaf6ef', { map: tex.plaster, tile: 8, noShadow: true }), mOut = cmat('#ffffff', { map: tex.brick, tile: 9, noShadow: true });
    const mRoof = cmat('#7d848e', { rough: 0.9, noShadow: true }), mShelf = cmat('#e9edf1', { metal: 0.2, rough: 0.5 }), mGreen = cmat('#27ae60', { rough: 0.5 });
    const mRed = cmat('#e74c3c', { rough: 0.5 }), mBelt = cmat('#2b2e35', { rough: 0.7 }), mCrate = cmat('#c58c52', { map: tex.wood, tile: 4 }), mFreeze = cmat('#dfe9f2', { metal: 0.3, rough: 0.4 });
    const mIce = cmat('#bfe8ff', { opacity: 0.45, rough: 0.05, noShadow: true });

    // ground, floors, the shell with its glass front
    D(-220, -0.45, -220, 220, -0.08, 220, cmat('#ffffff', { map: tex.grass, tile: 18 }));
    floor(-76, 30, 76, 58, M.asphalt);
    floor(-70, -50, 70, 30, cmat('#ffffff', { map: tex.tile, tile: 6 }));
    floor(50, -50, 70, -28, cmat('#d6d8db', { map: tex.sidewalk, tile: 10 }), 0.05);
    floor(22, -10, 68, 28, cmat('#cfe8c4', { map: tex.tile, tile: 5 }), 0.03);
    for (let x = -72; x <= 72; x += 9) if (Math.abs(x) > 18) D(x, 0, 40, x + 0.4, 0.04, 54, M.white);
    wallX(-50.5, -71, 71, mOut, 18); wallZ(-70.5, -50, 30, mOut, 18); wallZ(70.5, -50, 30, mOut, 18);
    wallX(30.5, -71, 71, mOut, 18, [[-10, 10]], 11);
    for (const [a, b] of [[-69, -12], [12, 69]] as const) { D(a, 3, 30.95, b, 10, 31.15, M.glass); D(a, 3, 29.85, b, 10, 30.05, M.glass); }
    D(-71, 11, 31, 71, 12.4, 31.6, mGreen);
    S(-71, 18, -51, 71, 19.5, 31, mRoof);
    K.lamps(-70, -50, 70, 30, 18, 16);
    sign(0, 15, 31.7, 30, 4.4, 'WOBBLE MART', 'FRESH · CHEAP · OPEN LATE', '#27ae60', 0);
    K.block(-78, -56, -76, 60); K.block(76, -56, 78, 60); K.block(-78, -56, 78, -54); K.block(-78, 58, 78, 60);

    // the stockroom, where the seekers wait
    wallZ(50, -50, -28, mWall, 18, [[-42, -36]], 10.4); wallX(-28, 50, 70, mWall, 18);
    const door = K.shutterAt(49.6, 0, -42, 50.4, 10.4, -36);
    sign(49.4, 12, -39, 8, 1.6, 'STAFF ONLY', 'SEEKERS START HERE', '#c0392b', -Math.PI / 2);

    K.keepOut.push([-12, 22, 12, 58], [44, -44, 50, -34], [-18, 34, 18, 50]);

    // the aisles: seven rows of shelves, each split by a cross aisle
    const AISLES: [number, string, string, readonly string[]][] = [
        [-60, 'BREAKFAST', '#e67e22', ['cereal', 'cereal', 'milk', 'can', 'eggs', 'bread']],
        [-48, 'DRINKS', '#2e86de', ['soda', 'soda', 'milk', 'can', 'soda']],
        [-36, 'HOUSEHOLD', '#8e44ad', ['detergent', 'detergent', 'box', 'can', 'detergent']],
        [-24, 'TINS & JARS', '#c0392b', ['can', 'can', 'soda', 'cereal', 'cheese']],
        [-12, 'KITCHEN', '#16a085', ['pot', 'kettle', 'toaster', 'plates', 'mug']],
        [0, 'TOYS', '#ff5f7e', ['teddy', 'ball', 'duck', 'drum', 'teddy']],
        [12, 'HOME', '#7b2ff7', ['books', 'mug', 'cactus', 'plant', 'books']],
    ];
    for (const [cx, name, col, th] of AISLES) {
        K.shelfZ(cx, -42, -18, 3.4, th, [0.75, 0.75, 0.65, 0.35], mShelf, cmat(col));
        K.shelfZ(cx, -10, 10, 3.4, th, [0.75, 0.75, 0.65, 0.35], mShelf, cmat(col));
        sign(cx, 13.5, -14, 9, 1.6, name, '', col, 0); sign(cx, 13.5, -14, 9, 1.6, name, '', col, Math.PI);
        D(cx - 0.1, 14.3, -14.1, cx + 0.1, 18, -13.9, M.metal);
    }
    // the aisles' floors: carts, baskets, wet floor signs, boxes of stock
    scatter(['cart', 'basket', 'wetsign', 'box', 'basket', 'cart'], 18, -68, -44, 18, 12);
    // freezers along the back wall, with fridges at the ends
    for (const [x0, x1] of [[-68, -44], [-40, -16], [-12, 12]] as const) {
        S(x0, 0, -49.6, x1, 3.2, -45.4, mFreeze); D(x0 + 0.3, 3.2, -49.3, x1 - 0.3, 3.4, -45.7, mIce);
        onBox(x0, -49.6, x1, -45.4, 3.4, ['milk', 'cheese', 'eggs', 'cake', 'soda'], 4);
    }
    for (const x of [-42, -14, 14.6]) addProp('fridge', x, 0, -48.4, 0);
    // the checkouts: belts and baskets, a row of carts by the door
    for (const x0 of [-60, -50, -40, -30, -20]) {
        S(x0, 0, 15, x0 + 2.6, 3, 23, mRed); D(x0 - 0.05, 3, 15.4, x0 + 2.65, 3.2, 22.6, mBelt);
        onBox(x0, 15, x0 + 2.6, 23, 3.2, ['cereal', 'soda', 'bread', 'can', 'bananas', 'eggs', 'milk', 'detergent'], 3);
        if (rng() < 0.7) tryProp('basket', x0 + 5, 0, 22, R(0, 6));
    }
    for (let x = 16; x <= 34; x += 3) addProp('cart', x, 0, 26.6, 0);
    for (const [x, z] of [[-14, 26], [14, 22], [-66, 27]] as const) tryProp('plant', x, 0, z, R(0, 6));
    tryProp('wetsign', 4, 0, 24, 0.3); addProp('lamp', 66, 0, 27, 0); tryProp('bin', -12, 0, 28.4, 0);
    scatter(['cart', 'basket', 'wetsign', 'box', 'bin'], 6, -68, 12, -12, 28);
    // fruit and veg: wooden stands piled with crates, melons in bins
    for (const [x0, z0] of [[28, -6], [28, 10], [46, -6], [46, 10]] as const) {
        S(x0, 0, z0, x0 + 12, 2.6, z0 + 6, mCrate);
        onBox(x0, z0, x0 + 12, z0 + 6, 2.6, ['veggies', 'melon', 'bananas', 'veggies', 'melon'], 5);
    }
    for (const [x, z] of [[62, -2], [62, 6], [62, 14], [62, 22]] as const) stack('veggies', x, z, 2, Math.PI / 2);
    scatter(['melon', 'veggies', 'basket', 'cart', 'bananas', 'wetsign'], 12, 24, -9, 58, 27);
    // the bakery: tables of bread and cake, a counter
    S(24, 0, -46, 46, 3.4, -42, cmat('#f0d9b5')); onBox(24, -46, 46, -42, 3.4, ['bread', 'cake', 'bread', 'plates', 'cake'], 6);
    for (const [x, z] of [[28, -34], [40, -34], [28, -24], [40, -24]] as const) { const tb = addProp('table', x, 0, z, 0); onTop(tb, ['bread', 'cake', 'bread', 'plates'], 3); }
    scatter(['bread', 'cart', 'basket', 'chair', 'box', 'wetsign'], 6, 22, -40, 46, -14);
    // the stockroom: stacks of crates and boxes
    for (const [x, z, n] of [[54, -47, 2], [60, -47, 3], [67, -47, 2]] as const) stack(n > 2 ? 'box' : 'crate', x, z, n, rng() < 0.5 ? 0 : 0.2);
    for (const [x, z] of [[66, -33], [62, -32]] as const) addProp('barrel', x, 0, z, 0);

    // the car park: cars, cart corrals, carts, cones and bins
    const car = (x: number, z: number, col: string) => {
        const m = cmat(col, { rough: 0.35, metal: 0.2 });
        S(x - 3.5, 1.2, z - 7, x + 3.5, 4.4, z + 7, m); S(x - 3, 4.4, z - 4, x + 3, 7.2, z + 3, m); D(x - 3.1, 4.8, z - 4.1, x + 3.1, 7, z + 3.1, M.glass);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) S(x + sx * 3.5 - 0.4, 0, z + sz * 4.6 - 1.2, x + sx * 3.5 + 0.4, 2.4, z + sz * 4.6 + 1.2, M.black);
    };
    car(-40, 46, '#3d8fe8'); car(-58, 46, '#f1c40f'); car(42, 47, '#e74c3c'); car(60, 45, '#ecf0f1');
    for (const x0 of [-30, 24]) { S(x0, 0, 50.6, x0 + 10, 3, 51, M.metal); S(x0, 0, 55.4, x0 + 10, 3, 55.8, M.metal); S(x0 + 9.6, 0, 50.6, x0 + 10, 3, 55.8, M.metal); addProp('cart', x0 + 2.4, 0, 53.2, Math.PI / 2); addProp('cart', x0 + 6.8, 0, 53.2, Math.PI / 2); }
    for (const [x, z] of [[-72, 33], [72, 33], [-20, 33], [20, 33]] as const) tryProp('bin', x, 0, z, 0);
    scatter(['cart', 'cart', 'cone', 'basket', 'box', 'bin', 'tyre', 'wetsign'], 18, -74, 33, 74, 57);
    K.trees([[-90, -20, 1.2], [90, 0, 1.1], [-88, 40, 1.0], [88, 50, 1.2], [-30, -66, 1.1], [30, -68, 1.0]]);

    const poi: [number, number][] = [
        [-66, -30], [-54, -30], [-42, -30], [-30, -30], [-18, -30], [-6, -30], [6, -30], [18, -30], [-54, 0], [-30, 0], [-6, 0], [18, 0], [-40, -14], [0, -14],
        [-40, -46], [0, -46], [-40, 26], [-10, 18], [34, 4], [52, 4], [34, 22], [56, 22], [34, -30], [44, -20], [-40, 40], [0, 44], [40, 40], [60, 54], [-60, 54],
    ];
    return K.finish({
        id: 'market', bounds: { x0: -75.5, x1: 75.5, z0: -49.5, z1: 57.5 }, floors: [0], poi,
        inStart: (x, z) => x > 50 && z < -28,
        hiderSpawn: grid(-15, 0, 37, 6, 6, 5.5), seekerSpawn: grid(54, 0, -36, 3, 5, -4.4),
        hiderYaw: Math.PI, seekerYaw: -Math.PI / 2, view: [0, 40, 70], fallback: 'can',
    }, door);
}

export const market: MapDef = { ids: IDS, build };
