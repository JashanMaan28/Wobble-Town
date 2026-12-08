// The unit viewer: any unit (modelled or boxes) drawn by the game's own view code (view/unitView.ts), on a real
// placed unit from the sim's test kit (sim/testkit.ts: duel). Open /e2e/harness/anim-viewer.html on the harness
// server (npm run harness); ?unit=<id>&level=<0..7>&live=1 pick where it starts.
//
//   Posed   the sim stands still: play any clip the unit's file has, put it in any state its mechanics declare
//   Live    the sim runs against a parked enemy: it attacks, rolls its naps, and its mechanic actions work
//
// Everything is driven from the unit's data (its level list, its mechanics, its file's clips), so a new unit or a
// new mechanic shows up here with no change to this file. `window.viewer` is for scripted checks.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { MaterialLib } from '../../src/client/engine';
import { UNITS } from '../../src/client/games/defense/content/index';
import { varsFor } from '../../src/client/games/defense/core/mechanics/index';
import type { MatchEvent } from '../../src/client/games/defense/core/state';
import { mechanicKeys } from '../../src/client/games/defense/core/units';
import { SIM_DT } from '../../src/client/games/defense/sim/autoplayer';
import { duel, type Duel } from '../../src/client/games/defense/sim/testkit';
import { loadAllUnitArt, playClip, unitModel, type UnitModel } from '../../src/client/games/defense/view/models';
import { clipForAct, stateOf, statesOf, syncUnitView } from '../../src/client/games/defense/view/unitView';

// ---------- the stage ----------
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
const orbit = new OrbitControls(cam, r.domElement);
const resize = (): void => { r.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); };
addEventListener('resize', resize); resize();
const lib = new MaterialLib();

// ---------- the unit ----------
const q = new URLSearchParams(location.search);
let unitId = UNITS.has(q.get('unit') ?? '') ? q.get('unit')! : 'harry';
let level = Number(q.get('level') ?? 6);
let live = q.get('live') === '1';
let d!: Duel;
let v!: UnitModel;
let posed = 'idle';
let acc = 0, t = 0, shot = 0, paused = false;

const def = () => UNITS.get(unitId)!;
const topLevel = () => def().levels.length - 1 + (def().awaken ? 1 : 0);

function onEvent(e: MatchEvent): void {
    if (!('uid' in e) || e.uid !== d.u.uid) return;
    if (e.k === 'hit') { v.swing = 1; playClip(v, 'attack'); }
    else if (e.k === 'act') { const c = clipForAct(d.u, e.act); if (c) playClip(v, c); }
}

async function build(): Promise<void> {
    await loadAllUnitArt([def()]);
    if (v) { scene.remove(v.root); for (const a of v.anims.values()) a.dispose(); }
    level = Math.max(0, Math.min(level, topLevel()));
    const awakened = level >= def().levels.length;
    d = duel(unitId, { level, awakened, events: onEvent });
    v = unitModel(lib, def());
    scene.add(v.root);
    posed = 'idle';
    syncUnitView(lib, v, d.u, 0, 0);
    if (!framed) frame();
    controls();
}

/** put the unit in a state its mechanics declare (posed mode): their `pose` sets its vars */
function pose(state: string): void {
    posed = state;
    d.u.vars = varsFor(mechanicKeys(def()));
    statesOf(d.u).find((s) => s.state === state)?.pose(d.u);
}

// ---------- the camera ----------
let framed = false;
function look(pos: [number, number, number], target: [number, number, number]): void {
    cam.position.set(...pos); orbit.target.set(...target); orbit.update(); framed = true;
}
/** fit the whole unit (tree and companion included) in view, from the front-left */
function frame(): void {
    const box = new THREE.Box3().setFromObject(v.root);
    const c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3()).length();
    const dist = size / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2))) * 1.1;
    const dir = new THREE.Vector3(-0.35, 0.4, 1).normalize();
    look([c.x + dir.x * dist, c.y + dir.y * dist, c.z + dir.z * dist], [c.x, c.y, c.z]);
}

// ---------- controls, rebuilt from the unit's data ----------
const ui = document.getElementById('ui')!;
function el(tag: 'select', props?: object, ...kids: (Node | string)[]): HTMLSelectElement;
function el(tag: 'input', props?: object, ...kids: (Node | string)[]): HTMLInputElement;
function el(tag: string, props?: object, ...kids: (Node | string)[]): HTMLElement;
function el(tag: string, props: object = {}, ...kids: (Node | string)[]): HTMLElement {
    const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e;
}
const row = (title: string, ...kids: (Node | string)[]) => el('div', { className: 'row' }, el('b', {}, title), ...kids);
const btn = (text: string, on: () => void, title = '') => el('button', { textContent: text, onclick: on, title });
const info = el('div', { className: 'info' });
const speed = el('input', { type: 'range', min: '0.1', max: '2', step: '0.1', value: '1' });

function controls(): void {
    ui.replaceChildren();
    const unitSel = el('select');
    for (const u of UNITS.values()) unitSel.add(new Option(`${u.name} (${u.rarity}${u.look.model ? ', modelled' : ', boxes'})`, u.id));
    unitSel.value = unitId;
    unitSel.onchange = () => { unitId = unitSel.value; framed = false; void build(); };
    const lvSel = el('select');
    for (let i = 0; i <= topLevel(); i++) lvSel.add(new Option(i === 0 ? 'placed' : i >= def().levels.length ? 'awakened' : `upgrade ${i}`, String(i)));
    lvSel.value = String(level);
    lvSel.onchange = () => { level = Number(lvSel.value); void build(); };
    ui.append(row('Unit', unitSel, lvSel, btn('Frame', frame, 'fit the unit in view')));

    const mode = (on: boolean) => { live = on; acc = 0; pose('idle'); controls(); };
    ui.append(row('Mode', btn(live ? '● Live' : '○ Live', () => mode(true), 'run the sim against a parked enemy'),
        btn(live ? '○ Posed' : '● Posed', () => mode(false), 'hold still; pick clips and states')));

    // clips: every one the file has (boxes: the game's own and the mechanics' clips, which they ignore)
    const names = new Set<string>();
    for (const a of v.anims.values()) for (const c of a.clipNames()) names.add(c);
    if (!v.anims.size) ['place', 'upgrade', 'attack'].forEach((c) => names.add(c));
    const loops = new Set(['idle', ...statesOf(d.u).map((s) => s.state)]);
    ui.append(row('Play', ...[...names].filter((c) => !loops.has(c)).sort().map((c) => btn(c, () => { if (c === 'attack') v.swing = 1; playClip(v, c); }))));

    if (!live) {
        const states = ['idle', ...new Set(statesOf(d.u).map((s) => s.state))];
        if (states.length > 1) ui.append(row('State', ...states.map((s) => btn((posed === s ? '● ' : '○ ') + s, () => { pose(s); controls(); }))));
        const auto = el('input', { type: 'checkbox', id: 'auto' });
        auto.onchange = () => { autoAttack = auto.checked; };
        auto.checked = autoAttack;
        ui.append(row('', el('label', {}, auto, ' keeps attacking (on its cooldown)')));
    } else {
        const acts = d.u.stats.mechs.flatMap(({ m, spec }) => Object.entries(m.actions ?? {}).map(([id, a]) => ({ id, a, spec })));
        if (acts.length) ui.append(row('Actions', ...acts.map(({ id }) => btn(id, () => { d.act(id); }))));
    }
    ui.append(row('Speed', speed), info);
}
let autoAttack = false;

// ---------- running ----------
const clock = new THREE.Clock();
r.setAnimationLoop(() => {
    const dt = paused ? (clock.getDelta(), 0) : clock.getDelta() * Number(speed.value);
    tick(dt);
    orbit.update();
    r.render(scene, cam);
});

function tick(dt: number): void {
    if (!d) return;
    t += dt;
    if (live) {
        for (acc += dt; acc >= SIM_DT; acc -= SIM_DT) d.run(SIM_DT);
    } else if (autoAttack && stateOf(d.u).state === posed && (shot -= dt) <= 0 && d.u.stats.mechs.every(({ m, spec }) => m.ready?.(d.u, spec) ?? true)) {
        v.swing = 1; playClip(v, 'attack'); shot = d.u.stats.cooldown;
    }
    syncUnitView(lib, v, d.u, dt, t);
    v.body.rotation.y = 0;
    v.root.position.set(0, 0, 0);
    const vars = Object.entries(d.u.vars).map(([k, x]) => `${k} ${x > 1e8 ? '∞' : x.toFixed(1)}`).join(' · ');
    info.textContent = `state ${v.state}${vars ? ' · ' + vars : ''}${live ? ` · ${d.u.attacks} attacks · ${Math.round(d.dealt / Math.max(1, d.s.t))} dps` : ''}`;
}

// for scripted checks: freeze the clock and step it by hand
(window as unknown as Record<string, unknown>).viewer = {
    get model() { return v; }, get duel() { return d; }, get state() { return v.state; },
    unit: async (id: string, lv = level) => { unitId = id; level = lv; framed = false; await build(); },
    live: (on: boolean) => { live = on; pose('idle'); controls(); },
    pose: (s: string) => { pose(s); controls(); },
    play: (c: string) => playClip(v, c),
    look, frame,
    pause(on: boolean) { paused = on; },
    step(secs: number) { for (let left = secs; left > 1e-6; left -= 1 / 60) tick(Math.min(1 / 60, left)); },
};

await build();
