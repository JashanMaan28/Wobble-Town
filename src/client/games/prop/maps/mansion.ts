// Gloomwood Manor: a large haunted house on two floors, at dusk. Downstairs: the foyer with the grand staircase, the
// library, the dining hall, the ballroom, the parlour and the kitchen. Upstairs (round the gallery over the foyer):
// the bedroom, the attic, the long hall, the study and the nursery. Out front, the graveyard with its mausoleum.
// The seekers wait in the crypt behind the kitchen.

import type { MaterialLib } from '../../../engine/materials';
import type { World } from '../../../engine/world';
import type { PropType } from '../props';
import { grid, makeKit, type PropMap } from './kit';
import type { MapDef } from './index';

const IDS = [
    'candelabra', 'coffin', 'armchair', 'gclock', 'pumpkin', 'skull', 'cauldron', 'armour', 'ghostchair', 'piano', 'gravestone', 'potion', 'vase',
    'stove', 'pot', 'kettle', 'plates', 'cake',
    'bush', 'lantern', 'stump', 'mushroom', 'rock',
    'books', 'chair', 'table', 'sofa', 'lamp', 'plant', 'teddy', 'drum', 'duck', 'ball', 'crate', 'box', 'barrel', 'mug',
] as const;

/** the upper floor */
const UP = 14;

function build(world: World, lib: MaterialLib, types: PropType[], lite: boolean): PropMap {
    const K = makeKit(world, lib, types, 1313);
    const { S, D, tex, cmat, wallX, wallZ, floor, slab, addProp, tryProp, scatter, onTop, onBox, stack, sign, R, rng } = K;
    const mStone = cmat('#8a8098', { map: tex.brick, tile: 7, noShadow: true }), mPaper = cmat('#7d5a7a', { map: tex.plaster, tile: 8, noShadow: true });
    const mPaper2 = cmat('#4f6b5e', { map: tex.plaster, tile: 8, noShadow: true }), mWood = cmat('#ffffff', { map: tex.wood, tile: 6 });
    const mDark = cmat('#4a2e22', { rough: 0.8 }), mSlab = cmat('#5a3d2e', { map: tex.wood, tile: 6, noShadow: true }), mRoof = cmat('#3a3346', { rough: 0.9, noShadow: true });
    const mRug = cmat('#8e2a4a'), mGold = cmat('#d9b24a', { metal: 0.6, rough: 0.35 }), mRail = cmat('#2b2228', { rough: 0.6 }), mShelf = cmat('#5a3a28', { rough: 0.8 });
    const mGlow = cmat('#ffd58a', { emissive: '#ffb347', ei: 1.4, noShadow: true }), mWin = cmat('#2a2148', { emissive: '#ffcf6b', ei: 0.35, noShadow: true });
    const mFire = cmat('#ff7a1a', { emissive: '#ff5a00', ei: 1.6, noShadow: true }), mIron = cmat('#2b2e35', { metal: 0.5, rough: 0.5 });
    const lampsAt = (x0: number, z0: number, x1: number, z1: number, y: number) => K.lamps(x0, z0, x1, z1, y, 18, cmat('#ffe6b0', { emissive: '#ffb347', ei: 0.9, noShadow: true }));

    // the grounds: grass, a path to the door, an iron fence round the graveyard
    D(-200, -0.45, -200, 200, -0.08, 200, cmat('#6f8a5a', { map: tex.grass, tile: 18 }));
    floor(-5, 30, 5, 66, cmat('#b9b0a0', { map: tex.paving, tile: 6 }));
    for (let x = -63; x <= 63; x += 3) D(x - 0.15, 0, 65.4, x + 0.15, 4.2, 65.7, mIron);
    D(-63, 3.6, 65.4, 63, 3.9, 65.7, mIron); D(-63, 1.2, 65.4, 63, 1.4, 65.7, mIron);
    for (const x of [-63.5, 63.5]) for (let z = 31; z <= 65; z += 3) D(x - 0.15, 0, z - 0.15, x + 0.15, 4.2, z + 0.15, mIron);
    K.block(-66, -56, -64, 68); K.block(64, -56, 66, 68); K.block(-66, -56, 66, -54); K.block(-66, 66, 66, 68);

    // the house: stone walls, the floors, a dark roof
    floor(-60, -50, 60, 30, mWood);
    floor(-20, -10, 20, 30, cmat('#d9d2c4', { map: tex.checker, tile: 8 }));
    D(-8, 0, 0, 8, 0.05, 26, mRug); D(-16, 0, -46, 16, 0.05, -14, cmat('#c9a96a', { map: tex.wood, tile: 4 }));
    wallX(-50.5, -61, 61, mStone, 28); wallZ(-60.5, -50, 30, mStone, 28); wallZ(60.5, -50, 30, mStone, 28);
    wallX(30.5, -61, 61, mStone, 28, [[-5, 5]], 11);
    S(-61, 28, -51, 61, 29.5, 31, mRoof);
    for (const x of [-48, -36, 36, 48]) for (const y of [4, 18]) D(x - 3, y, 30.9, x + 3, y + 6, 31.2, mWin);
    for (const x of [-12, 12]) D(x - 3, 18, 30.9, x + 3, 24, 31.2, mWin);
    D(-6, 11, 30.9, 6, 12, 31.3, mDark);
    sign(0, 13.4, 31.3, 14, 2.2, 'GLOOMWOOD MANOR', 'KNOCK IF YOU DARE', '#3b2d6b', 0);
    // the upper floor (round a hole over the foyer) and the grand staircase up to the gallery
    slab(-60, -50, 60, -1.8, UP, mSlab); slab(-60, -1.8, -20, 30, UP, mSlab); slab(20, -1.8, 60, 30, UP, mSlab);
    const top = K.stairs('z', 13, 19, 27, -1, 18, UP / 18, 1.6, mDark);
    D(12.6, 0, top, 13, UP + 3.4, 27, mRail);
    S(-20, UP, -2.2, 13, UP + 3.4, -1.8, cmat('#9fd6f2', { opacity: 0.3, rough: 0.1, noShadow: true })); D(-20, UP + 3.4, -2.3, 13, UP + 3.7, -1.7, mRail);
    lampsAt(-60, -50, 60, -2, 13.4); lampsAt(-60, -2, -20, 30, 13.4); lampsAt(20, -2, 60, 30, 13.4); lampsAt(-60, -50, 60, 30, 28);

    // downstairs walls (doorways 8 wide, 11 high)
    const G = 13.4;
    wallZ(-20, -50, 30, mPaper, G, [[-34, -26], [4, 12]]);
    wallZ(20, -50, 30, mPaper2, G, [[-34, -26], [-9, -3]]);
    wallX(-10, -60, -20, mPaper, G, [[-44, -36]]);
    wallX(-10, -20, 20, mPaper, G, [[-6, 6]]);
    wallX(-10, 20, 60, mPaper2, G, [[36, 44]]);
    // the crypt behind the kitchen
    const mCrypt = cmat('#6a6470', { map: tex.brick, tile: 5 });
    wallX(-34, 44, 60, mCrypt, G, [[49, 55]], 10.4); wallZ(44, -50, -34, mCrypt, G);
    floor(44, -50, 60, -34, cmat('#5d5866', { map: tex.paving, tile: 5 }), 0.05);
    const door = K.shutterAt(49, 0, -34.4, 55, 10.4, -33.6, ['#4a4f57', '#2b2e35']);
    sign(52, 11.8, -33.4, 8, 1.6, 'THE CRYPT', 'SEEKERS START HERE', '#5a2a6a', 0);
    // upstairs walls
    wallZ(-20, -50, 30, mPaper2, 14, [[-34, -26], [-9, -3]], 11, UP);
    wallZ(20, -50, 30, mPaper, 14, [[-34, -26], [-9, -3]], 11, UP);
    wallX(-10, -60, -20, mPaper2, 14, [[-44, -36]], 11, UP);
    wallX(-10, -20, 20, mPaper2, 14, [[-6, 6]], 11, UP);
    wallX(-10, 20, 60, mPaper, 14, [[36, 44]], 11, UP);
    sign(-20.6, 12, 8, 7, 1.4, 'LIBRARY', '', '#5a2a6a', -Math.PI / 2); sign(20.6, 12, -6, 7, 1.4, 'PARLOUR', '', '#2e5a4a', Math.PI / 2);
    sign(0, 12.2, -9.4, 8, 1.4, 'BALLROOM', '', '#8e2a4a', 0);

    K.keepOut.push([-7, 24, 7, 66], [-22, 2, -18, 14], [18, -11, 22, -1], [-46, -12, -34, -8], [-8, -12, 8, -8], [34, -12, 46, -8], [-22, -36, -18, -24], [18, -36, 22, -24],
        [47, -37, 57, -32], [11, -3, 21, 28], [-20, -10, 20, -1.5]);
    const keepUp = [[-22, -10, -18, -2], [18, -10, 22, -2], [-46, -12, -34, -8], [-8, -12, 8, -8], [34, -12, 46, -8], [-22, -36, -18, -24], [18, -36, 22, -24]] as const;

    // ---------- downstairs ----------
    // the foyer: armour by the door, a clock, vases, little tables with candles
    for (const x of [-9, 9]) addProp('armour', x, 0, 27.6, Math.PI);
    addProp('gclock', -18.6, 0, 20, Math.PI / 2);
    for (const [x, z] of [[-17, 27], [-17, -6], [9, -6]] as const) addProp('vase', x, 0, z, R(0, 6));
    for (const [x, z] of [[-14, 14], [-14, 4]] as const) { const tb = addProp('table', x, 0, z, Math.PI / 2); onTop(tb, ['candelabra', 'skull', 'books', 'potion'], 2); }
    scatter(['ghostchair', 'pumpkin', 'vase', 'plant', 'candelabra', 'chair'], 8, -19, -1, 11, 28);
    // the library: bookshelves on the walls, armchairs round a table
    for (const [z0, z1] of [[-8, 8], [12, 28]] as const) K.shelfZ(-58.2, z0, z1, 2.4, ['books', 'books', 'skull', 'candelabra', 'potion', 'vase', 'books'], [0.8, 0.8, 0.7, 0.5], mShelf, mGold);
    K.shelfX(28.4, -56, -24, 2.4, ['books', 'books', 'skull', 'potion', 'books'], [0.8, 0.8, 0.7, 0.5], mShelf, mGold);
    { const tb = addProp('table', -40, 0, 10, 0); onTop(tb, ['books', 'candelabra', 'mug', 'skull'], 3); }
    for (const [x, z, y] of [[-40, 4.6, 0], [-40, 15.4, Math.PI], [-47, 10, Math.PI / 2]] as const) addProp('armchair', x, 0, z, y);
    addProp('lamp', -31, 0, 3, 0); addProp('gclock', -22, 0, -6, -Math.PI / 2);
    scatter(['books', 'armchair', 'ghostchair', 'vase', 'lamp', 'books', 'candelabra'], 8, -55, -8, -22, 26);
    // the dining hall: a long table with chairs, candles and cake
    S(-52, 0, -33, -28, 3, -27, mDark); D(-52.2, 3, -33.2, -27.8, 3.2, -26.8, cmat('#f2ead8'));
    onBox(-52, -33, -28, -27, 3.2, ['candelabra', 'plates', 'cake', 'candelabra', 'mug', 'skull', 'potion'], 10);
    for (let x = -50; x <= -30; x += 4) { tryProp('chair', x, 0, -34.6, 0); tryProp('chair', x, 0, -25.4, Math.PI); }
    for (const x of [-56, -24]) addProp('armour', x, 0, -48.6, 0);
    for (const [x, z] of [[-58, -12], [-58, -48], [-22.5, -12.5]] as const) addProp('vase', x, 0, z, 0);
    addProp('gclock', -58.6, 0, -30, Math.PI / 2);
    scatter(['chair', 'ghostchair', 'candelabra', 'pumpkin', 'vase', 'crate'], 8, -58, -48, -22, -12);
    // the ballroom: the piano, covered chairs round the edge, armour
    addProp('piano', 0, 0, -48.4, 0); tryProp('chair', 0, 0, -45.4, Math.PI);
    for (const x of [-16, -11, 11, 16]) addProp('armour', x, 0, -11.8, Math.PI);
    for (let z = -44; z <= -13; z += 7) for (const [x, zz, y] of [[-17.8, z, Math.PI / 2], [17.8, z + 3, -Math.PI / 2]] as const) if (zz < -37 || (zz > -23 && zz < -15)) addProp('ghostchair', x, 0, zz, y);
    for (const [x, z] of [[-12, -30], [10, -24], [4, -38]] as const) addProp('pumpkin', x, 0, z, R(0, 6));
    scatter(['ghostchair', 'candelabra', 'pumpkin', 'vase', 'gclock'], 6, -15, -46, 15, -14);
    // the parlour: a fireplace, the sofa and armchairs, a second piano, the clock
    S(56, 0, 6, 60, 8, 18, mStone); D(55.8, 0.4, 8.5, 56.2, 4.6, 15.5, mFire); D(55, 8, 5.6, 60, 8.6, 18.4, mDark);
    addProp('sofa', 44, 0, 12, -Math.PI / 2);
    for (const [x, z, y] of [[50, 4, -Math.PI / 4], [50, 20, -Math.PI * 3 / 4]] as const) addProp('armchair', x, 0, z, y);
    { const tb = addProp('table', 50, 0, 12, Math.PI / 2); onTop(tb, ['candelabra', 'mug', 'books', 'skull'], 3); }
    addProp('piano', 34, 0, 28.4, Math.PI); addProp('gclock', 58.6, 0, 26, -Math.PI / 2); addProp('lamp', 26, 0, 27, 0);
    scatter(['vase', 'armchair', 'ghostchair', 'plant', 'lamp', 'candelabra', 'pumpkin'], 8, 22, -8, 54, 26);
    // the kitchen: stoves, the cauldron, pots and potions
    for (let x = 24; x <= 40; x += 4.4) addProp('stove', x, 0, -48, 0);
    addProp('cauldron', 32, 0, -30, 0); D(31.2, 0, -30.8, 32.8, 0.2, -29.2, mFire);
    S(24, 0, -24, 40, 3.4, -20, mWood); onBox(24, -24, 40, -20, 3.4, ['pot', 'kettle', 'plates', 'potion', 'skull', 'cake', 'mug'], 8);
    K.shelfZ(58.2, -32, -12, 2.6, ['potion', 'pot', 'kettle', 'skull', 'plates', 'potion'], [0.7, 0.7, 0.6, 0.4], mShelf, mGold, [3.1, 5.9]);
    stack('barrel', 22, -40, 1); stack('crate', 39.5, -38, 2, 0.2);
    scatter(['pot', 'pumpkin', 'barrel', 'crate', 'cauldron', 'box'], 6, 22, -46, 52, -12);

    // ---------- upstairs ----------
    // the gallery and the long hall: armour, candles, a clock
    for (const x of [-16, -8, 8, 16]) tryProp('armour', x, UP, -48.6, 0);
    for (const x of [-14, 14]) tryProp('vase', x, UP, -11.8, 0);
    addProp('gclock', 10, UP, -8.8, 0);
    K.keepOut.push(...keepUp.map((k) => [...k] as [number, number, number, number]));
    const up = (ids: readonly string[], n: number, x0: number, z0: number, x1: number, z1: number) => scatter(ids, n, x0, z0, x1, z1, UP);
    up(['ghostchair', 'candelabra', 'vase', 'armour', 'pumpkin', 'chair'], 10, -19, -48, 19, -12);
    // the bedroom: a four-poster bed, a coffin, an armchair, the dresser
    S(-58, UP, 14, -46, UP + 2.4, 28, mRug); S(-58.6, UP, 14, -58, UP + 7, 28, mDark);
    for (const [x, z] of [[-46.4, 14.4], [-46.4, 27.6], [-57.6, 14.4], [-57.6, 27.6]] as const) S(x - 0.4, UP, z - 0.4, x + 0.4, UP + 9, z + 0.4, mDark);
    addProp('coffin', -30, UP, 20, 0); addProp('armchair', -40, UP, 4, Math.PI); addProp('teddy', -50, UP + 2.4, 18, Math.PI / 2);
    S(-30, UP, 28, -22, UP + 3.4, 30, mDark); onBox(-30, 28, -22, 30, UP + 3.4, ['candelabra', 'vase', 'skull', 'potion'], 3);
    up(['candelabra', 'vase', 'ghostchair', 'lamp', 'books', 'teddy', 'pumpkin'], 9, -58, -8, -22, 27);
    // the attic: dust sheets, coffins, crates and old toys
    for (const [x, z] of [[-56, -46], [-48, -46], [-24, -46]] as const) stack('crate', x, z, 2, R(-0.2, 0.2), UP);
    addProp('coffin', -36, UP, -24, Math.PI / 2); addProp('coffin', -54, UP, -24, 0);
    up(['ghostchair', 'box', 'crate', 'pumpkin', 'drum', 'teddy', 'barrel', 'skull', 'armour'], 14, -58, -48, -22, -12);
    // the study: a desk, bookshelves, skulls and potions
    S(36, UP, 14, 46, UP + 3, 18, mDark); onBox(36, 14, 46, 18, UP + 3, ['books', 'skull', 'potion', 'candelabra', 'mug'], 5);
    addProp('armchair', 41, UP, 21.6, Math.PI);
    K.shelfZ(58.2, -6, 26, 2.4, ['books', 'books', 'skull', 'potion', 'vase', 'candelabra'], [0.8, 0.8, 0.7, 0.5], mShelf, mGold, [3.1, 5.9, 8.7], UP);
    up(['books', 'armchair', 'lamp', 'vase', 'candelabra', 'ghostchair'], 8, 22, -8, 54, 27);
    // the nursery: a cot, toys, a rocking chair under a sheet
    S(48, UP, -48, 58, UP + 2.6, -42, cmat('#d9c4e8')); for (const x of [48, 57.6]) S(x, UP + 2.6, -48, x + 0.4, UP + 4.4, -42, mDark);
    up(['teddy', 'teddy', 'duck', 'ball', 'drum', 'ghostchair', 'pumpkin', 'books', 'box'], 14, 22, -48, 46, -12);

    // ---------- the graveyard ----------
    K.trees([[-56, 36, 1.0], [-40, 60, 1.15], [54, 38, 1.1], [24, 64, 0.9], [-24, 50, 0.85]], '#5a4a6a', 0.75);
    if (!lite) K.trees([[-80, 0, 1.2], [80, 10, 1.1], [-78, -40, 1.3], [78, -44, 1.0], [0, -66, 1.2]], '#5a4a6a', 0.75);
    // the mausoleum
    const mMarble = cmat('#b9b4c4', { map: tex.plaster, tile: 6 });
    S(30, 0, 44, 46, 1, 58, mMarble); S(30, 1, 56, 46, 12, 58, mMarble); S(30, 1, 44, 31, 12, 58, mMarble); S(45, 1, 44, 46, 12, 58, mMarble);
    for (const x of [31, 45]) S(x - 0.6, 1, 43.4, x + 0.6, 12, 44.6, mMarble);
    S(29.4, 12, 43.4, 46.6, 13.4, 58.6, mMarble);
    addProp('coffin', 38, 1, 51, Math.PI / 2); addProp('candelabra', 33, 1, 54.6, 0); addProp('candelabra', 43, 1, 54.6, 0);
    K.keepOut.push([28, 42, 48, 60], [-17, 36, 17, 49]);
    for (const [x, z] of [[-7, 34], [7, 34], [-7, 52], [7, 52], [-7, 62], [7, 62]] as const) addProp('lantern', x, 0, z, 0);
    for (let k = 0; k < 30; k++) {
        const x = (k % 2 ? 1 : -1) * R(9, 60), z = R(33, 63);
        if (Math.abs(x) < 17 && z < 49) continue;
        if ((x > 27 && x < 49 && z > 41) || Math.abs(x) < 8) continue;
        tryProp('gravestone', x, 0, z, (rng() < 0.8 ? Math.PI : Math.PI + R(-0.3, 0.3)));
    }
    for (const [x, z] of [[-30, 40], [20, 60]] as const) tryProp('rock', x, 0, z, R(0, 6));
    scatter(['pumpkin', 'bush', 'lantern', 'stump', 'mushroom', 'gravestone', 'skull', 'rock'], 28, -62, 32, 62, 64);

    const poi: ([number, number] | [number, number, number])[] = [
        [0, 12], [-14, -4], [8, 20], [-40, 0], [-30, 20], [-50, 20], [-40, -20], [-40, -40], [-30, -30], [0, -30], [-10, -20], [10, -40], [36, 4], [46, 20], [30, -20], [36, -40], [40, -30],
        [0, -6, UP], [-10, -30, UP], [10, -20, UP], [-40, 0, UP], [-36, 20, UP], [-40, -30, UP], [-50, -20, UP], [40, 0, UP], [36, 20, UP], [34, -30, UP], [40, -20, UP],
        [-30, 46], [30, 40], [-50, 56], [50, 60], [0, 40], [38, 50],
    ];
    return K.finish({
        id: 'mansion', bounds: { x0: -63.5, x1: 63.5, z0: -49.5, z1: 65.2 }, floors: [0, UP, 1], navTop: UP + 1, poi,
        inStart: (x, z) => x > 44 && z < -34,
        hiderSpawn: grid(-14, 0, 40, 6, 5.6, 5.2), seekerSpawn: grid(47, 0, -47.5, 3, 4.4, 4.4),
        hiderYaw: Math.PI, seekerYaw: 0, view: [0, 34, 70], fallback: 'skull',
        light: {
            top: '#2c2350', bot: '#b9789a', gnd: '#3a3040', fog: '#4c3d66', near: 120, far: 620, sun: '#ffc39a', sunInt: 1.5, elev: 0.55, az: 2.3,
            hemiSky: '#c6b4ff', hemiGnd: '#5a4a52', hemi: 1.05, env: 0.6, exposure: 0.95, bloom: [0.35, 0.9],
        },
    }, door);
}

export const mansion: MapDef = { ids: IDS, build };
