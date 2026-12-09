// One Wobbly Smash match on screen: its own scene (the stadium, its night-time light), the camera behind you looking
// over the net, your controls (keyboard + mouse, touch), the other players over the mesh, the HUD store and the
// results. The rules are in game.ts; this file connects them to the engine.

import * as THREE from 'three';
import { Sky, type Engine, type QualitySpec, type QualityTier, type Scene } from '../../engine';
import type { TouchButton } from '../../engine/touch';
import { clamp } from '../../engine/math';
import type { Json } from '../../../shared/protocol';
import { hudStore, toast } from '../../state/hud';
import { settingsStore } from '../../state/settings';
import type { LobbyPlayer, MatchContext, RosterEntry } from '../types';
import { Arena, LIGHT } from './arena';
import { CourtFx } from './fx';
import { iWon, noCheats, SmashGame, type Ent, type MyInput, type PointMsg, type Res } from './game';
import { POWERS, ULTS } from './info';
import { ICONS, svgIcon } from '../../icons';
import i_swing from '@phosphor-icons/core/fill/racquet-fill.svg?raw';
import i_set from '@phosphor-icons/core/fill/arrow-fat-line-up-fill.svg?raw';
import i_dash from '@phosphor-icons/core/fill/sneaker-move-fill.svg?raw';
import { decodeState, encodeState } from './net';
import { addXp, bump, loadProg, saveProg, taskDef, xpNeed, type Prog } from './progress';
import { buildRoster, COL, DASH_CD, HW, L, RESULTS_FOR, SET_CD, SMS, SWING_CD, chargeOf, firstServe, lookShot, normCfg, powerOf, simLand, ultOf, type SmashCfg } from './rules';
import { smashSound } from './sound';
import { resetSmashHud, smashActions, smashLive, smashStore, type ResultRow } from './store';
import { PlayerView } from './view';

const V = THREE.Vector3;
/** the old game's mouse feel: yaw 0.0024 and pitch 0.0018 a pixel (the engine's look is 0.0045 and 0.0035) */
const YAW_K = 0.0024 / 0.0045, PITCH_K = 0.0018 / 0.0035;
const fmt = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const KEYS: Record<string, string[]> = {
    smSwing: ['KeyF'], smSet: ['KeyE'], smDash: ['KeyQ'], smPower: ['Digit1'], smUlt: ['Digit2'],
    // the town's own uses of these keys, off while the match runs
    use: [], emote1: [], emote2: [], horn: [],
};
const WATCH_KEYS: Record<string, string[]> = { wNext: ['ArrowRight', 'KeyD', 'Tab'], wPrev: ['ArrowLeft', 'KeyA'], players: [] };

export class SmashMatch implements Scene {
    readonly scene = new THREE.Scene();
    readonly camera = new THREE.PerspectiveCamera(66, 1, 0.1, 2000);
    game!: SmashGame;
    /** the admin powers switched on; every new game (a rematch) gets the same ones */
    readonly cheat = noCheats();
    private engine: Engine | null = null;
    private cfg: SmashCfg;
    private roster: RosterEntry[];
    private arena: Arena | null = null;
    private fx: CourtFx | null = null;
    private sky: Sky | null = null;
    private sun = new THREE.DirectionalLight('#ffffff', 2.3);
    private hemi = new THREE.HemisphereLight('#d6e8ff', '#24346e', 1.35);
    private views: PlayerView[] = [];
    private offs: (() => void)[] = [];
    private restore: (() => void) | null = null;
    private release: (() => void) | null = null;
    private buttons: TouchButton[] = [];
    private started = false;
    private disposed = false;
    // camera
    private cam = { yaw: 0, pitch: 0.27, dist: 7.2, focus: new V() };
    private shift = false;
    private follow = 0;
    // network
    private stepN = 0;
    // results
    private resultsLeft = 0;
    private ended = false;
    private prog: Prog = loadProg();
    private xp = 0;
    private playSecs = 0;
    private flashA = 0;
    private bannerN = 0;
    private aimShow = { x: 0, z: 0, bad: false, wall: null as null | { x: number; y: number; z: number } };

    constructor(readonly ctx: MatchContext) {
        this.cfg = normCfg(ctx.cfg);
        this.roster = ctx.roster;
        this.makeGame(firstServe(ctx.seed));
        if (ctx.mesh) this.offs.push(ctx.mesh.on('message', (from, d) => this.onMessage(from, d)));
        this.hemi.color.set(LIGHT.hemiSky); this.hemi.groundColor.set(LIGHT.hemiGnd); this.hemi.intensity = LIGHT.hemi;
        this.scene.add(this.hemi);
        this.sun.color.set(LIGHT.sun); this.sun.intensity = LIGHT.sunInt;
        Object.assign(this.sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 1, far: 500 });
        this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.05;
        this.scene.add(this.sun); this.scene.add(this.sun.target);
        this.scene.fog = new THREE.Fog(LIGHT.fog, LIGHT.near, LIGHT.far);
        smashActions.lockMouse = () => this.engine?.input.lockPointer();
        smashActions.main = () => this.resultsMain();
        smashActions.alt = () => this.resultsAlt();
        smashActions.leave = () => this.ctx.leave();
        smashActions.watchNext = (d) => this.watchNext(d);
        smashActions.press = (a, down) => { const inp = this.engine?.input; if (inp) inp.setHeld(a, down, 8); };
    }

    get online(): boolean { return !!this.ctx.mesh; }
    get watching(): boolean { return this.ctx.watching; }

    private makeGame(serveTeam: number): void {
        const ctx = this.ctx, mesh = ctx.mesh && !ctx.watching ? ctx.mesh : null;
        this.game = new SmashGame({ roster: this.roster, cfg: this.cfg, me: ctx.watching ? '' : ctx.me, watching: ctx.watching, isSim: () => ctx.isSim(), simId: () => ctx.simId(), serveTeam }, {
            snd: (k, p) => { if (this.engine) smashSound(this.engine.sound, k, p); },
            burst: (...a) => this.fx?.burst(...a),
            banner: (big, small, color, dur) => smashStore.setState({ banner: { big, small, color, dur, key: ++this.bannerN } }),
            flash: (a) => { this.flashA = a; },
            fx: (e, kind) => { if (kind === 'tremor') this.fx?.tremor(-e.side); if (kind === 'banner') this.fx?.banner(e.p.x, e.p.z); },
            point: (d, won) => this.onPoint(d, won),
            task: (id, n) => this.task(id, n),
            toast: (t) => toast(t, 1600),
            send: mesh ? (d) => mesh.send(d) : undefined,
            clock: ctx.net && ctx.mesh ? () => ctx.net!.serverNow() : undefined,
            results: (res) => this.showResults(res),
        });
        this.game.cheat = this.cheat;
    }

    // ---------- the Scene ----------
    enter(engine: Engine): void {
        this.engine = engine;
        const low = engine.quality === 'low';
        this.sky = new Sky(this.scene);
        this.sky.top.set(LIGHT.top); this.sky.bottom.set(LIGHT.bot);
        const sd = new V(Math.cos(LIGHT.az) * Math.cos(LIGHT.elev), Math.sin(LIGHT.elev), Math.sin(LIGHT.az) * Math.cos(LIGHT.elev)).normalize();
        this.sky.sun.material.opacity = 0;
        this.sky.moon.position.copy(sd).multiplyScalar(1300); this.sky.moon.lookAt(0, 0, 0); this.sky.moon.material.opacity = 1;
        this.sky.starOpacity = LIGHT.stars;
        this.sun.position.copy(sd).multiplyScalar(200); this.sun.target.position.set(0, 0, 0);
        this.arena = new Arena(low);
        this.scene.add(this.arena.group);
        this.fx = new CourtFx(this.arena.group, low);
        this.makeViews();
        this.bindInput(engine);
        this.onQuality(engine.quality, engine.spec);
        this.resetCamera();
        this.buildHud();
    }

    exit(): void { this.cleanup(); }

    exposure(): number { return LIGHT.exposure; }
    bloom(): readonly [number, number] { return LIGHT.bloom; }

    onQuality(q: QualityTier, spec: QualitySpec): void {
        this.sun.castShadow = spec.shadows;
        const sz = spec.shadowSize;
        if (this.sun.shadow.mapSize.x !== sz) { this.sun.shadow.mapSize.set(sz, sz); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; }
        const fog = this.scene.fog as THREE.Fog;
        fog.far = q === 'low' ? Math.min(LIGHT.far, 700) : LIGHT.far;
    }

    resetCharacter(): void { const e = this.game.me; if (e && e.local && !this.game.over) this.game.place(e, e.home.x, e.home.z); }

    private makeViews(): void {
        for (const v of this.views) v.dispose();
        this.views = [];
        if (!this.arena || !this.fx) return;
        for (const e of this.game.ents) {
            const av = e.mine ? this.ctx.myAvatar : this.ctx.avatarOf(e.id);
            this.views.push(new PlayerView(e, { ...av, name: e.name }, this.scene, this.game.world, this.arena.group, this.fx, e.mine ? null : COL[e.team]));
        }
    }

    private bindInput(engine: Engine): void {
        const inp = engine.input, T = inp.touch;
        this.restore = inp.pushBindings(this.watching ? { ...KEYS, ...WATCH_KEYS } : KEYS);
        inp.wantLock = false;
        T.showBuiltIn('use', false); T.showBuiltIn('sprint', false);
        if (this.watching) {
            T.showBuiltIn('jump', false);
            this.offs.push(
                inp.onPress('wNext', () => this.watchNext(1)), inp.onPress('wPrev', () => this.watchNext(-1)),
                inp.onPress('mouse0', () => { if (!this.game.over) this.watchNext(1); }), inp.onPress('mouse2', () => { if (!this.game.over) this.watchNext(-1); }),
            );
            this.buttons.push(T.addButton({ action: 'wNext', svg: svgIcon(ICONS.caretRight), big: true, className: 'smash-tb smash-tb-w' }), T.addButton({ action: 'wPrev', svg: svgIcon(ICONS.caretLeft), className: 'smash-tb smash-tb-w' }));
            return;
        }
        // touch: the old layout, round the jump button; icons for swing, set, dash, my power and my ultimate
        const me = this.game.me;
        const add = (action: string, icon: string, right: number, bottom: number, size: number, cls = '') => { const b = T.addButton({ action, svg: svgIcon(icon), pos: { right, bottom, size }, className: 'smash-tb ' + cls }); this.buttons.push(b); return b; };
        add('smSwing', i_swing, 26, 130, 88, 'smash-tb-swing');
        add('smSet', i_set, 124, 120, 60, 'smash-tb-set');
        add('smDash', i_dash, 124, 190, 54, 'smash-tb-dash');
        add('smPower', POWERS[me?.power ?? 'freeze'].icon, 198, 214, 54, 'smash-tb-power');
        add('smUlt', ULTS[me?.ult ?? 'tremor'].icon, 190, 150, 54, 'smash-tb-ult');
        // shift lock (Ctrl) works here too, when it's on in the settings
        this.offs.push(inp.onPress('shiftLock', () => {
            if (!settingsStore.getState().shiftLock || this.game.over) return;
            this.shift = !this.shift; toast(this.shift ? 'Shift Lock on' : 'Shift Lock off', 900);
        }));
        this.shift = !!settingsStore.getState().shiftLock && !!hudStore.getState().shiftLock;
    }

    private unbindInput(): void {
        const inp = this.engine?.input; if (!inp) return;
        this.restore?.(); this.restore = null;
        this.release?.(); this.release = null;
        for (const b of this.buttons) b.remove();
        this.buttons = [];
        for (const a of ['smSwing', 'smSet', 'smDash', 'smPower', 'smUlt']) inp.setHeld(a, false, 8);
        for (const b of ['jump', 'use', 'sprint']) inp.touch.showBuiltIn(b, true);
        inp.wantLock = false;
    }

    private resetCamera(): void {
        this.cam.yaw = 0; this.cam.pitch = 0.27;
        const e = this.eye();
        if (e) this.cam.focus.set(e.body.x, 2.6 * SMS, e.body.z);
    }

    // ---------- the Match ----------
    start(): void {
        this.started = true;
        const g = this.game, ctx = this.ctx;
        if (this.online && ctx.room && ctx.net) {
            const since = (ctx.net.serverNow() - ctx.room.at) / 1000 - 0.5;
            if (this.watching || since > 3) { g.phase = 'serve'; g.stateT = 0; g.clock = Math.max(0, since - 3); }
            else if (since > 0) g.stateT = since;
        }
        if (this.watching) {
            const first = g.ents.findIndex((e) => e.human);
            this.follow = first >= 0 ? first : 0;
            this.resetCamera();
            smashStore.setState({ banner: { big: 'WATCHING', small: 'Wobbly Smash', color: '#f1c40f', dur: 1.6, key: ++this.bannerN } });
        }
    }

    onPeerLeft(id: string): void {
        const name = this.game.playerLeft(id);
        if (name) toast(`${this.ctx.nameOf(id)} left · a bot took over`, 2500);
    }

    onSimChange(_sim: string, mine: boolean): void {
        this.game.simChanged(mine);
        if (mine && !this.watching) toast("You're running the match now", 2000);
    }

    onWatcher(id: string): void { this.ctx.mesh?.send(this.game.snapshot(), { to: id }); }

    private onMessage(from: string, d: Json | Uint8Array): void {
        if (this.disposed) return;
        if (d instanceof Uint8Array) { const s = decodeState(d); if (s) this.game.gotStates(from, s.t, performance.now(), s.list); return; }
        if (!d || typeof d !== 'object' || Array.isArray(d)) return;
        this.game.got(from, d);
    }

    // ---------- every step ----------
    fixedUpdate(dt: number): void {
        if (!this.started || !this.engine || this.disposed) return;
        const g = this.game, inp = this.engine.input;
        let my: MyInput | null = null, shiftFace: number | null = null;
        if (!this.watching && g.me) {
            const mv = inp.readMove();
            my = {
                x: mv.x, y: mv.y, jump: inp.held('jump') || inp.pressed('jump'),
                swing: inp.pressed('smSwing') || inp.pressed('mouse0'), swingHeld: inp.held('smSwing') || inp.held('mouse0'),
                set: inp.pressed('smSet') || inp.pressed('mouse2'), dash: inp.pressed('smDash'), power: inp.pressed('smPower'), ult: inp.pressed('smUlt'),
            };
            const f = this.camDir();
            g.look.a = f.a; g.look.pitch = this.cam.pitch;
            g.aim.x = g.me.p.x + Math.sin(f.a) * 10; g.aim.z = g.me.p.z - Math.cos(f.a) * 10;
            if (this.shift) shiftFace = Math.atan2(f.x, f.z);
        }
        const paused = !this.online && !inp.enabled;
        g.step(dt, { my, shiftFace, paused, now: performance.now() });
        if (!paused && !g.over && g.phase !== 'countdown') this.playSecs += dt;
        // my players' state, 20 times a second
        if (this.online && !this.watching && ++this.stepN % 3 === 0) {
            const list = g.states();
            if (list.length) this.ctx.mesh!.send(encodeState(performance.now(), list), { reliable: false });
        }
        // online results stay up a while, then the sim takes everyone back
        if (g.over && this.resultsLeft > 0) {
            this.resultsLeft = Math.max(0, this.resultsLeft - dt);
            if (this.resultsLeft <= 0 && this.ctx.isSim() && !this.watching) this.endMatch();
        }
    }

    private endMatch(): void {
        if (this.ended) return;
        this.ended = true;
        const r = this.game.results;
        this.ctx.end(r ? { sc: r.sc } : null);
    }

    // ---------- the camera ----------
    private eye(): Ent | null { return this.game.me ?? (this.watching ? this.game.ents[this.follow] ?? null : null); }

    /** the way the camera looks (a = 0 looks at the net from team 0's end) */
    private camDir(): { x: number; y: number; z: number; a: number } {
        const E = this.eye(), a = this.cam.yaw + (E && E.side < 0 ? Math.PI : 0), p = this.cam.pitch;
        return { x: Math.sin(a) * Math.cos(p), y: -Math.sin(p), z: -Math.cos(a) * Math.cos(p), a };
    }

    private placeCamera(dt: number, goal: THREE.Vector3, keep: number, d: number): void {
        const C = this.cam, f = this.camDir(), c = this.camera;
        C.focus.lerp(goal, 1 - Math.pow(keep, dt));
        c.position.set(C.focus.x - f.x * d, Math.max(1.5, C.focus.y - f.y * d), C.focus.z - f.z * d);
        c.lookAt(C.focus.x + f.x * 6, C.focus.y + f.y * 6, C.focus.z + f.z * 6);
        const g = this.game;
        if (g.shake > 0) { c.position.x += (Math.random() - 0.5) * g.shake * 0.7; c.position.y += (Math.random() - 0.5) * g.shake * 0.7; g.shake = Math.max(0, g.shake - dt * 1.6); }
        c.updateMatrixWorld();
    }

    private cameraInput(): void {
        const inp = this.engine!.input, C = this.cam;
        const y = C.yaw - inp.look.x * YAW_K;
        C.yaw = Math.atan2(Math.sin(y), Math.cos(y));   // all the way round
        C.pitch = clamp(C.pitch + inp.look.y * PITCH_K, -0.6, 1.4);
        if (inp.zoom) C.dist = clamp(C.dist * Math.pow(1.08, inp.zoom), 5, 11);
    }

    // ---------- every frame ----------
    update(dt: number, alpha: number): void {
        if (!this.engine || this.disposed) return;
        const g = this.game, t = this.engine.time;
        for (const v of this.views) v.draw(dt, t, alpha, g, g.aimMate);
        if (!this.fx || !this.arena) return;
        this.fx.update(dt, t);
        this.arena.update(dt, t);
        this.cameraInput();
        if (this.watching) this.watchFrame(dt); else this.playerFrame(dt);
        this.sky?.follow(this.camera);
        this.fx.shuttle(g.sh, g.phase === 'rally', g.lastKind === 'smash', t);
        this.arena.drawScore(g.score);
        const touch = hudStore.getState().touch;
        this.engine.input.wantLock = !this.watching && !touch && !g.over && !!g.me;
        this.publish(dt);
    }

    private playerFrame(dt: number): void {
        const g = this.game, e = g.me; if (!e) return;
        const v = this.views[e.i], root = v.ch.av.root.position, f = this.camDir();
        // the camera sits behind you looking over the net; the middle of the screen is where your shot goes
        const goal = new V(root.x, root.y * 0.5 + 2.6 * SMS, root.z);
        if (this.shift) goal.add(new V(Math.cos(f.a) * 1.75, 0, Math.sin(f.a) * 1.75));   // shift lock: over the right shoulder
        this.placeCamera(dt, goal, 0.0005, this.cam.dist * SMS);
        // pass target: the reticle on a teammate
        const cp = this.camera.position;
        g.aimMate = null;
        for (const q of g.team(e.team)) {
            if (q === e) continue;
            const vx = q.body.x - cp.x, vy = q.body.y + 4 - cp.y, vz = q.body.z - cp.z, vl = Math.hypot(vx, vy, vz);
            if ((vx * f.x + vy * f.y + vz * f.z) / vl > Math.cos(0.12) && vl < 16 * SMS) { g.aimMate = q; break; }
        }
        // the shot you'd hit right now: from the shuttle if it's close, else from your racket
        const S = g.sh, near = !S.held && S.pz * e.side > -0.05 && Math.hypot(S.px - e.p.x, S.pz - e.p.z) < 4.5;
        const from = S.held === e ? g.racketOf(e) : near ? { x: S.px, y: S.py, z: S.pz } : g.racketOf(e);
        const chg = e.charging ? chargeOf(e.chargeT) : 0;
        const shot = lookShot(f.a, this.cam.pitch, S.held === e ? Math.min(chg, 0.9) : chg, from.y, e.p.y, e.overdrive), r = simLand(from.x, from.y, from.z, shot.v[0], shot.v[1], shot.v[2], 0);
        this.aimShow.wall = r.wall; this.aimShow.bad = r.netted || r.z * e.side > -0.05 || Math.abs(r.z) > L;
        this.aimShow.x = clamp(r.x, -HW, HW); this.aimShow.z = r.z;
        const FX = this.fx!, t = this.engine!.time;
        const ch = e.charging ? clamp(e.chargeT / 0.75, 0, 1) : 0;
        FX.aim.position.set(this.aimShow.x, 0.035, this.aimShow.z); FX.aim.scale.setScalar(1 - ch * 0.35);
        FX.aim.material.opacity = (g.phase === 'rally' || g.phase === 'serve') && !g.over && !(g.aimMate && ch < 1) ? 0.55 + Math.sin(t * 6) * 0.15 : 0;
        FX.aim.material.color.set(this.aimShow.bad ? '#ff4d4d' : ch >= 1 || e.overdrive ? '#ff9f43' : this.aimShow.wall ? '#00e5ff' : '#f1c40f');
        const W = this.aimShow.wall;
        if (W && FX.aim.material.opacity > 0) { FX.wallMark.position.set(Math.sign(W.x) * (HW + 0.02), W.y, W.z); FX.wallMark.material.opacity = 0.85; }
        else FX.wallMark.material.opacity = 0;
        this.landMark(dt, e.side);
    }

    /** where the shuttle will come down on my side (red when it's going out) */
    private landMark(dt: number, side: number): void {
        const g = this.game, P = g.pred, land = this.fx!.land;
        if (g.phase === 'rally' && P.landN && P.land.z * side > 0) { land.position.set(P.land.x, 0.03, P.land.z); land.material.color.set(Math.abs(P.land.z) > L ? '#ff6b6b' : '#ffffff'); land.material.opacity = 0.35; }
        else if (g.phase !== 'point' && g.phase !== 'ending') land.material.opacity = Math.max(0, land.material.opacity - dt * 2);
    }

    // ---------- watching: ride along behind one player (click for the next one) ----------
    private watchNext(dir: number): void {
        const L2 = this.game.ents.filter((q) => !q.gone); if (!L2.length) return;
        const k = L2.findIndex((q) => q.i === this.follow);
        this.follow = L2[(k + dir + L2.length) % L2.length].i;
        this.engine?.sound.click();
    }

    private watchFrame(dt: number): void {
        const g = this.game, list = g.ents.filter((q) => !q.gone); if (!list.length) return;
        if (!g.ents[this.follow] || g.ents[this.follow].gone) this.follow = list[0].i;
        const e = g.ents[this.follow], root = this.views[e.i].ch.av.root.position;
        this.placeCamera(dt, new V(root.x, root.y * 0.5 + 2.6 * SMS, root.z), 0.002, this.cam.dist * SMS * 1.25);
        const FX = this.fx!;
        FX.aim.material.opacity = 0; FX.wallMark.material.opacity = 0;
        if (g.phase !== 'point' && g.phase !== 'ending') FX.land.material.opacity = Math.max(0, FX.land.material.opacity - dt * 2);
    }

    // ---------- points, tasks, the end ----------
    private onPoint(d: PointMsg, won: boolean): void {
        const FX = this.fx, A = this.arena;
        if (won) FX?.confetti(d.lx, d.lz);
        if (A) A.hype = 1.6;
        if (FX) { FX.land.position.set(d.lx, 0.03, d.lz); FX.land.material.opacity = 0.9; FX.land.material.color.set(Math.abs(d.lz) > L ? '#ff6b6b' : '#ffffff'); FX.clearTrail(); }
        const pop = smashStore.getState().pop;
        smashStore.setState({ pop: d.w === 0 ? [pop[0] + 1, pop[1]] : [pop[0], pop[1] + 1] });
    }

    private task(id: string, n = 1): void {
        if (this.watching) return;
        const done = bump(this.prog, id, n);
        for (const text of done) { toast(`Task done: ${text} · +100 XP`, 2200); this.addXp(100); }
        saveProg(this.prog);
        this.pubProg();
    }

    private addXp(n: number): void {
        this.xp += n;
        if (addXp(this.prog, n) > 0) { toast(`Smash level up! Lvl ${this.prog.lvl}`, 2400); this.engine?.sound.win(); }
        saveProg(this.prog);
        this.pubProg();
    }

    private pubProg(): void {
        const P = this.prog;
        smashStore.setState({ tasks: P.active.map((t) => { const d = taskDef(t.id)!; return { text: d.text, n: t.n, goal: d.goal }; }), lvl: P.lvl, xp: P.xp, need: xpNeed(P.lvl) });
    }

    private showResults(res: Res): void {
        const g = this.game, me = g.me, sc = res.sc, snd = this.engine?.sound;
        const myTeam = me ? me.team : 0, won = !!me && iWon(res, myTeam);
        if (!this.watching) {
            this.task('play'); if (won) this.task('win');
            this.addXp((won ? 150 : 60) + sc[myTeam] * 5);
            if (won) this.ctx.stats({ wins: 1, w_smash: 1 });
        }
        let title = won ? 'VICTORY' : 'DEFEAT', color = won ? '#f1c40f' : '#ff6b6b';
        if (this.watching) { const w = sc[0] > sc[1] ? 0 : 1; title = w === 0 ? 'HOME WINS' : 'AWAY WINS'; color = COL[w]; }
        const rows: ResultRow[] = res.rows.slice().sort((a, b) => a.t - b.t || b.h - a.h).map((r) => ({ i: r.i, name: r.name, t: r.t, h: r.h, s: r.s, st: r.st, w: r.w, me: !!me && r.i === me.i, gone: !!r.gone }));
        const sim = this.ctx.isSim();
        this.resultsLeft = this.online ? RESULTS_FOR : 0;
        smashStore.setState({
            results: {
                title, color, sc: [sc[0], sc[1]], rows,
                sub: this.watching ? fmt(res.clock) : `${fmt(res.clock)} · +${this.xp} XP · Smash level ${this.prog.lvl}`,
                main: this.watching ? 'Back to town' : this.online ? (sim ? 'Back to lobby' : 'Leave') : 'Rematch',
                alt: this.online ? null : 'Back to Town',
                left: this.online ? RESULTS_FOR : null,
            },
        });
        if (this.engine && !this.release) this.release = this.engine.input.capture(['Enter', 'NumpadEnter', 'Escape']);
        this.dropResultKeys(); this.resultOffs = this.resultKeys();
        if (won) { snd?.win(); if (me) this.fx?.confetti(me.p.x, me.p.z); } else snd?.door();
    }

    private resultOffs: (() => void)[] = [];
    private dropResultKeys(): void { for (const off of this.resultOffs) off(); this.resultOffs = []; }

    private resultKeys(): (() => void)[] {
        const inp = this.engine?.input; if (!inp) return [];
        inp.bind('smMain', ['Enter', 'NumpadEnter']); inp.bind('smAlt', ['Escape']);
        return [
            inp.onPress('smMain', () => this.resultsMain()), inp.onPress('smAlt', () => this.resultsAlt()),
            () => { inp.unbind('smMain'); inp.unbind('smAlt'); },
        ];
    }

    private resultsMain(): void {
        if (!this.game.over) return;
        if (this.watching) { this.ctx.leave(); return; }
        if (!this.online) { this.rematch(); return; }
        if (this.ctx.isSim()) this.endMatch(); else this.ctx.leave();
    }

    private resultsAlt(): void {
        if (!this.game.over) return;
        if (this.online) this.ctx.leave(); else this.ctx.end();
    }

    /** alone: the same settings again, with new bots */
    private rematch(): void {
        const me = this.roster.find((e) => e.id === this.ctx.me);
        const players: LobbyPlayer[] = [{ id: this.ctx.me, name: this.ctx.myAvatar.name, pick: { power: me ? powerOf(me) : 'freeze', ult: me ? ultOf(me) : 'tremor' }, party: null, av: this.ctx.myAvatar }];
        const seed = (Math.random() * 0x7fffffff) | 0;
        this.roster = buildRoster({ cfg: this.ctx.cfg, players, seed });
        this.release?.(); this.release = null;
        this.dropResultKeys();
        this.makeGame(Math.random() < 0.5 ? 0 : 1);
        this.fx?.reset();
        this.makeViews();
        this.ended = false; this.xp = 0; this.resultsLeft = 0;
        this.resetCamera();
        this.buildHud();
        this.start();
    }

    // ---------- the HUD ----------
    private buildHud(): void {
        resetSmashHud();
        const me = this.game.me;
        smashStore.setState({
            open: true, watching: this.watching, target: this.cfg.target,
            power: me ? { id: me.power, name: POWERS[me.power].name } : null, ult: me ? ULTS[me.ult].name : '',
        });
        this.pubProg();
    }

    private publish(dt: number): void {
        const g = this.game, e = g.me, st = smashStore.getState(), patch: Partial<typeof st> = {};
        if (st.sc[0] !== g.score[0] || st.sc[1] !== g.score[1]) patch.sc = [g.score[0], g.score[1]];
        const clock = fmt(g.clock); if (clock !== st.clock) patch.clock = clock;
        this.flashA = Math.max(0, this.flashA - dt * 2.5); smashLive.flash = this.flashA;
        const touch = hudStore.getState().touch, inp = this.engine!.input;
        if (this.watching) {
            const w = g.ents[this.follow];
            const watch = w ? { name: w.name, color: COL[w.team] } : null;
            if (JSON.stringify(watch) !== JSON.stringify(st.watch)) patch.watch = watch;
        } else if (e) {
            smashLive.ult = Math.floor(e.meter);
            smashLive.cd = [e.powerCD / POWERS[e.power].cd, e.dashCD / DASH_CD, e.swingCD / SWING_CD, e.setCD / SET_CD];
            smashLive.powerSecs = e.powerCD > 0 ? String(Math.ceil(e.powerCD)) : '';
            const c = e.charging ? chargeOf(e.chargeT) : 0;
            smashLive.charge = c; smashLive.charging = e.charging;
            const swingLit = e.charging && c >= 1, setLit = g.phase === 'rally' && g.canReach(e), powerLit = e.overdrive, ultReady = e.meter >= 100;
            if (swingLit !== st.swingLit) patch.swingLit = swingLit;
            if (setLit !== st.setLit) patch.setLit = setLit;
            if (powerLit !== st.powerLit) patch.powerLit = powerLit;
            if (ultReady !== st.ultReady) patch.ultReady = ultReady;
            const touches = g.phase === 'rally' && g.lastHitTeam === e.team && g.sh.pz * e.side > 0 ? g.touches[e.team] : null;
            if (touches !== st.touches) patch.touches = touches;
            let msg: { text: string; sub: string } | null = null;
            if (g.phase === 'serve' && g.sh.held === e) msg = { text: 'Your serve', sub: `Aim with the ${touch ? 'screen' : 'mouse'} · ${touch ? 'tap SWING' : 'press F or click'} to serve` };
            else if (g.phase === 'rally' && g.aimMate) msg = { text: '', sub: `Pass to ${g.aimMate.name} · a normal swing sets it up for them` };
            if (e.frozenT > 0) msg = { text: 'FROZEN!', sub: '' };
            if (JSON.stringify(msg) !== JSON.stringify(st.msg)) patch.msg = msg;
            if ((e.frozenT > 0) !== st.frozen) patch.frozen = e.frozenT > 0;
            const click = !touch && !inp.locked && !g.over;
            if (click !== st.click) patch.click = click;
            this.touchCooldowns(e);
        }
        if (st.results && st.results.left !== null && Math.ceil(this.resultsLeft) !== st.results.left) patch.results = { ...st.results, left: Math.ceil(this.resultsLeft) };
        if (Object.keys(patch).length) smashStore.setState(patch);
    }

    /** the touch buttons show their cooldown like the keyboard bar */
    private touchCooldowns(e: Ent): void {
        for (const b of this.buttons) {
            const a = b.el.dataset.action ?? '';
            if (a === 'smPower') b.setCooldown(e.powerCD / POWERS[e.power].cd, e.powerCD > 0 ? String(Math.ceil(e.powerCD)) : undefined);
            else if (a === 'smDash') b.setCooldown(e.dashCD / DASH_CD);
            else if (a === 'smSwing') { b.setCooldown(e.swingCD / SWING_CD); b.el.classList.toggle('lit', e.charging && chargeOf(e.chargeT) >= 1); }
            else if (a === 'smSet') b.setCooldown(e.setCD / SET_CD);
            else if (a === 'smUlt') { b.setCooldown(1 - Math.min(100, e.meter) / 100); b.el.classList.toggle('lit', e.meter >= 100); }
        }
    }

    // ---------- done ----------
    private cleanup(): void {
        if (!this.engine) return;
        this.unbindInput();
        this.engine = null;
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        if (!this.watching) { const mins = Math.floor(this.playSecs / 60); if (mins > 0) this.ctx.stats({ mins }); }
        for (const off of this.offs) off();
        this.offs = [];
        this.dropResultKeys();
        this.cleanup();
        for (const v of this.views) v.dispose();
        this.views = [];
        this.fx?.dispose(); this.fx = null;
        this.arena?.dispose(); this.arena = null;
        this.sky?.dispose(); this.sky = null;
        this.sun.shadow.map?.dispose();
        resetSmashHud();
        Object.assign(this.cheat, noCheats());
        smashActions.lockMouse = smashActions.main = smashActions.alt = smashActions.leave = () => {};
        smashActions.watchNext = () => {}; smashActions.press = () => {};
    }
}
