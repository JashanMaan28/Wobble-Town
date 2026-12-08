// One Wobble Strike match on screen: its own scene (the map, sky and sun as in the old game), the first-person
// camera and your gun, the keys, mouse and touch buttons, other people's fighters over the mesh, the watcher's
// cameras, and the HUD store. The rules are in sim.ts; this file connects them to the engine.
//
// Online, every game sends the fighters it runs about 20 times a second, unreliable, as one binary frame
// (netcode.ts); events (shots, hits, kills, abilities, the rounds and the Core) go reliable as JSON.

import * as THREE from 'three';
import { Sky, type AvatarConfig, type Engine, type QualitySpec, type QualityTier, type Scene } from '../../engine';
import { clamp, lerp } from '../../engine/math';
import { MaterialLib } from '../../engine/materials';
import { makeTownTextures, signTex } from '../../engine/textures';
import { World } from '../../engine/world';
import type { TouchButton } from '../../engine/touch';
import { seededRng } from '../../engine/math';
import type { Json } from '../../../shared/protocol';
import { hudStore } from '../../state/hud';
import { svgIcon } from '../../icons';
import { GUN_ICON, SI } from './icons';
import type { LobbyPlayer, MatchContext, RosterEntry } from '../types';
import { abilityReady } from './abilities';
import { AGENT_INFO, MAP_INFO, MODES } from './info';
import { buildMap, type Barrier, type MapKit } from './mapbuild';
import { BOUNDS } from './maps';
import { drawMinimap } from './minimap';
import type { Fighter, Seg, V3 } from './model';
import { decodeState, encodeState } from './netcode';
import { agentOf, buildRoster, curWid, mapOf, normCfg, type StrikeCfg } from './rules';
import { noCheats, Strike, TEAM_COL, TEAM_NAME, type PlayerInput } from './sim';
import { strikeSound } from './sound';
import { patchHud, resetStrikeHud, strikeActions, strikeLive, strikeStore, type AbilView, type BuyItem, type BuyView, type FeedLine, type Group, type HSeg, type Port, type Row, type StrikeHud } from './store';
import { canSee, chestOf, isEnemy } from './trace';
import { FighterView } from './view';
import { ViewModel } from './viewmodel';
import { StrikeFx } from './fx';
import { AB_KEYS, AGENTS, GUN_CLS, SHIELDS, SLOTS, WEAPONS, gunLine, type AbKey } from './weapons';

const V = THREE.Vector3;
/** the old arena's light: the town at two in the afternoon */
const LIGHT = { top: '#4a9fe6', bottom: '#d4efff', sun: '#fff3dc', sunInt: 2.6, hemiSky: '#e3f2ff', hemiGnd: '#6b7a5a', hemi: 0.9, bloom: [0.22, 1.25] as const };
const SUN_DIR = new V(-0.4, 0.866, 0.45).normalize();
const RESULTS_FOR = 20;

const MY_KEYS: Record<string, string[]> = {
    sCrouch: ['KeyZ'], sWalk: ['ShiftLeft', 'ShiftRight'], sReload: ['KeyR'], sBuy: ['KeyB'], sUse: ['KeyF'], sScores: ['Tab'],
    sSlot1: ['Digit1'], sSlot2: ['Digit2'], sSlot3: ['Digit3'], sAbC: ['KeyC'], sAbQ: ['KeyQ'], sAbE: ['KeyE'], sAbX: ['KeyX'],
    // the town's keys this match takes over
    emote1: [], emote2: [], emote3: [], emote4: [], emote5: [], players: [], use: [], horn: [], zoomIn: [], zoomOut: [], shiftLock: [], sprint: [],
};
const WATCH_KEYS: Record<string, string[]> = {
    wNext: ['ArrowRight'], wPrev: ['ArrowLeft'], wView: ['KeyV'], wFree: ['KeyF'], wOver: ['KeyO'], wDown: ['KeyC', 'ControlLeft'], wFast: ['ShiftLeft', 'ShiftRight'], sScores: ['Tab'],
    wN1: ['Digit1'], wN2: ['Digit2'], wN3: ['Digit3'], wN4: ['Digit4'], wN5: ['Digit5'], wN6: ['Digit6'], wN7: ['Digit7'], wN8: ['Digit8'], wN9: ['Digit9'],
    emote1: [], emote2: [], emote3: [], emote4: [], emote5: [], players: [], use: [], horn: [], zoomIn: [], zoomOut: [], shiftLock: [], sprint: [], turnLeft: [], turnRight: [],
};

type WatchMode = 'fp' | 'tp' | 'free';

export class StrikeMatch implements Scene {
    readonly scene = new THREE.Scene();
    readonly camera = new THREE.PerspectiveCamera(70, 1, 0.1, 3000);
    sim!: Strike;
    /** the admin powers switched on; every new sim (a rematch) gets the same ones */
    readonly cheat = noCheats();
    readonly cfg: StrikeCfg;
    private engine: Engine | null = null;
    private world: World | null = null;
    private barriers: Barrier[] = [];
    private mapGroup = new THREE.Group();
    private lib = new MaterialLib();
    private sky: Sky | null = null;
    private sun = new THREE.DirectionalLight(LIGHT.sun, LIGHT.sunInt);
    private hemi = new THREE.HemisphereLight(LIGHT.hemiSky, LIGHT.hemiGnd, LIGHT.hemi);
    private fog = new THREE.Fog('#d4efff', 180, 700);
    fx: StrikeFx;
    vm = new ViewModel();
    views: FighterView[] = [];
    private roster: RosterEntry[];
    private offs: (() => void)[] = [];
    private restoreKeys: (() => void) | null = null;
    private uncapture: (() => void) | null = null;
    private buttons: Record<string, TouchButton> = {};
    private started = false;
    private disposed = false;
    private time = 0;
    private stepN = 0;
    private simId: string | null;
    private builtLow = false;
    // you
    private adsHeld = false;
    private shake = 0;
    private spec: Fighter | null = null;
    private specNext = false;
    private deathCam = new V();
    private lastGrounded = true;
    // HUD
    private centerT = 0;
    private centerKey = 0;
    private toastT = 0;
    private feedIds = new WeakMap<object, number>();
    private feedN = 0;
    private seen = new Set<Fighter>();
    private seenT = 0;
    private resultsAt = -1;
    private resultsShown = false;
    private resultsLeft = 0;
    private ended = false;
    private overT = 0;
    private thumbs = new Map<number, string>();
    // watching
    private w = { mode: 'fp' as WatchMode, last: 'fp' as WatchMode, fi: -1, oy: 0, op: 0.32, dist: 13, userT: 0, ct: null as V3 | null, pitchS: 0, deadT: 0, fpos: new V(), fy: 0, fp: 0.9, vmFor: -1, wasDown: false, clickBtn: 1, drag: 0 };

    constructor(readonly ctx: MatchContext) {
        this.cfg = normCfg(ctx.cfg);
        this.roster = ctx.roster;
        this.simId = ctx.mesh ? ctx.simId() : null;
        this.fx = new StrikeFx(this.scene);
        this.scene.add(this.mapGroup);
        this.scene.add(this.hemi);
        this.sun.castShadow = true;
        Object.assign(this.sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 1, far: 400 });
        this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.05;
        this.scene.add(this.sun); this.scene.add(this.sun.target);
        this.scene.fog = this.fog;
        this.camera.rotation.order = 'YXZ';
        // the viewmodel is drawn on top of the world, after it (the engine has no overlay pass)
        this.scene.onAfterRender = (renderer) => {
            if (!this.vm.visible) return;
            renderer.clearDepth();
            renderer.render(this.vm.scene, this.vm.cam);
        };
        this.buildWorld(ctx.engine.quality === 'low');
        this.makeSim();
        if (ctx.mesh) this.offs.push(ctx.mesh.on('message', (from, d) => this.onMessage(from, d)));
        strikeActions.lockMouse = () => this.engine?.input.lockPointer();
        strikeActions.buy = (id) => { this.sim.buy(id); this.renderBuy(); };
        strikeActions.closeBuy = () => this.toggleBuy(false);
        strikeActions.main = () => this.resultsMain();
        strikeActions.alt = () => this.resultsAlt();
        strikeActions.leave = () => this.ctx.leave();
        strikeActions.watchNext = (d) => this.watchNext(d);
        strikeActions.watchView = () => this.watchView();
    }

    get online(): boolean { return !!this.ctx.mesh; }
    get watching(): boolean { return this.ctx.watching; }

    // ---------- the map and the match ----------
    private buildWorld(low: boolean): void {
        if (this.world) return;
        const world = this.world = new World();
        this.builtLow = low;
        let tex: MapKit['tex'] = null;
        try {
            const T = makeTownTextures(seededRng(0x5717));
            tex = { plaster: T.plaster, sidewalk: T.sidewalk, tile: T.tile, wood: T.wood };
            for (const t of Object.values(T)) this.lib.own(t as THREE.Texture);
        } catch { tex = null; }
        const kit: MapKit = {
            world, tex, parent: this.mapGroup, low,
            cmat: (c, o) => this.lib.get(c, o),
            sign: (x, y, z, w, h, text, sub, bg, rotY = 0) => {
                try {
                    const t = this.lib.own(signTex(text, sub, bg));
                    const m = new THREE.Mesh(this.lib.own(new THREE.PlaneGeometry(w, h)), this.lib.own(new THREE.MeshStandardMaterial({ map: t, emissive: '#ffffff', emissiveMap: t, emissiveIntensity: 0.25, roughness: 0.6 })));
                    m.position.set(x, y, z); m.rotation.y = rotY; this.mapGroup.add(m);
                } catch { /* no canvas: no sign */ }
            },
        };
        this.barriers = buildMap(mapOf(this.cfg), kit);
        world.flush(this.mapGroup);
    }

    private makeSim(): void {
        const ctx = this.ctx;
        this.sim = new Strike({ roster: this.roster, cfg: this.cfg, world: this.world!, barriers: this.barriers, me: ctx.me, watching: ctx.watching, sim: this.simId }, {
            fx: { beam: (...a) => this.fx.beam(...a), sparks: (...a) => this.fx.sparks(...a), hole: (...a) => this.fx.hole(...a), boom: (...a) => this.fx.boom(...a), flashLight: (p) => this.fx.flashLight(p) },
            snd: (kind, vol, wid) => { if (this.engine) strikeSound(this.engine.sound, kind, vol ?? 1, wid); },
            center: (big, sub, dur) => this.showCenter(big, sub, dur),
            toast: (text) => this.toast(text),
            shake: (k) => { this.shake = Math.max(this.shake, k); },
            hurt: () => {},
            hitMark: (head, kill) => { strikeLive.hit = kill ? 0.3 : 0.16; strikeLive.hitKill = kill; strikeLive.hitHead = head; },
            shot: (wid) => this.vm.shot(wid),
            say: (f, text) => this.views[f.idx]?.ch.say(text),
            send: ctx.mesh && !ctx.watching ? (d, to) => ctx.mesh!.send(d, to ? { to } : undefined) : null,
            isSim: () => ctx.isSim(),
            now: () => performance.now(),
            ended: (w) => this.onEnded(w),
            roundStarted: () => this.onRoundStarted(),
        });
        this.sim.cheat = this.cheat;
        this.sim.playerInput = (f) => this.playerInput(f);
        this.sim.muzzle = () => this.sim.me ? this.vm.muzzleWorld(this.sim.me, this.camera) : this.camera.position.clone();
        this.sim.scopeOut = () => { this.adsHeld = false; };
        this.sim.remoteShot = (f, wid) => { if (this.watching && f.idx === this.w.fi && this.w.mode === 'fp') this.vm.shot(wid); };
    }

    private avatarOf(f: Fighter): AvatarConfig { return f.me ? this.ctx.myAvatar : this.ctx.avatarOf(this.roster[f.idx]!.id); }

    private makeViews(): void {
        for (const v of this.views) v.dispose();
        this.views = [];
        const me = this.sim.me, teams = this.sim.M.teams;
        for (const f of this.sim.fighters) {
            let outline: string | null = null, tag: string | null = null, tagColor = '#ffffff';
            if (this.watching) { outline = teams ? TEAM_COL[f.team]! : '#ff2b2b'; tag = f.name; tagColor = teams ? TEAM_COL[f.team]! : '#ffe9a8'; }
            else if (!f.me) { if (isEnemy(me, f)) outline = '#ff2b2b'; else tag = f.name; }
            const v = new FighterView(f, this.avatarOf(f), this.scene, { outline, tag, tagColor });
            if (f.me) v.hide = true;
            this.views.push(v);
        }
    }

    // ---------- the Scene ----------
    enter(engine: Engine): void {
        this.engine = engine;
        const low = engine.quality === 'low';
        this.fx.low = low;
        this.sky = new Sky(this.scene);
        this.applyLight();
        this.makeViews();
        this.vm.build(this.ctx.myAvatar);
        this.bindKeys(engine);
        this.buildHud();
        this.camera.fov = 70; this.camera.updateProjectionMatrix();
        const me = this.sim.me;
        if (me) { this.camera.position.copy(this.sim.myEye()); this.setLook(this.sim.aim.yaw, this.sim.aim.pitch); }
        else this.watchOverview();
    }

    private applyLight(): void {
        const sky = this.sky; if (!sky) return;
        const q = this.engine?.quality ?? 'high', low = q === 'low';
        sky.top.set(LIGHT.top); sky.bottom.set(LIGHT.bottom);
        this.fog.color.set(LIGHT.bottom).lerp(new THREE.Color(LIGHT.top), 0.15);
        this.fog.near = low ? 140 : 180; this.fog.far = low ? 480 : 700;
        this.sun.color.set(LIGHT.sun); this.sun.intensity = LIGHT.sunInt;
        this.hemi.color.set(LIGHT.hemiSky); this.hemi.groundColor.set(LIGHT.hemiGnd); this.hemi.intensity = LIGHT.hemi;
        sky.sun.position.copy(SUN_DIR).multiplyScalar(1300); sky.sun.lookAt(0, 0, 0); sky.sun.material.opacity = 1; sky.sun.material.color.set(LIGHT.sun).multiplyScalar(3);
        sky.moon.material.opacity = 0; sky.starOpacity = 0;
        this.scene.background = null;
    }

    exposure(): number { return 1; }
    bloom(): readonly [number, number] { return LIGHT.bloom; }

    onQuality(q: QualityTier, spec: QualitySpec): void {
        const sz = spec.shadowSize;
        if (this.sun.shadow.mapSize.x !== sz) { this.sun.shadow.mapSize.set(sz, sz); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; }
        this.fog.near = spec.fogNear; this.fog.far = spec.fogFar;
        this.fx.low = q === 'low';
    }

    private bindKeys(engine: Engine): void {
        const inp = engine.input;
        this.restoreKeys = inp.pushBindings(this.watching ? WATCH_KEYS : MY_KEYS);
        inp.arrowsTurnCamera = !this.watching;
        inp.wantLock = false;
        const T = inp.touch;
        T.showBuiltIn('use', false); T.showBuiltIn('sprint', false); T.showBuiltIn('zoomIn', false); T.showBuiltIn('zoomOut', false);
        if (this.watching) { T.showBuiltIn('jump', false); return; }
        // every button is a sticker icon (no words, no emoji); the ability ones carry the agent's colour
        const add = (key: string, action: string, ic: string, cls: string, pos?: { right: number; bottom: number; size?: number }, toggle = false, slot?: 'top') => {
            this.buttons[key] = T.addButton({ action, svg: svgIcon(ic), className: 'strike-tb ' + cls, pos, toggle, slot });
        };
        add('fire', 'sFire', SI.fire, 'strike-tb-fire', { right: 112, bottom: 70, size: 84 });
        add('ads', 'sAds', SI.aim, 'strike-tb-aim', { right: 24, bottom: 112, size: 56 });
        add('reload', 'sReload', SI.reload, '', { right: 206, bottom: 18, size: 50 });
        add('crouch', 'sCrouchT', SI.crouch, '', { right: 206, bottom: 78, size: 50 }, true);
        add('use', 'sUse', SI.use, 'strike-tb-use', { right: 206, bottom: 138, size: 50 });
        add('swap', 'sSwap', SI.swap, '', { right: 24, bottom: 178, size: 50 });
        add('buy', 'sBuy', SI.buy, 'strike-tb-buy', { right: 90, bottom: 178, size: 50 });
        const A = this.sim.me ? AGENTS[this.sim.me.agent] : null;
        if (A && this.sim.M.abil) for (const k of AB_KEYS) {
            add('ab' + k, 'sAb' + k, A.ab[k].icon, 'strike-tb-ab' + (k === 'X' ? ' ult' : ''), undefined, false, 'top');
            this.buttons['ab' + k]!.el.style.setProperty('--ac', A.color);
        }
    }

    private unbindKeys(): void {
        const inp = this.engine?.input; if (!inp) return;
        this.restoreKeys?.(); this.restoreKeys = null;
        this.uncapture?.(); this.uncapture = null;
        for (const b of Object.values(this.buttons)) b.remove();
        this.buttons = {};
        const T = inp.touch;
        T.showBuiltIn('jump', true); T.showBuiltIn('sprint', true); T.showBuiltIn('zoomIn', true); T.showBuiltIn('zoomOut', true);
        inp.arrowsTurnCamera = true;
        inp.wantLock = false;
    }

    exit(): void { this.cleanup(); }

    // ---------- the Match ----------
    start(): void {
        this.started = true;
        const S = this.sim;
        if (this.watching) {
            const room = this.ctx.room, net = this.ctx.net;
            if (!S.M.rounds && room && net) { const since = (net.serverNow() - room.at) / 1000; if (since > 0 && since < 3600) S.timeLeft = Math.max(0, (S.M.time ?? 0) - since); }
            for (const f of S.fighters) if (f.human && room && room.members.length && !room.members.includes(f.id)) f.gone = true;
            const first = S.fighters.find((f) => f.human && !f.gone) ?? S.fighters.find((f) => !f.gone);
            if (first) this.watchFollow(first);
            this.showCenter([{ t: 'WATCHING' }], [{ t: 'Wobble Strike · ' + S.M.name }], 3);
            if (S.M.rounds) for (const f of S.fighters) f.dead = false;
            return;
        }
        S.start();
        if (!hudStore.getState().touch) this.engine?.input.lockPointer();
    }

    onPeerLeft(id: string): void { this.sim.playerLeft(id); }

    onSimChange(sim: string, mine: boolean): void { this.simId = sim; this.sim.simChanged(sim, mine); }

    onWatcher(id: string): void { this.ctx.mesh?.send(this.sim.snapshot(), { to: id }); }

    private onMessage(from: string, d: Json | Uint8Array): void {
        if (this.disposed || !this.sim) return;
        if (d instanceof Uint8Array) { const s = decodeState(d); if (s) this.sim.gotStates(from, s.t, performance.now(), s.list); return; }
        if (!d || typeof d !== 'object' || Array.isArray(d)) return;
        if (d.k === 'wsnap') { if (this.watching) { this.sim.applySnap(d); const f = this.sim.by(this.w.fi); if (!f || f.gone || (this.sim.M.rounds && f.dead)) this.watchNext(1, true); } return; }
        this.sim.got(from, d);
        if (this.watching && d.k === 'kill' && !this.sim.over) {
            const t = this.sim.by(Number(d.ti)), a = Number(d.ai) >= 0 ? this.sim.by(Number(d.ai)) : null;
            if (a && a !== t && a.idx === this.w.fi) this.showCenter([{ t: 'ELIMINATED', c: '#ff5a3c' }, { t: ' ' + (t ? t.name : '') }], d.p === 0 ? [{ t: 'Headshot!' }] : [], 1.4);
            else if (t && t.idx === this.w.fi) this.showCenter([{ t: `${t.name} was eliminated` }], a && a !== t ? [{ t: 'by ' + a.name }] : [], 2);
        }
    }

    // ---------- every step ----------
    fixedUpdate(dt: number): void {
        if (!this.started || !this.engine || this.disposed) return;
        const inp = this.engine.input, S = this.sim;
        for (const v of this.views) v.beginStep();
        if (this.watching) this.watchKeys(dt);
        else this.playerKeys();
        S.step(dt);
        for (const v of this.views) v.endStep();
        // my fighters' state, 20 times a second
        if (this.online && !this.watching && ++this.stepN % 3 === 0) {
            const list = S.fighters.filter((f) => f.local && !f.gone);
            if (list.length) this.ctx.mesh!.send(encodeState(performance.now(), list.map((f) => S.stateOf(f))), { reliable: false });
        }
        // the results, and the end of the match
        if (S.over) {
            this.overT += dt;
            if (!this.resultsShown && this.overT > 1.8) this.showResults();
            if (this.resultsShown && this.resultsLeft > 0) {
                this.resultsLeft = Math.max(0, this.resultsLeft - dt);
                if (this.resultsLeft <= 0) { if (this.watching) this.ctx.leave(); else if (this.ctx.isSim()) this.endMatch(); }
            }
        }
        void inp;
    }

    private playerKeys(): void {
        const inp = this.engine!.input, S = this.sim, me = S.me; if (!me) return;
        const buy = S.buyOpen;
        if (inp.pressed('sBuy')) this.toggleBuy();
        if (buy && (inp.pressed('sEsc'))) this.toggleBuy(false);
        if (buy || S.over) return;
        if (inp.pressed('sSlot1')) S.switchWeapon(me, SLOTS[0]!);
        if (inp.pressed('sSlot2')) S.switchWeapon(me, SLOTS[1]!);
        if (inp.pressed('sSlot3')) S.switchWeapon(me, SLOTS[2]!);
        if (inp.pressed('sSwap')) S.switchWeapon(me, me.ws.cur === 'primary' ? 'secondary' : 'primary');
        if (inp.pressed('sReload')) S.startReload(me);
        for (const k of AB_KEYS) if (inp.pressed('sAb' + k)) S.castMine(k);
        if (inp.pressed('mouse2')) this.adsHeld = true;
        if (!inp.held('mouse2') && !inp.held('sAds') && this.adsWasMouse) this.adsHeld = false;
        this.adsWasMouse = inp.held('mouse2');
        if (inp.pressed('sAds')) this.adsHeld = !this.adsHeld;
        if (me.dead && (inp.pressed('mouse0') || inp.pressed('sFire'))) this.specNext = true;
    }
    private adsWasMouse = false;

    /** my controls for this step */
    private playerInput(_f: Fighter): PlayerInput {
        const inp = this.engine!.input, S = this.sim, yaw = S.aim.yaw;
        const off = S.buyOpen || S.over;
        const mv = off ? { x: 0, y: 0 } : inp.readMove();
        let wx = -Math.sin(yaw) * mv.y + Math.cos(yaw) * mv.x, wz = -Math.cos(yaw) * mv.y - Math.sin(yaw) * mv.x;
        const l = Math.hypot(wx, wz); if (l > 1) { wx /= l; wz /= l; }
        const firing = !off && (inp.held('mouse0') || inp.held('sFire'));
        return {
            wx, wz, jump: !off && inp.held('jump'), crouch: !off && (inp.held('sCrouch') || inp.held('sCrouchT')), walk: inp.held('sWalk'), use: !off && inp.held('sUse'),
            firing, click: !off && (inp.pressed('mouse0') || inp.pressed('sFire')), ads: !off && this.adsHeld,
        };
    }

    private endMatch(): void {
        if (this.ended) return;
        this.ended = true;
        this.ctx.end({ w: this.sim.winner });
    }

    // ---------- every frame ----------
    update(dt: number, alpha: number): void {
        if (!this.engine || this.disposed) return;
        this.time += dt;
        const S = this.sim, inp = this.engine.input;
        for (const v of this.views) v.draw(dt, this.time, alpha);
        if (this.watching) this.watchCamera(dt);
        else this.playerCamera(dt, alpha);
        if (this.shake > 0) { this.camera.position.x += (Math.random() - 0.5) * this.shake; this.camera.position.y += (Math.random() - 0.5) * this.shake; this.shake = Math.max(0, this.shake - dt * 2); }
        this.sky?.follow(this.camera);
        S.listener.copy(this.camera.position);
        // the sun follows what you look at (shadows near you)
        const focus = this.camera.position;
        this.sun.target.position.set(focus.x, 0, focus.z); this.sun.position.copy(this.sun.target.position).addScaledVector(SUN_DIR, 150);
        const myTeam = S.me ? S.me.team : (S.by(this.w.fi)?.team ?? -1);
        this.fx.update(dt, this.time, S.ents, S.fighters, S.me, myTeam, S.core, S.rd, this.camera.position);
        const touch = hudStore.getState().touch;
        inp.wantLock = !touch && !S.over && !S.buyOpen && (!!S.me || this.watching) && !this.resultsShown;
        this.publish(dt);
    }

    private setLook(yaw: number, pitch: number): void { this.camera.rotation.set(-pitch, yaw, 0, 'YXZ'); }

    private playerCamera(dt: number, alpha: number): void {
        const S = this.sim, me = S.me; if (!me) return;
        const inp = this.engine!.input, aim = S.aim;
        if (!S.buyOpen && !S.over && !me.dead) {
            const zoomK = this.camera.fov / 70;
            aim.yaw += inp.look.x * zoomK; aim.pitch = clamp(aim.pitch + inp.look.y * zoomK, -1.45, 1.45);
            this.vm.swayX += -inp.look.x * 0.04; this.vm.swayY += inp.look.y * 0.04;
        }
        const w = WEAPONS[curWid(me)]!;
        if (!me.body.grounded) this.lastGrounded = false; else if (!this.lastGrounded) { this.lastGrounded = true; this.vm.land = 1; }
        // spectating a teammate after dying in a round
        const spec = this.spectate();
        if (spec) {
            const v = this.views[spec.idx]!, e = spec.elev * 0.6, eye = v.eye(new V());
            const dir = new V(Math.sin(spec.yaw) * Math.cos(e), Math.sin(e), Math.cos(spec.yaw) * Math.cos(e));
            this.camera.position.copy(eye).addScaledVector(dir, -0.4); this.camera.lookAt(eye.add(dir));
            v.hide = true;
            this.setFov(70);
            this.vm.update(dt, null, this.camera.aspect, true);
            return;
        }
        if (me.dead) {
            // see yourself fall apart
            const p = new V(); if (!this.views[me.idx]!.ch.debrisFocus(p)) p.copy(me.pos);
            const want = p.clone().add(new V(Math.sin(aim.yaw) * 12, 9, Math.cos(aim.yaw) * 12));
            if (me.deadT < 0.05) this.deathCam.copy(this.camera.position);
            this.deathCam.lerp(want, 1 - Math.pow(0.02, dt));
            this.camera.position.copy(this.deathCam); this.camera.lookAt(p);
            this.setFov(70);
            this.vm.update(dt, null, this.camera.aspect, true);
            return;
        }
        // first person: drawn between the last two steps
        const v = this.views[me.idx]!.ch;
        const x = lerp(v.prevX, v.body.x, alpha), y = lerp(v.prevY, v.body.y, alpha), z = lerp(v.prevZ, v.body.z, alpha);
        this.camera.position.set(x, y + (me.crouch ? 3.1 : 4.55), z);
        this.setLook(aim.yaw, aim.pitch);
        const fov = w.melee || !(w.zoom || w.scope) ? 70 : lerp(70, 70 / (w.zoom || 1), me.ws.ads);
        this.setFov(fov);
        this.vm.update(dt, me, this.camera.aspect, S.buyOpen && false);
    }

    private setFov(fov: number): void { if (Math.abs(this.camera.fov - fov) > 0.01) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); } }

    /** dead in a round: watch a teammate (click to switch) */
    private spectate(): Fighter | null {
        const S = this.sim, me = S.me;
        for (const v of this.views) if (!v.f.me) v.hide = false;
        if (!me || !me.dead || !S.M.rounds) { this.spec = null; return null; }
        const alive = S.fighters.filter((f) => f !== me && !f.dead && !f.gone && f.team === me.team);
        if (!alive.length) return null;
        if (!this.spec || this.spec.dead || !alive.includes(this.spec) || this.specNext) {
            const i = this.spec ? alive.indexOf(this.spec) : -1; this.spec = alive[(i + 1) % alive.length]!; this.specNext = false;
        }
        if (me.deadT < 2) return null;
        if (this.centerT <= 0) this.showCenter([], [{ t: `Watching ${this.spec.name} · click to switch` }], 0.5);
        return this.spec;
    }

    // ---------- watching ----------
    private watchList(alive: boolean): Fighter[] { return this.sim.fighters.filter((f) => !f.gone && (!alive || !f.dead)); }

    private watchFollow(f: Fighter): void {
        const W = this.w;
        W.fi = f.idx; W.deadT = 0; W.userT = 0; W.ct = null; W.oy = f.yaw + Math.PI; W.pitchS = f.elev;
        if (W.mode === 'free') W.mode = W.last;
    }

    watchNext(dir: number, quiet = false): void {
        const W = this.w;
        let L = this.watchList(this.sim.M.rounds); if (!L.length) L = this.watchList(false); if (!L.length) return;
        const cur = this.sim.by(W.fi), i = cur ? L.indexOf(cur) : -1;
        if (W.mode === 'free' && i >= 0) { this.watchFollow(L[i]!); return; }
        this.watchFollow(L[i < 0 ? (dir > 0 ? 0 : L.length - 1) : (i + dir + L.length) % L.length]!);
        if (!quiet) this.engine?.sound.click();
    }

    private watchOverview(): void {
        const W = this.w, M = BOUNDS[this.sim.map];
        const cx = (M.x0 + M.x1) / 2, cz = (M.z0 + M.z1) / 2, span = Math.max(M.x1 - M.x0, M.z1 - M.z0);
        W.fpos.set(cx, span * 0.7, cz + span * 0.3); W.fy = 0; W.fp = Math.atan2(span * 0.7, span * 0.3);
    }

    private watchFree(on: boolean): void {
        const W = this.w;
        if (on && W.mode !== 'free') {
            W.last = W.mode; W.mode = 'free';
            const d = new V(); this.camera.getWorldDirection(d);
            W.fpos.copy(this.camera.position); W.fy = Math.atan2(-d.x, -d.z); W.fp = clamp(-Math.asin(clamp(d.y, -1, 1)), -1.5, 1.5);
        } else if (!on && W.mode === 'free') { W.mode = W.last; W.ct = null; const f = this.sim.by(W.fi); if (!f || f.gone) this.watchNext(1, true); }
    }

    /** first person → third person → free camera → … */
    watchView(): void {
        const W = this.w;
        if (W.mode === 'fp') { W.mode = 'tp'; W.ct = null; } else if (W.mode === 'tp') this.watchFree(true); else { W.last = 'fp'; this.watchFree(false); }
        this.engine?.sound.click();
    }

    private watchKeys(dt: number): void {
        const inp = this.engine!.input, W = this.w, S = this.sim;
        if (!S.over) {
            if (inp.pressed('wNext')) this.watchNext(1);
            if (inp.pressed('wPrev')) this.watchNext(-1);
            if (inp.pressed('wView')) { if (W.mode === 'free') W.last = W.last === 'fp' ? 'tp' : 'fp'; else { W.mode = W.mode === 'fp' ? 'tp' : 'fp'; W.ct = null; } }
            if (inp.pressed('wFree')) this.watchFree(W.mode !== 'free');
            if (inp.pressed('wOver')) { if (W.mode !== 'free') this.watchFree(true); this.watchOverview(); }
            for (let i = 1; i <= 9; i++) if (inp.pressed('wN' + i)) { const f = this.watchList(false)[i - 1]; if (f) this.watchFollow(f); }
            // a click (not a drag) switches player: left = next, right = previous (once the mouse is locked)
            if (inp.locked) {
                if (inp.pressed('mouse0')) this.watchNext(1);
                if (inp.pressed('mouse2')) this.watchNext(-1);
            }
        }
        if (W.mode === 'free') {
            const mv = inp.readMove(), k = (inp.held('wFast') ? 110 : 45) * dt, cp = Math.cos(W.fp);
            const fwd = new V(-Math.sin(W.fy) * cp, -Math.sin(W.fp), -Math.cos(W.fy) * cp), right = new V(Math.cos(W.fy), 0, -Math.sin(W.fy));
            W.fpos.addScaledVector(fwd, mv.y * k).addScaledVector(right, mv.x * k);
            if (inp.held('jump')) W.fpos.y += k; if (inp.held('wDown')) W.fpos.y -= k;
            const B = BOUNDS[S.map];
            W.fpos.set(clamp(W.fpos.x, B.x0 - 120, B.x1 + 120), clamp(W.fpos.y, 1.5, 420), clamp(W.fpos.z, B.z0 - 120, B.z1 + 120));
        } else {
            const f = S.by(W.fi);
            if (!f || f.gone) this.watchNext(1, true);
            else if (f.dead) { W.deadT += dt; if (S.M.rounds && W.deadT > 2.6 && this.watchList(true).length) this.watchNext(1, true); }
            else W.deadT = 0;
        }
    }

    private watchCamera(dt: number): void {
        const W = this.w, S = this.sim, inp = this.engine!.input, c = this.camera;
        this.setFov(70);
        const f = S.by(W.fi);
        let mode = W.mode;
        if (mode !== 'free' && (!f || f.gone)) mode = 'free';
        else if (mode === 'fp' && f && f.dead) mode = 'tp';   // watch them fall apart
        for (const v of this.views) v.hide = false;
        const lx = inp.look.x, ly = inp.look.y;
        if (mode === 'free') {
            W.fy += lx; W.fp = clamp(W.fp + ly, -1.5, 1.5);
            const cp = Math.cos(W.fp);
            c.position.copy(W.fpos);
            c.lookAt(W.fpos.clone().add(new V(-Math.sin(W.fy) * cp, -Math.sin(W.fp), -Math.cos(W.fy) * cp)));
        } else if (mode === 'fp' && f) {
            const v = this.views[f.idx]!, eye = v.eye(new V());
            W.pitchS = lerp(W.pitchS, f.elev, 1 - Math.pow(0.0005, dt));
            const cp = Math.cos(W.pitchS), dir = new V(Math.sin(f.yaw) * cp, Math.sin(W.pitchS), Math.cos(f.yaw) * cp);
            c.position.copy(eye); c.lookAt(eye.clone().add(dir));
            v.hide = true;
            W.ct = null;
        } else if (f) {
            if (lx || ly) { W.oy += lx; W.op = clamp(W.op + ly, -0.5, 1.35); W.userT = 2.5; }
            if (inp.zoom) W.dist = clamp(W.dist * (inp.zoom > 0 ? 1.12 : 1 / 1.12), 5, 40);
            const ch = this.views[f.idx]!.ch, tgt = new V();
            if (!(f.dead && ch.debrisFocus(tgt))) tgt.copy(ch.av.root.position).add(new V(0, f.crouch ? 3.4 : 4.4, 0)); else tgt.y += 1.5;
            if (!W.ct) W.ct = tgt.clone(); else W.ct.lerp(tgt, 1 - Math.pow(0.000001, dt));
            W.userT -= dt;
            if (W.userT <= 0 && !f.dead) { const d = Math.atan2(Math.sin(f.yaw + Math.PI - W.oy), Math.cos(f.yaw + Math.PI - W.oy)); W.oy += d * (1 - Math.pow(0.08, dt)); }
            const off = new V(Math.sin(W.oy) * Math.cos(W.op), Math.sin(W.op), Math.cos(W.oy) * Math.cos(W.op));
            let d = W.dist; const hit = S.rayCast(W.ct, off, d + 0.6); if (hit < d + 0.6) d = Math.max(0.8, hit - 0.6);
            c.position.copy(W.ct).addScaledVector(off, d); c.lookAt(W.ct);
        }
        // first person: the gun of whoever you follow, in their sleeves
        const show = mode === 'fp' && !!f && !f.dead && !f.gone;
        if (show && f && W.vmFor !== f.idx) { this.vm.build(this.avatarOf(f)); W.vmFor = f.idx; }
        this.vm.update(dt, show ? f : null, c.aspect, !show || !!f?.netUsing);
    }

    // ---------- buying ----------
    toggleBuy(open?: boolean): void {
        const S = this.sim, me = S.me; if (!me) return;
        if (open === undefined) open = !S.buyOpen;
        if (open) { const why = S.buyBlocked(); if (why) { if (S.M.rounds && !me.dead) this.toast(why); return; } }
        S.buyOpen = open; me.ws.firing = false; this.adsHeld = false;
        const inp = this.engine?.input;
        if (open) {
            if (inp) { inp.wantLock = false; if (inp.locked) document.exitPointerLock(); this.uncapture?.(); this.uncapture = inp.capture(['Escape']); inp.bind('sEsc', ['Escape']); }
            this.renderBuy(); this.engine?.sound.pop();
        } else {
            this.uncapture?.(); this.uncapture = null; inp?.unbind('sEsc');
            patchHud({ buy: null });
            if (inp && !hudStore.getState().touch && !S.over) inp.lockPointer();
        }
    }

    private renderBuy(): void {
        const S = this.sim, me = S.me; if (!me || !S.buyOpen) { patchHud({ buy: null }); return; }
        const M = S.M, free = !M.econ, cr = Math.floor(me.credits), A = AGENTS[me.agent];
        const cols = (Object.keys(GUN_CLS) as (keyof typeof GUN_CLS)[]).map((cls) => ({
            title: GUN_CLS[cls],
            items: Object.values(WEAPONS).filter((w) => w.cls === cls && !w.hidden && !w.melee).map((w): BuyItem => {
                const own = (w.slot === 'primary' || w.slot === 'secondary') && me.lo[w.slot] === w.id;
                return { id: w.id, name: [{ t: w.name }], icon: GUN_ICON[w.cls], price: free ? 'free' : w.cost ? String(w.cost) : 'free', info: gunLine(w), col: w.color, own, cant: !free && w.cost > cr && !own };
            }),
        }));
        const extra: BuyItem[] = [];
        if (M.rounds) for (const [id, s] of Object.entries(SHIELDS)) { const own = me.shield >= s.amt; extra.push({ id: 'sh:' + id, name: [{ t: s.name }], icon: id === 'heavy' ? SI.shield : SI.shield, price: String(s.cost), info: `+${s.amt} shield`, col: '#6aa8ff', own, cant: !own && s.cost > cr }); }
        if (M.econ) for (const k of ['C', 'Q'] as const) { const a = A.ab[k], full = me.ab[k] >= a.max; extra.push({ id: 'ab:' + k, name: [{ t: k, k: true }, { t: ' ' + a.name }], icon: a.icon, price: `${a.cost} · ${me.ab[k]}/${a.max}`, info: a.info, col: A.color, own: full, cant: !full && a.cost > cr }); }
        const view: BuyView = {
            title: free ? 'PICK YOUR GUNS' : 'BUY', credits: free ? null : String(cr),
            note: free ? 'Free in this mode · used every time you respawn' : 'Click to buy · click something you bought this round to sell it back',
            cols, extra,
        };
        patchHud({ buy: view });
    }

    // ---------- the end ----------
    private onEnded(w: number): void {
        const S = this.sim, M = S.M, me = S.me;
        S.buyOpen = false; patchHud({ buy: null });
        if (this.watching || !me) {
            const title = this.endTitle(w);
            this.showCenter(title.t, [{ t: title.sub }], 3);
            this.engine?.sound.win();
            return;
        }
        void M;
    }

    private endTitle(w: number): { t: Seg[]; sub: string; won: boolean } {
        const S = this.sim, M = S.M, me = S.me;
        if (!me) {
            if (M.teams) return { t: [{ t: TEAM_NAME[w] ?? '?', c: TEAM_COL[w] }, { t: ' WINS' }], sub: M.rounds ? `${S.score[0]} – ${S.score[1]}` : `${S.teamKills(0)} – ${S.teamKills(1)} kills`, won: false };
            const win = S.by(w);
            return { t: [{ t: win ? win.name : 'Nobody', c: '#ffd23f' }, { t: ' WINS' }], sub: win ? `${win.akills} kills` : '', won: false };
        }
        if (M.teams) {
            const won = w === me.team, mine = M.rounds ? S.score[me.team]! : S.teamKills(me.team), theirs = M.rounds ? S.score[1 - me.team]! : S.teamKills(1 - me.team);
            return { t: won ? [{ t: 'VICTORY' }] : [{ t: 'DEFEAT', c: '#ff4b2b' }], sub: `${mine} – ${theirs}`, won };
        }
        const rows = [...S.fighters].sort((a, b) => b.akills - a.akills), win = S.by(w), won = win === me;
        return { t: won ? [{ t: 'VICTORY!' }] : [{ t: win ? win.name : 'Nobody', c: '#ff4b2b' }, { t: ' WINS' }], sub: won ? 'You topped the deathmatch' : `You placed #${rows.indexOf(me) + 1} with ${me.akills} kills`, won };
    }

    private showResults(): void {
        this.resultsShown = true;
        const S = this.sim, me = S.me, T = this.endTitle(S.winner), snd = this.engine?.sound;
        this.resultsLeft = this.online || this.watching ? RESULTS_FOR : 0;
        const inp = this.engine?.input; if (inp?.locked) document.exitPointerLock();
        if (!me) {
            patchHud({ results: { title: T.t, sub: T.sub, groups: this.groups(true), main: 'Back to town', alt: null, left: this.resultsLeft } });
            return;
        }
        const sim = this.ctx.isSim();
        patchHud({ results: { title: T.t, sub: T.sub, groups: this.groups(true), main: this.online ? (sim ? 'Back to lobby' : 'Leave') : 'Play Again', alt: this.online ? null : 'Back to Town', left: this.online ? this.resultsLeft : null } });
        if (T.won) { snd?.win(); this.ctx.stats({ wins: 1, w_strike: 1 }); } else snd?.die();
        if (me.akills) this.ctx.stats({ kills: me.akills });
        const mins = Math.floor(this.time / 60); if (mins > 0) this.ctx.stats({ mins });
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
        const me = this.roster.find((e) => e.id === this.ctx.me);
        const players: LobbyPlayer[] = [{ id: this.ctx.me, name: this.ctx.myAvatar.name, pick: { agent: me ? agentOf(me) : 'jolt' }, party: null, av: this.ctx.myAvatar }];
        this.roster = buildRoster({ cfg: this.ctx.cfg, players, seed: (Math.random() * 0x7fffffff) | 0 });
        this.sim.over = true;
        for (const e of this.sim.ents) this.sim.removeEnt(e);
        this.fx.clear();
        this.makeSim();
        this.resultsShown = false; this.ended = false; this.overT = 0; this.time = 0; this.spec = null; this.thumbs.clear();
        this.makeViews();
        this.buildHud();
        this.sim.start();
        if (!hudStore.getState().touch) this.engine?.input.lockPointer();
    }

    // ---------- the HUD ----------
    private thumb(f: Fighter): string {
        let t = this.thumbs.get(f.idx);
        if (t === undefined) {
            try { t = this.engine?.thumbnails.avatar(this.avatarOf(f), 'head', 96) ?? ''; } catch { t = ''; }
            this.thumbs.set(f.idx, t);
        }
        return t;
    }

    private buildHud(): void {
        resetStrikeHud();
        const S = this.sim;
        strikeStore.setState({ open: true, watching: this.watching, teams: S.M.teams });
        strikeLive.mini = (cv) => this.drawMini(cv);
    }

    showCenter(big: Seg[], sub: Seg[], dur: number): void {
        this.centerT = dur;
        strikeStore.setState({ center: big.length || sub.length ? { big, sub, key: ++this.centerKey } : null });
    }

    toast(text: string): void { this.toastT = 2.4; strikeStore.setState({ toast: { text, key: ++this.centerKey } }); }

    private drawMini(cv: HTMLCanvasElement): void {
        const S = this.sim, me = S.me, W = this.w;
        if (!this.world) return;
        const f = this.watching ? S.by(W.fi) : me;
        drawMinimap(cv, {
            map: S.map, world: this.world, fighters: S.fighters, ents: S.ents, core: S.core,
            team: me ? me.team : -1, side: me ? S.sideOf(me) : 'ffa', me, seen: this.seen,
            pos: this.watching ? (W.mode === 'free' ? W.fpos : null) : me ? me.pos : null,
            yaw: this.watching ? W.fy : S.aim.yaw, all: this.watching,
        });
        void f;
    }

    private port(f: Fighter): Port {
        const A = AGENT_INFO[f.agent];
        return { idx: f.idx, thumb: this.thumb(f), icon: A.icon, col: A.color, name: f.name, dead: f.dead || f.gone, followed: this.watching && f.idx === this.w.fi };
    }

    private row(f: Fighter, final: boolean): Row {
        const S = this.sim, me = S.me, A = AGENT_INFO[f.agent];
        const credits = S.M.econ && me && !isEnemy(me, f) ? String(Math.floor(f.credits)) : '';
        return { idx: f.idx, thumb: this.thumb(f), icon: S.M.abil ? A.icon : '', col: A.color, name: f.name, net: f.human && !f.me, credits, k: f.akills, d: f.adeaths, a: f.aassists, me: me ? f === me : !final && f.idx === this.w.fi, dead: f.dead, gone: f.gone };
    }

    private groups(final: boolean): Group[] {
        const S = this.sim, M = S.M, me = S.me, sort = (a: Fighter, b: Fighter) => b.akills - a.akills || a.adeaths - b.adeaths;
        if (!M.teams) return [{ label: '', cls: '', rows: [...S.fighters].sort(sort).map((f) => this.row(f, final)) }];
        const side = (t: number) => M.rounds && !final ? ` · ${S.side[t] === 'atk' ? 'attacking' : 'defending'}` : '';
        const sc = (t: number) => M.rounds ? S.score[t] : S.teamKills(t);
        if (!me) return [0, 1].map((t) => ({ label: `${TEAM_NAME[t]!.toUpperCase()} · ${sc(t)}${side(t)}`, cls: 'ws' + t, rows: S.fighters.filter((f) => f.team === t).sort(sort).map((f) => this.row(f, final)) }));
        const mt = me.team;
        return [
            { label: `YOUR TEAM · ${sc(mt)}${side(mt)}`, cls: 'ally', rows: S.fighters.filter((f) => f.team === mt).sort(sort).map((f) => this.row(f, final)) },
            { label: `ENEMY TEAM · ${sc(1 - mt)}${side(1 - mt)}`, cls: 'foe', rows: S.fighters.filter((f) => f.team !== mt).sort(sort).map((f) => this.row(f, final)) },
        ];
    }

    private publish(dt: number): void {
        const S = this.sim, M = S.M, me = S.me, R = S.rd, C = S.core, inp = this.engine!.input, touch = hudStore.getState().touch;
        const W = this.w, fw = this.watching ? S.by(W.fi) : null, eyeOf = me ?? fw;
        const p: Partial<StrikeHud> = { touch };
        // the centre message and the toast time out
        if (this.centerT > 0) { this.centerT -= dt; if (this.centerT <= 0) strikeStore.setState({ center: null }); }
        if (this.toastT > 0) { this.toastT -= dt; if (this.toastT <= 0) strikeStore.setState({ toast: null }); }
        const st = strikeStore.getState();
        if (me && me.dead && !M.rounds && st.center && st.center.sub[0]?.t.startsWith('Respawning')) {
            const left = Math.max(0, 3 - me.deadT), t = `Respawning in ${left.toFixed(1)}`;
            if (st.center.sub[0].t !== t) strikeStore.setState({ center: { ...st.center, sub: [{ t }] } });
        }
        // who my team sees (checked a few times a second)
        this.seenT -= dt;
        if (this.seenT <= 0 && me) {
            this.seenT = 0.2; this.seen.clear();
            const eye = this.camera.position;
            for (const f of S.fighters) if (!f.dead && isEnemy(me, f) && !me.dead && canSee(S.world, S.ents, eye, chestOf(f))) this.seen.add(f);
            for (const b of S.bots) if (b.f.team === me.team && b.target) this.seen.add(b.target);
        }
        // the top bar
        const time = (s: number) => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
        let L: string, Rt: string, clock = '', phase = '', core = false;
        const mine = me ? me.team : 0;
        if (M.rounds) {
            L = String(S.score[mine]); Rt = String(S.score[1 - mine]);
            core = !!R && R.phase === 'planted';
            clock = !R ? '' : R.phase === 'planted' ? (me ? '' : time(R.t)) : R.phase === 'end' ? '' : time(R.t);
            if (me) phase = !R ? 'GET READY' : R.phase === 'buy' ? 'BUY PHASE' : R.phase === 'planted' ? 'CORE PLANTED' : R.phase === 'end' ? (R.win === mine ? 'ROUND WON' : 'ROUND LOST') : `ROUND ${R.n} · ${S.sideOf(me) === 'atk' ? 'ATTACK' : 'DEFEND'}`;
            else phase = !R ? 'WAITING FOR THE ROUND' : R.phase === 'buy' ? `ROUND ${R.n} · BUY PHASE` : R.phase === 'planted' ? `ROUND ${R.n} · CORE PLANTED${C && C.site ? ' · ' + C.site : ''}` : R.phase === 'end' ? `${(TEAM_NAME[R.win ?? 0] ?? '').toUpperCase()} WON ROUND ${R.n}` : `ROUND ${R.n}`;
        } else if (M.teams) { L = String(S.teamKills(mine)); Rt = String(S.teamKills(1 - mine)); clock = time(S.timeLeft); phase = `FIRST TO ${M.goal}`; }
        else {
            const top = [...S.fighters].sort((a, b) => b.akills - a.akills)[0];
            const who = me ?? fw;
            L = who ? String(who.akills) : '–'; Rt = top ? String(top.akills) : '0'; clock = time(S.timeLeft);
            phase = me ? `YOU · LEADER · FIRST TO ${M.goal}` : `${fw ? fw.name.toUpperCase() + ' · ' : ''}LEADER · FIRST TO ${M.goal}`;
        }
        const info: Seg[] = [];
        if (this.watching && M.teams) {
            const side = (t: number) => M.rounds ? (S.side[t] === 'atk' ? 'ATTACK' : 'DEFEND') : '', alive = (t: number) => M.rounds ? `${S.alive(t).length} ALIVE` : '';
            info.push({ t: [TEAM_NAME[0]!.toUpperCase(), side(0), alive(0)].filter(Boolean).join(' · '), c: TEAM_COL[0] });
            info.push({ t: [alive(1), side(1), TEAM_NAME[1]!.toUpperCase()].filter(Boolean).join(' · '), c: TEAM_COL[1] });
        }
        p.top = {
            l: L, r: Rt, clock, core, phase, info,
            left: M.teams ? S.fighters.filter((f) => f.team === mine).map((f) => this.port(f)) : [],
            right: M.teams ? S.fighters.filter((f) => f.team !== mine).map((f) => this.port(f)) : [],
        };
        // the kill feed: my team in blue, enemies in red (watchers: team colours)
        const fn = fw ? fw.name : null;
        p.feed = S.feed.filter((e) => S.simT - e.t < 6).map((e): FeedLine => {
            let id = this.feedIds.get(e); if (!id) { id = ++this.feedN; this.feedIds.set(e, id); }
            const col = (t: number) => this.watching ? (M.teams ? TEAM_COL[t] ?? '#fff' : '#ffe9a8') : t === mine ? '#6ad7ff' : '#ff6b6b';
            return { id, k: e.k, kc: col(e.kt), v: e.v, vc: col(e.vt), w: e.w, head: e.head, mine: this.watching ? !!fn && (e.k === fn || e.v === fn) : e.mine };
        });
        // health, shield, ammo: mine, or whoever a watcher follows
        const f = me ?? fw;
        p.noFollow = this.watching && (W.mode === 'free' || !fw);
        if (f) {
            const hp = Math.max(0, Math.ceil(f.dead ? 0 : f.hp)), sh = f.dead ? 0 : Math.ceil(f.shield);
            p.hp = hp; p.sh = sh;
            strikeLive.hpColor = hp > 60 ? 'var(--wk-leaf)' : hp > 30 ? 'var(--wk-tang)' : 'var(--wk-berry)';
            const A = AGENT_INFO[f.agent];
            p.credits = me && M.econ ? Math.floor(me.credits) : null;
            p.extra = me ? [] : M.abil ? [{ t: A.name, c: A.color, ic: A.icon }, { t: ' ' }, { t: A.role, c: 'var(--wk-on-plate-2)' }] as HSeg[] : [];
            const wid = curWid(f), w = WEAPONS[wid]!, slot = f.ws.cur;
            p.ammo = {
                name: this.watching && f.dead ? 'Eliminated' : w.name, icon: GUN_ICON[w.cls],
                mag: w.melee || slot === 'melee' ? '—' : String(f.mag[slot]), res: w.melee || slot === 'melee' ? '' : String(f.res[slot]),
                low: !w.melee && slot !== 'melee' && f.mag[slot] <= Math.ceil(w.mag * 0.25),
                slots: SLOTS.map((s, i) => { const id = s === 'melee' ? 'knife' : f.lo[s]; return id ? { n: i + 1, name: WEAPONS[id]!.name, col: WEAPONS[id]!.color, on: s === slot } : null; }).filter((x): x is NonNullable<typeof x> => !!x),
            };
        } else p.ammo = null;
        p.dead = !!me && me.dead && M.rounds;
        // my abilities
        if (me && M.abil) {
            const A = AGENTS[me.agent];
            p.abil = AB_KEYS.map((k): AbilView => {
                const a = A.ab[k], X = k === 'X', n = X ? me.ult : me.ab[k], max = X ? a.pts! : (k === 'E' ? a.free! : a.max!);
                const ready = X ? me.ult >= a.pts! : me.ab[k] > 0;
                const p = X ? Math.min(1, me.ult / a.pts!) : k === 'E' && me.ab.E < a.free! ? (me.ab.E > 0 ? 1 : me.eCharge) : n > 0 ? 1 : 0;
                return { key: k, icon: a.icon, pips: X ? `${me.ult}/${a.pts}` : '●'.repeat(Math.max(0, n)) + '○'.repeat(Math.max(0, max - n)), on: ready, ult: X && ready, col: A.color, name: a.name, p: Math.round(p * 50) / 50, cd: k === 'E' ? a.cd : undefined };
            });
            strikeLive.ecd = me.ab.E < A.ab.E.free! ? 1 - me.eCharge : 0;
            this.touchButtons(me);
        } else p.abil = null;
        // reloading, the plant / defuse bar and hints
        if (me) {
            const w = WEAPONS[curWid(me)]!, slot = me.ws.cur;
            p.reload = me.ws.reloadT > 0 ? 'Reloading…' : (!w.melee && slot !== 'melee' && me.mag[slot] === 0 ? (me.res[slot] > 0 ? (touch ? 'Tap R to reload' : 'Press R to reload') : 'Out of ammo') : '');
            const useA = me.ws.useT && !me.dead ? me.ws.useAct : null;
            p.use = useA ? { label: useA === 'plant' ? 'PLANTING THE CORE' : 'DEFUSING' } : null;
            strikeLive.use = useA ? me.ws.useT / (useA === 'plant' ? 4 : 7) : 0;
            const F: Seg = { t: 'F', k: true }, CORE: HSeg = { t: '', ic: SI.core };
            let hint: HSeg[] = [];
            if (C && R && !me.dead && !useA) {
                if (C.state === 'carried' && C.carrier === me) hint = S.siteAt(me.pos) && R.phase === 'live' ? [CORE, { t: 'Hold ' }, F, { t: ' to plant the Core' }] : R.phase === 'buy' ? [CORE, { t: 'You carry the Core' }] : [CORE, { t: 'You carry the Core: take it to site A or B' }];
                else if (C.state === 'planted' && C.pos && S.sideOf(me) === 'def') hint = me.pos.distanceTo(C.pos) < 5.5 ? [CORE, { t: 'Hold ' }, F, { t: ' to defuse' }] : [CORE, { t: `Core planted on ${C.site}: defuse it` }];
                else if (C.state === 'dropped' && S.sideOf(me) === 'atk') hint = [CORE, { t: 'The Core was dropped: walk over it to pick it up' }];
            }
            if (R && R.phase === 'buy' && M.econ && !hint.length) hint = [{ t: 'Buy phase · ' }, { t: 'B', k: true }, { t: ' buy menu' }];
            p.hint = hint;
        } else {
            let hint: HSeg[] = [];
            const CORE: HSeg = { t: '', ic: SI.core };
            if (C && R && M.rounds) {
                const using = (o: Fighter | null) => !!o && !o.dead && o.netUsing;
                if (C.state === 'carried' && C.carrier) hint = [CORE, { t: using(C.carrier) && R.phase === 'live' ? `${C.carrier.name} is planting the Core…` : `${C.carrier.name} carries the Core${C.carrier.dead ? ' (down)' : ''}` }];
                else if (C.state === 'dropped') hint = [CORE, { t: 'The Core is on the ground' }];
                else if (C.state === 'planted') hint = [CORE, { t: `Core planted on ${C.site || '?'}` + (C.defusing && !C.defusing.dead ? ` · ${C.defusing.name} is defusing…` : '') }];
                else if (C.state === 'defused') hint = [CORE, { t: 'The Core was defused' }];
                else if (C.state === 'exploded') hint = [CORE, { t: 'The Core went off' }];
            }
            p.hint = hint; p.reload = ''; p.use = null;
        }
        p.click = !this.watching && !touch && !inp.locked && !S.over && !S.buyOpen && !this.resultsShown;
        // the scoreboard while Tab is held
        p.table = inp.held('sScores') && !this.resultsShown ? this.groups(false) : null;
        // watching: who and how
        if (this.watching) {
            const who: Seg[] = W.mode === 'free' || !fw ? [{ t: 'Free camera' }] : [
                { t: fw.name, c: M.teams ? TEAM_COL[fw.team] : '#ffe9a8' },
                { t: M.teams ? ` · ${TEAM_NAME[fw.team]}${M.rounds ? (S.side[fw.team] === 'atk' ? ' (attack)' : ' (defend)') : ''}` : '' },
                { t: fw.dead ? ' · ' : '' }, ...(fw.dead ? [{ t: 'down', c: '#ff7b7b' }] : []),
                { t: ` · ${W.mode === 'fp' ? 'first person' : 'third person'}` },
            ];
            const k = (t: string): Seg => ({ t, k: true }), x = (t: string): Seg => ({ t });
            const lock = !inp.locked;
            const keys: Seg[] = W.mode === 'free'
                ? [...(lock ? [x('Click to look around · ')] : []), k('WASD'), x(' fly · '), k('Space'), x('/'), k('C'), x(' up/down · '), k('Shift'), x(' fast · '), k('O'), x(' overview · '), k('F'), x(' follow a player · '), k('Tab'), x(' scores · '), k('Esc'), x(' menu')]
                : [...(lock ? [x('Click to look around · ')] : [x('Click / ')]), k('←'), k('→'), x(' switch player · '), k('V'), x(' first/third person · '), k('F'), x(' free camera · '), k('Tab'), x(' scores · '), k('Esc'), x(' menu')];
            p.watch = { who, keys };
        }
        // the results countdown
        if (st.results && st.results.left !== null && Math.ceil(this.resultsLeft) !== st.results.left) p.results = { ...st.results, left: Math.ceil(this.resultsLeft) };
        if (S.buyOpen) this.renderBuy();
        patchHud(p);
        // what moves every frame
        const L2 = strikeLive;
        L2.hit = Math.max(0, L2.hit - dt);
        if (me && !this.watching) {
            const w = WEAPONS[curWid(me)]!, spread = S.spreadNow(me);
            const gap = 2 + spread * innerHeight / (2 * Math.tan(this.camera.fov * Math.PI / 360));
            L2.gap = me.dead || (w.scope && me.ws.ads > 0.6) || S.buyOpen ? -1 : gap;
            L2.scope = !!w.scope && me.ws.ads > 0.82 && !me.dead;
            L2.vignette = Math.max(S.hurtT, me.hp < 30 && !me.dead ? 0.35 + Math.sin(this.time * 6) * 0.1 : 0);
            L2.flash = S.flashT > 0 ? Math.min(1, S.flashT / Math.max(0.3, S.flashMax * 0.55)) : 0;
            L2.dark = me.nearT > 0 ? Math.min(0.92, me.nearT * 2) : 0;
            L2.stun = me.stunT > 0 || me.lockT > 0 ? 0.55 : 0;
        }
        void eyeOf;
    }

    /** the touch ability buttons light up when ready; the signature one shows its recharge */
    private touchButtons(me: Fighter): void {
        const A = AGENTS[me.agent];
        for (const k of AB_KEYS) {
            const b = this.buttons['ab' + k]; if (!b) continue;
            const ready = abilityReady(this.sim, me, k as AbKey);
            b.el.classList.toggle('ready', ready);
            if (k === 'E') b.setCooldown(me.ab.E < A.ab.E.free! && me.ab.E === 0 ? 1 - me.eCharge : 0);
            else if (k === 'X') b.setCooldown(ready ? 0 : 1 - me.ult / A.ab.X.pts!, `${me.ult}/${A.ab.X.pts}`);
            else b.setCooldown(me.ab[k as 'C' | 'Q'] > 0 ? 0 : 0.6);
        }
        this.buttons.buy?.show(!this.sim.buyBlocked());
        this.buttons.use?.el.classList.toggle('ready', !!me.ws.useT);
    }

    private onRoundStarted(): void {
        if (this.sim.buyOpen || strikeStore.getState().buy) { this.sim.buyOpen = false; this.toggleBuy(false); }
        this.fx.clear();
        this.spec = null;
        const me = this.sim.me;
        if (me) { this.setLook(this.sim.aim.yaw, this.sim.aim.pitch); this.adsHeld = false; }
    }

    // ---------- done ----------
    private cleanup(): void {
        if (!this.engine) return;
        this.unbindKeys();
        if (this.engine.input.locked) document.exitPointerLock();
        this.engine = null;
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        for (const off of this.offs) off();
        this.offs = [];
        this.cleanup();
        for (const v of this.views) v.dispose();
        this.views = [];
        this.fx.dispose();
        this.vm.dispose();
        this.sky?.dispose(); this.sky = null;
        for (const m of this.world?.meshes ?? []) { m.geometry.dispose(); }
        this.mapGroup.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry) m.geometry.dispose(); });
        this.lib.dispose();
        this.sun.shadow.map?.dispose();
        this.scene.onAfterRender = () => {};
        resetStrikeHud();
        Object.assign(this.cheat, noCheats());
        for (const k of Object.keys(strikeActions) as (keyof typeof strikeActions)[]) (strikeActions as unknown as Record<string, () => void>)[k] = () => {};
    }
}

export const MODE_NAME = (id: keyof typeof MODES): string => MODES[id].name;
export const MAP_NAME = (id: keyof typeof MAP_INFO): string => MAP_INFO[id].name;
