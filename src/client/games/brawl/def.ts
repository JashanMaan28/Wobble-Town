// Wobble Brawl's definition: in the main bundle, so it stays small. The game itself is ./index (its own chunk).
import * as THREE from 'three';
import { animateAvatar, buildAvatar, randomAvatar, seededRng } from '../../engine';
import { GAMES } from '../../../shared/games';
import type { MinigameDef } from '../types';
import { SPOTS } from '../../town/layout';
import { turned } from '../../town/build';
import i_brawl from '@phosphor-icons/core/fill/boxing-glove-fill.svg?raw';
import { CHAMP_INFO, CHAMP_ORDER, champHint, EL_COL, STAGE_INFO } from './info';

export const def: MinigameDef = {
    info: GAMES.brawl,
    icon: i_brawl,
    art: '/art/brawl.webp',
    tone: 'grape',
    blurb: 'Platform fighter: knock everyone off the stage',
    controls: [
        ['The more damage % someone has, the farther they fly. Knock them off the stage. 3 lives each.', '', ''],
        ['Move', 'WASD', 'stick'],
        ['Jump (again in the air)', 'Space', 'JUMP'],
        ['Sprint', 'hold Shift', 'RUN'],
        ['Dash', 'Q', 'DASH button'],
        ['Combo punch: 4 hits, the last one launches', 'Click / J', 'PUNCH button'],
        ['Block', 'hold Right-click / K / F', 'hold the BLOCK button'],
        ['Powers', '1 – 4', 'the four power buttons'],
        ['Ultimate (when the ring is full)', 'G', 'the big round button'],
        ['Lock on · next target', 'R · Tab', ''],
        ['Camera', 'mouse / arrow keys', 'drag the right side'],
        ['Energy pays for sprinting, dashing, jumping and blocking; it refills on the ground', '', ''],
        ['Watching: switch fighter · camera', '← → / click · V', ''],
    ],
    settings: [
        { key: 'mode', label: 'Mode', type: 'select', default: 'solo', hint: 'Teams of 2 or 3 (bots fill the empty spots)', choices: [{ value: 'solo', label: 'Free for all' }, { value: '2v2', label: '2v2' }, { value: '3v3', label: '3v3' }] },
        { key: 'count', label: 'Fighters', type: 'select', default: 4, hint: 'Free for all: every fighter for themselves', choices: [2, 3, 4, 6].map((n) => ({ value: n, label: String(n) })), when: (v) => v.mode === 'solo' || v.mode === undefined },
        { key: 'stage', label: 'Stage', type: 'select', default: 'temple', choices: (['temple', 'twin', 'roof'] as const).map((id) => ({ value: id, label: STAGE_INFO[id].name, icon: STAGE_INFO[id].icon })) },
        { key: 'size', label: 'Map size', type: 'select', default: 'small', hint: 'Big gives more room to run and recover', choices: [{ value: 'small', label: 'Small' }, { value: 'big', label: 'Big' }] },
        { key: 'diff', label: 'Bot difficulty', type: 'select', default: 'normal', choices: [{ value: 'easy', label: 'Easy' }, { value: 'normal', label: 'Normal' }, { value: 'hard', label: 'Hard' }] },
    ],
    picks: [
        { key: 'champ', label: 'Champion', type: 'select', default: 'blaze', choices: CHAMP_ORDER.map((id) => ({ value: id, label: CHAMP_INFO[id].name, icon: CHAMP_INFO[id].icon, hint: champHint(id) })) },
    ],
    addToTown(town, open) {
        // the Brawl Dome, north-west of the plaza; built facing west and turned so the door faces the plaza (south)
        town.addBuilder((c0) => {
            const { x: cx, z: cz } = SPOTS.brawl, c = turned(c0, cx, cz, 1);
            // a round arena wall (you bump into a rough circle of boxes) under a faceted glass dome, as in the picture
            for (const [hx, hz] of [[13, 6], [6, 13], [10.5, 10.5]] as const) c.world.solid(cx - hx, 0, cz - hz, cx + hx, 10, cz + hz, null);
            const own = <T extends { dispose(): void }>(x: T) => c.lib.own(x);
            const add = <T extends THREE.Object3D>(m: T, x: number, y: number, z: number) => { m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; return c.addMesh(m); };
            add(new THREE.Mesh(own(new THREE.CylinderGeometry(14, 14.6, 10, 24)), own(new THREE.MeshStandardMaterial({ color: '#3b2a5a', roughness: 0.6, flatShading: true }))), cx, 5, cz);
            add(new THREE.Mesh(own(new THREE.CylinderGeometry(15.4, 15.6, 0.8, 24)), c.cmat('#c9c3d6')), cx, 0.4, cz);
            const domeG = own(new THREE.SphereGeometry(16, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2));
            const dome = add(new THREE.Mesh(domeG, own(new THREE.MeshStandardMaterial({ color: '#a99bff', roughness: 0.15, metalness: 0.35, flatShading: true, transparent: true, opacity: 0.92, emissive: '#4b2fa8', emissiveIntensity: 0.3, side: THREE.DoubleSide }))), cx, 10, cz);
            dome.scale.y = 0.8;
            const frame = c.addMesh(new THREE.LineSegments(own(new THREE.EdgesGeometry(domeG)), own(new THREE.LineBasicMaterial({ color: '#efe8ff' }))));
            frame.position.set(cx, 10, cz); frame.scale.set(1.005, 0.805, 1.005);
            const ringM = c.lib.own(new THREE.MeshStandardMaterial({ color: '#b56cff', emissive: '#b56cff', emissiveIntensity: 1.2 }));
            for (const [r, y] of [[16.2, 10.1], [14.7, 3]] as const) { const ring = new THREE.Mesh(c.lib.own(new THREE.TorusGeometry(r, 0.35, 8, 64)), ringM); ring.rotation.x = Math.PI / 2; ring.position.set(cx, y, cz); c.addMesh(ring); }
            // the entrance: a lit portal sticking out of the wall, with a banner each side
            for (const dz of [-5.5, 5.5]) c.world.solid(cx - 17.5, 0, cz + dz - 0.7, cx - 13, 10, cz + dz + 0.7, c.cmat('#2a1c44'));
            c.world.solid(cx - 17.5, 8, cz - 6.2, cx - 13, 10.5, cz + 6.2, c.cmat('#2a1c44'));
            c.world.deco(cx - 14, 0.1, cz - 4.8, cx - 13.6, 8, cz + 4.8, c.cmat('#120a20', { emissive: '#7a3cff', ei: 0.35 }));
            const pg = c.lib.own(new THREE.BoxGeometry(0.8, 8, 0.8));
            for (const dz of [-4.6, 4.6]) { const pil = new THREE.Mesh(pg, ringM); pil.position.set(cx - 17.6, 4, cz + dz); c.addMesh(pil); }
            c.addSign(cx - 17.55, 9.25, cz, 11.6, 2.2, c.signTex('WOBBLE BRAWL', 'PRESS E TO FIGHT', '#7a3cff'), -Math.PI / 2);
            for (const dz of [-9.5, 9.5]) c.world.deco(cx - 14.6, 3, cz + dz - 1.2, cx - 14.1, 9, cz + dz + 1.2, c.cmat(dz < 0 ? '#ff4fd8' : '#7a3cff'));
            // a champion statue by the door, fists glowing
            const av = buildAvatar(randomAvatar('Champion', seededRng(0xb4a71))); av.root.position.set(cx - 20, 2.2, cz + 11); av.root.rotation.y = -Math.PI / 2;
            for (let i = 0; i < 20; i++) animateAvatar(av, 'cheer', 0.1, 0, 0, 0.3);
            const fm = c.lib.own(new THREE.MeshBasicMaterial({ color: new THREE.Color(EL_COL.fire).multiplyScalar(2.4) })), fg = c.lib.own(new THREE.SphereGeometry(0.5, 12, 8));
            for (const arm of [av.armL, av.armR]) { const s = new THREE.Mesh(fg, fm); s.position.y = -2.1; arm.add(s); }
            c.addMesh(av.root);
            c.world.solid(cx - 21.6, 0, cz + 9.4, cx - 18.4, 2.2, cz + 12.6, c.cmat('#9aa0ab'));
            c.addInteractable({ x: cx - 20, y: 0, z: cz, r: 9, h: 6, text: 'Fight', obj: 'Wobble Brawl', act: open });
        });
    },
    load: () => import('./index'),
};
