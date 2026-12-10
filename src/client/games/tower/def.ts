// Wobble Tower's definition: in the main bundle, so it stays small. The game itself is ./index (its own chunk), and
// the tower in the town is a model fetched by ./town a moment after the town is up (a dark stand-in until then).
import * as THREE from 'three';
import { GAMES } from '../../../shared/games';
import { SPOTS } from '../../town/layout';
import type { MinigameDef } from '../types';
import icon from '@phosphor-icons/core/fill/stairs-fill.svg?raw';

export const def: MinigameDef = {
    info: GAMES.tower,
    icon,
    art: '/art/tower.webp',
    tone: 'grape',
    blurb: 'Race up a shuffled obby tower before the clock runs out',
    controls: [
        ['Climb a tall tower of obstacle rooms, easy at the bottom and brutal at the top. The first to the roof wins; everyone else keeps going until the clock runs out. Falling drops you to the floor below, but neon red sends you all the way back down. Each round shuffles a new tower.', '', ''],
        ['Move', 'W A S D / arrows', 'stick'],
        ['Jump', 'Space', 'the jump button'],
        ['Climb a truss', 'walk into it', 'push into it'],
        ['Turn the camera', 'drag the mouse · scroll to zoom', 'drag'],
        ['Back to the bottom', 'R', 'the reset button'],
        ['Watching: next climber', 'Click · ← →', 'the arrow buttons'],
    ],
    settings: [
        { key: 'time', label: 'Time', type: 'select', default: 8, choices: [5, 8, 12].map((n) => ({ value: n, label: `${n} minutes` })) },
        {
            key: 'len', label: 'Tower', type: 'select', default: 'normal', choices: [
                { value: 'short', label: 'Short', hint: '8 sections' },
                { value: 'normal', label: 'Normal', hint: '12 sections' },
                { value: 'long', label: 'Long', hint: '16 sections' },
            ],
        },
    ],
    picks: [],
    addToTown(town, open) {
        town.addBuilder((c) => {
            const { x: cx, z: cz } = SPOTS.tower, W = c.world;
            // what you bump into: the two plinth steps (an octagon, as three boxes each), the shaft and the gate
            for (const [r, cut, y0, y1] of [[14, 5.8, 0, 0.8], [12.3, 5.1, 0.8, 1.6]] as const) {
                W.solid(cx - r, y0, cz - cut, cx + r, y1, cz + cut, null);
                W.solid(cx - cut, y0, cz - r, cx + cut, y1, cz + r, null);
                W.solid(cx - r + cut * 0.6, y0, cz - r + cut * 0.6, cx + r - cut * 0.6, y1, cz + r - cut * 0.6, null);
            }
            W.solid(cx - 10.4, 1.6, cz - 10.4, cx + 10.4, 108, cz + 10.4, null);
            W.solid(cx - 11.2, 1.6, cz - 4.6, cx + 11.2, 60, cz + 4.6, null);
            W.solid(cx - 4.6, 1.6, cz - 11.2, cx + 4.6, 60, cz + 11.2, null);
            W.solid(cx - 6.6, 1.6, cz + 10, cx + 6.6, 19, cz + 14.8, null);
            // the stand-in: a dark block where the tower goes, until the model comes
            const stand = c.addMesh(new THREE.Mesh(c.lib.own(new THREE.BoxGeometry(21, 106, 21)), c.cmat('#16121c', { rough: 0.6 })));
            stand.position.set(cx, 53, cz);
            stand.castShadow = false;
            c.addInteractable({ x: cx, y: 0, z: cz + 16.5, r: 7, h: 6, text: 'Climb', obj: 'Wobble Tower', act: open });
            // the model: fetched once the town has had a moment to settle
            setTimeout(() => {
                void import('./town').then((m) => town.addBuilder((c2) => m.placeTower(c2, cx, cz, stand))).catch(() => { /* the stand-in stays */ });
            }, 1500);
        });
    },
    load: () => import('./index'),
};
