// Cubicle Co.: a medium office block on two floors. Downstairs: the lobby with the reception desk and the stairs, a
// maze of cubicles, the break room and the copy room. Upstairs: more cubicles, the server room, the meeting room and
// the boss's office. The seekers wait in the mail room.

import type { MaterialLib } from '../../../engine/materials';
import type { World } from '../../../engine/world';
import type { PropType } from '../props';
import { grid, makeKit, type PropMap } from './kit';
import type { MapDef } from './index';

const IDS = [
    'ochair', 'watercooler', 'printer', 'monitor', 'filing', 'desklamp', 'coffeemaker', 'phone', 'server', 'papers', 'vending', 'ficus', 'shredder',
    'fridge', 'toaster', 'coffeepot', 'burger', 'trophy', 'globe', 'pencils', 'wetsign', 'soda',
    'box', 'chair', 'table', 'sofa', 'lamp', 'plant', 'tv', 'mug', 'books', 'bin', 'cactus', 'teddy', 'ball', 'duck',
] as const;

/** the upper floor */
const UP = 14;

function build(world: World, lib: MaterialLib, types: PropType[], lite: boolean): PropMap {
    const K = makeKit(world, lib, types, 9001);
    const { S, D, M, tex, cmat, wallX, wallZ, floor, slab, addProp, tryProp, scatter, onTop, onBox, stack, sign, R } = K;
    const mWall = cmat('#eef1f4', { map: tex.plaster, tile: 8, noShadow: true }), mOut = cmat('#9fb4c8', { map: tex.plaster, tile: 9, noShadow: true });
    const mRoof = cmat('#6d747e', { rough: 0.9, noShadow: true }), mPart = cmat('#7f97b0', { map: tex.carpet, tile: 3 }), mDesk = cmat('#e6d3b3', { map: tex.wood, tile: 4 });
    const mTrim = cmat('#3d4a5a', { rough: 0.5 }), mSlab = cmat('#b9c0c8', { map: tex.tile, tile: 6, noShadow: true }), mDark = cmat('#4a3a30', { map: tex.wood, tile: 4 });

    // the ground, the floors
    D(-220, -0.45, -220, 220, -0.08, 220, cmat('#ffffff', { map: tex.grass, tile: 18 }));
    floor(50, -60, 90, 60, M.asphalt); floor(-70, -60, 50, -36, M.sidewalk); floor(-70, 36, 50, 60, M.sidewalk);
    floor(-50, -36, 50, 36, cmat('#8a9aaa', { map: tex.carpet, tile: 8 }));
    floor(20, -36, 50, 36, cmat('#f2eee6', { map: tex.tile, tile: 6 }), 0.03);
    // the shell: walls to the roof, glass all round
    wallX(-36.5, -51, 51, mOut, 28); wallX(36.5, -51, 51, mOut, 28); wallZ(-50.5, -37, 37, mOut, 28); wallZ(50.5, -37, 37, mOut, 28);
    S(-51, 28, -37, 51, 29.5, 37, mRoof);
    for (const y of [3, 17]) { for (const z of [-37.05, 37.05]) D(-49, y, z - 0.1, 49, y + 8, z + 0.1, M.glass); for (const x of [-50.6, 50.6]) D(x - 0.1, y, -35, x + 0.1, y + 8, 35, M.glass); }
    D(50.9, 0, -8, 51.3, 10, 8, M.glass);
    sign(51.4, 24, 0, 22, 4, 'CUBICLE CO.', 'SYNERGY · LEVERAGE · SNACKS', '#3d4a5a', Math.PI / 2);
    K.lamps(-50, -36, 50, 36, 13.4, 14); K.lamps(-50, -36, 50, 36, 28, 14);
    // the upper floor, a hole for the stairs in the lobby
    slab(-50, -36, 50, 3.2, UP, mSlab); slab(-50, 3.2, 43, 36, UP, mSlab); slab(43, 20, 50, 36, UP, mSlab);
    K.stairs('z', 44, 49, 32, -1, 18, UP / 18, 1.6, mTrim);
    S(42.7, UP, 3.2, 43, UP + 2.2, 20, mTrim); S(43, UP, 19.7, 50, UP + 2.2, 20, mTrim); S(43.6, 0, 3.2, 44, UP - 0.6, 32, mTrim);

    // ---------- downstairs ----------
    wallZ(20, -36, 36, mWall, UP - 0.6, [[-18, -12], [4, 12], [24, 30]]);
    wallX(-10, -50, 20, mWall, UP - 0.6, [[-40, -32], [-16, -8], [2, 18]]);
    wallZ(-24, -36, -10, mWall, UP - 0.6, [[-24, -18]]); wallZ(0, -36, -10, mWall, UP - 0.6);
    // the mail room, where the seekers wait
    wallX(-20, 0, 20, mWall, UP - 0.6, [[6, 12]], 10.4);
    const door = K.shutterAt(6, 0, -20.4, 12, 10.4, -19.6, ['#c0392b', '#a93226']);
    sign(9, 11.8, -19.4, 8, 1.4, 'MAIL ROOM', 'SEEKERS START HERE', '#c0392b', 0);
    sign(-36, 11.8, -9.4, 7, 1.2, 'BREAK ROOM', '', '#27ae60', 0); sign(-12, 11.8, -9.4, 7, 1.2, 'COPY ROOM', '', '#8e44ad', 0);
    // ---------- upstairs ----------
    wallX(-8, -50, 50, mWall, 14, [[-40, -34], [-6, 2], [26, 34]], 11, UP);
    wallZ(-20, -36, -8, mWall, 14, [], 11, UP); wallZ(14, -36, -8, mWall, 14, [], 11, UP);
    sign(-37, UP + 11.8, -7.4, 8, 1.4, 'SERVER ROOM', 'KEEP COOL', '#2e86de', 0); sign(-2, UP + 11.8, -7.4, 8, 1.4, 'MEETING ROOM', '', '#16a085', 0);
    sign(30, UP + 11.8, -7.4, 8, 1.4, 'THE BOSS', 'DO NOT DISTURB', '#c0392b', 0);

    K.keepOut.push([22, -10, 50, 2], [42, 1, 50, 34], [4, -22, 14, -17], [18, -20, 22, -10], [18, 2, 22, 14], [18, 22, 22, 32], [-42, -12, -30, -8], [-18, -12, -6, -8], [0, -12, 20, -8],
        [-26, -26, -22, -16], [-42, -10, -32, -6], [-8, -10, 4, -6], [24, -10, 36, -6], [-41, -34, -35, -8]);

    // a pod of four cubicles round a cross of partitions, each with a desk, a chair and desk clutter
    const pod = (cx: number, cz: number, y0: number) => {
        S(cx - 7, y0, cz - 0.15, cx + 7, y0 + 5, cz + 0.15, mPart); S(cx - 0.15, y0, cz - 7, cx + 0.15, y0 + 5, cz + 7, mPart);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
            const x0 = Math.min(cx + sx * 0.15, cx + sx * 5.6), x1 = Math.max(cx + sx * 0.15, cx + sx * 5.6), z0 = Math.min(cz + sz * 0.15, cz + sz * 2.6), z1 = Math.max(cz + sz * 0.15, cz + sz * 2.6);
            S(x0, y0, z0, x1, y0 + 2.6, z1, mDesk);
            onBox(x0, z0, x1, z1, y0 + 2.6, ['monitor', 'phone', 'papers', 'desklamp', 'mug', 'pencils', 'cactus', 'coffeepot', 'burger', 'trophy'], 3);
            tryProp('ochair', cx + sx * 3.4, y0, cz + sz * 4.4, sz > 0 ? Math.PI : 0);
        }
    };
    // ---------- the cubicles downstairs ----------
    for (const cx of [-38, -16, 6]) for (const cz of [4, 26]) pod(cx, cz, 0);
    scatter(['box', 'filing', 'bin', 'ficus', 'printer', 'watercooler', 'papers', 'wetsign', 'ball', 'teddy', 'plant'], 16, -49, -9, 19, 35);
    // ---------- the lobby: the reception desk, waiting area, vending machines ----------
    S(24, 0, 10, 38, 3.4, 13, mDark); D(24, 3.4, 10, 38, 3.6, 13, mTrim);
    onBox(24, 10, 38, 13, 3.6, ['phone', 'monitor', 'papers', 'desklamp', 'cactus', 'mug'], 4);
    tryProp('ochair', 31, 0, 15.6, Math.PI);
    for (const z of [-33, -28.4]) addProp('vending', 48, 0, z, -Math.PI / 2);
    addProp('sofa', 24, 0, -30, Math.PI / 2); addProp('sofa', 33, 0, -33.6, 0);
    { const tb = addProp('table', 32, 0, -26, 0); onTop(tb, ['papers', 'mug', 'books', 'soda'], 2); }
    for (const [x, z] of [[48.4, 34.4], [22.2, 34.2], [22.2, -14], [48.4, 6]] as const) tryProp('ficus', x, 0, z, 0);
    addProp('watercooler', 22.2, 0, 18, 0); addProp('duck', 38, 0, 30, 0.6); addProp('tv', 40, 0, -34.6, 0);
    scatter(['ficus', 'plant', 'bin', 'wetsign', 'box', 'chair', 'soda', 'duck'], 8, 21, 14, 42, 35);
    scatter(['plant', 'bin', 'chair', 'papers', 'soda'], 5, 21, -35, 47, -11);
    // ---------- the break room ----------
    S(-49.6, 0, -35.6, -30, 3.4, -32.6, mDesk); addProp('fridge', -27.8, 0, -34.2, 0); addProp('toaster', -47, 3.4, -34.2, 0); addProp('coffeemaker', -43, 3.4, -34.2, 0);
    onBox(-49.6, -35.6, -30, -32.6, 3.4, ['coffeemaker', 'toaster', 'mug', 'coffeepot', 'burger', 'soda'], 6);
    addProp('vending', -48.2, 0, -14, Math.PI / 2); addProp('watercooler', -48.6, 0, -20, Math.PI / 2);
    for (const [x, z] of [[-40, -24], [-31, -22]] as const) { const tb = addProp('table', x, 0, z, 0); onTop(tb, ['mug', 'burger', 'soda', 'papers'], 2); tryProp('chair', x, 0, z - 3, 0); tryProp('chair', x, 0, z + 3, Math.PI); }
    scatter(['chair', 'mug', 'bin', 'soda', 'box', 'plant', 'tv'], 5, -49, -31, -25, -11);
    // ---------- the copy room ----------
    for (const x of [-20, -14]) addProp('printer', x, 0, -34.6, 0);
    for (const z of [-33, -28.6]) addProp('filing', -1.6, 0, z, -Math.PI / 2);
    addProp('shredder', -8, 0, -35.2, 0); addProp('shredder', -22.6, 0, -12.4, Math.PI / 2);
    stack('box', -4, -12.6, 2, 0.1);
    scatter(['papers', 'box', 'printer', 'shredder', 'filing', 'bin', 'papers'], 8, -23, -31, -1, -11);
    // ---------- the cubicles upstairs ----------
    for (const cx of [-38, -16, 6, 28]) pod(cx, 22, UP);
    for (const cx of [-38, -16, 6]) pod(cx, 3, UP);
    scatter(['box', 'filing', 'bin', 'ficus', 'printer', 'watercooler', 'papers', 'teddy', 'plant', 'shredder'], 14, -49, -7, 41, 35, UP);
    // ---------- the server room ----------
    for (const z of [-32, -24, -16]) for (let x = -46; x <= -26; x += 2.6) if (x < -40 || x > -36) addProp('server', x, UP, z, 0);
    scatter(['box', 'monitor', 'papers', 'filing', 'phone'], 6, -49, -35, -21, -9, UP);
    // ---------- the meeting room ----------
    S(-12, UP, -26, 6, UP + 2.6, -18, mDark); onBox(-12, -26, 6, -18, UP + 2.6, ['papers', 'phone', 'coffeepot', 'mug', 'monitor', 'pencils', 'soda'], 7);
    for (let x = -10; x <= 4; x += 3.5) { tryProp('ochair', x, UP, -28.4, 0); tryProp('ochair', x, UP, -15.6, Math.PI); }
    addProp('tv', -3, UP, -35, 0); addProp('ficus', -18.4, UP, -34.4, 0);
    scatter(['ochair', 'papers', 'ficus', 'bin', 'watercooler'], 4, -19, -35, 13, -9, UP);
    // ---------- the boss's office ----------
    S(24, UP, -30, 36, UP + 2.8, -25, mDark); onBox(24, -30, 36, -25, UP + 2.8, ['phone', 'globe', 'trophy', 'desklamp', 'papers', 'monitor', 'cactus'], 5);
    addProp('ochair', 30, UP, -32.6, 0); addProp('sofa', 47.4, UP, -22, -Math.PI / 2); addProp('lamp', 47.6, UP, -33.6, 0);
    for (const [x, z] of [[16, -34], [48, -10]] as const) addProp('ficus', x, UP, z, 0);
    addProp('globe', 17, UP, -12, 0); addProp('trophy', 40, UP, -34.6, 0); addProp('filing', 16.4, UP, -24, Math.PI / 2);
    scatter(['trophy', 'globe', 'ficus', 'books', 'tv', 'teddy', 'ball'], 6, 15, -35, 49, -9, UP);
    // outside: the car park, a few trees
    const car = (x: number, z: number, col: string) => {
        const m = cmat(col, { rough: 0.35, metal: 0.2 });
        S(x - 7, 1.2, z - 3.5, x + 7, 4.4, z + 3.5, m); S(x - 4, 4.4, z - 3, x + 3, 7.2, z + 3, m);
    };
    if (!lite) { car(66, -30, '#3d8fe8'); car(66, 20, '#c0392b'); K.trees([[-62, -48, 1.1], [-62, 48, 1.0], [30, 50, 1.2], [-20, -50, 0.9]]); }
    K.block(50.5, -40, 54, 40);

    const poi: ([number, number] | [number, number, number])[] = [
        [30, 24], [40, -20], [30, -30], [-46, 15], [-27, 15], [-5, 15], [15, 15], [-27, -3], [-5, -3], [-27, 34], [-5, 34], [-38, -20], [-30, -30], [-12, -24], [-8, -15], [10, -14],
        [-46, 12, UP], [-27, 12, UP], [-5, 12, UP], [17, 12, UP], [36, 12, UP], [-27, 34, UP], [17, 32, UP], [-38, -20, UP], [-3, -32, UP], [-3, -12, UP], [40, -18, UP], [46, -4, UP],
    ];
    return K.finish({
        id: 'office', bounds: { x0: -49.5, x1: 49.5, z0: -35.5, z1: 35.5 }, floors: [0, UP], navTop: UP + 1, poi,
        inStart: (x, z) => x > 0 && x < 20 && z < -20,
        hiderSpawn: grid(24, 0, -6, 6, 4.6, 5.2), seekerSpawn: grid(3, 0, -33, 4, 4.6, 4.4),
        hiderYaw: -Math.PI / 2, seekerYaw: 0, view: [90, 40, 0], fallback: 'papers',
    }, door);
}

export const office: MapDef = { ids: IDS, build };
