// The Soggy Biscuit: a pirate ship tied up at a pier, on three levels. The hold (cargo, the gun deck, the brig), the
// main deck (masts, cannons, two hatches down), and the quarterdeck with the helm, over the captain's cabin. Off
// the gangplank, the pier with its harbour shack. The seekers wait in the brig, down in the bow.

import type { MaterialLib } from '../../../engine/materials';
import type { World } from '../../../engine/world';
import type { PropType } from '../props';
import { grid, makeKit, type PropMap } from './kit';
import type { MapDef } from './index';

const IDS = [
    'cannon', 'balls', 'chest', 'anchor', 'rope', 'lifebuoy', 'bucket', 'sack', 'bottle', 'helm', 'parrot', 'keg',
    'lantern', 'firewood', 'pot', 'kettle', 'plates', 'candelabra', 'skull',
    'barrel', 'crate', 'box', 'books', 'mug', 'table', 'chair', 'duck', 'drum', 'tyre',
] as const;

/** the main deck, the quarterdeck */
const DECK = 10, QD = 17;

function build(world: World, lib: MaterialLib, types: PropType[], lite: boolean): PropMap {
    const K = makeKit(world, lib, types, 1717);
    const { S, D, M, tex, cmat, wallX, wallZ, slab, addProp, tryProp, scatter, onTop, stack, sign, R } = K;
    const mHull = cmat('#7a4a2a', { map: tex.wood, tile: 5 }), mDeck = cmat('#c8995e', { map: tex.wood, tile: 7 }), mDark = cmat('#4a2e1c', { map: tex.wood, tile: 5 });
    const mPier = cmat('#9c7a54', { map: tex.wood, tile: 6 }), mSail = cmat('#f4ead2', { rough: 0.9 }), mRail = cmat('#3a2416', { rough: 0.7 }), mRed = cmat('#b8352e');
    const mGold = cmat('#d9b24a', { metal: 0.6, rough: 0.35 }), mBars = cmat('#3a3d44', { metal: 0.5, rough: 0.5 }), mSand = cmat('#f2d9a0', { map: tex.paving, tile: 8 });
    const warm = cmat('#ffe6b0', { emissive: '#ffb347', ei: 0.9, noShadow: true });

    // the sea (kept out of the hull), and invisible walls round the ship and the pier
    for (const [a, b, c, d] of [[-300, -300, 300, -17], [-300, 17, 300, 300], [-300, -17, -61, 17], [61, -17, 300, 17]] as const) D(a, 5.7, b, c, 6, d, M.water);
    D(-300, -0.4, -300, 300, -0.1, 300, mSand);
    K.block(-64, -20, 64, -17); K.block(-64, 17, -4, 22); K.block(4, 17, 64, 22); K.block(-64, -20, -61, 22); K.block(61, -20, 64, 22);
    K.block(-64, 22, -40, 48); K.block(40, 22, 64, 48); K.block(-64, 44, 64, 48);

    // the hull: sides up to the bulwarks, a tall stern, the bow
    wallX(-16.5, -61, 61, mHull, 13); wallX(16.5, -61, 61, mHull, DECK); wallX(16.5, -61, 61, mHull, 3, [[-4, 4]], 3, DECK);
    wallZ(-60.5, -17, 17, mHull, 22); wallZ(60.5, -17, 17, mHull, 13);
    for (const z of [-16.9, 16.9]) D(-61, 12.4, z - 0.15, 61, 13.2, z + 0.15, mGold);
    D(60.5, 11, -1, 78, 12, 1, mDark); D(61, 2, -8, 66, 13, 8, mHull);
    D(-61, 20, -17, -60, 22.6, 17, mGold);
    // the main deck, with two hatches down to the hold
    slab(-60, -16, 60, -4, DECK, mDeck); slab(-60, 4, 60, 16, DECK, mDeck);
    slab(-60, -4, -32.8, 4, DECK, mDeck); slab(-12, -4, 0, 4, DECK, mDeck); slab(20.8, -4, 60, 4, DECK, mDeck);
    K.stairs('x', -4, 4, 0, 1, 13, DECK / 13, 1.6, mDark);
    K.stairs('x', -4, 4, -12, -1, 13, DECK / 13, 1.6, mDark);
    for (const z of [-4.3, 4]) { S(0, DECK, z, 20.8, DECK + 2.2, z + 0.3, mRail); S(-32.8, DECK, z, -12, DECK + 2.2, z + 0.3, mRail); }
    S(-0.3, DECK, -4, 0, DECK + 2.2, 4, mRail); S(-12, DECK, -4, -11.7, DECK + 2.2, 4, mRail);
    // the quarterdeck over the captain's cabin, stairs up both sides
    slab(-60, -16, -36, 16, QD, mDeck);
    wallZ(-35.5, -16, 16, mDark, QD - DECK, [[-3, 3]], 6, DECK);
    for (const [a, b] of [[10, 15], [-15, -10]] as const) K.stairs('x', a, b, -21.6, -1, 9, (QD - DECK) / 9, 1.6, mDark, DECK);
    S(-36.3, QD, -10, -35.7, QD + 2, 10, mRail); S(-60, QD, -16, -36, QD + 2, -15.6, mRail); S(-60, QD, 15.6, -36, QD + 2, 16, mRail);
    sign(-35, 15.4, 0, 8, 1.4, "CAP'N'S CABIN", 'KNOCK FIRST', '#7a2e2e', Math.PI / 2);
    // the masts, the sails, the rigging
    for (const [x, h] of [[-6, 56], [34, 50]] as const) {
        S(x - 1, 0, -1, x + 1, h, 1, mDark);
        for (const [y0, y1, w] of [[18, 32, 13], [34, 46, 10]] as const) if (y1 < h) { D(x - 0.2, y1, -w - 0.5, x + 0.2, y1 + 0.6, w + 0.5, mDark); D(x + 0.3, y0, -w, x + 0.5, y1, w, mSail); }
        D(x - 2, h - 8, -2, x + 2, h - 7, 2, mDark);
    }
    D(-1.5, 52, -0.1, 1.5, 55, 0.1, cmat('#1a1a1a'));
    // the brig in the bow, where the seekers wait
    for (let z = -15.5; z <= 15.5; z += 1.5) if (Math.abs(z) > 3.4) D(47.8, 0, z - 0.12, 48.2, 9.4, z + 0.12, mBars);
    wallZ(48, -16, 16, cmat('#3a3d44', { opacity: 0.25, noShadow: true }), 9.4, [[-3, 3]], 9.4, 0, 0.6);
    const door = K.shutterAt(47.7, 0, -3, 48.3, 9.4, 3, ['#3a3d44', '#55585f']);
    sign(47.4, 8.4, 0, 6, 1.2, 'THE BRIG', 'SEEKERS START HERE', '#7a2e2e', -Math.PI / 2);
    K.lamps(-60, -16, 48, 16, 9.4, 14, warm); K.lamps(-60, -16, -36, 16, QD - 0.6, 12, warm);
    // the pier with the gangplank and the harbour shack
    S(-40, 0, 22, 40, DECK, 44, mPier); S(-4, 0, 17, 4, DECK, 22, mPier);
    for (const x of [-4, 3.7]) S(x, DECK, 17, x + 0.3, DECK + 2.2, 22, mRail);
    for (let x = -38; x <= 38; x += 8) for (const z of [22.4, 43.6]) D(x - 0.5, DECK, z - 0.5, x + 0.5, DECK + 1.4, z + 0.5, mDark);
    for (let x = -36; x <= 36; x += 12) { D(x - 0.15, DECK, 43.2, x + 0.15, DECK + 9, 43.5, mRail); D(x - 0.6, DECK + 9, 43, x + 0.6, DECK + 10, 43.7, warm); }
    wallX(29.5, 21, 37, mHull, 8, [[25, 31]], 6.4, DECK); wallX(42.5, 21, 37, mHull, 8, [], 11, DECK);
    wallZ(21.5, 29, 43, mHull, 8, [], 11, DECK); wallZ(36.5, 29, 43, mHull, 8, [], 11, DECK);
    S(20.5, DECK + 8, 28.5, 37.5, DECK + 9, 43.5, mRed);
    sign(28, DECK + 7.2, 28.9, 9, 1.4, 'HARBOUR SHOP', 'ROPE · RUM · PARROTS', '#2e6a8a', Math.PI);
    // far islands with palms
    if (!lite) {
        for (const [x, z, r] of [[-150, -120, 30], [170, -80, 24], [140, 160, 34], [-170, 120, 26]] as const) D(x - r, -0.4, z - r, x + r, 7, z + r, mSand);
        K.trees([[-150, -120, 1.2], [-140, -110, 1.0], [170, -80, 1.1], [140, 160, 1.3], [150, 170, 0.9], [-170, 120, 1.1]], '#3fa04a', 0.3);
    }

    // where the stairs come out, the doors, the spawns: no props
    K.keepOut.push([-1, -5, 22, 5], [-34, -5, -11, 5], [-38, -5, -32, 5], [-37, 8.5, -20, 16.5], [-37, -16.5, -20, -8.5], [46, -5, 50, 5], [-6, 11, 6, 22], [-27, 25, 8, 37], [24, 27, 32, 31]);

    // ---------- the hold ----------
    for (let x = -54; x <= 40; x += 11) for (const [z, y] of [[-13.8, Math.PI], [13.8, 0]] as const) tryProp('cannon', x, 0, z, y);
    for (const [x, z] of [[-40, -8], [-26, 8], [26, 8], [38, -8]] as const) tryProp('balls', x, 0, z, 0);
    for (const [x, z, n] of [[-57.6, -13.4, 2], [-57.6, 13.4, 2], [-52, -8, 2], [40, 13, 2]] as const) stack('crate', x, z, n, R(-0.1, 0.1));
    for (const [x, z] of [[-57.8, -6], [-57.8, -3.6], [-57.8, 6]] as const) stack('keg', x, z, 2, 0);
    for (const [x, z] of [[-30, -10], [-20, 10], [10, -10], [16, 10], [30, -10]] as const) tryProp('barrel', x, 0, z, 0);
    scatter(['sack', 'keg', 'barrel', 'chest', 'rope', 'bucket', 'bottle', 'box', 'firewood', 'balls', 'lantern', 'crate', 'skull'], 34, -58, -15, 46, 15);
    // ---------- the main deck ----------
    for (let x = -14; x <= 56; x += 9.5) for (const [z, y] of [[-13.6, Math.PI], [13.6, 0]] as const) if (z < 0 || Math.abs(x) > 7) tryProp('cannon', x, DECK, z, y);
    addProp('anchor', 57, DECK, -8, Math.PI / 2); addProp('anchor', 57, DECK, 8, Math.PI / 2);
    for (const [x, z] of [[-8, -6], [30, 6], [40, -6]] as const) tryProp('rope', x, DECK, z, 0);
    for (const x of [-28, 26]) { tryProp('lifebuoy', x, DECK, 15.4, 0); tryProp('lifebuoy', x + 4, DECK, -15.4, Math.PI); }
    tryProp('parrot', 32, DECK, 3, 0.4); tryProp('parrot', -30, DECK, -8, 2);
    scatter(['barrel', 'keg', 'bucket', 'rope', 'sack', 'balls', 'crate', 'bottle', 'chest', 'lantern', 'mug', 'parrot', 'drum'], 28, -32, -15, 58, 15, DECK);
    // ---------- the captain's cabin ----------
    { const tb = addProp('table', -48, DECK, 0, Math.PI / 2); onTop(tb, ['books', 'bottle', 'candelabra', 'mug', 'skull'], 3); }
    for (const [x, z, y] of [[-48, -4, 0], [-48, 4, Math.PI], [-52.6, 0, Math.PI / 2]] as const) tryProp('chair', x, DECK, z, y);
    addProp('chest', -58, DECK, -12, Math.PI / 2); addProp('chest', -58, DECK, 12, Math.PI / 2); addProp('candelabra', -40, DECK, -14.6, 0);
    addProp('books', -38.4, DECK, -7, 0.3); addProp('books', -58.6, DECK, 4, 1.2); addProp('parrot', -40, DECK, 13.4, Math.PI);
    scatter(['books', 'bottle', 'chest', 'candelabra', 'sack', 'keg', 'skull', 'lantern', 'plates'], 12, -59, -15, -37, 15, DECK);
    // ---------- the quarterdeck ----------
    addProp('helm', -46, QD, 0, -Math.PI / 2);
    for (const z of [-11, 11]) tryProp('cannon', -57, QD, z, -Math.PI / 2);
    scatter(['barrel', 'keg', 'rope', 'bucket', 'parrot', 'lantern', 'chest', 'sack', 'bottle'], 12, -59, -15, -37, 15, QD);
    // the harbour shop: a counter, shelves of junk
    K.shelfX(40.8, 22.6, 35.4, 2, ['bottle', 'rope', 'lantern', 'bucket', 'mug', 'parrot', 'skull'], [0.7, 0.7, 0.5], mDark, mGold, [3.1, 5.6], DECK);
    { S(22, DECK, 34, 30, DECK + 3.2, 36, mDark); K.onBox(22, 34, 30, 36, DECK + 3.2, ['bottle', 'mug', 'lantern', 'pot', 'kettle', 'parrot'], 3); }
    addProp('pot', 34.4, DECK, 37.8, 0); addProp('kettle', 23, DECK, 37.6, 1);
    // ---------- the pier ----------
    for (const [x, z, n] of [[-36, 40, 2], [-31, 40.6, 1], [12, 40, 2]] as const) stack('crate', x, z, n, R(-0.1, 0.1), DECK);
    for (const [x, z] of [[-38, 26], [38, 26]] as const) tryProp('anchor', x, DECK, z, 0);
    for (const x of [-30, -14, 14]) tryProp('lifebuoy', x, DECK, 43, Math.PI);
    scatter(['barrel', 'keg', 'crate', 'sack', 'rope', 'bucket', 'lantern', 'box', 'tyre', 'firewood', 'duck', 'bottle', 'balls'], 26, -39, 23, 39, 43, DECK);
    
    scatter(['sack', 'keg', 'barrel', 'box', 'rope', 'chest', 'plates'], 6, 22, 30, 36, 39, DECK);

    const poi: ([number, number] | [number, number, number])[] = [
        [-40, 0], [-50, -10], [-50, 10], [-20, -10], [-20, 10], [10, -12], [10, 12], [30, -6], [40, 6], [-6, 0],
        [-20, 0, DECK], [-30, 12, DECK], [10, 10, DECK], [10, -10, DECK], [40, 0, DECK], [52, 10, DECK], [52, -10, DECK], [-46, 6, DECK], [-44, -10, DECK],
        [-50, 0, QD], [-40, 10, QD], [-56, -6, QD],
        [-30, 30, DECK], [-10, 40, DECK], [20, 26, DECK], [28, 32, DECK], [26, 38, DECK],
    ];
    return K.finish({
        id: 'ship', bounds: { x0: -59.5, x1: 59.5, z0: -15.5, z1: 43.5 }, floors: [0, DECK, QD], navTop: QD + 1, poi,
        inStart: (x, z) => x > 48 && Math.abs(z) < 16,
        hiderSpawn: grid(-24, DECK, 28, 6, 5.6, 5.2), seekerSpawn: grid(50, 0, -12, 3, 4, 4),
        hiderYaw: Math.PI, seekerYaw: -Math.PI / 2, view: [0, 46, 80], fallback: 'bottle',
        light: {
            top: '#3a98ee', bot: '#d8f2ff', gnd: '#6a8a9a', fog: '#cfe9f5', near: 260, far: 1200, sun: '#fff1d6', sunInt: 2.4, elev: 1.05, az: 0.4,
            hemiSky: '#eaf6ff', hemiGnd: '#7a8a8a', hemi: 1.15, env: 0.85, exposure: 1.0, bloom: [0.22, 1.0],
        },
    }, door);
}

export const ship: MapDef = { ids: IDS, build };
