// Watch a modelled unit's animation clips through the game's own model code:
// /e2e/harness/anim-viewer.html?unit=<id> on the dev server (Harry & AJ by default; ?unit=ajit for the dozer)
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { MaterialLib } from '../../src/client/engine';
import { loadAllUnitArt, playClip, setLevelParts, setPips, setUnitState, setTree, setTreeLevel, setZzz, unitModel, type UnitModel } from '../../src/client/games/defense/view/models';
import type { UnitClip } from '../../src/client/games/defense/view/anim';
import { UNITS } from '../../src/client/games/defense/content/index';

const r = new THREE.WebGLRenderer({ antialias: true });
r.setPixelRatio(devicePixelRatio);
r.shadowMap.enabled = true;
document.body.appendChild(r.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#8fc7f0');
scene.add(new THREE.HemisphereLight('#ffffff', '#557744', 1.6));
const sun = new THREE.DirectionalLight('#ffffff', 2.2);
sun.position.set(-20, 40, 30); sun.castShadow = true;
scene.add(sun);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ color: '#6cbf4f' }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
scene.add(ground);
const cam = new THREE.PerspectiveCamera(35, 1, 0.5, 300);
cam.position.set(-6, 8, 18);
const orbit = new OrbitControls(cam, r.domElement);
orbit.target.set(1.5, 3, -1.5);
orbit.update();
const resize = (): void => { r.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); };
addEventListener('resize', resize); resize();

const lib = new MaterialLib();
const def = UNITS.get(new URLSearchParams(location.search).get('unit') ?? 'harry')!;
await loadAllUnitArt([def]);
let level = 6;
let v: UnitModel = build();
function build(): UnitModel {
    const m = unitModel(lib, def);
    setPips(lib, m, level, 7); setTreeLevel(m, level); setLevelParts(m, level); setTree(lib, m, def.fruit?.[level] ?? '', 0.7);
    scene.add(m.root);
    return m;
}

// controls
const ui = document.getElementById('ui')!;
const row = (title: string): HTMLDivElement => { const d = document.createElement('div'); d.className = 'row'; d.append(title); ui.append(d); return d; };
const clips: UnitClip[] = ['place', 'upgrade', 'harvest', 'attack', 'doze', 'wake'];
const clipRow = row('Play:');
for (const c of clips) {
    const b = document.createElement('button'); b.textContent = c;
    b.onclick = () => playClip(v, c);
    clipRow.append(b);
}
const fire = row('');
const check = (text: string): HTMLInputElement => {
    const l = document.createElement('label');
    l.innerHTML = `<input type="checkbox"> ${text}`;
    fire.append(l);
    return l.querySelector('input')!;
};
const summonBox = check('Ability out (summoned)');
const autoBox = check('Keeps attacking');
const sleepBox = check('Asleep (dozers)');
let asleep = false;
const nap = (on: boolean): void => {
    if (on === asleep) return;
    asleep = on;
    playClip(v, on ? 'doze' : 'wake');
    setUnitState(v, on ? 'asleep' : 'idle');
};
sleepBox.onchange = () => nap(sleepBox.checked);
let out = false;
const summon = (on: boolean): void => {
    if (on === out) return;
    out = on;
    playClip(v, on ? 'summon' : 'dismiss');
    setUnitState(v, on ? 'summoned' : 'idle');
};
summonBox.onchange = () => summon(summonBox.checked);
const lvRow = row('Level:');
const sel = document.createElement('select');
['placed', '1', '2', '3', '4', '5', '6', 'awakened'].forEach((t, i) => { const o = new Option(t, String(i)); sel.add(o); });
sel.value = String(level);
sel.onchange = () => {
    level = Number(sel.value);
    scene.remove(v.root);
    for (const a of v.anims.values()) a.dispose();
    v = build();
    out = false; asleep = false;
    summon(summonBox.checked);
    nap(sleepBox.checked);
};
lvRow.append(sel);
const speedRow = row('Speed:');
const speed = document.createElement('input');
speed.type = 'range'; speed.min = '0.1'; speed.max = '2'; speed.step = '0.1'; speed.value = '1';
const sv = document.createElement('span'); sv.textContent = '1×';
speed.oninput = () => { sv.textContent = `${speed.value}×`; };
speedRow.append(speed, sv);

const clock = new THREE.Clock();
let shot = 0, paused = false;
// for scripted checks: freeze the clock and step it by hand
(window as unknown as Record<string, unknown>).viewer = {
    get model() { return v; }, summon, nap,
    look(x: number, y: number, z: number) { cam.position.set(x, y, z); orbit.update(); },
    pause(on: boolean) { paused = on; },
    step(t: number) { for (let left = t; left > 0; left -= 1 / 60) for (const a of v.anims.values()) a.update(Math.min(1 / 60, left)); },
};
r.setAnimationLoop(() => {
    const dt = paused ? (clock.getDelta(), 0) : clock.getDelta() * Number(speed.value);
    if (autoBox.checked && !asleep && (shot -= dt) <= 0) { playClip(v, 'attack', def.kind === 'stash' ? 'aj' : undefined); shot = def.levels[0]!.cooldown ?? 0.5; }
    setZzz(v, asleep, clock.elapsedTime);
    for (const a of v.anims.values()) a.update(dt);
    orbit.update();
    r.render(scene, cam);
});
