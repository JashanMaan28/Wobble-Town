// One Wobble Brawl match on screen: its own scene (the stage, sky, light), the camera, your controls, the other
// players over the mesh, and the HUD store. The rules are in sim.ts; this file connects them to the engine.
//
// Online, every game runs the fighters it owns (sim.ts explains who owns what) and sends their state up to 30 times a
// second, unreliable; events (moves, hits, KOs, the end) go reliable. Watchers draw everything and send nothing.

import * as THREE from 'three';
import { DEFAULT_BINDINGS, type Engine, type Scene, type QualitySpec, type QualityTier, Sky, type AvatarConfig } from '../../engine';
import { angLerp, clamp, lerp, seededRng } from '../../engine/math';
import { STEP_DT } from '../../engine/constants';
import type { TouchButton } from '../../engine/touch';
import type { Json } from '../../../shared/protocol';
import { hudStore } from '../../state/hud';
import { settingsStore } from '../../state/settings';
import type { LobbyPlayer, MatchContext, RosterEntry } from '../types';
import { BrawlFx } from './fx';
import { chest, flat } from './geom';
import { STAGE_INFO } from './info';
import type { Fighter, Inp, Seg, V3 } from './model';
import { decodeState, encodeState } from './netcode';
import { buildRoster, champOf, modeOf, normCfg, RESULTS_AT, RESULTS_FOR, shuffle, type BrawlCfg } from './rules';
import { Brawl, noCheats } from './sim';
import { brawlSound } from './sound';
import { buildStage, LIGHTS, makeEnv, sunDir, type StageMeshes } from './stages';
import { stageData } from './stagedata';
import { brawlActions, brawlLive, brawlStore, resetBrawlHud, type CardLive, type CardView, type FeedLine, type ResultRow } from './store';
import { FighterView } from './view';
import { svgIcon } from '../../icons';
import i_punch from '@phosphor-icons/core/fill/hand-fist-fill.svg?raw';
import i_block from '@phosphor-icons/core/fill/shield-fill.svg?raw';
import i_dash from '@phosphor-icons/core/fill/sneaker-move-fill.svg?raw';
import i_eye from '@phosphor-icons/core/fill/eye-fill.svg?raw';

const V = THREE.Vector3;
const MY_ACTIONS: Record<string, string[]> = {
    forward: ['KeyW'], back: ['KeyS'],
    bDash: ['KeyQ', 'KeyL'], bLock: ['KeyR'], bNext: ['Tab'], bUlt: ['KeyG'], bPunch: ['KeyJ'], bBlock: ['KeyF', 'KeyK'],
    bAb0: ['Digit1'], bAb1: ['Digit2'], bAb2: ['Digit3'], bAb3: ['Digit4'],
    bPitchUp: ['ArrowUp'], bPitchDown: ['ArrowDown'], bTurnL: ['ArrowLeft'], bTurnR: ['ArrowRight'],
        wNext: ['ArrowRight', 'KeyD', 'Tab'], wPrev: ['ArrowLeft', 'KeyA'], wCam: ['KeyV', 'KeyC'],
};
/** the town's keys this match takes over while it runs (given back afterwards) */
const TAKEN = ['forward', 'back', 'turnLeft', 'turnRight', 'emote1', 'emote2', 'emote3', 'emote4', 'emote5', 'players'];

interface Queued { jump: boolean; dash: boolean; m1: boolean; ab: number; ult: boolean }
const noQ = (): Queued => ({ jump: false, dash: false, m1: false, ab: -1, ult: false });

export class BrawlMatch implements Scene {
    readonly scene = new THREE.Scene();
    readonly camera = new THREE.PerspectiveCamera(70, 1, 0.1, 2000);
    sim!: Brawl;
    /** the admin powers switched on; every new sim (a rematch) gets the same ones */
    readonly cheat = noCheats();
    private engine: Engine | null = null;
    private cfg: BrawlCfg;
    private fx: BrawlFx | null = null;
    private views: FighterView[] = [];
    private stage: StageMeshes | null = null;
    private sky: Sky | null = null;
    private sun = new THREE.DirectionalLight('#fff3dc', 2.4);
    private hemi = new THREE.HemisphereLight('#e3f2ff', '#6b7a5a', 0.85);
    private env: THREE.WebGLRenderTarget | null = null;
    private offs: (() => void)[] = [];
    private buttons: TouchButton[] = [];
    private started = false;
    private disposed = false;
    private roster: RosterEntry[];
    private seed: number;
    // camera
    private cam = { yaw: 0, pitch: 0.3, target: new V() };
    private spec: Fighter | null = null;
    private lock: Fighter | null = null;
    private kbUsed = false;
    // input
    private q = noQ();
    private buf: { ab: number; ult: boolean; t: number } | null = null;
    // network
    private stepN = 0;
    // HUD
    private msgT = 0;
    private msgKey = 0;
    private feed: (FeedLine & { until: number })[] = [];
    private feedN = 0;
    private shownLive: CardLive[] = [];
    private resultsShown = false;
    private resultsLeft = 0;
    private ended = false;
    private time = 0;
    // watching
    private w = { i: 0, cam: 'follow' as 'follow' | 'over', userT: 0, dist: 20, outT: 0, dragLook: 0, wasDown: false };
    private snapApplied = false;
    /** who runs the bots right now (ctx.room is the room as it was at the start) */
    private simId: string | null;

    constructor(readonly ctx: MatchContext) {
        this.cfg = normCfg(ctx.cfg);
        this.roster = ctx.roster;
        this.seed = ctx.seed;
        this.simId = ctx.mesh ? (ctx.room?.sim ?? ctx.me) : null;
        this.makeSim();
        if (ctx.mesh) {
            this.offs.push(ctx.mesh.on('message', (from, d) => this.onMessage(from, d)));
        }
        this.scene.add(this.hemi);
        this.sun.castShadow = true;
        Object.assign(this.sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 1, far: 400 });
        this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.05;
        this.scene.add(this.sun); this.scene.add(this.sun.target);
        this.scene.fog = new THREE.Fog('#b8daf2', 300, 1300);
        brawlActions.lockMouse = () => this.engine?.input.lockPointer();
        brawlActions.main = () => this.resultsMain();
        brawlActions.alt = () => this.resultsAlt();
        brawlActions.leave = () => this.ctx.leave();
        brawlActions.watchNext = (d) => this.watchSwitch(d);
        brawlActions.watchCam = () => this.watchToggleCam();
    }

    get online(): boolean { return !!this.ctx.mesh; }
    get watching(): boolean { return this.ctx.watching; }

    private makeSim(): void {
        const ctx = this.ctx, mode = modeOf(this.cfg, this.roster.length), S = stageData(this.cfg.stage, this.cfg.size);
        const order = shuffle([...S.spawns], seededRng(this.seed ^ 0x5bd1e995));
        this.sim = new Brawl({ roster: this.roster, mode, stage: S, me: ctx.me, watching: ctx.watching, sim: this.simId, order }, {
            fx: { particle: (...a) => this.fx?.particle(...a), burst: (...a) => this.fx?.burst(...a), ring: (...a) => this.fx?.ring(...a), blast: (...a) => this.fx?.blast(...a), pillar: (...a) => this.fx?.pillar(...a), bolt: (...a) => this.fx?.bolt(...a),
                projectile: (k, c, s) => this.fxOrNull().projectile(k, c, s), spike: (c) => this.fx?.spike(c), storm: (f, l) => this.fx?.storm(f, l), tornado: () => this.fxOrNull().tornado(), hurricane: (f, l) => this.fx?.hurricane(f, l),
                chain: (a, b, l) => this.fx?.chain(a, b, l), mark: (t, l) => this.fx?.mark(t, l), eclipse: (c, l) => this.fx?.eclipse(c, l), koBeam: (p, c, col) => this.fx?.koBeam(p, c, col) },
            snd: (kind, pos) => { if (this.engine) brawlSound(this.engine.sound, kind, this.camera, pos); },
            msg: (text, sub, dur) => this.showMsg(text, sub ?? [], dur ?? 1.5),
            feed: (segs) => this.addFeed(segs),
            hurt: (big) => { brawlLive.dmg = big ? 0.85 : 0.4; },
            send: ctx.mesh && !ctx.watching ? (d, to) => ctx.mesh!.send(d, to ? { to } : undefined) : null,
            isSim: () => ctx.isSim(),
            now: () => performance.now(),
            used: () => { this.buf = null; },
        });
        this.sim.cheat = this.cheat;
        this.sim.playerInput = (f) => this.playerInput(f);
    }

    /** effects made before the scene is up go nowhere */
    private fxOrNull(): BrawlFx { return this.fx ?? (this.fx = new BrawlFx(this.scene, 64)); }

    // ---------- the Scene ----------
    enter(engine: Engine): void {
        this.engine = engine;
        const low = engine.quality === 'low', L = LIGHTS[this.cfg.stage];
        if (!this.fx || this.fx.max < 100) { this.fx?.dispose(); this.fx = new BrawlFx(this.scene, low ? 600 : 1500); }
        this.sky = new Sky(this.scene);
        this.stage = buildStage(this.cfg.stage, this.cfg.size, low);
        this.scene.add(this.stage.group);
        this.applyLight();
        try { this.env = makeEnv(engine.renderer, L); this.scene.environment = this.env.texture; } catch { /* no environment map: plainer metals */ }
        this.makeViews();
        this.bindKeys(engine);
        const me = this.sim.me ?? this.sim.fighters[0];
        if (me) { this.cam.yaw = me.yaw + Math.PI; this.cam.pitch = 0.3; this.cam.target.copy(chest(me, 4.4)); }
        this.camera.fov = 72;
        this.buildHud();
    }

    private applyLight(): void {
        const L = LIGHTS[this.cfg.stage], fog = this.scene.fog as THREE.Fog, low = this.engine?.quality === 'low';
        const sky = this.sky!;
        sky.top.set(L.top); sky.bottom.set(L.bot);
        fog.color.set(L.fog); fog.near = L.near; fog.far = low ? Math.min(L.far, 760) : L.far;
        const sd = sunDir(L);
        this.sun.position.copy(sd).multiplyScalar(200); this.sun.target.position.set(0, 0, 0);
        this.sun.color.set(L.sun); this.sun.intensity = L.sunInt;
        this.hemi.color.set(L.hemiSky); this.hemi.groundColor.set(L.hemiGnd); this.hemi.intensity = L.hemi;
        sky.sun.position.copy(sd).multiplyScalar(1300); sky.sun.lookAt(0, 0, 0); sky.sun.material.opacity = L.disc === 'sun' ? 1 : 0; sky.sun.material.color.set(L.sun).multiplyScalar(3);
        sky.moon.position.copy(sd).multiplyScalar(1300); sky.moon.lookAt(0, 0, 0); sky.moon.material.opacity = L.disc === 'moon' ? 1 : 0;
        sky.starOpacity = L.stars;
    }

    private makeViews(): void {
        for (const v of this.views) v.dispose();
        this.views = [];
        const t0 = this.sim.fighters[0]?.team ?? 0;
        for (const f of this.sim.fighters) {
            const e = this.roster[f.idx];
            const av: AvatarConfig = f.me ? this.ctx.myAvatar : this.ctx.avatarOf(e.id);
            let outline: string | null;
            if (f.me) outline = null;
            else if (this.watching) outline = this.sim.solo ? f.color : f.team === t0 ? '#3b8cff' : '#ff2b2b';
            else outline = f.ally ? '#3b8cff' : '#ff2b2b';
            this.views.push(new FighterView(f, av, outline, this.scene));
        }
    }

    private bindKeys(engine: Engine): void {
        const inp = engine.input;
        for (const a of TAKEN) inp.unbind(a);
        for (const [a, codes] of Object.entries(MY_ACTIONS)) inp.bind(a, codes);
        inp.wantLock = false;
        // touch: punch, block, dash, the four powers and the ultimate round the jump button
        inp.touch.showBuiltIn('use', false);
        if (!this.watching) {
            const C = this.sim.me?.C;
            const add = (action: string, icon: string, cls: string) => { const b = inp.touch.addButton({ action, svg: svgIcon(icon), className: 'brawl-tb ' + cls }); this.buttons.push(b); if (cls.includes('brawl-tb-a') || cls.includes('ult')) { const v = document.createElement('span'); v.className = 'brawl-cdv'; b.el.appendChild(v); } return b; };
            add('bPunch', i_punch, 'brawl-tb-punch');
            add('bBlock', i_block, 'brawl-tb-block');
            add('bDash', i_dash, 'brawl-tb-dash');
            if (C) C.moves.forEach((m, i) => add('bAb' + i, m.icon, 'brawl-tb-ab brawl-tb-a' + i));
            if (C) add('bUlt', C.ult.icon, 'brawl-tb-ult');
        } else {
            inp.touch.showBuiltIn('jump', false);
            inp.touch.showBuiltIn('sprint', false);
        }
    }

    private unbindKeys(): void {
        const inp = this.engine?.input; if (!inp) return;
        for (const a of Object.keys(MY_ACTIONS)) inp.unbind(a);
        for (const a of TAKEN) inp.bind(a, DEFAULT_BINDINGS[a] ?? []);
        for (const b of this.buttons) b.remove();
        this.buttons = [];
        inp.touch.showBuiltIn('jump', true);
        inp.touch.showBuiltIn('sprint', true);
        inp.wantLock = false;
    }

    exit(): void { this.cleanup(); }

    onQuality(_q: QualityTier, spec: QualitySpec): void {
        const sz = spec.shadowSize;
        if (this.sun.shadow.mapSize.x !== sz) { this.sun.shadow.mapSize.set(sz, sz); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; }
        if (this.sky) this.applyLight();
    }

    bloom(): readonly [number, number] { return LIGHTS[this.cfg.stage].bloom; }

    // ---------- the Match ----------
    start(): void {
        this.started = true;
        const P = this.sim.me, S = STAGE_INFO[this.cfg.stage].name, humans = this.roster.filter((e) => !e.bot).length;
        if (this.watching) {
            const since = this.ctx.room && this.ctx.net ? (this.ctx.net.serverNow() - this.ctx.room.at) / 1000 : 0;
            if (since > 0 && since < 3600) { this.sim.cd = 3.4 - since; if (this.sim.cd <= 0) { this.sim.phase = 'fight'; this.sim.cd = 0; } }
            const first = this.sim.fighters.findIndex((f) => f.human);
            this.w.i = first >= 0 ? first : 0;
            this.showMsg('WATCHING', [{ t: i_eye }, { t: ` ${S} · ${humans} players online` }], 1.8);
            return;
        }
        if (!P) return;
        const who = this.online ? ` · ${humans} players online` : '';
        this.showMsg('GET READY', this.sim.solo
            ? [{ t: P.C.icon, c: P.el }, { t: ` ${P.C.name} · everyone outlined in red is an enemy${who}` }]
            : [{ t: P.C.icon, c: P.el }, { t: ` ${P.C.name} · you're on ` }, { t: 'BLUE', c: '#6aa8ff' }, { t: ' · enemies are outlined ' }, { t: 'RED', c: '#ff4b4b' }, { t: who }], 1.8);
    }

    onPeerLeft(id: string): void { this.sim.playerLeft(id); }

    onSimChange(sim: string, mine: boolean): void { this.simId = sim; this.sim.simChanged(sim, mine, this.watching); }

    onWatcher(id: string): void {
        const B = this.sim;
        this.ctx.mesh?.send({
            k: 'snap', ph: B.phase, cd: Math.round(B.cd * 100) / 100, t: Math.round(B.t * 100) / 100, w: B.winner ? B.winner.idx : -1, wt: B.winTeam,
            f: B.fighters.map((f) => [f.stocks, f.out ? 1 : 0, f.dead ? 1 : 0, f.kos, f.falls, Math.round(f.dealt), Math.round(f.pct)]),
        }, { to: id });
    }

    private applySnap(d: Record<string, Json>): void {
        const B = this.sim;
        const rows = Array.isArray(d.f) ? d.f.slice(0, B.fighters.length) : [];
        rows.forEach((s, i) => {
            const f = B.fighters[i]; if (!f || !Array.isArray(s)) return;
            const n = (k: number) => Number(s[k]) || 0;
            f.stocks = n(0) | 0; f.kos = n(3) | 0; f.falls = n(4) | 0; f.dealt = n(5); f.pct = n(6);
            if (n(1) && !f.out) { f.out = true; f.outAt = B.t; }
            if ((n(1) || n(2)) && !f.dead) f.dead = true;
        });
        if (typeof d.t === 'number') B.t = d.t;
        if (d.ph === 'countdown' && B.phase === 'countdown') B.cd = Number(d.cd) || 0;
        else if (d.ph === 'fight' && B.phase === 'countdown') { B.phase = 'fight'; B.cd = 0; }
        else if (d.ph === 'over' && B.phase !== 'over') B.over(Number(d.w), Number(d.wt));
        this.snapApplied = true;
    }

    private onMessage(from: string, d: Json | Uint8Array): void {
        if (this.disposed) return;
        if (d instanceof Uint8Array) { const s = decodeState(d); if (s) this.sim.gotStates(from, s.t, performance.now(), s.list); return; }
        if (!d || typeof d !== 'object' || Array.isArray(d)) return;
        if (d.k === 'snap') { if (this.watching && from === this.simId) this.applySnap(d); return; }   // only the sim's word on the match
        this.sim.got(from, d, this.simId);
    }

    // ---------- every step ----------
    fixedUpdate(dt: number): void {
        if (!this.started || !this.engine || this.disposed) return;
        const inp = this.engine.input, B = this.sim;
        if (this.watching) this.watchKeys();
        else {
            const q = this.q;
            if (inp.pressed('jump')) q.jump = true;
            if (inp.pressed('bDash')) q.dash = true;
            if (inp.pressed('mouse0') || inp.pressed('bPunch')) q.m1 = true;
            for (let i = 0; i < 4; i++) if (inp.pressed('bAb' + i)) q.ab = i;
            if (inp.pressed('bUlt')) q.ult = true;
            if (inp.pressed('bLock')) this.toggleLock();
            if (inp.pressed('bNext')) { if (this.lock) this.lockNext(this.lock); else this.toggleLock(); }
            if (!inp.locked && ['bDash', 'bLock', 'bNext', 'bUlt', 'bPunch', 'bBlock', 'bAb0', 'bAb1', 'bAb2', 'bAb3'].some((a) => inp.pressed(a))) this.kbUsed = true;
        }
        B.step(dt);
        // my fighters' state, about 30 times a second
        if (this.online && !this.watching && ++this.stepN % 2 === 0) {
            const list = B.fighters.filter((f) => f.local && !(f.out && f.sentOut));
            for (const f of list) if (f.out) f.sentOut = true;
            if (list.length) this.ctx.mesh!.send(encodeState(performance.now(), list.map((f) => B.stateOf(f))), { reliable: false });
        }
        // the results, and the end of the match
        if (B.phase === 'over') {
            if (!this.resultsShown && B.overT > RESULTS_AT) this.showResults();
            if (this.resultsShown && this.resultsLeft > 0) {
                this.resultsLeft = Math.max(0, this.resultsLeft - dt);
                if (this.resultsLeft <= 0 && this.ctx.isSim()) this.endMatch();
            }
        }
    }

    private endMatch(): void {
        if (this.ended) return;
        this.ended = true;
        const B = this.sim;
        this.ctx.end({ w: B.winner ? B.winner.name : null, wt: B.winTeam });
    }

    // ---------- your controls ----------
    private playerInput(f: Fighter): Inp {
        const inp = this.engine!.input, mv = inp.readMove(), yaw = this.cam.yaw;
        const wish = new V(-Math.sin(yaw), 0, -Math.cos(yaw)).multiplyScalar(mv.y).add(new V(Math.cos(yaw), 0, -Math.sin(yaw)).multiplyScalar(mv.x));
        if (wish.lengthSq() > 1) wish.normalize();
        const q = this.q; this.q = noQ();
        if (q.ab >= 0) this.buf = { ab: q.ab, ult: false, t: 0.35 }; else if (q.ult) this.buf = { ab: -1, ult: true, t: 0.35 };
        const Bf = this.buf; if (Bf) { Bf.t -= STEP_DT; if (Bf.t <= 0) this.buf = null; }
        return {
            wish, jump: q.jump, dash: q.dash,
            m1: q.m1 || inp.held('mouse0') || inp.held('bPunch'),
            ab: this.buf ? this.buf.ab : -1, ult: !!this.buf?.ult,
            block: inp.held('bBlock') || inp.held('mouse2'), sprint: inp.held('sprint'),
            aim: () => this.playerAim(f), face: yaw + Math.PI,
        };
    }

    /** lock-on target first; else the enemy nearest the middle of the screen (wider without a mouse); else where the camera looks */
    private playerAim(f: Fighter) {
        const B = this.sim;
        if (this.lock && !this.lock.dead) return B.aimAt(f, this.lock);
        const cf = this.camera.getWorldDirection(new V()), cp = this.camera.position;
        let best: Fighter | null = null, ba = this.engine?.input.locked ? 0.2 : 0.9;
        for (const t of B.enemies(f)) { if (t.fadeT > 0) continue; const v = chest(t, 3).sub(cp); if (v.length() > 90) continue; const a = v.angleTo(cf); if (a < ba) { ba = a; best = t; } }
        if (best) return B.aimAt(f, best);
        let tHit = 60; if (cf.y < -0.02) tHit = clamp((0 - cp.y) / cf.y, 8, 90);
        const point = cp.clone().addScaledVector(cf, tHit), from = chest(f, 3.2);
        const dir = point.clone().sub(from); if (dir.lengthSq() < 1) dir.copy(cf); dir.normalize();
        return { dir, flat: flat(cf), tgt: null, point };
    }

    // lock-on (R): the camera keeps your target in front of you and every attack aims at them
    private lockNext(prev: Fighter | null): void {
        const P = this.sim.me; if (!P) return;
        const en = this.sim.enemies(P).filter((t) => !t.dead).sort((a, b) => a.pos.distanceTo(P.pos) - b.pos.distanceTo(P.pos));
        if (!en.length) { this.lock = null; return; }
        const i = prev ? en.indexOf(prev) : -1;
        this.lock = en[(i + 1) % en.length];
    }

    private toggleLock(): void {
        const P = this.sim.me; if (!P || P.dead) return;
        const snd = this.engine!.sound;
        if (this.lock) { this.lock = null; snd.click(); return; }
        const cf = this.camera.getWorldDirection(new V());
        let best: Fighter | null = null, bs = 1e9;
        for (const t of this.sim.enemies(P)) { if (t.dead) continue; const v = t.pos.clone().sub(P.pos), s = v.length() * (1.6 - flat(v).dot(flat(cf))); if (s < bs) { bs = s; best = t; } }
        this.lock = best; if (best) snd.pop();
    }

    // ---------- every frame ----------
    update(dt: number, alpha: number): void {
        if (!this.engine || this.disposed) return;
        this.time += dt;
        const B = this.sim, fight = B.phase === 'fight';
        for (const v of this.views) v.draw(dt, this.time, fight, alpha);
        this.fx?.update(dt);
        this.stage?.anim(this.time);
        if (this.watching) this.watchCamera(dt); else this.playerCamera(dt);
        this.sky?.follow(this.camera);
        this.engine.renderer.toneMappingExposure = LIGHTS[this.cfg.stage].exposure;
        const touch = hudStore.getState().touch;
        this.engine.input.wantLock = !this.watching && !touch && B.phase !== 'over' && !!B.me;
        this.publish(dt, alpha);
    }

    private renderPos(f: Fighter, alpha: number, y: number): V3 { return new V().lerpVectors(f.prev, f.pos, alpha).setY(lerp(f.prev.y, f.pos.y, alpha) + y); }

    private playerCamera(dt: number): void {
        const P = this.sim.me; if (!P) return;
        const inp = this.engine!.input, cam = this.cam, view = this.views[P.idx];
        let focus: V3;
        if (!P.dead) focus = view.av.root.position.clone().add(new V(0, 4.4, 0));
        else {
            if (P.out) { if (!this.spec || this.spec.dead) this.spec = this.sim.fighters.find((f) => !f.dead && f !== P) ?? null; }
            focus = this.spec && P.out ? chest(this.spec, 4.4) : new V(0, 6, 0);
        }
        cam.target.lerp(focus, 1 - Math.pow(1e-6, dt));
        const ks = 2.4 * Math.min(2, settingsStore.getState().sens);
        if (inp.held('bPitchUp')) cam.pitch = clamp(cam.pitch - dt * ks * 0.55, -0.75, 1.25);
        if (inp.held('bPitchDown')) cam.pitch = clamp(cam.pitch + dt * ks * 0.55, -0.75, 1.25);
        if (this.lock && (this.lock.dead || P.dead)) { const was = this.lock; this.lock = null; if (!P.dead) this.lockNext(was); }
        if (this.lock) {
            const T = this.lock, want = Math.atan2(P.pos.x - T.pos.x, P.pos.z - T.pos.z);
            cam.yaw = angLerp(cam.yaw, want, 1 - Math.pow(0.004, dt)); if (cam.pitch < 0.15) cam.pitch = lerp(cam.pitch, 0.2, dt * 3);
        } else {
            if (inp.held('bTurnL')) cam.yaw += dt * ks;
            if (inp.held('bTurnR')) cam.yaw -= dt * ks;
            cam.yaw += inp.look.x;
        }
        cam.pitch = clamp(cam.pitch + inp.look.y, -0.75, 1.25);
        this.placeCamera(dt, 20, false, 72);
    }

    /** the camera sits `dist` back from the target along yaw and pitch (a little to the side, as in the old game) */
    private placeCamera(dt: number, dist: number, centred: boolean, fov: number): void {
        const cam = this.cam, c = this.camera, B = this.sim;
        const off = new V(Math.sin(cam.yaw) * Math.cos(cam.pitch), Math.sin(cam.pitch), Math.cos(cam.yaw) * Math.cos(cam.pitch));
        const tgt = centred ? cam.target.clone() : cam.target.clone().add(new V(Math.cos(cam.yaw) * 2.2, 0, -Math.sin(cam.yaw) * 2.2));
        c.position.copy(tgt).addScaledVector(off, dist);
        for (const Q of B.S.plats) if (!Q.thin && inPlatXZ(Q, c.position.x, c.position.z) && c.position.y < Q.top + 1.5 && c.position.y > Q.bot) c.position.y = Q.top + 1.5;
        c.lookAt(tgt);
        if (B.shake > 0) {
            const s = this.watching ? B.shake * 0.5 : B.shake;
            c.position.x += (Math.random() - 0.5) * s; c.position.y += (Math.random() - 0.5) * s;
            B.shake = Math.max(0, B.shake - dt * 2.5);
        }
        c.fov = lerp(c.fov, fov, Math.min(1, dt * 5)); c.updateProjectionMatrix();
    }

    // ---------- watching ----------
    private watchList(): Fighter[] { const F = this.sim.fighters, on = F.filter((f) => !f.out); return on.length ? on : F; }

    private watchSwitch(dir: number, quiet = false): void {
        const L = this.watchList(); if (!L.length) return;
        const j = L.indexOf(this.sim.fighters[this.w.i]);
        const x = L[j < 0 ? 0 : (j + dir + L.length) % L.length];
        this.w.i = this.sim.fighters.indexOf(x); this.w.outT = 0;
        if (!quiet) this.engine?.sound.click();
    }

    private watchToggleCam(): void {
        this.w.cam = this.w.cam === 'follow' ? 'over' : 'follow'; this.w.userT = 0;
        this.cam.pitch = this.w.cam === 'over' ? 0.62 : 0.3;
        this.engine?.sound.click();
    }

    private watchKeys(): void {
        const inp = this.engine!.input;
        if (inp.pressed('wNext')) this.watchSwitch(1);
        if (inp.pressed('wPrev')) this.watchSwitch(-1);
        if (inp.pressed('wCam')) this.watchToggleCam();
        // a click (not a drag) switches player: left = next, right = previous
        const down = inp.held('mouse0') || inp.held('mouse2');
        if (down && !this.w.wasDown) { this.w.dragLook = 0; this.clickBtn = inp.held('mouse2') ? -1 : 1; }
        if (!down && this.w.wasDown && this.w.dragLook < 0.03 && !this.resultsShown) this.watchSwitch(this.clickBtn);
        this.w.wasDown = down;
    }
    private clickBtn = 1;

    private watchCamera(dt: number): void {
        const B = this.sim, F = B.fighters, W = this.w, cam = this.cam, inp = this.engine!.input;
        let f = F[W.i]; if (!f) return;
        // the one you follow is out of lives: move on to someone still fighting
        if (f.out && B.phase !== 'over' && F.some((o) => !o.out)) { W.outT += dt; if (W.outT > 1.6) { this.watchSwitch(1, true); f = F[W.i]; } } else W.outT = 0;
        const over = W.cam === 'over';
        let focus: V3;
        if (over) {
            const on = F.filter((x) => !x.dead), c = new V(0, 4, 0);
            focus = on.length ? c.lerp(on.reduce((a, x) => a.add(x.pos), new V()).multiplyScalar(1 / on.length), 0.45).setY(4) : c;
        } else focus = f.dead ? new V(0, 6, 0) : this.views[f.idx].av.root.position.clone().add(new V(0, 4.4, 0));
        cam.target.lerp(focus, 1 - Math.pow(over ? 0.05 : 1e-6, dt));
        W.userT -= dt;
        if (inp.held('bPitchUp')) cam.pitch = clamp(cam.pitch - dt * 1.3, -0.4, 1.35);
        if (inp.held('bPitchDown')) cam.pitch = clamp(cam.pitch + dt * 1.3, -0.4, 1.35);
        if (inp.look.x || inp.look.y) { cam.yaw += inp.look.x; cam.pitch = clamp(cam.pitch + inp.look.y, -0.4, 1.35); W.userT = 3; W.dragLook += Math.abs(inp.look.x) + Math.abs(inp.look.y); }
        if (inp.zoom) W.dist = clamp(W.dist + Math.sign(inp.zoom) * 2, 10, 44);
        // follow: the camera sits out past the fighter, looking in across the stage (where the fight usually is)
        if (W.userT <= 0) {
            if (over) cam.yaw += dt * 0.1;
            else if (!f.dead && Math.hypot(f.pos.x, f.pos.z) > 5) cam.yaw = angLerp(cam.yaw, Math.atan2(f.pos.x, f.pos.z), Math.min(1, dt * 1.4));
        }
        this.placeCamera(dt, over ? B.S.R * 1.35 + W.dist * 1.4 : W.dist, over, over ? 60 : 72);
    }

    // ---------- the results ----------
    private showResults(): void {
        this.resultsShown = true;
        const B = this.sim, P = B.me, solo = B.solo, F = B.fighters, snd = this.engine?.sound;
        const t0 = F[0]?.team ?? 0, over = B.phase === 'over';
        const won = (f: Fighter) => over && (solo ? f === B.winner : f.team === B.winTeam);
        const rows = [...F].sort((a, b) => (Number(won(b)) - Number(won(a))) || (Number(a.out) - Number(b.out)) || (b.outAt - a.outAt) || (b.kos - a.kos) || (b.dealt - a.dealt));
        const myTeam = P ? P.team : t0;
        const row = (f: Fighter): ResultRow => ({
            idx: f.idx, thumb: this.thumb(f), name: f.name, champ: f.C.name, icon: f.C.icon, el: f.el, kos: f.kos, falls: f.falls, dmg: Math.round(f.dealt),
            me: f === P, team: solo ? null : f.team === myTeam ? 0 : 1, win: won(f), human: f.human,
        });
        const stage = STAGE_INFO[this.cfg.stage].name;
        this.resultsLeft = this.online ? RESULTS_FOR : 0;
        if (!P) {
            // watching
            const W1 = B.winner;
            const title = !solo && B.winTeam >= 0 ? `${B.winTeam === t0 ? 'BLUE' : 'RED'} TEAM WINS` : W1 ? `${W1.name} WINS` : 'MATCH OVER';
            const sub = solo ? (W1 ? `${W1.name} wins as ${W1.C.name}` : 'Nobody survived!') : W1 ? `Last one standing: ${W1.name}` : '';
            brawlStore.setState({ results: { cls: 'watch', title, sub: `${stage} · ${sub}`, rows: rows.map(row), main: 'Back to Town', alt: null, left: this.resultsLeft } });
            snd?.spawn();
            return;
        }
        const iWon = solo ? B.winner === P : B.winTeam === P.team;
        const title = iWon ? 'VICTORY!' : 'DEFEAT';
        const sub = solo ? (B.winner ? `${B.winner.name} wins as ${B.winner.C.name}` : 'Nobody survived!') : iWon ? 'Your team wins!' : 'The other team wins';
        const sim = this.ctx.isSim();
        brawlStore.setState({
            results: {
                cls: '', title, sub, rows: rows.map(row),
                main: this.online ? (sim ? 'Back to lobby' : 'Leave') : 'Rematch', alt: this.online ? null : 'Back to Town',
                left: this.online ? this.resultsLeft : null,
            },
        });
        if (iWon) { snd?.win(); this.ctx.stats({ wins: 1, w_brawl: 1 }); } else snd?.die();
        const mins = Math.floor(this.time / 60);
        if (mins > 0) this.ctx.stats({ mins });
    }

    private resultsMain(): void {
        if (!this.resultsShown) return;
        if (this.watching) { this.ctx.leave(); return; }
        if (!this.online) { this.rematch(); return; }
        if (this.ctx.isSim()) this.endMatch(); else this.ctx.leave();
    }

    private resultsAlt(): void { if (this.resultsShown) this.ctx.end(); }

    /** alone: the same settings again, with new bots */
    private rematch(): void {
        const me = this.roster.find((e) => e.id === this.ctx.me);
        const players: LobbyPlayer[] = [{ id: this.ctx.me, name: this.ctx.myAvatar.name, pick: { champ: me ? champOf(me) : 'blaze' }, party: null, av: this.ctx.myAvatar }];
        this.seed = (Math.random() * 0x7fffffff) | 0;
        this.roster = buildRoster({ cfg: this.ctx.cfg, players, seed: this.seed });
        this.sim.dispose();
        this.fx?.dispose(); this.fx = this.engine ? new BrawlFx(this.scene, this.engine.quality === 'low' ? 600 : 1500) : null;
        this.makeSim();
        this.lock = null; this.spec = null; this.buf = null; this.q = noQ();
        this.resultsShown = false; this.ended = false; this.feed = []; this.time = 0;
        this.makeViews();
        const me2 = this.sim.me;
        if (me2) { this.cam.yaw = me2.yaw + Math.PI; this.cam.pitch = 0.3; this.cam.target.copy(chest(me2, 4.4)); }
        this.buildHud();
        this.start();
    }

    // ---------- the HUD ----------
    private thumbs = new Map<number, string>();
    private thumb(f: Fighter): string {
        let t = this.thumbs.get(f.idx);
        if (t === undefined) {
            try { t = this.engine?.thumbnails.avatar(f.me ? this.ctx.myAvatar : this.ctx.avatarOf(this.roster[f.idx].id), 'head', 96) ?? ''; } catch { t = ''; }
            this.thumbs.set(f.idx, t);
        }
        return t;
    }

    private buildHud(): void {
        resetBrawlHud();
        this.thumbs.clear();
        const B = this.sim, P = B.me, solo = B.solo, watching = this.watching, t0 = B.fighters[0]?.team ?? 0;
        const stage = STAGE_INFO[this.cfg.stage].name, mode = modeOf(this.cfg, this.roster.length);
        const cards: CardView[] = B.fighters.map((f) => {
            const side = f.me ? 'me' : solo ? '' : watching ? (f.team === t0 ? 'ally' : 'enemy') : f.ally ? 'ally' : 'enemy';
            return {
                idx: f.idx, name: f.name, champ: f.C.name, icon: f.C.icon, el: f.el, color: f.color, side,
                tag: watching ? '' : f.me ? 'YOU' : solo ? '' : f.ally ? 'ALLY' : 'ENEMY',
                thumb: this.thumb(f), human: f.human, left: solo ? true : watching ? f.team === t0 : f.me || f.ally,
            };
        });
        brawlLive.tags = B.fighters.map(() => ({ x: 0, y: 0, s: 1, show: false }));
        this.shownLive = [];
        brawlStore.setState({
            open: true, solo, watching, cards,
            top: (solo ? `${stage} · Free for all · last one standing wins` : `${stage} · ${mode} · last team standing wins`),
            sides: watching ? ['BLUE TEAM', 'RED TEAM'] : ['YOUR TEAM', 'ENEMY TEAM'],
            moves: P ? [...P.C.moves.map((m, i) => ({ name: m.name, icon: m.icon, key: String(i + 1), cd: m.cd })), { name: P.C.ult.name, icon: P.C.ult.icon, key: 'G' }] : null,
            el: P ? P.el : '#fff',
        });
    }

    private showMsg(text: string, sub: Seg[], dur: number): void {
        this.msgT = dur;
        brawlStore.setState({ msg: text ? { text, sub, key: ++this.msgKey } : null });
    }

    private addFeed(segs: Seg[]): void {
        this.feed.unshift({ id: ++this.feedN, segs, until: this.time + 4.5 });
        if (this.feed.length > 5) this.feed.length = 5;
        brawlStore.setState({ feed: this.feed.map(({ id, segs: s }) => ({ id, segs: s })) });
    }

    /** push what changed to the HUD store, and the per-frame bits to brawlLive */
    private publish(dt: number, alpha: number): void {
        const B = this.sim, P = B.me, st = brawlStore.getState(), patch: Partial<typeof st> = {};
        // cards
        const live = B.fighters.map((f, i): CardLive => {
            const was = this.shownLive[i], pct = Math.round(f.pct);
            return { pct, stocks: Math.max(0, f.stocks), out: f.out, dead: f.dead, hits: was ? was.hits + (pct > was.pct ? 1 : 0) : 0 };
        });
        if (live.some((c, i) => { const w = this.shownLive[i]; return !w || w.pct !== c.pct || w.stocks !== c.stocks || w.out !== c.out || w.dead !== c.dead; })) { patch.live = live; this.shownLive = live; }
        // the message and the feed time out
        if (st.msg) { this.msgT -= dt; if (this.msgT <= 0) patch.msg = null; }
        if (this.feed.length && this.feed[this.feed.length - 1].until < this.time) { this.feed = this.feed.filter((x) => x.until >= this.time); patch.feed = this.feed.map(({ id, segs }) => ({ id, segs })); }
        // my powers and energy
        if (P) {
            const cdn = P.cds.map((c) => c > 0 ? Math.ceil(c) : 0);
            if (cdn.some((c, i) => c !== st.cdn[i])) patch.cdn = cdn;
            const ultReady = P.ult >= 100; if (ultReady !== st.ultReady) patch.ultReady = ultReady;
            const enLow = P.en < 25, enFail = P.enFail > 0, enUse = P.enT < 0.3;
            if (enLow !== st.enLow) patch.enLow = enLow; if (enFail !== st.enFail) patch.enFail = enFail; if (enUse !== st.enUse) patch.enUse = enUse;
            if (P.dead !== st.dead) patch.dead = P.dead;
            brawlLive.en = Math.max(0, P.en); brawlLive.ult = P.ult;
            P.C.moves.forEach((m, i) => { brawlLive.cd[i] = m.cd ? P.cds[i] / m.cd : 0; });
            this.touchCooldowns(P);
            const touch = hudStore.getState().touch, click = !this.engine!.input.locked && B.phase !== 'over' && !touch && !this.kbUsed;
            if (click !== st.click) patch.click = click;
        }
        const lk = this.lock && !this.lock.dead ? this.lock.idx : -1; if (lk !== st.lock) patch.lock = lk;
        // where the name tags go
        const w = this.engine!.width, h = this.engine!.height, cam = this.camera, p = new V();
        const followed = this.watching && this.w.cam === 'follow' ? this.w.i : -1;
        B.fighters.forEach((f, i) => {
            const tg = brawlLive.tags[i]; if (!tg) return;
            if (f.me || f.dead || i === followed) { tg.show = false; return; }
            p.copy(this.renderPos(f, alpha, 7.2)); p.project(cam);
            if (p.z > 1) { tg.show = false; return; }
            tg.show = true; tg.x = (p.x + 1) / 2 * w; tg.y = (1 - p.y) / 2 * h;
            tg.s = clamp(1.35 - cam.position.distanceTo(f.pos) / 110, 0.7, 1.15);
        });
        const L = this.lock, la = brawlLive.lockAt;
        if (L && !L.dead) { p.copy(this.renderPos(L, alpha, 3)).project(cam); la.show = p.z < 1; la.x = (p.x + 1) / 2 * w; la.y = (1 - p.y) / 2 * h; } else la.show = false;
        brawlLive.dmg = Math.max(0, brawlLive.dmg - dt * 2.5);
        // watching: who you follow
        if (this.watching) {
            const f = B.fighters[this.w.i];
            if (f) {
                const s = f.out ? 'OUT' : f.dead ? 'respawning…' : Math.round(f.pct) + '%';
                const who: Seg[] = [{ t: f.C.icon, c: f.el }, { t: ' ' }, { t: f.name, c: f.color }, { t: ` · ${f.C.name} · ${s}` + (f.stocks > 0 ? '' : ' · no lives left') }], lives = Math.max(0, f.stocks);
                const cam2 = this.w.cam === 'follow' ? 'Follow' : 'Overview';
                if (!st.watch || st.watch.i !== this.w.i || st.watch.lives !== lives || JSON.stringify(st.watch.who) !== JSON.stringify(who) || st.watch.cam !== cam2) patch.watch = { who, cam: cam2, i: this.w.i, lives };
            }
        }
        // the results countdown
        if (st.results && st.results.left !== null && Math.ceil(this.resultsLeft) !== st.results.left) patch.results = { ...st.results, left: Math.ceil(this.resultsLeft) };
        if (Object.keys(patch).length) brawlStore.setState(patch);
    }

    /** the touch power buttons show their cooldown like the keyboard bar */
    private touchCooldowns(P: Fighter): void {
        if (!this.buttons.length) return;
        for (const b of this.buttons) {
            const a = b.el.dataset.action ?? '', v = b.el.querySelector<HTMLElement>('.brawl-cdv');
            if (a.startsWith('bAb')) {
                const i = Number(a.slice(3)), m = P.C.moves[i], left = P.cds[i] ?? 0;
                v?.style.setProperty('--p', (m && m.cd ? left / m.cd * 100 : 0).toFixed(1) + '%');
                const t = left > 0 ? String(Math.ceil(left)) : '';
                if ((b.el.dataset.cd ?? '') !== t) { if (t) b.el.dataset.cd = t; else delete b.el.dataset.cd; }
            } else if (a === 'bUlt') {
                v?.style.setProperty('--p', (100 - Math.min(100, P.ult)).toFixed(1) + '%');
                b.el.classList.toggle('ready', P.ult >= 100);
            }
        }
    }

    // ---------- done ----------
    private cleanup(): void {
        if (!this.engine) return;
        this.unbindKeys();
        this.engine.renderer.toneMappingExposure = 1;
        this.engine = null;
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        for (const off of this.offs) off();
        this.offs = [];
        this.cleanup();
        this.sim.dispose();
        for (const v of this.views) v.dispose();
        this.views = [];
        this.fx?.dispose(); this.fx = null;
        this.stage?.dispose(); this.stage = null;
        this.sky?.dispose(); this.sky = null;
        this.scene.environment = null; this.env?.dispose(); this.env = null;
        this.sun.shadow.map?.dispose();
        resetBrawlHud();
        Object.assign(this.cheat, noCheats());
        brawlActions.lockMouse = brawlActions.main = brawlActions.alt = brawlActions.leave = brawlActions.watchCam = () => {};
        brawlActions.watchNext = () => {};
    }
}

function inPlatXZ(P: { cyl?: boolean; x: number; z: number; r: number; x0: number; x1: number; z0: number; z1: number }, x: number, z: number): boolean {
    return P.cyl ? Math.hypot(x - P.x, z - P.z) <= P.r : x >= P.x0 && x <= P.x1 && z >= P.z0 && z <= P.z1;
}


/** make a match (index.ts calls this) */
export function createBrawl(ctx: MatchContext): BrawlMatch { return new BrawlMatch(ctx); }
