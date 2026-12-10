// Wobble Defense's definition: in the main bundle, so it stays small. The game itself is ./index (its own chunk).
// A tower defense: summon a team of units, walk the map with your own character, place them by the road and
// upgrade them while the waves come for the gate. Up to four play together. See docs/README.md.

import { GAMES } from '../../../shared/games';
import type { MinigameDef } from '../types';
import { SPOTS } from '../../town/layout';
import icon from '@phosphor-icons/core/fill/shield-chevron-fill.svg?raw';

export const def: MinigameDef = {
    info: GAMES.defense,
    icon,
    art: '/art/defense.webp',
    tone: 'tang',
    blurb: 'Summon heroes, place them by the road and hold the gate, alone or with friends',
    controls: [
        ['Enemies walk the road to your gate. Pick a unit from your team, place it near the road, and upgrade it with the cash you earn. Units work best together: one stops enemies, another hits stopped ones hard. Win to earn gems, then summon new units and train them between matches.', '', ''],
        ['Walk', 'WASD', 'the stick'],
        ['Pick a unit from the hotbar', '1 - 6', 'tap its slot'],
        ['Place it (within reach)', 'Click the ground', 'PLACE (in front of you)'],
        ['Open a placed unit', 'Click it · E', 'walk up and tap PLACE'],
        ['Upgrade · sell · target mode', 'F · X · R', 'the unit card'],
        ['Skip the wait (votes in co-op)', 'G', 'SKIP'],
        ['Unit Manager: every unit at once, cooldowns, bulk actions and the autopilot', 'M', 'UNITS'],
    ],
    settings: [],
    picks: [],
    addToTown(town, open) {
        // a red torii gate with a little pagoda behind it, in the plaza's north-east garden
        town.addBuilder((c) => {
            const { x: cx, z: cz } = SPOTS.defense, W = c.world;
            const red = c.cmat('#e03131'), dark = c.cmat('#212529'), stone = c.cmat('#adb5bd'), wood = c.cmat('#8d5a3b'), roof = c.cmat('#364fc7');
            // the gate (open toward the plaza, to the south-west)
            W.solid(cx - 7, 0, cz - 1, cx + 7, 0.5, cz + 7, stone);
            for (const s of [-1, 1]) {
                W.solid(cx + s * 5 - 0.7, 0.5, cz + 4.3, cx + s * 5 + 0.7, 10, cz + 5.7, red);
                W.solid(cx + s * 5 - 1, 0.5, cz + 4, cx + s * 5 + 1, 1.3, cz + 6, dark);
            }
            W.deco(cx - 7.5, 8, cz + 4.5, cx + 7.5, 8.9, cz + 5.5, red);
            W.solid(cx - 8.5, 10, cz + 4, cx + 8.5, 11.2, cz + 6, dark);
            W.deco(cx - 9, 11.2, cz + 3.8, cx + 9, 11.7, cz + 6.2, dark);
            W.deco(cx - 0.6, 8.9, cz + 4.8, cx + 0.6, 10, cz + 5.2, red);
            // the pagoda: three shrinking floors
            let y = 0.5;
            for (let f = 0; f < 3; f++) {
                const h = 4 - f * 0.6, r = 5 - f * 1.2;
                W.solid(cx - r, y, cz - 9 - r, cx + r, y + h, cz - 9 + r, f === 0 ? wood : red);
                y += h;
                W.solid(cx - r - 1.8, y, cz - 9 - r - 1.8, cx + r + 1.8, y + 0.7, cz - 9 + r + 1.8, roof);
                y += 0.7;
            }
            W.deco(cx - 0.3, y, cz - 9.3, cx + 0.3, y + 3, cz - 8.7, c.cmat('#ffd43b', { metal: 0.6, rough: 0.3 }));
            c.addSign(cx, 7.1, cz + 5.55, 9, 1.8, c.signTex('WOBBLE DEFENSE', 'PRESS E · HOLD THE GATE', '#c92a2a'), 0);
            c.addInteractable({ x: cx, y: 0, z: cz + 9, r: 9, h: 6, text: 'Hold the gate', obj: 'Wobble Defense', act: open });
        });
    },
    load: () => import('./index'),
};
