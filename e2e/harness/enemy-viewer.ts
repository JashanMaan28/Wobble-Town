// Watch the enemies through the game's own model code: /e2e/harness/enemy-viewer.html on the dev server shows every
// enemy side by side, walking, at the size the game draws it (?enemy=<id>,<id> for some; ?boxes=1 for the old box
// models). The buttons hold them still (as when frozen), make the bosses fly and roar.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { MaterialLib } from '../../src/client/engine';
import { ENEMIES } from '../../src/client/games/defense/content/index';
import type { EnemyDef } from '../../src/client/games/defense/core/defs';
import { enemyModel, loadAllEnemyArt, playEnemyClip, stepEnemy, type EnemyModel } from '../../src/client/games/defense/view/models';

const q = new URLSearchParams(location.search);
const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
r.setPixelRatio(devicePixelRatio);
r.shadowMap.enabled = true;
document.body.appendChild(r.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#8fc7f0');
scene.add(new THREE.HemisphereLight('#ffffff', '#557744', 1.6));
const sun = new THREE.DirectionalLight('#ffffff', 2.2);
sun.position.set(-20, 40, 30); sun.castShadow = true;
sun.shadow.camera.left = -60; sun.shadow.camera.right = 60; sun.shadow.camera.top = 30; sun.shadow.camera.bottom = -30;
sun.shadow.mapSize.set(4096, 4096);
scene.add(sun);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(300, 300), new THREE.MeshStandardMaterial({ color: '#6cbf4f' }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
scene.add(ground);
const cam = new THREE.PerspectiveCamera(30, 1, 0.5, 400);
const orbit = new OrbitControls(cam, r.domElement);
const resize = (): void => { r.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); };
addEventListener('resize', resize); resize();

const lib = new MaterialLib();
const pick = q.get('enemy')?.split(',');
const defs: EnemyDef[] = [...ENEMIES.values()].filter((d) => !pick || pick.includes(d.id)).sort((a, b) => (a.look.scale ?? 1) * (a.traits.includes('boss') ? 2 : 1) - (b.look.scale ?? 1) * (b.traits.includes('boss') ? 2 : 1));
if (!q.get('boxes')) await loadAllEnemyArt(defs);
const FLY_Y = 5;
let flying = false, held = false;
const views: { def: EnemyDef; v: EnemyModel; boss: boolean }[] = [];
let x = 0;
for (const def of defs) {
    const boss = def.traits.includes('boss');
    const v = enemyModel(lib, def, boss);
    const w = new THREE.Box3().setFromObject(v.body).getSize(new THREE.Vector3());
    const half = Math.max(w.x, w.z) / 2;
    x += half;
    v.root.position.x = x;
    x += half + 1.5;
    v.hp.visible = false;
    scene.add(v.root);
    views.push({ def, v, boss });
}
const mid = x / 2;
for (const e of views) e.v.root.position.x -= mid;
const fit = (): void => { cam.position.set(0, x * 0.18 + 4, x * 0.95 + 8); orbit.target.set(0, 2.5, 0); orbit.update(); };
fit();

// controls
const ui = document.getElementById('ui')!;
const row = (title: string): HTMLDivElement => { const d = document.createElement('div'); d.className = 'row'; d.append(title); ui.append(d); return d; };
const btns = row('');
const button = (text: string, fn: () => void): void => { const b = document.createElement('button'); b.textContent = text; b.onclick = fn; btns.append(b); };
button('Hold (frozen)', () => { held = !held; });
button('Fly (bosses)', () => { flying = !flying; });
button('Roar (bosses)', () => { for (const e of views) playEnemyClip(e.v, 'roar'); });
button('Turn', () => { for (const e of views) e.v.body.rotation.y += Math.PI / 2; });
const speedRow = row('Speed:');
const speed = document.createElement('input');
speed.type = 'range'; speed.min = '0'; speed.max = '2'; speed.step = '0.1'; speed.value = '1';
speedRow.append(speed);

const clock = new THREE.Clock();
let paused = false;
const step = (dt: number): void => {
    for (const { def, v } of views) {
        v.t += dt;
        const fl = flying && def.phases?.some((p) => p.flying) || def.traits.includes('flying');
        v.root.position.y = fl ? FLY_Y * 0.4 + Math.sin(v.t * 3) * 0.3 : 0;
        stepEnemy(v, dt, held, !!fl);
    }
};
// for scripted checks: freeze the clock, step it by hand, frame an enemy
(window as unknown as Record<string, unknown>).viewer = {
    views, step, fit,
    pause(on: boolean) { paused = on; },
    look(px: number, py: number, pz: number, tx = 0, ty = 2.5, tz = 0) { cam.position.set(px, py, pz); orbit.target.set(tx, ty, tz); orbit.update(); },
    frame(id: string, yaw = 0.5, dist = 1) {
        const e = views.find((o) => o.def.id === id);
        if (!e) return;
        const b = new THREE.Box3().setFromObject(e.v.body), c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3()).length();
        cam.position.set(c.x + Math.sin(yaw) * s * 1.6 * dist, c.y + s * 0.35 * dist, c.z + Math.cos(yaw) * s * 1.6 * dist);
        orbit.target.copy(c); orbit.update();
    },
    set flying(on: boolean) { flying = on; },
    set held(on: boolean) { held = on; },
    roar() { for (const e of views) playEnemyClip(e.v, 'roar'); },
};
r.setAnimationLoop(() => {
    const dt = paused ? (clock.getDelta(), 0) : clock.getDelta() * Number(speed.value);
    step(dt);
    orbit.update();
    r.render(scene, cam);
});
