// How things in the wilds look in 3D: Fluffs and Gloomies (built from rounded boxes, in block units), and the
// thing in your hand (a block is a little cube from the atlas, anything else its icon on a flat card).

import * as THREE from 'three';
import { roundedBox } from '../../engine';
import { isBlock } from './blocks';
import { cubeGeo } from './mesher';
import { FLUFF_COLS, type Mob } from './mobs';
import type { IconSheet } from './icons';

export interface MobLook { root: THREE.Group; body: THREE.Object3D; legs: THREE.Object3D[]; mats: THREE.MeshLambertMaterial[]; flash: boolean }

const lam = (color: string, o: THREE.MeshLambertMaterialParameters = {}) => new THREE.MeshLambertMaterial({ color, ...o });

export function mobLook(m: Mob): MobLook {
    const root = new THREE.Group(), mats: THREE.MeshLambertMaterial[] = [], legs: THREE.Object3D[] = [];
    const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.MeshLambertMaterial, x: number, y: number, z: number) => {
        const me = new THREE.Mesh(geo, mat); me.position.set(x, y, z); me.castShadow = true; parent.add(me); if (!mats.includes(mat)) mats.push(mat); return me;
    };
    const body = new THREE.Group(); root.add(body);
    if (m.kind === 'fluff') {
        // a round puffball on two little orange feet: big eyes, pink cheeks and a curly tuft on top
        const puff = lam(FLUFF_COLS[m.col] ?? '#ffffff'), white = lam('#ffffff'), ink = lam('#1d2350'), cheek = lam('#ff8fb8'), foot = lam('#ffa23e');
        add(body, roundedBox(0.84, 0.76, 0.8, 0.36), puff, 0, 0.56, 0);
        add(body, roundedBox(0.26, 0.22, 0.26, 0.1), puff, 0.04, 1.0, 0);
        add(body, roundedBox(0.16, 0.16, 0.16, 0.07), puff, -0.08, 1.12, 0.02);
        for (const s of [-1, 1]) {
            add(body, roundedBox(0.2, 0.24, 0.06, 0.06), white, s * 0.17, 0.66, 0.4);
            add(body, roundedBox(0.1, 0.13, 0.04, 0.03), ink, s * 0.17, 0.64, 0.43);
            add(body, new THREE.BoxGeometry(0.1, 0.05, 0.03), cheek, s * 0.3, 0.5, 0.39);
        }
        for (const s of [-1, 1]) {
            const leg = new THREE.Group(); leg.position.set(s * 0.18, 0.2, 0.04); root.add(leg); legs.push(leg);
            add(leg, roundedBox(0.2, 0.2, 0.3, 0.08), foot, 0, -0.1, 0.05);
        }
    } else {
        const jelly = lam('#3a1f5c', { transparent: true, opacity: 0.88 }), core = lam('#1b0f2e'), eye = new THREE.MeshBasicMaterial({ color: '#5ef0ff' });
        add(body, roundedBox(0.92, 0.92, 0.92, 0.3), jelly, 0, 0.46, 0);
        add(body, roundedBox(0.5, 0.5, 0.5, 0.2), core, 0, 0.42, 0);
        for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.2, 0.05), eye); e.position.set(s * 0.18, 0.6, 0.47); body.add(e); }
        const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.05, 0.05), eye); mouth.position.set(0, 0.36, 0.47); body.add(mouth);
    }
    return { root, body, legs, mats, flash: false };
}

/** every frame: follow the mob, waddle or hop, flash red when hit, sink as it melts */
export function animMob(L: MobLook, m: Mob, alpha: number, prev: THREE.Vector3): void {
    const p = m.body.pos;
    L.root.position.set(prev.x + (p.x - prev.x) * alpha, prev.y + (p.y - prev.y) * alpha, prev.z + (p.z - prev.z) * alpha);
    L.root.rotation.y = m.yaw;
    const sp = Math.hypot(m.body.vel.x, m.body.vel.z);
    if (m.kind === 'fluff') {
        // a waddle: the feet step in turn and the puff bounces and rocks
        const sw = Math.sin(m.t * 12) * Math.min(1, sp) * 0.7;
        L.legs.forEach((l, n) => { l.rotation.x = n ? sw : -sw; });
        L.body.position.y = Math.abs(Math.sin(m.t * 12)) * Math.min(1, sp) * 0.12;
        L.body.rotation.z = Math.sin(m.t * 6) * Math.min(1, sp) * 0.12;
    } else {
        const air = !m.body.grounded, squash = air ? 1.12 : 1 - Math.max(0, Math.sin(m.t * 5)) * 0.08;
        L.body.scale.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash));
        const melt = Math.min(1, m.melt / 4); L.body.scale.y *= 1 - melt * 0.6;
    }
    const fl = m.hurtT > 0;
    if (fl !== L.flash) { L.flash = fl; for (const mt of L.mats) mt.emissive.set(fl ? '#ff2020' : '#000000'); }
}

export function disposeLook(o: THREE.Object3D | null): void {
    if (!o) return;
    o.removeFromParent();
    o.traverse((c) => {
        const me = c as THREE.Mesh; if (!me.isMesh) return;
        me.geometry.dispose();
        const ms = Array.isArray(me.material) ? me.material : [me.material];
        for (const m of ms) { const t = (m as THREE.MeshBasicMaterial).map; if (t && t.userData.own) t.dispose(); m.dispose(); }
    });
}

/** the thing in a hand: a block cube, or the item's picture on a card. `atlas` is shared, not disposed. */
export function heldMesh(id: number, atlas: THREE.Texture, glow: THREE.Texture, icons: IconSheet | null): THREE.Group {
    const g = new THREE.Group();
    if (!id) return g;
    if (isBlock(id)) {
        const m = new THREE.Mesh(cubeGeo(id, 1), new THREE.MeshLambertMaterial({ map: atlas, emissive: '#ffffff', emissiveMap: glow, transparent: true, alphaTest: 0.4 }));
        g.add(m); return g;
    }
    const n = icons?.cell.get(id);
    if (n === undefined || !icons) return g;
    const cv = document.createElement('canvas'); cv.width = cv.height = 32;
    cv.getContext('2d')!.drawImage(icons.canvas, (n % icons.cols) * 32, Math.floor(n / icons.cols) * 32, 32, 32, 0, 0, 32, 32);
    const tex = new THREE.CanvasTexture(cv); tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter; tex.colorSpace = THREE.SRGBColorSpace; tex.userData.own = true;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.4), new THREE.MeshLambertMaterial({ map: tex, transparent: true, alphaTest: 0.5, side: THREE.DoubleSide }));
    g.add(m);
    return g;
}
