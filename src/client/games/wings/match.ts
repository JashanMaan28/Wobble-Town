// A Wobble Wings match: its own scene (the map, the sky and light, the planes with their pilots, effects), the chase
// camera, your controls, the network (your plane's state 30 times a second, events reliable), and the HUD feed. One
// class runs all four ways: alone against bots, online as the sim (it also flies the bots and ends the match), online
// as a player, and watching (draws everything, sends nothing).

import * as THREE from 'three';
import { Sky, buildAvatar, disposeAvatar, fixAvatar, type AvatarConfig, type AvatarMesh, type Engine, type QualitySpec, type QualityTier, type Scene, type TouchButton } from '../../engine';
import { clamp, lerp } from '../../engine/math';
import { planeColor } from '../../town/vehicles/planePhysics';
import { VehicleParts, type PlaneMesh } from '../../town/vehicles/models';
import type { Json } from '../../../shared/protocol';
import type { Cheat, MatchContext, RosterEntry } from '../types';
import { fmtClock, LOAD_GRACE, RESULTS_HOLD, TEAM_COL, TEAM_NAME, WG_GUN_DMG, WG_HP, WG_MIS_DMG, WG_MAPS } from './constants';
import { fwd, makePlane, type Plane } from './flight';
import { WingsFx } from './fx';
import type { MapId } from './info';
import { buildMapView, type MapView } from './mapbuild';
import { decodeStates, encodeStates, parseMsg, type ResultRow, type WingsMsg } from './net';
import { F_BOOST, F_FIRE, F_FLARE, F_INV, F_OVERHEAT, RemotePlane, type PlaneState } from './remote';
import { buildWingsRoster, mapOf, readCfg, type WingsCfg } from './roster';
import { Dogfight, NO_INPUT, sortRows, winners, type PlaneInput, type WingsHooks } from './rules';
import { boomSound, playSound } from './sound';
import { initialHud, resetWingsHud, wingsActions, wingsFrame, wingsHud, type BoardRow, type FeedLine, type Mark, type RadarDot, type WingsResults } from './store';
import { getMap, type MapData } from './terrain';
import { ICONS } from '../../icons/core';
import { svgIcon } from '../../icons/svg';
import sparkle from '@phosphor-icons/core/fill/sparkle-fill.svg?raw';

const V3 = THREE.Vector3;
const SEND_DT = 1 / 30;

const MY_KEYS: Record<string, string[]> = {
    wUp: ['KeyW', 'ArrowUp'], wDown: ['KeyS', 'ArrowDown'], wLeft: ['KeyA', 'ArrowLeft'], wRight: ['KeyD', 'ArrowRight'],
    wBoost: ['ShiftLeft', 'ShiftRight'], wFire: ['KeyF'], wMis: ['KeyQ'], wFlare: ['KeyE'], wBoard: ['Tab'],
    wAgain: ['Enter', 'NumpadEnter'], wTown: ['Escape'], wPitchUp: [], wPitchDown: [],
    // the town's keys this match takes over while it runs (given back afterwards)
    forward: [], back: [], left: [], right: [], turnLeft: [], turnRight: [], use: [], sprint: [], jump: [], players: [], shiftLock: [],
    emote1: [], emote2: [], emote3: [], emote4: [], emote5: [], horn: [], zoomIn: [], zoomOut: [],
};

/** how one plane is drawn (the rules know nothing of this) */
interface View {
    m: PlaneMesh;
    pilot: AvatarMesh;
    last: THREE.Vector3; cur: THREE.Vector3;
    lastQ: THREE.Quaternion; curQ: THREE.Quaternion;
}

const reducedMotion = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const teamVar = (t: number) => (t === 1 ? 'var(--wk-red)' : 'var(--wk-blue)');

export class WingsMatch implements Scene {
    readonly scene = new THREE.Scene();
    readonly camera = new THREE.PerspectiveCamera(72, 1, 0.5, 9000);
    readonly cfg: WingsCfg;
    mapId!: MapId;
    map!: MapData;
    rules!: Dogfight;
    /** a bot flies my plane (browser tests) */
    auto = false;
    private entries: RosterEntry[];
    private seed: number;
    private views: View[] = [];
    private engine!: Engine;
    private parts = new VehicleParts();
    private sky: Sky;
    private sun = new THREE.DirectionalLight('#fff4dc', 2.4);
    private hemi = new THREE.HemisphereLight('#e6f4ff', '#2f7fc0', 1.05);
    private fog = new THREE.Fog('#bfe1fb', 900, 5200);
    private mapView: MapView | null = null;
    private fx: WingsFx | null = null;
    private offs: (() => void)[] = [];
    private buttons: TouchButton[] = [];
    private restoreKeys: (() => void) | null = null;
    private releaseKeys: (() => void) | null = null;
    private built = false;
    private started = false;
    private lite = false;
    private reduced = reducedMotion();
    // camera
    private cam = { pos: new V3(), init: false, shake: 0 };
    private deathPos: THREE.Vector3 | null = null;
    private killer: string | null = null;
    /** watching: the plane followed */
    follow = 0;
    // my controls: the mouse's pull, decaying
    private mx = 0;
    private my = 0;
    private boardToggle = false;
    // the flow
    private sendT = 0;
    private overT = 0;
    private ended = false;
    private resultsUp = false;
    private statted = false;
    private playSecs = 0;
    private msgT = 0;
    private msgId = 0;
    private feedId = 0;
    private feedT = new Map<number, number>();
    private warnT = 0;
    private hitT = 0;
    private flash = 0;
    private pastSims = new Set<string>();
    private hudKey = '';
    // admin powers that stay on (see cheats())
    private cheat = { god: false, boost: false, ammo: false, lock: false, calm: false };

    constructor(readonly ctx: MatchContext) {
        this.cfg = readCfg(ctx.cfg);
        this.entries = ctx.roster;
        this.seed = ctx.seed;
        this.scene.fog = this.fog;
        this.scene.add(this.hemi, this.sun, this.sun.target);
        Object.assign(this.sun.shadow.camera, { left: -120, right: 120, top: 120, bottom: -120, near: 1, far: 3500 });
        this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.05;
        this.sky = new Sky(this.scene, 1500);
        if (ctx.room?.sim) this.pastSims.add(ctx.room.sim);
        this.newMatch();
        if (ctx.mesh) this.offs.push(ctx.mesh.on('message', (from, d) => this.onMessage(from, d)));
    }

    get online(): boolean { return !!this.ctx.mesh; }
    get watching(): boolean { return this.ctx.watching; }
    get me(): Plane | null { return this.rules.me; }
    /** the plane the camera and HUD are about: mine, or the one I'm watching */
    get eye(): Plane | null { return this.rules.me ?? this.rules.planes[this.follow] ?? null; }
    private sim(): boolean { return !this.watching && this.ctx.isSim(); }

    // ---------- building a match ----------
    private newMatch(): void {
        const ctx = this.ctx, watching = ctx.watching, sim = this.sim(), teams = this.cfg.mode === 'teams';
        this.mapId = mapOf(this.cfg, this.seed);
        this.map = getMap(this.mapId);
        const R = new Dogfight({ map: this.map, mode: this.cfg.mode, diff: this.cfg.diff, kills: this.cfg.kills, isSim: () => this.sim(), idPrefix: ctx.me.slice(0, 8) });
        this.entries.forEach((e, i) => {
            const human = !e.bot, mine = human && e.id === ctx.me && !watching, local = mine || (!human && sim);
            const team = e.team === 1 ? 1 : 0, name = String(e.name || 'Pilot').slice(0, 24);
            const p = R.add(makePlane({ i, id: e.id, name, team, human, mine, local, color: teams ? TEAM_COL[team] : planeColor(name) }));
            if (!local) p.remote = new RemotePlane();
        });
        for (const p of R.planes) R.spawnAt(p);
        R.hooks = this.hooks();
        this.rules = R;
        this.follow = Math.max(0, R.planes.findIndex((p) => p.human));
        if (this.built) this.buildPlanes();
    }

    private buildPlanes(): void {
        for (const v of this.views) this.disposeView(v);
        this.parts.shadows = this.engine?.spec.shadows ?? true;
        this.views = this.rules.planes.map((p) => {
            const m = this.parts.plane(p.color); m.root.scale.setScalar(1.15);
            const pilot = buildAvatar(this.avatarFor(p));
            pilot.legL.rotation.x = pilot.legR.rotation.x = -1.57; pilot.body.position.y = -2; pilot.armL.rotation.x = pilot.armR.rotation.x = -0.9;
            pilot.root.position.set(0, -0.4, 0);
            m.root.add(pilot.root);
            this.scene.add(m.root);
            const v: View = { m, pilot, last: p.pos.clone(), cur: p.pos.clone(), lastQ: new THREE.Quaternion(), curQ: new THREE.Quaternion() };
            this.orient(v.curQ, p); v.lastQ.copy(v.curQ);
            return v;
        });
        this.cam.init = false;
    }

    /** players look like themselves; bots look like the roster says (the same on every screen) */
    private avatarFor(p: Plane): AvatarConfig {
        const e = this.entries[p.i];
        if (p.mine) return this.ctx.myAvatar;
        return !p.human && e?.av ? fixAvatar(e.av) : this.ctx.avatarOf(p.id);
    }

    private disposeView(v: View): void { v.m.root.removeFromParent(); disposeAvatar(v.pilot); }

    private orient(q: THREE.Quaternion, p: Plane): void {
        const e = new THREE.Euler(-p.pitch, p.yaw, p.roll, 'YXZ');
        q.setFromEuler(e);
    }

    // ---------- Scene ----------
    enter(engine: Engine): void {
        this.engine = engine;
        if (!this.built) {
            this.built = true;
            this.lite = engine.quality === 'low';
            this.buildMap();
            this.fx = new WingsFx(this.scene, this.lite, (x, z) => this.map.height(x, z));
            this.buildPlanes();
            this.onQuality(engine.quality, engine.spec);
        }
        this.bindInput();
        resetWingsHud();
        wingsActions.again = () => this.again();
        wingsActions.town = () => this.toTown();
        wingsActions.next = (d) => this.switchFollow(d);
        wingsActions.lock = () => this.engine.input.lockPointer();
        wingsHud.setState({ ...initialHud(), on: true, watching: this.watching, touch: engine.input.touch.visible, teams: this.cfg.mode === 'teams', mapName: WG_MAPS[this.mapId].n });
    }

    exit(): void { this.unbindInput(); }

    start(): void {
        this.started = true;
        const name = WG_MAPS[this.mapId].n, mode = this.cfg.mode === 'teams' ? 'Teams' : 'Free-for-all';
        if (this.watching) this.msg('WATCHING', `${name} · ${mode}`, 2.5);
        else this.msg('WOBBLE WINGS', `${name} · ${mode} · get ready…`, 3);
    }

    private buildMap(): void {
        this.mapView?.dispose();
        this.mapView = buildMapView(this.map, this.lite);
        this.scene.add(this.mapView.group);
        const L = WG_MAPS[this.mapId].light;
        this.fog.color.set(L.fog);
    }

    bloom(): readonly [number, number] { return WG_MAPS[this.mapId].light.bloom; }
    exposure(): number { return WG_MAPS[this.mapId].light.exposure; }

    onQuality(_q: QualityTier, spec: QualitySpec): void {
        const sz = spec.shadowSize;
        this.sun.castShadow = spec.shadows;
        if (this.sun.shadow.mapSize.x !== sz) { this.sun.shadow.mapSize.set(sz, sz); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; }
        this.parts.setShadows(spec.shadows, this.views.map((v) => v.m));
        const L = WG_MAPS[this.mapId].light, k = spec.shadows ? 1 : 0.7;   // low: a shorter draw distance
        this.fog.near = L.near * k; this.fog.far = L.far * k;
    }

    resetCharacter(): void { const e = this.me; if (e?.alive && this.rules.phase === 'fight') this.rules.die(e, -1); }

    private sunDir(): THREE.Vector3 {
        const L = WG_MAPS[this.mapId].light, e = L.elev;
        return new V3(Math.cos(L.az) * Math.cos(e), Math.sin(e), Math.sin(L.az) * Math.cos(e)).normalize();
    }

    // ---------- input ----------
    private bindInput(): void {
        const inp = this.engine.input;
        this.restoreKeys = inp.pushBindings(MY_KEYS);
        inp.arrowsTurnCamera = false;
        inp.wantLock = !this.watching && !inp.touch.visible;
        const T = inp.touch;
        for (const b of ['jump', 'use', 'sprint', 'zoomIn', 'zoomOut']) T.showBuiltIn(b, false);
        if (this.watching) {
            this.buttons.push(T.addButton({ action: 'wNextT', svg: svgIcon(ICONS.caretRight), big: true, className: 'wings-tb' }), T.addButton({ action: 'wPrevT', svg: svgIcon(ICONS.caretLeft), className: 'wings-tb' }));
            this.offs.push(
                inp.onPress('wNextT', () => this.switchFollow(1)), inp.onPress('wPrevT', () => this.switchFollow(-1)),
                inp.onPress('wRight', () => this.switchFollow(1)), inp.onPress('wLeft', () => this.switchFollow(-1)),
                inp.onPress('mouse0', () => { if (!this.rules.result) this.switchFollow(1); }), inp.onPress('mouse2', () => { if (!this.rules.result) this.switchFollow(-1); }),
            );
        } else {
            this.buttons.push(
                T.addButton({ action: 'wFire', svg: svgIcon(ICONS.crosshair), big: true, className: 'wings-tb' }),
                T.addButton({ action: 'wMis', svg: svgIcon(ICONS.rocket), className: 'wings-tb' }),
                T.addButton({ action: 'wFlare', svg: svgIcon(sparkle), className: 'wings-tb' }),
                T.addButton({ action: 'wBoost', svg: svgIcon(ICONS.bolt), className: 'wings-tb' }),
                T.addButton({ action: 'wUp', svg: svgIcon(ICONS.caretUp), className: 'wings-tb' }),
                T.addButton({ action: 'wDown', svg: svgIcon(ICONS.caretDown), className: 'wings-tb' }),
            );
        }
        const board = T.addButton({ action: 'wBoardT', svg: svgIcon(ICONS.ranking), className: 'wings-tb' });
        this.buttons.push(board);
        this.offs.push(inp.onPress('wBoardT', () => { this.boardToggle = !this.boardToggle; board.el.classList.toggle('lit', this.boardToggle); }));
        // the results card: Enter = rematch (alone), Esc = back to town
        this.offs.push(
            inp.onPress('wAgain', () => { if (wingsHud.getState().results?.again) this.again(); }),
            inp.onPress('wTown', () => { if (wingsHud.getState().results) this.toTown(); }),
        );
    }

    private unbindInput(): void {
        const inp = this.engine?.input; if (!inp) return;
        this.restoreKeys?.(); this.restoreKeys = null;
        this.releaseKeys?.(); this.releaseKeys = null;
        for (const b of this.buttons) b.remove();
        this.buttons = [];
        for (const b of ['jump', 'use', 'sprint', 'zoomIn', 'zoomOut']) inp.touch.showBuiltIn(b, true);
        inp.arrowsTurnCamera = true;
        inp.wantLock = false;
    }

    private readInput(): PlaneInput {
        const inp = this.engine.input;
        if (!inp.enabled) return NO_INPUT;
        const k = (a: string) => (inp.held(a) ? 1 : 0);
        let turn = k('wRight') - k('wLeft') + this.mx * 0.03, pitch = -this.my * 0.03 + k('wPitchUp') - k('wPitchDown');
        const st = inp.touch.stick;
        if (st.x || st.y) { turn += st.x * 1.3; pitch += -st.y * 1.3; }
        return {
            turn: clamp(turn, -1.3, 1.3), pitch: clamp(pitch, -1.3, 1.3), thr: k('wUp') - k('wDown'),
            boost: inp.held('wBoost'), fire: inp.held('wFire') || inp.held('mouse0'),
            missile: inp.pressed('wMis') || inp.pressed('mouse2'), flare: inp.pressed('wFlare'),
        };
    }

    // ---------- one step ----------
    fixedUpdate(dt: number): void {
        if (!this.started || !this.built) return;
        const R = this.rules, ctx = this.ctx;
        // alone, the pause menu pauses the fight
        if (!this.online && !this.engine.input.enabled && R.phase !== 'over') return;
        for (const v of this.views) { v.last.copy(v.cur); v.lastQ.copy(v.curQ); }
        if (this.online && ctx.room) R.syncClock(this.elapsed());
        this.poseRemotes();
        const my = this.watching || !R.me ? NO_INPUT : this.readInput();
        if (!this.watching) this.applyCheats();
        // tests: a bot flies me (the rules treat my plane as a bot for this step)
        if (this.auto && R.me) { R.me.mine = false; R.step(dt, NO_INPUT); R.me.mine = true; }
        else R.step(dt, my);
        const k = Math.pow(0.0005, dt); this.mx *= k; this.my *= k;
        if (R.phase !== 'intro' && !this.watching) this.playSecs += dt;
        if (this.online && !this.watching) this.netTick(dt);
        this.mapView?.update(dt);
        // online: the results stay up a while, then the sim sends everyone back to the lobby
        if (R.phase === 'over' && this.online) {
            this.overT -= dt;
            const r = wingsHud.getState().results, back = Math.max(0, Math.ceil(this.overT));
            if (r && r.back !== back) wingsHud.setState({ results: { ...r, back } });
            if (this.overT <= 0 && this.sim() && !this.ended) { this.ended = true; ctx.end({ rows: R.result?.rows ?? R.rows(), sc: R.score } as unknown as Json); }
        }
        for (const p of R.planes) { const v = this.views[p.i]; if (v) { v.cur.copy(p.pos); this.orient(v.curQ, p); } }
    }

    /** online: seconds since everyone's countdown began (the server's clock) */
    private elapsed(): number {
        const ctx = this.ctx;
        return ctx.room && ctx.net ? (ctx.net.serverNow() - ctx.room.at) / 1000 - LOAD_GRACE : 0;
    }

    /** put other screens' planes where their updates say they are now */
    private poseRemotes(): void {
        const now = performance.now() / 1000, mesh = this.ctx.mesh, sim = this.ctx.simId();
        for (const p of this.rules.planes) {
            const r = p.remote; if (!r || !r.last || p.left) continue;
            if (mesh) r.lead = Math.min(0.15, mesh.ping(p.human ? p.id : sim) / 2000);
            const o = r.pose(now), S = r.last;
            p.pos.set(o.x, o.y, o.z); p.yaw = o.yaw; p.pitch = o.pitch; p.roll = o.roll;
            p.speed = S.speed; fwd(p.yaw, p.pitch, p.vel).multiplyScalar(p.speed);
            p.hp = S.hp; p.boost = S.boost; p.heat = S.heat;
            p.firing = !!(S.flags & F_FIRE) && p.alive; p.boosting = !!(S.flags & F_BOOST); p.overheat = !!(S.flags & F_OVERHEAT);
            if (S.flags & F_FLARE && p.flaresT <= 0) p.flaresT = 2;
            p.lockC = S.lock >= 0 ? this.rules.planes[S.lock] ?? null : null; p.lockT = S.lockT;
        }
    }

    // ---------- what the rules tell us ----------
    private hooks(): WingsHooks {
        const dist = (p?: THREE.Vector3) => (p ? this.camera.position.distanceTo(p) : 0);
        return {
            send: this.online && !this.watching ? (m) => this.send(m) : undefined,
            part: (sys, p, v, life, col, grav) => this.fx?.part(sys, p, v, life, col, grav),
            burst: (p, n, col, spd, life, sys, grav) => this.fx?.burst(p, n, col, spd, life, sys, grav),
            explode: (p, col, big) => {
                this.fx?.explode(p, col, big);
                const d = dist(p), k = clamp(1 - d / 900, 0, 1);
                if (!this.reduced) this.cam.shake = Math.max(this.cam.shake, (big ? 3.5 : 1.2) * k);
                if (this.engine) boomSound(this.engine.sound, big, k);
                if (big && d < 260 && !this.reduced) this.flash = 0.6 * k;
            },
            sound: (s, e, p) => { if (this.engine) playSound(this.engine.sound, s, !!e?.mine, p ? dist(p) : 0); },
            msg: (big, small, t) => this.msg(big, small, t),
            feed: (killer, victim) => this.feed(killer, victim),
            shake: (a) => { if (!this.reduced) this.cam.shake = Math.max(this.cam.shake, a); },
            hitMark: () => { this.hitT = 0.15; },
            fight: () => {
                const T = this.rules.target;
                this.msg('FIGHT!', `${this.cfg.mode === 'teams' ? 'Team' : 'Free-for-all'} · first to ${T} kills`, 2);
                if (this.engine) playSound(this.engine.sound, 'fight', true, 0);
            },
            over: (rows, sc) => this.onOver(rows, sc),
        };
    }

    private msg(big: string, small: string, t = 1.5): void {
        this.msgT = t;
        wingsHud.setState({ msg: big || small ? { id: ++this.msgId, big, small } : null });
    }

    private who(p: Plane): { name: string; col: string } { return { name: p.name, col: this.cfg.mode === 'teams' ? teamVar(p.team) : p.color }; }

    private feed(killer: Plane | null, victim: Plane): void {
        const line: FeedLine = { id: ++this.feedId, killer: killer ? this.who(killer) : null, victim: this.who(victim) };
        this.feedT.set(line.id, 6);
        wingsHud.setState({ feed: [line, ...wingsHud.getState().feed].slice(0, 6) });
        if (killer?.mine && !this.watching) this.ctx.stats({ kills: 1 });
        if (victim.mine) { this.deathPos = victim.pos.clone(); this.killer = killer ? killer.name : null; }
    }

    // ---------- the network ----------
    private send(m: WingsMsg): void { this.ctx.mesh?.send(m as unknown as Json, { reliable: true }); }

    private netTick(dt: number): void {
        this.sendT += dt;
        if (this.sendT < SEND_DT - 1e-6) return;
        this.sendT = 0;
        const t = performance.now() / 1000, list: PlaneState[] = [];
        for (const p of this.rules.planes) if (p.local && p.alive && !p.left) list.push(this.stateOf(p, t));
        if (list.length) this.ctx.mesh!.send(encodeStates(list, t * 1000), { reliable: false });
    }

    stateOf(p: Plane, t: number): PlaneState {
        return {
            i: p.i, t, x: p.pos.x, y: p.pos.y, z: p.pos.z, yaw: p.yaw, pitch: p.pitch, roll: p.roll, speed: p.speed, hp: Math.max(0, p.hp),
            flags: (p.firing ? F_FIRE : 0) | (p.flaresT > 0 ? F_FLARE : 0) | (p.boosting ? F_BOOST : 0) | (p.overheat ? F_OVERHEAT : 0) | (p.invT > 0 ? F_INV : 0),
            boost: p.boost, heat: p.heat, lock: p.lockC ? p.lockC.i : -1, lockT: p.lockT,
        };
    }

    /** does `from` fly plane p (a player their own, the sim the bots)? */
    private owns(p: Plane, from: string): boolean { return p.human ? p.id === from : (from === this.ctx.simId() || this.pastSims.has(from)); }

    private onMessage(from: string, d: Json | Uint8Array): void {
        const R = this.rules, now = performance.now() / 1000;
        if (d instanceof Uint8Array) {
            const list = decodeStates(d); if (!list) return;
            for (const s of list) {
                const p = R.planes[s.i];
                // states (unlike events) only from whoever flies the plane now: a past sim's late frames would drag a bot back onto its clock
                if (!p || p.local || p.left || !p.remote || (p.human ? p.id !== from : from !== this.ctx.simId())) continue;
                if (!p.alive) { if (p.respawnT > 0) continue; p.alive = true; p.hp = s.hp; }   // missed the respawn message: it's flying again
                const first = !p.remote.last;
                p.remote.push(s, now, from);
                if (first) { p.pos.set(s.x, s.y, s.z); p.yaw = s.yaw; p.pitch = s.pitch; p.roll = s.roll; const v = this.views[p.i]; if (v) { v.cur.copy(p.pos); v.last.copy(p.pos); this.orient(v.curQ, p); v.lastQ.copy(v.curQ); } }
            }
            return;
        }
        const m = parseMsg(d); if (!m) return;
        const P = (i: number) => R.planes[i];
        switch (m.k) {
            case 'h': {
                const t = P(m.t), by = P(m.by);
                if (!t || !by || !t.local || !this.owns(by, from)) return;
                if (m.d !== WG_GUN_DMG && m.d !== WG_MIS_DMG) return;
                R.applyDamage(t, m.d, by.i);
                break;
            }
            case 'x': { const e = P(m.i); if (e && !e.local && this.owns(e, from)) R.onDeath(m.i, m.by, m.p); break; }
            case 'r': { const e = P(m.i); if (e && !e.local && this.owns(e, from)) R.onRespawn(m.i); break; }
            case 'm': {
                const e = P(m.i), t = P(m.t);
                if (!e || e.local || !t || !this.owns(e, from)) return;
                const ms = R.addMissile(m.id, e, t, new V3(...m.p), new V3(...m.v));
                // it was fired half a round trip ago: catch it up so every screen sees it in the same place
                const ahead = Math.min(0.25, (this.ctx.mesh?.ping(from) ?? 0) / 2000);
                if (ms && ahead > 0) { const n = Math.ceil(ahead / (1 / 60)); for (let k = 0; k < n; k++) R.missileStep(ms, ahead / n, false); }
                break;
            }
            case 'md': { const ms = R.missiles.find((x) => x.id === m.id); if (ms?.t && this.owns(ms.t, from)) R.missileDumb(m.id); break; }
            case 'mx': { const ms = R.missiles.find((x) => x.id === m.id); if (ms?.t && this.owns(ms.t, from)) R.missileHit(m.id, m.p); break; }
            case 'fl': { const e = P(m.i); if (e && !e.local && this.owns(e, from)) { e.flaresT = 2; this.engine && playSound(this.engine.sound, 'flare', false, this.camera.position.distanceTo(e.pos)); } break; }
            case 'rg': R.takeRing(m.r); break;
            case 'over': if (from === this.ctx.simId() || this.pastSims.has(from)) R.finish(m.rows, m.sc); break;
            case 'snap': {
                if (!this.watching || !(from === this.ctx.simId() || this.pastSims.has(from))) return;
                m.e.forEach(([k, dd, alive, left], i) => {
                    const e = P(i); if (!e) return;
                    e.kills = k; e.deaths = dd;
                    if (left) R.remove(e);
                    else if (!alive) { e.alive = false; e.respawnT = 3; }
                });
                R.score = [m.sc[0], m.sc[1]];
                for (const r of m.rg) R.takeRing(r);
                if (m.over) R.finish(m.over, m.sc);
                if (this.eye?.left) this.switchFollow(1);
                break;
            }
        }
    }

    // ---------- people coming and going ----------
    onPeerLeft(id: string): void {
        for (const p of this.rules.planes) if (p.human && p.id === id && !p.left) {
            this.rules.remove(p);
            this.msg('', `${p.name} left`, 1.6);
            if (this.watching && this.follow === p.i) this.switchFollow(1);
        }
    }

    onSimChange(sim: string, mine: boolean): void {
        this.pastSims.add(sim);
        if (this.watching) return;
        for (const p of this.rules.planes) {
            if (p.human || p.left) continue;
            if (mine && !p.local) this.rules.adopt(p);
            else if (!mine && p.local) { p.local = false; p.remote = new RemotePlane(); }
        }
    }

    onWatcher(id: string): void {
        const R = this.rules;
        const snap: WingsMsg = {
            k: 'snap', c: Math.round(R.clock), sc: [R.score[0], R.score[1]],
            e: R.planes.map((p) => [p.kills, p.deaths, p.alive ? 1 : 0, p.left ? 1 : 0]),
            rg: R.rings.filter((r) => r.off > 0).map((r) => r.i),
            over: R.result ? R.result.rows : null,
        };
        this.ctx.mesh?.send(snap as unknown as Json, { to: id, reliable: true });
    }

    // ---------- watching ----------
    switchFollow(dir: number): void {
        if (!this.watching) return;
        const L = this.rules.planes.filter((p) => !p.left); if (!L.length) return;
        const k = L.findIndex((p) => p.i === this.follow);
        this.follow = L[(k + dir + L.length) % L.length]!.i;
        this.cam.init = false;
        this.engine?.sound.click();
    }

    // ---------- the end ----------
    private onOver(rows: ResultRow[], sc: [number, number]): void {
        this.overT = RESULTS_HOLD;
        if (this.engine) this.engine.input.wantLock = false;
        if (typeof document !== 'undefined' && document.pointerLockElement) document.exitPointerLock();
        if (!this.releaseKeys && this.engine) this.releaseKeys = this.engine.input.capture(['Enter', 'NumpadEnter', 'Escape']);
        const R = this.rules, me = R.me, teams = this.cfg.mode === 'teams', sorted = sortRows(rows), top = sorted[0];
        const W = winners(this.cfg.mode, rows, sc), myRow = me ? rows.find((r) => r[0] === me.i) : undefined;
        const nameOf = (i: number) => R.planes[i]?.name ?? '?';
        let won = false, title: string, sub: string;
        if (teams) { won = !!me && W.team === me.team; sub = `Blue ${sc[0]} · Red ${sc[1]}`; }
        else { won = !!top && !!myRow && top[1] === myRow[1]; sub = `${top ? nameOf(top[0]) : '?'} wins with ${top ? top[1] : 0} kills · you got ${myRow ? myRow[1] : 0}`; }
        title = won ? 'VICTORY' : 'GAME OVER';
        if (this.watching) {
            won = false;
            if (teams) title = W.team < 0 ? 'DRAW' : `${TEAM_NAME[W.team]} WINS`;
            else { title = top ? `${nameOf(top[0])} WINS` : 'GAME OVER'; sub = `${top ? nameOf(top[0]) : '?'} wins with ${top ? top[1] : 0} kills`; }
        }
        const res: WingsResults = {
            title, sub, tone: won ? 'sun' : this.watching ? 'sky' : 'berry',
            rows: this.boardRows(sorted), again: !this.online, back: this.online ? Math.ceil(this.overT) : null, watch: this.watching,
        };
        wingsHud.setState({ results: res, warn: false, dead: null, board: false });
        this.resultsUp = true;
        if (!this.watching && !this.statted) { this.statted = true; if (won) this.ctx.stats({ wins: 1, w_wings: 1 }); }
        if (this.engine) { if (won) this.engine.sound.win(); else this.engine.sound.door(); }
    }

    private boardRows(rows: ResultRow[]): BoardRow[] {
        const R = this.rules, teams = this.cfg.mode === 'teams';
        return rows.map(([i, k, d], n) => {
            const p = R.planes[i]!;
            let img = '';
            try { img = this.engine?.thumbnails.avatar(this.avatarFor(p), 'head', 64) ?? ''; } catch { img = ''; }
            return { n: n + 1, name: p.name, col: teams ? teamVar(p.team) : p.color, team: p.team, k, d, me: p.mine, bot: !p.human, left: p.left, img };
        });
    }

    /** alone: the same settings again with a fresh set of bots */
    again(): void {
        if (this.online) return;
        this.engine?.sound.click();
        const ctx = this.ctx, me = this.entries.find((e) => !e.bot);
        this.seed = (Math.random() * 0x7fffffff) | 0;
        if (me) {
            this.entries = buildWingsRoster({ cfg: ctx.cfg, players: [{ id: me.id, name: me.name, pick: {}, party: null, av: ctx.myAvatar }], seed: this.seed });
            ctx.roster.splice(0, ctx.roster.length, ...this.entries);
        }
        const oldMap = this.mapId;
        this.fx?.clear();
        this.releaseKeys?.(); this.releaseKeys = null;
        Object.assign(this, { overT: 0, ended: false, resultsUp: false, statted: false, deathPos: null, killer: null, mx: 0, my: 0 });
        this.newMatch();
        if (this.mapId !== oldMap) this.buildMap();
        this.engine.input.wantLock = !this.engine.input.touch.visible;
        wingsHud.setState({ results: null, feed: [], msg: null, dead: null, mapName: WG_MAPS[this.mapId].n });
        this.feedT.clear();
        this.start();
    }

    private toTown(): void {
        this.engine?.sound.click();
        if (this.online) this.ctx.leave(); else this.ctx.end();
    }

    // ---------- drawing ----------
    update(dt: number, alpha: number): void {
        if (!this.built) return;
        const R = this.rules, inp = this.engine.input;
        // the mouse pulls the stick (as the old game did: pixels moved, times the sensitivity)
        if (!this.watching && !inp.touch.visible) { this.mx += -inp.look.x / 0.0045; this.my += inp.look.y / 0.0035; }
        const q = new THREE.Quaternion();
        for (const p of R.planes) {
            const v = this.views[p.i]; if (!v) continue;
            const show = p.alive && !p.left && (p.local || !!p.remote?.last);
            v.m.root.visible = show && !(p.invT > 0 && Math.floor(p.invT * 10) % 2 === 1);
            if (!show) continue;
            v.m.root.position.lerpVectors(v.last, v.cur, alpha);
            v.m.root.quaternion.copy(q.copy(v.lastQ).slerp(v.curQ, alpha));
            v.m.prop.rotation.z += dt * (20 + p.speed * 0.3);
        }
        this.fx?.update(dt, R.bullets);
        this.missileMeshes();
        this.mapView?.rings.forEach((m, i) => { m.visible = (R.rings[i]?.off ?? 0) <= 0; });
        this.updateCamera(dt);
        this.applyLight();
        this.publishHud(dt);
    }

    private misGeo: { body: THREE.CylinderGeometry; tip: THREE.ConeGeometry; white: THREE.MeshStandardMaterial; red: THREE.MeshStandardMaterial } | null = null;
    private misMeshes = new Map<string, THREE.Group>();

    /** a white body with a red tip for every missile in the air */
    private missileMeshes(): void {
        const G = this.misGeo ??= {
            body: new THREE.CylinderGeometry(0.6, 0.6, 6, 8).rotateX(Math.PI / 2), tip: new THREE.ConeGeometry(0.6, 1.8, 8).rotateX(Math.PI / 2).translate(0, 0, 3.9),
            white: new THREE.MeshStandardMaterial({ color: '#e8eef5', roughness: 0.5 }), red: new THREE.MeshStandardMaterial({ color: '#ff4b4b', roughness: 0.5 }),
        };
        const ids = new Set<string>(), look = new V3();
        for (const m of this.rules.missiles) {
            ids.add(m.id);
            let g = this.misMeshes.get(m.id);
            if (!g) { g = new THREE.Group(); g.add(new THREE.Mesh(G.body, G.white), new THREE.Mesh(G.tip, G.red)); this.scene.add(g); this.misMeshes.set(m.id, g); }
            g.position.copy(m.p); g.lookAt(look.copy(m.p).add(m.v));
        }
        for (const [id, g] of this.misMeshes) if (!ids.has(id)) { g.removeFromParent(); this.misMeshes.delete(id); }
    }

    /** the chase camera (behind and a little above, leaning with the roll); circling the wreck while you wait */
    private updateCamera(dt: number): void {
        const e = this.eye, cam = this.camera, C = this.cam; if (!e) return;
        const v = this.views[e.i], pos = v && v.m.root.visible ? v.m.root.position : e.pos;
        if (!e.alive && (this.deathPos || this.watching)) {
            const a = this.rules.time * 0.4, p = this.watching ? e.pos : this.deathPos!;
            cam.position.set(p.x + Math.cos(a) * 90, p.y + 40, p.z + Math.sin(a) * 90); cam.up.set(0, 1, 0); cam.lookAt(p);
            C.init = false;
        } else {
            const f = fwd(e.yaw, e.pitch);
            const want = pos.clone().addScaledVector(f, -34).add(new V3(0, 9 + Math.max(0, -e.pitch) * 6, 0));
            if (!C.init) { C.pos.copy(want); C.init = true; }
            C.pos.lerp(want, 1 - Math.pow(0.0002, dt));
            cam.position.copy(C.pos);
            const g = this.map.height(cam.position.x, cam.position.z) + 3; if (cam.position.y < g) cam.position.y = g;
            cam.up.set(Math.sin(-e.roll * 0.25) * Math.cos(e.yaw), 1, -Math.sin(-e.roll * 0.25) * Math.sin(e.yaw)).normalize();
            cam.lookAt(pos.clone().addScaledVector(f, 60));
        }
        if (C.shake > 0) { cam.position.x += (Math.random() - 0.5) * C.shake; cam.position.y += (Math.random() - 0.5) * C.shake; C.shake = Math.max(0, C.shake - dt * 3); }
        if (cam.fov !== 72) { cam.fov = 72; cam.updateProjectionMatrix(); }
        cam.updateMatrixWorld();
        this.sky.follow(cam);
    }

    /** the map's light: sky, fog, the sun (its shadows follow the plane you follow), the sun disc */
    private applyLight(): void {
        const L = WG_MAPS[this.mapId].light, sd = this.sunDir(), e = this.eye, focus = e ? e.pos : new V3();
        this.sky.top.set(L.top); this.sky.bottom.set(L.bot);
        this.fog.color.set(L.fog);
        this.sun.position.copy(focus).addScaledVector(sd, 400); this.sun.target.position.copy(focus);
        this.sun.color.set(L.sun); this.sun.intensity = L.sunInt;
        this.hemi.color.set(L.hemiSky); this.hemi.groundColor.set(L.hemiGnd); this.hemi.intensity = L.hemi;
        const sun = this.sky.sun, moon = this.sky.moon, c = this.sky.mesh.position;
        sun.position.copy(sd).multiplyScalar(1300); sun.lookAt(c); sun.material.opacity = L.disc === 'sun' ? 1 : 0; sun.material.color.set(L.sun).multiplyScalar(3);
        moon.position.copy(sd).multiplyScalar(1300); moon.lookAt(c); moon.material.opacity = L.disc === 'moon' ? 1 : 0;
        this.sky.starOpacity = L.stars;
    }

    // ---------- HUD ----------
    private publishHud(dt: number): void {
        const R = this.rules, e = this.eye, H = wingsHud.getState(), inp = this.engine.input, F = wingsFrame;
        if (!e) return;
        const patch: Partial<typeof H> = {};
        const teams = this.cfg.mode === 'teams', T = R.target;
        // the top strip
        const left = Math.max(0, R.limit - R.clock), lead = [...R.planes].sort((a, b) => b.kills - a.kills)[0];
        const top = { who: this.watching ? e.name : 'You', mine: e.kills, clock: fmtClock(left), leader: lead ? lead.name : '-', lead: lead ? lead.kills : 0, target: T, sc: [R.score[0], R.score[1]] as [number, number], low: left < 30 && R.phase === 'fight' };
        const tk = JSON.stringify(top); if (tk !== this.hudKey) { this.hudKey = tk; patch.top = top; }
        if (H.touch !== inp.touch.visible) patch.touch = inp.touch.visible;
        // the kill feed fades after 6 s; messages after their time
        if (this.feedT.size) {
            let gone = false;
            for (const [id, t] of this.feedT) { const n = t - dt; if (n <= 0) { this.feedT.delete(id); gone = true; } else this.feedT.set(id, n); }
            if (gone) patch.feed = H.feed.filter((f) => this.feedT.has(f.id));
        }
        if (this.msgT > 0) { this.msgT -= dt; if (this.msgT <= 0) patch.msg = null; }
        const over = R.phase === 'over';
        // incoming missile
        const warn = !this.watching && e.alive && !over && R.incoming(e, 900);
        if (warn !== H.warn) patch.warn = warn;
        if (warn) { this.warnT -= dt; if (this.warnT <= 0) { this.warnT = 0.25; playSound(this.engine.sound, 'warn', true, 0); } }
        // shot down
        const dead = !e.alive && !over && !this.watching && !e.left ? { by: this.killer, t: Math.max(1, Math.ceil(e.respawnT)) } : null;
        if (JSON.stringify(dead) !== JSON.stringify(H.dead)) patch.dead = dead;
        const click = !inp.touch.visible && !this.watching && !inp.locked && !over && inp.enabled;
        if (click !== H.click) patch.click = click;
        if (this.watching) { const w = { name: e.name, col: this.who(e).col, alive: e.alive }; if (JSON.stringify(w) !== JSON.stringify(H.watch)) patch.watch = w; }
        const board = !over && (inp.held('wBoard') || this.boardToggle);
        if (board !== H.board) patch.board = board;
        if (board && (!H.board || Math.floor(R.time * 2) !== Math.floor((R.time - dt) * 2))) patch.rows = this.boardRows(sortRows(R.rows()));
        if (Object.keys(patch).length) wingsHud.setState(patch);
        // every frame: meters, marks, radar
        this.hitT = Math.max(0, this.hitT - dt); this.flash = Math.max(0, this.flash - dt * 1.2);
        F.stamp++;
        F.alive = e.alive; F.hp = clamp(e.hp / WG_HP, 0, 1); F.boost = e.boost; F.heat = e.heat; F.overheat = e.overheat;
        F.mph = Math.round(e.speed * 1.4); F.alt = Math.round(e.pos.y - this.map.height(e.pos.x, e.pos.z)); F.thr = e.thr;
        F.locked = !!e.lockC && e.lockT >= 1; F.misReady = e.misCd <= 0 && F.locked; F.misCd = e.misCd;
        F.flareReady = e.flareCd <= 0; F.flareCd = e.flareCd;
        F.hit = this.hitT > 0 ? 1 : 0; F.flash = this.flash;
        F.cross = e.alive && !this.watching && !over;
        F.marks = this.marks(e); F.radar = this.radar(e);
        if (!this.watching && !over) for (const b of this.buttons) {
            const a = b.el.dataset.action;
            if (a === 'wMis') b.setCooldown(e.misCd > 0 ? e.misCd / 5 : 0, e.misCd > 0 ? String(Math.ceil(e.misCd)) : undefined);
            if (a === 'wFlare') b.setCooldown(e.flareCd > 0 ? e.flareCd / 9 : 0, e.flareCd > 0 ? String(Math.ceil(e.flareCd)) : undefined);
        }
    }

    /** marks on every other plane: a box on enemies, a ring on team-mates, the lock building, arrows to enemies off screen */
    private marks(e: Plane): Mark[] {
        const out: Mark[] = [], W = this.engine.width, H = this.engine.height, v = new V3(), R = this.rules;
        if (!e.alive || R.phase === 'over') return out;
        for (const o of R.planes) {
            if (o === e || !o.alive || o.left) continue;
            const view = this.views[o.i], pos = view?.m.root.visible ? view.m.root.position : o.pos;
            v.copy(pos); const dist = Math.round(pos.distanceTo(e.pos)); v.project(this.camera);
            const enemy = R.enemy(e, o), lockOn = e.lockC === o;
            if (v.z > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) {
                if (!enemy) continue;   // arrows at the screen edge for enemies off screen
                let x = v.x, y = v.y; if (v.z > 1) { x = -x; y = -y; } const m = Math.max(Math.abs(x), Math.abs(y)) || 1; x /= m; y /= m;
                out.push({ x: (x * 0.92 + 1) / 2 * W, y: (1 - y * 0.88) / 2 * H, kind: 'edge', lock: 0, lockOn: false, hp: o.hp / WG_HP, label: '', ang: Math.atan2(x, y) });
                continue;
            }
            out.push({ x: (v.x + 1) / 2 * W, y: (1 - v.y) / 2 * H, kind: enemy ? 'enemy' : 'mate', lock: lockOn ? e.lockT : 0, lockOn, hp: clamp(o.hp / WG_HP, 0, 1), label: `${o.name} · ${dist}`, ang: 0 });
        }
        return out;
    }

    /** the radar: everyone around you, turned so up is where you're heading (170 px across, 1800 m to the rim) */
    private radar(e: Plane): RadarDot[] {
        const out: RadarDot[] = [], rr = 170 / 2 - 6, sc = rr / 1800, c = Math.cos(-e.yaw), s = Math.sin(-e.yaw), R = this.rules;
        const at = (x: number, z: number): [number, number] => { const dx = x - e.pos.x, dz = z - e.pos.z; return [-(dx * c + dz * s) * sc, -(-dx * s + dz * c) * sc]; };
        for (const o of R.planes) {
            if (o === e || !o.alive || o.left) continue;
            let [rx, ry] = at(o.pos.x, o.pos.z); const l = Math.hypot(rx, ry); if (l > rr) { rx *= rr / l; ry *= rr / l; }
            out.push({ x: rx, y: ry, kind: R.enemy(e, o) ? (e.lockC === o ? 'lock' : 'enemy') : 'mate' });
        }
        for (const r of R.rings) { if (r.off > 0) continue; const [rx, ry] = at(r.p.x, r.p.z); if (Math.hypot(rx, ry) < rr) out.push({ x: rx, y: ry, kind: r.kind }); }
        return out;
    }

    // ---------- admin powers ----------
    /** the admin panel's list (read again every time it draws). Bots, the score and the end belong to the sim. */
    cheats(): Cheat[] {
        const R = this.rules, me = R.me, C = this.cheat;
        if (this.watching || !me || R.phase === 'over') return [];
        const sim = this.sim(), fight = R.phase === 'fight';
        const flag = (id: keyof typeof C, label: string, hint: string, act?: () => void): Cheat => ({ id, label, hint, on: () => C[id], act: () => { C[id] = !C[id]; act?.(); } });
        const out: Cheat[] = [
            flag('god', 'God mode', 'No damage, and the ground bounces you back up'),
            flag('boost', 'Endless boost', 'The boost tank never runs dry'),
            flag('ammo', 'Endless ammo', 'Guns never overheat; missiles and flares have no cooldown'),
            flag('lock', 'Instant lock', 'Missile lock is full the moment an enemy is near your nose'),
        ];
        if (sim) out.push(flag('calm', 'Calm bots', 'Bots stop chasing and shooting and just fly straight on', () => { if (!C.calm) for (const p of this.rules.planes) if (!p.human) p.bot.hold = false; }));
        if (R.phase === 'intro' && !this.online) out.push({ id: 'go', label: 'Skip countdown', hint: 'Start the fight now', act: () => { if (this.rules.phase === 'intro') this.rules.introT = 0; } });
        if (me.alive) out.push({ id: 'fix', label: 'Repair', hint: 'Back to full health', act: () => { const e = this.rules.me; if (e?.alive) e.hp = WG_HP; } });
        else if (!me.left) out.push({ id: 'respawn', label: 'Respawn now', hint: 'Skip the wait after being shot down', act: () => { const e = this.rules.me; if (e && !e.alive && !e.left) e.respawnT = 0; } });
        if (sim && fight) {
            out.push(
                { id: 'kill', label: 'Shoot down bots', hint: 'Every enemy bot in the air goes down; the kills are yours', act: () => {
                    const D = this.rules, e = D.me; if (!this.sim() || D.phase !== 'fight' || !e) return;
                    for (const p of D.planes) {
                        if (D.phase !== 'fight') break;   // the kills just won it
                        if (!p.human && p.local && p.alive && !p.left && D.enemy(e, p)) D.die(p, e.i);
                    }
                } },
                { id: 'win', label: 'Win the match', hint: 'Jump to the kill target and end the match', act: () => {
                    const D = this.rules, e = D.me; if (!this.sim() || D.phase !== 'fight' || !e) return;
                    if (D.mode === 'teams') { const t = e.team === 1 ? 1 : 0; D.score[t] = Math.max(D.score[t], D.target); }
                    else e.kills = Math.max(e.kills, D.target);
                    D.checkEnd();
                } },
                { id: 'end', label: 'End the match', hint: 'Stop now with the score as it is', act: () => {
                    const D = this.rules; if (!this.sim() || D.phase === 'over') return;
                    const rows = D.rows(), sc: [number, number] = [D.score[0], D.score[1]];
                    D.hooks.send?.({ k: 'over', rows, sc });
                    D.finish(rows, sc);
                } },
            );
        }
        return out;
    }

    /** the toggles, once a step before the rules move */
    private applyCheats(): void {
        const R = this.rules, me = R.me, C = this.cheat;
        R.god = C.god;
        if (C.calm && this.sim()) for (const p of R.planes) if (!p.human) p.bot.hold = true;
        if (!me || !me.alive) return;
        if (C.boost) me.boost = 1;
        if (C.ammo) { me.heat = 0; me.overheat = false; me.misCd = 0; me.flareCd = 0; }
        if (C.lock && me.lockC) me.lockT = 1;
    }

    dispose(): void {
        this.cheat = { god: false, boost: false, ammo: false, lock: false, calm: false };
        if (!this.watching && this.playSecs >= 30) this.ctx.stats({ mins: Math.max(1, Math.round(this.playSecs / 60)) });
        for (const off of this.offs) off();
        this.offs = [];
        this.unbindInput();
        for (const v of this.views) this.disposeView(v);
        this.views = [];
        for (const g of this.misMeshes.values()) g.removeFromParent();
        this.misMeshes.clear();
        if (this.misGeo) { this.misGeo.body.dispose(); this.misGeo.tip.dispose(); this.misGeo.white.dispose(); this.misGeo.red.dispose(); }
        this.fx?.dispose();
        this.mapView?.dispose();
        this.parts.dispose();
        this.sky.dispose();
        this.sun.shadow.map?.dispose();
        resetWingsHud();
    }
}
