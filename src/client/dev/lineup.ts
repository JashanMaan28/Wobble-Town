// Dev only (not part of the build): every item of one kind on its own avatar, in a grid, to check models made in
// Sculta or Blender in the game's own renderer. Open /lineup.html?cat=hat (hat, faceAcc, neck, shoulder, back, pkg,
// hair), &ids=a,b to pick items, &view=back|side|top|front, &plus=1 for only the shop's items.

import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { AVATAR_ITEMS, DEFAULT_AVATAR, type AvatarConfig } from '../engine/avatar/items';
import { buildAvatar } from '../engine/avatar/build';
import { loadAvatarModels } from '../engine/avatar/models';
import { isDrop, isPremium } from '../../shared/shop';

const q = new URLSearchParams(location.search);
const cat = (q.get('cat') ?? 'hat') as keyof typeof AVATAR_ITEMS;
let ids = (q.get('ids')?.split(',') ?? [...AVATAR_ITEMS[cat]]).filter((i) => i !== 'none');
if (q.get('plus')) ids = ids.filter(isPremium);
if (q.get('rng')) ids = ids.filter(isDrop);
const view = q.get('view') ?? 'front';

const canvas = document.getElementById('c') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
scene.background = new THREE.Color('#cfe3f3');
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.5;
scene.add(new THREE.HemisphereLight('#ffffff', '#88a070', 1.4));
const sun = new THREE.DirectionalLight('#fff3df', 2.4); sun.position.set(4, 10, 7); scene.add(sun);

const headOnly = cat === 'hat' || cat === 'hair' || cat === 'faceAcc';
const cols = Math.ceil(Math.sqrt(ids.length * 1.6)), gap = headOnly ? 3.4 : cat === 'back' ? 8.6 : 4.2, rowH = headOnly ? 3.6 : cat === 'pkg' || cat === 'back' ? 7.5 : 6.4;
const rows = Math.ceil(ids.length / cols);
ids.forEach((id, n) => {
    const c: AvatarConfig = JSON.parse(JSON.stringify(DEFAULT_AVATAR));
    (c as unknown as Record<string, string>)[cat] = id;
    if (cat !== 'hair' && cat !== 'pkg') c.hair = cat === 'hat' ? 'buzz' : c.hair;
    const av = buildAvatar(c);
    av.root.position.set((n % cols - (cols - 1) / 2) * gap, -Math.floor(n / cols) * rowH, 0);
    av.root.rotation.y = view === 'back' ? Math.PI : view === 'side' ? Math.PI / 2 : view === 'three' ? 0.6 : 0;
    if (headOnly) for (const ch of av.body.children) ch.visible = ch === av.headPivot;
    scene.add(av.root);
});
const cam = new THREE.PerspectiveCamera(22, 1, 1, 2000);
const focusY = headOnly ? 5 : cat === 'pkg' || cat === 'back' ? 3 : 4.6;
const fit = () => {
    const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); cam.aspect = w / h;
    const spanX = cols * gap, spanY = rows * rowH;
    const dist = Math.max(spanY / 2 / Math.tan(THREE.MathUtils.degToRad(11)), spanX / 2 / Math.tan(THREE.MathUtils.degToRad(11)) / cam.aspect) + 4;
    const cy = focusY - (rows - 1) * rowH / 2;
    if (view === 'top') cam.position.set(0, cy + dist, 0.01); else cam.position.set(0, cy + dist * 0.12, dist);
    cam.lookAt(0, cy, 0); cam.updateProjectionMatrix();
};
addEventListener('resize', fit); fit();
void loadAvatarModels().then(() => { (window as unknown as { __ready: boolean }).__ready = true; });
renderer.setAnimationLoop(() => renderer.render(scene, cam));
