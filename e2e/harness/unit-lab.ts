// The Unit Lab: a sandbox for testing defense units against enemies, on the real rules (core/sim) and the real
// models. /e2e/harness/unit-lab.html on the dev server (npm run dev); ?world=<id>&unit=<id>&enemy=<id> preselect.
//
// Pick a unit on the left and click the map to place it; click a placed unit to inspect, level, retarget or sell it.
// Pick an enemy on the right and send a stream from the portals, drop one at the cursor (right-click the path), or
// send a real Infinite wave. Toggles make enemies stand still (training dummies), never die, or leave the gate
// alone, and the meter on the right ranks your units by damage a second.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Effects, MaterialLib, Sound, World } from '../../src/client/engine';
import { CATALOG, ENEMIES, UNITS, WORLDS, worldOf } from '../../src/client/games/defense/content/index';
import { applyCommand, statsFor } from '../../src/client/games/defense/core/commands';
import { isCurve } from '../../src/client/games/defense/core/curve';
import { TARGET_MODES, rarityRank, type EnemyDef, type UnitDef, type WorldDef } from '../../src/client/games/defense/core/defs';
import { canPlace } from '../../src/client/games/defense/core/placement';
import { BASE_RULES } from '../../src/client/games/defense/core/rules';
import { createState, drainEvents, spawnEnemy, step } from '../../src/client/games/defense/core/sim';
import type { Enemy, MatchEvent, Placed, State } from '../../src/client/games/defense/core/state';
import { NO_BONUS, maxLevel, type Loadout } from '../../src/client/games/defense/core/stats';
import { infiniteHp, infiniteWave, toSpawns } from '../../src/client/games/defense/core/waves';
import type { UnitClip } from '../../src/client/games/defense/view/anim';
import { ChalkFx } from '../../src/client/games/defense/view/chalk';
import { HILL_H, buildMap, type MapView } from '../../src/client/games/defense/view/mapView';
import {
    RARITY_COL, enemyModel, loadAllEnemyArt, loadAllUnitArt, playEnemyClip, stepEnemy, playClip, setLevelParts, setPips, setTree, setTreeLevel, setUnitState, setZzz,
    unitArtLoaded, unitModel, type EnemyModel, type UnitModel,
} from '../../src/client/games/defense/view/models';

const DT = 1 / 30;
const FLY_Y = 5;
const ME = 'lab';
const ELEMENT_COL: Record<string, string> = { fire: '#ff7a3a', frost: '#a5d8ff', storm: '#ffe24a', shadow: '#b197fc', light: '#fff3bf', void: '#cc5de8', none: '#ffffff' };
const MODES = TARGET_MODES;
const q = new URLSearchParams(location.search);
const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<Omit<HTMLElementTagNameMap[K], 'style'>> & { cls?: string; css?: string } = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] => {
    const e = document.createElement(tag);
    const { cls, css, ...rest } = props;
    Object.assign(e, rest);
    if (cls) e.className = cls;
    if (css) e.style.cssText = css;
    e.append(...kids);
    return e;
};
const fmt = (n: number): string => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${(n / 1e3).toFixed(1)}k` : n >= 100 ? Math.round(n).toString() : n.toFixed(n < 10 ? 1 : 0));

// ---------------------------------------------------------------- settings
const lab = {
    speed: 1, paused: false,
    godGate: true, freeze: false, immortal: false, noLimits: false, numbers: true, allRanges: false, sound: true,
    unitLevel: 1, stars: 1, awakened: false,
    count: 5, gap: 0.8, hpMult: 1, path: -1, wave: 10,
};
const ROSTER: UnitDef[] = [...UNITS.values()].sort((a, b) => rarityRank(a.rarity) - rarityRank(b.rarity) || a.name.localeCompare(b.name));
const FOES: EnemyDef[] = [...ENEMIES.values()].sort((a, b) => a.hp - b.hp);
let armed: UnitDef | null = UNITS.get(q.get('unit') ?? '') ?? null;
let foe: EnemyDef = ENEMIES.get(q.get('enemy') ?? '') ?? FOES[0]!;
let picked = -1;

const loadout = (def: UnitDef): Loadout => ({ unit: def.id, level: lab.unitLevel, stars: lab.stars, awakened: lab.awakened, bonus: { ...NO_BONUS } });

// ---------------------------------------------------------------- the scene
const r = new THREE.WebGLRenderer({ antialias: true });
r.setPixelRatio(Math.min(2, devicePixelRatio));
r.shadowMap.enabled = true;
r.toneMapping = THREE.ACESFilmicToneMapping;
document.body.prepend(r.domElement);
const scene = new THREE.Scene();
const hemi = new THREE.HemisphereLight('#ffffff', '#557744', 1.3);
scene.add(hemi);
const sun = new THREE.DirectionalLight('#ffffff', 2.4);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -90, right: 90, top: 90, bottom: -90, far: 400 });
scene.add(sun, sun.target);
const cam = new THREE.PerspectiveCamera(40, 1, 0.5, 900);
const orbit = new OrbitControls(cam, r.domElement);
orbit.enableDamping = true;
orbit.maxPolarAngle = Math.PI * 0.47;
orbit.mouseButtons = { LEFT: null as unknown as THREE.MOUSE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
const resize = (): void => { r.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); };
addEventListener('resize', resize); resize();

const lib = new MaterialLib();
const fx = new Effects(scene);
const viewRoot = new THREE.Group();
const mapRoot = new THREE.Group();
scene.add(mapRoot, viewRoot);
const chalk = new ChalkFx(viewRoot);
const snd = new Sound(0.5);
addEventListener('pointerdown', () => snd.unlock(), { once: true });

// the cursor's ghost: a disc and the armed unit's range
const ghost = new THREE.Group();
const ghostDisc = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 0.2, 32), new THREE.MeshBasicMaterial({ color: '#69db7c', transparent: true, opacity: 0.55 }));
const ghostRing = new THREE.Mesh(new THREE.RingGeometry(0.97, 1, 96), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.7, side: THREE.DoubleSide }));
ghostRing.rotation.x = -Math.PI / 2; ghostRing.position.y = 0.3;
ghost.add(ghostDisc, ghostRing);
ghost.visible = false;
scene.add(ghost);
// where a right-click would drop an enemy
const dropMark = new THREE.Mesh(new THREE.TorusGeometry(1.2, 0.18, 8, 32), new THREE.MeshBasicMaterial({ color: '#ff6b6b' }));
dropMark.rotation.x = -Math.PI / 2; dropMark.visible = false;
scene.add(dropMark);

interface Tracer { m: THREE.Mesh; t: number }
const tracerGeo = new THREE.CylinderGeometry(0.08, 0.08, 1, 5);
const tracers: Tracer[] = [];
for (let i = 0; i < 64; i++) {
    const m = new THREE.Mesh(tracerGeo, lib.get('#ffffff', { emissive: '#ffffff', ei: 1.5, noShadow: true }));
    m.visible = false; viewRoot.add(m); tracers.push({ m, t: 0 });
}
function tracer(x0: number, z0: number, x1: number, z1: number, col: string, hill: boolean): void {
    const t = tracers.find((x) => x.t <= 0);
    if (!t) return;
    const y0 = (hill ? HILL_H : 0) + 2.4, y1 = 1.5, len = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
    t.m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    t.m.scale.set(1, Math.max(0.1, len), 1);
    t.m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(x1 - x0, y1 - y0, z1 - z0).normalize());
    t.m.material = lib.get(col, { emissive: col, ei: 1.6, noShadow: true });
    t.m.visible = true; t.t = 0.12;
}

// ---------------------------------------------------------------- the match
let world: WorldDef = worldOf(q.get('world') ?? '') ?? WORLDS[0]!;
let terrain = new World();
let map: MapView | null = null;
let s!: State;
type UnitView = UnitModel & { level: number; fighterOut?: boolean; asleep?: boolean };
const unitViews = new Map<number, UnitView>();
const enemyViews = new Map<number, EnemyModel>();
const clipQueue = new Map<number, UnitClip[]>();
const meter = { since: 0, leaks: 0, kills: 0, hist: new Map<number, [number, number][]>() };

function newMatch(): void {
    for (const v of unitViews.values()) { v.root.removeFromParent(); for (const a of v.anims.values()) a.dispose(); }
    for (const v of enemyViews.values()) v.root.removeFromParent();
    unitViews.clear(); enemyViews.clear(); clipQueue.clear(); chalk.clear();
    s = createState({
        world, act: null, hard: false, seed: 1337, catalog: CATALOG,
        rules: { ...BASE_RULES, slots: 999, maxPlaced: 999 },
        players: [{ id: ME, name: 'Lab', team: ROSTER.map(loadout) }],
    });
    // no waves of its own: the lab sends what you ask for
    s.phase = 'run'; s.wave = 1; s.spawned = true; s.nextAt = Infinity;
    picked = -1;
    resetMeter();
}

function loadWorld(w: WorldDef): void {
    world = w;
    mapRoot.clear();
    terrain.dispose();
    terrain = new World();
    terrain.groundY = 0;
    map = buildMap(w, terrain, lib, mapRoot, false);
    terrain.flush(mapRoot);
    const L = w.look;
    scene.background = new THREE.Color(L.sky[0]);
    scene.fog = new THREE.Fog(L.fog, 160, 420);
    const night = w.id === 'neon';
    hemi.intensity = night ? 0.8 : 1.3; sun.intensity = night ? 1.3 : 2.4;
    const b = w.map.bounds, cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, size = Math.max(b.x1 - b.x0, b.z1 - b.z0);
    orbit.target.set(cx, 0, cz);
    cam.position.set(cx, size * 0.85, cz + size * 0.75);
    sun.position.set(cx - 50, 120, cz + 40); sun.target.position.set(cx, 0, cz);
    orbit.update();
    newMatch();
}

/** the lab's own place: with limits, the game's command (cost, cap, spacing, the path, hills); without, anywhere */
function place(def: UnitDef, x: number, z: number): void {
    const slot = ROSTER.indexOf(def);
    const p = s.players[0]!;
    p.team[slot] = loadout(def);
    if (!lab.noLimits) {
        const res = applyCommand(s, { c: 'place', p: ME, slot, x, z });
        if (!res.ok) { toast(res.why); snd.tone(180, 0.12, 'square', 0.04); return; }
        picked = res.uid ?? -1;
        return;
    }
    const load = p.team[slot]!;
    const u: Placed = {
        uid: s.nextId++, owner: ME, slot, def, load, x, z, level: 0, spent: 0, cd: 0.2, mode: 'first', attacks: 0,
        stats: statsFor(s, { def, level: 0, load }), buff: { damage: 0, speed: 0 }, discount: 0, kills: 0, takedowns: 0,
        dealt: 0, face: 0, stash: 0, abil: 0, active: 0, sleep: 0,
    };
    s.units.push(u); s.byUid.set(u.uid, u); s.dirty = true;
    s.events.push({ k: 'place', uid: u.uid, owner: ME });
    picked = u.uid;
}

/** a unit straight to a level, for free (both ways) */
function setLevel(u: Placed, level: number): void {
    const top = maxLevel(u.def, u.load.awakened);
    const lv = Math.max(0, Math.min(top, level));
    if (lv === u.level) return;
    const up = lv > u.level;
    u.level = lv;
    u.stats = statsFor(s, u);
    s.dirty = true;
    if (up) s.events.push({ k: 'upgrade', uid: u.uid, owner: ME });
}

function removeUnit(u: Placed): void {
    s.units = s.units.filter((x) => x !== u);
    s.byUid.delete(u.uid);
    s.dirty = true;
    if (picked === u.uid) picked = -1;
}

/** a stream of `foe` from the portals */
function sendStream(): void {
    const paths = s.paths.length;
    for (let i = 0; i < lab.count; i++) {
        s.spawns.push({ at: s.t + i * lab.gap, enemy: foe.id, path: lab.path < 0 ? i % paths : Math.min(lab.path, paths - 1), hp: lab.hpMult, boss: foe.traits.includes('boss'), wave: 1 });
    }
    s.spawns.sort((a, b) => a.at - b.at);
    snd.spawn();
}

/** a real Infinite wave of this world */
function sendWave(n: number): void {
    const w = infiniteWave(world, n, CATALOG);
    s.spawns.push(...toSpawns(w, s.t, infiniteHp(world, n) * lab.hpMult, 1, CATALOG, s.paths.length));
    s.spawns.sort((a, b) => a.at - b.at);
    const total = w.groups.reduce((a, g) => a + g.count, 0);
    toast(`Infinite wave ${n}: ${total} enemies`);
    snd.horn();
}

/** where on a path the cursor is nearest: [path, dist along it, distance off it] */
function nearestOnPath(x: number, z: number): [number, number, number] {
    let best: [number, number, number] = [0, 0, Infinity];
    s.paths.forEach((P, pi) => {
        for (let i = 1; i < P.pts.length; i++) {
            const a = P.pts[i - 1]!, b = P.pts[i]!, dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz;
            const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2)) : 0;
            const off = Math.hypot(x - (a[0] + dx * t), z - (a[1] + dz * t));
            if (off < best[2]) best = [pi, P.at[i - 1]! + Math.sqrt(l2) * t, off];
        }
    });
    return best;
}

function dropEnemy(x: number, z: number): void {
    const [pi, dist, off] = nearestOnPath(x, z);
    if (off > 8) { toast('Right-click on a path to drop an enemy there'); return; }
    for (let i = 0; i < Math.min(lab.count, 12); i++) spawnEnemy(s, foe, pi, Math.max(0, dist - i * 1.6), lab.hpMult, 1);
    snd.pop();
}

function killAll(): void {
    for (const e of s.enemies) { e.hp = 0; e.dead = true; s.events.push({ k: 'die', eid: e.id, x: e.x, z: e.z, boss: e.boss, by: null }); }
    s.enemies = [];
}
function clearEnemies(): void { s.enemies = []; s.spawns = []; }

// ---------------------------------------------------------------- the meter: damage a second over the last few seconds
const WINDOW = 5;
function resetMeter(): void {
    meter.since = s.t; meter.leaks = 0; meter.kills = 0; meter.hist.clear();
    for (const u of s.units) { u.dealt = 0; u.kills = 0; }
}
function sampleMeter(): void {
    for (const u of s.units) {
        let h = meter.hist.get(u.uid);
        if (!h) meter.hist.set(u.uid, (h = []));
        h.push([s.t, u.dealt]);
        while (h.length > 2 && h[0]![0] < s.t - WINDOW) h.shift();
    }
    for (const uid of meter.hist.keys()) if (!s.byUid.has(uid)) meter.hist.delete(uid);
}
const dpsOf = (u: Placed): number => {
    const h = meter.hist.get(u.uid);
    if (!h || h.length < 2) return 0;
    const [t0, d0] = h[0]!, [t1, d1] = h[h.length - 1]!;
    return t1 > t0 ? (d1 - d0) / (t1 - t0) : 0;
};

// ---------------------------------------------------------------- floating damage numbers (DOM, from a pool)
const numsBox = $('nums');
interface Num { d: HTMLDivElement; x: number; y: number; z: number; t: number }
const nums: Num[] = [];
const pending = new Map<number, { dmg: number; x: number; z: number; y: number; t: number }>();
function popNumber(text: string, x: number, y: number, z: number, cls = ''): void {
    let n = nums.find((k) => k.t <= 0);
    if (!n) {
        if (nums.length > 80) return;
        n = { d: numsBox.appendChild(el('div')), x: 0, y: 0, z: 0, t: 0 };
        nums.push(n);
    }
    n.d.textContent = text; n.d.className = cls;
    n.x = x + (Math.random() - 0.5) * 1.2; n.y = y; n.z = z + (Math.random() - 0.5) * 1.2; n.t = 0.9;
    n.d.style.display = 'block';
}
const proj = new THREE.Vector3();
function drawNumbers(dt: number): void {
    for (const n of nums) {
        if (n.t <= 0) continue;
        n.t -= dt; n.y += dt * 2.2;
        if (n.t <= 0) { n.d.style.display = 'none'; continue; }
        proj.set(n.x, n.y, n.z).project(cam);
        n.d.style.left = `${(proj.x * 0.5 + 0.5) * innerWidth}px`;
        n.d.style.top = `${(-proj.y * 0.5 + 0.5) * innerHeight}px`;
        n.d.style.opacity = String(Math.min(1, n.t * 2.5));
    }
}

// ---------------------------------------------------------------- one tick of the rules, with the lab's toggles
const IMMORTAL_HP = 1e15;
function tick(): void {
    s.nextAt = Infinity; s.spawned = true;
    const p = s.players[0]!;
    if (!lab.noLimits) p.cash = Math.max(p.cash, 1e9);
    const before = new Map<number, number>();
    for (const e of s.enemies) {
        e.speed = lab.freeze ? 0 : e.def.speed * s.rules.enemySpeed;
        if (lab.immortal) e.hp = IMMORTAL_HP;
        before.set(e.id, e.hp);
    }
    step(s, DT);
    for (const e of s.enemies) {
        const b = before.get(e.id);
        const dmg = b === undefined ? 0 : b - e.hp;
        if (lab.immortal) e.hp = e.max;
        if (dmg > 0 && lab.numbers) {
            const k = pending.get(e.id) ?? { dmg: 0, x: e.x, z: e.z, y: 0, t: 0 };
            k.dmg += dmg; k.x = e.x; k.z = e.z; k.y = (e.flying ? FLY_Y : 0) + (enemyViews.get(e.id)?.height ?? 3) + 1.2;
            pending.set(e.id, k);
        }
    }
    if (lab.godGate) s.base = s.baseMax;
    if (s.phase === 'lost') { s.phase = 'run'; s.base = s.baseMax; toast('The gate fell! It is back up.'); }
    handle(drainEvents(s));
}

let hitSounds = 0;
function handle(events: MatchEvent[]): void {
    hitSounds = 0;
    for (const e of events) {
        switch (e.k) {
            case 'hit': {
                const u = s.byUid.get(e.uid), v = unitViews.get(e.uid);
                if (v) {
                    v.swing = 1;
                    v.body.rotation.y = Math.atan2(e.tx - e.x, e.tz - e.z);
                    if (v.fighter) ((v.fighter.userData.turn as THREE.Object3D | undefined) ?? v.fighter).rotation.y = v.body.rotation.y;
                    playClip(v, 'attack');
                }
                if (u && isCurve(u.stats.shape)) chalk.shot(u.stats.shape, u.stats.range, e.x, e.z, e.tx, e.tz, (u.stats.hill ? HILL_H : 0) + 2);
                else if (u) tracer(e.x, e.z, e.tx, e.tz, ELEMENT_COL[u.def.element] ?? '#ffffff', u.stats.hill);
                if (lab.sound && hitSounds++ < 2) {
                    if (u && isCurve(u.stats.shape)) { snd.noise(0.07, 0.035, 3600 + Math.random() * 600, 5); snd.noise(0.05, 0.03, 5200 + Math.random() * 800, 7, 0.07); }
                    else snd.tone(900 + Math.random() * 300, 0.04, 'square', 0.012);
                }
                break;
            }
            case 'die':
                meter.kills++;
                if (lab.sound) snd.pop();
                if (lab.numbers) popNumber('KO', e.x, 4, e.z, 'kill');
                if (e.boss) { fx.confetti(e.x, 3, e.z, 120); if (lab.sound) snd.win(); }
                break;
            case 'leak': meter.leaks++; if (lab.sound) snd.tone(110, 0.3, 'sawtooth', 0.05, 70); break;
            case 'place': queueClip(e.uid, 'place'); if (lab.sound) snd.click(); break;
            case 'upgrade': queueClip(e.uid, 'upgrade'); if (lab.sound) snd.tone(660, 0.12, 'triangle', 0.05, 990); break;
            case 'summon': queueClip(e.uid, 'summon'); if (lab.sound) snd.spawn(); break;
            case 'collect': queueClip(e.uid, 'harvest'); break;
            case 'fx': {
                const ev = e.what === 'phase' ? enemyViews.get(e.eid) : undefined;
                if (ev) playEnemyClip(ev, 'roar');
                if (!lab.sound) break;
                if (e.what === 'freeze') snd.tone(1500, 0.12, 'sine', 0.03, 2200);
                else if (e.what === 'detonate') snd.noise(0.12, 0.06, 2500, 2);
                break;
            }
            default: break;
        }
    }
}
function queueClip(uid: number, c: UnitClip): void {
    const l = clipQueue.get(uid) ?? [];
    l.push(c); clipQueue.set(uid, l);
}

// ---------------------------------------------------------------- drawing the state
function draw(dt: number): void {
    const seen = new Set<number>();
    for (const u of s.units) {
        seen.add(u.uid);
        let v = unitViews.get(u.uid);
        if (v?.pending && unitArtLoaded(u.def.id)) { v.root.removeFromParent(); for (const a of v.anims.values()) a.dispose(); v = undefined; }
        if (!v) {
            v = { ...unitModel(lib, u.def), level: -1 };
            viewRoot.add(v.root);
            unitViews.set(u.uid, v);
            fx.confetti(u.x, 1, u.z, 14);
        }
        if (v.level !== u.level) {
            v.level = u.level;
            setPips(lib, v, u.level, maxLevel(u.def, u.load.awakened));
            setTreeLevel(v, u.level);
            setLevelParts(v, u.level);
        }
        v.root.position.set(u.x, u.stats.hill ? HILL_H : 0, u.z);
        v.swing = Math.max(0, v.swing - dt * 5);
        v.arm.rotation.x = -v.swing * 1.6;
        if (v.tree && u.stats.stash) setTree(lib, v, u.def.fruit?.[u.level] ?? '', u.stash / Math.max(1, Math.round(u.stats.income) * u.stats.stash.waves));
        const queued = clipQueue.get(u.uid);
        if (queued) { for (const c of queued) playClip(v, c); clipQueue.delete(u.uid); }
        if (v.fighter) {
            const out = u.active > 0;
            if (v.anims.size) {
                if (out !== (v.fighterOut ?? false)) { if (!out) playClip(v, 'dismiss'); setUnitState(v, out ? 'summoned' : 'idle'); v.fighterOut = out; }
            } else v.fighter.visible = out;
        }
        if (u.stats.sleep) {
            const asleep = u.sleep > 0;
            if (asleep !== (v.asleep ?? false)) {
                v.asleep = asleep;
                if (v.anims.size) { playClip(v, asleep ? 'doze' : 'wake'); setUnitState(v, asleep ? 'asleep' : 'idle'); }
            }
            if (!v.anims.size) v.body.rotation.x = asleep ? -0.35 : 0;
            setZzz(v, asleep, s.t);
        }
        for (const a of v.anims.values()) a.update(dt);
        v.range.visible = lab.allRanges || u.uid === picked;
        if (v.range.visible) v.range.scale.setScalar(u.stats.range / v.root.scale.x);
    }
    for (const [uid, v] of unitViews) if (!seen.has(uid)) { v.root.removeFromParent(); for (const a of v.anims.values()) a.dispose(); unitViews.delete(uid); }

    const alive = new Set<number>();
    const k = Math.min(1, dt * 12);
    for (const e of s.enemies) {
        if (e.dead) continue;
        alive.add(e.id);
        let v = enemyViews.get(e.id);
        if (!v) {
            v = enemyModel(lib, e.def, e.boss);
            v.root.position.set(e.x, e.flying ? FLY_Y : 0, e.z);
            viewRoot.add(v.root);
            enemyViews.set(e.id, v);
        }
        v.t += dt;
        const p = v.root.position;
        p.x += (e.x - p.x) * k; p.z += (e.z - p.z) * k;
        p.y += ((e.flying ? FLY_Y + Math.sin(v.t * 3) * 0.3 : 0) - p.y) * k * 0.5;
        const P = s.paths[e.path];
        if (P) v.body.rotation.y = P.heading(e.dist);
        stepEnemy(v, dt, e.st.frozenT > 0 || e.st.stunT > 0 || lab.freeze, e.flying);
        v.ice.visible = e.st.frozenT > 0;
        v.shield.visible = e.shield > 0;
        const w = v.fill.parent!.children[0]!.scale.x - 0.08;
        v.fill.scale.x = Math.max(0.001, (e.hp / e.max) * w);
        v.fill.position.x = -(w - v.fill.scale.x) / 2;
        v.hp.quaternion.copy(cam.quaternion);
    }
    for (const [id, v] of enemyViews) if (!alive.has(id)) { v.root.removeFromParent(); enemyViews.delete(id); }
    for (const t of tracers) if (t.t > 0) { t.t -= dt; if (t.t <= 0) t.m.visible = false; }
    if (map) for (const o of map.spin) o.rotation.y += dt * 0.8;
}

// ---------------------------------------------------------------- input: the cursor on the map
const ray = new THREE.Raycaster();
const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const mouse = new THREE.Vector2();
const at = new THREE.Vector3();
let hovering = false;
function cursor(ev: PointerEvent | MouseEvent): boolean {
    mouse.set((ev.clientX / innerWidth) * 2 - 1, -(ev.clientY / innerHeight) * 2 + 1);
    ray.setFromCamera(mouse, cam);
    return ray.ray.intersectPlane(ground, at) !== null;
}
r.domElement.addEventListener('pointermove', (ev) => {
    hovering = cursor(ev);
    const b = world.map.bounds;
    hovering &&= at.x >= b.x0 && at.x <= b.x1 && at.z >= b.z0 && at.z <= b.z1;
});
r.domElement.addEventListener('pointerleave', () => { hovering = false; });
let downAt = { x: 0, y: 0 };
r.domElement.addEventListener('pointerdown', (ev) => { downAt = { x: ev.clientX, y: ev.clientY }; });
r.domElement.addEventListener('pointerup', (ev) => {
    if (Math.hypot(ev.clientX - downAt.x, ev.clientY - downAt.y) > 6 || !cursor(ev)) return;   // a drag, not a click
    if (ev.button === 0) {
        if (armed) { place(armed, at.x, at.z); if (!ev.shiftKey) setArmed(null); }
        else {
            let best: Placed | null = null, bd = 3;
            for (const u of s.units) { const d = Math.hypot(u.x - at.x, u.z - at.z); if (d < bd) { bd = d; best = u; } }
            picked = best ? best.uid : -1;
        }
        refresh();
    }
});
r.domElement.addEventListener('contextmenu', (ev) => {
    ev.preventDefault();
    if (Math.hypot(ev.clientX - downAt.x, ev.clientY - downAt.y) > 6 || !cursor(ev)) return;
    if (ev.shiftKey) dropEnemy(at.x, at.z);
});
r.domElement.addEventListener('dblclick', (ev) => { if (cursor(ev)) dropEnemy(at.x, at.z); });

function drawCursor(): void {
    ghost.visible = !!armed && hovering;
    dropMark.visible = !armed && hovering && nearestOnPath(at.x, at.z)[2] < 4;
    if (dropMark.visible) {
        const [pi, d] = nearestOnPath(at.x, at.z);
        const pt = s.paths[pi]!.pos(d, [0, 0]);
        dropMark.position.set(pt[0], 0.4, pt[1]);
    }
    if (!ghost.visible || !armed) return;
    const slot = ROSTER.indexOf(armed);
    s.players[0]!.team[slot] = loadout(armed);
    const chk = lab.noLimits ? { ok: true } : canPlace(s, s.players[0]!, slot, at.x, at.z);
    const hill = armed.terrain === 'hill' && s.hills.some((h) => at.x >= h.x0 && at.x <= h.x1 && at.z >= h.z0 && at.z <= h.z1);
    ghost.position.set(at.x, hill ? HILL_H : 0, at.z);
    (ghostDisc.material as THREE.MeshBasicMaterial).color.set(chk.ok ? '#69db7c' : '#ff6b6b');
    const range = statsFor(s, { def: armed, level: 0, load: loadout(armed) }).range;
    ghostRing.scale.setScalar(range);
}

// ---------------------------------------------------------------- the panels
let toastT = 0;
function toast(msg: string): void { const t = $('toast'); t.textContent = msg; t.classList.add('show'); toastT = 2; }

function button(label: string, onClick: () => void, cls = '', title = ''): HTMLButtonElement {
    const b = el('button', { cls, title }, label);
    b.onclick = () => { onClick(); refresh(); };
    return b;
}
function toggle(label: string, key: keyof typeof lab, title = ''): HTMLLabelElement {
    const c = el('input', { type: 'checkbox', checked: lab[key] as boolean });
    c.onchange = () => { (lab as Record<string, unknown>)[key] = c.checked; refresh(); };
    return el('label', { title }, c, label);
}
function slider(label: string, key: keyof typeof lab, min: number, max: number, stepBy: number, show: (v: number) => string = String, after?: () => void): HTMLDivElement {
    const v = el('span', { cls: 'val' }, show(lab[key] as number));
    const i = el('input', { type: 'range', min: String(min), max: String(max), step: String(stepBy), value: String(lab[key]) });
    i.oninput = () => { (lab as Record<string, unknown>)[key] = Number(i.value); v.textContent = show(Number(i.value)); after?.(); };
    return el('div', { cls: 'row' }, el('span', { cls: 'muted', css: 'width:62px' }, label), i, v);
}
function setArmed(d: UnitDef | null): void { armed = d; if (d) picked = -1; buildLeft(); }

function buildTop(): void {
    const top = $('top');
    top.replaceChildren();
    const sel = el('select');
    for (const w of WORLDS) sel.add(new Option(w.name, w.id, false, w.id === world.id));
    sel.onchange = () => { loadWorld(worldOf(sel.value)!); refresh(); };
    const speeds = [0.25, 0.5, 1, 2, 4].map((x) => {
        const b = button(`${x}×`, () => { lab.speed = x; buildTop(); }, lab.speed === x ? 'on' : 'ghost');
        return b;
    });
    top.append(
        el('span', { cls: 'title', innerHTML: 'Unit <span>Lab</span>' }),
        sel,
        button(lab.paused ? '▶ Play' : '⏸ Pause', () => { lab.paused = !lab.paused; buildTop(); }, lab.paused ? 'on' : 'ghost'),
        ...speeds,
        button('Step', () => { lab.paused = true; tick(); buildTop(); }, 'ghost', 'One tick (1/30 s)'),
        button('Reset', () => { newMatch(); }, 'warn', 'Clear everything and start over'),
    );
}

function buildLeft(): void {
    const left = $('left');
    left.replaceChildren();
    const grid = el('div', { cls: 'grid' });
    for (const d of ROSTER) {
        const c = el('div', { cls: `chip${armed === d ? ' on' : ''}`, title: `${d.name}, ${d.title}\n${d.role}\n${d.blurb}` },
            el('div', { cls: 'sw', css: `background:${d.look.col};border-color:${RARITY_COL[d.rarity]}` }),
            d.name.split(' ').slice(-1)[0]!,
            el('small', {}, d.role.split(',')[0]!),
        );
        if (d.look.model) c.append(el('span', { cls: 'tag', title: 'Modelled' }, '★'));
        c.onclick = () => { setArmed(armed === d ? null : d); };
        grid.append(c);
    }
    left.append(
        el('div', { cls: 'sec' }, el('h2', {}, 'Units', el('b', {}, armed ? `Placing ${armed.name}` : 'Click one, then the map')), grid,
            el('div', { cls: 'muted' }, 'Shift-click keeps placing. Esc stops.')),
        el('div', { cls: 'sec' }, el('h2', {}, 'Your copy'),
            slider('Level', 'unitLevel', 1, 50, 1, String),
            slider('Stars', 'stars', 1, 5, 1, (v) => '★'.repeat(v)),
            el('div', { cls: 'row' }, toggle('Awakened', 'awakened', 'Unlocks the awakened top level')),
            el('div', { cls: 'row' }, button('Apply to placed units', () => {
                for (const u of s.units) { u.load = loadout(u.def); u.stats = statsFor(s, u); }
                s.dirty = true; toast('Level, stars and awakening applied');
            }, 'ghost'))),
        el('div', { cls: 'sec' }, el('h2', {}, 'Rules'),
            el('div', { cls: 'row' }, toggle('No limits', 'noLimits', 'Place anywhere: no cost, cap, spacing, path or hill rules')),
            el('div', { cls: 'row' }, toggle('Show every range', 'allRanges')),
            el('div', { cls: 'row' }, button('Max every unit', () => { for (const u of s.units) setLevel(u, 99); }, 'ghost'), button('Sell all', () => { s.units = []; s.byUid.clear(); s.dirty = true; picked = -1; }, 'ghost'))),
        cardSec(),
    );
}

function cardSec(): HTMLElement {
    const box = el('div', { cls: 'sec', id: 'card' });
    const u = s?.byUid.get(picked);
    if (!u) { box.append(el('h2', {}, 'Selected'), el('div', { cls: 'muted' }, 'Click a placed unit to see and change it.')); return box; }
    const top = maxLevel(u.def, u.load.awakened);
    const lv = el('div', { cls: 'lv' });
    for (let i = 0; i <= top; i++) { const b = el('b', { cls: i <= u.level ? 'on' : '', title: `Level ${i}` }); b.onclick = () => { setLevel(u, i); refresh(); }; lv.append(b); }
    box.append(
        el('h2', {}, 'Selected', el('b', {}, `Lv ${u.level}/${top}`)),
        el('div', { cls: 'name' }, u.def.name), el('div', { cls: 'sub' }, `${u.def.title} · ${u.def.rarity} · ${u.def.school} · ${u.def.element}`),
        lv,
        el('div', { cls: 'row' },
            button('◀', () => setLevel(u, u.level - 1), 'ghost', 'Level down (J)'), button('▶', () => setLevel(u, u.level + 1), '', 'Level up (U)'),
            button('Max', () => setLevel(u, top), 'ghost'),
            button(`Target: ${u.mode}`, () => { applyCommand(s, { c: 'target', p: ME, uid: u.uid, mode: MODES[(MODES.indexOf(u.mode) + 1) % MODES.length]! }); }, 'ghost'),
            button('Sell', () => removeUnit(u), 'warn', 'Delete or X'),
        ),
        el('div', { cls: 'kv', id: 'cardkv' }),
        el('div', { cls: 'muted' }, u.def.levels[u.level]?.note ?? ''),
    );
    fillCard(box.querySelector('#cardkv')!, u);
    return box;
}
function fillCard(kv: Element, u: Placed): void {
    const st = u.stats;
    const shape = st.shape.kind === 'curve' ? `curve · ${st.shape.fn}` : st.shape.kind;
    const rows: [string, string][] = [
        ['Damage', `${fmt(st.damage)}${st.hits > 1 ? ` × ${st.hits}` : ''}`],
        ['Cooldown', `${st.cooldown.toFixed(2)} s`],
        ['Range', `${st.range.toFixed(1)}${st.hill ? ' (hill)' : ''}`],
        ['Shape', shape],
        ['Buffs', `+${Math.round(u.buff.damage * 100)}% dmg · +${Math.round(u.buff.speed * 100)}% speed`],
        ['DPS now', fmt(dpsOf(u))],
        ['Dealt', fmt(u.dealt)],
        ['Kills', String(u.kills)],
    ];
    kv.replaceChildren(...rows.flatMap(([a, b]) => [el('span', {}, a), el('span', {}, b)]));
}

function buildRight(): void {
    const right = $('right');
    right.replaceChildren();
    const grid = el('div', { cls: 'grid' });
    for (const d of FOES) {
        const tags = d.traits.filter((t) => t !== 'boss').slice(0, 2).join(' ');
        const c = el('div', { cls: `chip${foe === d ? ' on' : ''}`, title: `${d.name}: ${fmt(d.hp)} HP, ${d.speed} studs/s${d.traits.length ? `\n${d.traits.join(', ')}` : ''}` },
            el('div', { cls: 'sw', css: `background:${d.look.col}` }), d.name, el('small', {}, `${fmt(d.hp)} HP ${tags}`));
        if (d.traits.includes('boss')) c.append(el('span', { cls: 'tag' }, '👑'));
        c.onclick = () => { foe = d; buildRight(); };
        grid.append(c);
    }
    const pathSel = el('select');
    pathSel.add(new Option('All paths', '-1', false, lab.path < 0));
    s.paths.forEach((_p, i) => pathSel.add(new Option(`Path ${i + 1}`, String(i), false, lab.path === i)));
    pathSel.onchange = () => { lab.path = Number(pathSel.value); };
    const waveIn = el('input', { type: 'number', min: '1', max: '200', value: String(lab.wave), css: 'width:56px' });
    waveIn.onchange = () => { lab.wave = Math.max(1, Number(waveIn.value) || 1); };
    right.append(
        el('div', { cls: 'sec' }, el('h2', {}, 'Enemies', el('b', {}, foe.name)), grid),
        el('div', { cls: 'sec' },
            slider('Count', 'count', 1, 60, 1),
            slider('Gap', 'gap', 0.1, 3, 0.1, (v) => `${v.toFixed(1)}s`),
            slider('HP ×', 'hpMult', 0.1, 50, 0.1, (v) => `${v.toFixed(1)}×`),
            el('div', { cls: 'row' }, pathSel, button(`Send ${foe.name}`, sendStream, '', 'From the portals (E)')),
            el('div', { cls: 'row' }, el('span', { cls: 'muted' }, 'Infinite wave'), waveIn, button('Send wave', () => sendWave(lab.wave), 'ghost'),
                button('+1', () => { lab.wave++; sendWave(lab.wave); buildRight(); }, 'ghost', 'The next wave')),
            el('div', { cls: 'muted' }, 'Double-click a path (or Shift + right-click) to drop them right there.')),
        el('div', { cls: 'sec' }, el('h2', {}, 'Sandbox'),
            el('div', { cls: 'row' }, button('Kill all', killAll, 'ghost', 'K'), button('Clear enemies', clearEnemies, 'ghost', 'C: no deaths, no cash'), button('Reset meter', resetMeter, 'ghost', 'R')),
            el('div', { cls: 'row' }, toggle('Training dummies', 'freeze', 'Enemies stand where they are')),
            el('div', { cls: 'row' }, toggle('Immortal enemies', 'immortal', 'Enemies take hits but never die: measure damage forever')),
            el('div', { cls: 'row' }, toggle('Gate never falls', 'godGate')),
            el('div', { cls: 'row' }, toggle('Damage numbers', 'numbers'), toggle('Sound', 'sound'))),
        el('div', { cls: 'sec' }, el('h2', {}, 'Damage meter', el('b', { id: 'mtotal' }, '')),
            el('div', { cls: 'stat', id: 'mstats' }), el('div', { id: 'meter' })),
    );
}

function updateMeter(): void {
    const box = $('meter'), stats = $('mstats'), total = $('mtotal');
    if (!box) return;
    const rows = s.units.map((u) => ({ u, dps: dpsOf(u) })).sort((a, b) => b.dps - a.dps || b.u.dealt - a.u.dealt);
    const sum = rows.reduce((a, x) => a + x.dps, 0), max = Math.max(1, ...rows.map((x) => x.dps));
    total.textContent = `${fmt(sum)} DPS`;
    stats.replaceChildren(
        ...([['Enemies', s.enemies.length], ['Queued', s.spawns.length], ['Kills', meter.kills], ['Leaks', meter.leaks], ['Time', `${Math.round(s.t - meter.since)}s`]] as const)
            .map(([k, v]) => el('div', {}, String(v), el('small', {}, k))),
    );
    box.replaceChildren(...rows.slice(0, 14).map(({ u, dps }) => {
        const b = el('div', { cls: 'bar', title: `${u.def.name} · Lv ${u.level} · ${fmt(u.dealt)} dealt · ${u.kills} kills` },
            el('i', { css: `width:${(dps / max) * 100}%;${u.uid === picked ? 'background:linear-gradient(90deg,#ffd43b,#ff922b)' : ''}` }),
            el('span', {}, el('b', {}, `${u.def.name} ${u.level}`), `${fmt(dps)}/s`));
        b.onclick = () => { picked = u.uid; refresh(); };
        return b;
    }));
    if (!rows.length) box.append(el('div', { cls: 'muted' }, 'Place units and send enemies to see who hits hardest.'));
    const kv = document.getElementById('cardkv'), u = s.byUid.get(picked);
    if (kv && u) fillCard(kv, u);
}

function refresh(): void { buildLeft(); buildRight(); updateMeter(); }

$('hint').innerHTML = '<kbd>Click</kbd> place / select · <kbd>Right-drag</kbd> orbit · <kbd>Wheel</kbd> zoom · <kbd>Dbl-click</kbd> path: drop enemies · ' +
    '<kbd>E</kbd> send · <kbd>K</kbd> kill all · <kbd>C</kbd> clear · <kbd>U</kbd>/<kbd>J</kbd> level · <kbd>X</kbd> sell · <kbd>Space</kbd> pause';

addEventListener('keydown', (ev) => {
    if (ev.target instanceof HTMLInputElement || ev.target instanceof HTMLSelectElement) return;
    const u = s.byUid.get(picked);
    switch (ev.key) {
        case ' ': lab.paused = !lab.paused; buildTop(); ev.preventDefault(); break;
        case 'Escape': setArmed(null); picked = -1; break;
        case 'e': case 'E': sendStream(); break;
        case 'k': case 'K': killAll(); break;
        case 'c': case 'C': clearEnemies(); break;
        case 'r': case 'R': resetMeter(); break;
        case 'u': case 'U': if (u) setLevel(u, u.level + 1); break;
        case 'j': case 'J': if (u) setLevel(u, u.level - 1); break;
        case 'x': case 'X': case 'Delete': case 'Backspace': if (u) removeUnit(u); break;
        case 'f': case 'F': if (u) { orbit.target.set(u.x, 0, u.z); } break;
        default: return;
    }
    refresh();
});

// ---------------------------------------------------------------- go
await loadAllUnitArt(ROSTER);
await loadAllEnemyArt(ENEMIES.values());
loadWorld(world);
buildTop();
refresh();

let acc = 0, meterT = 0, sample = 0;
const clock = new THREE.Clock();
r.setAnimationLoop(() => {
    const real = Math.min(0.1, clock.getDelta());
    const dt = lab.paused ? 0 : real * lab.speed;
    acc += dt;
    let ticks = 0;
    while (acc >= DT && ticks++ < 16) { tick(); acc -= DT; }
    if ((sample += dt) >= 0.25) { sample = 0; sampleMeter(); }
    for (const [id, p] of pending) {
        p.t += real;
        if (p.t >= 0.22) { pending.delete(id); popNumber(fmt(p.dmg), p.x, p.y, p.z, p.dmg >= 1000 ? 'big' : ''); }
    }
    draw(dt);
    fx.update(dt);
    chalk.update(dt);
    drawCursor();
    drawNumbers(real);
    if ((meterT += real) >= 0.3) { meterT = 0; updateMeter(); }
    if (toastT > 0 && (toastT -= real) <= 0) $('toast').classList.remove('show');
    orbit.update();
    r.render(scene, cam);
});

// for scripted checks
(window as unknown as Record<string, unknown>).lab = {
    get state() { return s; }, lab, place: (id: string, x: number, z: number) => place(UNITS.get(id)!, x, z),
    send: (id: string, n = 5) => { foe = ENEMIES.get(id)!; lab.count = n; sendStream(); }, sendWave, killAll, clearEnemies,
    drop: (id: string, x: number, z: number, n = 1) => { foe = ENEMIES.get(id)!; lab.count = n; dropEnemy(x, z); },
    look: (x: number, y: number, z: number, tx: number, tz: number) => { cam.position.set(x, y, z); orbit.target.set(tx, 0, tz); orbit.update(); },
    ticks: (n: number) => { for (let i = 0; i < n; i++) tick(); sampleMeter(); updateMeter(); },
    setLevel: (uid: number, lv: number) => { const u = s.byUid.get(uid); if (u) setLevel(u, lv); },
    select: (uid: number) => { picked = uid; refresh(); },
};
