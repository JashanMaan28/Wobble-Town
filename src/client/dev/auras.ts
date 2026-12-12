// Dev only (not part of the build): Wobble RNG auras on avatars, in a grid, with the game's bloom, to check how they
// look. Open /auras.html?tier=legendary (or &ids=a,b), &t=4.2 to stop the clock there (for screenshots), &day=1 for
// daylight (the bloom threshold is higher by day), &cols=3, &title=1 for the titles over the heads.

import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { DEFAULT_AVATAR } from '../engine/avatar/items';
import { buildAvatar } from '../engine/avatar/build';
import { loadAvatarModels } from '../engine/avatar/models';
import { Bloom } from '../engine/bloom';
import { AURAS, type Tier } from '../../shared/rng/auras';
import { AuraFx } from '../town/rng/fx';

const q = new URLSearchParams(location.search);
const tier = q.get('tier') as Tier | null;
const ids = q.get('ids')?.split(',') ?? AURAS.filter((a) => !tier || a.tier === tier).map((a) => a.id);
const frozen = q.has('t') ? Number(q.get('t')) : null;
const day = q.get('day') === '1';

const canvas = document.getElementById('c') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
scene.background = new THREE.Color(day ? '#9cc8ec' : '#1a2340');
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = day ? 0.5 : 0.25;
scene.add(new THREE.HemisphereLight('#ffffff', '#6b7a5a', day ? 1.4 : 0.5));
const sun = new THREE.DirectionalLight('#fff3df', day ? 2.4 : 0.6); sun.position.set(4, 10, 7); scene.add(sun);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ color: day ? '#8fbf6a' : '#2b3a4a' }));
ground.rotation.x = -Math.PI / 2; scene.add(ground);

const cols = Number(q.get('cols')) || Math.ceil(Math.sqrt(ids.length * 1.4)), gap = 16, rowD = 18;
const rows = Math.ceil(ids.length / cols);
const label = document.getElementById('l')!;
const fxs: AuraFx[] = [];
const spots: THREE.Vector3[] = [];
ids.forEach((id, n) => {
    const av = buildAvatar(JSON.parse(JSON.stringify(DEFAULT_AVATAR)));
    const x = (n % cols - (cols - 1) / 2) * gap, z = -Math.floor(n / cols) * rowD;
    av.root.position.set(x, 0, z);
    av.root.rotation.y = q.get('view') === 'back' ? Math.PI : 0.35;
    scene.add(av.root);
    const fx = new AuraFx(id, { detail: 1, tagY: 7.2, title: q.get('title') === '1' });
    fx.group.position.copy(av.root.position); fx.group.rotation.y = av.root.rotation.y;
    fx.target = 1;
    scene.add(fx.group);
    fxs.push(fx);
    spots.push(new THREE.Vector3(x, -1, z));
    const d = document.createElement('div'); d.textContent = `${fx.aura.name} (${fx.aura.tier})`; d.style.position = 'absolute'; label.appendChild(d);
});
const cam = new THREE.PerspectiveCamera(40, 1, 0.5, 4000);
const self = q.get('cam') === 'self';
const fit = () => {
    const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); cam.aspect = w / h;
    if (self) {
        // the game's own camera behind the player: 16 away, pitched 0.35, 70 degrees, looking at the head
        cam.fov = 70; const d = Number(q.get('dist')) || 16;
        cam.position.set(Math.sin(0.35 + Math.PI) * 0 , 4.7 + Math.sin(0.35) * d, Math.cos(0.35) * d); cam.lookAt(0, 4.7, 0); cam.updateProjectionMatrix();
        return;
    }
    const dist = Math.max(cols * gap / cam.aspect, rows * rowD) * 1.25 + 14;
    const cz = -(rows - 1) * rowD / 2;
    cam.position.set(0, 6 + dist * 0.45, cz + dist * 0.9); cam.lookAt(0, 6, cz); cam.updateProjectionMatrix();
};
addEventListener('resize', fit); fit();
const bloom = new Bloom(renderer);
bloom.setSamples(4);
const clock = new THREE.Clock();
let t = frozen ?? 0;
const v = new THREE.Vector3();
void loadAvatarModels().then(() => { (window as unknown as { __ready: boolean }).__ready = true; });
renderer.setAnimationLoop(() => {
    const dt = Math.min(0.05, clock.getDelta());
    if (frozen === null) t += dt;
    const px = renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)));
    for (const fx of fxs) { fx.setPx(px); fx.update(t, frozen === null ? dt : 1); }
    if (bloom.supported) bloom.render(scene, cam, day ? 0.22 : 0.87, day ? 1.25 : 0.7); else renderer.render(scene, cam);
    [...label.children].forEach((d, i) => {
        v.copy(spots[i]!).project(cam);
        const el = d as HTMLElement;
        el.style.left = `${(v.x * 0.5 + 0.5) * innerWidth - 50}px`; el.style.top = `${(-v.y * 0.5 + 0.5) * innerHeight}px`;
    });
});
