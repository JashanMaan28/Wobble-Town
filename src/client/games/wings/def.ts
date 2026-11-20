// Wobble Wings' definition: in the main bundle, so it stays small. The game itself is ./index (its own chunk).
import { GAMES } from '../../../shared/games';
import { PL_WHEEL } from '../../town/vehicles/planePhysics';
import { VehicleParts } from '../../town/vehicles/models';
import type { MinigameDef } from '../types';
import { SPOTS } from '../../town/layout';
import { turned } from '../../town/build';
import icon from '@phosphor-icons/core/fill/airplane-tilt-fill.svg?raw';
import dice from '@phosphor-icons/core/fill/dice-five-fill.svg?raw';
import { MAP_ICON, MAP_NAME, MAP_ORDER } from './info';
import * as THREE from 'three';

export const def: MinigameDef = {
    info: GAMES.wings,
    icon,
    art: '/art/wings.webp',
    tone: 'sky',
    blurb: 'Dogfight: lock on, fire missiles, dodge with flares',
    controls: [
        ['Keep your nose on an enemy to lock on, then fire a homing missile, or shred them with the guns. Fly through rings for boost (blue) and repairs (green), and don\'t fly into the scenery.', '', ''],
        ['Steer (the stick pulls the nose up and down too)', 'Mouse · A D / ← →', 'stick'],
        ['Throttle', 'W S / ↑ ↓', 'the up and down buttons'],
        ['Boost', 'hold Shift', 'hold the boost button'],
        ['Guns', 'hold Click / F', 'hold the big crosshair button'],
        ['Missile (when locked)', 'Right-click / Q', 'the rocket button'],
        ['Flares', 'E', 'the sparkle button'],
        ['Scores', 'hold Tab', 'the scores button'],
        ['Watching: next pilot', 'Click · ← →', 'the arrow buttons'],
    ],
    settings: [
        { key: 'mode', label: 'Mode', type: 'select', default: 'ffa', choices: [{ value: 'ffa', label: 'Free-for-all' }, { value: 'teams', label: 'Teams' }] },
        { key: 'map', label: 'Map', type: 'select', default: 'isles', choices: [...MAP_ORDER.map((id) => ({ value: id, label: MAP_NAME[id], icon: MAP_ICON[id] })), { value: 'random', label: 'Random', icon: dice }] },
        { key: 'kills', label: 'Kills to win', type: 'select', default: 15, hint: 'Teams: double, for the whole team', choices: [10, 15, 25].map((n) => ({ value: n, label: String(n) })) },
        { key: 'n', label: 'Pilots', type: 'select', default: 6, hint: 'Bots fill the empty spots', choices: [4, 6, 8].map((n) => ({ value: n, label: String(n) })) },
        { key: 'diff', label: 'Bot skill', type: 'select', default: 'normal', choices: [{ value: 'easy', label: 'Easy' }, { value: 'normal', label: 'Normal' }, { value: 'hard', label: 'Hard' }] },
    ],
    picks: [],
    addToTown(town, open) {
        // the hangar at the airfield; built opening south, turned to open east onto the runway
        town.addBuilder((c0) => {
            const { x: cx, z: cz } = SPOTS.wings, c = turned(c0, cx, cz, 1), W = c.world;
            W.solid(cx - 18, 0, cz - 12, cx + 18, 0.4, cz + 10, c.cmat('#c9ccd1'));
            // low side walls under a curved, ribbed blue roof (as in the picture), open at the front
            for (const sx of [-1, 1]) W.solid(cx + sx * 17.5 - 0.5, 0.4, cz - 12, cx + sx * 17.5 + 0.5, 7, cz + 10, c.cmat('#8d99ae'));
            W.solid(cx - 18, 0.4, cz - 12.5, cx + 18, 7, cz - 11.5, c.cmat('#8d99ae'));
            for (const sx of [-1, 1]) W.solid(cx + sx * 15 - 0.5, 7, cz - 12, cx + sx * 15 + 0.5, 12, cz + 10, null);
            W.solid(cx - 12, 7, cz - 12.5, cx + 12, 17, cz - 11.5, null);
            const own = <T extends { dispose(): void }>(x: T) => c.lib.own(x);
            const roofM = own(new THREE.MeshStandardMaterial({ color: '#3d6fd1', roughness: 0.5, metalness: 0.3, flatShading: true, side: THREE.DoubleSide }));
            const roofG = own(new THREE.CylinderGeometry(18.4, 18.4, 23.4, 20, 1, true, -Math.PI / 2, Math.PI)); roofG.rotateX(-Math.PI / 2);
            const roof = c.addMesh(new THREE.Mesh(roofG, roofM)); roof.position.set(cx, 7, cz - 1); roof.scale.y = 0.6; roof.castShadow = true; roof.receiveShadow = true;
            const back = c.addMesh(new THREE.Mesh(own(new THREE.CircleGeometry(18, 20, 0, Math.PI)), own(new THREE.MeshStandardMaterial({ color: '#8d99ae', roughness: 0.8, side: THREE.DoubleSide }))));
            back.position.set(cx, 7, cz - 12); back.scale.y = 0.6;
            for (const dz of [-12.7, 10.7]) { const rim = c.addMesh(new THREE.Mesh(own(new THREE.TorusGeometry(18.4, 0.45, 6, 20, Math.PI)), c.cmat('#e8eef5'))); rim.position.set(cx, 7, cz + dz); rim.scale.y = 0.6; }
            W.deco(cx - 10, 11.5, cz + 10.2, cx + 10, 15.5, cz + 10.6, c.cmat('#0b2f6b'));
            c.addSign(cx, 13.5, cz + 10.65, 19, 3.6, c.signTex('WOBBLE WINGS', 'PRESS E · DOGFIGHT', '#0b2f6b'), 0);
            for (const sx of [-1, 1]) W.deco(cx + sx * 9.5 - 0.15, 7, cz + 10.3, cx + sx * 9.5 + 0.15, 11.5, cz + 10.5, c.cmat('#e8eef5'));
            const parts = new VehicleParts();
            const p = parts.plane('#3a86ff'); p.root.position.set(cx - 4, PL_WHEEL + 0.4, cz - 2); p.root.rotation.y = Math.PI * 0.85; c.addMesh(p.root);
            const q = parts.plane('#ff5a5a'); q.root.position.set(cx + 8, PL_WHEEL + 0.55, cz - 4); q.root.rotation.y = -Math.PI * 0.8; c.addMesh(q.root);
            c.addInteractable({ x: cx, y: 0, z: cz + 14, r: 12, h: 6, text: 'Dogfight', obj: 'Wobble Wings', act: open });
        });
    },
    load: () => import('./index'),
};
