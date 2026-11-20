// Wobble Chess's definition: in the main bundle, so it stays small. The game itself is ./index (its own chunk).
// Wobble Chess is CAG ("Chess Adventure Game", a Godot game by the same owner) brought into the town as it is: its
// rules, pieces, realms, dusk-ink look, hand cursor and main page. Alone you get CAG's main page (vs CPU or hotseat);
// online two people play each other.

import { GAMES } from '../../../shared/games';
import type { MinigameDef } from '../types';
import { SPOTS } from '../../town/layout';
import icon from '@phosphor-icons/core/fill/castle-turret-fill.svg?raw';

/** the stone chess table in the plaza's south-west garden */
const TABLE = SPOTS.chess;

export const def: MinigameDef = {
    info: GAMES.chess,
    icon,
    art: '/art/chess.webp',
    tone: 'tang',
    blurb: 'Build an army with your mana, then outthink your rival on a dark-fantasy board',
    controls: [
        ['Spend your mana on an army (the King is free and required), deploy it in your rows, then play strict alternating turns. Every piece has its own moves; capture the enemy King to win. Captures pay half the piece\'s cost in mana, and deploying mid-match uses your turn.', '', ''],
        ['Pick up a piece / move', 'Click or drag', 'tap'],
        ['Turn the board', 'Right-drag · ← →', 'two-finger drag'],
        ['Zoom', 'Mouse wheel', 'pinch'],
        ['New board (alone) · main page', 'R · M', ''],
    ],
    settings: [
        {
            key: 'realm', label: 'Realm', type: 'select', default: 'meadow',
            hint: 'Where the match is played. The board is generated fresh every match.',
            choices: [
                { value: 'meadow', label: 'Dusk Meadow' },
                { value: 'hollowroot', label: 'Hollowroot Wood' },
                { value: 'gallows', label: 'Gallows Crossroads' },
                { value: 'mirefen', label: 'Mirefen Marsh' },
            ],
        },
    ],
    picks: [],
    addToTown(town, open) {
        town.addBuilder((c) => {
            const { x, z } = TABLE, W = c.world;
            const stone = c.cmat('#8c8a86'), dark = c.cmat('#5d5b58'), light = c.cmat('#e8dcc2'), black = c.cmat('#2b2a2e');
            // pedestal and slab
            W.solid(x - 1.2, 0, z - 1.2, x + 1.2, 2.6, z + 1.2, dark);
            W.solid(x - 3.4, 2.6, z - 3.4, x + 3.4, 3.2, z + 3.4, stone);
            // an 8 × 8 board inlaid on top
            const s = 0.75;
            for (let i = 0; i < 8; i++) for (let k = 0; k < 8; k++) {
                const x0 = x - 3 + i * s, z0 = z - 3 + k * s;
                W.deco(x0, 3.2, z0, x0 + s, 3.25, z0 + s, (i + k) % 2 ? light : black);
            }
            // two stools, one each side
            for (const dz of [-5.6, 5.6]) {
                W.solid(x - 1, 0, z + dz - 1, x + 1, 1.8, z + dz + 1, dark);
                c.addSeat(x, 1.8, z + dz, dz < 0 ? 0 : Math.PI, 'Stool');
            }
            // a few pieces left on the board
            const piece = (px: number, pz: number, h: number, m: typeof stone) => {
                W.deco(px - 0.25, 3.25, pz - 0.25, px + 0.25, 3.25 + h, pz + 0.25, m);
                W.deco(px - 0.32, 3.25, pz - 0.32, px + 0.32, 3.4, pz + 0.32, m);
            };
            piece(x - 1.875, z + 2.625, 1.3, light); piece(x + 0.375, z + 1.875, 0.8, light); piece(x - 0.375, z - 2.625, 1.3, black); piece(x + 1.125, z - 1.125, 0.8, black);
            // the sign on a post
            W.deco(x + 4.6, 0, z - 0.2, x + 5, 6.2, z + 0.2, dark);
            c.addSign(x + 5.05, 6.8, z, 6, 1.4, c.signTex('WOBBLE CHESS', 'PRESS E TO PLAY', '#3a2a3f'), Math.PI / 2);
            c.addInteractable({ x, y: 0, z, r: 7, h: 6, text: 'Play', obj: 'Wobble Chess', act: open });
        });
    },
    load: () => import('./index'),
};
