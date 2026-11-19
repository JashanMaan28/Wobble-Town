// Wobble Brawl's definition: in the main bundle, so it stays small. The game itself is ./index (its own chunk).
import * as THREE from 'three';
import { animateAvatar, buildAvatar, randomAvatar, seededRng } from '../../engine';
import { GAMES } from '../../../shared/games';
import type { MinigameDef } from '../types';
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
        // the Brawl Dome, east of the parking lot
        town.addBuilder((c) => {
            const cx = 196, cz = 72;
            c.world.solid(cx - 12, 0, cz - 12, cx + 12, 10, cz + 12, c.cmat('#3b2a5a'));
            const dome = (new THREE.Mesh(c.lib.own(new THREE.SphereGeometry(17, 40, 16, 0, Math.PI * 2, 0, Math.PI / 2)), c.lib.own(new THREE.MeshStandardMaterial({ color: '#6a3cc8', roughness: 0.25, metalness: 0.4 }))));
            dome.scale.y = 0.62; dome.position.set(cx, 10, cz); dome.castShadow = true; c.addMesh(dome);
            const ringM = c.lib.own(new THREE.MeshStandardMaterial({ color: '#b56cff', emissive: '#b56cff', emissiveIntensity: 1.2 }));
            const ring = new THREE.Mesh(c.lib.own(new THREE.TorusGeometry(17, 0.35, 8, 64)), ringM); ring.rotation.x = Math.PI / 2; ring.position.set(cx, 10.1, cz); c.addMesh(ring);
            c.world.deco(cx - 12.2, 0, cz - 4, cx - 11.9, 7, cz + 4, c.cmat('#120a20'));
            const pg = c.lib.own(new THREE.BoxGeometry(0.8, 8, 0.8));
            for (const dz of [-4.6, 4.6]) { const pil = new THREE.Mesh(pg, ringM); pil.position.set(cx - 12.3, 4, cz + dz); c.addMesh(pil); }
            c.addSign(cx - 12.35, 8.6, cz, 18, 2.2, c.signTex('WOBBLE BRAWL', 'PRESS E TO FIGHT', '#7a3cff'), -Math.PI / 2);
            // a champion statue by the door, fists glowing
            const av = buildAvatar(randomAvatar('Champion', seededRng(0xb4a71))); av.root.position.set(cx - 18, 2.2, cz + 9); av.root.rotation.y = -Math.PI / 2;
            for (let i = 0; i < 20; i++) animateAvatar(av, 'cheer', 0.1, 0, 0, 0.3);
            const fm = c.lib.own(new THREE.MeshBasicMaterial({ color: new THREE.Color(EL_COL.fire).multiplyScalar(2.4) })), fg = c.lib.own(new THREE.SphereGeometry(0.5, 12, 8));
            for (const arm of [av.armL, av.armR]) { const s = new THREE.Mesh(fg, fm); s.position.y = -2.1; arm.add(s); }
            c.addMesh(av.root);
            c.world.solid(cx - 19.6, 0, cz + 7.4, cx - 16.4, 2.2, cz + 10.6, c.cmat('#9aa0ab'));
            c.addInteractable({ x: cx - 16, y: 0, z: cz, r: 9, h: 6, text: 'Fight', obj: 'Wobble Brawl', act: open });
        });
    },
    load: () => import('./index'),
};
