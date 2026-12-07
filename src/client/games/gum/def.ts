// Wobble Gum's definition: in the main bundle, so it stays small. The game itself is ./index (its own chunk).
import * as THREE from 'three';
import { GAMES } from '../../../shared/games';
import type { MinigameDef } from '../types';
import { SPOTS } from '../../town/layout';
import icon from '@phosphor-icons/core/fill/balloon-fill.svg?raw';

export const def: MinigameDef = {
    info: GAMES.gum,
    icon,
    art: '/art/gum.webp',
    tone: 'berry',
    blurb: 'Blow bubbles, sell them, and float up to new islands',
    controls: [
        ['Blow a bubble: the bigger it is, the higher you jump. Sell it at a SELL stand for coins, buy flavours that hold more, and ride a full bubble up to the next island, where bubbles sell for more.', '', ''],
        ['Blow', 'hold Click / F', 'hold the BLOW button'],
        ['Jump (your bubble lifts you)', 'Space', 'the jump button'],
        ['Sell at a stand', 'E', 'the Sell button'],
        ['Shop: flavours, gum, islands', 'B', 'the Shop button'],
    ],
    settings: [],
    picks: [],
    addToTown(town, open) {
        // a giant gumball machine
        town.addBuilder((c) => {
            const { x: cx, z: cz } = SPOTS.gum, W = c.world;
            const own = <T extends { dispose(): void }>(x: T) => c.lib.own(x);
            const red = c.cmat('#e03131'), dark = c.cmat('#a61e1e'), chrome = c.cmat('#dee2e6', { metal: 0.7, rough: 0.25 });
            W.solid(cx - 4.5, 0, cz - 4.5, cx + 4.5, 0.6, cz + 4.5, dark);
            W.solid(cx - 3.5, 0.6, cz - 3.5, cx + 3.5, 7, cz + 3.5, red);
            W.deco(cx - 1.4, 1.4, cz + 3.5, cx + 1.4, 3, cz + 3.8, c.cmat('#212529'));
            W.deco(cx - 0.7, 4.2, cz + 3.5, cx + 0.7, 5.6, cz + 3.9, chrome);
            W.solid(cx - 4, 7, cz - 4, cx + 4, 7.8, cz + 4, chrome);
            W.solid(cx - 4, 7.8, cz - 4, cx + 4, 16, cz + 4, null);
            const glass = c.addMesh(new THREE.Mesh(own(new THREE.SphereGeometry(5.4, 20, 14)), own(new THREE.MeshStandardMaterial({ color: '#d7f1ff', transparent: true, opacity: 0.32, roughness: 0.05, depthWrite: false }))));
            glass.position.set(cx, 12.4, cz); glass.renderOrder = 2;
            const ballG = own(new THREE.SphereGeometry(1, 10, 8));
            const cols = ['#ff7eb6', '#5c9dff', '#8ce04a', '#ffa23e', '#a45cff', '#ffd43b'].map((k) => own(new THREE.MeshStandardMaterial({ color: k, roughness: 0.3 })));
            for (let i = 0; i < 26; i++) {
                const a = i * 2.399, r = 3.6 * Math.sqrt((i % 9 + 1) / 9), h = 8.6 + ((i * 7) % 10) * 0.42;
                const b = c.addMesh(new THREE.Mesh(ballG, cols[i % cols.length]));
                b.position.set(cx + Math.cos(a) * r * 0.85, h, cz + Math.sin(a) * r * 0.85);
            }
            W.deco(cx - 2.6, 17.4, cz - 2.6, cx + 2.6, 18.4, cz + 2.6, red);
            W.deco(cx - 1, 18.4, cz - 1, cx + 1, 19.2, cz + 1, chrome);
            W.deco(cx - 6, 5.2, cz + 4.2, cx + 6, 7.6, cz + 4.5, c.cmat('#c2255c'));
            c.addSign(cx, 6.4, cz + 4.55, 11.6, 2.2, c.signTex('WOBBLE GUM', 'PRESS E · BLOW BUBBLES', '#c2255c'), 0);
            c.addInteractable({ x: cx, y: 0, z: cz + 8, r: 9, h: 6, text: 'Blow bubbles', obj: 'Wobble Gum', act: open });
        });
    },
    load: () => import('./index'),
};
