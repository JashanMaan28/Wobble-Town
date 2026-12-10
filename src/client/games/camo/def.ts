// Paint & Seek's definition: in the main bundle, so it stays small. The game itself is ./index (its own chunk),
// and the two statues by the door get their paint from ./entrance (also its own chunk) once the town is up.
import * as THREE from 'three';
import { buildAvatar, fixAvatar } from '../../engine';
import { GAMES } from '../../../shared/games';
import type { MinigameDef } from '../types';
import icon from '@phosphor-icons/core/fill/palette-fill.svg?raw';

const RB = ['#ff4b4b', '#ff9f1c', '#ffd60a', '#5bd75b', '#2ec4f1', '#3a6bff', '#9b5de5', '#ff5fb4'];
const BODIES: [string, string][] = [['small', 'Small'], ['tiny', 'Tiny'], ['normal', 'Normal'], ['big', 'Big'], ['round', 'Round'], ['boxy', 'Boxy'], ['slim', 'Slim'], ['flat', 'Flat']];
const opt = (v: (string | number)[], l: string[]) => v.map((value, i) => ({ value, label: l[i]! }));

export const def: MinigameDef = {
    info: GAMES.camo,
    icon,
    art: '/art/camo.webp',
    tone: 'tang',
    blurb: 'Paint yourself to match the room, then keep still',
    controls: [
        ['Hiders start out plain white. Pick colours up from the walls, paint yourself to match, strike a pose and keep still. Seekers tag up close; every miss costs 2 s and 10 points. Everyone takes a turn seeking.', '', ''],
        ['Move · jump (into a wall to climb it, up onto the ceiling)', 'WASD · Space', 'stick · JUMP'],
        ['Copy a colour from the scenery', 'Click or C at the crosshair · E the wall next to you', 'the dropper button · tap a wall (mirror)'],
        ['Paint a whole part in that colour, one press', '1 head · 2 torso · 3 arms · 4 legs · 5 all of you', 'the bucket button (all of you) · the paint panel'],
        ['Undo the last stroke or fill', 'U or Ctrl+Z', 'the undo button'],
        ['Mirror mode: paint details, a click is enough', 'Q, then click yourself', 'the palette button, then tap yourself'],
        ['Mirror tool: brush (3 sizes), one side, a whole part', 'G', 'the paint panel'],
        ['Body type (until the hunt starts)', 'B', 'the shapes button'],
        ['Pose · turn', 'R / F · Z / X', 'the pose button'],
        ['Watch the others while you hide', 'V', 'the eye button'],
        ['Seeker: tag a hider (up close)', 'Click', 'the tap button'],
        ['Camera · zoom', 'mouse · wheel', 'drag the right side'],
        ['Players list', 'Tab', ''],
        ['Watching: next player', 'Click', 'the arrow button'],
    ],
    settings: [
        { key: 'players', label: 'Players', type: 'select', default: 6, hint: 'Bots fill the empty spots', choices: opt([4, 6, 8, 10], ['4', '6', '8', '10']) },
        { key: 'rounds', label: 'Rounds', type: 'select', default: 3, hint: 'A different seeker every round', choices: opt([2, 3, 4, 0], ['2', '3', '4', 'Everyone seeks']) },
        { key: 'hide', label: 'Time to hide', type: 'select', default: 75, choices: opt([45, 75, 100], ['45 s', '75 s', '100 s']) },
        { key: 'hunt', label: 'Time to seek', type: 'select', default: 150, choices: opt([120, 150, 210], ['2:00', '2:30', '3:30']) },
        { key: 'seekers', label: 'Seekers per round', type: 'select', default: 0, hint: 'Auto: 2 with 7+ players', choices: opt([0, 1, 2], ['Auto', '1', '2']) },
        { key: 'found', label: 'Found hiders', type: 'select', default: 'seek', choices: opt(['seek', 'spec'], ['Join the seekers', 'Watch']) },
        { key: 'diff', label: 'Bots', type: 'select', default: 'normal', choices: opt(['easy', 'normal', 'hard'], ['Easy', 'Normal', 'Hard']) },
    ],
    picks: [
        { key: 'body', label: 'Body type', type: 'select', default: 'small', hint: 'You can change it while hiding too (B)', choices: BODIES.map(([value, label]) => ({ value, label })) },
    ],
    addToTown(town, open) {
        // a little paint pavilion at the east end of the shop promenade, beside the Wobble Casino
        town.addBuilder((c) => {
            const x0 = 236, x1 = 262, z0 = -50, z1 = -24, cx = 249, W = c.world, m = (col: string) => c.cmat(col);
            W.solid(x0, 0, z0, x1, 0.5, z1, m('#f7f3ea'));
            let a = 77; const R = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };   // caRng(77)
            const splats: number[][] = [];
            for (let i = 0; i < 26; i++) {
                const x = x0 + 1 + (x1 - 3 - x0) * R(), z = z0 + 2 + (z1 - 2 - z0 - 2) * R(), w = 0.6 + R() * 1.4, col = RB[(R() * 8) | 0]!;
                // overlapping splats would flicker (two colours in one plane): skip one that lands on another
                if (splats.some(([a, b, s]) => x < a! + s! && a! < x + w && z < b! + s! && b! < z + w)) continue;
                splats.push([x, z, w]); W.deco(x, 0.5, z, x + w, 0.53, z + w, m(col));
            }
            W.solid(x0, 0.5, z0, x1, 14, z0 + 1, m('#ffffff'));
            for (let i = 0; i < 13; i++) W.deco(x0 + i * 2, 0.5, z0 + 1, x0 + (i + 1) * 2, 14, z0 + 1.08, m(RB[i % 8]!));
            W.solid(x0, 0.5, z1 - 1.5, x0 + 1.5, 14, z1, m('#ff5fb4')); W.solid(x1 - 1.5, 0.5, z1 - 1.5, x1, 14, z1, m('#2ec4f1'));
            W.solid(x0, 0.5, z0 + 1.08, x0 + 1, 14, z1 - 1.5, m('#ffd60a')); W.solid(x1 - 1, 0.5, z0 + 1.08, x1, 14, z1 - 1.5, m('#5bd75b'));
            W.solid(x0 - 1, 14, z0 - 1, x1 + 1, 15.2, z1 + 1, m('#ffffff'));
            W.solid(cx - 11, 15.2, z1 - 0.2, cx + 11, 19.8, z1 + 0.4, m('#9b5de5'));
            c.addSign(cx, 17.5, z1 + 0.45, 20.5, 3.84, c.signTex('PAINT & SEEK', 'paint yourself to match · then don\'t move', '#9b5de5'), 0);
            // a giant paint can with a drip, and a brush
            const cyl = c.lib.own(new THREE.CylinderGeometry(1, 1, 1, 28));
            const can = (r: number, h: number, y: number, col: string) => { const k = new THREE.Mesh(cyl, m(col)); k.scale.set(r, h, r); k.position.set(241, y, -35); k.castShadow = k.receiveShadow = true; c.addMesh(k); };
            can(2.6, 5.2, 0.5 + 2.6, '#ff4b4b'); can(2.66, 1.6, 3.1, '#f5f5f5'); can(2.45, 0.35, 5.85, '#c9ccd1');
            W.solid(238.6, 0.5, -37.4, 243.4, 6, -32.6, null);
            W.deco(243.4, 0.5, -36, 245.5, 0.56, -33.6, m('#ff4b4b'));
            const brush = new THREE.Group(); brush.position.set(241.5, 6.0, -35); brush.rotation.z = -0.5;
            for (const [w, h, d, y, col] of [[0.5, 4, 0.5, 2.5, '#8b5a2b'], [1.4, 0.6, 0.7, 0.4, '#c9ccd1'], [1.5, 1.2, 0.8, -0.4, '#ff4b4b']] as const) { const k = new THREE.Mesh(c.lib.own(new THREE.BoxGeometry(w, h, d)), m(col)); k.position.y = y; k.castShadow = true; brush.add(k); }
            c.addMesh(brush);
            // two statues: a fresh white hider, and one painted to vanish into the stripes behind it (the paint comes from ./entrance)
            for (const [x, painted] of [[254.5, true], [246.5, false]] as const) {
                const av = buildAvatar(fixAvatar({ name: 'Statue', hair: painted ? 'buzz' : 'kpop', hat: 'none', back: 'none' }));
                av.root.position.set(x, 0.5, z0 + 1.62); c.addMesh(av.root);
                if (painted) { av.armL.rotation.z = 0.03; av.armR.rotation.z = -0.03; } else { av.armL.rotation.z = 1.57; av.armR.rotation.z = -1.57; }
                void import('./entrance').then((e) => e.paintStatue(av, painted, x0)).catch(() => { /* the statue just stays as it is */ });
            }
            c.addInteractable({ x: cx, y: 0.5, z: -31, r: 10, h: 7, text: 'Play', obj: 'Paint & Seek', act: open });
        });
    },
    load: () => import('./index'),
};
