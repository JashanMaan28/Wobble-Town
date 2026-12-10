// The scene for Wobble Defense's game card (public/art/defense.webp): /e2e/harness/thumbnail.html on the dev server.
// The game's own Blossom Vale map, unit and enemy models and bloom: the Oni Warlord leads a wave up the road while
// units on both sides hit it, every attack clip stopped at its moment of impact. scripts/defense-thumbnail.mjs
// draws it at 1280×960 and saves the card at 640×480. ?orbit=1 lets you move the camera (it logs where it is).
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { MaterialLib, World } from '../../src/client/engine';
import { Bloom } from '../../src/client/engine/bloom';
import { ENEMIES, UNITS, worldOf } from '../../src/client/games/defense/content/index';
import { HILL_H, buildMap } from '../../src/client/games/defense/view/mapView';
import { enemyModel, loadAllEnemyArt, loadAllUnitArt, playClip, setLevelParts, stepEnemy, unitModel, type EnemyModel, type UnitModel } from '../../src/client/games/defense/view/models';

const q = new URLSearchParams(location.search);
const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
r.setPixelRatio(devicePixelRatio);
r.shadowMap.enabled = true;
r.shadowMap.type = THREE.PCFShadowMap;
r.toneMapping = THREE.ACESFilmicToneMapping;
document.body.appendChild(r.domElement);
const scene = new THREE.Scene();
const lib = new MaterialLib();
const world = worldOf('blossom')!;
const terrain = new World();
terrain.groundY = 0;
const mapRoot = new THREE.Group();
scene.add(mapRoot);
buildMap(world, terrain, lib, mapRoot, false);
terrain.flush(mapRoot);
{   // the world's two sky colours as a gradient, blue at the top
    const c = document.createElement('canvas'); c.width = 2; c.height = 256;
    const g = c.getContext('2d')!, grad = g.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, world.look.sky[1]!); grad.addColorStop(0.75, world.look.sky[0]!);
    g.fillStyle = grad; g.fillRect(0, 0, 2, 256);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    scene.background = tex;
}
scene.fog = new THREE.Fog(world.look.fog, 70, 220);
scene.add(new THREE.HemisphereLight('#fff4ea', '#6a8a55', 1.35));
const sun = new THREE.DirectionalLight('#fff1dc', 2.7);
sun.position.set(-14, 60, 40); sun.target.position.set(16, 0, -2);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.bias = -0.0004;
Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, far: 200 });
scene.add(sun, sun.target);
const cam = new THREE.PerspectiveCamera(36, 4 / 3, 0.5, 600);
cam.position.set(2, 9, 29);
const look = new THREE.Vector3(16.5, 5.2, -2.5);
cam.lookAt(look);

await Promise.all([loadAllUnitArt(UNITS.values()), loadAllEnemyArt(ENEMIES.values())]);

// ---- the wave, walking up the road (x = 16) toward the camera
const FLY_Y = 5;
type Foe = { id: string; x: number; z: number; t?: number; frozen?: boolean; shield?: boolean };
const foes: Foe[] = [
    { id: 'oni', x: 16, z: -5.5, t: 0.35 },
    { id: 'grunt', x: 14.8, z: 3.5, t: 0.2 }, { id: 'grunt', x: 17.4, z: 1.2, t: 0.55 },
    { id: 'dasher', x: 16.4, z: 9.5, t: 0.1 },
    { id: 'flare', x: 17.6, z: 4.8, t: 0.3 }, { id: 'twin', x: 14.4, z: -0.6, t: 0.05, frozen: true },
    { id: 'troll', x: 17.6, z: -12, t: 0.4 }, { id: 'guard', x: 14.6, z: -11, t: 0.6, shield: true },
    { id: 'kite', x: 19.5, z: -1, t: 0.3 }, { id: 'drone', x: 12.5, z: -7.5, t: 0.5 },
];
const enemies: { v: EnemyModel; f: Foe; fly: boolean }[] = [];
for (const f of foes) {
    const def = ENEMIES.get(f.id)!, boss = def.traits.includes('boss'), fly = def.traits.includes('flying');
    const v = enemyModel(lib, def, boss);
    v.root.position.set(f.x, fly ? FLY_Y : 0, f.z);
    v.body.rotation.y = 0;   // walking +z, toward the camera
    v.ice.visible = !!f.frozen;
    v.shield.visible = !!f.shield;
    v.hp.visible = false;
    stepEnemy(v, f.t ?? 0, false, fly);
    scene.add(v.root);
    enemies.push({ v, f, fly });
}
for (const e of enemies) e.v.hp.quaternion.copy(cam.quaternion);
const at = (id: string, i = 0): THREE.Vector3 => {
    const e = enemies.filter((o) => o.f.id === id)[i]!;
    return new THREE.Vector3(e.f.x, e.fly ? FLY_Y + 0.6 : 1.6 * (id === 'oni' ? 2.4 : 1), e.f.z);
};

// ---- the defenders, mid-attack
type Hero = { id: string; x: number; z: number; hill?: boolean; target: THREE.Vector3; t: number; level?: number };
const heroes: Hero[] = [
    { id: 'kenji', x: 11.2, z: 5.2, target: at('grunt'), t: 0.28, level: 7 },
    { id: 'taro', x: 20.4, z: 9.0, target: at('dasher'), t: 0.16, level: 6 },
    { id: 'mina', x: 21.2, z: 2.6, target: at('flare'), t: 0.3, level: 6 },
    { id: 'ryuu', x: 20.6, z: -5.5, target: at('oni'), t: 0.3, level: 6 },
    { id: 'zero', x: 11.4, z: -4.2, target: at('oni'), t: 0.38, level: 6 },
    { id: 'aya', x: 25.5, z: -1.5, hill: true, target: at('kite'), t: 0.36, level: 7 },
    { id: 'hana', x: 4.5, z: -1.8, hill: true, target: at('oni'), t: 0.3, level: 6 },
    { id: 'kaede', x: 27.5, z: -4.6, hill: true, target: at('guard'), t: 0.3, level: 6 },
];
const units: UnitModel[] = [];
for (const h of heroes) {
    const def = UNITS.get(h.id)!;
    const v = unitModel(lib, def);
    const y = h.hill ? HILL_H : 0;
    v.root.position.set(h.x, y, h.z);
    v.body.rotation.y = Math.atan2(h.target.x - h.x, h.target.z - h.z);
    const lv = h.level ?? 6;
    setLevelParts(v, lv);
    v.pips.visible = false;   // level pips read as clutter at card size
    playClip(v, 'attack');
    for (const a of v.anims.values()) a.update(h.t);
    scene.add(v.root);
    units.push(v);
}

// ---- what the attacks look like: bolts from each unit to its target, bursts where they land
const glow = (col: string, ei = 2.2) => lib.get(col, { emissive: col, ei, noShadow: true });
function bolt(a: THREE.Vector3, b: THREE.Vector3, col: string, w = 0.12): void {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(w, w, 1, 6), glow(col));
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.scale.y = a.distanceTo(b);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    m.castShadow = false;
    scene.add(m);
}
function burst(p: THREE.Vector3, col: string, size: number, n = 7, seed = 1): void {
    let s = seed;
    const rnd = (): number => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(size, 1), glow(col, 2.6));
    core.position.copy(p); scene.add(core);
    for (let i = 0; i < n; i++) {
        const d = new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize().multiplyScalar(size * (1.1 + rnd()));
        const m = new THREE.Mesh(new THREE.IcosahedronGeometry(size * (0.25 + rnd() * 0.3), 0), glow(i % 2 ? '#fff3bf' : col, 2.4));
        m.position.copy(p).add(d); scene.add(m);
    }
}
function zigzag(a: THREE.Vector3, b: THREE.Vector3, col: string, seed = 3): void {
    let s = seed;
    const rnd = (): number => { s = (s * 16807) % 2147483647; return s / 2147483647 - 0.5; };
    let prev = a.clone();
    for (let i = 1; i <= 7; i++) {
        const p = a.clone().lerp(b, i / 7);
        if (i < 7) p.add(new THREE.Vector3(rnd() * 1.4, rnd() * 1.2, rnd() * 1.4));
        bolt(prev, p, col, 0.09);
        prev = p;
    }
}
const from = (i: number, up = 2.6): THREE.Vector3 => units[i]!.root.position.clone().add(new THREE.Vector3(0, up, 0));
// Aya's arrow at the kite
bolt(from(5, 3.2), at('kite').add(new THREE.Vector3(0, 0, 0.6)), '#fff3bf', 0.07);
burst(at('kite'), '#ffffff', 0.35, 5, 4);
// Hana's fireball, on its way to the Oni
const fb = from(6, 3.4).lerp(at('oni'), 0.62);
burst(fb, '#ff7a3a', 0.75, 9, 7);
bolt(from(6, 3.4).lerp(at('oni'), 0.35), fb, '#ffb347', 0.22);
// Kaede's lightning on the guard, and Ryuu and Zero striking the Oni
zigzag(from(7, 4.2), at('guard'), '#ffe24a', 5);
burst(at('guard'), '#ffe24a', 0.5, 6, 9);
burst(at('oni').add(new THREE.Vector3(1.2, 0.4, 1.0)), '#ffffff', 0.55, 7, 11);
burst(at('oni').add(new THREE.Vector3(-1.2, -0.6, 1.2)), '#cc5de8', 0.6, 8, 13);
// Kenji's and Taro's hits
burst(at('grunt').add(new THREE.Vector3(0.2, 0.4, 0.3)), '#ffffff', 0.38, 6, 17);
burst(at('dasher').add(new THREE.Vector3(0.5, 0.3, 0.2)), '#ffd43b', 0.42, 6, 19);
bolt(from(2, 2.4), at('flare'), '#a5d8ff', 0.1);
burst(at('flare'), '#a5d8ff', 0.4, 6, 21);
// petals drifting over it all
{
    let s = 23;
    const rnd = (): number => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    const petal = new THREE.PlaneGeometry(0.28, 0.2);
    for (let i = 0; i < 90; i++) {
        const m = new THREE.Mesh(petal, lib.get(i % 3 ? '#ffc9de' : '#ffe3ee', { emissive: '#ffb3cf', ei: 0.25, noShadow: true }));
        (m.material as THREE.Material).side = THREE.DoubleSide;
        m.position.set(-2 + rnd() * 36, 1 + rnd() * 12, -18 + rnd() * 36);
        m.rotation.set(rnd() * 6, rnd() * 6, rnd() * 6);
        scene.add(m);
    }
}

// ---- draw
const bloom = new Bloom(r);
const resize = (): void => { r.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); };
addEventListener('resize', resize); resize();
let orbit: OrbitControls | null = null;
if (q.get('orbit')) {
    orbit = new OrbitControls(cam, r.domElement);
    orbit.target.copy(look); orbit.update();
    orbit.addEventListener('end', () => console.log('camera', cam.position.toArray().map((x) => x.toFixed(1)).join(', '), 'look', orbit!.target.toArray().map((x) => x.toFixed(1)).join(', ')));
}
const draw = (): void => {
    if (bloom.supported) bloom.render(scene, cam, 0.45, 0.88);
    else r.render(scene, cam);
};
r.setAnimationLoop(() => { orbit?.update(); draw(); });
(window as unknown as Record<string, unknown>).thumb = {
    ready: true,
    look(px: number, py: number, pz: number, tx: number, ty: number, tz: number, fov = 38) {
        cam.position.set(px, py, pz); look.set(tx, ty, tz); cam.lookAt(look); cam.fov = fov; cam.updateProjectionMatrix();
        orbit?.target.copy(look);
        for (const e of enemies) e.v.hp.quaternion.copy(cam.quaternion);
    },
};
