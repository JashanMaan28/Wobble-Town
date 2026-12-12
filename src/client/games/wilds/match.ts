// One Wobble Wilds session on screen: the island (grown from the seed), its chunk meshes, the sky going round
// from dawn to night, lantern light, Fluffs and Gloomies, everyone's character, the first-person hand, the keys,
// mouse and touch buttons, digging and building, hearts and food, the backpack and crafting, saving, and the
// network glue.
//
// Alone, your island is kept in this browser (localStorage) and comes back next time. Online, everyone grows the
// same island from the room's seed; whoever simulates the match runs the creatures and sends the world's edits
// to anyone who arrives late. Block edits are reliable JSON to everyone; positions are small unreliable frames.

import * as THREE from 'three';
import { Character, Sky, World, type Engine, type QualitySpec, type QualityTier, type Scene } from '../../engine';
import { hudStore } from '../../state/hud';
import type { Json } from '../../../shared/protocol';
import type { Cheat, MatchContext } from '../types';
import { svgIcon } from '../../icons/svg';
import pickIco from '@phosphor-icons/core/fill/hammer-fill.svg?raw';
import cubeIco from '@phosphor-icons/core/fill/cube-fill.svg?raw';
import bagIco from '@phosphor-icons/core/fill/backpack-fill.svg?raw';
import downIco from '@phosphor-icons/core/fill/arrow-fat-down-fill.svg?raw';
import nextIco from '@phosphor-icons/core/fill/caret-right-fill.svg?raw';
import eyeIco from '@phosphor-icons/core/fill/eye-fill.svg?raw';
import flyIco from '@phosphor-icons/core/fill/feather-fill.svg?raw';
import { B, BLOCKS, I, ITEMS, RECIPES, SWORD_DMG, breakTime, dropsOf, itemName, itemOf, isBlock, placeable, recipe, replaceable, toolOf, TOOL_USES } from './blocks';
import { HOTBAR, Inventory, SLOTS } from './inventory';
import { H, applyDiff, diffWorld, fromB64, generate, toB64, type Grid, type WorldSize } from './world';
import { ChunkMeshes, makeAtlases, makeCrackTex, cubeGeo } from './mesher';
import { EYE, PH, PW, REACH, boxFree, dirOf, newBody, ray, rayBox, step, touchesPrickly, type Body, type RayHit } from './physics';
import { BITE, hitMob, lootOf, mobStep, newMob, spawnStep, tooFar, type Mob } from './mobs';
import { animMob, disposeLook, heldMesh, mobLook, type MobLook } from './looks';
import { makeIcons, type IconSheet } from './icons';
import { ViewModel } from './viewmodel';
import { MovementAudio, contact } from './audio';
import { decodeM, decodeP, encodeM, encodeP, encodeW, isW, type PState } from './net';
import { Buckets, EDIT_BURST, EDIT_RATE, HIT_BURST, HIT_RATE, HIT_REACH, HI_GAP, MAX_HIT, MoveGuard, STATE_BURST, STATE_RATE, editOk } from './guard';
import { clearActions, patchHud, resetWildsHud, wildsActions, wildsLive, wildsStore, type RecipeView, type SlotView } from './store';

const V = THREE.Vector3;
/** world units per block when drawn (the town's scale: the standard character is 1.8 blocks tall) */
export const BS = 3;
/** a whole day and night, in seconds: 60% day, 40% night */
export const DAY = 600;
const NIGHT_AT = 0.6;
const SAVE_KEY = 'wobbleTown.wilds.save';
const SAVE_EVERY = 30;
/** the old turn speed per pixel, against the engine's look (same as Wobble Beds) */
const YAW_K = 0.0022 / 0.0045, PITCH_K = 0.0022 / 0.0035;
const NO_WORLD = new World();

export type Mode = 'survival' | 'creative';
export interface WildsCfg { mode: Mode; size: WorldSize; fresh: boolean }
export function normCfg(c: Record<string, Json>): WildsCfg {
    const s = Number(c.size), size: WorldSize = s === 128 || s === 256 ? s : 192;
    return { mode: c.mode === 'creative' ? 'creative' : 'survival', size, fresh: c.world === 'new' };
}

interface Save { v: 1; seed: number; size: WorldSize; edits: string; p: [number, number, number, number]; inv: string; hp: number; food: number; t: number; spawn: [number, number, number] }

const MY_KEYS: Record<string, string[]> = {
    wInv: ['KeyE'], wSneak: ['ShiftLeft', 'ShiftRight'], wSprint: ['ControlLeft', 'ControlRight'], wView: ['KeyV', 'F5'],
    wSlot1: ['Digit1'], wSlot2: ['Digit2'], wSlot3: ['Digit3'], wSlot4: ['Digit4'], wSlot5: ['Digit5'], wSlot6: ['Digit6'], wSlot7: ['Digit7'], wSlot8: ['Digit8'], wSlot9: ['Digit9'],
    wPickBlock: ['KeyQ'],
    // the town's keys this game takes over
    emote1: [], emote2: [], emote3: [], emote4: [], emote5: [], players: [], use: [], horn: [], zoomIn: [], zoomOut: [], shiftLock: [], sprint: [], turnLeft: [], turnRight: [],
};

interface Remote { id: string; ch: Character; st: PState | null; pos: THREE.Vector3; held: number; heldObj: THREE.Group | null; swing: number; at: number }
interface Bit { m: THREE.Mesh; v: THREE.Vector3; t: number }

const reducedMotion = (): boolean => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };
const lerpC = (a: THREE.Color, b: string, c: string, t: number) => a.set(b).lerp(new THREE.Color(c), t);

/** the sky's look through the day: [phase, top, horizon, light] */
const SKY: readonly [number, string, string, number][] = [
    [0, '#5f7fd0', '#ffb98f', 0.55], [0.06, '#4aa8ff', '#cdeeff', 1], [0.52, '#4aa8ff', '#cdeeff', 1], [0.6, '#46478f', '#ff9a72', 0.5],
    [0.66, '#0b1030', '#1c2552', 0.16], [0.95, '#0b1030', '#1c2552', 0.16], [1, '#5f7fd0', '#ffb98f', 0.55],
];

export class WildsMatch implements Scene {
    readonly scene = new THREE.Scene();
    readonly camera = new THREE.PerspectiveCamera(72, 1, 0.1, 1200);
    readonly cfg: WildsCfg;
    readonly world = new THREE.Group();
    grid!: Grid;
    private base!: Uint8Array;
    private seed: number;
    spawnAt = { x: 0, y: 0, z: 0 };
    private engine: Engine | null = null;
    private atlasT: THREE.CanvasTexture | null = null;
    private glowT: THREE.CanvasTexture | null = null;
    private icons: IconSheet | null = null;
    private mats: { solid: THREE.MeshLambertMaterial; plant: THREE.MeshLambertMaterial; see: THREE.MeshLambertMaterial; crack: THREE.MeshBasicMaterial; line: THREE.LineBasicMaterial } | null = null;
    chunks: ChunkMeshes | null = null;
    private sky: Sky | null = null;
    private sun = new THREE.DirectionalLight('#ffffff', 2);
    private hemi = new THREE.HemisphereLight('#ffffff', '#556070', 1);
    private fog = new THREE.Fog('#cdeeff', 120, 400);
    private lamps: THREE.PointLight[] = [];
    private lampScanT = 0;
    private hl: THREE.LineSegments | null = null;
    private crack: THREE.Mesh | null = null;
    private vm: ViewModel | null = null;
    private myCh: Character | null = null;
    private myHeld: THREE.Group | null = null; private myHeldId = -1;
    private offs: (() => void)[] = [];
    private restoreKeys: (() => void) | null = null;
    private uncapture: (() => void) | null = null;
    private buttons: import('../../engine/touch').TouchButton[] = [];
    private disposed = false;
    private ready = false;
    private started = false;
    private time = 0;
    private stepN = 0;
    private still = reducedMotion();
    private drawDist = 96;
    // me
    me: Body;
    yaw = 0; pitch = 0;
    inv = new Inventory();
    sel = 0;
    hp = 20; food = 20;
    private tired = 0; private regenT = 0; private starveT = 0; private pricklyT = 0; private hurtCd = 0;
    dead: string | null = null;
    flying = false;
    third = false;
    invOpen = false;
    private pick = -1;
    private lastJump = 0;
    private sneakT = false;
    private dig: { i: number; j: number; k: number; t: number } | null = null;
    private useCd = 0; private hitCd = 0; private breakCd = 0;
    private movementAudio = new MovementAudio();
    private look: RayHit | null = null;
    private lockAsked = -1; private lockFailed = false;
    private swinging = 0;
    private hurtFx = 0;
    private bobT = 0;
    // the clock: alone it's kept here; online it's the room's
    clock = DAY * 0.02;
    // creatures
    mobs: Mob[] = [];
    private mobLooks = new Map<number, { L: MobLook; prev: THREE.Vector3; shown: THREE.Vector3 }>();
    private mobN = Math.floor(Math.random() * 30000);
    private rnd = Math.random;
    // other people
    private remotes = new Map<string, Remote>();
    private pending: number[] = [];
    /** what other players may ask of us, and how often (guard.ts) */
    private edits = new Buckets(EDIT_BURST, EDIT_RATE);
    private hits = new Buckets(HIT_BURST, HIT_RATE);
    private hiAt = new Map<string, number>();
    private moves = new MoveGuard();
    private states = new Buckets(STATE_BURST, STATE_RATE);
    /** when I last sent where I am (game time, s) */
    private sentP = -1;
    // effects
    private bits: Bit[] = [];
    private bitGeos = new Map<number, THREE.BufferGeometry>();
    private bitMat: THREE.MeshLambertMaterial | null = null;
    // HUD
    private hudT = 0; private toastN = 0; private toastT = 0; private saveT = 0;
    private help = true;
    private flyFree = new V();
    // admin
    god = false;
    adminFly = false;

    constructor(readonly ctx: MatchContext) {
        this.cfg = normCfg(ctx.cfg);
        this.seed = ctx.seed >>> 0;
        this.me = newBody(0, H, 0);
        this.scene.add(this.world); this.world.scale.setScalar(BS);
        this.scene.add(this.hemi);
        Object.assign(this.sun.shadow.camera, { left: -90, right: 90, top: 90, bottom: -90, near: 1, far: 600 });
        this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.06;
        this.scene.add(this.sun); this.scene.add(this.sun.target);
        this.scene.fog = this.fog;
        this.scene.onAfterRender = (r) => { if (this.vm && !this.third) this.vm.render(r); };
        if (ctx.mesh) this.offs.push(ctx.mesh.on('message', (from, d) => this.onMessage(from, d)));
        wildsActions.lockMouse = () => { this.engine?.input.lockPointer(); this.lockAsked = performance.now(); };
        wildsActions.select = (i) => { if (i >= 0 && i < HOTBAR) { this.sel = i; this.engine?.sound.click(); this.pushHud(true); } };
        wildsActions.clickSlot = (i, shift) => this.clickSlot(i, shift);
        wildsActions.craft = (id, all) => this.craft(id, all);
        wildsActions.take = (id) => this.creativeTake(id);
        wildsActions.trash = () => { if (this.pick >= 0) { this.inv.s[this.pick] = null; this.pick = -1; this.pushHud(true); } };
        wildsActions.closeInv = () => this.setInv(false);
        wildsActions.openInv = () => this.setInv(true);
        wildsActions.respawn = () => this.respawn();
        wildsActions.hideHelp = () => { this.help = false; patchHud({ help: false }); };
    }

    get online(): boolean { return !!this.ctx.mesh; }
    get watching(): boolean { return this.ctx.watching; }
    get creative(): boolean { return this.cfg.mode === 'creative'; }
    private isSim(): boolean { return !this.online || this.ctx.isSim(); }

    // ---------- the island ----------
    private grow(): void {
        const saved = !this.online && !this.cfg.fresh ? this.readSave() : null;
        if (saved) this.seed = saved.seed;
        else if (!this.online) this.seed = (Math.random() * 0x7fffffff) >>> 0;
        const size = saved ? saved.size : this.cfg.size;
        const isl = generate(this.seed, size);
        this.grid = isl.grid; this.base = isl.base;
        this.spawnAt = { ...isl.spawn };
        this.flyFree.set(isl.spawn.x, isl.spawn.y + 12, isl.spawn.z - 10);
        if (saved) {
            const d = fromB64(saved.edits); if (d) applyDiff(d, this.grid, true);
            this.inv.load(saved.inv);
            this.hp = Math.max(1, Math.min(20, saved.hp)); this.food = Math.max(0, Math.min(20, saved.food));
            this.clock = saved.t;
            this.spawnAt = { x: saved.spawn[0], y: saved.spawn[1], z: saved.spawn[2] };
            this.place(saved.p[0], saved.p[1], saved.p[2]); this.yaw = saved.p[3];
            this.help = false;
        } else {
            this.place(isl.spawn.x, isl.spawn.y, isl.spawn.z);
            if (this.creative) this.starterCreative();
        }
        this.grid.dirtyAll();
    }

    private place(x: number, y: number, z: number): void {
        this.movementAudio = new MovementAudio();
        const b = this.me; b.pos.x = x; b.pos.y = y; b.pos.z = z; b.vel.x = b.vel.y = b.vel.z = 0; b.fallTop = y;
        // never inside a block
        while (b.pos.y < H - 2 && !boxFree(this.grid, x - PW, b.pos.y, z - PW, x + PW, b.pos.y + PH, z + PW)) b.pos.y = Math.floor(b.pos.y) + 1;
    }

    private starterCreative(): void {
        for (const id of [B.GRASS, B.PLANKS, B.BRICK, B.GLASS, B.LANTERN, B.JELLY, B.WOOL_P, B.LOG, B.STONE]) this.inv.add(id, 64);
    }

    private readSave(): Save | null {
        try {
            const t = localStorage.getItem(SAVE_KEY); if (!t) return null;
            const s = JSON.parse(t) as Save;
            if (s.v !== 1 || ![128, 192, 256].includes(s.size) || !Number.isFinite(s.seed)) return null;
            return s;
        } catch { return null; }
    }

    private writeSave(): void {
        if (this.online || this.watching || !this.ready) return;
        const p = this.me.pos;
        const s: Save = {
            v: 1, seed: this.seed, size: this.grid.W as WorldSize, edits: toB64(diffWorld(this.grid.v, this.base)),
            p: [p.x, p.y, p.z, this.yaw], inv: this.inv.save(), hp: this.dead ? 20 : this.hp, food: this.dead ? 20 : this.food, t: this.clock,
            spawn: [this.spawnAt.x, this.spawnAt.y, this.spawnAt.z],
        };
        try { localStorage.setItem(SAVE_KEY, JSON.stringify(s)); } catch { this.toast('Your browser is full: the island could not be saved'); }
    }

    // ---------- the Scene ----------
    enter(engine: Engine): void {
        this.engine = engine;
        resetWildsHud();
        wildsStore.setState({ open: true, watching: this.watching, touch: hudStore.getState().touch, creative: this.creative, loading: 'Growing your island…' });
        this.sky = new Sky(this.scene);
        try {
            const a = makeAtlases(); this.atlasT = a.atlas; this.glowT = a.glow;
            this.icons = makeIcons(a.canvas);
            patchHud({ icons: { url: this.icons.url, cols: this.icons.cols, rows: this.icons.rows, cell: Object.fromEntries(this.icons.cell) } });
        } catch { this.atlasT = this.glowT = null; }
        const atlas = this.atlasT ?? new THREE.Texture(), glow = this.glowT ?? new THREE.Texture();
        this.mats = {
            solid: new THREE.MeshLambertMaterial({ map: atlas, vertexColors: true, emissive: '#ffffff', emissiveMap: glow }),
            plant: new THREE.MeshLambertMaterial({ map: atlas, vertexColors: true, emissive: '#ffffff', emissiveMap: glow, alphaTest: 0.5, side: THREE.DoubleSide }),
            see: new THREE.MeshLambertMaterial({ map: atlas, vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }),
            crack: new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }),
            line: new THREE.LineBasicMaterial({ color: '#1d2350', transparent: true, opacity: 0.7 }),
        };
        try { this.mats.crack.map = makeCrackTex(); } catch { /* no cracks */ }
        this.bitMat = new THREE.MeshLambertMaterial({ map: atlas });
        this.hl = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1.006, 1.006, 1.006)), this.mats.line); this.hl.visible = false; this.world.add(this.hl);
        this.crack = new THREE.Mesh(new THREE.BoxGeometry(1.008, 1.008, 1.008), this.mats.crack); this.crack.visible = false; this.world.add(this.crack);
        this.bindKeys(engine);
        this.offs.push(this.keyGuard());
        // let the loading card draw, then grow the island
        setTimeout(() => this.afterGrow(), 60);
    }

    private afterGrow(): void {
        if (this.disposed || !this.engine) return;
        this.grow();
        this.chunks = new ChunkMeshes(this.grid, this.mats!);
        this.world.add(this.chunks.group);
        this.onQuality(this.engine.quality, this.engine.spec);
        // everything near you first
        this.chunks.flush(this.engine.quality === 'low' ? 60 : 120, this.me.pos.x, this.me.pos.z);
        this.vm = new ViewModel(this.ctx.myAvatar, this.atlasT ?? new THREE.Texture(), this.glowT ?? new THREE.Texture(), this.icons);
        this.vm.still = this.still;
        this.myCh = new Character({ parent: this.scene, world: NO_WORLD, avatar: this.ctx.myAvatar, name: '', ownMaterials: false });
        this.ready = true;
        patchHud({ loading: null, help: this.help && !this.watching });
        if (this.online && !this.isSim() && !this.watching) this.ctx.mesh!.send({ t: 'hi' } as Json, { to: this.ctx.simId() });
        if (this.started) this.afterStart();
        this.pushHud(true);
    }

    start(): void {
        this.started = true;
        if (this.ready) this.afterStart();
    }

    private afterStart(): void {
        if (this.watching) { this.toast('Watching · WASD to fly about'); return; }
        if (!hudStore.getState().touch) { this.engine?.input.lockPointer(); this.lockAsked = performance.now(); }
        this.toast(this.creative ? 'Creative: build anything · double-tap Space to fly' : 'Survive the night!');
    }

    exposure(): number { return 1.05; }

    onQuality(q: QualityTier, spec: QualitySpec): void {
        const low = q === 'low';
        this.drawDist = low ? 56 : q === 'medium' ? 88 : 120;
        const sz = spec.shadowSize;
        if (this.sun.shadow.mapSize.x !== sz) { this.sun.shadow.mapSize.set(sz, sz); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; }
        this.sun.castShadow = spec.shadows && q === 'high';
        this.chunks?.setShadows(spec.shadows && q === 'high');
        this.fog.near = this.drawDist * BS * 0.55; this.fog.far = this.drawDist * BS;
        this.camera.far = this.fog.far + 300; this.camera.updateProjectionMatrix();
    }

    private bindKeys(engine: Engine): void {
        const inp = engine.input;
        this.restoreKeys = inp.pushBindings(MY_KEYS);
        inp.arrowsTurnCamera = false;
        inp.wantLock = false;
        this.offs.push(inp.onPress('jump', () => {
            const now = performance.now();
            if (this.creative && !this.watching && now - this.lastJump < 300 && !this.invOpen) { this.flying = !this.flying; this.toast(this.flying ? 'Flying' : 'Walking'); }
            this.lastJump = now;
        }));
        const T = inp.touch;
        T.showBuiltIn('use', false); T.showBuiltIn('zoomIn', false); T.showBuiltIn('zoomOut', false); T.showBuiltIn('sprint', false);
        if (this.watching) return;
        const add = (action: string, ico: string, pos: { right: number; bottom: number; size?: number }, toggle = false) => this.buttons.push(T.addButton({ action, svg: svgIcon(ico), pos, toggle, className: 'wilds-tb' }));
        add('wDigT', pickIco, { right: 112, bottom: 74, size: 80 });
        add('wUseT', cubeIco, { right: 24, bottom: 150, size: 64 });
        add('wSneakT', downIco, { right: 200, bottom: 20, size: 54 }, true);
        add('wNextT', nextIco, { right: 112, bottom: 168, size: 48 });
        add('wViewT', eyeIco, { right: 24, bottom: 230, size: 44 });
        add('wInvT', bagIco, { right: 200, bottom: 84, size: 54 });
        if (this.creative) add('wFlyT', flyIco, { right: 24, bottom: 290, size: 44 });
    }

    private unbindKeys(): void {
        const inp = this.engine?.input; if (!inp) return;
        this.restoreKeys?.(); this.restoreKeys = null;
        this.uncapture?.(); this.uncapture = null;
        inp.unbind('wEsc');
        for (const b of this.buttons) b.remove(); this.buttons = [];
        const T = inp.touch;
        T.showBuiltIn('use', true); T.showBuiltIn('zoomIn', true); T.showBuiltIn('zoomOut', true); T.showBuiltIn('sprint', true);
        inp.arrowsTurnCamera = true;
        inp.wantLock = false;
    }

    /** while you play, Ctrl+key does nothing in the browser (Ctrl is sprint; no bookmark on Ctrl+D) */
    private keyGuard(): () => void {
        const kd = (e: KeyboardEvent) => {
            const a = document.activeElement as HTMLElement | null;
            if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA')) return;
            if (!this.watching && (e.ctrlKey || e.metaKey) && e.code !== 'KeyW') e.preventDefault();
        };
        const hide = () => { if (document.visibilityState === 'hidden') this.writeSave(); };
        addEventListener('keydown', kd, true); document.addEventListener('visibilitychange', hide); addEventListener('pagehide', hide);
        const ctx = (e: MouseEvent) => e.preventDefault();
        this.engine?.canvas.addEventListener('contextmenu', ctx);
        return () => { removeEventListener('keydown', kd, true); document.removeEventListener('visibilitychange', hide); removeEventListener('pagehide', hide); this.engine?.canvas.removeEventListener('contextmenu', ctx); };
    }

    exit(): void { this.cleanup(); }

    // ---------- the network ----------
    onPeerLeft(id: string): void { this.moves.drop(id); const r = this.remotes.get(id); if (r) { this.dropRemote(r); this.remotes.delete(id); } }
    onSimChange(_sim: string, mine: boolean): void { if (mine) this.toast('You keep the wilds running now'); }
    onWatcher(id: string): void { if (this.ready && this.isSim()) this.sendWorld(id); }

    private sendWorld(to: string): void { this.ctx.mesh?.send(encodeW(diffWorld(this.grid.v, this.base)), { to }); }

    private onMessage(from: string, d: Json | Uint8Array): void {
        if (this.disposed) return;
        if (d instanceof Uint8Array) {
            if (d[0] === 0xd1) { if (!this.states.take(from, performance.now())) return; const s = decodeP(d); if (s) this.gotPlayer(from, s); }
            else if (d[0] === 0xd2) { if (from === this.ctx.simId() && !this.isSim()) { const l = decodeM(d); if (l) this.gotMobs(l); } }
            else if (isW(d) && from === this.ctx.simId() && this.ready) { applyDiff(d.subarray(1), this.grid); }
            return;
        }
        if (!d || typeof d !== 'object' || Array.isArray(d)) return;
        const m = d as Record<string, Json>;
        const now = performance.now(), at = this.remotes.get(from)?.st ?? null;
        // a watcher changes nothing, and nor does anyone who just moved faster than anyone can (their position can't be trusted)
        if ((m.t === 'b' || m.t === 'hit') && (this.ctx.watchers().includes(from) || !this.moves.settled(from, now))) return;
        if (m.t === 'b' && Array.isArray(m.l) && this.ready) {
            // only cells within reach of where we see them, only so many a second
            const l = (m.l as Json[]).slice(0, EDIT_BURST * 2);
            for (let q = 0; q + 1 < l.length; q += 2) {
                const c = l[q], id = l[q + 1];
                if (typeof c !== 'number' || typeof id !== 'number' || !Number.isInteger(c) || !Number.isInteger(id) || c < 0 || c >= this.grid.v.length) continue;
                const [i, j, k] = this.grid.cellOf(c);
                if (!editOk(at, i, j, k, this.grid.v[c]!, id) || !this.edits.take(from, now)) continue;
                this.grid.setCell(c, id);
            }
        } else if (m.t === 'hi' && this.isSim() && this.ready) {
            if (now - (this.hiAt.get(from) ?? -1e9) < HI_GAP) return;
            this.hiAt.set(from, now); this.sendWorld(from);
        } else if (m.t === 'hit' && this.isSim()) {
            // a hit from someone standing near the creature, no harder than the best sword
            const mob = this.mobs.find((x) => x.id === m.m), dmg = Number(m.d);
            if (!mob || !at || !Number.isFinite(dmg) || dmg <= 0) return;
            if (Math.hypot(mob.body.pos.x - at.x, mob.body.pos.y - at.y, mob.body.pos.z - at.z) > HIT_REACH || !this.hits.take(from, now)) return;
            this.damageMob(mob, Math.min(MAX_HIT, dmg), at.x, at.z, from);
        } else if (m.t === 'loot' && from === this.ctx.simId() && Array.isArray(m.it)) {
            for (const x of m.it as Json[]) if (Array.isArray(x)) { const [id, n] = x as number[]; if (itemOf(id!) && n! > 0 && n! < 10) this.give(id!, n!); }
        }
    }

    private gotPlayer(from: string, s: PState): void {
        if (!this.ready || this.ctx.watchers().includes(from)) return;
        const W = this.grid.W;
        s.x = Math.max(-2, Math.min(W + 2, s.x)); s.z = Math.max(-2, Math.min(W + 2, s.z)); s.y = Math.max(-30, Math.min(H + 40, s.y));
        this.moves.seen(from, performance.now(), s.x, s.y, s.z);
        if (!itemOf(s.held)) s.held = 0;
        let r = this.remotes.get(from);
        if (!r) {
            const ch = new Character({ parent: this.scene, world: NO_WORLD, avatar: this.ctx.avatarOf(from), name: this.ctx.nameOf(from), ownMaterials: false });
            r = { id: from, ch, st: s, pos: new V(s.x, s.y, s.z), held: 0, heldObj: null, swing: 0, at: 0 };
            this.remotes.set(from, r);
            ch.place(s.x * BS, s.y * BS, s.z * BS, s.yaw); ch.snap();
            if (this.ready) this.toast(`${this.ctx.nameOf(from)} is in the wilds`);
        }
        if (s.swing && !r.st?.swing) r.swing = 0.25;
        r.st = s; r.at = performance.now();
    }

    private gotMobs(list: ReturnType<typeof decodeM> & object): void {
        const seen = new Set<number>();
        for (const s of list) {
            seen.add(s.id);
            let m = this.mobs.find((x) => x.id === s.id);
            if (!m) { m = newMob(s.id, s.kind ? 'gloomy' : 'fluff', s.x, s.y, s.z, s.col); this.mobs.push(m); }
            const b = m.body;
            b.vel.x = (s.x - b.pos.x) * 10; b.vel.z = (s.z - b.pos.z) * 10;
            b.pos.x = s.x; b.pos.y = s.y; b.pos.z = s.z; b.grounded = !s.air;
            m.yaw = s.yaw; m.melt = s.melt; if (s.hurt && m.hurtT <= 0) m.hurtT = 0.3;
        }
        this.mobs = this.mobs.filter((m) => seen.has(m.id));
    }

    private sendEdits(): void {
        if (!this.pending.length || !this.online || this.watching) { this.pending.length = 0; return; }
        this.ctx.mesh!.send({ t: 'b', l: this.pending.slice() } as Json);
        this.pending.length = 0;
    }

    private setBlock(i: number, j: number, k: number, id: number): void {
        if (!this.grid.set(i, j, k, id)) return;
        if (this.online) this.pending.push(this.grid.idx(i, j, k), id);
    }

    // ---------- every step ----------
    fixedUpdate(dt: number): void {
        if (!this.ready || !this.engine || this.disposed) return;
        const inp = this.engine.input;
        // alone, a menu (the pause menu) stops the world
        if (!this.online && !inp.enabled) return;
        this.time += dt; this.stepN++;
        if (!this.online) this.clock += dt;
        else { const room = this.ctx.room, net = this.ctx.net; if (room && net) this.clock = Math.max(0, (net.serverNow() - room.at) / 1000) + DAY * 0.02; }
        if (this.watching) this.watchStep(dt);
        else if (!this.dead) this.myStep(dt);
        this.creatureStep(dt);
        this.sendEdits();
        if (this.online && !this.watching && this.time - this.sentP >= 0.05) {
            this.sentP = this.time;
            const p = this.me.pos;
            this.ctx.mesh!.send(encodeP({ x: p.x, y: p.y, z: p.z, yaw: this.yaw, pitch: this.pitch, held: this.heldId(), sneak: this.sneaking(), swing: this.swinging > 0, fly: this.flying }), { reliable: false });
        }
        if (!this.online && (this.saveT += dt) > SAVE_EVERY) { this.saveT = 0; this.writeSave(); }
    }

    private heldId(): number { return this.inv.s[this.sel]?.id ?? 0; }
    private sneaking(): boolean { return !this.invOpen && !!this.engine && (this.engine.input.held('wSneak') || this.sneakT); }

    private myStep(dt: number): void {
        const inp = this.engine!.input, touch = hudStore.getState().touch, me = this.me;
        // keys that work with the backpack open too
        if (inp.pressed('wInv') || inp.pressed('wInvT')) this.setInv(!this.invOpen);
        if (this.invOpen && inp.pressed('wEsc')) this.setInv(false);
        if (inp.pressed('wView') || inp.pressed('wViewT')) { this.third = !this.third; this.engine!.sound.click(); }
        if (inp.pressed('wSneakT')) this.sneakT = !this.sneakT;
        if (inp.pressed('wFlyT') && this.creative) { this.flying = !this.flying; this.toast(this.flying ? 'Flying' : 'Walking'); }
        for (let n = 1; n <= 9; n++) if (inp.pressed('wSlot' + n)) { this.sel = n - 1; this.engine!.sound.click(); }
        if (inp.pressed('wNextT')) this.sel = (this.sel + 1) % HOTBAR;
        if (!this.creative && !this.adminFly) this.flying = false;
        const busy = this.invOpen;
        // the mouse acts once it's locked (the click that locks it doesn't count), or straight away when it can't lock
        const locked = inp.locked, mouseOk = !busy && (locked || touch || this.lockFailed);
        if (!locked && !touch && !this.lockFailed && inp.pressed('mouse0') && !busy && this.lockAsked < 0) this.lockAsked = performance.now();
        if (this.lockAsked > 0 && !locked && performance.now() - this.lockAsked > 700) this.lockFailed = true;
        if (locked) this.lockAsked = -1;
        // walking
        const mv = busy ? { x: 0, y: 0 } : inp.readMove();
        const f = dirOf(this.yaw, 0), rx = -Math.cos(this.yaw), rz = Math.sin(this.yaw);
        const sneak = this.sneaking() && !this.flying;
        const sprint = !sneak && (inp.held('wSprint') || (touch && mv.y > 0.9)) && (this.creative || this.food > 6);
        const fell = step(this.grid, me, dt, {
            wx: f.x * mv.y + rx * mv.x, wz: f.z * mv.y + rz * mv.x, jump: !busy && inp.held('jump'), sneak, sprint: sprint && mv.y > 0, fly: this.flying,
            down: this.flying && (inp.held('wSneak') || this.sneakT),
        });
        this.movementAudio.update(this.engine!.sound, this.grid, me, dt, this.flying, sneak);
        if (this.flying && me.grounded && !inp.held('jump')) this.flying = false;
        if (me.pos.y < -20) { this.place(me.pos.x, H - 2, me.pos.z); }
        if (!this.creative && !this.god) this.survive(dt, fell, sprint && Math.hypot(me.vel.x, me.vel.z) > 1);
        if (this.hurtCd > 0) this.hurtCd -= dt;
        this.useCd -= dt; this.hitCd -= dt; this.breakCd -= dt;
        if (this.swinging > 0) this.swinging -= dt;
        // what you look at
        const eye = this.eye(), d = dirOf(this.yaw, this.pitch);
        this.look = ray(this.grid, eye, d, REACH);
        const mobHit = this.mobAt(eye, d, this.look ? this.look.t : REACH);
        const dig = mouseOk && (inp.held('mouse0') || inp.held('wDigT'));
        const digPress = mouseOk && (inp.pressed('mouse0') || inp.pressed('wDigT'));
        const use = mouseOk && (inp.held('mouse2') || inp.held('wUseT'));
        const usePress = mouseOk && (inp.pressed('mouse2') || inp.pressed('wUseT'));
        if (inp.pressed('wPickBlock') && this.creative && this.look) this.creativeTake(this.look.id);
        // hitting a creature
        if (mobHit && digPress && this.hitCd <= 0) { this.attack(mobHit); this.dig = null; }
        else if (dig && this.look && !mobHit) this.digStep(dt, this.look);
        else this.dig = null;
        if (dig && !this.look && digPress) this.swing();
        if ((usePress || (use && this.useCd <= 0)) && !mobHit) this.useItem();
        wildsLive.dig = this.dig && this.look ? Math.min(1, this.dig.t / Math.max(0.001, breakTime(this.look.id, this.heldId()))) : -1;
    }

    private eye(): { x: number; y: number; z: number } {
        const p = this.me.pos; return { x: p.x, y: p.y + EYE - (this.sneaking() && !this.flying ? 0.15 : 0), z: p.z };
    }

    private swing(): void { this.swinging = 0.25; if (this.vm) this.vm.swingT = 0.25; }

    // ---------- staying alive ----------
    private survive(dt: number, fell: number, sprinting: boolean): void {
        const me = this.me;
        this.tired += dt * 0.012 + (sprinting ? dt * 0.07 : 0);
        if (this.tired >= 1) { this.tired -= 1; this.food = Math.max(0, this.food - 1); }
        if (this.food >= 14 && this.hp < 20) { this.regenT += dt; if (this.regenT > 3) { this.regenT = 0; this.hp = Math.min(20, this.hp + 1); this.tired += 0.5; } }
        else this.regenT = 0;
        if (this.food <= 0 && this.hp > 1) { this.starveT += dt; if (this.starveT > 4) { this.starveT = 0; this.hurt(1, 'Too hungry: eat something!'); } }
        if (fell > 0) { const dmg = Math.floor(fell - 3); if (dmg > 0) this.hurt(dmg, 'You fell from too high up'); }
        if (touchesPrickly(this.grid, me)) { this.pricklyT -= dt; if (this.pricklyT <= 0) { this.pricklyT = 0.6; this.hurt(1, 'A cactus got you'); } }
        // gloomy bites
        if (this.hurtCd <= 0) for (const m of this.mobs) {
            if (m.kind !== 'gloomy' || m.hp <= 0) continue;
            const b = m.body.pos, dx = b.x - me.pos.x, dz = b.z - me.pos.z;
            if (Math.hypot(dx, dz) < 0.95 && b.y < me.pos.y + PH && b.y + 1 > me.pos.y) {
                this.hurt(BITE, 'A Gloomy got you in the dark'); this.hurtCd = 1.3;
                const a = Math.atan2(-dx, -dz); me.vel.x = Math.sin(a) * 7; me.vel.z = Math.cos(a) * 7; me.vel.y = 5; me.grounded = false;
                break;
            }
        }
    }

    private hurt(n: number, why: string): void {
        if (this.dead || this.creative || this.god) return;
        this.hp = Math.max(0, this.hp - n); this.hurtCd = 0.7; this.hurtFx = 0.4;
        this.engine?.sound.tone(220, 0.15, 'square', 0.05, 140);
        if (this.hp <= 0) { this.dead = why; this.dig = null; this.engine?.sound.die(); if (this.invOpen) this.setInv(false); this.pushHud(true); }
    }

    private respawn(): void {
        if (!this.dead) return;
        this.dead = null; this.hp = 20; this.food = Math.max(this.food, 14);
        this.place(this.spawnAt.x, this.spawnAt.y, this.spawnAt.z);
        this.engine?.sound.spawn();
        if (!hudStore.getState().touch) { this.engine?.input.lockPointer(); this.lockAsked = performance.now(); }
        this.pushHud(true);
    }

    private give(id: number, n: number): void {
        const left = this.inv.add(id, n);
        if (left < n) this.engine?.sound.pop();
        if (left > 0) this.toast('Your backpack is full');
    }

    // ---------- digging, hitting, building ----------
    private digStep(dt: number, L: RayHit): void {
        const d = this.dig;
        if (!d || d.i !== L.i || d.j !== L.j || d.k !== L.k) { this.dig = { i: L.i, j: L.j, k: L.k, t: 0 }; this.swing(); return; }
        if (this.creative) {
            if (this.breakCd > 0) return;
            this.breakCd = 0.22; this.breakBlock(L); return;
        }
        const need = breakTime(L.id, this.heldId());
        if (!Number.isFinite(need)) { if (Math.floor(d.t * 3) !== Math.floor((d.t + dt) * 3)) this.toast(`${BLOCKS[L.id]?.n ?? 'That'} can't be broken`); d.t += dt; return; }
        d.t += dt;
        if (d.t >= need) this.breakBlock(L);
        else if (Math.floor((d.t - dt) * 4) !== Math.floor(d.t * 4)) { this.swing(); this.engine?.sound.layers(contact(L.id, 'dig')); }
    }

    private breakBlock(L: RayHit): void {
        const held = this.heldId(), id = L.id, b = BLOCKS[id];
        if (!b || b.hard < 0) return;
        this.setBlock(L.i, L.j, L.k, B.AIR);
        // a plant on top falls off with it
        const up = this.grid.get(L.i, L.j + 1, L.k);
        if (BLOCKS[up]?.shape === 'plant') { this.setBlock(L.i, L.j + 1, L.k, B.AIR); if (!this.creative) for (const [a, n] of dropsOf(up, held, Math.random())) this.give(a, n); }
        this.dig = null;
        this.bitsAt(L.i, L.j, L.k, id);
        this.engine?.sound.layers(contact(id, 'break'));
        if (this.creative) return;
        for (const [a, n] of dropsOf(id, held, Math.random())) this.give(a, n);
        if (toolOf(held) && b.hard > 0 && this.inv.wear(this.sel)) { this.toast('Your tool broke!'); this.engine?.sound.tone(300, 0.2, 'sawtooth', 0.05, 120); }
        this.tired += 0.03;
    }

    private attack(m: Mob): void {
        this.swing(); this.hitCd = 0.4;
        const t = toolOf(this.heldId());
        const dmg = t?.kind === 'sword' ? SWORD_DMG[t.tier]! : t ? 2 + t.tier * 0.5 : 1;
        if (t && this.inv.wear(this.sel)) this.toast('Your tool broke!');
        this.engine?.sound.tone(180, 0.08, 'square', 0.05, 90);
        this.tired += 0.05;
        if (this.isSim()) this.damageMob(m, dmg, this.me.pos.x, this.me.pos.z, this.ctx.me);
        else { this.ctx.mesh!.send({ t: 'hit', m: m.id, d: dmg, x: this.me.pos.x, z: this.me.pos.z } as Json, { to: this.ctx.simId() }); m.hurtT = 0.3; }
    }

    /** sim only: a creature takes a hit; bonked to bits, its loot goes to whoever hit it */
    private damageMob(m: Mob, dmg: number, fx: number, fz: number, by: string): void {
        hitMob(m, dmg, fx, fz);
        if (m.hp > 0) return;
        const loot = lootOf(m, Math.random());
        this.puff(m);
        this.mobs = this.mobs.filter((x) => x !== m);
        if (by === this.ctx.me) for (const [id, n] of loot) this.give(id, n);
        else this.ctx.mesh?.send({ t: 'loot', it: loot } as unknown as Json, { to: by });
    }

    private mobAt(o: { x: number; y: number; z: number }, d: { x: number; y: number; z: number }, maxD: number): Mob | null {
        let best: Mob | null = null, bt = Math.min(maxD, 3.6);
        for (const m of this.mobs) {
            const p = m.body.pos, w = m.body.w + 0.1;
            const t = rayBox(o, d, p.x - w, p.y, p.z - w, p.x + w, p.y + m.body.h + 0.1, p.z + w, bt);
            if (t >= 0 && t < bt) { bt = t; best = m; }
        }
        return best;
    }

    private useItem(): void {
        this.useCd = 0.22;
        const slot = this.inv.s[this.sel], L = this.look;
        // a workbench or kiln opens the crafting list (sneak to build against it instead)
        if (L && (L.id === B.BENCH || L.id === B.KILN) && !this.sneaking()) { this.setInv(true); return; }
        if (!slot) return;
        const it = itemOf(slot.id);
        if (it?.food) {
            if (this.creative || this.food >= 20) return;
            this.food = Math.min(20, this.food + it.food); this.inv.useOne(this.sel);
            if (this.vm) this.vm.useT = 0.2;
            this.engine?.sound.tone(500, 0.08, 'triangle', 0.05, 700); this.useCd = 0.45;
            return;
        }
        if (!L || !placeable(slot.id)) return;
        const i = L.pi, j = L.pj, k = L.pk;
        if (j < 1 || j >= H || i < 0 || k < 0 || i >= this.grid.W || k >= this.grid.W) return;
        if (!replaceable(this.grid.get(i, j, k))) return;
        const nb = BLOCKS[slot.id]!;
        if (nb.solid && !this.cellClear(i, j, k)) return;
        // plants need ground under them
        if (nb.shape === 'plant' && !BLOCKS[this.grid.get(i, j - 1, k)]?.solid) return;
        this.setBlock(i, j, k, slot.id);
        if (!this.creative) this.inv.useOne(this.sel);
        if (this.vm) this.vm.useT = 0.2;
        this.swinging = 0.15;
        this.engine?.sound.layers(contact(nb.id, 'place'));
    }

    /** nobody (me, the others, a creature) is in this cell */
    private cellClear(i: number, j: number, k: number): boolean {
        const over = (p: { x: number; y: number; z: number }, w: number, h: number) => p.x + w > i && p.x - w < i + 1 && p.z + w > k && p.z - w < k + 1 && p.y + h > j && p.y < j + 1;
        if (over(this.me.pos, PW, PH)) return false;
        for (const r of this.remotes.values()) if (r.st && over(r.st, PW, PH)) return false;
        for (const m of this.mobs) if (over(m.body.pos, m.body.w, m.body.h)) return false;
        return true;
    }

    // ---------- the backpack ----------
    private setInv(on: boolean): void {
        if (this.watching || (on && this.dead)) return;
        if (on === this.invOpen) return;
        const inp = this.engine?.input;
        this.invOpen = on; this.pick = -1;
        if (inp) {
            if (on) { inp.wantLock = false; inp.bind('wEsc', ['Escape']); this.uncapture = inp.capture(['Escape']); }
            else { inp.unbind('wEsc'); this.uncapture?.(); this.uncapture = null; if (!hudStore.getState().touch) { inp.wantLock = true; inp.lockPointer(); this.lockAsked = performance.now(); } }
        }
        this.engine?.sound.click();
        this.pushHud(true);
    }

    private clickSlot(i: number, shift: boolean): void {
        if (i < 0 || i >= SLOTS) return;
        if (shift) { this.inv.quickMove(i); this.pick = -1; }
        else if (this.pick < 0) { if (this.inv.s[i]) this.pick = i; }
        else { this.inv.move(this.pick, i); this.pick = -1; }
        this.engine?.sound.click();
        this.pushHud(true);
    }

    private stations(): { bench: boolean; kiln: boolean } {
        const p = this.me.pos, out = { bench: false, kiln: false };
        for (let j = -2; j <= 3; j++) for (let k = -4; k <= 4; k++) for (let i = -4; i <= 4; i++) {
            const id = this.grid.get(Math.floor(p.x) + i, Math.floor(p.y) + j, Math.floor(p.z) + k);
            if (id === B.BENCH) out.bench = true; else if (id === B.KILN) out.kiln = true;
        }
        return out;
    }

    private craft(id: string, all: boolean): void {
        const r = recipe(id); if (!r || this.creative) return;
        const st = this.stations();
        if ((r.at === 'bench' && !st.bench) || (r.at === 'kiln' && !st.kiln)) { this.toast(r.at === 'bench' ? 'Stand by a Workbench' : 'Stand by a Kiln'); return; }
        let n = 0;
        while (n < (all ? 64 : 1) && this.inv.craft(r)) n++;
        if (n) { this.engine?.sound.pop(); this.toast(`Made ${r.out[1] * n} ${itemName(r.out[0])}`); }
        else this.toast('Your backpack is full');
        this.pushHud(true);
    }

    private creativeTake(id: number): void {
        if (!this.creative || !itemOf(id) || !(isBlock(id) ? placeable(id) || BLOCKS[id]?.shape === 'plant' : true)) return;
        const st = itemOf(id)!.stack;
        const have = this.inv.s.findIndex((x, n) => n < HOTBAR && x?.id === id);
        if (have >= 0) this.sel = have;
        else this.inv.s[this.sel] = toolOf(id) ? { id, n: 1, u: TOOL_USES[toolOf(id)!.tier] } : { id, n: st };
        this.engine?.sound.click();
        this.pushHud(true);
    }

    // ---------- creatures ----------
    private creatureStep(dt: number): void {
        const day = this.phase() < NIGHT_AT;
        if (this.isSim() && !this.watching || (this.watching && !this.online)) {
            const players = [ ...(this.watching || this.dead ? [] : [this.me.pos]), ...[...this.remotes.values()].filter((r) => r.st).map((r) => r.st!) ];
            if (!this.creative || true) {
                const m = spawnStep(this.grid, this.mobs, players, day, dt, this.rnd, () => (this.mobN = (this.mobN + 1) % 65535));
                if (m && !(this.creative && m.kind === 'gloomy')) this.mobs.push(m);
            }
            for (const m of this.mobs) mobStep(this.grid, m, dt, players, day, this.rnd);
            for (const m of this.mobs) if (m.hp <= 0) this.puff(m);
            this.mobs = this.mobs.filter((m) => m.hp > 0 && !tooFar(m, players));
            if (this.online && this.stepN % 6 === 0) {
                this.ctx.mesh!.send(encodeM(this.mobs.map((m) => ({ id: m.id, kind: m.kind === 'gloomy' ? 1 : 0, col: m.col, hurt: m.hurtT > 0, x: m.body.pos.x, y: m.body.pos.y, z: m.body.pos.z, yaw: m.yaw, melt: m.melt, air: !m.body.grounded }))), { reliable: false });
            }
        } else for (const m of this.mobs) { m.t += dt; if (m.hurtT > 0) m.hurtT -= dt; }
    }

    private watchStep(dt: number): void {
        const inp = this.engine!.input, mv = inp.readMove(), f = dirOf(this.yaw, this.pitch), rx = -Math.cos(this.yaw), rz = Math.sin(this.yaw), sp = 18 * dt;
        const S = this.flyFree;
        S.x += (f.x * mv.y + rx * mv.x) * sp; S.y += f.y * mv.y * sp + ((inp.held('jump') ? 1 : 0) - (inp.held('wSneak') ? 1 : 0)) * sp; S.z += (f.z * mv.y + rz * mv.x) * sp;
        S.x = Math.max(-20, Math.min(this.grid.W + 20, S.x)); S.y = Math.max(2, Math.min(H + 30, S.y)); S.z = Math.max(-20, Math.min(this.grid.W + 20, S.z));
    }

    // ---------- every frame ----------
    update(dt: number, alpha: number): void {
        if (!this.engine || this.disposed) return;
        const inp = this.engine.input, touch = hudStore.getState().touch;
        if (!this.ready) { this.sky?.follow(this.camera); return; }
        if (!this.invOpen && !this.dead) {
            this.yaw += inp.look.x * YAW_K;
            this.pitch = Math.max(-1.55, Math.min(1.55, this.pitch - inp.look.y * PITCH_K));
        }
        if (inp.zoom && !this.invOpen && !this.watching) { this.sel = (this.sel + (inp.zoom > 0 ? 1 : -1) + HOTBAR) % HOTBAR; inp.zoom = 0; }
        const p = this.me.pos;
        const cx = this.watching ? this.flyFree.x : p.x, cz = this.watching ? this.flyFree.z : p.z;
        this.chunks?.flush(this.engine.quality === 'low' ? 2 : 4, cx, cz);
        this.chunks?.cull(cx, cz, this.drawDist);
        this.lightUp(dt, cx, p.y, cz);
        this.drawMe(dt);
        this.drawRemotes(dt);
        this.drawMobs(dt, alpha);
        this.drawBits(dt);
        this.cameraUpdate(dt);
        this.sky?.follow(this.camera);
        const speed = Math.hypot(this.me.vel.x, this.me.vel.z);
        if (this.vm) {
            this.vm.light = this.lightHere();
            this.vm.update(dt, this.heldId(), speed, this.me.grounded, this.camera.aspect, !this.watching && !this.dead && !this.third);
        }
        inp.wantLock = !touch && !this.watching && !this.invOpen && !this.dead;
        if (this.watching) inp.wantLock = !touch;
        if (this.hurtFx > 0) this.hurtFx = Math.max(0, this.hurtFx - dt);
        wildsLive.hurt = this.hurtFx;
        if (this.toastT > 0 && (this.toastT -= dt) <= 0) patchHud({ toast: null });
        if ((this.hudT -= dt) <= 0) { this.hudT = 0.12; this.pushHud(false); }
        // the first-time tips go away by themselves
        if (this.help && this.time > 40) { this.help = false; patchHud({ help: false }); }
    }

    /** how bright it is where you stand (for the hand) */
    private lightHere(): number {
        const p = this.me.pos, i = Math.floor(p.x), j = Math.floor(p.y + 1), k = Math.floor(p.z);
        const sky = this.grid.sky(i, j, k) ? 1 : 0.35;
        return sky * (0.25 + 0.75 * this.daylight()) + Math.min(0.6, this.lamps.filter((l) => l.visible && l.position.distanceTo(new V(p.x * BS, p.y * BS, p.z * BS)) < 30).length * 0.3);
    }

    phase(): number { return ((this.clock % DAY) + DAY) % DAY / DAY; }
    private daylight(): number {
        const ph = this.phase();
        for (let n = 0; n < SKY.length - 1; n++) { const a = SKY[n]!, b = SKY[n + 1]!; if (ph >= a[0] && ph <= b[0]) return a[3] + (b[3] - a[3]) * ((ph - a[0]) / (b[0] - a[0])); }
        return 1;
    }

    /** the sky, the sun and moon, the fog and the light, for the time of day; lanterns nearby light up */
    private lightUp(dt: number, x: number, y: number, z: number): void {
        const sky = this.sky; if (!sky) return;
        const ph = this.phase();
        let n = 0; while (n < SKY.length - 2 && ph > SKY[n + 1]![0]) n++;
        const a = SKY[n]!, b = SKY[n + 1]!, t = (ph - a[0]) / (b[0] - a[0]);
        lerpC(sky.top, a[1], b[1], t); lerpC(sky.bottom, a[2], b[2], t);
        sky.glow.set('#000000');
        const L = a[3] + (b[3] - a[3]) * t;
        // underground, the fog closes in dark
        const under = !this.watching && !this.grid.sky(Math.floor(x), Math.floor(y + 1.5), Math.floor(z)) && y < 40;
        this.fog.color.copy(sky.bottom);
        if (under) this.fog.color.lerp(new THREE.Color('#0d0f1c'), 0.75);
        const day = ph < NIGHT_AT, s = day ? ph / NIGHT_AT : (ph - NIGHT_AT) / (1 - NIGHT_AT);
        const ang = s * Math.PI, dir = new V(Math.cos(ang), Math.sin(ang), 0.35).normalize();
        sky.sun.position.copy(dir).multiplyScalar(day ? 1300 : -1300); sky.sun.lookAt(0, 0, 0); sky.sun.material.opacity = day ? 1 : 0;
        sky.moon.position.copy(dir).multiplyScalar(day ? -1300 : 1300); sky.moon.lookAt(0, 0, 0); sky.moon.material.opacity = day ? 0 : 1;
        sky.starOpacity = Math.max(0, 1 - L * 2.2);
        sky.sunDir.copy(dir);
        this.sun.color.set(day ? (L < 0.8 ? '#ffc79a' : '#fff4e0') : '#9fb4ff');
        this.sun.intensity = day ? 2.1 * L : 0.35;
        this.hemi.intensity = 0.25 + 0.95 * L;
        this.hemi.color.set(day ? '#ffffff' : '#8ea0ff'); this.hemi.groundColor.set(day ? '#5a6a50' : '#1a1f3a');
        const f = this.camera.position;
        this.sun.target.position.set(f.x, y * BS, f.z); this.sun.position.copy(this.sun.target.position).addScaledVector(dir, 300);
        // lanterns: a few real lights at the nearest ones
        if ((this.lampScanT -= dt) <= 0) {
            this.lampScanT = 0.8;
            const found: [number, number, number, number][] = [];
            const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
            for (let j = Math.max(0, Y - 10); j < Math.min(H, Y + 12); j++) for (let k = Z - 20; k <= Z + 20; k++) for (let i = X - 20; i <= X + 20; i++) {
                if (this.grid.get(i, j, k) === B.LANTERN) found.push([i, j, k, (i - X) ** 2 + (j - Y) ** 2 + (k - Z) ** 2]);
            }
            found.sort((p, q) => p[3] - q[3]);
            const want = this.engine?.quality === 'low' ? 3 : 6;
            while (this.lamps.length < want) { const l = new THREE.PointLight('#ffc070', 0, 14 * BS, 1.6); l.visible = false; this.scene.add(l); this.lamps.push(l); }
            this.lamps.forEach((l, q) => { const s2 = found[q]; l.visible = !!s2; if (s2) l.position.set((s2[0] + 0.5) * BS, (s2[1] + 0.5) * BS, (s2[2] + 0.5) * BS); });
        }
        const dark = 1 - Math.min(1, L * (under ? 0.4 : 1));
        for (const l of this.lamps) l.intensity = l.visible ? (40 + 160 * dark) * (this.engine?.quality === 'low' ? 0.8 : 1) : 0;
    }

    private drawMe(dt: number): void {
        const ch = this.myCh; if (!ch) return;
        const p = this.me.pos, b = ch.body;
        ch.hidden = !this.third || this.watching || !!this.dead;
        b.x = p.x * BS; b.y = (p.y - (this.sneaking() ? 0.1 : 0)) * BS; b.z = p.z * BS;
        b.vx = this.me.vel.x * BS; b.vy = this.me.vel.y * BS; b.vz = this.me.vel.z * BS; b.grounded = this.me.grounded || this.flying;
        ch.yaw = this.yaw; ch.snap(); ch.animate(dt, this.time, 1);
        if (!ch.hidden) {
            const held = this.heldId();
            if (held !== this.myHeldId) { this.myHeldId = held; disposeLook(this.myHeld); this.myHeld = this.handMesh(held); if (this.myHeld) ch.av.armR.add(this.myHeld); }
            const av = ch.av;
            av.headPivot.rotation.x = -this.pitch * 0.8;
            if (this.swinging > 0) { const s = 1 - this.swinging / 0.25; av.armR.rotation.set(-1.0 - Math.sin(s * Math.PI) * 1.5, 0, 0.3); }
        }
    }

    private handMesh(id: number): THREE.Group | null {
        if (!id || !this.atlasT || !this.glowT) return null;
        const m = heldMesh(id, this.atlasT, this.glowT, this.icons);
        m.scale.setScalar(isBlock(id) ? BS * 0.32 : BS * 0.42);
        m.position.set(0, -2.05, 0.35); m.rotation.set(isBlock(id) ? 0 : Math.PI / 2 + 0.25, isBlock(id) ? 0.6 : Math.PI / 2, 0);
        return m;
    }

    private drawRemotes(dt: number): void {
        const now = performance.now();
        for (const [id, r] of this.remotes) {
            if (now - r.at > 15000) { this.dropRemote(r); this.remotes.delete(id); continue; }
            const s = r.st; if (!s) continue;
            const k = 1 - Math.exp(-14 * dt);
            const ox = r.pos.x, oz = r.pos.z;
            r.pos.x += (s.x - r.pos.x) * k; r.pos.y += (s.y - r.pos.y) * k; r.pos.z += (s.z - r.pos.z) * k;
            if (r.pos.distanceTo(new V(s.x, s.y, s.z)) > 6) r.pos.set(s.x, s.y, s.z);
            const ch = r.ch, b = ch.body;
            b.x = r.pos.x * BS; b.y = (r.pos.y - (s.sneak ? 0.1 : 0)) * BS; b.z = r.pos.z * BS;
            b.vx = (r.pos.x - ox) / Math.max(dt, 1e-3) * BS; b.vz = (r.pos.z - oz) / Math.max(dt, 1e-3) * BS; b.vy = 0; b.grounded = !s.fly;
            let d = s.yaw - ch.yaw; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; ch.yaw += d * k;
            ch.snap(); ch.animate(dt, this.time, 1);
            if (s.held !== r.held) { r.held = s.held; disposeLook(r.heldObj); r.heldObj = this.handMesh(s.held); if (r.heldObj) ch.av.armR.add(r.heldObj); }
            ch.av.headPivot.rotation.x = -s.pitch * 0.8;
            if (r.swing > 0) { r.swing -= dt; const q = 1 - r.swing / 0.25; ch.av.armR.rotation.set(-1.0 - Math.sin(q * Math.PI) * 1.5, 0, 0.3); }
        }
    }

    private dropRemote(r: Remote): void { disposeLook(r.heldObj); r.heldObj = null; r.ch.dispose(); }

    private drawMobs(dt: number, alpha: number): void {
        const live = new Set<number>();
        const sim = this.isSim();
        for (const m of this.mobs) {
            live.add(m.id);
            let v = this.mobLooks.get(m.id);
            if (!v) { const L = mobLook(m); this.world.add(L.root); v = { L, prev: new V(m.body.pos.x, m.body.pos.y, m.body.pos.z), shown: new V(m.body.pos.x, m.body.pos.y, m.body.pos.z) }; this.mobLooks.set(m.id, v); }
            const k = 1 - Math.exp(-(sim ? 30 : 12) * dt);
            v.shown.x += (m.body.pos.x - v.shown.x) * k; v.shown.y += (m.body.pos.y - v.shown.y) * k; v.shown.z += (m.body.pos.z - v.shown.z) * k;
            const real = m.body.pos;
            m.body.pos = { x: v.shown.x, y: v.shown.y, z: v.shown.z };
            animMob(v.L, m, 1, v.shown);
            m.body.pos = real;
            void alpha;
        }
        for (const [id, v] of this.mobLooks) if (!live.has(id)) { disposeLook(v.L.root); this.mobLooks.delete(id); }
    }

    private puff(m: Mob): void {
        const p = m.body.pos;
        this.bitsAt(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z), m.kind === 'fluff' ? [B.WOOL_W, B.WOOL_P, B.WOOL_M, B.WOOL_S][m.col] ?? B.WOOL_W : B.GEM_BLOCK, p);
        this.engine?.sound.tone(m.kind === 'fluff' ? 660 : 160, 0.18, 'triangle', 0.06, m.kind === 'fluff' ? 990 : 90);
    }

    private bitsAt(i: number, j: number, k: number, id: number, at?: { x: number; y: number; z: number }): void {
        if (!this.bitMat || this.still) return;
        let g = this.bitGeos.get(id);
        if (!g) { g = cubeGeo(id, 0.16); this.bitGeos.set(id, g); }
        const n = this.engine?.quality === 'low' ? 5 : 10;
        for (let q = 0; q < n; q++) {
            const m = new THREE.Mesh(g, this.bitMat);
            m.position.set(at ? at.x + (Math.random() - 0.5) * 0.6 : i + 0.2 + Math.random() * 0.6, at ? at.y + 0.3 + Math.random() * 0.5 : j + 0.2 + Math.random() * 0.6, at ? at.z + (Math.random() - 0.5) * 0.6 : k + 0.2 + Math.random() * 0.6);
            this.world.add(m);
            this.bits.push({ m, v: new V((Math.random() - 0.5) * 4, 2 + Math.random() * 3, (Math.random() - 0.5) * 4), t: 0.5 + Math.random() * 0.4 });
        }
    }

    private drawBits(dt: number): void {
        for (const b of this.bits) { b.t -= dt; b.v.y -= 20 * dt; b.m.position.addScaledVector(b.v, dt); b.m.rotation.x += dt * 5; b.m.scale.setScalar(Math.max(0.1, Math.min(1, b.t * 2))); }
        this.bits = this.bits.filter((b) => { if (b.t > 0) return true; b.m.removeFromParent(); return false; });
    }

    private cameraUpdate(dt: number): void {
        const c = this.camera;
        let eye: { x: number; y: number; z: number };
        if (this.watching) eye = this.flyFree;
        else {
            eye = this.eye();
            this.bobT += (this.me.grounded ? Math.hypot(this.me.vel.x, this.me.vel.z) : 0) * dt * 1.9;
            if (!this.third && !this.still) eye = { ...eye, y: eye.y + Math.abs(Math.sin(this.bobT)) * 0.04 };
            if (this.third) {
                const d = dirOf(this.yaw, this.pitch), back = { x: -d.x, y: -d.y, z: -d.z }, r = ray(this.grid, eye, back, 4.5);
                const k = r ? Math.max(0.3, r.t - 0.3) : 4.5;
                eye = { x: eye.x + back.x * k, y: eye.y + back.y * k, z: eye.z + back.z * k };
            }
        }
        const sprinting = this.engine?.input.held('wSprint') && Math.hypot(this.me.vel.x, this.me.vel.z) > 5;
        const fov = 72 + (sprinting && !this.still ? 7 : 0);
        if (Math.abs(c.fov - fov) > 0.05) { c.fov += (fov - c.fov) * Math.min(1, dt * 8); c.updateProjectionMatrix(); }
        // under water, everything goes blue
        const wet = this.grid.get(Math.floor(eye.x), Math.floor(eye.y), Math.floor(eye.z)) === B.WATER;
        if (wet) { this.fog.color.set('#1d5fa8'); this.fog.near = 2; this.fog.far = 18 * BS; }
        else { this.fog.near = this.drawDist * BS * 0.55; this.fog.far = this.drawDist * BS; }
        const f = dirOf(this.yaw, this.pitch);
        c.position.set(eye.x * BS, eye.y * BS, eye.z * BS);
        c.up.set(0, 1, 0);
        c.lookAt(c.position.x + f.x, c.position.y + f.y, c.position.z + f.z);
        // the block you're looking at: outline and cracks
        const L = !this.watching && !this.dead && !this.invOpen ? this.look : null;
        if (this.hl) { this.hl.visible = !!L; if (L) this.hl.position.set(L.i + 0.5, L.j + 0.5, L.k + 0.5); }
        if (this.crack) {
            const p = wildsLive.dig;
            this.crack.visible = !!L && p > 0.02 && !!this.mats?.crack.map;
            if (this.crack.visible && L && this.mats?.crack.map) { this.crack.position.set(L.i + 0.5, L.j + 0.5, L.k + 0.5); this.mats.crack.map.offset.x = Math.min(7, Math.floor(p * 8)) / 8; }
        }
    }

    // ---------- the HUD ----------
    private toast(text: string): void { this.toastT = 2.6; patchHud({ toast: { text, key: ++this.toastN } }); }

    private slotView(n: number): SlotView | null {
        const x = this.inv.s[n]; if (!x) return null;
        const t = toolOf(x.id);
        return { id: x.id, n: x.n, wear: t && x.u !== undefined ? x.u / TOOL_USES[t.tier]! : null, name: itemName(x.id) };
    }

    private pushHud(all: boolean): void {
        if (!this.ready) return;
        const ph = this.phase(), hours = (6 + ph * 24) % 24;
        const p: Parameters<typeof patchHud>[0] = {
            hot: Array.from({ length: HOTBAR }, (_, n) => this.slotView(n)), sel: this.sel,
            hp: Math.ceil(this.hp), food: Math.ceil(this.food),
            clock: `Day ${Math.floor(this.clock / DAY) + 1} · ${String(Math.floor(hours)).padStart(2, '0')}:${String(Math.floor((hours % 1) * 6) * 10).padStart(2, '0')}`,
            night: ph >= NIGHT_AT, day: Math.floor(this.clock / DAY) + 1,
            inv: this.invOpen, pick: this.pick, dead: this.dead,
            look: this.look && !this.watching ? BLOCKS[this.look.id]?.n ?? null : null,
            players: this.remotes.size + 1, touch: hudStore.getState().touch,
        };
        if (this.invOpen || all) {
            p.bag = Array.from({ length: SLOTS - HOTBAR }, (_, n) => this.slotView(n + HOTBAR));
            if (this.invOpen) {
                const st = this.stations();
                p.stations = st;
                if (this.creative) p.palette = ITEMS.map((it, id) => it ? id : -1).filter((id) => id > 0 && (!isBlock(id) || placeable(id)));
                else p.recipes = RECIPES.map((r): RecipeView => ({
                    id: r.id, out: r.out[0], n: r.out[1], name: itemName(r.out[0]), at: r.at,
                    need: r.need.map(([id, n]) => ({ id, n, have: this.inv.count(id) })),
                    ok: this.inv.canCraft(r), here: r.at === 'hand' || (r.at === 'bench' ? st.bench : st.kiln),
                })).sort((a, b) => Number(b.ok && b.here) - Number(a.ok && a.here));
            }
        }
        patchHud(p);
    }

    // ---------- admin ----------
    cheats(): Cheat[] {
        if (this.watching) return [];
        return [
            { id: 'god', label: 'God mode', hint: 'Nothing hurts you', on: () => this.god, act: () => { this.god = !this.god; } },
            { id: 'fly', label: 'Fly', hint: 'Space up · Shift down', on: () => this.adminFly, act: () => { this.adminFly = !this.adminFly; this.flying = this.adminFly; } },
            { id: 'heal', label: 'Full hearts and food', act: () => { this.hp = 20; this.food = 20; } },
            { id: 'kit', label: 'Wobblite tools', act: () => { for (const k of ['pick', 'axe', 'shovel', 'sword'] as const) this.give(160 + ['pick', 'axe', 'shovel', 'sword'].indexOf(k) * 4 + 3, 1); this.give(B.LANTERN, 32); this.give(I.JAM, 8); } },
            ...(!this.online ? [{ id: 'day', label: 'Make it morning', act: () => { this.clock = Math.floor(this.clock / DAY + 1) * DAY + DAY * 0.02; } },
                { id: 'night', label: 'Make it night', act: () => { this.clock = Math.floor(this.clock / DAY) * DAY + DAY * (NIGHT_AT + 0.08); } }] : []),
        ];
    }

    private cleanup(): void {
        if (!this.engine) return;
        this.unbindKeys();
        if (this.engine.input.locked) document.exitPointerLock();
        this.engine = null;
    }

    dispose(): void {
        if (this.disposed) return;
        this.writeSave();
        const mins = Math.floor(this.time / 60); if (mins > 0 && !this.watching && this.engine) this.ctx.stats({ mins });
        this.disposed = true;
        for (const off of this.offs) off();
        this.offs = [];
        this.cleanup();
        for (const r of this.remotes.values()) this.dropRemote(r); this.remotes.clear();
        for (const v of this.mobLooks.values()) disposeLook(v.L.root); this.mobLooks.clear();
        for (const b of this.bits) b.m.removeFromParent(); this.bits = [];
        for (const g of this.bitGeos.values()) g.dispose(); this.bitGeos.clear();
        for (const l of this.lamps) { l.removeFromParent(); l.dispose(); } this.lamps = [];
        if (this.chunks) { this.chunks.dispose(); this.chunks.group.removeFromParent(); this.chunks = null; }
        if (this.hl) { this.hl.removeFromParent(); this.hl.geometry.dispose(); this.hl = null; }
        if (this.crack) { this.crack.removeFromParent(); this.crack.geometry.dispose(); this.crack = null; }
        disposeLook(this.myHeld); this.myHeld = null;
        this.myCh?.dispose(); this.myCh = null;
        this.vm?.dispose(); this.vm = null;
        this.sky?.dispose(); this.sky = null;
        if (this.mats) { for (const m of [this.mats.solid, this.mats.plant, this.mats.see, this.mats.line]) m.dispose(); this.mats.crack.map?.dispose(); this.mats.crack.dispose(); this.mats = null; }
        this.bitMat?.dispose(); this.bitMat = null;
        this.atlasT?.dispose(); this.atlasT = null;
        this.glowT?.dispose(); this.glowT = null;
        this.sun.shadow.map?.dispose();
        this.scene.onAfterRender = () => {};
        resetWildsHud();
        clearActions();
    }
}
