// Wobble Chess's definition: in the main bundle, so it stays small. The game itself is ./index (its own chunk).
// Plain chess with every rule, against a friend online or the CPU alone, on a 3D board or a flat 2D one.

import * as THREE from 'three';
import { GAMES } from '../../../shared/games';
import type { MinigameDef } from '../types';
import { SPOTS } from '../../town/layout';
import icon from '@phosphor-icons/core/fill/castle-turret-fill.svg?raw';

export const def: MinigameDef = {
    info: GAMES.chess,
    icon,
    art: '/art/chess.webp',
    tone: 'tang',
    blurb: 'Classic chess on a chunky toy board: play a friend or the CPU, in 3D or 2D',
    controls: [
        ['Every rule of chess: castling, en passant, promotion, check and checkmate, stalemate and the draws. Tap one of your pieces to see where it can go, then tap a square. Offer a draw or resign from the buttons.', '', ''],
        ['Pick a piece, then a square', 'Click', 'tap'],
        ['Switch between the 3D and the 2D board', 'V or the 2D / 3D button', 'the 2D / 3D button'],
        ['Turn the board (3D)', 'Right-drag · ← →', 'drag'],
        ['Zoom (3D)', 'Mouse wheel', 'pinch'],
    ],
    settings: [
        {
            key: 'side', label: 'Host plays', type: 'select', default: 'white',
            choices: [{ value: 'white', label: 'White' }, { value: 'black', label: 'Black' }, { value: 'random', label: 'Random' }],
        },
        {
            key: 'clock', label: 'Clock', type: 'select', default: 0, hint: 'Minutes each player has for the whole game',
            choices: [{ value: 0, label: 'None' }, { value: 5, label: '5 min' }, { value: 10, label: '10 min' }],
        },
        {
            key: 'bot', label: 'CPU', type: 'select', default: 'normal', hint: 'How well the CPU plays when you have no opponent',
            choices: [{ value: 'easy', label: 'Easy' }, { value: 'normal', label: 'Normal' }, { value: 'hard', label: 'Hard' }],
        },
    ],
    picks: [],
    addToTown(town, open) {
        // a round stone table with a toy chess board inlaid, two stools, and a game left mid-way
        town.addBuilder((c) => {
            const { x, z } = SPOTS.chess, W = c.world;
            const own = <T extends { dispose(): void }>(v: T) => c.lib.own(v);
            const stone = c.cmat('#b9b4ac'), stoneDark = c.cmat('#8d8880'), wood = c.cmat('#c9773f'), light = c.cmat('#fbe6b8'), dark = c.cmat('#5fae6e');
            const cream = c.cmat('#fff1d6'), plum = c.cmat('#3f3a63'), gold = c.cmat('#ffcf33');
            const at = <T extends THREE.Object3D>(m: T, px: number, py: number, pz: number): T => { m.position.set(px, py, pz); c.addMesh(m); return m; };
            // the pedestal and the round top (a box inside it so you can't walk through)
            W.solid(x - 1.1, 0, z - 1.1, x + 1.1, 2.6, z + 1.1, stoneDark);
            at(new THREE.Mesh(own(new THREE.CylinderGeometry(1.9, 2.3, 0.4, 12)), stoneDark), x, 0.2, z);
            W.solid(x - 3.3, 2.6, z - 3.3, x + 3.3, 3.1, z + 3.3, null);
            at(new THREE.Mesh(own(new THREE.CylinderGeometry(4.5, 4.3, 0.5, 20)), stone), x, 2.85, z);
            // the board: a wooden frame and 8 × 8 squares
            W.deco(x - 3.25, 3.1, z - 3.25, x + 3.25, 3.3, z + 3.25, wood);
            const s = 0.75;
            for (let i = 0; i < 8; i++) for (let k = 0; k < 8; k++) {
                const x0 = x - 3 + i * s, z0 = z - 3 + k * s;
                W.deco(x0, 3.3, z0, x0 + s, 3.36, z0 + s, (i + k) % 2 ? light : dark);
            }
            for (const [dx, dz] of [[-3.25, -3.25], [3.25, -3.25], [-3.25, 3.25], [3.25, 3.25]] as const) W.deco(x + dx - 0.18, 3.3, z + dz - 0.18, x + dx + 0.18, 3.45, z + dz + 0.18, gold);
            // a few chunky pieces, mid-game
            const foot = own(new THREE.CylinderGeometry(0.24, 0.27, 0.14, 8)), body = own(new THREE.CylinderGeometry(0.12, 0.19, 0.5, 8)), head = own(new THREE.IcosahedronGeometry(0.15, 0));
            const tall = own(new THREE.CylinderGeometry(0.14, 0.21, 0.95, 8)), cap = own(new THREE.BoxGeometry(0.3, 0.16, 0.3));
            const piece = (i: number, k: number, big: boolean, m: THREE.Material) => {
                const px = x - 3 + (i + 0.5) * s, pz = z - 3 + (k + 0.5) * s;
                at(new THREE.Mesh(foot, m), px, 3.43, pz);
                if (big) { at(new THREE.Mesh(tall, m), px, 3.97, pz); at(new THREE.Mesh(cap, m), px, 4.5, pz); }
                else { at(new THREE.Mesh(body, m), px, 3.75, pz); at(new THREE.Mesh(head, m), px, 4.08, pz); }
            };
            piece(4, 7, true, cream); piece(3, 5, false, cream); piece(4, 4, false, cream); piece(6, 6, false, cream); piece(1, 7, true, cream);
            piece(4, 0, true, plum); piece(3, 2, false, plum); piece(5, 3, false, plum); piece(2, 1, false, plum); piece(6, 0, true, plum);
            // two stools, one at each side of the board
            for (const dz of [-5.8, 5.8]) {
                W.solid(x - 0.9, 0, z + dz - 0.9, x + 0.9, 1.6, z + dz + 0.9, null);
                at(new THREE.Mesh(own(new THREE.CylinderGeometry(0.75, 0.95, 1.4, 10)), stoneDark), x, 0.7, z + dz);
                at(new THREE.Mesh(own(new THREE.CylinderGeometry(1.1, 1.0, 0.3, 12)), dz < 0 ? plum : cream), x, 1.55, z + dz);
                c.addSeat(x, 1.7, z + dz, dz < 0 ? 0 : Math.PI, 'Stool');
            }
            // the sign on a post
            W.deco(x + 5.2, 0, z - 0.2, x + 5.6, 6.2, z + 0.2, stoneDark);
            c.addSign(x + 5.65, 6.8, z, 6, 1.4, c.signTex('WOBBLE CHESS', 'PRESS E TO PLAY', '#d95a00'), Math.PI / 2);
            c.addInteractable({ x, y: 0, z, r: 7, h: 6, text: 'Play', obj: 'Wobble Chess', act: open });
        });
    },
    load: () => import('./index'),
};
