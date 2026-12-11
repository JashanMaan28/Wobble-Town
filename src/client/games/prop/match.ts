// One Prop Hunt match on screen: its own scene (the map, its light and sky), the players and bots,
// your controls and camera, the other screens over the mesh, and the HUD store. The rules are in rules.ts, the bots
// in bots.ts, the map in map.ts; this file ties them to the engine.
//
// Online, every screen runs its own player (and the sim also runs the bots) and sends where they are 20 times a
// second, unreliable, with the prop they are. Shots and taunts are sent reliable by whoever made them. The sim runs
// the phases, the timer, health and the score (rules.ts), and every screen keeps all of it, so anyone can take over
// when the sim leaves. Watchers draw everything and send nothing.

import * as THREE from 'three';
import { Character, Sky, fixAvatar, randomAvatar, type AvatarConfig, type Engine, type QualitySpec, type QualityTier, type Scene, type TouchButton } from '../../engine';
import { HGT, SPRINT, STAMINA_REFILL, STAMINA_RUN, STAMINA_WAIT, WALK } from '../../engine/constants';
import { angLerp, clamp, lerp, seededRng, type Rng } from '../../engine/math';
import { MaterialLib } from '../../engine/materials';
import { World } from '../../engine/world';
import type { Json } from '../../../shared/protocol';
import { toast } from '../../state/hud';
import type { LobbyPlayer, MatchContext } from '../types';
import { botMove, hiderThink, newBrain, seekerThink, type BotEnt, type BotHost } from './bots';
import { disposeGroup, gunMesh, outline, PropFx, viewModel } from './fx';
import { ext, rayObb, wrapAng } from './geom';
import { setPropMatrix, type PropMap } from './map';
import { buildMap } from './maps';
import type { MapLight } from './maps/kit';
import { pickMap } from './mapinfo';
import { catsOf, loadPropModels } from './models';
import { Nav } from './nav';
import { ANIMS, decodeStates, emptyState, encodeStates, InterpBuffer, type NetState } from './netcode';
import { fits, propStep } from './physics';
import { propMesh, type PropType } from './props';
import {
    buildRoster, CHANGE_CD, FIRE, fmtTime, isSimMsg, LOCK_T, makeEnt, MISS, parseMsg, PropRules, RANGE, REACH, readCfg, readEntry, shotPlausible, takeShot, takeTaunt,
    TAUNT_CD, TAUNTS, type OverMsg, type PropCfg, type PropEntry, type PropMsg, type ShotMsg, type SimMsg,
} from './rules';
import { PropSound } from './sound';
import { svgIcon } from '../../icons';
import { PI } from './icons';
import { md, propActions, propHud, propLive, resetPropHud, type BoardRow, type PropHud, type Seg } from './store';

const V = THREE.Vector3;
/** the depot's light (the old game's PH_LIGHT); other maps change some of it */
const LIGHT: MapLight = { top: '#5c9fe6', bot: '#dff0ff', gnd: '#7a6a5a', fog: '#d9ebf8', near: 320, far: 1500, sun: '#fff3df', sunInt: 2.3, elev: 1.15, az: 0.7, hemiSky: '#f2f0ff', hemiGnd: '#a08e76', hemi: 1.15, env: 0.8, exposure: 1.0, bloom: [0.22, 1.0] as const };
/** send states every this many steps (20 a second) */
const SEND_EVERY = 3;
/** online, the results stay up this long before everyone goes back */
const RESULTS_FOR = 20;
const EYE = 4.6;
const randomAvatarFor = (name: string, rnd: Rng): Json => randomAvatar(name, rnd) as unknown as Json;

/** a player or bot in this match */
export interface Ent extends BotEnt {
    bot: boolean;
    /** it's me */
    mine: boolean;
    /** this screen runs it (me, and the bots on the sim) */
    local: boolean;
    av: AvatarConfig;
    mesh: THREE.Mesh | null;
    gun: THREE.Group | null;
    buf: InterpBuffer | null;
    lp: THREE.Vector3;
    wob: number;
}

const MY_KEYS: Record<string, string[]> = {
    pBecome: ['KeyE'], pFree: ['KeyF'], pLock: ['KeyR'], pTaunt: ['KeyT', 'KeyQ'], pPeek: ['KeyV'], pNext: ['ArrowRight'], pPrev: ['ArrowLeft'],
    pBoard: ['Tab'], pDown: ['ShiftLeft', 'KeyC'], pFast: ['ShiftRight'], pFire: [], pAgain: [],
    // the town's keys this match takes over while it runs (given back afterwards)
    use: [], players: [], turnLeft: [], turnRight: [], shiftLock: [], emote1: [], emote2: [], emote3: [], emote4: [], emote5: [],
};

export class PropMatch implements Scene, BotHost {
    readonly scene = new THREE.Scene();
    readonly camera = new THREE.PerspectiveCamera(75, 1, 0.1, 2000);
    readonly world = new World();
    readonly types: PropType[];
    readonly map: PropMap;
    /** this map's light */
    private L: MapLight;
    readonly cfg: PropCfg;
    rules!: PropRules;
    ents: Ent[] = [];
    me: Ent | null = null;
    time = 0;
    private engine: Engine | null = null;
    private lib = new MaterialLib();
    private sky: Sky;
    private sun = new THREE.DirectionalLight(LIGHT.sun, LIGHT.sunInt);
    private hemi = new THREE.HemisphereLight(LIGHT.hemiSky, LIGHT.hemiGnd, LIGHT.hemi);
    private fog = new THREE.Fog(LIGHT.fog, LIGHT.near, LIGHT.far);
    /** the seekers' shutter: how far open it's drawn (0..1) */
    private shutK = 0;
    private env: THREE.WebGLRenderTarget | null = null;
    private fx: PropFx;
    private snd: PropSound | null = null;
    private navGrid: Nav | null = null;
    private roster: PropEntry[];
    private offs: (() => void)[] = [];
    private restoreKeys: (() => void) | null = null;
    private releaseEnter: (() => void) | null = null;
    private buttons: Record<string, TouchButton> = {};
    private started = false;
    private disposed = false;
    private rnd: Rng;
    private stepN = 0;
    // camera and aiming
    cam = { yaw: 0, pitch: 0.3, target: new V(), zoom: 1, first: false, shake: 0 };
    private vm: THREE.Group | null = null;
    private vmKick = 0;
    private sel: THREE.LineSegments;
    /** the map prop a hider is aiming at (-1 = none) */
    aim = -1;
    lock: { i: number; t: number; lost: number; pull: number } | null = null;
    // spectating (found players, hiders peeking, watchers)
    spec = { i: -1, free: false, pos: new V(-30, 30, 70) };
    peek = false;
    private stam = { v: 1, wait: 0 };
    // the HUD
    private msgT = 0;
    private msgKey = 0;
    private feed: { id: number; segs: Seg[]; until: number }[] = [];
    private feedN = 0;
    private floatN = 0;
    private timers: ReturnType<typeof setTimeout>[] = [];
    private marks: { p: THREE.Vector3; t: number; txt: string; auto: boolean }[] = [];
    private hitT = 0;
    private hurtT = 0;
    private thumbs = new Map<number, string>();
    private boardKey = '';
    private resultsLeft = 0;
    private resultsShown = false;
    private ended = false;
    private statted = false;
    private playSecs = 0;
    private shutterOpen = false;
    /**
     * admin cheats (cheats.ts flips them): names over every hider, twice the speed, no taunt or prop-change
     * waits, shots can't hurt me (sim), bots stand still (sim)
     */
    readonly cheat = { xray: false, fast: false, nocd: false, god: false, freeze: false };

    constructor(readonly ctx: MatchContext) {
        this.cfg = readCfg(ctx.cfg);
        this.rnd = seededRng((ctx.seed ^ 0x2c1b3c6d) >>> 0 || 1);
        const lite = ctx.engine.quality === 'low';
        const built = buildMap(pickMap(this.cfg.map, ctx.seed), this.world, this.lib, lite);
        this.types = built.types; this.map = built.map;
        this.L = { ...LIGHT, ...this.map.light };
        this.sun.color.set(this.L.sun); this.sun.intensity = this.L.sunInt;
        this.fog.near = this.L.near; this.fog.far = this.L.far;
        this.scene.add(this.map.group);
        // the map's modelled props: stand-ins until their files arrive
        const cats = catsOf(this.types);
        if (cats.length) void loadPropModels(cats).then((ids) => this.modelsArrived(ids));
        this.scene.fog = this.fog;
        this.scene.add(this.hemi, this.sun, this.sun.target);
        this.sun.castShadow = true;
        Object.assign(this.sun.shadow.camera, { left: -90, right: 90, top: 90, bottom: -90, near: 1, far: 420 });
        this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.05;
        this.sky = new Sky(this.scene);
        this.fx = new PropFx(this.scene, lite ? 160 : 400);
        this.sel = outline();
        this.roster = ctx.roster.map(readEntry);
        this.newMatch();
        if (ctx.mesh) this.offs.push(ctx.mesh.on('message', (from, d) => this.onMessage(from, d)));
        propActions.lockMouse = () => this.engine?.input.lockPointer();
        propActions.main = () => this.resultsMain();
        propActions.alt = () => this.resultsAlt();
        propActions.leave = () => this.ctx.leave();
        propActions.watchNext = (d) => this.specNext(d);
    }

    get online(): boolean { return !!this.ctx.mesh; }
    get watching(): boolean { return this.ctx.watching; }
    isSim(): boolean { return !this.watching && this.ctx.isSim(); }
    nav(): Nav { return this.navGrid ??= new Nav(this.world, this.map.shutter, this.map.bounds, this.map.navTop); }

    /** models came in for these prop ids: draw them instead of their stand-ins */
    private modelsArrived(ids: string[]): void {
        if (this.disposed || !ids.length) return;
        this.types.forEach((T, t) => {
            if (!ids.includes(T.id)) return;
            const im = this.map.inst[t]; if (im) im.geometry = T.g;
            for (const e of this.ents) if (e.prop === t && e.mesh) e.mesh.geometry = T.g;
        });
    }

    // ---------- the players ----------
    private newMatch(): void {
        for (const e of this.ents) this.dropView(e);
        const ctx = this.ctx, sim = this.isSim();
        this.ents = this.roster.map((r, i) => {
            const p = makeEnt(i, r) as Ent;
            const mine = !r.bot && r.id === ctx.me && !ctx.watching;
            const av = mine ? ctx.myAvatar : r.bot && r.av ? fixAvatar(r.av) : ctx.avatarOf(r.id);
            const ch = new Character({ parent: this.scene, world: this.world, avatar: { ...av, name: r.name }, name: mine ? '' : r.name });
            Object.assign(p, { ch, pyaw: 0, locked: false, moveT: 9, brain: null, aim: 0, bot: !!r.bot, mine, local: mine || (!!r.bot && sim), av, mesh: null, gun: null, buf: null, lp: new V(), wob: 0 });
            if (!p.local) p.buf = new InterpBuffer();
            return p;
        });
        this.me = this.ents.find((e) => e.mine) ?? null;
        this.rules = new PropRules(this.cfg, this.ents, this.types.map((t) => t.hp), (m) => this.emit(m));
        // everyone starts at a spawn for their round-1 role (remote players move from there when their states arrive)
        for (const e of this.ents) { this.place(e); if (e.local && e.bot) e.brain = newBrain(e); }
        this.shutter(false, true);
    }

    private dropView(e: Ent): void {
        if (e.mesh) { e.mesh.removeFromParent(); e.mesh = null; }
        if (e.gun) { disposeGroup(e.gun); e.gun = null; }
        e.ch.dispose();
    }

    /** spawn spots: hiders in one place, seekers in their waiting room */
    private spawnOf(e: Ent): [number, number, number] {
        const same = this.ents.filter((o) => !o.gone && o.role === e.role), k = Math.max(0, same.indexOf(e));
        return e.role === 'seeker' ? this.map.seekerSpawn(k) : this.map.hiderSpawn(k);
    }

    private place(e: Ent): void {
        const [x, y, z] = this.spawnOf(e), yaw = e.role === 'seeker' ? this.map.seekerYaw : this.map.hiderYaw;
        e.ch.place(x, y, z, yaw); e.pyaw = yaw; e.lp.set(x, y, z);
        if (e.mine) { this.cam.yaw = yaw - Math.PI; this.cam.pitch = e.role === 'seeker' ? 0.05 : 0.3; this.cam.target.set(x, y + EYE, z); }
    }

    private posOf(e: Ent): THREE.Vector3 { return new V(e.ch.body.x, e.ch.body.y, e.ch.body.z); }

    /** turn a player into prop t (-1 = back to themselves) */
    private setProp(e: Ent, t: number): void {
        if (e.prop === t && (t < 0 || e.mesh)) return;
        const was = e.prop; e.prop = t;
        if (e.mesh) { e.mesh.removeFromParent(); e.mesh = null; }
        if (t >= 0) { e.mesh = propMesh(t, this.types); e.mesh.position.copy(e.ch.av.root.position); e.mesh.rotation.y = e.pyaw; this.scene.add(e.mesh); }
        if (was !== t && this.started) this.poof(e);
    }

    private poof(e: Ent): void {
        const p = this.posOf(e).add(new V(0, 1.5, 0));
        this.fx.burst(p, '#ffffff', 12, 12); this.fx.burst(p, '#d9f6ff', 6, 8);
        this.snd?.poof(e.mine ? null : p);
    }

    /** a hider turns into prop t facing yaw (shuffling a little to find room) */
    become(e: Ent, t: number, yaw: number): boolean {
        const ph = this.rules.phase;
        if (e.role !== 'hider' || e.changeCd > 0 || e.gone || ph === 'post' || ph === 'over' || t < 0) return false;
        const T = this.types[t]!, b = e.ch.body, [hx, hz] = ext(T, yaw);
        let ok = fits(this.world, b.x, b.y, b.z, hx, hz, T.h);
        for (const r of [0.8, 1.6, 2.6]) {
            if (ok) break;
            for (let k = 0; k < 8 && !ok; k++) { const a = k / 8 * Math.PI * 2, x = b.x + Math.cos(a) * r, z = b.z + Math.sin(a) * r; if (fits(this.world, x, b.y, z, hx, hz, T.h)) { b.x = x; b.z = z; ok = true; } }
        }
        if (!ok) { if (e.mine) toast('Not enough room to become that here'); return false; }
        const was = e.prop; e.pyaw = yaw; e.locked = true; e.changeCd = CHANGE_CD;
        this.setProp(e, t);
        if (this.isSim()) this.rules.propChanged(e, was, t);
        if (e.mine) { b.vx = b.vz = 0; this.addFeed([{ t: "You're a " }, { t: T.name, b: true, ic: T.icon }, ...md(' · rotation locked ([R] to turn)')]); }
        return true;
    }

    /** cheat, sim only (the next sync tells everyone): swap between hider and seeker in the middle of a round */
    switchRole(): void {
        const e = this.me, R = this.rules; if (!e || e.gone || !this.isSim() || R.phase === 'over') return;
        this.peek = false; this.lock = null;
        if (e.role === 'hider') { this.setProp(e, -1); e.locked = false; e.role = 'seeker'; e.caught = false; }
        else { e.role = 'hider'; e.caught = false; e.ch.hidden = false; }
        e.hp = 100; e.stunT = 0; e.fireCd = 0; e.tauntCd = 0; e.changeCd = 0;
        R.hTotal = Math.max(R.hTotal, R.hiding()); R.dirty = true; R.syncT = 0;
        this.place(e);
        this.banner('', e.role === 'seeker' ? "You're a seeker now" : "You're a hider now · aim at a prop to become it", 1.8);
        R.check();
    }

    private setGun(e: Ent, on: boolean): void {
        if (on && !e.gun) { e.gun = gunMesh(); e.ch.av.armR.add(e.gun); }
        else if (!on && e.gun) { disposeGroup(e.gun); e.gun = null; e.aim = 0; }
        if (on && e.gun && e.gun.parent !== e.ch.av.armR) e.ch.av.armR.add(e.gun);
    }

    // ---------- shooting ----------
    /** what a shot from o along d hits: a wall (0), a real prop (1) or a hider (2) */
    trace(o: THREE.Vector3, d: THREE.Vector3, shooter: Ent | null): { t: number; kind: 0 | 1 | 2; idx: number; p: THREE.Vector3 } {
        let best = this.world.rayCast(o.x, o.y, o.z, d.x, d.y, d.z, RANGE), kind: 0 | 1 | 2 = 0, idx = -1;
        const P = this.map.props;
        for (let i = 0; i < P.length; i++) {
            const p = P[i]!, T = this.types[p.t]!;
            if (Math.abs(p.x - o.x) > best + 6 || Math.abs(p.z - o.z) > best + 6) continue;
            const t = rayObb(o, d, p.x, p.y, p.z, p.yaw, T.w / 2, T.h, T.d / 2);
            if (t >= 0 && t < best) { best = t; kind = 1; idx = i; }
        }
        for (const e of this.ents) {
            if (e === shooter || e.gone || e.role !== 'hider') continue;
            const b = e.ch.body, T = e.prop >= 0 ? this.types[e.prop]! : null;
            const t = T ? rayObb(o, d, b.x, b.y, b.z, e.pyaw, T.w / 2, T.h, T.d / 2) : rayObb(o, d, b.x, b.y, b.z, 0, 1.1, 5.4, 1.1);
            if (t >= 0 && t < best) { best = t; kind = 2; idx = e.i; }
        }
        return { t: best, kind, idx, p: o.clone().addScaledVector(d, best) };
    }

    private muzzle(e: Ent): THREE.Vector3 {
        if (e.mine && this.vm?.parent) { this.vm.updateMatrixWorld(); return this.vm.localToWorld(new V(0, 0.03, -0.62)); }
        const b = e.ch.body, f = new V(Math.sin(e.ch.yaw), 0, Math.cos(e.ch.yaw)), r = new V(-Math.cos(e.ch.yaw), 0, Math.sin(e.ch.yaw));
        return new V(b.x, b.y + 4.0 - e.aim * 2, b.z).addScaledVector(f, 2.6).addScaledVector(r, 1.2);
    }

    /** a seeker fires the foam blaster from o along d */
    fire(e: Ent, o: THREE.Vector3, d: THREE.Vector3): void {
        if (e.fireCd > 0 || e.role !== 'seeker' || e.stunT > 0 || this.rules.phase !== 'hunt' || e.gone) return;
        e.fireCd = FIRE;
        const res = this.trace(o, d, e), from = this.muzzle(e);
        this.shotFx(e, from, res.p, res.kind, res.idx);
        const r2 = (v: number) => Math.round(v * 100) / 100;
        this.send({ k: 'sh', i: e.i, f: [r2(from.x), r2(from.y), r2(from.z)], e: [r2(res.p.x), r2(res.p.y), r2(res.p.z)], r: res.kind, x: res.idx });
        if (e.mine && res.kind === 2 && this.cfg.lock) this.lockOn(res.idx);
        if (this.isSim()) this.shotRules(e, res.kind, res.idx);
        else if (e.mine && res.kind === 1) e.hp = Math.max(0, e.hp - MISS);   // shown right away; the sim has the final say
    }

    /** the sim scores a shot, unless the god cheat keeps it off me (a hit on me, or my own miss on a real prop) */
    private shotRules(sh: Ent, kind: number, idx: number): void {
        const me = this.me;
        if (this.cheat.god && me && ((kind === 2 && idx === me.i) || (kind === 1 && sh === me))) return;
        this.rules.shot(sh, kind, idx);
    }

    /** sim: does a seeker's reported shot hold up? The fire rate, and for a hit: range, where it ends, no wall between */
    private shotHolds(e: Ent, m: ShotMsg): boolean {
        if (e.role !== 'seeker' || this.rules.phase !== 'hunt' || !takeShot(e)) return false;
        if (m.r !== 2) return true;   // a miss or a real prop only costs the seeker
        const t = this.ents[m.x];
        if (!t || t.gone || t.role !== 'hider') return false;
        const T = t.prop >= 0 ? this.types[t.prop] : null, size = T ? Math.max(T.w, T.h, T.d) : 5.4;
        const sp = this.posOf(e), tp = this.posOf(t);
        if (!shotPlausible({ shooter: [sp.x, sp.y, sp.z], target: [tp.x, tp.y, tp.z], size, from: m.f, end: m.e })) return false;
        // no wall between the muzzle (or the seeker's eye, if the muzzle pokes into a wall) and where it hit
        const end = new V(...m.e), clear = (a: THREE.Vector3): boolean => {
            const d = end.clone().sub(a), L = d.length(); if (L < 0.01) return true; d.multiplyScalar(1 / L);
            return this.world.rayCast(a.x, a.y, a.z, d.x, d.y, d.z, L) >= L - 1.5;
        };
        return clear(new V(...m.f)) || clear(sp.add(new V(0, EYE, 0)));
    }

    private shotFx(e: Ent, from: THREE.Vector3, to: THREE.Vector3, kind: number, idx: number): void {
        this.fx.beam(from, to, '#ff9a3c', 0.07);
        this.fx.burst(to, kind === 2 ? '#ffd23f' : kind === 1 ? '#ff9a3c' : '#d8c8a8', kind ? 7 : 3, 9);
        this.snd?.shot(e.mine ? null : from, to, kind);
        if (kind === 1 && this.map.props[idx]) this.map.props[idx]!.wob = 1;
        if (kind === 2) { const t = this.ents[idx]; if (t) t.wob = 1; }
        if (e.mine) { this.vmKick = 1; if (kind === 2) this.hitT = 0.25; else if (kind === 1) { this.hurtT = 0.35; this.float(`-${MISS}`, '#ff6b6b', PI.heart); } }
        if (kind === 2 && this.ents[idx]?.mine) this.hurtT = 0.3;
    }

    private lockOn(i: number): void {
        const fresh = !this.lock || this.lock.i !== i;
        this.lock = { i, t: LOCK_T, lost: 0, pull: fresh ? 0 : this.lock!.pull };
        if (fresh) this.snd?.lock();
    }

    /** aim lock: the camera turns to the hider you hit for a few seconds (each hit renews it; a hard flick breaks it) */
    private lockStep(dt: number): void {
        const L = this.lock, e = this.me; if (!L) return;
        const t = this.ents[L.i];
        L.t -= dt; L.pull *= Math.pow(0.15, dt);
        if (!t || t.gone || t.role !== 'hider' || !e || e.role !== 'seeker' || e.stunT > 0 || this.rules.phase !== 'hunt' || L.t <= 0 || L.pull > 420) { this.lock = null; return; }
        const T = t.prop >= 0 ? this.types[t.prop]! : null, c = this.posOf(t).add(new V(0, T ? T.h / 2 : 3, 0)), eye = this.posOf(e).add(new V(0, EYE, 0)), to = c.clone().sub(eye), dist = to.length();
        if (dist > RANGE || dist < 0.5 || !this.losClear(eye, c)) { L.lost += dt; if (L.lost > 0.5) this.lock = null; return; }
        L.lost = 0;
        const wy = Math.atan2(-to.x, -to.z), wp = -Math.asin(clamp(to.y / dist, -1, 1)), k = 1 - Math.pow(0.00002, dt);
        this.cam.yaw += wrapAng(wy - this.cam.yaw) * k; this.cam.pitch = clamp(this.cam.pitch + (wp - this.cam.pitch) * k, -1.45, 1.45);
    }

    losClear(a: THREE.Vector3, b: THREE.Vector3): boolean {
        const d = b.clone().sub(a), L = d.length(); if (L < 0.01) return true; d.multiplyScalar(1 / L);
        return this.world.rayCast(a.x, a.y, a.z, d.x, d.y, d.z, L) >= L - 0.3;
    }

    // ---------- taunts ----------
    taunt(e: Ent, s?: number, auto = false): boolean {
        const ph = this.rules.phase;
        if (e.role !== 'hider' || (e.tauntCd > 0 && !auto) || e.gone || ph === 'post' || ph === 'over' || ph === 'idle') return false;
        e.tauntCd = TAUNT_CD; e.autoT = this.cfg.auto || 0;
        const k = s ?? Math.floor(Math.random() * TAUNTS.length);
        this.send({ k: 'ta', i: e.i, s: k, a: auto ? 1 : 0 });
        this.tauntFx(e, k, auto);
        if (this.isSim()) this.rules.taunted(e, auto);
        return true;
    }

    private tauntFx(e: Ent, s: number, auto: boolean): void {
        const p = this.posOf(e).add(new V(0, e.prop >= 0 ? this.types[e.prop]!.h + 0.5 : 6, 0));
        this.snd?.taunt(s, e.mine ? null : p);
        if (this.me && this.me.role === 'seeker' && !e.mine) this.marks.push({ p, t: auto ? 4 : 3, txt: TAUNTS[s] ?? '!', auto });
        if (e.mine) this.float(auto ? 'auto taunt!' : this.rules.phase === 'hunt' ? '+3' : '', auto ? '#ff9a3c' : '#ffd23f', auto ? PI.sound : this.rules.phase === 'hunt' ? PI.star : PI.note);
        for (const o of this.ents) if (o.local && o.brain && o.role === 'seeker' && this.posOf(o).distanceTo(p) < 90) o.brain.heard = { p: p.clone(), t: 8 };
    }

    // ---------- the network ----------
    private send(m: PropMsg, to?: string): void {
        if (!this.ctx.mesh || this.watching) return;
        this.ctx.mesh.send(m as unknown as Json, to ? { to } : undefined);
    }

    /** the sim decided something: everyone (me included, right now) applies it */
    private emit(m: SimMsg): void {
        this.send(m);
        this.applySim(m);
    }

    private onMessage(from: string, d: Json | Uint8Array): void {
        if (this.disposed) return;
        const sim = this.ctx.simId();
        if (d instanceof Uint8Array) {
            const s = decodeStates(d); if (!s) return;
            const now = performance.now();
            for (const st of s.list) {
                const e = this.ents[st.i];
                if (!e || e.local || e.gone || !e.buf) continue;
                if (e.human ? e.id !== from : from !== sim) continue;   // a player moves only themselves; bots come from the sim
                e.buf.push(from, s.t, now, st);
            }
            return;
        }
        const m = parseMsg(d); if (!m) return;
        if (m.k === 'snap') { if (this.watching && from === sim) { this.applySim(m.sy); if (m.over) this.applySim(m.over); } return; }
        if (isSimMsg(m)) { if (from === sim && !this.isSim()) this.applySim(m); return; }
        const e = this.ents[m.i];
        if (!e || e.gone || e.local) return;
        if (e.human ? e.id !== from : from !== sim) return;
        if (m.k === 'sh') {
            // the sim only counts a shot that keeps to the fire rate and fits where it sees the seeker and the hider
            if (this.isSim() && !this.shotHolds(e, m)) return;
            this.shotFx(e, new V(...m.f), new V(...m.e), m.r, m.x);
            if (this.isSim()) this.shotRules(e, m.r, m.x);
        } else if (m.k === 'ta') {
            if (this.isSim() && !takeTaunt(e, !!m.a)) return;
            this.tauntFx(e, m.s, !!m.a);
            if (this.isSim()) this.rules.taunted(e, !!m.a);
        } else if (m.k === 'sp') {
            if (this.isSim() && e.human) this.rules.spectate(e);
        }
    }

    /** apply a decision of the sim, with what you see and hear */
    private applySim(m: SimMsg): void {
        const R = this.rules;
        switch (m.k) {
            case 'rs': {
                R.apply(m);
                this.marks = []; this.lock = null; this.spec.free = false; this.spec.i = -1; this.peek = false;
                for (const e of this.ents) {
                    if (e.gone) { this.hideGone(e); continue; }
                    if (!e.local) continue;
                    this.setProp(e, -1); e.locked = false; this.place(e);
                    if (e.brain) e.brain = newBrain(e);
                }
                this.shutter(false);
                const r = this.me?.role;
                if (!this.me) this.banner(`ROUND ${m.n}`, 'The hiders are turning into props…', 2.5);
                else if (r === 'seeker') this.banner(`ROUND ${m.n} · YOU SEEK`, 'Wait in the seekers\' room while the hiders hide…', 3);
                else this.banner(`ROUND ${m.n} · YOU HIDE`, this.touch ? 'Aim at a prop and tap {become} to become it' : 'Aim at a prop and press [E] to become it', 3.5);
                this.engine?.sound.spawn();
                break;
            }
            case 'hu': {
                const was = R.phase;
                R.apply(m, Math.random);
                if (was === 'hunt') break;
                this.huntStarted();
                break;
            }
            case 'fd': this.found(m.t, m.by, m.v); break;
            case 'stun': {
                R.apply(m);
                const e = this.ents[m.i]; if (!e) break;
                this.addFeed([{ t: '', ic: PI.dizzy }, { t: e.name, b: true }, { t: ' hit too many real props and is dizzy' }]);
                if (e.mine) this.banner('DIZZY!', 'You hit too many real props · back in 5 seconds', 2.5);
                break;
            }
            case 'vw': {
                R.apply(m);
                const e = this.ents[m.i]; if (!e) break;
                this.becameSpec(e, -1);
                this.addFeed([{ t: '', ic: PI.spec }, { t: e.name, b: true }, { t: ' is spectating' }]);
                break;
            }
            case 're': {
                R.apply(m);
                const surv = this.ents.filter((e) => !e.gone && e.role === 'hider'), me = this.me;
                const mine = !!me && ((m.w === 'h' && me.role === 'hider') || (m.w === 's' && me.role === 'seeker' && !me.caught));
                this.banner(m.w === 'h' ? 'HIDERS WIN THE ROUND' : 'SEEKERS WIN THE ROUND', m.w === 'h' ? `Still hiding: ${surv.map((e) => e.name).join(', ')} · +30 each` : 'Every hider was found · +15 for each seeker', 5);
                if (mine) this.engine?.sound.win(); else this.engine?.sound.door();
                for (const e of surv) if (e.mesh) this.fx.burst(this.posOf(e).add(new V(0, 2, 0)), '#7cffc4', 12, 12);
                break;
            }
            case 'sy': {
                const roles = this.ents.map((e) => e.role), ph = R.phase, n = R.round;
                R.apply(m);
                if (n !== R.round) this.shutter(R.phase !== 'hide', true);
                else if (ph === 'hide' && R.phase === 'hunt') this.huntStarted();
                this.ents.forEach((e, i) => {
                    const was = roles[i];
                    if (e.gone) { if (was !== 'gone') this.hideGone(e); return; }
                    if (was === 'hider' && e.role !== 'hider') this.foundFx(e, null, e.role === 'spec');   // the found message went missing
                    else if (e.role === 'spec' && was !== 'spec') this.becameSpec(e, -1);
                });
                break;
            }
            case 'over': R.apply(m); this.showResults(m); break;
        }
    }

    private huntStarted(): void {
        this.lock = null;
        this.shutter(true);
        // anyone who didn't pick a prop becomes the nearest one
        for (const e of this.ents) if (e.local && !e.gone && e.role === 'hider' && e.prop < 0) {
            let best = -1, bd = 1e9; const b = e.ch.body;
            this.map.props.forEach((p, i) => { const dd = (p.x - b.x) ** 2 + (p.z - b.z) ** 2 + ((p.y - b.y) * 4) ** 2; if (dd < bd && this.types[p.t]!.h < 4.5) { bd = dd; best = i; } });
            e.changeCd = 0;
            const p = this.map.props[best];
            if (!(p && this.become(e, p.t, p.yaw))) { e.changeCd = 0; this.become(e, this.map.fallback, 0); }
            if (e.mine) toast("Time's up: you were turned into the nearest prop!", 2600);
        }
        const r = this.me?.role;
        if (!this.me) this.banner('THE HUNT IS ON!', 'Watch the seekers search', 2);
        else if (r === 'seeker') this.banner('GO!', "Find the props that aren't really props · real props cost you health", 2.5);
        else this.banner('HERE THEY COME!', 'Stay still · [T] taunt for points', 2.5);
        this.engine?.sound.horn();
    }

    private found(ti: number, bi: number, v: number): void {
        const t = this.ents[ti], by = this.ents[bi];
        if (!t) return;
        this.rules.apply({ k: 'fd', t: ti, by: bi, v: v ? 1 : 0 });
        this.foundFx(t, by ?? null, !!v);
    }

    /** a hider was found: sparks, the feed, and they join the seekers (or spectate) */
    private foundFx(t: Ent, by: Ent | null, spec: boolean): void {
        const at = this.posOf(t).add(new V(0, 2, 0));
        this.fx.burst(at, '#ffffff', 22, 22); this.fx.burst(at, '#ffd23f', 14, 16);
        this.snd?.found(t.mine ? null : at);
        const as: Seg[] = t.prop >= 0 ? [{ t: '', ic: this.types[t.prop]!.icon }] : [];
        this.addFeed([{ t: '', ic: PI.seeker }, { t: by ? by.name : '?', b: true }, { t: ' found ' }, { t: t.name, b: true }, ...as]);
        if (this.lock?.i === t.i) this.lock = null;
        if (spec) { this.becameSpec(t, by ? by.i : -1); if (t.mine) { this.banner('FOUND!', "You're spectating · " + this.specKeys(), 3.5); this.engine?.sound.die(); } }
        else {
            if (t.local) { this.setProp(t, -1); t.locked = false; if (t.brain) t.brain = newBrain(t); }
            if (t.mine) { this.banner('FOUND!', "You're a seeker now · help find the others · [V] spectate instead", 3.5); this.engine?.sound.die(); }
        }
        if (by?.mine) { this.banner('FOUND ONE!', `+20 · ${t.name} joins the seekers`, 2); this.snd?.ding(); }
    }

    private becameSpec(e: Ent, by: number): void {
        if (e.local) { this.setProp(e, -1); e.locked = false; e.ch.body.vx = e.ch.body.vz = 0; }
        this.setGun(e, false);
        if (!e.mine) return;
        this.lock = null; this.peek = false; this.spec.free = false; this.spec.i = by;
        this.spec.pos.copy(this.camera.position); this.cam.pitch = 0.3;
        if (!this.specValid(this.ents[this.spec.i])) this.specNext(1, true);
        this.banner('SPECTATING', this.specKeys(), 2.5);
    }

    private hideGone(e: Ent): void {
        if (e.mesh) { e.mesh.removeFromParent(); e.mesh = null; }
        this.setGun(e, false);
        e.ch.hidden = true; e.ch.av.root.visible = false;
    }

    private shutter(open: boolean, instant = false): void {
        this.shutterOpen = open;
        const s = this.map.shutter, [y0, y1] = this.map.shutterSpan;
        if (open) { s.y0 = 60; s.y1 = 61; } else { s.y0 = y0; s.y1 = y1; }
        if (instant) { this.shutK = open ? 1 : 0; this.map.setShutter(this.shutK); }
        else if (this.started) this.snd?.shutter(this.map.shutterMesh.position);
    }

    onPeerLeft(id: string): void {
        for (const e of this.ents) if (e.human && e.id === id && !e.gone) {
            this.addFeed([{ t: e.name, b: true }, { t: ' left' }]);
            this.rules.left(e); this.hideGone(e);
        }
        if (this.isSim()) this.rules.check();
    }

    onSimChange(_sim: string, mine: boolean): void {
        if (this.watching) return;
        for (const e of this.ents) {
            if (e.human || e.gone) continue;
            if (mine && !e.local) {
                // I run the bots now: they carry on from where they are
                e.local = true; e.buf = null; e.brain = newBrain(e); e.ch.body.vx = e.ch.body.vy = e.ch.body.vz = 0; e.ch.netState = null;
                if (e.role === 'hider' && e.prop >= 0) { e.brain.spot = { x: e.ch.body.x, y: e.ch.body.y, z: e.ch.body.z, yaw: e.pyaw, t: e.prop }; e.brain.settled = true; e.locked = true; }
            } else if (!mine && e.local) { e.local = false; e.brain = null; e.buf = new InterpBuffer(); }
        }
        if (mine) {
            this.rules.dirty = true; this.rules.syncT = 0;
            this.addFeed([{ t: '', ic: PI.crown }, { t: 'You run the match now' }]);
            this.rules.check();
        }
    }

    onWatcher(id: string): void {
        if (!this.isSim()) return;
        this.send({ k: 'snap', sy: this.rules.sync(), over: this.rules.over }, id);
    }

    // ---------- the Scene ----------
    enter(engine: Engine): void {
        this.engine = engine;
        this.snd = new PropSound(engine.sound, this.camera);
        if (!this.env) this.makeEnv(engine.renderer);
        this.applyLight();
        this.restoreKeys = engine.input.pushBindings(MY_KEYS);
        engine.input.wantLock = false;
        this.makeButtons(engine);
        this.camera.fov = 75; this.camera.updateProjectionMatrix();
        resetPropHud();
        propActions.lockMouse = () => this.engine?.input.lockPointer();
        propActions.main = () => this.resultsMain();
        propActions.alt = () => this.resultsAlt();
        propActions.leave = () => this.ctx.leave();
        propActions.watchNext = (d) => this.specNext(d);
        propHud.setState({ on: true, watching: this.watching, touch: engine.input.touch.visible });
        if (this.watching) { this.spec.free = true; this.spec.pos.set(...this.map.view); this.cam.yaw = 0; this.cam.pitch = 0.45; }
    }

    exit(): void { this.unbind(); }

    private makeButtons(engine: Engine): void {
        const T = engine.input.touch;
        T.showBuiltIn('use', false); T.showBuiltIn('zoomIn', false); T.showBuiltIn('zoomOut', false);
        // sticker icons, never emoji or letters
        const add = (key: string, action: string, ic: string, big = false, slot?: 'top') => { this.buttons[key] = T.addButton({ action, svg: svgIcon(ic), big, slot, className: 'prop-tb prop-tb-' + key }); };
        add('become', 'pBecome', PI.become, true); add('lock', 'pLock', PI.lock); add('taunt', 'pTaunt', PI.taunt); add('peek', 'pPeek', PI.peek);
        add('fire', 'pFire', PI.fire, true);
        add('prev', 'pPrev', PI.prev); add('next', 'pNext', PI.next); add('free', 'pFree', PI.free);
        add('board', 'pBoard', PI.board, false, 'top');
        this.buttons.board!.el.dataset.toggle = '1';
        for (const b of Object.values(this.buttons)) b.show(false);
    }

    private unbind(): void {
        const inp = this.engine?.input; if (!inp) return;
        this.restoreKeys?.(); this.restoreKeys = null;
        this.releaseEnter?.(); this.releaseEnter = null;
        for (const b of Object.values(this.buttons)) b.remove();
        this.buttons = {};
        for (const b of ['use', 'jump', 'sprint', 'zoomIn', 'zoomOut']) inp.touch.showBuiltIn(b, true);
        inp.wantLock = false;
    }

    onQuality(_q: QualityTier, spec: QualitySpec): void {
        const sz = spec.shadowSize;
        if (this.sun.shadow.mapSize.x !== sz) { this.sun.shadow.mapSize.set(sz, sz); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; }
        const k = spec.shadows ? 1 : 0.7;   // low: a shorter draw distance
        this.fog.near = this.L.near * k; this.fog.far = this.L.far * k;
    }

    bloom(): readonly [number, number] { return this.L.bloom; }
    exposure(): number { return this.L.exposure; }

    resetCharacter(): void {
        // unstick: hop to the nearest walkable spot
        const e = this.me; if (!e || this.rules.phase === 'over') return;
        const N = this.nav(), n = N.nodeAt(this.posOf(e), 6), b = e.ch.body;
        if (n >= 0) { const Nd = N.nodes[n]!; b.set(Nd.x, Nd.y, Nd.z); } else { const [x, y, z] = this.spawnOf(e); b.set(x, y, z); }
        e.ch.snap();
    }

    private makeEnv(renderer: THREE.WebGLRenderer): void {
        const L = this.L, es = new THREE.Scene();
        const skyM = new THREE.ShaderMaterial({
            side: THREE.BackSide, depthWrite: false,
            uniforms: { top: { value: new THREE.Color(L.top).multiplyScalar(L.env) }, bot: { value: new THREE.Color(L.bot).multiplyScalar(L.env) }, gnd: { value: new THREE.Color(L.gnd).multiplyScalar(L.env) } },
            vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
            fragmentShader: 'uniform vec3 top; uniform vec3 bot; uniform vec3 gnd; varying vec3 vP; void main(){ float h = clamp(vP.y * 1.5 + 0.12, 0.0, 1.0); vec3 c = mix(bot, top, pow(h, 0.75)); if (vP.y < -0.02) c = mix(bot * 0.6, gnd, clamp(-vP.y * 4.0, 0.0, 1.0)); gl_FragColor = vec4(c, 1.0); }',
        });
        const sky = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), skyM);
        const sun = new THREE.Mesh(new THREE.SphereGeometry(3.5, 16, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(L.sun).multiplyScalar(30 * L.env) }));
        sun.position.copy(this.sunDir()).multiplyScalar(40);
        es.add(sky, sun);
        try { const pm = new THREE.PMREMGenerator(renderer); this.env = pm.fromScene(es, 0.035); pm.dispose(); this.scene.environment = this.env.texture; } catch { this.env = null; }
        for (const p of [sky, sun]) { p.geometry.dispose(); (p.material as THREE.Material).dispose(); }
    }

    private sunDir(): THREE.Vector3 { const L = this.L, e = L.elev; return new V(Math.cos(L.az) * Math.cos(e), Math.sin(e), Math.sin(L.az) * Math.cos(e)).normalize(); }

    private applyLight(): void {
        const L = this.L, sd = this.sunDir(), focus = this.me ? this.posOf(this.me) : this.cam.target;
        this.sky.top.set(L.top); this.sky.bottom.set(L.bot);
        this.fog.color.set(L.fog);
        this.sun.position.copy(focus).addScaledVector(sd, 200); this.sun.target.position.copy(focus);
        this.hemi.color.set(L.hemiSky); this.hemi.groundColor.set(L.hemiGnd); this.hemi.intensity = L.hemi;
        const sun = this.sky.sun, moon = this.sky.moon, c = this.sky.mesh.position;
        sun.position.copy(sd).multiplyScalar(1300); sun.lookAt(c); sun.material.opacity = 1; sun.material.color.set(L.sun).multiplyScalar(3);
        moon.material.opacity = 0;
        this.sky.starOpacity = 0;
    }

    // ---------- the Match ----------
    start(): void {
        this.started = true;
        if (this.watching) {
            this.banner('WATCHING PROP HUNT', this.specKeys() + (this.touch ? '' : ' · [Esc] menu'), 3.5);
            return;
        }
        if (this.isSim()) this.rules.startRound(1, new Set(this.roster.map((r, i) => (r.seek ? i : -1)).filter((i) => i >= 0)));
        else this.banner('PROP HUNT', 'Waiting for the round to start…', 3);
    }

    // ---------- every step ----------
    fixedUpdate(dt: number): void {
        if (!this.started || !this.engine || this.disposed) return;
        const R = this.rules, inp = this.engine.input;
        this.time += dt;
        for (const e of this.ents) if (e.local) e.ch.beginStep();
        if (R.phase === 'over') {
            if (this.me) { this.me.ch.body.vx = this.me.ch.body.vz = 0; }
            if (inp.pressed('pAgain')) this.resultsMain();
            if (this.resultsShown && this.resultsLeft > 0) {
                this.resultsLeft = Math.max(0, this.resultsLeft - dt);
                if (this.resultsLeft <= 0 && this.isSim()) this.endMatch();
            }
            return;
        }
        if (!this.watching && R.phase !== 'idle') this.playSecs += dt;
        R.tick(dt);
        if (this.cheat.nocd && this.me) { this.me.tauntCd = 0; this.me.changeCd = 0; }
        for (const e of this.ents) {
            if (this.cfg.auto && R.phase === 'hunt' && e.local && !e.gone && e.role === 'hider' && e.prop >= 0) { e.autoT -= dt; if (e.autoT <= 0) this.taunt(e, undefined, true); }
        }
        this.keys();
        this.stepMe(dt);
        for (const e of this.ents) {
            if (!e.local || e.mine || e.gone || !e.brain || e.role === 'spec' || this.cheat.freeze) continue;
            const m = e.role === 'seeker' ? seekerThink(this, e, dt) : hiderThink(this, e, dt);
            botMove(this, e, dt, m);
        }
        this.pushApart();
        if (this.isSim()) R.simStep(dt, this.rnd, this.online);
        if (this.online && !this.watching && ++this.stepN % SEND_EVERY === 0) this.sendStates();
    }

    /** don't stand inside each other (props have a body too) */
    private pushApart(): void {
        const r = (o: Ent) => o.prop >= 0 ? Math.max(...ext(this.types[o.prop]!, o.pyaw)) * 0.85 : 1.0;
        const h = (o: Ent) => o.prop >= 0 ? this.types[o.prop]!.h : HGT;
        for (const e of this.ents) {
            if (!e.local || e.gone || e.role === 'spec') continue;
            const rE = r(e), hE = h(e), A = e.ch.body;
            for (const o of this.ents) {
                if (o === e || o.gone || o.role === 'spec') continue;
                const B = o.ch.body, rO = r(o), hO = h(o);
                if (A.y > B.y + hO - 0.2 || B.y > A.y + hE - 0.2) continue;
                const dx = A.x - B.x, dz = A.z - B.z, d = Math.hypot(dx, dz), m = rE + rO;
                if (d < m && d > 0.001) { const k = o.local ? 0.5 : 1; A.x += dx / d * (m - d) * k; A.z += dz / d * (m - d) * k; }
            }
        }
    }

    private sendStates(): void {
        const list: NetState[] = [];
        for (const e of this.ents) {
            if (!e.local || e.gone) continue;
            const b = e.ch.body, st = e.ch.state;
            list.push({ i: e.i, x: b.x, y: b.y, z: b.z, yaw: e.ch.yaw, prop: e.prop, pyaw: e.pyaw, locked: e.locked, anim: st === 'walk' ? 1 : st === 'jump' ? 2 : st === 'fall' ? 3 : 0, sp: e.ch.speed, aim: e.aim });
        }
        if (list.length) this.ctx.mesh!.send(encodeStates(performance.now(), list), { reliable: false });
    }

    /** the keys (and touch buttons) pressed since the last step */
    private keys(): void {
        const inp = this.engine!.input, P = this.me, R = this.rules;
        const spec = this.watching || (P && (P.role === 'spec' || this.peek));
        if (spec) {
            if (inp.pressed('pNext') || (inp.pressed('mouse0') && !this.resultsShown)) { this.specNext(1); }
            if (inp.pressed('pPrev') || inp.pressed('mouse2')) this.specNext(-1);
            if (inp.pressed('pFree')) { this.spec.free = !this.spec.free; if (this.spec.free) this.spec.pos.copy(this.camera.position); else this.specTarget(); this.engine!.sound.click(); }
        }
        if (!P || P.gone) return;
        if (inp.pressed('pPeek')) {
            if (P.role === 'hider') {   // hiders can watch the others: you stay put (and hidden) meanwhile
                this.peek = !this.peek; this.spec.free = false; if (this.peek) { this.spec.pos.copy(this.camera.position); this.specTarget(); }
                toast(this.peek ? 'Watching the others · you stay hidden where you are · V to go back' : 'Back to your prop', 1600); this.engine!.sound.click();
            } else if (P.role === 'seeker' && P.caught) {
                if (R.phase !== 'hunt') toast('You can spectate once the hunt is on', 1200);
                else if (this.isSim()) R.spectate(P); else this.send({ k: 'sp', i: P.i }, this.ctx.simId());
            }
        }
        if (P.role !== 'hider') return;
        if (spec) return;
        const becomeKey = inp.pressed('pBecome') || inp.pressed('pFree') || (inp.pressed('mouse0') && (inp.locked || inp.touch.visible));
        if (becomeKey) {
            if (this.aim >= 0) { const p = this.map.props[this.aim]!; if (this.become(P, p.t, p.yaw)) this.engine!.sound.pop(); }
            else if (!inp.pressed('mouse0')) toast('Aim at a prop nearby to copy it', 1200);
        }
        if (inp.pressed('pLock') && P.prop >= 0) { P.locked = !P.locked; toast(P.locked ? 'Rotation locked' : 'Rotation follows the camera', 1100); this.engine!.sound.click(); }
        if (inp.pressed('pTaunt')) { if (!this.taunt(P)) toast(`Taunt again in ${Math.max(1, Math.ceil(P.tauntCd))} s`, 900); }
    }

    private stepMe(dt: number): void {
        const e = this.me; if (!e || e.gone) return;
        const inp = this.engine!.input, R = this.rules, b = e.ch.body;
        const B = this.map.bounds; b.x = clamp(b.x, B.x0, B.x1); b.z = clamp(b.z, B.z0, B.z1);   // never outside the map
        if (e.role !== 'hider') this.peek = false;
        if (e.role === 'spec' || this.peek) { b.vx = b.vz = 0; this.freeFly(dt); return; }
        const frozen = R.phase === 'over' || (e.role === 'seeker' && R.phase === 'hide') || e.stunT > 0;
        const mv = frozen ? { x: 0, y: 0 } : inp.readMove(), jump = !frozen && (inp.held('jump') || inp.pressed('jump'));
        const yaw = this.cam.yaw, fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
        const k = this.cheat.fast ? 2 : 1, wx = (fx * mv.y + rx * mv.x) * k, wz = (fz * mv.y + rz * mv.x) * k;
        if (e.role === 'seeker' || e.prop < 0) {
            e.ch.walk(dt, wx, wz, jump, this.sprintSpeed(dt, wx, wz));
            if (e.role === 'seeker') e.ch.yaw = Math.atan2(fx, fz);
            else e.ch.faceMove(dt, wx, wz);
        } else {
            const T = this.types[e.prop]!;
            if (!e.locked) e.pyaw = angLerp(e.pyaw, yaw + Math.PI, Math.min(1, dt * 12));
            const [hx, hz] = ext(T, e.pyaw);
            const r = propStep(b, this.world, dt, wx, wz, jump, hx, hz, T.h, WALK * 0.95);
            if (r.jumped) this.engine!.sound.jump();
            if (r.landed > 40) this.engine!.sound.land();
            e.ch.yaw = e.pyaw;
        }
        const fire = inp.held('mouse0') || inp.held('pFire');
        if (e.role === 'seeker' && fire && !frozen && R.phase === 'hunt' && (inp.locked || inp.touch.visible)) this.fire(e, this.camera.position.clone(), this.camera.getWorldDirection(new V()));
    }

    /** hold Shift to run, as in town (stamina runs out) */
    private sprintSpeed(dt: number, wx: number, wz: number): number {
        const S = this.stam, want = this.engine!.input.held('sprint') && wx * wx + wz * wz > 0.05, run = want && S.v > 0.02;
        if (run) { S.v = Math.max(0, S.v - dt / STAMINA_RUN); S.wait = STAMINA_WAIT; }
        else if (S.wait > 0) S.wait -= dt;
        else S.v = Math.min(1, S.v + dt / STAMINA_REFILL);
        return run ? WALK * SPRINT : WALK;
    }

    /** the free camera: fly about (spectators and watchers) */
    private freeFly(dt: number): void {
        if (!this.spec.free || this.rules.phase === 'over') return;
        const inp = this.engine!.input, mv = inp.readMove(), c = this.cam, cp = Math.cos(c.pitch);
        const f = new V(-Math.sin(c.yaw) * cp, -Math.sin(c.pitch), -Math.cos(c.yaw) * cp), r = new V(Math.cos(c.yaw), 0, -Math.sin(c.yaw));
        const up = (inp.held('jump') ? 1 : 0) - (inp.held('pDown') ? 1 : 0), sp = inp.held('pFast') ? 60 : 28;
        const P = this.spec.pos;
        P.addScaledVector(f, mv.y * sp * dt).addScaledVector(r, mv.x * sp * dt); P.y += up * sp * dt;
        P.set(clamp(P.x, -340, 340), clamp(P.y, 1, 70), clamp(P.z, -340, 340));
    }

    // ---------- spectating ----------
    private specValid(o: Ent | undefined): o is Ent { return !!o && !o.gone && !o.mine && (o.role === 'hider' || o.role === 'seeker'); }

    specNext(dir: number, quiet = false): void {
        const L = this.ents.filter((o) => this.specValid(o)); if (!L.length) { this.spec.i = -1; return; }
        const k = L.findIndex((o) => o.i === this.spec.i);
        this.spec.i = L[((k < 0 ? (dir < 0 ? 0 : -1) : k) + dir + L.length) % L.length]!.i;
        this.spec.free = false;
        if (!quiet) this.engine?.sound.click();
    }

    private specTarget(): Ent | null {
        const o = this.ents[this.spec.i]; if (this.specValid(o)) return o;
        this.specNext(1, true);
        return this.ents[this.spec.i] ?? null;
    }

    // ---------- every frame ----------
    update(dt: number, alpha: number): void {
        if (!this.engine || this.disposed) return;
        const inp = this.engine.input, now = performance.now(), st = emptyState();
        // the look (mouse, touch drag, pad) and zoom
        const sk = this.me && (this.me.role === 'seeker' || ((this.me.role === 'spec' || this.peek) && this.spec.free)) || (this.watching && this.spec.free);
        if (this.lock) this.lock.pull += (Math.abs(inp.look.x) / 0.0045 + Math.abs(inp.look.y) / 0.0035);
        this.cam.yaw += inp.look.x; this.cam.pitch = clamp(this.cam.pitch + inp.look.y, sk ? -1.45 : -0.55, sk ? 1.45 : 1.35);
        if (inp.zoom) this.cam.zoom = clamp(this.cam.zoom * Math.pow(inp.zoom > 0 ? 1.12 : 1 / 1.12, Math.min(3, Math.abs(inp.zoom))), 0.55, 1.8);
        for (const e of this.ents) {
            if (e.gone) { e.ch.hidden = true; e.ch.av.root.visible = false; continue; }
            if (!e.local && e.buf && e.buf.sample(now, st)) {
                const b = e.ch.body;
                b.x = st.x; b.y = st.y; b.z = st.z; e.ch.yaw = st.yaw; e.ch.snap();
                e.ch.netState = ANIMS[st.anim] ?? 'idle'; e.ch.netSpeed = st.sp; e.aim = st.aim;
                if (st.prop !== e.prop && st.prop < this.types.length) {
                    const was = e.prop;
                    this.setProp(e, st.prop);
                    if (this.isSim()) this.rules.propChanged(e, was, st.prop);
                }
                e.pyaw = angLerp(e.pyaw, st.pyaw, Math.min(1, dt * 14)); e.locked = st.locked;
            }
            e.ch.hidden = e.prop >= 0 || e.role === 'spec' || (e.mine && this.cam.first);
            e.ch.animate(dt, this.time, e.local ? alpha : 1);
            if (e.role === 'seeker' && !e.mine) {
                // holding the blaster: right arm aims, left arm supports
                const a = e.ch.av, p = e.aim;
                a.armR.rotation.x = -1.57 + p; a.armR.rotation.z = 0;
                a.armL.rotation.x = -1.45 + p; a.armL.rotation.z = -0.55;
            }
            const R = e.ch.av.root.position, mv = Math.hypot(R.x - e.lp.x, R.z - e.lp.z) + Math.abs(R.y - e.lp.y);
            e.moveT = mv > 0.03 ? 0 : e.moveT + dt; e.lp.copy(R);
            if (e.mesh) {
                e.mesh.position.copy(R); e.mesh.rotation.y = e.pyaw;
                const w = e.moveT < 0.15 ? Math.sin(this.time * 15 + e.i) * 0.06 : 0; e.wob = Math.max(0, e.wob - dt * 3);
                e.mesh.rotation.z = w + Math.sin(this.time * 40) * 0.1 * e.wob; e.mesh.position.y += e.moveT < 0.15 ? Math.abs(Math.sin(this.time * 15 + e.i)) * 0.25 : 0;
                e.mesh.visible = !(e.mine && this.cam.first);
            }
            this.setGun(e, e.role === 'seeker' && !e.mine);
        }
        for (const p of this.map.props) if (p.wob > 0) { p.wob = Math.max(0, p.wob - dt * 2.5); setPropMatrix(p, this.map.inst[p.t]!, this.time); }
        const shut = this.shutterOpen ? 1 : 0;
        if (this.shutK !== shut) { this.shutK = Math.abs(shut - this.shutK) < 0.002 ? shut : lerp(this.shutK, shut, Math.min(1, dt * 2.2)); this.map.setShutter(this.shutK); }
        this.fx.update(dt);
        this.updateCamera(dt);
        this.sky.follow(this.camera);
        this.applyLight();
        const touch = inp.touch.visible;
        inp.wantLock = !touch && !this.watching && !this.resultsShown && this.started;
        this.publish(dt);
    }

    private updateCamera(dt: number): void {
        const e = this.me, c = this.cam, cam = this.camera, R = this.rules;
        const spec = this.watching || (!!e && (e.role === 'spec' || this.peek));
        if (spec && R.phase !== 'over' || (this.watching)) {
            c.first = false;
            const tg = this.spec.free ? null : this.specTarget();
            if (!tg) {
                cam.position.copy(this.spec.pos);
                cam.lookAt(cam.position.clone().add(new V(-Math.sin(c.yaw) * Math.cos(c.pitch), -Math.sin(c.pitch), -Math.cos(c.yaw) * Math.cos(c.pitch))));
            } else {
                const T = tg.prop >= 0 ? this.types[tg.prop]! : null, focus = tg.ch.av.root.position.clone().add(new V(0, T ? Math.max(1.4, T.h * 0.7) : 4.4, 0));
                c.target.lerp(focus, 1 - Math.pow(0.00001, dt));
                const off = new V(Math.sin(c.yaw) * Math.cos(c.pitch), Math.sin(c.pitch), Math.cos(c.yaw) * Math.cos(c.pitch));
                let d = c.zoom * (T ? clamp(8 + Math.max(T.w, T.h, T.d) * 1.5, 10, 20) : 15);
                const hit = this.world.rayCast(c.target.x, c.target.y, c.target.z, off.x, off.y, off.z, d + 0.6); if (hit < d + 0.6) d = Math.max(0.6, hit - 0.6);
                cam.position.copy(c.target).addScaledVector(off, d); if (cam.position.y < 0.4) cam.position.y = 0.4;
                cam.lookAt(c.target);
                this.spec.pos.copy(cam.position);
            }
        } else if (e && e.role === 'seeker' && R.phase !== 'over') {
            c.first = true;
            this.lockStep(dt);
            cam.position.copy(e.ch.av.root.position).add(new V(0, EYE, 0));
            let yaw = c.yaw, pitch = c.pitch;
            if (e.stunT > 0) { yaw += Math.sin(this.time * 3) * 0.15; pitch += Math.cos(this.time * 2.3) * 0.1; }
            cam.lookAt(cam.position.clone().add(new V(-Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch))));
            if (e.stunT > 0) cam.rotation.z += Math.sin(this.time * 2) * 0.12;
        } else if (e) {
            c.first = false;
            const T = e.prop >= 0 ? this.types[e.prop]! : null, h = T ? T.h : HGT;
            // over the shoulder: the middle of the screen is just beside you, so you can aim at props to copy
            const focus = e.ch.av.root.position.clone().add(new V(0, T ? Math.max(1.6, h * 0.8) : EYE, 0)), right = new V(Math.cos(c.yaw), 0, -Math.sin(c.yaw));
            const side = T ? Math.max(T.w, T.d) / 2 + 1.3 : 2.0, room = this.world.rayCast(focus.x, focus.y, focus.z, right.x, right.y, right.z, side + 0.8) - 0.8;
            focus.addScaledVector(right, Math.max(0, Math.min(side, room)));
            c.target.lerp(focus, 1 - Math.pow(0.000001, dt));
            const off = new V(Math.sin(c.yaw) * Math.cos(c.pitch), Math.sin(c.pitch), Math.cos(c.yaw) * Math.cos(c.pitch));
            let d = c.zoom * (T ? clamp(6 + Math.max(T.w, T.h, T.d) * 1.5, 8, 19) : 14);
            const hit = this.world.rayCast(c.target.x, c.target.y, c.target.z, off.x, off.y, off.z, d + 0.6); if (hit < d + 0.6) d = Math.max(0.6, hit - 0.6);
            cam.position.copy(c.target).addScaledVector(off, d); if (cam.position.y < 0.4) cam.position.y = 0.4;
            cam.lookAt(c.target);
        }
        cam.updateMatrixWorld();
        // the blaster in your hands
        const showVm = !!e && e.role === 'seeker' && R.phase !== 'over' && c.first;
        if (showVm) {
            if (!this.vm) { this.vm = viewModel(); this.vm.scale.setScalar(0.55); }
            if (!this.vm.parent) this.scene.add(this.vm);
            this.vmKick = Math.max(0, this.vmKick - dt * 7);
            const bob = e.ch.speed > 1 ? Math.sin(this.time * 10) * 0.025 : 0;
            this.vm.position.copy(cam.position); this.vm.quaternion.copy(cam.quaternion);
            this.vm.translateX(0.26); this.vm.translateY(-0.25 + bob); this.vm.translateZ(-0.6 + this.vmKick * 0.05); this.vm.rotateX(this.vmKick * 0.18); this.vm.rotateY(0.06);
        } else this.vm?.removeFromParent();
        // the prop you'd copy, outlined
        this.aim = e && e.role === 'hider' && !this.peek && R.phase !== 'over' && R.phase !== 'post' ? this.aimProp() : -1;
        if (this.aim >= 0) {
            const p = this.map.props[this.aim]!, T = this.types[p.t]!;
            if (!this.sel.parent) this.scene.add(this.sel);
            this.sel.position.set(p.x, p.y + T.h / 2, p.z); this.sel.rotation.set(0, p.yaw, 0); this.sel.scale.set(T.w + 0.15, T.h + 0.15, T.d + 0.15);
            (this.sel.material as THREE.LineBasicMaterial).opacity = 0.65 + Math.sin(this.time * 8) * 0.3;
        } else this.sel.removeFromParent();
    }

    /** what you're aiming at as a hider (a real prop you could copy), -1 = nothing */
    private aimProp(): number {
        const e = this.me!, o = this.camera.position, d = this.camera.getWorldDirection(new V()), b = e.ch.body;
        let best = RANGE, idx = -1;
        const wall = this.world.rayCast(o.x, o.y, o.z, d.x, d.y, d.z, RANGE);
        this.map.props.forEach((p, i) => {
            if (Math.hypot(p.x - b.x, p.z - b.z) > REACH + 4) return;
            const T = this.types[p.t]!, t = rayObb(o, d, p.x, p.y, p.z, p.yaw, T.w / 2, T.h, T.d / 2);
            if (t >= 0 && t < best && t < wall + 0.5) { best = t; idx = i; }
        });
        if (idx >= 0) { const p = this.map.props[idx]!; if (Math.hypot(p.x - b.x, p.z - b.z, p.y - b.y) > REACH) idx = -1; }
        return idx;
    }

    // ---------- the HUD ----------
    private get touch(): boolean { return !!this.engine?.input.touch.visible; }
    private specKeys(): string { return this.touch ? '{prev}{next} switch player · {free} free camera' : '[Click] / [←] [→] switch player · [F] free camera'; }

    /** a short stable key for an icon's SVG text (so comparing HUD text each frame doesn't build long strings) */
    private icKeys = new Map<string, number>();
    private icKey(ic: string): number { let k = this.icKeys.get(ic); if (k === undefined) { k = this.icKeys.size + 1; this.icKeys.set(ic, k); } return k; }

    private banner(big: string, small: string, dur: number): void {
        this.msgT = dur;
        propHud.setState({ msg: { big: md(big), small: md(small), key: ++this.msgKey } });
    }

    private addFeed(segs: Seg[]): void {
        this.feed.unshift({ id: ++this.feedN, segs, until: this.time + 6 });
        if (this.feed.length > 6) this.feed.length = 6;
        propHud.setState({ feed: this.feed.map(({ id, segs: s }) => ({ id, segs: s })) });
    }

    private float(text: string, color: string, ic?: string): void {
        const id = ++this.floatN;
        propHud.setState((s) => ({ floats: [...s.floats, { id, text, color, ic }] }));
        this.timers.push(setTimeout(() => propHud.setState((s) => ({ floats: s.floats.filter((f) => f.id !== id) })), 900));
    }

    private thumb(e: Ent): string {
        let t = this.thumbs.get(e.i);
        if (t === undefined) { try { t = this.engine?.thumbnails.avatar(e.av, 'head', 64) ?? ''; } catch { t = ''; } this.thumbs.set(e.i, t); }
        return t;
    }

    private publish(dt: number): void {
        const R = this.rules, e = this.me, H = propHud.getState(), patch: Partial<PropHud> = {}, inp = this.engine!.input, touch = inp.touch.visible;
        const set = <K extends keyof PropHud>(k: K, v: PropHud[K]) => { if (H[k] !== v) patch[k] = v; };
        const segKey = (s: Seg[]) => s.map((x) => (x.k ? '[' : '') + (x.b ? '*' : '') + x.t + (x.c ?? '') + (x.ic ? '{' + this.icKey(x.ic) : '')).join('|');
        const setSegs = (k: 'as' | 'hint' | 'aim', v: Seg[]) => { if (segKey(H[k]) !== segKey(v)) patch[k] = v; };
        const ph = R.phase, over = ph === 'over';
        set('touch', touch);
        set('round', `ROUND ${Math.max(1, R.round)}/${this.cfg.rounds}`);
        set('phase', ph);
        set('time', ph === 'hide' || ph === 'hunt' ? fmtTime(R.t) : '');
        const left = R.hiding(); set('hiding', `${left}/${R.hTotal || left} hiding`);
        // the role, what you are, health and score
        const spec = this.watching || (!!e && e.role === 'spec');
        const sTg = (spec || this.peek) && !this.spec.free ? this.specTarget() : null, sT = sTg && sTg.prop >= 0 ? this.types[sTg.prop]! : null;
        const T = e && e.prop >= 0 ? this.types[e.prop]! : null;
        if (spec) {
            set('role', 'spec'); set('roleText', this.watching ? 'WATCHING' : 'SPECTATING');
            setSegs('as', sTg ? [{ t: sTg.name, ic: sTg.role === 'hider' ? PI.hider : PI.seeker }, ...(sT ? [{ t: ' · ' }, { t: sT.name, ic: sT.icon }] : [])] : [{ t: 'free camera', ic: PI.free }]);
            set('asWarn', false); set('dizzy', false);
        } else if (e && e.role === 'hider') {
            set('role', 'hider'); set('roleText', 'HIDER');
            setSegs('as', T ? [{ t: T.name, ic: T.icon }, ...(e.locked ? [{ t: '', ic: PI.lock }] : [])] : [{ t: 'not a prop yet!' }]);
            set('asWarn', !T); set('dizzy', false);
        } else if (e) {
            set('role', 'seeker'); set('roleText', 'SEEKER');
            setSegs('as', e.caught ? [{ t: 'found · now seeking' }] : []); set('asWarn', false); set('dizzy', e.stunT > 0);
        }
        const hpE = sTg ?? e;
        if (hpE) { set('hp', Math.max(0, Math.round(hpE.hp))); set('hpMax', R.maxHp(hpE)); set('heart', hpE.role !== 'hider'); }
        set('score', e ? e.score : 0);
        // the hint under it
        const autoIn = this.cfg.auto && ph === 'hunt' && e?.role === 'hider' && T ? Math.max(0, Math.ceil(e.autoT)) : null;
        set('auto', autoIn);
        setSegs('hint', over ? [] : this.hint(touch, T));
        // the middle of the screen
        const seek = !!e && e.role === 'seeker' && !over;
        set('cross', seek ? (this.lock ? 'seek locked' : 'seek') : e?.role === 'hider' && !over && !this.peek ? 'hide' : '');
        this.hitT = Math.max(0, this.hitT - dt); propLive.hit = this.hitT > 0 ? 1 : 0;
        this.hurtT = Math.max(0, this.hurtT - dt); propLive.dmg = this.hurtT > 0 ? this.hurtT * 2 : (e?.role === 'seeker' && e.hp < 30 && !over ? 0.35 : 0);
        const ap = this.aim >= 0 ? this.types[this.map.props[this.aim]!.t]! : null;
        setSegs('aim', ap ? [touch ? { t: '', ic: PI.become } : { t: 'E', k: true }, { t: ' Become ' }, { t: ap.name, b: true, ic: ap.icon }] : []);
        if (H.msg) { this.msgT -= dt; if (this.msgT <= 0) patch.msg = null; }
        // seekers wait blind while the hiders hide
        const blind = e?.role === 'seeker' && ph === 'hide' ? Math.max(0, Math.ceil(R.t)) : null;
        set('blind', blind);
        if (this.feed.length && this.feed[this.feed.length - 1]!.until < this.time) { this.feed = this.feed.filter((x) => x.until >= this.time); patch.feed = this.feed.map(({ id, segs }) => ({ id, segs })); }
        // names over your fellow hiders (and everyone, spectating); taunt markers for seekers; the locked-on hider
        const W = this.engine!.width, Hh = this.engine!.height, cam = this.camera, p = new V();
        const tags: typeof propLive.tags = [];
        if ((e?.role === 'hider' || spec || this.cheat.xray) && !over) for (const o of this.ents) {
            if (o === e || o.gone || !(o.role === 'hider' || (spec && o.role === 'seeker'))) continue;
            if (!o.ch.hidden) continue;   // walking about as themselves: their own name tag shows already
            const hh = o.prop >= 0 ? this.types[o.prop]!.h : HGT;
            p.copy(o.ch.av.root.position); p.y += hh + 0.8; p.project(cam);
            if (p.z > 1 || Math.abs(p.x) > 1.1 || Math.abs(p.y) > 1.1) continue;
            tags.push({ x: (p.x + 1) / 2 * W, y: (1 - p.y) / 2 * Hh, text: o.name, cls: (o.role === 'seeker' ? ' sk' : '') + (spec && o.i === this.spec.i && !this.spec.free ? ' cur' : '') });
        }
        propLive.tags = tags;
        propLive.lock = null;
        if (this.lock && seek) {
            const t = this.ents[this.lock.i];
            if (t && !t.gone) {
                const T2 = t.prop >= 0 ? this.types[t.prop]! : null;
                p.copy(t.ch.av.root.position); p.y += T2 ? T2.h / 2 : 3; p.project(cam);
                if (p.z < 1) propLive.lock = { x: (p.x + 1) / 2 * W, y: (1 - p.y) / 2 * Hh, size: clamp(380 / Math.max(4, this.posOf(t).distanceTo(this.posOf(e))) * (T2 ? Math.max(T2.w, T2.h) / 2.5 : 1.6), 34, 150) };
            }
        }
        const marks: typeof propLive.marks = [];
        for (let k = this.marks.length - 1; k >= 0; k--) {
            const m = this.marks[k]!; m.t -= dt; if (m.t <= 0) { this.marks.splice(k, 1); continue; }
            p.copy(m.p).project(cam); let x = (p.x + 1) / 2 * W, y = (1 - p.y) / 2 * Hh, edge = false;
            if (p.z > 1) { x = W - x; y = Hh - y; edge = true; }
            if (x < 40 || x > W - 40 || y < 60 || y > Hh - 60) edge = true;
            marks.push({ x: clamp(x, 40, W - 40), y: clamp(y, 60, Hh - 60), text: m.txt, auto: m.auto, edge, o: Math.min(1, m.t) });
        }
        propLive.marks = marks;
        // the scoreboard while Tab is held (touch: the list button)
        const showB = (inp.held('pBoard')) && !over;
        if (showB) {
            const rows: BoardRow[] = [...this.ents].sort((a, b) => b.score - a.score).map((o) => ({
                i: o.i, img: this.thumb(o), name: o.name, finds: o.finds, score: o.score, me: o === e, gone: o.gone,
                role: o.gone ? 'left' : o.role === 'spec' ? 'watching' : o.role === 'hider' ? (e?.role !== 'seeker' || ph === 'post' ? 'hiding' : '?') : o.caught ? 'found' : 'seeker',
            }));
            const k = rows.map((r) => r.i + r.role + r.score + r.finds).join();
            if (k !== this.boardKey) { this.boardKey = k; patch.board = rows; }
        } else if (H.board) { patch.board = null; this.boardKey = ''; }
        set('click', !touch && !over && !inp.locked && !this.watching && !this.resultsShown && this.started);
        // the results countdown
        if (H.results && H.results.left !== null && Math.ceil(this.resultsLeft) !== H.results.left) patch.results = { ...H.results, left: Math.ceil(this.resultsLeft) };
        if (Object.keys(patch).length) propHud.setState(patch);
        this.touchButtons(touch, spec);
    }

    private hint(touch: boolean, T: PropType | null): Seg[] {
        const e = this.me, cfg = this.cfg, ph = this.rules.phase;
        if (this.peek) return md(touch ? "{peek} *Watching* · you're still hidden where you left your prop · {prev}{next} switch player · {free} free camera · {peek} back to your prop"
            : "{peek} *Watching* · you're still hidden where you left your prop · [Click] / [←] [→] switch player · [F] free camera · [V] back to your prop");
        if (this.watching || e?.role === 'spec') {
            if (touch) return md(this.spec.free ? 'Stick: fly · JUMP up · {free} follow a player · {board} scores' : '{prev}{next} switch player · {free} free camera · drag to look · {board} scores');
            return md(this.spec.free ? '[WASD] fly · [Space] up · [Shift] down · [F] follow a player · [Tab] scores' : '[Click] / [←] [→] switch player · [F] free camera · [Wheel] zoom · [Tab] scores');
        }
        if (!e) return [];
        if (e.role === 'hider') {
            const cd: Seg[] = e.tauntCd > 0 ? [{ t: ` ${Math.ceil(e.tauntCd)}s`, c: '#ffd23f' }] : [];
            if (touch) return T ? [...md('{become} copy another prop · {lock} lock rotation · {taunt} taunt (+3)'), ...cd, ...md(' · {peek} watch the others')]
                : md('Aim at a prop + {become} to become it · stick to move · {peek} watch the others');
            return T ? [...md(`[E] copy another prop · [R] ${e.locked ? 'unlock' : 'lock'} rotation · [T] taunt (+3)`), ...cd, ...md(' · [Space] jump · [Wheel] zoom · [V] watch the others')]
                : md('Aim at a prop + [E] (or click) to become it · [WASD] move · [Space] jump · [V] watch the others');
        }
        const lock = cfg.lock ? ' and lock your aim on' : '', sp = e.caught && ph === 'hunt';
        if (touch) return md(`Hold {fire} to blast a prop · hits on hiders +1 and heal you${lock} · real props cost ${MISS} {heart}${sp ? ' · {peek} spectate' : ''}`);
        return md(`[Click] blast a prop · hits on hiders +1 and heal you${lock} · real props cost ${MISS} {heart} · [Tab] scores${sp ? ' · [V] spectate' : ''}`);
    }

    /** show the touch buttons that fit what you're doing */
    private touchButtons(touch: boolean, spec: boolean): void {
        if (!touch || !this.buttons.fire) return;
        const e = this.me, over = this.rules.phase === 'over', B = this.buttons;
        const hider = !!e && e.role === 'hider' && !this.peek && !over, seeker = !!e && e.role === 'seeker' && !over, watch = (spec || this.peek) && !over;
        const show = (k: string, on: boolean) => { const b = B[k]; if (b && b.el.classList.contains('hide') === on) b.show(on); };
        show('become', hider); show('lock', hider && !!e && e.prop >= 0); show('taunt', hider);
        show('peek', (!!e && e.role === 'hider' && !over) || (seeker && !!e?.caught));
        show('fire', seeker && this.rules.phase !== 'hide'); show('prev', watch); show('next', watch); show('free', watch); show('board', !over);
        this.engine!.input.touch.showBuiltIn('jump', !over && (!spec && !this.peek || this.spec.free));
        this.engine!.input.touch.showBuiltIn('sprint', seeker || (!!e && e.role === 'hider' && e.prop < 0));
        if (B.taunt && e) B.taunt.setCooldown(e.tauntCd > 0 ? e.tauntCd / TAUNT_CD : 0, e.tauntCd > 0 ? String(Math.ceil(e.tauntCd)) : '');
    }

    // ---------- the results ----------
    private showResults(m: OverMsg): void {
        if (this.resultsShown) return;
        this.resultsShown = true;
        const rows = PropRules.ranked(m.rows), top = rows[0], me = this.me, mine = me ? rows.find((r) => r.i === me.i) : undefined;
        const won = !!me && PropRules.won(m.rows, me.i);
        const sim = this.isSim();
        this.resultsLeft = this.online ? RESULTS_FOR : 0;
        propHud.setState({
            msg: null, board: null,
            results: {
                title: won ? 'YOU WIN!' : `${top ? top.name : '?'} WINS`,
                sub: `${m.rounds} round${m.rounds === 1 ? '' : 's'}${mine ? ` · you scored ${mine.sc} (#${rows.indexOf(mine) + 1} of ${rows.length})` : ''}`,
                rows: rows.map((r) => { const e = this.ents[r.i]; return { i: r.i, img: e ? this.thumb(e) : '', name: r.name, finds: r.fd, surv: r.sv, taunts: r.ta, score: r.sc, me: !!me && r.i === me.i, gone: !!r.gone }; }),
                main: this.watching ? 'Back to town' : !this.online ? 'Rematch' : sim ? 'Back to lobby' : 'Leave',
                alt: this.online ? null : 'Back to Town',
                left: this.online ? RESULTS_FOR : null,
            },
        });
        this.lock = null; this.peek = false;
        const inp = this.engine?.input;
        if (inp) { inp.wantLock = false; if (inp.locked) document.exitPointerLock(); this.releaseEnter?.(); this.releaseEnter = inp.capture(['Enter', 'NumpadEnter']); inp.bind('pAgain', ['Enter', 'NumpadEnter']); }
        if (won) { this.engine?.sound.win(); if (me) this.fx.confetti(this.posOf(me)); } else this.engine?.sound.door();
        if (me && !this.statted) {
            this.statted = true;
            if (won) this.ctx.stats({ wins: 1, w_prop: 1 });
            if (me.finds > 0) this.ctx.stats({ kills: me.finds });
        }
    }

    private resultsMain(): void {
        if (!this.resultsShown) return;
        this.engine?.sound.click();
        if (this.watching) { this.ctx.leave(); return; }
        if (!this.online) { this.rematch(); return; }
        if (this.isSim()) this.endMatch(); else this.ctx.leave();
    }

    private resultsAlt(): void { if (this.resultsShown) { this.engine?.sound.click(); this.ctx.end(); } }

    private endMatch(): void {
        if (this.ended) return;
        this.ended = true;
        const top = PropRules.ranked(this.rules.rows())[0];
        this.ctx.end({ w: top ? top.name : null });
    }

    /** alone: the same settings again, with new bots */
    private rematch(): void {
        const meE = this.roster.find((r) => r.id === this.ctx.me);
        const players: LobbyPlayer[] = [{ id: this.ctx.me, name: meE?.name ?? this.ctx.myAvatar.name, pick: {}, party: null, av: this.ctx.myAvatar }];
        this.roster = buildRoster({ cfg: this.ctx.cfg, players, seed: (Math.random() * 0x7fffffff) | 0 }, randomAvatarFor);
        this.ctx.roster.splice(0, this.ctx.roster.length, ...this.roster);
        this.releaseEnter?.(); this.releaseEnter = null;
        this.engine?.input.unbind('pAgain');
        for (const p of this.map.props) if (p.wob) { p.wob = 0; setPropMatrix(p, this.map.inst[p.t]!, 0); }
        Object.assign(this, { resultsShown: false, ended: false, statted: false, resultsLeft: 0, peek: false, lock: null, marks: [], feed: [], aim: -1 });
        this.spec.i = -1; this.spec.free = false;
        this.thumbs.clear();
        this.newMatch();
        propHud.setState({ results: null, feed: [], msg: null });
        this.start();
    }

    // ---------- done ----------
    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        if (!this.watching && this.playSecs >= 30) this.ctx.stats({ mins: Math.max(1, Math.round(this.playSecs / 60)) });
        for (const off of this.offs) off();
        this.offs = [];
        for (const t of this.timers) clearTimeout(t);
        this.unbind();
        for (const e of this.ents) this.dropView(e);
        this.ents = [];
        if (this.vm) disposeGroup(this.vm);
        this.sel.removeFromParent(); this.sel.geometry.dispose(); (this.sel.material as THREE.Material).dispose();
        this.fx.dispose();
        this.map.dispose();
        this.world.dispose();
        this.lib.dispose();
        this.sky.dispose();
        this.sun.shadow.map?.dispose();
        this.env?.dispose(); this.scene.environment = null;
        resetPropHud();
        Object.assign(this.cheat, { xray: false, fast: false, nocd: false, god: false, freeze: false });
    }
}

/** a match (index.ts calls this) */
export function createProp(ctx: MatchContext): PropMatch { return new PropMatch(ctx); }
