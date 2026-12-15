// Dev only (not part of the build): Wobble RNG auras on avatars, in a grid, with the game's bloom, to check how they
// look. Open /auras.html?tier=legendary (or &ids=a,b), &t=4.2 to stop the clock there (for screenshots), &day=1 for
// daylight (the bloom threshold is higher by day), &cols=3, &title=1 for the titles over the heads.
// &event=zeropoint plays that aura's lobby event round the chosen avatar from a step back (&et=6 stops it at 6 s;
// press E to play it again, with its sound once the page has been clicked). &fx=0 leaves the auras off (the
// benchmark's control: scripts/bench-auras.mjs).

import * as THREE from 'three';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { Sound } from '../engine/sound';
import { cutPlan, type CutPlan } from '../state/rngcut';
import { RollMoment } from '../ui/rng/RngCut';
import '../styles/fonts.css';
import '../ui/rng/rng.css';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { DEFAULT_AVATAR } from '../engine/avatar/items';
import { buildAvatar } from '../engine/avatar/build';
import { loadAvatarModels } from '../engine/avatar/models';
import { Bloom } from '../engine/bloom';
import { AURAS, type Tier } from '../../shared/rng/auras';
import { AuraFx } from '../town/rng/fx';
import { LobbyEvents } from '../town/rng/events';
import { startEventSfx } from '../ui/rng/sfx';

const q = new URLSearchParams(location.search);
const tier = q.get('tier') as Tier | null;
const ids = q.get('ids')?.split(',') ?? AURAS.filter((a) => !tier || a.tier === tier).map((a) => a.id);
const frozen = q.has('t') ? Number(q.get('t')) : null;
// with t frozen, how far the timers (strikes, bursts) move each frame; 1 settles them at once, a small step shows short-lived flashes
const frozenDt = Number(q.get('step')) || 1;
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
const picker = document.querySelector<HTMLSelectElement>('#picker')!;
const mode = document.getElementById('mode')!;
const count = document.getElementById('count')!;
const avatars: THREE.Object3D[] = [];
let selected = ids.indexOf(q.get('aura') ?? '');
let last = Math.max(0, selected);
const fxs: AuraFx[] = [];
const spots: THREE.Vector3[] = [];
ids.forEach((id, n) => {
    const av = buildAvatar(JSON.parse(JSON.stringify(DEFAULT_AVATAR)));
    const x = (n % cols - (cols - 1) / 2) * gap, z = -Math.floor(n / cols) * rowD;
    av.root.position.set(x, 0, z);
    av.root.rotation.y = q.get('view') === 'back' ? Math.PI : 0.35;
    scene.add(av.root);
    avatars.push(av.root);
    const fx = new AuraFx(id, { detail: Number(q.get('detail')) || 1, tagY: 7.2, title: q.get('title') === '1' });
    fx.group.position.copy(av.root.position); fx.group.rotation.y = av.root.rotation.y;
    fx.target = q.get('fx') === '0' ? 0 : 1;
    scene.add(fx.group);
    fxs.push(fx);
    spots.push(new THREE.Vector3(x, -1, z));
    const name = `${fx.aura.name} (${fx.aura.tier})`;
    picker.add(new Option(name, id));
    const button = document.createElement('button');
    button.textContent = name; button.style.position = 'absolute';
    button.onclick = () => show(n);
    label.appendChild(button);
});
const cam = new THREE.PerspectiveCamera(40, 1, 0.5, 4000);
const scenes = document.querySelector<HTMLSelectElement>('#scenes')!;
const play = document.querySelector<HTMLButtonElement>('#play')!;
const all = document.querySelector<HTMLButtonElement>('#all')!;
const stop = document.getElementById('stop')!;
const progress = document.getElementById('progress')!;
const overlay = createRoot(document.getElementById('moment')!);
const sound = new Sound(0.45);
const playlist = fxs.flatMap((fx, index) => {
    const plan = cutPlan(fx.aura.tier);
    if (!plan) return [];
    scenes.add(new Option(`${fx.aura.name} (${fx.aura.tier})`, String(index)));
    return [{ index, plan }];
});
let playing: { start: number; plan: CutPlan; position: number; continuous: boolean } | null = null;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
function playbackControls(active: boolean) {
    mode.parentElement!.hidden = scenes.hidden = play.hidden = all.hidden = active;
    progress.hidden = stop.hidden = !active;
}
function startScene(position: number, continuous: boolean) {
    const entry = playlist[position];
    if (!entry) return;
    sound.unlock();
    show(entry.index);
    playbackControls(true);
    const aura = fxs[entry.index]!.aura;
    const start = Date.now();
    playing = { start, plan: entry.plan, position, continuous };
    progress.textContent = continuous ? `Cutscene ${position + 1} / ${playlist.length}` : 'Cutscene';
    const cut = { t0: start, ms: entry.plan.ms, r: { a: aura.id, k: 1, luck: 1, first: true as const } };
    overlay.render(createElement(RollMoment, { key: start, a: aura, cut, plan: entry.plan, sound,
        touch: matchMedia('(pointer: coarse)').matches, onSkip: () => finishScene(true) }));
}
function finishScene(advance: boolean) {
    if (!playing) return;
    const { position, continuous } = playing;
    playing = null;
    if (advance && continuous && position + 1 < playlist.length) return startScene(position + 1, true);
    overlay.render(null);
    playbackControls(false);
    show(selected);
}
scenes.onchange = () => show(Number(scenes.value));
play.onclick = () => startScene(scenes.selectedIndex - 1, false);
all.onclick = () => startScene(0, true);
stop.onclick = () => finishScene(false);
all.disabled = scenes.disabled = !playlist.length;
const self = q.get('cam') === 'self';
const fit = () => {
    const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); cam.aspect = w / h;
    if (selected >= 0) {
        const center = avatars[selected]!.position;
        cam.fov = self ? 70 : 40;
        const distance = Number(q.get('dist')) || (self ? 16 : Math.max(16, 15 / cam.aspect) / (2 * Math.tan(THREE.MathUtils.degToRad(20))));
        const height = self ? 4.7 : 5, pitch = self ? 0.35 : 0.22;
        cam.position.set(center.x, height + Math.sin(pitch) * distance, center.z + Math.cos(pitch) * distance);
        cam.lookAt(center.x, height, center.z); cam.updateProjectionMatrix();
        return;
    }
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
function show(index: number) {
    selected = index;
    if (index >= 0) last = index;
    avatars.forEach((avatar, slot) => {
        avatar.visible = fxs[slot]!.group.visible = index < 0 || slot === index;
    });
    label.hidden = index >= 0;
    mode.textContent = index < 0 ? 'Single' : 'Grid';
    picker.selectedIndex = index + 1;
    const sceneIndex = playlist.findIndex(entry => entry.index === index);
    scenes.selectedIndex = sceneIndex + 1;
    scenes.options[0]!.text = index < 0 ? `Cutscenes (${playlist.length})` : 'No cutscene';
    play.disabled = sceneIndex < 0;
    count.textContent = index < 0 ? `${ids.length}` : `${index + 1}/${ids.length}`;
    if (index < 0) q.delete('aura'); else q.set('aura', ids[index]!);
    history.replaceState(null, '', location.pathname + (q.size ? `?${q}` : '') + location.hash);
    fit();
}
function step(delta: number) {
    if (ids.length) show(((selected < 0 ? (delta > 0 ? -1 : 0) : selected) + delta + ids.length) % ids.length);
}
mode.onclick = () => show(selected < 0 && ids.length ? last : -1);
picker.onchange = () => show(picker.selectedIndex - 1);
document.getElementById('prev')!.onclick = () => step(-1);
document.getElementById('next')!.onclick = () => step(1);
addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (playing) {
        if (event.key === 'Escape') finishScene(false);
        else if (event.key === 'ArrowRight') finishScene(true);
        return;
    }
    if (event.key === 'Escape') show(-1);
    if (event.target === picker || event.target === scenes) return;
    if (event.key === 'ArrowLeft') step(-1);
    if (event.key === 'ArrowRight') step(1);
});
const ray = new THREE.Raycaster();
canvas.addEventListener('click', event => {
    if (selected >= 0) return;
    ray.setFromCamera(new THREE.Vector2(event.clientX / innerWidth * 2 - 1, 1 - event.clientY / innerHeight * 2), cam);
    let hit = ray.intersectObjects(avatars)[0]?.object;
    if (!hit) return;
    while (hit.parent && hit.parent !== scene) hit = hit.parent;
    const index = avatars.indexOf(hit);
    if (index >= 0) show(index);
});
addEventListener('resize', fit); show(selected);
const bloom = new Bloom(renderer);
bloom.setSamples(4);
const clock = new THREE.Clock();
let t = frozen ?? 0;
const v = new THREE.Vector3();
// the lobby event preview
const evId = q.get('event'), evAt = q.has('et') ? Number(q.get('et')) : null;
const events = new LobbyEvents(scene, { sfx: (id, w, mine) => (sound.now() > 0 ? startEventSfx(sound, id, w, mine) : null) });
let evT0 = performance.now() / 1000 - (evAt ?? 0);
const playEvent = () => {
    if (!evId) return;
    const at = (selected >= 0 ? avatars[selected]! : avatars[0]!).position;
    evT0 = performance.now() / 1000 - (evAt ?? 0);
    events.start(evId, at, true, evT0);
};
if (evId) {
    addEventListener('pointerdown', () => sound.unlock(), { once: true });
    addEventListener('keydown', (e) => { if (e.key === 'e' || e.key === 'E') { sound.unlock(); playEvent(); } });
    setTimeout(playEvent, 300);
}
void loadAvatarModels().then(() => { (window as unknown as { __ready: boolean }).__ready = true; });
// (for scripts/bench-auras.mjs: what's drawn, to time each part)
(window as unknown as { __auras: unknown }).__auras = { fxs, scene, renderer, cam, THREE };
renderer.setAnimationLoop(() => {
    const dt = Math.min(0.05, clock.getDelta());
    if (frozen === null) t += dt;
    if (playing) {
        const elapsed = Date.now() - playing.start;
        const reveal = elapsed - playing.plan.burst + 150;
        fxs[selected]!.group.visible = reveal >= 0;
        if (reveal >= 0 && !calm.matches) {
            // the same moves the town makes (town/rng/rngtown.ts): push, sweep, hero, orbit
            const center = avatars[selected]!.position, shot = playing.plan.cam;
            const angle = shot === 'orbit' ? reveal * 0.00042 : shot === 'sweep' ? 0.9 * (1 - Math.exp(-reveal * 0.0009)) + reveal * 0.00008 : shot === 'hero' ? reveal * 0.00012 : reveal * 0.00003;
            const distance = Math.max(15, 17 / cam.aspect) * (shot === 'push' ? 0.85 : shot === 'hero' ? 0.9 : 1);
            const blend = Math.exp(-reveal * 0.0018);
            const radius = distance + (Math.max(16, 15 / cam.aspect) / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2))) - distance) * blend;
            const lift = shot === 'hero' ? -0.08 : 0.1;
            cam.position.set(center.x + Math.sin(angle) * radius, 5 + radius * (lift + 0.12 * blend), center.z + Math.cos(angle) * radius);
            cam.lookAt(center.x, (shot === 'hero' ? 4.6 : 4) + blend, center.z);
        }
        if (elapsed >= playing.plan.ms) finishScene(true);
    }
    const px = renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)));
    // (by the avatar: an aura hides itself until it has faded in, so its own visibility can't say whether to update it)
    // (and a cutscene holds the chosen one back until its reveal)
    const held = playing && Date.now() - playing.start < playing.plan.burst - 150 ? selected : -1;
    fxs.forEach((fx, i) => { if (avatars[i]!.visible && i !== held) { fx.setPx(px); fx.update(t, frozen === null ? dt : frozenDt); } });
    if (evId) {
        const c = (selected >= 0 ? avatars[selected]! : avatars[0]!).position;
        cam.fov = 62; cam.position.set(c.x + 6, 9, c.z + 38); cam.lookAt(c.x, 16, c.z - 10); cam.updateProjectionMatrix();
        events.frame(cam, px, evAt !== null ? evT0 + evAt : performance.now() / 1000);
    }
    if (bloom.supported) bloom.render(scene, cam, day ? 0.22 : 0.87, day ? 1.25 : 0.7); else renderer.render(scene, cam);
    if (selected >= 0) return;
    [...label.children].forEach((d, i) => {
        v.copy(spots[i]!).project(cam);
        const el = d as HTMLElement;
        el.style.left = `${(v.x * 0.5 + 0.5) * innerWidth}px`; el.style.top = `${(-v.y * 0.5 + 0.5) * innerHeight}px`;
    });
});
