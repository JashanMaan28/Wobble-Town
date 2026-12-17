// See every Wobble Gum pet through the game's own pet code: /e2e/harness/pet-viewer.html on the dev server lays them
// out one row per egg (rarest on the right), with the secrets and the premium eggs in rows of their own. The menus
// pick a world, one egg and a variant (shiny up to divine); click a pet to frame it and read its stats.
// URL: ?world=1|2|3, ?egg=<egg id | secret | premium egg id>, ?v=0..6, ?pet=<id> (frames it).
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { loadGumModels } from '../../src/client/games/gum/models';
import { animatePet, freePet, makePet } from '../../src/client/games/gum/petMesh';
import {
    EGGS, PETS, RARITY, SECRETS, VARIANTS, bonusText, eggPets, oneIn, premiumPets, rank, variantName,
    type Pet, type Variant,
} from '../../src/client/games/gum/pets';
import { PREMIUM_EGGS } from '../../src/shared/premium';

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
sun.shadow.camera.left = -60; sun.shadow.camera.right = 60; sun.shadow.camera.top = 60; sun.shadow.camera.bottom = -60;
sun.shadow.mapSize.set(4096, 4096);
scene.add(sun);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ color: '#6cbf4f' }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
scene.add(ground);
const cam = new THREE.PerspectiveCamera(35, 1, 0.5, 600);
const orbit = new OrbitControls(cam, r.domElement);
const resize = (): void => { r.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); };
addEventListener('resize', resize); resize();

// ---- the rows: one per egg, then the secrets, then the premium eggs ----
interface Row { id: string; name: string; world: number; col: string; pets: Pet[]; odds?: (p: Pet) => string }
const rows: Row[] = [
    ...EGGS.map((E, i): Row => ({ id: E.id, name: E.name, world: E.world, col: E.col, pets: eggPets(i), odds: (p) => oneIn(p.rarity) })),
    ...SECRETS.map((p): Row => ({ id: 'secret' + p.world, name: `World ${p.world} secret`, world: p.world, col: '#1d2350', pets: [p], odds: (s) => oneIn(s.rarity) })),
    ...PREMIUM_EGGS.map((E): Row => ({
        id: E.id, name: `${E.name} (premium, ${E.price} Wobux)`, world: E.world, col: E.col, pets: premiumPets(E.id),
        odds: (p) => { const c = E.odds[p.rarity as keyof typeof E.odds]; return c ? `1 in ${Math.round(1 / c).toLocaleString('en-US')}` : ''; },
    })),
];
// anything no row holds (a new egg that isn't listed above) still shows
const shown = new Set(rows.flatMap((w) => w.pets.map((p) => p.id)));
const rest = PETS.filter((p) => !shown.has(p.id));
if (rest.length) rows.push({ id: 'other', name: 'Other', world: 0, col: '#868e96', pets: rest });
const rowOf = new Map<string, Row>();
for (const w of rows) for (const p of w.pets) rowOf.set(p.id, w);

// ---- labels: a canvas sprite over each pet ----
const sprites: { tex: THREE.Texture; mat: THREE.SpriteMaterial }[] = [];
function label(lines: { text: string; col: string; size: number }[], w = 512, h = 128): THREE.Sprite {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d')!;
    g.fillStyle = 'rgba(0,0,0,0.55)';
    g.beginPath(); g.roundRect(4, 4, w - 8, h - 8, 22); g.fill();
    let y = 14;
    for (const l of lines) {
        g.font = `bold ${l.size}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'top';
        g.fillStyle = l.col; g.fillText(l.text, w / 2, y, w - 24);
        y += l.size + 8;
    }
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: tex, depthWrite: false });
    sprites.push({ tex, mat });
    const s = new THREE.Sprite(mat); s.scale.set(w / 128, h / 128, 1);
    return s;
}
const lighter = (hex: string): string => { const c = new THREE.Color(hex); if (c.getHSL({ h: 0, s: 0, l: 0 }).l < 0.35) c.offsetHSL(0, 0, 0.45); return '#' + c.getHexString(); };

// ---- the scene ----
interface View { p: Pet; g: THREE.Group; tag: THREE.Sprite; x: number; z: number; i: number }
let views: View[] = [];
const heads: THREE.Sprite[] = [];
const GAP = 4.6, ROW = 7.5;
let world = Number(q.get('world') ?? 0), egg = q.get('egg') ?? '', variant = Number(q.get('v') ?? 0) as Variant;
let labels = true, bob = true, spin = false, paused = false;
let left = 0, width = 0, depth = 0;

function clear(): void {
    for (const v of views) { freePet(v.g); v.tag.removeFromParent(); }
    for (const h of heads) h.removeFromParent();
    for (const s of sprites) { s.tex.dispose(); s.mat.dispose(); }
    views = []; heads.length = 0; sprites.length = 0;
}
function build(): void {
    clear();
    const pick = rows.filter((w) => (!world || w.world === world) && (!egg || w.id === egg) && w.pets.length);
    // the rows wrap into side-by-side blocks (World 1 on the left), so the whole set fits the screen
    const most = Math.max(1, ...pick.map((w) => w.pets.length));
    const rowW = (most + 1.6) * GAP + GAP;
    const cols = pick.length > 6 ? 2 : 1, per = Math.ceil(pick.length / cols);
    pick.forEach((w, ri) => {
        const ox = Math.floor(ri / per) * rowW, z = -(ri % per) * ROW;
        const pets = [...w.pets].sort((a, b) => rank(a.rarity) - rank(b.rarity));
        const head = label([{ text: w.name, col: lighter(w.col), size: 46 }, { text: `World ${w.world || '?'} · ${pets.length} pets`, col: '#dee2e6', size: 30 }], 768, 128);
        head.position.set(ox - GAP * 1.7, 2.2, z); head.scale.multiplyScalar(0.85);
        scene.add(head); heads.push(head);
        pets.forEach((p, i) => {
            const g = makePet(p, variant);
            g.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true; });
            const x = ox + i * GAP;
            g.position.set(x, 1.4, z);
            scene.add(g);
            const tag = label([
                { text: variantName(variant, p.name), col: variant ? VARIANTS[variant]!.col : '#ffffff', size: 40 },
                { text: `${RARITY[p.rarity].name} · ${bonusText(p.coins * VARIANTS[variant]!.bonus)}`, col: p.rarity === 'secret' ? '#ffd43b' : RARITY[p.rarity].col, size: 32 },
            ]);
            tag.position.set(x, 4.2, z); tag.scale.multiplyScalar(0.98); tag.visible = labels;
            scene.add(tag);
            views.push({ p, g, tag, x, z, i: views.length });
        });
    });
    left = -GAP * 3.4; width = (cols - 1) * rowW + (most - 1) * GAP; depth = (per - 1) * ROW;
    for (const h of heads) h.visible = labels;
    fit();
}
function fit(): void {
    // back off until the whole block (labels too) fits the view, from a little above
    const mx = (left + width) / 2, mz = -depth / 2, w = width - left + GAP, d = depth + ROW;
    const fov = THREE.MathUtils.degToRad(cam.fov), across = w / (2 * Math.tan(fov / 2) * cam.aspect), along = d / (2 * Math.tan(fov / 2)) * 1.25;
    const dist = Math.max(across, along, 10) * 0.92 + d * 0.2;
    cam.position.set(mx, 2 + dist * 0.62, mz + dist * 0.8);
    orbit.target.set(mx, 1.5, mz - d * 0.04); orbit.update();
}
function frame(id: string): boolean {
    const v = views.find((o) => o.p.id === id);
    if (!v) return false;
    cam.position.set(v.x + 3, 5.2, v.z + 12);
    orbit.target.set(v.x, 2.4, v.z); orbit.update();
    show(v.p);
    return true;
}

// ---- stats panel ----
const info = document.getElementById('info')!;
function show(p: Pet | null): void {
    if (!p) { info.style.display = 'none'; return; }
    const w = rowOf.get(p.id), b = VARIANTS[variant]!.bonus;
    const odds = w?.odds?.(p);
    info.style.display = 'block';
    info.innerHTML = `<b style="color:${variant ? VARIANTS[variant]!.col : '#fff'}">${variantName(variant, p.name)}</b><br>`
        + `<span style="color:${p.rarity === 'secret' ? '#ffd43b' : RARITY[p.rarity].col}">${RARITY[p.rarity].name}</span> · World ${p.world}<br>`
        + `From: ${w?.name ?? '?'}${odds ? ` (${odds})` : ''}<br>`
        + `Coins ${bonusText(p.coins * b)} · Bubble ${bonusText(p.bubble * b)}<br>`
        + `<span style="opacity:.7">id <code>${p.id}</code> · look ${p.look}${p.base ? ` · model ${p.base}` : ''}</span>`;
}
const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
let down = { x: 0, y: 0 };
r.domElement.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
r.domElement.addEventListener('pointerup', (e) => {
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;  // a drag, not a click
    ptr.set(e.clientX / innerWidth * 2 - 1, -e.clientY / innerHeight * 2 + 1);
    ray.setFromCamera(ptr, cam);
    const hit = ray.intersectObjects(views.map((v) => v.g), true)[0];
    if (!hit) { show(null); return; }
    const v = views.find((w) => { for (let o: THREE.Object3D | null = hit.object; o; o = o.parent) if (o === w.g) return true; return false; });
    if (v) frame(v.p.id);
});

// ---- controls ----
const ui = document.getElementById('ui')!;
const row = (title: string): HTMLDivElement => { const d = document.createElement('div'); d.className = 'row'; if (title) d.append(title); ui.append(d); return d; };
const select = (parent: HTMLElement, opts: [string, string][], value: string, fn: (v: string) => void): HTMLSelectElement => {
    const s = document.createElement('select');
    for (const [v, t] of opts) s.add(new Option(t, v));
    s.value = value; s.onchange = () => fn(s.value);
    parent.append(s); return s;
};
const pickRow = row('Show:');
const worldSel = select(pickRow, [['0', 'Every world'], ['1', 'World 1'], ['2', 'World 2'], ['3', 'World 3']], String(world), (v) => { world = Number(v); egg = ''; eggSel.value = ''; build(); });
const eggSel = select(pickRow, [['', 'Every egg'], ...rows.map((w): [string, string] => [w.id, w.name])], egg, (v) => { egg = v; build(); });
const varRow = row('Variant:');
const varSel = select(varRow, VARIANTS.map((v, i): [string, string] => [String(i), v.name || 'Normal']), String(variant), (v) => { variant = Number(v) as Variant; build(); });
const petRow = row('Find:');
select(petRow, [['', 'a pet…'], ...[...PETS].sort((a, b) => a.name.localeCompare(b.name)).map((p): [string, string] => [p.id, p.name])], '', (id) => {
    if (!id) return;
    if (!frame(id)) { world = 0; egg = ''; eggSel.value = ''; build(); frame(id); }
});
const checks = row('');
const check = (text: string, on: boolean, fn: (on: boolean) => void): void => {
    const l = document.createElement('label');
    const i = document.createElement('input'); i.type = 'checkbox'; i.checked = on; i.onchange = () => fn(i.checked);
    l.append(i, text); checks.append(l);
};
check('Labels', labels, (on) => { labels = on; for (const v of views) v.tag.visible = on; for (const h of heads) h.visible = on; });
check('Float', bob, (on) => { bob = on; });
check('Spin', spin, (on) => { spin = on; });
const btns = row('');
const button = (text: string, fn: () => void): void => { const b = document.createElement('button'); b.textContent = text; b.onclick = fn; btns.append(b); };
button('Fit all', () => { fit(); show(null); });
button('Turn', () => { for (const v of views) v.g.rotation.y += Math.PI / 2; });
const speedRow = row('Speed:');
const speed = document.createElement('input');
speed.type = 'range'; speed.min = '0'; speed.max = '2'; speed.step = '0.1'; speed.value = '1';
speedRow.append(speed);

// World 2's pets are modelled: draw boxes now, then swap the models in when they load
build();
const pet0 = q.get('pet');
if (pet0) frame(pet0);
void loadGumModels().then(() => { const look = { p: cam.position.clone(), t: orbit.target.clone() }; build(); cam.position.copy(look.p); orbit.target.copy(look.t); orbit.update(); if (pet0) frame(pet0); });

const clock = new THREE.Clock();
let t = 0;
const step = (dt: number): void => {
    t += dt;
    for (const v of views) {
        if (bob) v.g.position.y = 1.4 + Math.sin(t * 3 + v.i * 1.7) * 0.3;
        if (spin) v.g.rotation.y += dt * 0.8;
        animatePet(v.g, t);
    }
};
// for scripted checks: freeze the clock, step it by hand, frame a pet
(window as unknown as Record<string, unknown>).viewer = {
    get views() { return views; }, step, fit, frame, build,
    pause(on: boolean) { paused = on; },
    look(px: number, py: number, pz: number, tx = 0, ty = 1.5, tz = 0) { cam.position.set(px, py, pz); orbit.target.set(tx, ty, tz); orbit.update(); },
    set variant(v: Variant) { variant = v; varSel.value = String(v); build(); },
    set world(w: number) { world = w; egg = ''; worldSel.value = String(w); eggSel.value = ''; build(); },
    set egg(id: string) { egg = id; eggSel.value = id; build(); },
};
r.setAnimationLoop(() => {
    const dt = paused ? (clock.getDelta(), 0) : clock.getDelta() * Number(speed.value);
    step(dt);
    orbit.update();
    r.render(scene, cam);
});
