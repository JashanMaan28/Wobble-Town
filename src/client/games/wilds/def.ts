// Wobble Wilds' definition: in the main bundle, so it stays small. The game itself is ./index (its own chunk).
// Its spot in town is where the Wings hangar stood at the airfield: a little blocky hill with a tree, some ore
// and a lantern, its sign facing the apron road to the west.
import { GAMES } from '../../../shared/games';
import type { MinigameDef } from '../types';
import { SPOTS } from '../../town/layout';
import icon from '@phosphor-icons/core/fill/cube-fill.svg?raw';
import sword from '@phosphor-icons/core/fill/sword-fill.svg?raw';
import paint from '@phosphor-icons/core/fill/paint-brush-fill.svg?raw';

export const def: MinigameDef = {
    info: GAMES.wilds,
    icon,
    art: '/art/wilds.webp',
    tone: 'leaf',
    blurb: 'Dig, craft and build on your own block island · survive the night',
    controls: [
        ['A whole island of blocks to dig up and build with. Punch trees for logs, make planks and a Workbench, then tools, a Kiln and lanterns. Fluffs wander the grass by day; at night the Gloomies come out, so build somewhere safe and light it up. Alone, your island is saved in this browser.', '', ''],
        ['Move · jump · swim up', 'WASD · Space', 'stick · jump'],
        ['Dig (hold) · hit', 'Click', 'hold the pick button'],
        ['Build · eat · use a Workbench or Kiln', 'Right click', 'the cube button'],
        ['Backpack and crafting', 'E', 'the backpack button'],
        ['Pick an item', '1-9 · wheel', 'tap the hotbar · the next button'],
        ['Sneak (won\'t walk off edges) · sprint', 'Shift · Ctrl', 'the down button · push the stick all the way'],
        ['Creative: fly · copy the block you look at', 'double-tap Space · Q', 'the feather button'],
        ['Third person', 'V', 'the eye button'],
    ],
    settings: [
        { key: 'mode', label: 'Mode', type: 'select', default: 'survival', choices: [
            { value: 'survival', label: 'Survival', icon: sword, hint: 'Hearts, food, night creatures, crafting' },
            { value: 'creative', label: 'Creative', icon: paint, hint: 'Every block, flying, nothing hurts' }] },
        { key: 'world', label: 'Island', type: 'select', default: 'continue', hint: 'Alone: your island is kept in this browser · online: a new island each time', choices: [
            { value: 'continue', label: 'Keep my island' }, { value: 'new', label: 'Grow a new one' }] },
        { key: 'size', label: 'Size', type: 'select', default: 192, hint: 'Weak devices: small', choices: [
            { value: 128, label: 'Small' }, { value: 192, label: 'Normal' }, { value: 256, label: 'Big' }] },
    ],
    picks: [],
    addToTown(town, open) {
        town.addBuilder((c) => {
            const { x: cx, z: cz } = SPOTS.wilds, W = c.world;
            const grass = c.cmat('#5fd068'), dirt = c.cmat('#a8754e'), stone = c.cmat('#9aa3b5'), log = c.cmat('#9a6a3f'), leaf = c.cmat('#45bd5a');
            const blk = (x: number, y: number, z: number, m: typeof grass, s = 3) => W.solid(cx + x, y, cz + z, cx + x + s, y + s, cz + z + s, m);
            // a stepped hill of 3-unit blocks
            for (let x = -12; x < 12; x += 3) for (let z = -9; z < 9; z += 3) {
                const r = Math.max(Math.abs(x + 1.5) / 12, Math.abs(z + 1.5) / 9), h = r < 0.4 ? 3 : r < 0.75 ? 2 : 1;
                for (let y = 0; y < h; y++) blk(x, y * 3, z, y === h - 1 ? grass : y === 0 && r > 0.6 ? stone : dirt);
            }
            // ore peeking out, and a lantern
            blk(-12, 0, -3, c.cmat('#c86bff', { emissive: '#7a2fd0', ei: 0.5 })); blk(9, 0, 3, c.cmat('#e8793a')); blk(-3, 9, 3, c.cmat('#ffd27a', { emissive: '#ffb040', ei: 0.9 }), 2);
            // a blocky tree
            for (let y = 9; y < 21; y += 3) blk(3, y, -3, log);
            for (let x = -3; x <= 6; x += 3) for (let z = -6; z <= 0; z += 3) for (let y = 18; y <= 21; y += 3) if (!(x === 3 && z === -3 && y === 18)) blk(x, y, z, leaf);
            blk(3, 24, -3, leaf);
            // the sign faces the apron road to the west
            W.solid(cx - 13.5, 0, cz - 7, cx - 12.5, 9, cz - 6, c.cmat('#6b4a30')); W.solid(cx - 13.5, 0, cz + 6, cx - 12.5, 9, cz + 7, c.cmat('#6b4a30'));
            W.deco(cx - 13.6, 8, cz - 7.5, cx - 12.6, 12.6, cz + 7.5, c.cmat('#1f6b3a'));
            c.addSign(cx - 13.65, 10.3, cz, 14.5, 4.2, c.signTex('WOBBLE WILDS', 'PRESS E · DIG, BUILD, SURVIVE', '#1f6b3a'), -Math.PI / 2);
            c.addInteractable({ x: cx - 17, y: 0, z: cz, r: 10, h: 6, text: 'Play', obj: 'Wobble Wilds', act: open });
        });
    },
    load: () => import('./index'),
};
