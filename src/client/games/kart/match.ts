// A Wobble Kart match: its own scene (track, lights, sky, karts), the chase camera, your controls, the
// network (your kart's state 30 times a second, events reliable), and the HUD feed. One class runs all four
// ways: alone against bots, online as the sim (it also drives the bots and closes the race), online as a
// player, and watching (draws everything, sends nothing). Each racer drives a car (cars.ts): yours comes from your
// garage (garage.ts, kept with ctx.save), the bots' from the roster, everyone else's from their state frames. The
// garage screen opens on the grid when racing alone (the lights wait) and on the results card; a finished race pays
// kart coins.

import * as THREE from 'three';
import { Sky, fixAvatar, nameTag, disposeSprite, type AvatarConfig, type Engine, type QualitySpec, type QualityTier, type Scene, type TouchButton } from '../../engine';
import { angLerp, clamp, lerp, pick } from '../../engine/math';
import { MaterialLib } from '../../engine/materials';
import type { Json } from '../../../shared/protocol';
import type { Cheat, MatchContext } from '../types';
import { botInput } from './bots';
import { KartAudio } from './audio';
import {
    COUNTDOWN, ITEMS, KN, KTHEME, KX, KZ, LAST_CALL, LOAD_GRACE, RESULTS_DELAY, RESULTS_HOLD, SPEED_NAME, SURFACE, TIER_COL, TRACK_LIGHT,
    isTrack, kTime, ordinal, type DiffId, type SpeedId, type TrackId,
} from './constants';
import { KartFx } from './fx';
import { pickItem } from './items';
import { buildKartModel, disposeKartModel, type KartModel } from './models';
import { CARS, CAR_IDS, carBars, carById, type CarId } from './cars';
import { loadCarModels } from './carModels';
import { SAVE_KEY, addCoins, buyCar, parseGarage, raceEarnings, resolveCar, saveGarage, selectCar, type Garage } from './garage';
import { decodeStates, encodeStates, parseMsg, r2, v3, type KartMsg } from './net';
import { NO_INPUT, Race, type KartInput, type Racer, type RaceHooks, type RaceSound } from './race';
import { RemoteKart, stateOf } from './remote';
import { buildKartRoster, readEntry, type KartEntry } from './roster';
import { buildScenery, type Scenery } from './scenery';
import { initialHud, kartHud, type GarageView, type KartResults, type MapDot } from './store';
import { ICONS, svgIcon } from '../../icons';
import i_cam from '@phosphor-icons/core/fill/video-camera-fill.svg?raw';
import i_drift from '@phosphor-icons/core/fill/tire-fill.svg?raw';
import i_item from '@phosphor-icons/core/fill/gift-fill.svg?raw';
import i_brake from '@phosphor-icons/core/fill/hand-palm-fill.svg?raw';
import { getTrack, wrap, type Track } from './track';

const V3 = THREE.Vector3;
const SEND_DT = 1 / 30;

/** how a racer is drawn (the race itself knows nothing of this) */
interface View {
    m: KartModel;
    tag: THREE.Sprite | null;
    steerVis: number; lean: number; spinVis: number; wheelRot: number; prevH: number;
    /** where it was drawn at the last step, for drawing between steps */
    lastPos: THREE.Vector3; lastH: number;
    curPos: THREE.Vector3; curH: number;
}

export interface KartCfg { track: TrackId; speed: SpeedId; racers: number; diff: DiffId; laps: number }

export function readCfg(cfg: Record<string, Json>): KartCfg {
    const laps = Number(cfg.laps);
    return {
        track: isTrack(cfg.track) ? cfg.track : 'sunset',
        speed: (['normal', 'fast', 'insane'] as const).includes(cfg.speed as SpeedId) ? cfg.speed as SpeedId : 'fast',
        racers: [4, 6, 8].includes(Number(cfg.racers)) ? Number(cfg.racers) : 8,
        diff: (['easy', 'normal', 'hard'] as const).includes(cfg.diff as DiffId) ? cfg.diff as DiffId : 'normal',
        laps: [2, 3, 5].includes(laps) ? laps : 3,
    };
}

export class KartMatch implements Scene {
    readonly scene = new THREE.Scene();
    readonly camera = new THREE.PerspectiveCamera(70, 1, 0.1, 2000);
    readonly cfg: KartCfg;
    readonly track: Track;
    race!: Race;
    private entries: KartEntry[];
    private views: View[] = [];
    private engine!: Engine;
    private lib = new MaterialLib();
    private sky: Sky;
    private sun = new THREE.DirectionalLight('#fff3dc', 2.4);
    private hemi = new THREE.HemisphereLight('#e3f2ff', '#6b7a5a', 0.85);
    private fog: THREE.Fog;
    private env: THREE.WebGLRenderTarget | null = null;
    private scenery: Scenery | null = null;
    private fx: KartFx | null = null;
    private audio: KartAudio | null = null;
    private headlight: THREE.SpotLight | null = null;
    private oilMeshes = new Map<string, THREE.Mesh>();
    private orbMeshes = new Map<string, THREE.Mesh>();
    private oilGeo = new THREE.CircleGeometry(2.8, 20);
    private orbGeo = new THREE.SphereGeometry(1, 18, 14);
    private oilMat = new THREE.MeshStandardMaterial({ color: '#141418', roughness: 0.1, metalness: 0.6 });
    private orbMat = new THREE.MeshStandardMaterial({ color: '#3bb2ff', emissive: '#1e88ff', emissiveIntensity: 1.2, roughness: 0.2 });
    private offs: (() => void)[] = [];
    private buttons: TouchButton[] = [];
    private built = false;
    private started = false;
    // camera
    private cam = { pos: new V3(), shake: 0, punch: 0 };
    private camMode: 'follow' | 'high' = 'follow';
    // my controls
    private prevDrift = false;
    private padItemPrev = false;
    private autoGas: boolean;
    // the race flow
    private resultsT = 0;
    private resultsShown = false;
    private statted = false;
    private over = false;
    private overT = 0;
    private ended = false;
    private sendT = 0;
    private playSecs = 0;
    private msgT = 0;
    private msgId = 0;
    private simT = 0;
    private lightsHideT = 0;
    private lightsN = 0;
    private lastScreech = 0;
    // admin powers that stay on (see cheats())
    private cheat = { boost: false, items: false, armor: false, ghost: false, freeze: false };
    /** an admin power was used this race: it pays nothing */
    private cheated = false;
    // the garage: my coins and cars, the lobby's car pick, whether its screen is open
    private garage: Garage;
    private carPick: Json | undefined;
    private garageOpen = false;
    private garageNote = '';
    private disposed = false;

    constructor(readonly ctx: MatchContext) {
        this.cfg = readCfg(ctx.cfg);
        this.track = getTrack(this.cfg.track);
        this.entries = ctx.roster.map(readEntry);
        const mine = this.entries.find((e) => e.id === ctx.me && !e.bot);
        this.autoGas = !!(mine?.pick && (mine.pick as Record<string, Json>).autoGas === true);
        // my car: the lobby's pick if I own it, else my garage's
        this.garage = ctx.watching ? parseGarage(null) : parseGarage(ctx.load(SAVE_KEY));
        this.carPick = (mine?.pick as Record<string, Json> | undefined)?.car;
        if (mine && !ctx.watching) mine.car = resolveCar(this.garage, this.carPick);
        const L = TRACK_LIGHT[this.track.def.theme];
        this.fog = new THREE.Fog(L.fog, L.near, L.far);
        this.scene.fog = this.fog;
        this.scene.add(this.hemi, this.sun, this.sun.target);
        this.sun.castShadow = true;
        Object.assign(this.sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 1, far: 400 });
        this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.05;
        this.sky = new Sky(this.scene);
        this.newRace();
        if (ctx.mesh) this.offs.push(ctx.mesh.on('message', (from, d) => this.onMessage(from, d)));
    }

    get online(): boolean { return !!this.ctx.mesh; }
    get me(): Racer | null { return this.race.me; }
    /** the kart the camera follows */
    get focus(): Racer { return this.race.focus ?? this.race.racers[0]; }

    // ---------- building a race ----------
    private newRace(): void {
        const ctx = this.ctx, watching = ctx.watching, sim = ctx.isSim() && !watching;
        const race = new Race(this.track, this.cfg.laps, this.cfg.speed, this.hooks());
        race.hzPrefix = ctx.me;
        this.entries.forEach((e) => {
            const human = !e.bot, mine = human && e.id === ctx.me && !watching;
            const local = mine || (!human && sim);
            const k = race.addRacer({ id: e.id, name: String(e.name || 'Racer').slice(0, 24), color: e.color, human, mine, local, skill: e.skill, charge: e.charge, items: e.items, car: e.car });
            if (!local) k.remote = new RemoteKart();
        });
        race.focus = race.me ?? race.racers.find((k) => k.human) ?? race.racers[0];
        this.race = race;
        if (this.built) this.buildKarts();
    }

    private buildKarts(): void {
        for (const v of this.views) this.disposeView(v);
        this.views = this.race.racers.map((k) => this.makeView(k));
        if (this.track.def.theme === 'neon') {
            // real headlights so the road ahead lights up as you drive
            this.headlight ??= new THREE.SpotLight('#dfe8ff', 420, 110, 0.55, 0.6, 1.6);
            this.headlight.position.set(0, 2.2, 3.5); this.headlight.target.position.set(0, 0, 40);
            this.attachHeadlight();
        }
        const pk = this.focus; this.cam.pos.copy(pk.pos).add(new V3(Math.sin(pk.h) * 20, 8, Math.cos(pk.h) * 20));
    }

    private makeView(k: Racer): View {
        const m = buildKartModel(k.color, this.avatarFor(k), String(k.ridx + 1), this.scene, k.car);
        let tag: THREE.Sprite | null = null;
        if (!k.mine) { tag = nameTag(k.name); tag.scale.set(7, 0.88, 1); tag.position.y = k.car === 'monster' ? 9 : 6.6; m.root.add(tag); }
        m.root.position.copy(k.pos); m.root.rotation.y = k.h;
        return { m, tag, steerVis: 0, lean: 0, spinVis: 0, wheelRot: 0, prevH: k.h, lastPos: k.pos.clone(), lastH: k.h, curPos: k.pos.clone(), curH: k.h };
    }

    /** draw racer k again (its car changed, or the car models arrived), keeping where it's drawn */
    private rebuildView(k: Racer): void {
        const old = this.views[k.ridx]; if (!old) return;
        const v = this.makeView(k);
        v.lastPos.copy(old.lastPos); v.curPos.copy(old.curPos); v.lastH = old.lastH; v.curH = old.curH; v.wheelRot = old.wheelRot;
        v.m.root.position.copy(old.m.root.position); v.m.root.rotation.y = old.m.root.rotation.y; v.m.root.visible = old.m.root.visible;
        this.disposeView(old);
        this.views[k.ridx] = v;
        if (k === this.focus) this.attachHeadlight();
    }

    /** every kart whose drawing doesn't show its car yet (the models just arrived, or a car changed) */
    private refreshCars(): void {
        if (this.disposed || !this.built) return;
        for (const k of this.race.racers) { const v = this.views[k.ridx]; if (v && v.m.car !== k.car) this.rebuildView(k); }
    }

    private attachHeadlight(): void {
        const h = this.headlight, v = this.views[this.focus.ridx];
        if (!h || !v) return;
        v.m.root.add(h); v.m.root.add(h.target);
    }

    /** players look like themselves; bots look like the roster says (the same on every screen) */
    private avatarFor(k: Racer): AvatarConfig {
        const e = this.entries[k.ridx];
        return !k.human && e?.av ? fixAvatar(e.av) : this.ctx.avatarOf(k.id);
    }

    private disposeView(v: View): void {
        if (this.headlight && this.headlight.parent === v.m.root) { v.m.root.remove(this.headlight); v.m.root.remove(this.headlight.target); }
        if (v.tag) disposeSprite(v.tag);
        disposeKartModel(v.m);
    }

    // ---------- Scene ----------
    enter(engine: Engine): void {
        this.engine = engine;
        if (!this.built) {
            this.built = true;
            const lite = engine.quality === 'low';
            this.scenery = buildScenery(this.track, this.lib, lite);
            this.scene.add(this.scenery.group);
            this.fx = new KartFx(this.scene, lite ? 400 : 1000, lite ? 80 : 160);
            this.audio = new KartAudio(engine.sound);
            this.makeEnv(engine.renderer);
            this.buildKarts();
            // the cars' models: until they arrive, every car is drawn as the kart
            void loadCarModels().then(() => this.refreshCars());
        }
        this.bindInput();
        kartHud.setState({ ...initialHud(), on: true, watching: this.ctx.watching, map: this.scenery!.map, touch: engine.input.touch.visible,
            trackName: `${this.track.def.name} · ${(this.track.len / 1000 * 1.6).toFixed(1)} km · ${SPEED_NAME[this.cfg.speed]}`,
            lights: 0, lap: `LAP 1/${this.cfg.laps}`, cam: 'Chase',
            onAgain: this.online ? null : () => this.again(),
            onTown: () => this.toTown(),
            onNext: (d) => this.switchFollow(d),
            onGarage: (open) => this.openGarage(open),
            onBuy: (id) => this.buy(id),
            onDrive: (id) => this.drive(id) });
    }

    exit(): void { this.unbindInput(); this.audio?.dispose(); }

    start(): void {
        this.started = true;
        this.lightsN = 0;
    }

    bloom(): readonly [number, number] { return TRACK_LIGHT[this.track.def.theme].bloom; }

    onQuality(_q: QualityTier, spec: QualitySpec): void {
        const sz = spec.shadowSize;
        if (this.sun.shadow.mapSize.x !== sz) { this.sun.shadow.mapSize.set(sz, sz); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; }
        const L = TRACK_LIGHT[this.track.def.theme], k = spec.shadows ? 1 : 0.7;   // low: a shorter draw distance
        this.fog.near = L.near * k; this.fog.far = L.far * k;
    }

    /** a tiny scene (sky gradient + sun, or a ring of neon blobs) baked into an environment map for reflections */
    private makeEnv(renderer: THREE.WebGLRenderer): void {
        const theme = this.track.def.theme, L = TRACK_LIGHT[theme], es = new THREE.Scene();
        const skyM = new THREE.ShaderMaterial({
            side: THREE.BackSide, depthWrite: false,
            uniforms: { top: { value: new THREE.Color(L.top).multiplyScalar(L.env) }, bot: { value: new THREE.Color(L.bot).multiplyScalar(L.env) }, gnd: { value: new THREE.Color(L.gnd).multiplyScalar(L.env) } },
            vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
            fragmentShader: 'uniform vec3 top; uniform vec3 bot; uniform vec3 gnd; varying vec3 vP; void main(){ float h = clamp(vP.y * 1.5 + 0.12, 0.0, 1.0); vec3 c = mix(bot, top, pow(h, 0.75)); if (vP.y < -0.02) c = mix(bot * 0.6, gnd, clamp(-vP.y * 4.0, 0.0, 1.0)); gl_FragColor = vec4(c, 1.0); }',
        });
        const parts: THREE.Mesh[] = [new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), skyM)];
        if (theme === 'neon') {
            const cols = ['#ff2bd6', '#00e5ff', '#ffb347', '#8a5cff', '#ff4b6b', '#3bffb0'];
            for (let i = 0; i < 22; i++) { const a = i / 22 * Math.PI * 2, c = new THREE.Color(cols[i % cols.length]).multiplyScalar(5 * L.env); const m = new THREE.Mesh(new THREE.SphereGeometry(3 + (i % 3), 12, 8), new THREE.MeshBasicMaterial({ color: c })); m.position.set(Math.cos(a) * 38, 2 + (i % 4) * 4, Math.sin(a) * 38); parts.push(m); }
        } else {
            const s = new THREE.Mesh(new THREE.SphereGeometry(3.5, 16, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(L.sun).multiplyScalar(30 * L.env) })); s.position.copy(this.sunDir()).multiplyScalar(40); parts.push(s);
        }
        parts.forEach((p) => es.add(p));
        try {
            const pm = new THREE.PMREMGenerator(renderer); this.env = pm.fromScene(es, 0.035); pm.dispose();
            this.scene.environment = this.env.texture;
        } catch { this.env = null; }
        parts.forEach((p) => { p.geometry.dispose(); (p.material as THREE.Material).dispose(); });
    }

    private sunDir(): THREE.Vector3 {
        const L = TRACK_LIGHT[this.track.def.theme], e = L.elev;
        return new V3(Math.cos(L.az) * Math.cos(e), Math.sin(e), Math.sin(L.az) * Math.cos(e)).normalize();
    }

    // ---------- input ----------
    private bindInput(): void {
        const inp = this.engine.input;
        inp.bind('kGas', ['KeyW', 'ArrowUp']); inp.bind('kBrake', ['KeyS', 'ArrowDown']);
        inp.bind('kLeft', ['KeyA', 'ArrowLeft']); inp.bind('kRight', ['KeyD', 'ArrowRight']);
        inp.bind('kDrift', ['Space']); inp.bind('kItem', ['ShiftLeft', 'ShiftRight', 'KeyE', 'KeyX']);
        inp.bind('kLook', ['KeyQ']); inp.bind('kReset', ['KeyR']);
        inp.bind('wCam', ['KeyV', 'KeyC']); inp.bind('kAgain', ['Enter', 'NumpadEnter']); inp.bind('kGarage', ['KeyG']);
        this.offs.push(inp.onPress('kGarage', () => this.openGarage(!this.garageOpen)));
        // the results card: Enter races again (alone)
        this.offs.push(inp.onPress('kAgain', () => { const r = kartHud.getState().results; if (r?.again) this.again(); }));
        inp.wantLock = false;
        const T = inp.touch;
        for (const b of ['jump', 'use', 'sprint', 'zoomIn', 'zoomOut']) T.showBuiltIn(b, false);
        if (this.ctx.watching) {
            this.buttons.push(T.addButton({ action: 'wNextT', svg: svgIcon(ICONS.caretRight), big: true, className: 'kart-tb kart-tb-w' }), T.addButton({ action: 'wPrevT', svg: svgIcon(ICONS.caretLeft), className: 'kart-tb kart-tb-w' }), T.addButton({ action: 'wCam', svg: svgIcon(i_cam), className: 'kart-tb kart-tb-w' }));
            this.offs.push(inp.onPress('wNextT', () => this.switchFollow(1)), inp.onPress('wPrevT', () => this.switchFollow(-1)));
        } else {
            this.buttons.push(T.addButton({ action: 'kDrift', svg: svgIcon(i_drift), big: true, className: 'kart-tb kart-tb-drift' }), T.addButton({ action: 'kItem', svg: svgIcon(i_item), className: 'kart-tb kart-tb-item' }), T.addButton({ action: 'kBrake', svg: svgIcon(i_brake), className: 'kart-tb kart-tb-brake' }));
        }
        if (this.ctx.watching) {
            // watching: ← → (or A D) / click switch who you follow, V the camera
            this.offs.push(
                inp.onPress('kRight', () => this.switchFollow(1)), inp.onPress('kLeft', () => this.switchFollow(-1)),
                inp.onPress('mouse0', () => { if (!kartHud.getState().results) this.switchFollow(1); }), inp.onPress('mouse2', () => { if (!kartHud.getState().results) this.switchFollow(-1); }),
                inp.onPress('wCam', () => this.toggleCam()),
            );
        }
    }

    private unbindInput(): void {
        const inp = this.engine?.input; if (!inp) return;
        for (const a of ['kGas', 'kBrake', 'kLeft', 'kRight', 'kDrift', 'kItem', 'kLook', 'kReset', 'wCam', 'kAgain', 'kGarage']) inp.unbind(a);
        for (const b of this.buttons) b.remove();
        this.buttons = [];
        for (const b of ['jump', 'sprint', 'zoomIn', 'zoomOut']) inp.touch.showBuiltIn(b, true);
    }

    private readInput(): KartInput & { use: boolean } {
        const inp = this.engine.input;
        let steer = (inp.held('kRight') ? 1 : 0) - (inp.held('kLeft') ? 1 : 0);
        const touch = inp.touch.visible;
        let gas = inp.held('kGas') || this.autoGas || touch, brake = inp.held('kBrake');
        let drift = inp.held('kDrift');
        let use = inp.pressed('kItem');
        const sx = inp.touch.stick.x;
        if (sx) steer = clamp(sx * 1.4, -1, 1);
        const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
        for (const gp of pads || []) {
            if (!gp) continue;
            const ax = gp.axes[0] || 0; if (Math.abs(ax) > 0.15) steer = ax;
            const b = (i: number) => !!(gp.buttons[i] && (gp.buttons[i].pressed || gp.buttons[i].value > 0.3));
            if (b(0) || b(7)) gas = true; if (b(1) || b(6)) brake = true; if (b(5) || b(4)) drift = true;
            if (b(2) && !this.padItemPrev) use = true; this.padItemPrev = b(2);
        }
        if (!inp.enabled) { steer = 0; gas = this.autoGas || touch; brake = false; drift = false; use = false; }
        if (gas && brake) gas = false;
        const driftDown = drift && !this.prevDrift; this.prevDrift = drift;
        return { gas, brake, steer, drift, driftDown, use };
    }

    // ---------- one step ----------
    fixedUpdate(dt: number): void {
        if (!this.started || !this.built) return;
        const race = this.race, ctx = this.ctx;
        this.simT += dt;
        // where each kart was drawn at the last step, for drawing between steps
        for (const v of this.views) { v.lastPos.copy(v.curPos); v.lastH = v.curH; }
        // alone, the lights wait while the garage is open on the grid
        if (this.garageOpen && !this.online && race.phase === 'countdown') return;
        // online, everyone's clock is the server's: the countdown and race time agree on every screen
        if (this.online && ctx.room) {
            const el = this.elapsed();
            if (race.phase === 'countdown') race.cd = COUNTDOWN - Math.max(0, el) + dt;
            else race.raceT = el - COUNTDOWN - dt;
        }
        const my = ctx.watching || !race.me ? NO_INPUT : this.readInput();
        if (race.me && race.phase === 'race' && this.engine.input.pressed('kReset')) race.reset(race.me);
        const now = performance.now() / 1000;
        if (ctx.mesh) {
            // draw other karts half a round trip further on, so they're where they are now (bots come from the sim)
            const sim = ctx.net?.rooms.current?.sim ?? ctx.room?.sim ?? '';
            for (const k of race.racers) if (k.remote) k.remote.lead = Math.min(0.15, ctx.mesh.ping(k.human ? k.id : sim) / 2000);
        }
        if (!ctx.watching) this.applyCheats(dt);
        race.step(dt, my, now, (k, d) => (this.cheat.freeze && !k.human ? NO_INPUT : botInput(race, k, d)));
        if (race.phase !== 'countdown' && !ctx.watching) this.playSecs += dt;
        this.audioStep(dt, my);
        if (this.online && !ctx.watching) this.netTick(dt);
        if (this.online && ctx.isSim() && !ctx.watching) this.simTick();
        // the results: yours come up a moment after you finish; online, everyone's go up when the race is over
        if (this.resultsT > 0) { this.resultsT -= dt; if (this.resultsT <= 0) this.showResults(); }
        if (this.over) {
            this.overT -= dt;
            if (!this.resultsShown && this.resultsT <= 0) this.showResults();
            const s = kartHud.getState().results;
            if (s && s.back !== Math.max(0, Math.ceil(this.overT))) kartHud.setState({ results: { ...s, back: Math.max(0, Math.ceil(this.overT)) } });
            if (this.overT <= 0 && ctx.isSim() && !ctx.watching && !this.ended) { this.ended = true; ctx.end(this.endRes()); }
        }
        this.stepViews(dt);
        this.lightsHideT = Math.max(0, this.lightsHideT - dt);
    }

    /** online: seconds since everyone's countdown began (the server's clock) */
    private elapsed(): number {
        const ctx = this.ctx;
        return ctx.room && ctx.net ? (ctx.net.serverNow() - ctx.room.at) / 1000 - LOAD_GRACE : 0;
    }

    /** the results everyone gets in the end (onEnd isn't used by kart, but the server keeps it) */
    private endRes(): Json {
        return { rows: this.race.results().map((k) => [k.name, k.left ? -1 : r2(this.race.estimate(k))]) };
    }

    private audioStep(dt: number, inp: KartInput): void {
        const A = this.audio!, S = this.engine.sound, race = this.race, P = this.focus;
        if (race.phase === 'countdown') { S.engine(true, 0, { kind: 'kart', throttle: inp.gas ? 1 : 0 }); return; }
        const sp = Math.abs(P.speed);
        S.engine(true, sp * 0.8 + (P.boostT > 0 ? 20 : 0), { kind: 'kart', throttle: inp.gas ? 1 : 0 });
        A.windSet(clamp((sp - race.top * 0.3) / (race.top * 1.1), 0, 1));
        if (P.drifting && Math.floor(race.raceT * 8) !== Math.floor((race.raceT - dt) * 8) && this.lastScreech !== Math.floor(race.raceT * 8)) { this.lastScreech = Math.floor(race.raceT * 8); A.screech(P.tier); }
    }

    // ---------- what the race tells us ----------
    private hooks(): RaceHooks {
        return {
            fx: (p, v, life, size, color, grav, grow) => this.fx?.add(p, v, life, size, color, grav, grow),
            sound: (s, k, v) => this.sound(s, k, v),
            shake: (k, a) => { if (k.mine) this.cam.shake = Math.max(this.cam.shake, a); },
            punch: (k) => { if (k.mine) this.cam.punch = 1; },
            lap: (k) => this.onLap(k),
            finished: (k) => this.onFinished(k),
            boxTaken: (b, k) => {
                this.boxBurst(b);
                if (this.online && k.local && !this.ctx.watching) this.send({ k: 'box', b });
            },
            oil: (o) => { if (this.online && !this.ctx.watching) this.send({ k: 'oil', id: o.id, p: v3(o.p), i: o.idx }); },
            orb: (o) => { if (this.online && !this.ctx.watching) this.send({ k: 'orb', id: o.id, p: v3(o.p), v: v3(o.v), i: o.idx, o: o.owner }); },
            hazardGone: (id) => { if (this.online && !this.ctx.watching) this.send({ k: 'hz', id }); },
            go: () => {
                this.audio!.startMusic();
                this.setGantry(4);
                if (this.online && this.elapsed() > COUNTDOWN + 0.5) return;   // came in late: the race is already on
                this.audio!.beep(true); this.msg('GO!', '', 1);
                this.lightsHideT = 0.9; this.lightsN = 4;
                if (this.race.rocket) this.msg('GO!', 'Rocket start!', 1.2);
            },
            countdownLight: (n) => {
                this.lightsN = n; this.setGantry(n);
                if (n > 0 && n < 4) this.audio!.beep(false);
            },
        };
    }

    private sound(s: RaceSound, k: Racer | null, v?: number): void {
        const A = this.audio; if (!A) return;
        const mine = !!k && k.mine, any = v === 1;
        const near = (d: number) => !!k && k.pos.distanceTo(this.focus.pos) < d;
        switch (s) {
            case 'boost': if (mine || any) A.boost(); break;
            case 'tier': if (mine) A.tier(v ?? 1); break;
            case 'bump': if (mine) A.bump(v ?? 1); break;
            case 'land': if (mine) this.engine.sound.land(); break;
            case 'box': if (mine) A.box(); break;
            case 'tick': if (mine) A.tick(); break;
            case 'hit': if (mine || near(60)) A.hit(); break;
            case 'pop': if (mine || any) A.pop(); break;
            case 'drop': if (mine) A.drop(); break;
            case 'shoot': A.shoot(); break;
            case 'wallTick': A.tick(); break;
        }
    }

    private onLap(k: Racer): void {
        const race = this.race;
        if (!k.mine) return;
        if (k.finished) return;   // the finish has its own message
        if (k.lap === race.laps - 1 && race.laps > 1) { this.msg('FINAL LAP!', '', 1.8); this.audio!.fast = true; this.audio!.finalLap(); }
        else if (k.lap >= 1) this.msg(`LAP ${k.lap + 1}`, kTime(k.laps[k.laps.length - 1]), 1.4);
    }

    private onFinished(k: Racer): void {
        const race = this.race;
        if (k.local && this.online && !this.ctx.watching) this.send({ k: 'fin', i: k.ridx, t: Math.round(k.finishT * 1000) / 1000 });
        if (k.mine) {
            const place = race.racers.filter((o) => o.finished && !o.left).length;
            this.msg('FINISH!', `${place}${ordinal(place)} place · ${kTime(k.finishT)}`, 3);
            race.phase = 'done'; this.resultsT = RESULTS_DELAY; this.audio!.stopMusic();
            if (place === 1) {
                this.engine.sound.win();
                for (let i = 0; i < 80; i++) this.fx!.add(k.pos.clone().add(new V3(0, 6, 0)), new V3((Math.random() - 0.5) * 30, 15 + Math.random() * 20, (Math.random() - 0.5) * 30), 2.5, 0.6, pick(['#ff2d55', '#ffcc00', '#34c759', '#0a84ff', '#bf5af2']), 18);
            } else this.engine.sound.spawn();
        }
        if (this.resultsShown) this.showResults();
    }

    private msg(text: string, sub: string, dur = 1.6): void {
        this.msgT = dur;
        kartHud.setState({ msg: text ? { id: ++this.msgId, text, sub } : null });
    }

    private setGantry(n: number): void {
        const L = this.scenery?.lights; if (!L) return;
        L.forEach((l, i) => { l.material.emissive.set(n === 4 ? '#19e04a' : '#ff1a1a'); l.material.emissiveIntensity = n === 4 || i < n ? 2 : 0; });
    }

    private boxBurst(b: number): void {
        const p = this.race.boxPos(b);
        for (let i = 0; i < 14; i++) this.fx?.add(p, new V3((Math.random() - 0.5) * 16, Math.random() * 12, (Math.random() - 0.5) * 16), 0.7, 0.5, pick(['#ff5ea8', '#ffd23f', '#3bd1ff', '#ffffff']), 20);
    }

    // ---------- the network ----------
    private send(m: KartMsg): void { this.ctx.mesh?.send(m as unknown as Json, { reliable: true }); }

    private netTick(dt: number): void {
        this.sendT += dt;
        if (this.sendT < SEND_DT - 1e-6) return;
        this.sendT = 0;
        const t = performance.now() / 1000, list = this.race.racers.filter((k) => k.local && !k.left).map((k) => stateOf(k, t));
        if (list.length) this.ctx.mesh!.send(encodeStates(list, t * 1000), { reliable: false });
    }

    /** the sim closes the race once every player has finished, or LAST_CALL seconds after the first one did */
    private simTick(): void {
        const race = this.race;
        if (this.over || race.phase === 'countdown') return;
        const hum = race.racers.filter((k) => k.human && !k.left), done = hum.filter((k) => k.finished);
        const firstT = done.length ? Math.min(...done.map((k) => k.finishT)) : 0;
        if ((hum.length && done.length === hum.length) || (done.length && race.raceT - firstT > LAST_CALL)) {
            this.send({ k: 'over' });
            this.raceOver();
        }
    }

    private raceOver(): void {
        if (this.over) return;
        this.over = true; this.overT = RESULTS_HOLD;
    }

    private onMessage(from: string, d: Json | Uint8Array): void {
        const race = this.race, now = performance.now() / 1000;
        if (d instanceof Uint8Array) {
            const list = decodeStates(d); if (!list) return;
            for (const s of list) {
                const k = race.racers[s.ridx];
                if (!k || k.local || k.left || !k.remote) continue;
                if (k.human ? k.id !== from : from !== this.ctx.simId()) continue;   // only a kart's own driver moves it, and the sim the bots
                if (!k.remote.last) { k.pos.set(s.x, s.y, s.z); k.h = s.h; const v = this.views[k.ridx]; if (v) { v.curPos.copy(k.pos); v.lastPos.copy(k.pos); v.curH = v.lastH = k.h; } }
                k.remote.push(s, now, from);
                // the car it really drives (a player's garage, or the sim's bots)
                const car = s.car !== undefined ? CAR_IDS[s.car] : undefined;
                if (car && car !== k.car) { race.setCar(k, car); this.rebuildView(k); }
            }
            return;
        }
        const m = parseMsg(d); if (!m) return;
        this.apply(m);
    }

    private apply(m: KartMsg): void {
        const race = this.race;
        switch (m.k) {
            case 'oil': race.addOil(m.id, new V3(...m.p), m.i); break;
            case 'orb': race.addOrb(m.id, new V3(...m.p), new V3(...m.v), m.i, m.o); break;
            case 'hz': race.removeHazard(m.id); break;
            case 'box': if (race.boxActive[m.b]) { race.takeBox(m.b); this.boxBurst(m.b); } break;
            case 'fin': { const k = race.racers[m.i]; if (k && !k.local && !k.finished && !k.left) race.finish(k, m.t); break; }
            case 'over': this.raceOver(); break;
            case 'snap': {
                for (const [i, t] of m.fin) { const k = race.racers[i]; if (k && !k.finished) race.finish(k, t); }
                for (const i of m.left) { const k = race.racers[i]; if (k) race.remove(k); }
                for (const b of m.box) race.takeBox(b);
                for (const o of m.oil) race.addOil(o.id, new V3(...o.p), o.i, o.life);
                for (const o of m.orb) race.addOrb(o.id, new V3(...o.p), new V3(...o.v), o.i, o.o);
                if (m.over) this.raceOver();
                if (this.focus.left) this.switchFollow(1);
                break;
            }
        }
    }

    // ---------- people coming and going ----------
    onPeerLeft(id: string): void {
        const race = this.race;
        for (const k of race.racers) if (k.human && k.id === id && !k.left) {
            race.remove(k);
            const v = this.views[k.ridx]; if (v) v.m.root.visible = false;
            this.msgT = 1.6;
            kartHud.setState({ msg: { id: ++this.msgId, text: '', sub: `${k.name} left the race` } });
            if (this.focus === k) this.switchFollow(1);
        }
    }

    onSimChange(_sim: string, mine: boolean): void {
        if (this.ctx.watching) return;
        for (const k of this.race.racers) {
            if (k.human || k.left) continue;
            if (mine && !k.local) this.race.adopt(k);
            else if (!mine && k.local) { k.local = false; k.remote = new RemoteKart(); }
        }
    }

    onWatcher(id: string): void {
        const race = this.race;
        const snap: KartMsg = {
            k: 'snap',
            fin: race.racers.filter((k) => k.finished && !k.left).map((k) => [k.ridx, Math.round(k.finishT * 1000) / 1000]),
            left: race.racers.filter((k) => k.left).map((k) => k.ridx),
            box: race.boxActive.map((a, i) => (a ? -1 : i)).filter((i) => i >= 0),
            oil: race.oils.slice(-30).map((o) => ({ id: o.id, p: v3(o.p), i: o.idx, life: r2(o.life) })),
            orb: race.orbs.map((o) => ({ id: o.id, p: v3(o.p), v: v3(o.v), i: o.idx, o: o.owner })),
            over: this.over,
        };
        this.ctx.mesh?.send(snap as unknown as Json, { to: id, reliable: true });
    }

    // ---------- watching ----------
    private switchFollow(dir: number): void {
        const race = this.race;
        if (!this.ctx.watching) return;
        const on = race.racers.filter((k) => !k.left), L = [...(on.length ? on : race.racers)].sort((a, b) => a.place - b.place);
        if (!L.length) return;
        const j = L.indexOf(this.focus), next = L[j < 0 ? 0 : (j + dir + L.length) % L.length];
        if (next === this.focus) return;
        race.focus = next;
        this.attachHeadlight();
        this.cam.pos.copy(next.pos).add(new V3(-Math.sin(next.h) * 13, 7, -Math.cos(next.h) * 13));
        this.engine?.sound.click();
    }

    private toggleCam(): void {
        this.camMode = this.camMode === 'follow' ? 'high' : 'follow';
        kartHud.setState({ cam: this.camMode === 'follow' ? 'Chase' : 'High' });
        this.engine.sound.click();
    }

    // ---------- results ----------
    private showResults(): void {
        const race = this.race, ctx = this.ctx, P = race.me;
        const rows = race.results(), win = rows[0];
        const img = (k: Racer) => { try { return this.engine.thumbnails.avatar(this.avatarFor(k), 'head', 64); } catch { return ''; } };
        const est = (k: Racer) => race.estimate(k);
        let res: KartResults;
        if (!P) {
            const t = (k: Racer, i: number) => k.left ? 'left' : i === 0 ? kTime(est(k)) : (k.finished ? '+' : '~ +') + (est(k) - est(win)).toFixed(3);
            res = {
                title: win ? `${win.name} WINS` : 'RACE OVER', sub: `${this.track.def.name} · ${this.cfg.laps} laps` + (!race.racers.some((k) => k.finished && !k.left) ? ' · everyone left the race' : ''),
                rows: rows.map((k, i) => ({ n: i + 1, img: img(k), name: k.name, time: t(k, i), me: false, human: k.human, color: k.color })),
                again: false, back: this.over ? Math.ceil(this.overT) : null, watch: true, earn: null,
            };
        } else {
            const place = rows.indexOf(P) + 1, pt = est(P);
            res = {
                title: place === 1 ? '1st PLACE!' : `${place}${ordinal(place)} PLACE`,
                sub: `${this.track.def.name} · ` + (place === 1 ? `you won in ${kTime(pt)}!` : `${win.name} won · your time ${kTime(pt)}`) + (P.laps.length ? ` · best lap ${kTime(Math.min(...P.laps))}` : ''),
                rows: rows.map((k, i) => ({ n: i + 1, img: img(k), name: k.name, time: k.left ? 'left' : i === 0 ? kTime(est(k)) : '+' + (est(k) - est(win)).toFixed(3), me: k === P, human: k.human, color: k.color })),
                again: !this.online, back: this.over ? Math.ceil(this.overT) : null, watch: false, earn: null,
            };
            if (!this.statted) {
                this.statted = true;
                if (place === 1) ctx.stats({ wins: 1, w_kart: 1 });
                this.payout = this.pay(P, place);
            }
            res.earn = this.payout;
        }
        if (!this.resultsShown) { this.resultsShown = true; if (!P) this.engine.sound.spawn(); }
        kartHud.setState({ results: res });
    }

    /** what this race paid me (worked out once, when my results first show) */
    private payout: KartResults['earn'] = null;

    /** coins for my place: finishing pays in full, a race closed before I got round pays half; admin powers pay nothing */
    private pay(P: Racer, place: number): KartResults['earn'] {
        const race = this.race, humans = race.racers.filter((k) => k.human && !k.left).length;
        if (this.cheated) return { coins: 0, total: this.garage.coins, note: 'Admin powers were on: no coins this race' };
        const full = raceEarnings({ lapLen: this.track.len, laps: race.laps, place, racers: race.racers.length, humans: Math.max(1, humans), diff: this.cfg.diff });
        const done = P.finished && !P.left && P.finishT < 9000, coins = done ? full : Math.max(1, Math.round(full / 2));
        this.garage = addCoins(this.garage, coins);
        this.ctx.save(SAVE_KEY, saveGarage(this.garage));
        const note = !done ? 'Half pay: the race closed before you finished' : humans <= 1 ? 'Racing only bots pays 40%: race people online for more' : '';
        return { coins, total: this.garage.coins, note };
    }

    // ---------- the garage ----------
    /** the Garage button is there alone on the grid and on the results card (not while watching) */
    private garageAllowed(): boolean {
        if (this.ctx.watching || !this.race.me) return false;
        return (!this.online && this.race.phase === 'countdown' && this.started) || !!kartHud.getState().results;
    }

    private garageView(): GarageView {
        const g = this.garage;
        return {
            coins: g.coins, earned: g.earned, note: this.garageNote, holding: !this.online && this.race.phase === 'countdown',
            cars: CARS.map((c) => ({ id: c.id, name: c.name, kind: c.kind, blurb: c.blurb, price: c.price, color: c.color, bars: carBars(c.stats), owned: g.owned.includes(c.id), driving: (this.race.me?.car ?? g.car) === c.id })),
        };
    }

    private openGarage(open: boolean): void {
        if (open && !this.garageAllowed()) return;
        if (open === this.garageOpen) return;
        this.garageOpen = open; this.garageNote = '';
        this.engine?.sound.click();
        kartHud.setState({ garage: open ? this.garageView() : null });
    }

    private buy(id: CarId): void {
        if (!this.garageOpen) return;
        const r = buyCar(this.garage, id), c = carById(id);
        if (r.ok) {
            this.garage = r.g; this.ctx.save(SAVE_KEY, saveGarage(this.garage));
            this.garageNote = `${c.name} is yours!`;
            this.engine?.sound.win();
            this.useCar(c.id);
        } else {
            this.garageNote = r.why === 'coins' ? `${c.name} needs ${c.price - this.garage.coins} more coins` : r.why === 'owned' ? `You already have the ${c.name}` : '';
            this.engine?.sound.click();
        }
        kartHud.setState({ garage: this.garageView() });
    }

    private drive(id: CarId): void {
        if (!this.garageOpen || !this.garage.owned.includes(id)) return;
        this.garage = selectCar(this.garage, id); this.ctx.save(SAVE_KEY, saveGarage(this.garage));
        this.garageNote = `Driving the ${carById(id).name}`;
        this.engine?.sound.click();
        this.useCar(id);
        kartHud.setState({ garage: this.garageView() });
    }

    /** from now on I drive this car: at once if I'm alone on the grid, else from the next race */
    private useCar(id: CarId): void {
        this.carPick = 'garage';
        const e = this.entries.find((x) => !x.bot && x.id === this.ctx.me); if (e) e.car = id;
        const me = this.race.me;
        if (me && !this.online && this.race.phase === 'countdown' && me.car !== id) { this.race.setCar(me, id); this.rebuildView(me); }
    }

    /** solo: the same race again with a fresh grid of bots */
    private again(): void {
        if (this.online) return;
        this.engine.sound.click();
        const ctx = this.ctx, me = this.entries.find((e) => !e.bot);
        if (me) {
            const players = [{ id: me.id, name: me.name, pick: (me.pick ?? {}) as Record<string, Json>, party: null, av: ctx.myAvatar }];
            this.entries = buildKartRoster({ cfg: ctx.cfg, players, seed: (Math.random() * 0x7fffffff) | 0 });
            const mine = this.entries.find((e) => !e.bot); if (mine) mine.car = resolveCar(this.garage, this.carPick);
            ctx.roster.splice(0, ctx.roster.length, ...this.entries);
        }
        for (const id of this.oilMeshes.keys()) this.dropMesh(this.oilMeshes, id);
        for (const id of this.orbMeshes.keys()) this.dropMesh(this.orbMeshes, id);
        this.fx?.clear();
        this.audio?.stopMusic();
        Object.assign(this, { resultsT: 0, resultsShown: false, statted: false, over: false, overT: 0, ended: false, lightsN: 0, payout: null, cheated: false, garageOpen: false });
        this.newRace();
        this.setGantry(0);
        kartHud.setState({ results: null, lights: 0, msg: null, laps: [], garage: null });
    }

    private toTown(): void {
        this.engine.sound.click();
        if (this.online) this.ctx.leave(); else this.ctx.end();
    }

    // ---------- drawing ----------
    /** per-kart animation, once per step (as the old game did) */
    private stepViews(dt: number): void {
        const race = this.race, T = this.track, simT = this.simT, focus = this.focus;
        race.racers.forEach((k, i) => {
            const v = this.views[i]; if (!v) return;
            const m = v.m;
            if (k.left) { m.root.visible = false; return; }
            const driftYaw = k.drifting ? k.driftDir * -0.4 : 0;
            v.spinVis = k.spin > 0 ? v.spinVis + dt * 14 : 0;
            v.steerVis = lerp(v.steerVis, k.drifting ? k.driftDir : clamp((k.h - v.prevH) / Math.max(dt, 1e-3) / -2, -1, 1), Math.min(1, dt * 10)); v.prevH = k.h;
            m.body.rotation.y = lerp(m.body.rotation.y, driftYaw, Math.min(1, dt * 8));
            k.wob = Math.max(0, k.wob - dt * 3);
            v.lean = lerp(v.lean, -v.steerVis * clamp(k.speed / 60, 0, 1) * 0.09, Math.min(1, dt * 8));
            m.body.rotation.z = v.lean + Math.sin(simT * 40) * k.wob * 0.12;
            const t = T.t[k.idx], slope = Math.atan2(T.p[wrap(k.idx + 2)].y - T.p[wrap(k.idx - 2)].y, T.seg * 4);
            m.root.rotation.x = lerp(m.root.rotation.x, k.air ? -clamp(k.vy * 0.012, -0.3, 0.3) : -slope * (Math.sin(k.h) * t.x + Math.cos(k.h) * t.z), Math.min(1, dt * 8));
            k.squash = Math.max(0, k.squash - dt * 4);
            m.body.scale.set(1 + k.squash * 0.12, 1 - k.squash * 0.2, 1);
            m.body.position.y = Math.sin(simT * 30 + k.idx) * 0.04 * clamp(k.speed / 60, 0, 1);
            v.wheelRot += k.speed * dt;
            for (const w of m.wheels) { w.spin.rotation.x = w.dir * v.wheelRot / w.r; if (w.front) w.piv.rotation.y = -v.steerVis * 0.4; }
            const boosting = k.boostT > 0;
            m.flames.forEach((f) => { f.visible = boosting || (k.drifting && k.tier > 0); f.scale.set(1, boosting ? 1.3 + Math.random() * 0.8 : 0.5 + Math.random() * 0.3, 1); f.material.color.set(boosting ? '#ffb347' : TIER_COL[k.tier]); });
            m.shield.visible = k.shieldT > 0; if (m.shield.visible) m.shield.scale.setScalar(1 + Math.sin(simT * 12) * 0.03);
            m.av.body.rotation.z = lerp(m.av.body.rotation.z, v.steerVis * 0.25, Math.min(1, dt * 6));
            v.curPos.copy(k.pos); v.curH = k.h;
            // smoke, sparks and dust near the kart you follow
            if (!(k === focus || k.pos.distanceTo(focus.pos) < 140) || !this.fx) return;
            const back = new V3(-Math.sin(k.h), 0, -Math.cos(k.h)), side = new V3(Math.cos(k.h), 0, -Math.sin(k.h));
            if (k.drifting && !k.air) for (const s of [-1, 1]) {
                const p = k.pos.clone().addScaledVector(back, 2.6).addScaledVector(side, s * 2.4); p.y += 0.4;
                this.fx.add(p, new V3((Math.random() - 0.5) * 3, 1.5 + Math.random() * 2, (Math.random() - 0.5) * 3).addScaledVector(back, 4), 0.25, 0.32, TIER_COL[k.tier], 18);
                if (Math.random() < 0.3) this.fx.add(p, back.clone().multiplyScalar(3).add(new V3(0, 1.2, 0)), 0.5, 0.45, '#d5d8dc', -1, 1.2);
            }
            const ground = T.surfaceAt(k.idx, k.lat);
            if (ground !== 'asphalt' && Math.abs(k.speed) > 15 && !k.air && Math.random() < (ground === T.surface ? 0.25 : 0.6)) this.fx.add(k.pos.clone().addScaledVector(back, 2.5).add(new V3(0, 0.5, 0)), new V3((Math.random() - 0.5) * 3, 2, (Math.random() - 0.5) * 3), 0.6, 0.8, ground === 'grass' ? KTHEME[T.def.theme].dust : SURFACE[ground].dust, 0, 1.4);
            if (boosting && Math.random() < 0.9) this.fx.add(k.pos.clone().addScaledVector(back, 4.6).add(new V3((Math.random() - 0.5), 1.7, 0)), back.clone().multiplyScalar(8), 0.25, 0.55, pick(['#ffb347', '#ffd23f', '#ff6a00']), 0);
        });
    }

    update(dt: number, alpha: number): void {
        if (!this.built) return;
        const race = this.race, simT = this.simT, S = this.scenery!;
        // karts: drawn between their last two steps
        race.racers.forEach((k, i) => {
            const v = this.views[i]; if (!v || k.left) return;
            v.m.root.position.lerpVectors(v.lastPos, v.curPos, alpha);
            v.m.root.rotation.y = angLerp(v.lastH, v.curH, alpha) + v.spinVis;
            if (v.tag) v.tag.visible = this.camera.position.distanceTo(v.m.root.position) > 16;
        });
        // item boxes, pads, balloons, neon
        S.boxes.forEach((b, i) => { b.m.visible = race.boxActive[i]; b.m.rotation.y += dt * 1.6; b.m.rotation.x = Math.sin(simT * 1.3) * 0.3; b.m.position.y = b.base + Math.sin(simT * 2 + b.base) * 0.3; });
        S.boxMat.emissive.setHSL((simT * 0.15) % 1, 0.8, 0.5);
        if (S.padMat.map) S.padMat.map.offset.x -= dt * 2.2;
        for (const bl of S.balloons) { bl.a += dt * bl.sp; bl.g.position.set(KX + Math.cos(bl.a) * bl.r, bl.y + Math.sin(simT * 0.3 + bl.r) * 4, KZ + Math.sin(bl.a) * bl.r); }
        for (const n of S.neon) n.material.emissiveIntensity = 1.25 + Math.sin(simT * 3) * 0.3;
        this.syncHazards(dt);
        this.updateCamera(dt);
        this.applyLight();
        const P = this.focus, sp = Math.abs(P.speed);
        this.fx!.update(dt, race.phase !== 'countdown' ? { pos: this.views[P.ridx]?.m.root.position ?? P.pos, h: P.h, speed: P.speed } : null,
            race.phase !== 'countdown' ? clamp((sp - race.top * 0.45) / (race.top * 0.8), 0, 1) + (P.boostT > 0 ? 0.6 : 0) : 0);
        this.publishHud(dt);
    }

    private syncHazards(dt: number): void {
        const race = this.race;
        const sync = <H extends { id: string; p: THREE.Vector3 }>(list: H[], map: Map<string, THREE.Mesh>, make: () => THREE.Mesh, each?: (m: THREE.Mesh) => void) => {
            const ids = new Set<string>();
            for (const h of list) {
                ids.add(h.id);
                let m = map.get(h.id);
                if (!m) { m = make(); this.scene.add(m); map.set(h.id, m); }
                m.position.copy(h.p); each?.(m);
            }
            for (const id of [...map.keys()]) if (!ids.has(id)) this.dropMesh(map, id);
        };
        sync(race.oils, this.oilMeshes, () => { const m = new THREE.Mesh(this.oilGeo, this.oilMat); m.rotation.x = -Math.PI / 2; return m; });
        sync(race.orbs, this.orbMeshes, () => new THREE.Mesh(this.orbGeo, this.orbMat), (m) => { m.rotation.y += dt * 10; });
    }

    private dropMesh(map: Map<string, THREE.Mesh>, id: string): void { const m = map.get(id); if (m) { m.removeFromParent(); map.delete(id); } }

    /** low chase cam that lags on boosts, FOV punch, rumble; watching: or a high one */
    private updateCamera(dt: number): void {
        const P = this.focus, race = this.race, cam = this.camera, C = this.cam, input = this.engine.input;
        const ppos = this.views[P.ridx]?.m.root.position ?? P.pos;
        const fwd = new V3(Math.sin(P.h), 0, Math.cos(P.h));
        if (this.ctx.watching && this.camMode === 'high') {
            const want = ppos.clone().addScaledVector(fwd, -24).add(new V3(0, 30, 0));
            C.pos.lerp(want, 1 - Math.pow(0.02, dt));
            cam.position.copy(C.pos); cam.lookAt(ppos.clone().addScaledVector(fwd, 12));
            cam.fov = lerp(cam.fov, 64, Math.min(1, dt * 4)); cam.updateProjectionMatrix();
            this.sky.follow(cam);
            return;
        }
        const lookBack = !this.ctx.watching && input.held('kLook') && race.phase !== 'countdown';
        const sp = Math.abs(P.speed), top = race.top, sk = clamp(sp / (top * 1.45), 0, 1);
        let want: THREE.Vector3, look: THREE.Vector3;
        if (race.phase === 'countdown') {
            const k = clamp(1 - race.cd / COUNTDOWN, 0, 1), e = k * k * (3 - 2 * k), ang = P.h + Math.PI * (1 - e) * 0.9;
            want = ppos.clone().add(new V3(-Math.sin(ang) * lerp(22, 13.5, e), lerp(10, 7, e), -Math.cos(ang) * lerp(22, 13.5, e)));
            look = ppos.clone().add(new V3(0, 2.9, 0));
            C.pos.copy(want);
        } else if (race.phase === 'done' && P.finished) {
            const a = this.simT * 0.4; want = ppos.clone().add(new V3(Math.sin(a) * 16, 8.5, Math.cos(a) * 16)); look = ppos.clone().add(new V3(0, 2.5, 0));
            C.pos.lerp(want, 1 - Math.pow(0.05, dt));
        } else {
            const dir = lookBack ? fwd.clone().negate() : fwd;
            // the faster you go, the lower and tighter the camera sits; boosts pull you away from it
            const back = lerp(13.5, 11.5, sk) + (P.boostT > 0 ? 2.5 : 0), up = lerp(7.0, 5.8, sk);
            want = ppos.clone().addScaledVector(dir, -back).add(new V3(0, up, 0));
            look = ppos.clone().addScaledVector(dir, lerp(10, 16, sk)).add(new V3(0, 2.9, 0));
            if (lookBack) C.pos.copy(want); else C.pos.lerp(want, 1 - Math.pow(P.boostT > 0 ? 0.004 : 0.0006, dt));
        }
        const gy = this.track.groundY(C.pos, this.track.nearest(C.pos, P.idx)) + 1.4;
        if (C.pos.y < gy) C.pos.y = gy;
        cam.position.copy(C.pos);
        // high-speed rumble + hit shake
        const rough = this.track.surfaceAt(P.idx, P.lat) !== 'asphalt' && this.track.surfaceAt(P.idx, P.lat) !== this.track.surface;
        const rumble = race.phase === 'race' ? Math.max(0, sk - 0.55) * 0.18 + ((Math.abs(P.lat) > this.track.rw[P.idx] || rough) && !P.air ? 0.12 : 0) : 0;
        const sh = C.shake + rumble;
        if (sh > 0) { cam.position.x += (Math.random() - 0.5) * sh; cam.position.y += (Math.random() - 0.5) * sh; }
        C.shake = Math.max(0, C.shake - dt * 1.8);
        cam.lookAt(look);
        C.punch = Math.max(0, C.punch - dt * 2.5);
        const fov = 70 + sk * 28 + (P.boostT > 0 ? 8 : 0) + C.punch * 10;
        cam.fov = lerp(cam.fov, fov, Math.min(1, dt * 5)); cam.updateProjectionMatrix();
        this.sky.follow(cam);
    }

    /** the track's light: sky, fog, sun (its shadows follow the kart you follow), discs, stars, exposure */
    private applyLight(): void {
        const L = TRACK_LIGHT[this.track.def.theme], sd = this.sunDir(), focus = this.views[this.focus.ridx]?.m.root.position ?? this.focus.pos;
        this.sky.top.set(L.top); this.sky.bottom.set(L.bot);
        this.fog.color.set(L.fog);
        this.sun.position.copy(focus).addScaledVector(sd, 200); this.sun.target.position.copy(focus);
        this.sun.color.set(L.sun); this.sun.intensity = L.sunInt;
        this.hemi.color.set(L.hemiSky); this.hemi.groundColor.set(L.hemiGnd); this.hemi.intensity = L.hemi;
        const sun = this.sky.sun, moon = this.sky.moon, c = this.sky.mesh.position;
        sun.position.copy(sd).multiplyScalar(1300); sun.lookAt(c); sun.material.opacity = L.disc === 'sun' ? 1 : 0; sun.material.color.set(L.sun).multiplyScalar(3);
        moon.position.copy(sd).multiplyScalar(1300); moon.lookAt(c); moon.material.opacity = L.disc === 'moon' ? 1 : 0;
        this.sky.starOpacity = L.stars;
        this.engine.renderer.toneMappingExposure = L.exposure;
    }

    // ---------- HUD ----------
    private publishHud(dt: number): void {
        const race = this.race, P = this.focus, H = kartHud.getState(), ctx = this.ctx;
        const patch: Partial<typeof H> = {};
        const set = <K extends keyof typeof H>(k: K, v: (typeof H)[K]) => { if (H[k] !== v) patch[k] = v; };
        set('touch', this.engine.input.touch.visible);
        set('canGarage', this.garageAllowed());
        if (this.garageOpen && !this.garageAllowed() && !H.results) { this.garageOpen = false; patch.garage = null; }
        set('lights', race.phase === 'countdown' ? (this.started ? this.lightsN : 0) : this.lightsHideT > 0 ? 4 : -1);
        set('place', P.place);
        set('lap', `LAP ${clamp(P.lap + 1, 1, race.laps)}/${race.laps}`);
        set('cur', kTime(race.phase === 'countdown' ? 0 : P.finished && !P.left && P.finishT < 9000 ? P.finishT : race.raceT));
        if (H.laps.length !== P.laps.length) patch.laps = P.laps.map((t, i) => `Lap ${i + 1} · ${kTime(t)}`);
        if (P.rollT > 0) { set('rolling', true); set('item', ITEMS[Math.floor(this.simT * 14) % 4]); }
        else { set('rolling', false); set('item', P.item ?? ''); }
        set('mph', Math.round(Math.abs(P.speed) * 1.3));
        set('boosting', P.boostT > 0);
        set('drift', P.drifting ? Math.round(Math.min(100, P.charge / 2.7 * 100)) : 0);
        set('driftCol', TIER_COL[Math.max(1, P.tier)]);
        set('wrong', !ctx.watching && P.wrongT >= 1);
        const sk = clamp(Math.abs(P.speed) / (race.top * 1.45), 0, 1);
        set('lines', r2(clamp((sk - 0.5) * 1.6, 0, 0.55) + (P.boostT > 0 ? 0.25 : 0)));
        set('vig', r2(clamp((sk - 0.4) * 1.4, 0, 0.75) + (P.boostT > 0 ? 0.2 : 0)));
        if (this.msgT > 0) { this.msgT -= dt; if (this.msgT <= 0) patch.msg = null; }
        // the minimap: everyone's dot (yours last, on top)
        const mp = this.scenery!.mp;
        const dots: MapDot[] = [...race.racers].filter((k) => !k.left).sort((a, b) => (a === P ? 1 : 0) - (b === P ? 1 : 0)).map((k) => { const [x, y] = mp(this.views[k.ridx]?.m.root.position ?? k.pos); return { x, y, color: k.color, me: k.mine, follow: k === P }; });
        patch.dots = dots;
        if (ctx.watching) {
            const st = P.left ? 'left the race' : P.finished ? `finished ${P.finishOrder || P.place}${ordinal(P.finishOrder || P.place)}` : race.phase === 'countdown' ? 'on the grid' : `lap ${clamp(P.lap + 1, 1, race.laps)}/${race.laps}`;
            const w = H.who;
            if (!w || w.place !== P.place || w.name !== P.name || w.status !== st) patch.who = { place: P.place, name: P.name, color: P.color, human: P.human, status: st };
        }
        kartHud.setState(patch);
    }

    // ---------- admin powers ----------
    /** the admin panel's list (read again every time it draws). Bots and closing the race belong to the sim. */
    cheats(): Cheat[] {
        const ctx = this.ctx, race = this.race, me = race.me, C = this.cheat;
        if (ctx.watching || !me) return [];
        const sim = ctx.isSim();
        const flag = (id: keyof typeof C, label: string, hint: string): Cheat => ({ id, label, hint, on: () => C[id], act: () => { C[id] = !C[id]; this.cheated = true; } });
        const out: Cheat[] = [
            flag('boost', 'Endless boost', 'Your kart stays boosting at top speed'),
            flag('items', 'Endless items', 'A new item the moment you use one'),
            flag('armor', 'No spin-outs', 'Orbs, oil and hard rams never spin you out'),
            flag('ghost', 'Ghost kart', 'Drive straight through the other karts'),
        ];
        if (sim) out.push(flag('freeze', 'Freeze bots', 'The bots brake to a stop and stay put'));
        if (race.phase === 'countdown' && !this.online && this.started) {
            out.push({ id: 'go', label: 'Skip countdown', hint: 'Lights go green now', act: () => { if (this.race.phase === 'countdown') this.race.go(); } });
        }
        if (race.phase === 'race' && !me.finished) {
            out.push(
                { id: 'ahead', label: 'Jump ahead', hint: 'Warp a tenth of a lap down the track', act: () => this.warp(1) },
                { id: 'lap', label: 'Skip a lap', hint: 'Warp a whole lap on; the lap counts', act: () => this.warp(10) },
                { id: 'finish', label: 'Finish the race', hint: 'Warp on and cross the line for the last time', act: () => this.warp((this.race.laps + 2) * 10) },
            );
        }
        if (this.online && sim && !this.over && race.phase !== 'countdown') {
            out.push({ id: 'end', label: 'End the race', hint: 'Close the race for everyone now; the rest get estimated times', act: () => {
                if (this.over || !this.ctx.isSim()) return;
                this.send({ k: 'over' });
                this.raceOver();
            } });
        }
        return out;
    }

    /** the toggles, once a step before the race moves */
    private applyCheats(dt: number): void {
        const race = this.race, me = race.me, C = this.cheat;
        race.ghost = C.ghost;
        if (me && !me.finished && race.phase === 'race') {
            if (C.boost) me.boostT = Math.max(me.boostT, 0.3);
            if (C.armor) { me.inv = Math.max(me.inv, 0.2); me.spin = 0; }
            if (C.items && !me.item && me.rollT <= 0) { me.item = pickItem(me.place, race.racers.length); me.itemHeld = 0; }
        }
        if (C.freeze) for (const k of race.racers) if (k.local && !k.human) { k.speed *= Math.max(0, 1 - 6 * dt); k.boostT = 0; k.drifting = false; }
    }

    /** move my kart on `n` tenths of a lap, crossing the line on the way, so laps and the finish count as normal */
    private warp(n: number): void {
        const race = this.race, k = race.me, T = this.track;
        this.cheated = true;
        if (!k || k.finished || race.phase !== 'race') return;
        // a tenth of a lap at a time always lands once inside the halfway window, which a lap needs
        const step = Math.round(KN / 10);
        for (let s = 0; s < n && !k.finished; s++) { k.prevIdx = k.idx; k.idx = wrap(k.idx + step); race.countLaps(k); }
        const p = T.p[k.idx];
        k.pos.set(p.x, p.y + 0.5, p.z); k.h = T.heading(k.idx); k.lat = 0; k.lane = k.laneTarget = 0;
        k.vel.set(Math.sin(k.h), 0, Math.cos(k.h)).multiplyScalar(Math.max(0, k.speed));
        k.air = false; k.vy = 0; k.gvy = 0; k.drifting = false; k.charge = 0; k.tier = 0; k.wrongT = 0;
    }

    dispose(): void {
        this.disposed = true;
        this.cheat = { boost: false, items: false, armor: false, ghost: false, freeze: false };
        if (!this.ctx.watching && this.playSecs >= 30) this.ctx.stats({ mins: Math.max(1, Math.round(this.playSecs / 60)) });
        for (const off of this.offs) off();
        this.offs = [];
        this.unbindInput();
        this.audio?.dispose();
        for (const v of this.views) this.disposeView(v);
        this.views = [];
        this.headlight?.dispose();
        for (const id of [...this.oilMeshes.keys()]) this.dropMesh(this.oilMeshes, id);
        for (const id of [...this.orbMeshes.keys()]) this.dropMesh(this.orbMeshes, id);
        this.oilGeo.dispose(); this.orbGeo.dispose(); this.oilMat.dispose(); this.orbMat.dispose();
        this.fx?.dispose();
        this.scenery?.dispose();
        this.sky.dispose();
        this.sun.shadow.map?.dispose();
        this.env?.dispose(); this.scene.environment = null;
        this.lib.dispose();
        kartHud.setState(initialHud());
    }
}
