// Wobble Beds' definition: in the main bundle, so it stays small. The game itself is ./index (its own chunk).
// Its spot in town is where the old one was: a floating lawn with a giant bed on the east side.
import { GAMES } from '../../../shared/games';
import type { MinigameDef } from '../types';
import { SPOTS } from '../../town/layout';
import { turned } from '../../town/build';
import icon from '@phosphor-icons/core/fill/bed-fill.svg?raw';
import tree from '@phosphor-icons/core/fill/tree-fill.svg?raw';
import snow from '@phosphor-icons/core/fill/snowflake-fill.svg?raw';
import cactus from '@phosphor-icons/core/fill/cactus-fill.svg?raw';
import dice from '@phosphor-icons/core/fill/dice-five-fill.svg?raw';
import flame from '@phosphor-icons/core/fill/flame-fill.svg?raw';
import castle from '@phosphor-icons/core/fill/castle-turret-fill.svg?raw';
import plant from '@phosphor-icons/core/fill/plant-fill.svg?raw';
import palm from '@phosphor-icons/core/fill/tree-palm-fill.svg?raw';
import { isTheme, MAP_INFO, THEME_IDS, type ThemeId } from './mapinfo';

const TOWN = SPOTS.beds;
const MAP_ICON: Record<ThemeId, string> = { meadow: tree, frost: snow, mesa: cactus, ember: flame, citadel: castle, jungle: plant, oasis: palm };

export const def: MinigameDef = {
    info: GAMES.beds,
    icon,
    art: '/art/beds.webp',
    tone: 'grape',
    blurb: 'Bridge across, break their beds, guard yours',
    controls: [
        ['Every team lives on a floating island with a bed. Grab iron and gold from your generator, buy blocks and gear, bridge across the void and break the other teams\' beds. While your bed stands you come back when you die; once it\'s broken, you don\'t. Last team standing wins.', '', ''],
        ['Move · jump', 'WASD · Space', 'stick · jump'],
        ['Hit / hold to mine', 'Click', 'the sword button'],
        ['Place a block · throw · draw the bow · eat', 'Right click', 'hold the block button'],
        ['Bridge: look down past the edge and keep placing', 'Right click', 'hold the block button'],
        ['Sneak (you can\'t fall off) · sprint (hits knock further)', 'Shift · Ctrl + W or double-tap W', 'the sneak button · push the stick all the way'],
        ['Pick an item', '1-9 · wheel', 'tap the hotbar · the next button'],
        ['Shop · team upgrades', 'E at the shopkeepers · B on your island', 'the shop button'],
        ['Third person · scores', 'V · hold Tab', 'the eye button'],
        ['Watching: next player · free camera', 'Click / → · right click / F, WASD fly', 'the next button · stick'],
    ],
    settings: [
        { key: 'map', label: 'Map', type: 'select', default: 'meadow', choices: [
            ...THEME_IDS.map((id) => ({ value: id, label: MAP_INFO[id].n, icon: MAP_ICON[id], hint: MAP_INFO[id].hint })),
            { value: 'random', label: 'Random', icon: dice, hint: 'Any map made for the number of teams' }] },
        // maps made for one team count only (Ember Depths, Pharaoh's Oasis) hide this
        { key: 'teams', label: 'Teams', type: 'select', default: 4, choices: [{ value: 2, label: '2 teams' }, { value: 4, label: '4 teams' }],
            when: (v) => !isTheme(v.map) || MAP_INFO[v.map].teams.length > 1 },
        { key: 'size', label: 'Team size', type: 'select', default: 1, hint: 'Bots fill the empty spots · party members play on the same team', choices: [{ value: 1, label: 'Solo' }, { value: 2, label: 'Duos' }, { value: 3, label: 'Trios' }] },
        { key: 'diff', label: 'Bot skill', type: 'select', default: 'normal', choices: [{ value: 'easy', label: 'Easy' }, { value: 'normal', label: 'Normal' }, { value: 'hard', label: 'Hard' }] },
    ],
    picks: [
        { key: 'fs', label: 'Fullscreen', type: 'toggle', default: true, hint: 'Lets Ctrl+W sprint without closing the tab · hold Esc to leave fullscreen' },
    ],
    addToTown(town, open) {
        // the entrance: a little floating island with a bed on it, and blocks in team colours
        // (built with the sign to the west, then turned to face east, back toward the dome and the plaza)
        town.addBuilder((c0) => {
            const cx = TOWN.x, cz = TOWN.z, c = turned(c0, cx, cz, 2), W = c.world;
            W.solid(cx - 13, 0, cz - 9, cx + 13, 0.7, cz + 9, c.cmat('#62ac40'));
            W.deco(cx - 13.2, -0.2, cz - 9.2, cx + 13.2, 0.45, cz + 9.2, c.cmat('#86603f'));
            // the bed
            W.deco(cx - 3, 0.7, cz - 6, cx + 3, 1.6, cz + 6, c.cmat('#8a5a2b'));
            W.deco(cx - 2.8, 1.6, cz - 5.8, cx + 2.8, 2.6, cz + 5.8, c.cmat('#ff4d4d'));
            W.deco(cx - 2.4, 2.6, cz + 2.4, cx + 2.4, 3.2, cz + 5.4, c.cmat('#ffffff'));
            const blk = (x: number, y: number, z: number, col: string) => W.solid(x, y, z, x + 3, y + 3, z + 3, c.cmat(col));
            blk(cx + 7, 0.7, cz - 7, '#3d8bff'); blk(cx + 7, 3.7, cz - 7, '#3d8bff'); blk(cx + 9, 0.7, cz + 4, '#3ddc5c'); blk(cx - 11, 0.7, cz + 5, '#ffd23f'); blk(cx - 11, 0.7, cz - 7, '#ff4d4d'); blk(cx - 11, 3.7, cz - 7, '#ff4d4d');
            // the sign faces the street to the west
            W.solid(cx - 13.5, 0, cz - 7, cx - 12.5, 9, cz - 6, c.cmat('#5d4037')); W.solid(cx - 13.5, 0, cz + 6, cx - 12.5, 9, cz + 7, c.cmat('#5d4037'));
            W.deco(cx - 13.6, 8, cz - 7.5, cx - 12.6, 12.6, cz + 7.5, c.cmat('#1b2a4a'));
            c.addSign(cx - 13.65, 10.3, cz, 14.5, 4.2, c.signTex('WOBBLE BEDS', 'PRESS E · BREAK THEIR BED', '#1b2a4a'), -Math.PI / 2);
            c.addInteractable({ x: cx - 17, y: 0, z: cz, r: 10, h: 6, text: 'Play', obj: 'Wobble Beds', act: open });
        });
    },
    load: () => import('./index'),
};
