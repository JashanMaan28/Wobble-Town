// Wobbly Smash's definition: in the main bundle, so it stays small. The game itself is ./index (its own chunk).
import * as THREE from 'three';
import { GAMES } from '../../../shared/games';
import type { MinigameDef } from '../types';
import { SPOTS } from '../../town/layout';
import { turned } from '../../town/build';
import i_smash from '@phosphor-icons/core/fill/racquet-fill.svg?raw';
import { POWER_IDS, POWERS, ULT_IDS, ULTS } from './info';

export const def: MinigameDef = {
    info: GAMES.smash,
    icon: i_smash,
    art: '/art/smash.webp',
    tone: 'sky',
    blurb: 'Arena badminton: 1v1, 2v2 or 3v3 with smashes and powers',
    controls: [
        ['The glass side walls are in play, each side gets 3 touches, and you score when the shuttle lands on their court. Set it up, jump and smash.', '', ''],
        ['Move', 'WASD', 'stick'],
        ['Swing (hold to charge a smash) · aim with the mouse: the gold ring is where it goes', 'F / Click', 'hold SWING'],
        ['Set: pops it up for a teammate (or yourself)', 'E / Right-click', 'SET'],
        ['Jump', 'Space', 'jump'],
        ['Dash', 'Q', 'DASH'],
        ['Your power (on a cooldown)', '1', 'POWER'],
        ['Ultimate (when the meter is full: hits and points fill it)', '2', 'ULT'],
        ['Camera', 'mouse / ← →', 'drag the right side'],
        ['Watching: next player', 'Click / ← →', 'the arrow buttons'],
    ],
    settings: [
        { key: 'size', label: 'Match', type: 'select', default: 1, hint: 'Bots fill the empty spots', choices: [{ value: 1, label: '1v1' }, { value: 2, label: '2v2' }, { value: 3, label: '3v3' }] },
        { key: 'diff', label: 'Bot skill', type: 'select', default: 'normal', choices: [{ value: 'easy', label: 'Easy' }, { value: 'normal', label: 'Normal' }, { value: 'hard', label: 'Hard' }] },
        { key: 'target', label: 'Points to win', type: 'select', default: 11, hint: 'Win by 2', choices: [7, 11, 15, 21].map((n) => ({ value: n, label: String(n) })) },
    ],
    picks: [
        { key: 'power', label: 'Power · key 1', type: 'select', default: 'freeze', choices: POWER_IDS.map((id) => ({ value: id, label: POWERS[id].name, icon: POWERS[id].icon, hint: POWERS[id].desc })) },
        { key: 'ult', label: 'Ultimate · key 2', type: 'select', default: 'tremor', choices: ULT_IDS.map((id) => ({ value: id, label: ULTS[id].name, icon: ULTS[id].icon, hint: ULTS[id].desc })) },
    ],
    addToTown(town, open) {
        // the entrance: a little court in the sports park; built with the scoreboard facing south, turned to face the plaza
        town.addBuilder((c0) => {
            const { x: cx, z: cz } = SPOTS.smash, c = turned(c0, cx, cz, 2), W = c.world;
            W.deco(cx - 11, 0, cz - 15, cx + 11, 0.06, cz + 15, c.cmat('#c9576f'));
            W.deco(cx - 9, 0.06, cz - 13, cx + 9, 0.1, cz + 13, c.cmat('#47d3c3'));
            for (const [x0, z0, x1, z1] of [[-9, -13, -8.7, 13], [8.7, -13, 9, 13], [-9, -13, 9, -12.7], [-9, 12.7, 9, 13], [-9, -4.2, 9, -3.9], [-9, 3.9, 9, 4.2], [-0.15, -13, 0.15, -4.2], [-0.15, 4.2, 0.15, 13]])
                W.deco(cx + x0, 0.1, cz + z0, cx + x1, 0.13, cz + z1, c.cmat('#ffffff'));
            W.solid(cx - 9.6, 0, cz - 0.3, cx - 9.0, 5, cz + 0.3, c.cmat('#e8eef5')); W.solid(cx + 9.0, 0, cz - 0.3, cx + 9.6, 5, cz + 0.3, c.cmat('#e8eef5'));
            W.deco(cx - 9, 2.4, cz - 0.05, cx + 9, 4.6, cz + 0.05, c.cmat('#1b1e25', { opacity: 0.45, rough: 0.8 }));
            W.deco(cx - 9, 4.5, cz - 0.1, cx + 9, 4.8, cz + 0.1, c.cmat('#ffffff'));
            // the scoreboard sign at the back, facing the street
            for (const dx of [-8, 8]) W.solid(cx + dx - 0.4, 0, cz - 16.4, cx + dx + 0.4, 12, cz - 15.6, c.cmat('#3a4a7a'));
            W.deco(cx - 10, 9, cz - 16.2, cx + 10, 14, cz - 15.8, c.cmat('#0e1a44'));
            c.addSign(cx, 11.5, cz - 15.75, 19, 4.4, c.signTex('WOBBLY SMASH', 'PRESS E · ARENA BADMINTON', '#1d3fa8'), 0);
            c.addSign(cx, 11.5, cz - 16.25, 19, 4.4, c.signTex('WOBBLY SMASH', '1v1 · 2v2 · 3v3', '#1d3fa8'), Math.PI);
            // a giant shuttlecock
            const sh = new THREE.Group(), white = c.cmat('#ffffff');
            const cork = new THREE.Mesh(c.lib.own(new THREE.SphereGeometry(1.1, 20, 14)), white); cork.position.y = 1.1; sh.add(cork);
            const band = new THREE.Mesh(c.lib.own(new THREE.CylinderGeometry(1.12, 1.12, 0.5, 20)), c.cmat('#f1c40f')); band.position.y = 1.5; sh.add(band);
            const sk = new THREE.Mesh(c.lib.own(new THREE.ConeGeometry(2.4, 3.6, 20, 1, true)), c.lib.own(new THREE.MeshStandardMaterial({ color: '#ffffff', side: THREE.DoubleSide, roughness: 0.6 }))); sk.rotation.x = Math.PI; sk.position.y = 3.4; sh.add(sk);
            sh.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
            sh.position.set(cx + 13.5, 0, cz + 9); sh.rotation.z = 0.25; c.addMesh(sh);
            W.solid(cx + 12.3, 0, cz + 7.8, cx + 14.7, 3, cz + 10.2, null);
            c.addInteractable({ x: cx, y: 0, z: cz + 6, r: 14, h: 6, text: 'Play', obj: 'Wobbly Smash', act: open });
        });
    },
    load: () => import('./index'),
};
