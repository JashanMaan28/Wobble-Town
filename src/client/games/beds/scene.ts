// One Wobble Beds match on screen: its own scene (the islands in the theme's light), the block world's chunk
// meshes, the map's backdrop (decor.ts), beds, generators and shopkeepers, everyone's character, the first-person hand, the keys, mouse and
// touch buttons, the cameras (first person, V for third person, the death orbit, flying about once you're
// out, watching), the network glue and the HUD store. The rules are in game.ts.
//
// Over the mesh: each game sends the characters it runs 20 times a second as one unreliable binary frame
// (netcode.ts); everything else is reliable JSON handled by game.ts. A watcher is sent the world as a binary
// snapshot (grid.ts) followed by a JSON one with the beds, upgrades and scores.

import * as THREE from 'three';
import { Sky, type Engine, type QualitySpec, type QualityTier, type Scene } from '../../engine';
import { hudStore } from '../../state/hud';
import type { Json } from '../../../shared/protocol';
import type { LobbyPlayer, MatchContext, RosterEntry } from '../types';
import { BLOCKS, BS, EYE, HP, INTRO, N, TEAMS, TIER_COL, TOOL_COL, AXE_COL, WALK, Y0, type Res } from './constants';
import { BedsFx } from './fx';
import { BedsGame, noCheats, noInput, type CheatFlags, type Ent, type Hooks, type MyInput, type Proj, type Row, type Seg, type Tnt } from './game';
import { applyWorld, isWorldSnap } from './grid';
import { animGen, avatarFor, bedMesh, disposeGen, disposeGroup, genLook, projMesh, shopkeeper, tntMesh, type GenLook } from './looks';
import { MID, THEMES } from './map';
import { ChunkMeshes, makeAtlases, makeCrackTex } from './mesher';
import { loadDecor, type Decor } from './decor';
import { decodeState, encodeState, isState } from './netcode';
import { dirOf, ray } from './physics';
import { buildRoster, normCfg, themeOf, type BedsCfg } from './roster';
import { ARMOR_N, AXE_N, EVENTS, HOT, PICK_N, SHOP, SWORD_N, TOOLS, UPG, has, hotbar, price, shopName, upgPrice, type Item } from './rules';
import { bedsActions, bedsLive, bedsStore, clearActions, patchHud, resetBedsHud, type ResultRow, type ShopCard, type SlotView } from './store';
import { EntView } from './view';
import { bi } from './icons';
import { svgIcon } from '../../icons/svg';
import { ViewModel } from './viewmodel';

const V = THREE.Vector3;
const RESULTS_FOR = 20;
/** a new watcher gets the world again this many seconds after arriving */
const WATCH_AGAIN = [1.5, 4, 9] as const;
/** each item's icon (a name from ./icons) */
const ICON: Partial<Record<Item | 'armor' | 'arrows', string>> = { sword: 'sword', stick: 'stick', pick: 'pick', axe: 'axe', shears: 'shears', bow: 'bow', fireball: 'fireball', tnt: 'tnt', apple: 'apple', pearl: 'pearl', armor: 'armor', arrows: 'arrows' };
const BLOCK_ICON: Record<string, string> = { planks: '#b8904f', brick: '#d6d2bb', glass: '#bfe6fa', obsidian: '#2b1b42' };
const UPG_ICON: Record<string, string> = { sharp: 'sharp', prot: 'prot', forge: 'forge', haste: 'haste', heal: 'heal', trap: 'trap' };
const RES_TONE: Record<Res, string> = { iron: 'iron', gold: 'gold', dia: 'dia', em: 'em' };
/** the old game turned 0.0022 rad per pixel; the engine's look is 0.0045 across and 0.0035 up and down */
const YAW_K = 0.0022 / 0.0045, PITCH_K = 0.0022 / 0.0035;

const MY_KEYS: Record<string, string[]> = {
    bSneak: ['ShiftLeft', 'ShiftRight'], bSprint: ['ControlLeft', 'ControlRight'], bShop: ['KeyE'], bShopAny: ['KeyB'], bView: ['KeyV'], bScores: ['Tab'],
    bSlot1: ['Digit1'], bSlot2: ['Digit2'], bSlot3: ['Digit3'], bSlot4: ['Digit4'], bSlot5: ['Digit5'], bSlot6: ['Digit6'], bSlot7: ['Digit7'], bSlot8: ['Digit8'], bSlot9: ['Digit9'],
    // the town's keys this match takes over
    emote1: [], emote2: [], emote3: [], emote4: [], emote5: [], players: [], use: [], horn: [], zoomIn: [], zoomOut: [], shiftLock: [], sprint: [], turnLeft: [], turnRight: [],
};
const WATCH_KEYS: Record<string, string[]> = {
    wNext: ['ArrowRight'], wPrev: ['ArrowLeft'], wFree: ['KeyF'], bSneak: ['ShiftLeft', 'ShiftRight'], bScores: ['Tab'],
    emote1: [], emote2: [], emote3: [], emote4: [], emote5: [], players: [], use: [], horn: [], zoomIn: [], zoomOut: [], shiftLock: [], sprint: [], turnLeft: [], turnRight: [],
};

const fmt = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
const reducedMotion = (): boolean => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };

export class BedsMatch implements Scene {
    readonly scene = new THREE.Scene();
    readonly camera = new THREE.PerspectiveCamera(75, 1, 0.3, 4000);
    readonly cfg: BedsCfg;
    game!: BedsGame;
    private engine: Engine | null = null;
    private roster: RosterEntry[];
    /** everything in block units: the world, beds, generators, effects (scaled by BS) */
    readonly world = new THREE.Group();
    private atlas: THREE.CanvasTexture | null = null;
    /** what glows in the atlas (magma, glowstone) */
    private glowTex: THREE.CanvasTexture | null = null;
    private decor: Decor | null = null;
    private mats: { solid: THREE.MeshLambertMaterial; glass: THREE.MeshLambertMaterial; crack: THREE.MeshBasicMaterial; line: THREE.LineBasicMaterial } | null = null;
    chunks: ChunkMeshes | null = null;
    fx: BedsFx | null = null;
    vm: ViewModel | null = null;
    views: EntView[] = [];
    private beds = new Map<number, THREE.Group>();
    private genLooks: GenLook[] = [];
    private npcs: import('../../engine/character').Character[] = [];
    private projMeshes = new Map<Proj, THREE.Mesh>();
    private tntMeshes = new Map<Tnt, ReturnType<typeof tntMesh>>();
    private hl: THREE.LineSegments | null = null;
    private crack: THREE.Mesh | null = null;
    private sky: Sky | null = null;
    private sun = new THREE.DirectionalLight('#ffffff', 2.5);
    private hemi = new THREE.HemisphereLight('#ffffff', '#555555', 1);
    private fog = new THREE.Fog('#bfdcf7', 260, 1100);
    private sunDir = new V(0, 1, 0);
    private offs: (() => void)[] = [];
    private restoreKeys: (() => void) | null = null;
    private uncapture: (() => void) | null = null;
    private buttons: import('../../engine/touch').TouchButton[] = [];
    private started = false;
    private disposed = false;
    private stepN = 0;
    private time = 0;
    // me
    yaw = 0; pitch = 0;
    third = false;
    sel: Item = 'sword';
    shopOpen: 'shop' | 'upg' | null = null;
    private shopCat = 'Blocks';
    private lastW = 0; private wTap = false;
    private sneakT = false;
    private shake = 0; private hurtFx = 0; private bobT = 0; private deadYaw = 0;
    private lockAsked = -1; private lockFailed = false;
    private still = reducedMotion();
    // watching (and flying about once you're out)
    follow = -1;
    private fly = new V(MID, Y0 + 22, MID - 30);
    // HUD
    private feed: { id: number; segs: Seg[]; t: number }[] = [];
    private feedN = 0;
    private centerT = 0; private centerKey = 0; private toastT = 0;
    private resultsShown = false; private resultsLeft = 0; private overT = 0; private ended = false;
    private endInfo: { w: number; rows: Row[] } | null = null;
    /** admin cheats (cheats.ts); kept here so a rematch keeps them */
    readonly cheat: CheatFlags = noCheats();

    constructor(readonly ctx: MatchContext) {
        this.cfg = normCfg(ctx.cfg);
        this.roster = ctx.roster;
        this.scene.add(this.world); this.world.scale.setScalar(BS);
        this.scene.add(this.hemi);
        this.sun.castShadow = true;
        Object.assign(this.sun.shadow.camera, { left: -80, right: 80, top: 80, bottom: -80, near: 1, far: 500 });
        this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.05;
        this.scene.add(this.sun); this.scene.add(this.sun.target);
        this.scene.fog = this.fog;
        this.scene.onAfterRender = (renderer) => { if (this.vm && !this.third) this.vm.render(renderer); };
        this.makeGame();
        if (ctx.mesh) this.offs.push(ctx.mesh.on('message', (from, d) => this.onMessage(from, d)));
        bedsActions.lockMouse = () => { this.engine?.input.lockPointer(); this.lockAsked = performance.now(); };
        bedsActions.buy = (id) => this.buy(id);
        bedsActions.upg = (k) => this.buyUpg(k);
        bedsActions.tab = (cat) => { this.shopCat = cat; this.engine?.sound.click(); };
        bedsActions.closeShop = () => this.closeShop();
        bedsActions.select = (k) => { if (this.game.me && (HOT as readonly string[]).includes(k)) { this.sel = k as Item; this.engine?.sound.click(); } };
        bedsActions.main = () => this.resultsMain();
        bedsActions.alt = () => this.resultsAlt();
        bedsActions.watchNext = () => this.watchNext(1);
    }

    get online(): boolean { return !!this.ctx.mesh; }
    get watching(): boolean { return this.ctx.watching; }

    // ---------- the match ----------
    private makeGame(): void {
        const ctx = this.ctx, mesh = ctx.mesh;
        const hooks: Hooks = {
            send: mesh && !ctx.watching ? (d, to) => mesh.send(d as Json, to ? { to } : undefined) : null,
            isSim: () => ctx.isSim(),
            simId: () => ctx.simId(),
            tone: (...a) => this.engine?.sound.tone(...a),
            noise: (...a) => this.engine?.sound.noise(...a),
            sfx: (n) => this.engine?.sound[n](),
            bits: (i, j, k, id) => this.fx?.bits(i, j, k, id),
            burst: (...a) => this.fx?.burst(...a),
            part: (...a) => this.fx?.part(...a),
            boom: (...a) => this.fx?.boom(...a),
            feed: (segs) => { this.feed.unshift({ id: ++this.feedN, segs, t: 7 }); if (this.feed.length > 6) this.feed.length = 6; },
            msg: (big, small, t, col) => this.showCenter(big, small, t, col),
            toast: (text) => this.toast(text),
            shake: (k) => { if (!this.still) this.shake = Math.max(this.shake, k); },
            hurt: () => { this.hurtFx = 0.35; },
            myDeath: () => { if (this.shopOpen) this.closeShop(); },
            ended: (w, rows) => this.onEnded(w, rows),
            now: () => performance.now(),
        };
        const theme = themeOf(this.cfg, ctx.seed);
        this.game = new BedsGame({ theme, nTeams: this.cfg.teams, diff: this.cfg.diff, roster: this.roster.map((r) => ({ id: r.id, name: r.name, bot: r.bot, team: Number(r.team ?? 0) })), me: ctx.me, watching: ctx.watching }, hooks);
        if (this.online) { this.game.selfClock = false; this.syncClock(); }
        this.game.cheat = this.cheat;
        const me = this.game.me;
        if (me) { this.yaw = me.yaw; this.pitch = 0; }
        else { this.yaw = 0; this.pitch = -0.45; const h = this.game.ents.findIndex((x) => x.human); this.follow = h >= 0 ? h : 0; }
        this.sel = 'sword';
    }

    private syncClock(): void {
        const room = this.ctx.room, net = this.ctx.net;
        if (room && net) { const t = (net.serverNow() - room.at) / 1000; if (t > -5 && t < 7200) this.game.clock = Math.max(0, t); }
    }

    private avatarOf(e: Ent) { return e.mine ? this.ctx.myAvatar : avatarFor(this.ctx.avatarOf(e.id), e.name); }

    // ---------- the Scene ----------
    enter(engine: Engine): void {
        this.engine = engine;
        const low = engine.quality === 'low';
        this.sky = new Sky(this.scene);
        this.applyLight();
        try { const a = makeAtlases(); this.atlas = a.atlas; this.glowTex = a.glow; } catch { this.atlas = this.glowTex = null; }
        const atlas = this.atlas ?? new THREE.Texture();
        this.mats = {
            solid: new THREE.MeshLambertMaterial({ map: atlas, vertexColors: true, ...(this.glowTex ? { emissive: '#ffffff', emissiveMap: this.glowTex } : {}) }),
            glass: new THREE.MeshLambertMaterial({ map: atlas, vertexColors: true, transparent: true, depthWrite: false }),
            crack: new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }),
            line: new THREE.LineBasicMaterial({ color: '#111111', transparent: true, opacity: 0.6 }),
        };
        try { this.mats.crack.map = makeCrackTex(); } catch { /* no canvas: no cracks */ }
        this.buildWorld(low);
        this.vm = new ViewModel(atlas, this.ctx.myAvatar);
        this.vm.still = this.still;
        this.bindKeys(engine);
        this.onQuality(engine.quality, engine.spec);
        resetBedsHud();
        bedsStore.setState({ open: true, watching: this.watching });
        this.offs.push(this.keyGuard());
    }

    /** the parts of the scene that belong to one match (rebuilt for a rematch) */
    private buildWorld(low: boolean): void {
        const G = this.game, atlas = this.atlas ?? new THREE.Texture(), M = this.mats!;
        this.chunks = new ChunkMeshes(G.grid, M.solid, M.glass);
        this.chunks.shadows = !!this.engine?.spec.shadows;
        this.world.add(this.chunks.group);
        this.chunks.all();
        this.decor = loadDecor(G.theme, this.world);
        this.fx = new BedsFx(this.world, G.grid);
        this.fx.low = low;
        for (const T of G.teams) { const b = bedMesh(T); this.world.add(b); this.beds.set(T.t, b); }
        this.genLooks = G.gens.map((g) => { const v = genLook(g, atlas); this.world.add(v.grp); return v; });
        for (const T of G.teams) this.npcs.push(shopkeeper(this.scene, T.shop, 'ITEM SHOP', 'shopkeep' + T.t, T), shopkeeper(this.scene, T.upg, 'TEAM UPGRADES', 'upgrader' + T.t, T));
        this.hl = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1.004, 1.004, 1.004)), M.line); this.hl.visible = false; this.world.add(this.hl);
        this.crack = new THREE.Mesh(new THREE.BoxGeometry(1.006, 1.006, 1.006), M.crack); this.crack.visible = false; this.world.add(this.crack);
        this.views = G.ents.map((e) => new EntView(e, this.avatarOf(e), this.scene, atlas, !e.mine));
    }

    private clearWorld(): void {
        for (const v of this.views) v.dispose(); this.views = [];
        for (const b of this.beds.values()) disposeGroup(b); this.beds.clear();
        for (const g of this.genLooks) disposeGen(g); this.genLooks = [];
        for (const c of this.npcs) c.dispose(); this.npcs = [];
        for (const m of this.projMeshes.values()) disposeGroup(m); this.projMeshes.clear();
        for (const t of this.tntMeshes.values()) disposeGroup(t.g); this.tntMeshes.clear();
        this.fx?.dispose(); this.fx = null;
        this.decor?.dispose(); this.decor = null;
        if (this.chunks) { this.chunks.dispose(); this.chunks.group.removeFromParent(); this.chunks = null; }
        if (this.hl) { this.hl.removeFromParent(); this.hl.geometry.dispose(); this.hl = null; }
        if (this.crack) { this.crack.removeFromParent(); this.crack.geometry.dispose(); this.crack = null; }
    }

    private applyLight(): void {
        const Lt = THEMES[this.game.theme].light, sky = this.sky; if (!sky) return;
        sky.top.set(Lt.top); sky.bottom.set(Lt.bot);
        this.fog.color.set(Lt.fog);
        const e = Lt.elev; this.sunDir.set(Math.cos(Lt.az) * Math.cos(e), Math.sin(e), Math.sin(Lt.az) * Math.cos(e)).normalize();
        this.sun.color.set(Lt.sun); this.sun.intensity = Lt.sunInt;
        this.hemi.color.set(Lt.hemiSky); this.hemi.groundColor.set(Lt.hemiGnd); this.hemi.intensity = Lt.hemi;
        sky.sun.position.copy(this.sunDir).multiplyScalar(1300); sky.sun.lookAt(0, 0, 0); sky.sun.material.opacity = 1; sky.sun.material.color.set(Lt.sun).multiplyScalar(3);
        sky.moon.material.opacity = 0; sky.starOpacity = 0;
        this.scene.background = null;
    }

    exposure(): number { return THEMES[this.game.theme].light.exposure; }
    bloom(): readonly [number, number] | null { return THEMES[this.game.theme].light.bloom; }

    onQuality(q: QualityTier, spec: QualitySpec): void {
        const Lt = THEMES[this.game.theme].light, low = q === 'low';
        const sz = spec.shadowSize;
        if (this.sun.shadow.mapSize.x !== sz) { this.sun.shadow.mapSize.set(sz, sz); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; }
        this.sun.castShadow = spec.shadows;
        this.chunks?.setShadows(spec.shadows);
        // weak devices see less far (the world past the fog isn't drawn)
        this.fog.near = low ? 140 : Lt.near; this.fog.far = low ? 560 : Lt.far;
        this.camera.far = this.fog.far + 200; this.camera.updateProjectionMatrix();
        if (this.fx) this.fx.low = low;
    }

    private bindKeys(engine: Engine): void {
        const inp = engine.input;
        this.restoreKeys = inp.pushBindings(this.watching ? WATCH_KEYS : MY_KEYS);
        inp.arrowsTurnCamera = false;
        inp.wantLock = false;
        this.offs.push(inp.onPress('forward', () => { const now = performance.now(); if (now - this.lastW < 280) this.wTap = true; this.lastW = now; }));
        const T = inp.touch;
        T.showBuiltIn('use', false); T.showBuiltIn('zoomIn', false); T.showBuiltIn('zoomOut', false);
        if (this.watching) { T.showBuiltIn('sprint', false); return; }
        const add = (action: string, ico: string, pos: { right: number; bottom: number; size?: number }, toggle = false, cls = '') => this.buttons.push(T.addButton({ action, svg: svgIcon(bi(ico)), pos, toggle, className: 'beds-tb ' + cls }));
        add('bHit', 'sword', { right: 112, bottom: 74, size: 80 }, false, 'beds-tb-hit');
        add('bUse', 'cube', { right: 24, bottom: 150, size: 64 }, false, 'beds-tb-use');
        add('bSneakT', 'sneak', { right: 200, bottom: 20, size: 54 }, true);
        add('bShopT', 'shop', { right: 200, bottom: 84, size: 54 });
        add('bNextT', 'next', { right: 112, bottom: 168, size: 48 });
        add('bViewT', 'eye', { right: 24, bottom: 230, size: 44 });
    }

    private unbindKeys(): void {
        const inp = this.engine?.input; if (!inp) return;
        this.restoreKeys?.(); this.restoreKeys = null;
        this.uncapture?.(); this.uncapture = null;
        inp.unbind('bEsc');
        for (const b of this.buttons) b.remove(); this.buttons = [];
        const T = inp.touch;
        T.showBuiltIn('jump', true); T.showBuiltIn('sprint', true); T.showBuiltIn('zoomIn', true); T.showBuiltIn('zoomOut', true);
        inp.arrowsTurnCamera = true;
        inp.wantLock = false;
    }

    /** while you play, Ctrl+key does nothing in the browser (no bookmark on Ctrl+D, no save on Ctrl+S); closing the tab asks first */
    private keyGuard(): () => void {
        const kd = (e: KeyboardEvent) => {
            const a = document.activeElement as HTMLElement | null;
            if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA')) return;
            if (!this.watching && !this.game.over && (e.ctrlKey || e.metaKey)) e.preventDefault();
        };
        const bu = (e: BeforeUnloadEvent) => { if (!this.watching && !this.game.over && this.started) { e.preventDefault(); e.returnValue = ''; } };
        const md = () => this.fullscreen();
        addEventListener('keydown', kd, true); addEventListener('beforeunload', bu);
        this.engine?.canvas.addEventListener('mousedown', md, true);
        return () => { removeEventListener('keydown', kd, true); removeEventListener('beforeunload', bu); this.engine?.canvas.removeEventListener('mousedown', md, true); };
    }

    /** fullscreen with the keyboard locked is the only way a web page gets keys like Ctrl+W (sprint + walk forward) */
    private fsMine = false;
    private fullscreen(): void {
        const me = this.roster.find((r) => r.id === this.ctx.me), pick = me?.pick as Record<string, Json> | undefined;
        const want = pick?.fs !== false && this.ctx.cfg.fs !== false;
        if (!want || this.watching || this.game.over || hudStore.getState().touch || document.fullscreenElement) return;
        const el = document.documentElement; if (!el.requestFullscreen) return;
        try {
            el.requestFullscreen({ navigationUI: 'hide' }).then(() => {
                this.fsMine = true;
                const kb = (navigator as unknown as { keyboard?: { lock?: () => Promise<void> } }).keyboard;
                kb?.lock?.().catch(() => { /* not supported */ });
            }).catch(() => { /* the browser said no */ });
        } catch { /* no fullscreen here */ }
    }
    private fullscreenOff(): void {
        try { (navigator as unknown as { keyboard?: { unlock?: () => void } }).keyboard?.unlock?.(); } catch { /* ignore */ }
        if (this.fsMine && document.fullscreenElement) document.exitFullscreen().catch(() => { /* ignore */ });
        this.fsMine = false;
    }

    exit(): void { this.cleanup(); }

    start(): void {
        this.started = true;
        if (this.watching) { this.showCenter(THEMES[this.game.theme].n.toUpperCase(), 'Catching up…', 2.2, '#ffd23f'); return; }
        if (!hudStore.getState().touch) { this.engine?.input.lockPointer(); this.lockAsked = performance.now(); }
    }

    onPeerLeft(id: string): void { this.game.playerLeft(id); }
    onSimChange(_sim: string, mine: boolean): void {
        this.game.simChanged(mine);
        // the watchers get my world (whatever the old sim sent last may not have reached them)
        if (mine) for (const id of this.ctx.net?.rooms.current?.watchers ?? []) this.watchSends.push({ id, at: this.time + 0.5 });
    }
    /** a watcher arrived: the world and the scores now, and again a little later. Their match only starts
     *  listening once its code has loaded, and what comes before that is lost; they can't ask (watchers send
     *  nothing), so the sim sends it again. A world snapshot is a few kB and a repeat is harmless. */
    private watchSends: { id: string; at: number }[] = [];
    onWatcher(id: string): void {
        if (!this.ctx.mesh || !this.ctx.isSim()) return;
        this.sendWatch(id);
        for (const s of WATCH_AGAIN) this.watchSends.push({ id, at: this.time + s });
    }
    private sendWatch(id: string): void {
        const mesh = this.ctx.mesh; if (!mesh) return;
        mesh.send(this.game.worldSnapshot(), { to: id });
        mesh.send(this.game.snapshot() as Json, { to: id });
    }
    private watchStep(): void {
        if (!this.watchSends.length) return;
        const watchers = this.ctx.net?.rooms.current?.watchers ?? [];
        this.watchSends = this.watchSends.filter((w) => {
            if (!watchers.includes(w.id)) return false;
            if (this.time < w.at) return true;
            if (this.ctx.isSim()) this.sendWatch(w.id);
            return false;
        });
    }

    private onMessage(from: string, d: Json | Uint8Array): void {
        if (this.disposed) return;
        if (d instanceof Uint8Array) {
            if (isState(d)) { const s = decodeState(d); if (s) this.game.gotStates(from, s.t, performance.now(), s.list); }
            else if (isWorldSnap(d) && this.watching && from === this.ctx.simId()) applyWorld(d, this.game.grid, this.game.base());
            return;
        }
        if (!d || typeof d !== 'object' || Array.isArray(d)) return;
        this.game.got(from, d);
    }

    // ---------- every step ----------
    fixedUpdate(dt: number): void {
        if (!this.started || !this.engine || this.disposed) return;
        const inp = this.engine.input, G = this.game;
        // alone, a menu (the pause menu) stops the game
        if (!this.online && !inp.enabled) return;
        if (this.online) this.syncClock();
        for (const v of this.views) if (v.e.local) v.beginStep();
        const my = this.watching || !G.me ? null : this.myInput(dt);
        G.step(dt, my, this.sel);
        for (const v of this.views) if (v.e.local) v.endStep();
        if (this.watching || (G.me && !G.me.alive && G.me.out)) this.flyStep(dt);
        // my characters' state, 20 times a second
        if (this.online && !this.watching && ++this.stepN % 3 === 0) {
            const list = G.ents.filter((e) => e.local && !e.gone && (e.alive || e.mine));
            if (list.length) this.ctx.mesh!.send(encodeState(performance.now(), list.map((e) => G.stateOf(e))), { reliable: false });
        }
        this.watchStep();
        // the results, and the end of the match
        if (G.over) {
            this.overT += dt;
            if (!this.resultsShown && this.overT > 1.8) this.showResults();
            if (this.resultsShown && this.resultsLeft > 0) {
                this.resultsLeft = Math.max(0, this.resultsLeft - dt);
                if (this.resultsLeft <= 0) { if (this.watching) this.ctx.leave(); else if (this.ctx.isSim()) this.endMatch(); }
            }
        }
    }

    /** my keys, mouse and touch for this step */
    private myInput(dt: number): MyInput {
        const inp = this.engine!.input, G = this.game, me = G.me!;
        const touch = hudStore.getState().touch;
        const busy = !!this.shopOpen || G.over;
        // the hotbar
        const hb = hotbar(me);
        for (let n = 1; n <= 9; n++) if (inp.pressed('bSlot' + n) && hb[n - 1]) { this.sel = hb[n - 1]!; this.engine!.sound.click(); }
        if (inp.pressed('bNextT') && hb.length) { const n = hb.indexOf(this.sel); this.sel = hb[(n + 1) % hb.length]!; this.engine!.sound.click(); }
        if (!has(me, this.sel)) this.sel = 'sword';
        if (inp.pressed('bView') || inp.pressed('bViewT')) { this.third = !this.third; this.engine!.sound.click(); }
        if (inp.pressed('bSneakT')) this.sneakT = !this.sneakT;
        // the shop: E at a shopkeeper, B anywhere on your island
        if (!G.over && me.alive) {
            if (inp.pressed('bShop')) { const n = G.nearNpc(me); if (n) this.openShop(n); }
            if (inp.pressed('bShopAny') || inp.pressed('bShopT')) {
                const n = G.nearNpc(me);
                if (n) this.openShop(n); else if (G.onOwnIsland(me)) this.openShop('shop'); else this.toast('Shop at your island · or find the shopkeeper');
            }
        }
        if (this.shopOpen && inp.pressed('bEsc')) this.closeShop();
        // the mouse acts once it's locked (the click that locks it doesn't count), or straight away if it can't lock
        const locked = inp.locked, mouseOk = locked || touch || this.lockFailed;
        if (!locked && !touch && !this.lockFailed && inp.pressed('mouse0') && !busy) {
            if (this.lockAsked < 0) this.lockAsked = performance.now();
        }
        if (this.lockAsked > 0 && !locked && performance.now() - this.lockAsked > 600) this.lockFailed = true;
        if (locked) { this.lockAsked = -1; }
        const mv = busy ? { x: 0, y: 0 } : inp.readMove();
        const sprintKey = inp.held('bSprint') || inp.held('sprint') || this.wTap || (touch && mv.y > 0.85);
        this.wTap = false;
        const out: MyInput = {
            ...noInput(), mx: mv.x, my: mv.y, jump: !busy && inp.held('jump'), sneak: inp.held('bSneak') || this.sneakT, sprintKey,
            lmb: mouseOk && (inp.held('mouse0') || inp.held('bHit')), lclick: mouseOk && (inp.pressed('mouse0') || inp.pressed('bHit')),
            rmb: mouseOk && (inp.held('mouse2') || inp.held('bUse')), rclick: mouseOk && (inp.pressed('mouse2') || inp.pressed('bUse')),
            busy, yaw: this.yaw, pitch: this.pitch,
        };
        void dt;
        return out;
    }

    /** flying about: once you're out, and watching with the free camera */
    private flyStep(dt: number): void {
        const inp = this.engine!.input;
        if (this.watching && this.follow >= 0) {
            const mv = inp.readMove();
            if (mv.x || mv.y || inp.held('jump')) this.follow = -1; else return;
        }
        const mv = inp.readMove(), f = dirOf(this.yaw, this.pitch), rx = -Math.cos(this.yaw), rz = Math.sin(this.yaw), sp = 14 * dt;
        const S = this.fly;
        S.x += (f.x * mv.y + rx * mv.x) * sp; S.y += f.y * mv.y * sp + ((inp.held('jump') ? 1 : 0) - (inp.held('bSneak') ? 1 : 0)) * sp; S.z += (f.z * mv.y + rz * mv.x) * sp;
        S.x = Math.max(-10, Math.min(N + 10, S.x)); S.y = Math.max(5, Math.min(80, S.y)); S.z = Math.max(-10, Math.min(N + 10, S.z));
    }

    // ---------- every frame ----------
    update(dt: number, alpha: number): void {
        if (!this.engine || this.disposed) return;
        this.time += dt;
        const G = this.game, inp = this.engine.input, touch = hudStore.getState().touch;
        // turning: the mouse, the touch drag
        if (!this.shopOpen && !this.resultsShown) {
            this.yaw += inp.look.x * YAW_K;
            this.pitch = Math.max(-1.55, Math.min(1.55, this.pitch - inp.look.y * PITCH_K));
        }
        // the wheel picks an item
        if (inp.zoom && G.me && !this.shopOpen) { const hb = hotbar(G.me), n = hb.indexOf(this.sel); if (hb.length) this.sel = hb[(n + (inp.zoom > 0 ? 1 : -1) + hb.length) % hb.length]!; }
        if (this.watching) this.watchKeys();
        G.remoteStep(performance.now());
        const me = G.me;
        for (const v of this.views) { v.hide = !!me && v.e === me && !this.third; v.draw(dt, this.time, alpha); }
        for (const c of this.npcs) { c.body.vx = c.body.vz = 0; c.body.grounded = true; c.animate(dt, this.time, 1); }
        for (let n = 0; n < G.gens.length; n++) animGen(G.gens[n]!, this.genLooks[n]!, this.time);
        if (!this.still) this.decor?.update(this.time);
        this.syncBeds(); this.syncFlying(dt);
        this.chunks?.flush(G.state === 'intro' ? Infinity : 8);
        this.fx?.step(dt);
        this.cameraUpdate(dt, alpha);
        this.sky?.follow(this.camera);
        const f = this.camera.position;
        G.listener = { x: f.x / BS, y: f.y / BS, z: f.z / BS };
        this.sun.target.position.set(f.x, Y0 * BS, f.z); this.sun.position.copy(this.sun.target.position).addScaledVector(this.sunDir, 200);
        this.vm?.update(dt, me, this.camera.aspect, !!me && me.alive && !this.third && !G.over);
        inp.wantLock = !touch && !G.over && !this.shopOpen && !this.resultsShown && (!!me || this.watching);
        this.publish(dt);
    }

    private syncBeds(): void {
        for (const T of this.game.teams) { const b = this.beds.get(T.t); if (b && !T.bedAlive) { disposeGroup(b); this.beds.delete(T.t); } }
    }

    private syncFlying(_dt: number): void {
        const G = this.game;
        for (const [P, m] of this.projMeshes) if (!G.projs.includes(P)) { disposeGroup(m); this.projMeshes.delete(P); }
        for (const P of G.projs) {
            let m = this.projMeshes.get(P);
            if (!m) { m = projMesh(P); this.world.add(m); this.projMeshes.set(P, m); }
            m.position.copy(P.p);
            if (P.kind === 'arrow' && P.stuck < 0 && P.v.lengthSq() > 0.01) m.lookAt((P.p.x + P.v.x) * BS, (P.p.y + P.v.y) * BS, (P.p.z + P.v.z) * BS);
        }
        for (const [T, m] of this.tntMeshes) if (!G.tnts.includes(T)) { disposeGroup(m.g); this.tntMeshes.delete(T); }
        for (const T of G.tnts) {
            let m = this.tntMeshes.get(T);
            if (!m) { m = tntMesh(); m.g.position.set(T.x, T.y, T.z); this.world.add(m.g); this.tntMeshes.set(T, m); }
            const fl = Math.sin(T.t * (T.t < 1 ? 30 : 12)) > 0;
            m.body.emissive.set(fl ? '#ffffff' : '#000000'); m.body.emissiveIntensity = fl ? 0.6 : 0;
            m.g.scale.setScalar(T.t < 0.4 ? 1 + (0.4 - T.t) * 0.4 : 1);
        }
    }

    private cameraUpdate(dt: number, alpha: number): void {
        const G = this.game, e = G.me, c = this.camera;
        this.shake = Math.max(0, this.shake - dt * 1.8);
        const sh = this.shake * this.shake, jx = (Math.random() - 0.5) * sh * 0.5, jy = (Math.random() - 0.5) * sh * 0.5;
        let yaw = this.yaw + jx * 0.05, pitch = this.pitch + jy * 0.05;
        // a little wider while you sprint
        const fov = 75 + (!this.still && e && e.alive && G.sprinting && Math.hypot(e.vel.x, e.vel.z) > WALK + 0.3 ? 8 : 0);
        if (Math.abs(c.fov - fov) > 0.05) { c.fov += (fov - c.fov) * Math.min(1, dt * 8); c.updateProjectionMatrix(); }
        const eyeOf = (x: Ent): THREE.Vector3 => {
            const v = this.views[x.i]!, p = v.ch.av.root.position;
            return new V(p.x / BS, p.y / BS + EYE - (x.sneak ? 0.18 : 0) + (x.sneak ? 0.12 : 0), p.z / BS);
        };
        const back = (from: THREE.Vector3, dist: number): THREE.Vector3 => {
            const d = dirOf(yaw, pitch), b = { x: -d.x, y: -d.y, z: -d.z }, r = ray(G.grid, from, b, dist);
            const k = r.hit ? Math.max(0.3, r.t - 0.3) : dist;
            return new V(from.x + b.x * k, from.y + b.y * k, from.z + b.z * k);
        };
        let eye: THREE.Vector3;
        const fol = this.watching && this.follow >= 0 ? G.ents[this.follow] ?? null : null;
        if (fol && fol.alive) { eye = back(eyeOf(fol), 4.6); this.fly.copy(eye); }
        else if (fol) eye = this.fly.clone();
        else if (this.watching) eye = this.fly.clone();
        else if (e && e.alive) {
            eye = eyeOf(e);
            void alpha;
            if (this.third) eye = back(eye, 4.2);
            this.bobT += (e.grounded ? Math.hypot(e.vel.x, e.vel.z) : 0) * dt * 1.9;
            if (!this.third && !this.still) eye.y += Math.abs(Math.sin(this.bobT)) * 0.045;
        } else if (e && e.out && G.spec) {
            if (!this.flyInit) { this.flyInit = true; this.fly.set(G.spec.x, G.spec.y, G.spec.z); }
            eye = this.fly.clone();
        } else {
            // waiting to respawn: float over where you fell
            const d = G.deathPos ?? { x: MID, y: Y0, z: MID };
            this.deadYaw += dt * 0.3;
            eye = new V(d.x + Math.sin(this.deadYaw) * 9, Math.max(d.y, Y0) + 7, d.z + Math.cos(this.deadYaw) * 9);
            const to = new V(d.x - eye.x, Math.max(d.y, Y0) - eye.y, d.z - eye.z).normalize();
            yaw = Math.atan2(to.x, to.z); pitch = Math.asin(Math.max(-1, Math.min(1, to.y)));
            this.yaw = yaw; this.pitch = pitch;
        }
        const f = dirOf(yaw, pitch);
        c.position.set(eye.x * BS, eye.y * BS, eye.z * BS);
        c.up.set(0, 1, 0);
        c.lookAt(c.position.x + f.x, c.position.y + f.y, c.position.z + f.z);
        // the block you're looking at: outline and cracks
        const L = e && e.alive ? G.look : null, r = L && !L.ent ? L.block : null;
        if (this.hl && this.crack) {
            if (r && !G.over) { const h = BLOCKS[r.id]?.h ?? 1; this.hl.visible = true; this.hl.position.set(r.i + 0.5, r.j + h / 2, r.k + 0.5); this.hl.scale.set(1, h, 1); } else this.hl.visible = false;
            const map = (this.crack.material as THREE.MeshBasicMaterial).map;
            if (r && e && e.mineC === r.c && e.mineT > 0 && map) { this.crack.visible = true; this.crack.position.copy(this.hl.position); this.crack.scale.copy(this.hl.scale); map.offset.x = Math.min(7, Math.floor(e.mineT / e.mineNeed * 8)) / 8; } else this.crack.visible = false;
            bedsLive.mine = r && e && e.mineC === r.c && e.mineT > 0 ? Math.min(1, e.mineT / e.mineNeed) : -1;
        }
    }
    private flyInit = false;

    // ---------- watching ----------
    private watchKeys(): void {
        const inp = this.engine!.input;
        if (this.game.over) return;
        if (inp.pressed('wNext') || inp.pressed('bNextT') || (inp.locked && inp.pressed('mouse0'))) this.watchNext(1);
        if (inp.pressed('wPrev')) this.watchNext(-1);
        if (inp.pressed('wFree') || (inp.locked && inp.pressed('mouse2'))) { this.follow = -1; this.engine!.sound.click(); }
    }

    watchNext(dir: number): void {
        const L = this.game.ents.filter((x) => !x.gone && !x.out); if (!L.length) return;
        const k = L.findIndex((x) => x.i === this.follow);
        this.follow = L[(k + dir + L.length) % L.length]!.i;
        this.engine?.sound.click();
    }

    // ---------- the shop ----------
    openShop(kind: 'shop' | 'upg'): void {
        const me = this.game.me; if (!me || !me.alive || this.game.over) return;
        this.shopOpen = kind;
        const inp = this.engine?.input;
        if (inp) { inp.wantLock = false; if (inp.locked) document.exitPointerLock(); this.uncapture?.(); this.uncapture = inp.capture(['Escape']); inp.bind('bEsc', ['Escape']); }
        this.engine?.sound.pop();
    }

    closeShop(): void {
        if (!this.shopOpen) return;
        this.shopOpen = null;
        const inp = this.engine?.input;
        this.uncapture?.(); this.uncapture = null; inp?.unbind('bEsc');
        if (inp && !hudStore.getState().touch && !this.game.over) { inp.lockPointer(); this.lockAsked = performance.now(); }
    }

    buy(id: string): void {
        const me = this.game.me; if (!me) return;
        const err = this.game.buyItem(me, id);
        if (err) { this.toast(err); this.engine?.sound.tone(220, 0.08, 'square', 0.04); return; }
        this.engine?.sound.pop();
        const it = SHOP.flatMap((c) => c.items).find((x) => x.id === id);
        if (it && (it.k === 'sword' || it.tool)) this.sel = it.k as Item;
    }

    buyUpg(k: string): void {
        const me = this.game.me; if (!me) return;
        const err = this.game.buyUpgrade(me, k);
        if (err) { this.toast(err); this.engine?.sound.tone(220, 0.08, 'square', 0.04); } else this.engine?.sound.pop();
    }

    // ---------- the end ----------
    private onEnded(w: number, rows: Row[]): void {
        this.endInfo = { w, rows };
        if (this.shopOpen) this.closeShop();
        const me = this.game.me;
        if (this.watching || !me) this.showCenter(w >= 0 ? `${TEAMS[w]!.n.toUpperCase()} WINS` : 'DRAW', '', 2, w >= 0 ? TEAMS[w]!.col : '#ffffff');
        else if (w === me.team) this.showCenter('VICTORY!', `Team ${TEAMS[w]!.n} wins`, 2, '#ffd23f');
        else this.showCenter('GAME OVER', w >= 0 ? `Team ${TEAMS[w]!.n} wins` : 'Time ran out with no clear winner', 2, '#ff6b6b');
    }

    private showResults(): void {
        this.resultsShown = true;
        const G = this.game, me = G.me, info = this.endInfo ?? { w: G.winner, rows: G.rows() }, W = info.w;
        this.resultsLeft = this.online || this.watching ? RESULTS_FOR : 0;
        const inp = this.engine?.input; if (inp?.locked) document.exitPointerLock();
        this.fullscreenOff();
        const won = W >= 0 && !!me && me.team === W;
        const rows: ResultRow[] = info.rows.slice().sort((a, b) => (a.t - b.t) || (b.f + b.k - a.f - a.k)).map((r) => ({ i: r.i, name: r.name, col: TEAMS[r.t]?.col ?? '#fff', k: r.k, f: r.f, b: r.b, d: r.d, me: !!me && r.i === me.i, win: r.t === W }));
        const title = this.watching || !me ? (W >= 0 ? `${TEAMS[W]!.n.toUpperCase()} WINS` : 'DRAW') : won ? 'VICTORY' : W >= 0 ? 'GAME OVER' : 'DRAW';
        const sub: Seg[] = W >= 0 ? [{ t: 'Team ' + TEAMS[W]!.n, c: TEAMS[W]!.col, b: true }, { t: ' wins!' }] : [{ t: 'Time ran out with no clear winner' }];
        const sim = this.ctx.isSim();
        const main = this.watching ? 'Back to town' : this.online ? (sim ? 'Back to lobby' : 'Leave') : 'Play again';
        patchHud({ results: { title, tone: won ? 'sun' : W >= 0 && me ? 'berry' : 'plain', sub, rows, main, alt: this.online ? null : 'Back to town', left: this.online || this.watching ? this.resultsLeft : null } });
        if (inp) { this.uncapture?.(); this.uncapture = inp.capture(['Escape', 'Enter']); inp.bind('bEsc', ['Escape']); inp.bind('bEnter', ['Enter']); }
        const snd = this.engine?.sound;
        if (!me) return;
        if (won) { snd?.win(); this.ctx.stats({ wins: 1, w_beds: 1 }); } else snd?.door();
        if (me.kills + me.finals) this.ctx.stats({ kills: me.kills + me.finals });
        if (me.beds) this.ctx.stats({ beds: me.beds });
    }

    private endMatch(): void {
        if (this.ended) return;
        this.ended = true;
        this.ctx.end({ w: this.game.winner });
    }

    private resultsMain(): void {
        if (!this.resultsShown) return;
        if (this.watching) { this.ctx.leave(); return; }
        if (!this.online) { this.rematch(); return; }
        if (this.ctx.isSim()) this.endMatch(); else this.ctx.leave();
    }

    private resultsAlt(): void { if (this.resultsShown) this.ctx.end(); }

    /** alone: the same settings again, with new bots */
    rematch(): void {
        const mins = Math.floor(this.time / 60); if (mins > 0 && this.game.me) this.ctx.stats({ mins });
        const players: LobbyPlayer[] = [{ id: this.ctx.me, name: this.ctx.myAvatar.name, pick: {}, party: null, av: this.ctx.myAvatar }];
        this.roster = buildRoster({ cfg: this.ctx.cfg, players, seed: (Math.random() * 0x7fffffff) | 0 });
        this.clearWorld();
        this.makeGame();
        this.buildWorld(this.engine?.quality === 'low');
        this.applyLight();
        this.resultsShown = false; this.ended = false; this.overT = 0; this.time = 0; this.endInfo = null; this.feed = []; this.third = false; this.flyInit = false;
        this.uncapture?.(); this.uncapture = null; this.engine?.input.unbind('bEsc'); this.engine?.input.unbind('bEnter');
        resetBedsHud(); bedsStore.setState({ open: true, watching: this.watching });
        if (!hudStore.getState().touch) { this.engine?.input.lockPointer(); this.lockAsked = performance.now(); }
    }

    // ---------- the HUD ----------
    showCenter(big: string, small: string, t: number, col: string): void { this.centerT = t; patchHud({ center: { big, small, col, key: ++this.centerKey } }); }
    toast(text: string): void { this.toastT = 1.6; patchHud({ toast: { text, key: ++this.centerKey } }); }

    private slot(e: Ent, k: Item, n: number): SlotView {
        let icon = '', block: string | null = null, count = '';
        if (k === 'wool') block = TEAMS[e.team]!.col;
        else if (BLOCK_ICON[k]) block = BLOCK_ICON[k]!;
        else icon = ICON[k] ?? '?';
        if (!TOOLS.includes(k)) count = String(e.inv[k]);
        if (k === 'bow') count = String(e.inv.arrows);
        const tier = k === 'sword' ? TIER_COL[e.inv.sword]! : k === 'pick' ? TOOL_COL[e.inv.pick]! : k === 'axe' ? AXE_COL[e.inv.axe]! : null;
        const name = k === 'sword' ? SWORD_N[e.inv.sword]! : k === 'pick' ? PICK_N[e.inv.pick]! : k === 'axe' ? AXE_N[e.inv.axe]! : k === 'wool' ? 'Wool' : SHOP.flatMap((c) => c.items).find((x) => x.k === k)?.n ?? k;
        return { k, key: n <= 9 ? String(n) : '', icon, block, count, tier, on: k === this.sel, name };
    }

    private shopView(e: Ent) {
        const kind = this.shopOpen!, T = this.game.teams[e.team]!;
        const res = { iron: e.res.iron, gold: e.res.gold, dia: e.res.dia, em: e.res.em };
        if (kind === 'upg') {
            const cards: ShopCard[] = UPG.map((u) => {
                const p = upgPrice(T.up, u), l = T.up[u.k];
                return { id: 'u:' + u.k, name: u.n + (u.max > 1 ? ' ' + Math.min(u.max, l + 1) : ''), desc: u.d, icon: UPG_ICON[u.k] ?? 'up', block: null, price: p === null ? null : { n: p, r: 'dia' }, owned: p === null ? (u.k === 'trap' ? 'Set' : 'Maxed') : null, poor: p !== null && e.res.dia < p, pips: u.max > 1 ? '●'.repeat(l) + '○'.repeat(u.max - l) : null };
            });
            return { kind, title: 'TEAM UPGRADES', cats: [], cards, res };
        }
        const cat = SHOP.find((c) => c.cat === this.shopCat) ?? SHOP[0]!;
        const cards: ShopCard[] = cat.items.map((it) => {
            const p = price(e, it), k = it.k;
            const block = k === 'wool' ? TEAMS[e.team]!.col : BLOCK_ICON[k] ?? null;
            return { id: it.id, name: shopName(e, it) + ((it.give ?? 0) > 1 ? ` ×${it.give}` : ''), desc: it.d, icon: block ? '' : ICON[k as Item] ?? 'shop', block, price: p ? { n: p[1], r: RES_TONE[p[0]] } : null, owned: p ? null : 'Owned', poor: !!p && e.res[p[0]] < p[1], pips: null };
        });
        return { kind, title: 'ITEM SHOP', cats: SHOP.map((c) => ({ cat: c.cat, icon: c.icon, on: c === cat })), cards, res };
    }

    private publish(dt: number): void {
        const G = this.game, me = G.me, inp = this.engine!.input, touch = hudStore.getState().touch;
        if (this.centerT > 0) { this.centerT -= dt; if (this.centerT <= 0) patchHud({ center: null }); }
        if (this.toastT > 0) { this.toastT -= dt; if (this.toastT <= 0) patchHud({ toast: null }); }
        for (const f of this.feed) f.t -= dt;
        this.feed = this.feed.filter((f) => f.t > 0);
        const nx = EVENTS[G.evI];
        const fol = this.watching && this.follow >= 0 ? G.ents[this.follow] ?? null : null, who = me ?? fol;
        const hp = who && who.alive ? { hp: Math.max(0, Math.ceil(who.hp)), max: HP, abs: Math.ceil(who.abs || 0), armor: ARMOR_N[who.armor]! + ` · −${G.armorPct(who)}%`, sprint: !!me && G.sprinting && me.alive } : null;
        let dead: { title: string; sub: Seg[]; tone: 'berry' | 'sun' | 'sky' } | null = null;
        if (this.watching && !G.over) {
            const w = fol;
            dead = { title: 'WATCHING', tone: 'sky', sub: w ? [{ t: w.name, c: TEAMS[w.team]!.col, b: true }, { t: w.alive ? '' : w.out ? ' (out)' : ' (respawning)' }, { t: touch ? ' · tap the next button for the next player' : ' · click / → next player · right click / F free camera · WASD fly' }] : [{ t: 'Free camera' }, { t: touch ? ' · tap the next button to follow someone' : ' · click / → follow a player · WASD fly · Space/Shift up and down' }] };
        } else if (me && !me.alive && !G.over) {
            dead = me.out ? { title: 'ELIMINATED', tone: 'berry', sub: [{ t: 'Spectating · WASD fly · Space/Shift up and down' }] } : { title: 'YOU DIED!', tone: 'berry', sub: [{ t: `Back in ${Math.max(1, Math.ceil(me.respawnT))}…` }] };
        }
        const near = G.nearNpc(me);
        const hint: Seg[] = near ? [touch ? { t: '', i: 'shop' } : { t: 'E', k: true }, { t: near === 'shop' ? 'Item Shop' : 'Team Upgrades', b: true }] : (me && me.alive && me.held === 'bow' ? [{ t: touch ? 'Hold the block button to draw' : 'Hold right click to draw' }, { t: ` · ${me.inv.arrows} arrows` }] : []);
        const intro = G.state === 'intro' ? { n: Math.max(1, Math.ceil(INTRO - G.clock)), sub: `${THEMES[G.theme].n} · ${G.teams.length} teams · get ready` } : null;
        patchHud({
            touch, watching: this.watching,
            clock: fmt(G.time),
            next: nx ? [{ t: nx.n + ' in ' }, { t: fmt(nx.t - G.time), b: true }] : [],
            teams: G.teams.map((T) => ({ t: T.t, n: T.n, col: T.col, bed: T.bedAlive, elim: T.elim, alive: G.standing(T.t), left: G.left(T.t), mine: !!me && me.team === T.t })),
            feed: this.feed.map((f) => ({ id: f.id, segs: f.segs })),
            intro, hint, hp,
            hot: me && !this.watching ? hotbar(me).map((k, n) => this.slot(me, k, n + 1)) : [],
            res: me ? { iron: me.res.iron, gold: me.res.gold, dia: me.res.dia, em: me.res.em } : null,
            dead,
            click: !this.watching && !touch && !inp.locked && !this.lockFailed && !G.over && !this.shopOpen && !this.resultsShown && this.started,
            cross: !!me && me.alive && !G.over && !this.shopOpen,
            crossFoe: !!me && !!G.look?.ent && G.enemy(me, G.look.ent),
            shop: me && this.shopOpen ? this.shopView(me) : null,
            table: inp.held('bScores') && !this.resultsShown ? G.rows().slice().sort((a, b) => (a.t - b.t) || (b.f + b.k - a.f - a.k)).map((r) => ({ i: r.i, name: r.name, col: TEAMS[r.t]!.col, k: r.k, f: r.f, b: r.b, d: r.d, me: !!me && r.i === me.i, win: false })) : null,
        });
        const st = bedsStore.getState();
        if (st.results && st.results.left !== null && Math.ceil(this.resultsLeft) !== st.results.left) patchHud({ results: { ...st.results, left: Math.ceil(this.resultsLeft) } });
        if (this.resultsShown) { if (inp.pressed('bEnter')) this.resultsMain(); else if (inp.pressed('bEsc')) { if (this.online || this.watching) this.ctx.leave(); else this.resultsAlt(); } }
        bedsLive.hurt = this.hurtFx; this.hurtFx = Math.max(0, this.hurtFx - dt);
    }

    // ---------- done ----------
    private cleanup(): void {
        if (!this.engine) return;
        this.unbindKeys();
        if (this.engine.input.locked) document.exitPointerLock();
        this.fullscreenOff();
        this.engine = null;
    }

    dispose(): void {
        if (this.disposed) return;
        const mins = Math.floor(this.time / 60); if (mins > 0 && this.game.me && this.engine) this.ctx.stats({ mins });
        this.disposed = true;
        for (const off of this.offs) off();
        this.offs = [];
        this.cleanup();
        this.clearWorld();
        this.vm?.dispose(); this.vm = null;
        this.sky?.dispose(); this.sky = null;
        if (this.mats) { this.mats.solid.dispose(); this.mats.glass.dispose(); this.mats.crack.map?.dispose(); this.mats.crack.dispose(); this.mats.line.dispose(); this.mats = null; }
        this.atlas?.dispose(); this.atlas = null;
        this.glowTex?.dispose(); this.glowTex = null;
        this.sun.shadow.map?.dispose();
        this.scene.onAfterRender = () => {};
        resetBedsHud();
        clearActions();
        Object.assign(this.cheat, noCheats());
    }
}
