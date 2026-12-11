// One Paint & Seek match on screen: its own scene (the paint works, sky, light), everyone in it, your controls
// and camera, the painting tools, the network, and the HUD store. The rules are in rules.ts, the bots in bots.ts.
//
// Online, each game runs its own player and sends where it is (about 12 times a second, unreliable) and its
// paint (changes, reliable); the sim also runs the bots, the phases, the clock and the score. Every game keeps
// the rules' state up to date from the sim's messages, so any of them can take over if the sim leaves.
// Watchers draw everything and send nothing.

import { svgIcon } from '../../icons';
import { CI } from './icons';
import * as THREE from 'three';
import { Character, Sky, fixAvatar, type AvatarConfig, type Engine, type QualitySpec, type QualityTier, type Scene, type TouchButton } from '../../engine';
import { World } from '../../engine/world';
import { MaterialLib } from '../../engine/materials';
import { angLerp, clamp, lerp } from '../../engine/math';
import type { Json } from '../../../shared/protocol';
import { hudStore } from '../../state/hud';
import { settingsStore } from '../../state/settings';
import type { LobbyPlayer, MatchContext } from '../types';
import { Bots, type BotAI, type BotEnt } from './bots';
import { hexHsv, hsvHex, isHex } from './colors';
import { boomThrough, boomWant, easeBoom } from './cam';
import { ACC, BODIES, BODY, FC, GROUPS, HSP, LIGHT, MISS_CD, PARTN, PC, POSES, RESULTS_FOR, S, SIDEN, SSP, TAGR, TAG_CD, FAR_CD, TOOLS, TOOL_PART, TOOL_SIDE, TOOL_START, isBody, poseAt, poseIndex, type BodyId, type PoseId } from './constants';
import { CamoFx } from './fx';
import { buildMap, type BuiltMap } from './map';
import { buildNav, makeSpots, type Nav, type Spot } from './nav';
import { decodeStates, emptyState, encodeStates, InterpBuffer, type NetState } from './netcode';
import { decodePaint, diffPaint, encodePaint, fillCells, groupCells, newCopy, paintCells, PaintUndo, partOf, PUFF_CELL, takeChanges, takeFull, white, type PaintCopy } from './paint';
import { Climber, stepBox } from './physics';
import { buildRoster, fmt, newPlayer, pickedBody, readCfg, readEntry, readPhaseMsg, Rules, type CamoCfg, type CamoEntry, type Phase, type Player } from './rules';
import { sampleAround } from './sample';
import { TagGuard } from './guard';
import { applyBody, applyPose, bodyOf, needsWall, PaintSkin, wallOff } from './skin';
import { camoActions, camoHud, camoLive, initialHud, resetCamoHud, type CamoHud, type ListRow, type PaintPanel, type Results } from './store';

const V = THREE.Vector3;
type Ctl = 'me' | 'bot' | 'peer';
const ANIM = ['idle', 'walk', 'jump', 'fall'] as const;
/** a bot's coat version jumps this far when a new sim takes it over (see onSimChange) */
const COAT_HANDOVER = 1000;

/** someone in the match: their rules entry, their character, their paint, and how they're drawn */
class Ent implements BotEnt {
    ch: Character;
    skin: PaintSkin | null = null;
    copy: PaintCopy = newCopy(-1);
    /** the coat as last sent (owner) */
    sent: string[] = white();
    pdirty = false;
    psT = 0;
    look: '' | 'paint' | 'normal' = '';
    pose: PoseId = 'stand';
    poseW = 0;
    spd = 0;
    lx = 0; lz = 0;
    puffT = 0;
    body: BodyId = 'small';
    ai: BotAI | null = null;
    /** climbing (peers: from their states) 0 no, 1 wall, 2 ceiling */
    cl = 0;
    clPh = 0;
    buf: InterpBuffer | null = null;
    ns: NetState = emptyState();
    thumb = '';
    constructor(readonly i: number, readonly p: Player, readonly e: CamoEntry, public ctl: Ctl, readonly cfg: AvatarConfig, parent: THREE.Object3D, world: World, hooks: ConstructorParameters<typeof Character>[0]['hooks']) {
        this.ch = new Character({ parent, world, avatar: cfg, name: e.name, hooks });
        if (ctl === 'peer') this.buf = new InterpBuffer();
    }
    get paint(): string[] { return this.copy.paint; }
    set paint(v: string[]) { this.copy.paint = v; }
}

interface Hit { body: true; idx: number; p: THREE.Vector3; n: THREE.Vector3 }
interface PickHit { body: false; hex: string }

const KEYS: Record<string, string[]> = {
    caPaint: ['KeyQ'], caG1: ['Digit1', 'Numpad1'], caG2: ['Digit2', 'Numpad2'], caG3: ['Digit3', 'Numpad3'], caG4: ['Digit4', 'Numpad4'], caG5: ['Digit5', 'Numpad5'],
    caTool: ['KeyG'], caUndo: ['KeyU', 'Backspace'], caNear: ['KeyE'], caBody: ['KeyB'], caPoseN: ['KeyR'], caPoseP: ['KeyF'],
    caTurnL: ['KeyZ'], caTurnR: ['KeyX'], caPick: ['KeyC'], caPeek: ['KeyV'], caList: ['Tab'],
    // built-ins this match doesn't use (so they do nothing while it runs)
    emote1: [], emote2: [], emote3: [], emote4: [], emote5: [], players: [], use: [], sprint: [], horn: [], shiftLock: [],
};

export class CamoMatch implements Scene {
    readonly scene = new THREE.Scene();
    readonly camera = new THREE.PerspectiveCamera(70, 1, 0.1, 2000);
    readonly world = new World();
    readonly cfg: CamoCfg;
    rules!: Rules;
    ents: Ent[] = [];
    me: Ent | null = null;
    map: BuiltMap | null = null;
    nav!: Nav;
    bots!: Bots;
    private spotList: Spot[] | null = null;
    private entries: CamoEntry[];
    private engine: Engine | null = null;
    private lib = new MaterialLib();
    private sky: Sky | null = null;
    private sun = new THREE.DirectionalLight('#fff8ec', 2.1);
    private hemi = new THREE.HemisphereLight('#ffffff', '#d8d1c4', 1.15);
    private fog = new THREE.Fog(LIGHT.fog, LIGHT.near, LIGHT.far);
    fx: CamoFx;
    private ray = new THREE.Raycaster();
    private offs: (() => void)[] = [];
    private restoreKeys: (() => void) | null = null;
    private buttons: Record<string, TouchButton> = {};
    private started = false;
    private disposed = false;
    private simId: string;
    private time = 0;
    private gt = 0;
    // you
    climber: Climber | null = null;
    myBody: BodyId = 'small';
    paintMode = false;
    col = '#ffffff';
    sw: string[] = [];
    /** the tool in the mirror (TOOLS in constants); called bsize from when there were only brushes */
    bsize = TOOL_START;
    /** coats to go back to (Ctrl+Z, U, the undo button) */
    readonly undos = new PaintUndo();
    myPose: PoseId = 'stand';
    peek = false;
    spectating = false;
    spec = -1;
    tagCd = 0;
    private hov: Set<number> | null = null;
    private painting = false;
    /** this stroke already saved the coat for undo */
    private strokeSaved = false;
    private paintSndT = 0;
    private mx = -1; private my = -1;
    /** the newest pointer position in the mirror, handled once a frame (pointer events can come far faster than frames) */
    private pend: { x: number; y: number } | null = null;
    /** where the stroke last painted on screen, so fast strokes leave no gaps */
    private lastP: { x: number; y: number } | null = null;
    /** Ctrl (or Cmd) is down: Ctrl+Z undoes instead of turning */
    private mod = false;
    private touchDown: { x: number; y: number; moved: number; body: boolean } | null = null;
    private showList = true;
    // camera: yaw, pitch and distance (walking), and the mirror's
    cy = 0; cp = 0.3; cd = 14;
    private myaw = 0; private mp = 0.2; private md = 8.5;
    private camT = new V();
    private camSnap = true;
    /** the booms' eased lengths (walking, and the mirror); see cam.ts */
    private camD = 14; private mirD = 8.5;
    /** cuts away the map between the camera and the wall it looks through (only the map's materials use it) */
    private clip = new THREE.Plane(new V(0, 1, 0), 1e5);
    private clipOn = false;
    private clipMats: THREE.Material[] = [];
    private clipWas = false;
    // network
    private sendT = 0;
    private lastSend = 0;
    // HUD
    private msgT = 0;
    private msgKey = 0;
    private feed: { id: number; text: string; until: number }[] = [];
    private feedN = 0;
    private aimT = 0;
    private aim: string | null = null;
    private resultsShown = false;
    private resultsLeft = 0;
    private ended = false;
    private releaseKeys: (() => void) | null = null;
    private statted = false;
    private hsv: [number, number, number] = [0, 0, 1];
    /** admin cheats (cheats.ts flips them): markers over every hider, twice the speed, tags on me don't count (sim), bots stand still (sim) */
    readonly cheat = { xray: false, fast: false, safe: false, freeze: false };
    /** sim: the check on seekers' tags (cooldown, no teleporting) */
    private readonly guard = new TagGuard();
    private xrayKey = '';

    constructor(readonly ctx: MatchContext) {
        this.cfg = readCfg(ctx.cfg);
        this.entries = ctx.roster.map(readEntry);
        this.simId = ctx.mesh ? (ctx.room?.sim ?? ctx.me) : ctx.me;
        const me = this.entries.find((e) => !e.bot && e.id === ctx.me);
        if (me) this.myBody = pickedBody(me);
        this.scene.fog = this.fog;
        this.scene.add(this.hemi, this.sun, this.sun.target);
        this.sun.castShadow = true;
        Object.assign(this.sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 1, far: 400 });
        this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.05;
        this.fx = new CamoFx(this.scene);
        this.makeRules();
        if (ctx.mesh) this.offs.push(ctx.mesh.on('message', (from, d) => this.onMessage(from, d)));
        camoActions.color = (c, add) => { if (!isHex(c)) return; if (add) { this.pickColor(c); return; } this.col = c; this.engine?.sound.click(); this.refreshHover(); };
        camoActions.hsv = (h, s, v, done) => { this.hsv = [h, s, v]; this.col = hsvHex(h, s, v); if (done) this.pickColor(this.col); this.refreshHover(); };
        camoActions.brush = (i) => { this.bsize = clamp(i, 0, TOOLS.length - 1); this.engine?.sound.click(); this.refreshHover(); };
        camoActions.group = (g) => this.paintGroup(g);
        camoActions.undo = () => this.undoPaint();
        camoActions.near = () => this.pickNear();
        camoActions.body = (b) => this.setBody(b);
        camoActions.pose = (p) => this.setPose(p);
        camoActions.toggleList = () => { this.showList = !this.showList; };
        camoActions.lockMouse = () => this.engine?.input.lockPointer();
        camoActions.main = () => this.resultsMain();
        camoActions.alt = () => this.resultsAlt();
        camoActions.leave = () => this.ctx.leave();
    }

    get online(): boolean { return !!this.ctx.mesh; }
    get watching(): boolean { return this.ctx.watching; }
    get sim(): boolean { return !this.watching && this.ctx.isSim(); }
    get phase(): Phase { return this.rules.phase; }

    // ---------- making the people ----------
    private makeRules(): void {
        const players = this.entries.map((e, i) => newPlayer(i, { id: e.id, name: e.name, bot: e.bot }));
        this.rules = new Rules(players, this.cfg, {
            round: (r) => this.onRound(r),
            phase: (ph, was) => this.onPhase(ph, was),
            found: (h, by) => this.onFound(h, by),
            sync: () => this.sendPhase(),
            sendFound: (h, by) => this.send({ k: 'f', h, by }),
        });
    }

    private makeEnts(): void {
        const ctx = this.ctx, sim = this.sim;
        this.ents = this.entries.map((e, i) => {
            const mine = !e.bot && e.id === ctx.me && !this.watching;
            const ctl: Ctl = mine ? 'me' : e.bot && sim ? 'bot' : 'peer';
            const cfg = mine ? ctx.myAvatar : e.bot ? fixAvatar(e.av ?? { name: e.name }) : ctx.avatarOf(e.id);
            const snd = () => this.engine?.sound;
            const ent = new Ent(i, this.rules.players[i]!, e, ctl, { ...cfg, name: e.name }, this.scene, this.world, mine ? { jump: () => snd()?.jump(), land: () => snd()?.land(), step: () => snd()?.step() } : {});
            ent.ch.place(0, ctl === 'me' ? 0 : -500, 18 * S, Math.PI);
            try { ent.thumb = this.engine?.thumbnails.avatar(cfg, 'head', 64) ?? ''; } catch { ent.thumb = ''; }
            return ent;
        });
        this.me = this.ents.find((e) => e.ctl === 'me') ?? null;
        if (this.me) this.climber = new Climber(this.world, BODY.normal.R, BODY.normal.H, { grab: () => this.engine?.sound.tone(500, 0.06, 'triangle', 0.05, 380), ceiling: () => this.engine?.sound.tone(420, 0.08, 'triangle', 0.05, 640) });
        this.bots = new Bots({
            world: this.world, get boxes() { return host.map!.boxes; }, nav: this.nav, spots: () => this.spots(), ents: () => this.ents, phase: () => this.rules.phase,
            diff: this.cfg.diff, hideT: this.cfg.hide,
            painted: (e) => { const x = e as Ent; x.pdirty = true; x.skin?.draw(x.paint); },
            find: (h, by) => { if (this.canFind(h)) this.rules.find(h, by); },
            miss: (by, x, y, z) => { const p = new V(x, y, z), n = new V(0, 1, 0); this.missFx(p, n, by); this.rules.miss(by); this.send({ k: 'miss', by, p: [r2(x), r2(y), r2(z)], n: [0, 1, 0] }); },
        });
        const host = this;
    }

    spots(): Spot[] { return this.spotList ??= makeSpots(this.world, this.map!.boxes, this.map!.rooms, this.nav); }

    /** the sim: may hider h be found? (not me while the "can't be found" cheat is on) */
    private canFind(h: number): boolean { return !(this.cheat.safe && !!this.me && this.ents[h] === this.me); }

    // ---------- the Scene ----------
    enter(engine: Engine): void {
        if (this.engine) return;
        this.engine = engine;
        const low = engine.quality === 'low';
        this.fx.low = low;
        this.sky = new Sky(this.scene);
        this.map = buildMap(this.world, this.lib, this.scene, low);
        this.nav = buildNav(this.map.rooms);
        this.clipMap(engine);
        this.makeEnts();
        this.applyLight();
        this.bindKeys(engine);
        this.camera.fov = 70; this.camera.updateProjectionMatrix();
        if (this.me) { this.cy = Math.PI * 0; this.cp = 0.3; }
        this.showList = !hudStore.getState().touch;   // on a phone the list starts folded (tap it to open)
        camoHud.setState({ ...initialHud(), on: true, watching: this.watching, showList: this.showList });
    }

    exit(): void { this.cleanup(); }

    /** let the camera look through walls: every material of the map gets the one clipping plane (off until needed) */
    private clipMap(engine: Engine): void {
        const mats = new Set<THREE.Material>();
        const take = (o: THREE.Object3D) => o.traverse((c) => { const m = (c as THREE.Mesh).material; if (m) for (const x of Array.isArray(m) ? m : [m]) mats.add(x); });
        for (const m of this.world.meshes) take(m);
        for (const m of this.map?.meshes ?? []) take(m);
        for (const m of mats) { m.clippingPlanes = [this.clip]; m.needsUpdate = true; }
        this.clipMats = [...mats];
        this.clipWas = engine.renderer.localClippingEnabled;
        engine.renderer.localClippingEnabled = true;
        this.clipOff();
    }

    private clipOff(): void { this.clip.normal.set(0, 1, 0); this.clip.constant = 1e5; this.clipOn = false; }

    onQuality(q: QualityTier, spec: QualitySpec): void {
        const sz = spec.shadowSize;
        if (this.sun.shadow.mapSize.x !== sz) { this.sun.shadow.mapSize.set(sz, sz); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; }
        this.fx.low = q === 'low';
        this.fog.near = LIGHT.near; this.fog.far = q === 'low' ? 700 : LIGHT.far;
    }

    bloom(): null { return null; }
    exposure(): number { return LIGHT.exposure; }

    private applyLight(): void {
        const sky = this.sky; if (!sky) return;
        const e = LIGHT.elev, sd = new V(Math.cos(LIGHT.az) * Math.cos(e), Math.sin(e), Math.sin(LIGHT.az) * Math.cos(e)).normalize();
        sky.top.set(LIGHT.top); sky.bottom.set(LIGHT.bot);
        this.fog.color.set(LIGHT.fog);
        const f = this.focusPos();
        this.sun.position.copy(f).addScaledVector(sd, 200); this.sun.target.position.copy(f);
        this.sun.color.set(LIGHT.sun); this.sun.intensity = LIGHT.sunInt;
        this.hemi.color.set(LIGHT.hemiSky); this.hemi.groundColor.set(LIGHT.hemiGnd); this.hemi.intensity = LIGHT.hemi;
        const c = sky.mesh.position;
        sky.sun.position.copy(sd).multiplyScalar(1300); sky.sun.lookAt(c); sky.sun.material.opacity = 1; sky.sun.material.color.set(LIGHT.sun).multiplyScalar(3);
        sky.moon.material.opacity = 0;
        sky.starOpacity = LIGHT.stars;
    }

    private focusPos(): THREE.Vector3 {
        const t = this.spectating || this.peek || !this.me ? this.ents[this.spec] ?? this.me : this.me;
        return t ? t.ch.av.root.position : new V(0, 0, 0);
    }

    private bindKeys(engine: Engine): void {
        const inp = engine.input;
        this.restoreKeys = inp.pushBindings(KEYS);
        const on = (a: string, fn: () => void) => this.offs.push(inp.onPress(a, () => { if (this.started && !this.disposed) fn(); }));
        on('caPaint', () => this.key('paint'));
        for (let g = 0; g < GROUPS.length; g++) on('caG' + (g + 1), () => this.paintGroup(g));
        on('caTool', () => this.key('tool')); on('caUndo', () => this.undoPaint()); on('caNear', () => this.pickNear());
        on('caBody', () => this.key('body')); on('caPoseN', () => this.key('poseN')); on('caPoseP', () => this.key('poseP'));
        on('caTurnL', () => this.key('turnL')); on('caTurnR', () => this.key('turnR'));
        on('caPick', () => this.key('pick')); on('caPeek', () => this.key('peek')); on('caList', () => { this.showList = !this.showList; });
        on('caTag', () => this.tryTag());
        on('caNext', () => this.specNext());
        on('caMain', () => { if (this.resultsShown) this.resultsMain(); });
        on('caAlt', () => { if (this.resultsShown) this.resultsAlt(); });
        inp.wantLock = false;
        const T = inp.touch;
        T.showBuiltIn('use', false); T.showBuiltIn('sprint', false);
        // sticker icons, never emoji or letters
        const add = (k: string, action: string, ic: string, big = false) => { this.buttons[k] = T.addButton({ action, svg: svgIcon(CI[ic]!), big, className: 'camo-tb' }); };
        add('paint', 'caPaint', 'paint'); add('pick', 'caPick', 'pick'); add('fill', 'caG' + GROUPS.length, 'bucket'); add('undo', 'caUndo', 'undo');
        add('pose', 'caPoseN', 'pose'); add('body', 'caBody', 'body'); add('peek', 'caPeek', 'watch');
        add('tag', 'caTag', 'tag', true); add('next', 'caNext', 'next');
        // the mouse and fingers on the canvas: painting, picking colours, tagging
        const cv = engine.canvas;
        const pd = (e: PointerEvent) => this.pointerDown(e), pm = (e: PointerEvent) => this.pointerMove(e), pu = (e: PointerEvent) => this.pointerUp(e);
        cv.addEventListener('pointerdown', pd); window.addEventListener('pointermove', pm); window.addEventListener('pointerup', pu); window.addEventListener('pointercancel', pu);
        this.offs.push(() => { cv.removeEventListener('pointerdown', pd); window.removeEventListener('pointermove', pm); window.removeEventListener('pointerup', pu); window.removeEventListener('pointercancel', pu); });
        // Ctrl / Cmd, watched before the engine sees the key, so Ctrl+Z undoes instead of turning
        const mk = (e: KeyboardEvent) => { this.mod = e.ctrlKey || e.metaKey; }, mb = () => { this.mod = false; };
        window.addEventListener('keydown', mk, true); window.addEventListener('keyup', mk, true); window.addEventListener('blur', mb);
        this.offs.push(() => { window.removeEventListener('keydown', mk, true); window.removeEventListener('keyup', mk, true); window.removeEventListener('blur', mb); });
        inp.bind('caTag', []); inp.bind('caNext', []);
    }

    private cleanup(): void {
        const engine = this.engine; if (!engine) return;
        const inp = engine.input;
        this.restoreKeys?.(); this.restoreKeys = null;
        this.releaseKeys?.(); this.releaseKeys = null;
        for (const a of ['caTag', 'caNext', 'caMain', 'caAlt']) inp.unbind(a);
        for (const b of Object.values(this.buttons)) b.remove();
        this.buttons = {};
        inp.touch.showBuiltIn('use', true); inp.touch.showBuiltIn('sprint', true); inp.touch.showBuiltIn('jump', true);
        inp.wantLock = false;
        engine.canvas.style.cursor = '';
        engine.renderer.localClippingEnabled = this.clipWas;
        for (const m of this.clipMats) m.clippingPlanes = null;
        this.clipMats = [];
        this.engine = null;
    }

    // ---------- the Match ----------
    start(): void {
        this.started = true;
        if (this.watching) {
            this.spectating = true; this.spec = -1;
            this.showMsg('WATCHING PAINT & SEEK', '[[Click]] next player · [[Esc]] → Stop watching', 3.5);
            return;
        }
        if (this.sim) this.rules.start();
        else this.send({ k: 'hi' });
    }

    onPeerLeft(id: string): void {
        for (const e of this.ents) if (!e.p.bot && e.e.id === id && !e.p.gone) {
            this.rules.left(e.i); e.ch.hidden = true; this.addFeed(`**${e.p.name}** left the game`);
        }
    }

    onSimChange(sim: string, mine: boolean): void {
        this.simId = sim;
        if (!mine || this.watching) return;
        for (const e of this.ents) if (e.p.bot && e.ctl === 'peer') {
            e.ctl = 'bot'; e.buf = null;
            e.ch.body.set(e.ch.x, e.ch.y > -100 ? e.ch.y : 0, e.ch.z); e.ch.netState = null; e.ch.snap();
            e.sent = e.paint.slice();
            // the coat's versions counted up on the old sim; someone may have a newer one than I got before it left.
            // Jump well past it and send the whole coat, so everyone (watchers too) takes mine and follows on from it
            e.copy.ver += COAT_HANDOVER;
            if (e.p.role === 'hider' && !e.p.found) this.send(this.fullCoat(e));
            this.bots.adopt(e, this.phase);
        }
        this.addFeed('You\'re now running this game');
        this.sendPhase();
    }

    onWatcher(id: string): void {
        if (!this.ctx.mesh) return;
        const coats = this.ents.map((e) => e.p.role === 'hider' && !e.p.found ? [e.i, e.copy.round, e.copy.ver, encodePaint(e.paint) as unknown as Json] : null).filter((x) => x) as Json[];
        this.ctx.mesh.send({ ...this.rules.phaseMsg() as unknown as Record<string, Json>, k: 'snap', coats }, { to: id });
    }

    // ---------- rules hooks ----------
    private onRound(r: number): void {
        let hk = 0, sk = 0;
        for (const e of this.ents) {
            const P = e.p;
            e.body = e.ctl === 'me' ? this.myBody : 'small';
            e.pose = 'stand'; e.poseW = 0; e.ai = null; e.pdirty = false; e.psT = 0;
            if (e.ctl !== 'peer' || e.copy.round < r) e.copy = newCopy(r);
            e.sent = white();
            if (!P.gone) this.updateLook(e, true);
            const k = P.role === 'seeker' ? sk++ : hk++;
            const s = P.role === 'seeker' ? SSP[k % SSP.length]! : HSP[k % HSP.length]!;
            const yaw = P.role === 'seeker' ? 0 : Math.atan2(s[0], s[1] - 2.5);
            e.ch.place(s[0] * S, 0, s[1] * S, yaw);
            if (e.buf) e.buf.clear();
        }
        this.guard.reset();
        this.paintMode = false; this.spectating = this.watching; this.myPose = 'stand'; this.col = '#ffffff'; this.sw = []; this.bsize = TOOL_START; this.undos.clear();
        this.hov = null; this.pend = null; this.lastP = null; this.tagCd = 0; this.peek = false; this.painting = false;
        if (this.climber) this.climber.c = null;
        if (this.engine) this.engine.canvas.style.cursor = '';
        this.fx.clearMarks();
        const me = this.me;
        if (me) { this.cy = me.ch.yaw + Math.PI; this.cp = me.p.role === 'seeker' ? 0.05 : 0.3; this.camSnap = true; }
    }

    private onPhase(ph: Phase, _was: Phase): void {
        const me = this.me, seeker = me?.p.role === 'seeker', snd = this.engine?.sound, R = this.rules;
        const rt = `ROUND ${R.round + 1}${this.cfg.rounds ? ' / ' + R.rounds : ''}`;
        if (ph === 'intro' && this.watching) { this.showMsg(rt, '{{watch}} Watching · [[Click]] next player', 3); snd?.spawn(); }
        else if (ph === 'intro') {
            this.showMsg(rt, seeker ? '{{watch}} You\'re a ##SEEKER## this round · wait in the booth, eyes shut' : '{{paint}} You\'re a %%HIDER%% · paint yourself to match the room, then keep still', 3.6);
            snd?.spawn();
        } else if (ph === 'hide') {
            if (!seeker && !this.watching) this.showMsg('PAINT & HIDE!', hudStore.getState().touch ? '{{pick}} copy the colour at the crosshair · {{bucket}} paint all of you with it · {{paint}} mirror for details' : '[[Click]] a wall to copy its colour · [[5]] paint all of you with it · [[1]]–[[4]] one part · [[Q]] mirror for details', 3);
            if (this.sim) for (const e of this.ents) if (e.ctl === 'bot' && e.p.role === 'hider' && !e.p.gone) this.bots.hideStart(e);
        } else if (ph === 'hunt') {
            this.showMsg(seeker ? 'GO FIND THEM!' : 'HERE THEY COME!', seeker ? (hudStore.getState().touch ? 'Put a hider in the middle and tap {{tag}}, up close · misses cost 2 s and 10 points' : 'Click a hider up close to tag them · misses cost 2 s and 10 points') : 'Keep still · moving leaves paint puffs behind you', 2.6);
            snd?.horn();
            if (this.climber?.c && seeker) this.climber.c = null;
            if (this.sim) for (const e of this.ents) if (e.ctl === 'bot' && !e.p.gone) { if (e.p.role === 'hider') this.bots.hideFinish(e); else e.ai = null; }
        } else if (ph === 'reveal') {
            const left = this.ents.filter((e) => e.p.role === 'hider' && !e.p.found && !e.p.gone);
            this.showMsg('ROUND OVER', left.length ? `Still hidden: ${left.map((e) => '**' + e.p.name + '**').join(', ')}` : 'Every hider was found!', 4);
            if (this.paintMode) this.setPaintMode(false);
            for (const e of left) this.fx.mark(e.i, e.p.name);
            snd?.win();
        } else if (ph === 'over') {
            this.setPaintMode(false);
            this.showResults();
        }
    }

    private onFound(h: number, by: number): void {
        const H = this.ents[h], S_ = by >= 0 ? this.ents[by] : null; if (!H) return;
        const snd = this.engine?.sound, sn = S_ ? S_.p.name : '?';
        const p = H.ch.av.root.position;
        this.fx.confetti.confetti(p.x, p.y, p.z);
        if (S_) this.addFeed(`{{watch}} **${sn}** found **${H.p.name}**`);
        if (S_ && S_ === this.me) { this.showMsg('FOUND ONE!', `You tagged **${H.p.name}** · +100`, 1.6); snd?.win(); }
        else snd?.pop();
        if (this.cfg.found === 'seek') { this.updateLook(H); if (H.ctl === 'bot') H.ai = null; }
        if (H === this.me) {
            this.setPaintMode(false);
            if (this.cfg.found === 'seek') { this.showMsg('YOU WERE FOUND!', `by **${sn}** · now you're a seeker too: go find the others`, 3); this.cy = H.ch.yaw + Math.PI; this.cp = 0.05; }
            else { this.peek = false; if (this.climber) this.climber.c = null; this.spectating = true; this.spec = -1; this.showMsg('YOU WERE FOUND!', `by **${sn}** · watching the rest of the round · [[Click]] next player`, 3); }
            snd?.die();
        }
    }

    /** a hider looks like a white mannequin of themselves (paintable); a seeker looks like their normal self */
    private updateLook(e: Ent, force = false): void {
        const want = e.p.role === 'hider' && !e.p.found ? 'paint' : 'normal';
        if (!force && e.look === want) return;
        e.skin?.dispose(); e.skin = null;
        const hidden = e.ch.hidden;
        e.ch.setAvatar(e.cfg, e.p.name);
        e.ch.hidden = hidden;
        if (want === 'paint') e.skin = new PaintSkin(e.ch.av, e.paint, this.engine?.quality === 'low' ? 4 : 8);
        e.look = want;
    }

    private bodyOfEnt(e: Ent): BodyId { return e.p.role === 'hider' && !e.p.found ? e.body : 'normal'; }

    // ---------- every step ----------
    fixedUpdate(dt: number): void {
        if (!this.started || !this.engine || this.disposed) return;
        this.time += dt;
        const me = this.me;
        if (me && !me.p.gone) this.moveMe(dt);
        if (this.sim) for (const e of this.ents) if (e.ctl === 'bot' && !e.p.gone) { e.ch.beginStep(); if (!this.cheat.freeze) this.bots.step(e, dt); }
        // don't stand inside each other
        for (const a of this.ents) {
            if (a.p.gone || a.ctl === 'peer' || a.p.spect) continue;
            for (const b of this.ents) {
                if (a === b || b.p.gone || b.p.spect) continue;
                const dx = a.ch.x - b.ch.x, dz = a.ch.z - b.ch.z, d = Math.hypot(dx, dz);
                if (d < 2 && d > 0.001 && Math.abs(a.ch.y - b.ch.y) < 4) { a.ch.body.x += dx / d * (2 - d) * 0.5; a.ch.body.z += dz / d * (2 - d) * 0.5; }
            }
        }
        this.rules.tick(dt, this.sim);
        this.tagCd = Math.max(0, this.tagCd - dt);
        this.netTick(dt);
        // the results, and the end of the match
        if (this.resultsShown && this.online && this.resultsLeft > 0) {
            this.resultsLeft = Math.max(0, this.resultsLeft - dt);
            if (this.resultsLeft <= 0 && this.ctx.isSim()) this.endMatch();
        }
    }

    private frozen(): boolean {
        const me = this.me; if (!me) return true;
        const ph = this.phase;
        return ph === 'intro' || ph === 'pre' || ph === 'over' || this.paintMode || this.spectating || this.peek || (me.p.role === 'seeker' && ph === 'hide');
    }

    private moveMe(dt: number): void {
        const me = this.me!, inp = this.engine!.input, ch = me.ch, b = ch.body, fr = this.frozen();
        ch.beginStep();
        b.x = clamp(b.x, -96 * S + 0.6, 96 * S - 0.6); b.z = clamp(b.z, -80 * S + 0.6, 85 * S - 0.6);   // never outside the map
        const C = this.climber!, B = BODY[this.bodyOfEnt(me)];
        C.R = B.R; C.H = B.H; C.cd = Math.max(0, C.cd - dt);
        const mv = inp.readMove(), jump = inp.held('jump');
        if (C.c) {
            if (this.phase === 'over' || this.spectating) C.letGo(b, false);
            else { const y = C.step(b, dt, { x: mv.x, y: mv.y, jump }, this.cy, fr, ch.yaw); if (y !== null) ch.yaw = y; return; }
        }
        let wx = 0, wz = 0;
        if (!fr) { const s = Math.sin(this.cy), c = Math.cos(this.cy); wx = -s * mv.y + c * mv.x; wz = -c * mv.y - s * mv.x; const l = Math.hypot(wx, wz); if (l > 1) { wx /= l; wz /= l; } }
        if (this.cheat.fast) { wx *= 2; wz *= 2; }
        C.jumpHeld = jump;
        if (this.bodyOfEnt(me) !== 'normal') {
            const r = stepBox(b, this.world, dt, wx, wz, !fr && jump, B.R, B.R, B.H);
            if (r.jumped) this.engine!.sound.jump();
            if (r.landed > 40) this.engine!.sound.land();
        } else ch.walk(dt, wx, wz, !fr && jump);
        if (!fr && !b.grounded && wx * wx + wz * wz > 0.2) C.tryGrab(b, wx, wz);
        if (this.spectating || this.peek) return;
        if (me.p.role === 'seeker' && this.phase !== 'reveal') ch.yaw = this.cy + Math.PI;
        else ch.faceMove(dt, wx, wz, 14);
        if (this.paintMode) {
            const k = 1.6 * dt;
            if (inp.held('left')) this.myaw -= k; if (inp.held('right')) this.myaw += k;
            if (inp.held('forward')) this.mp = clamp(this.mp + k * 0.6, -0.6, 1.2); if (inp.held('back')) this.mp = clamp(this.mp - k * 0.6, -0.6, 1.2);
        }
    }

    // ---------- your keys ----------
    private key(k: string): void {
        const E = this.me, snd = this.engine?.sound;
        if (!E) { if (k === 'peek') return; return; }
        const hider = E.p.role === 'hider' && !E.p.found;
        if (!hider) return;
        if (k === 'peek') {   // watch the others while you keep your spot
            if (this.paintMode) this.setPaintMode(false);
            this.peek = !this.peek; this.spec = -1; snd?.click();
            this.showMsg('', this.peek ? '{{watch}} Watching the others · you stay where you are · [[Click]] next player · [[V]] back' : 'Back to hiding', 1.6);
            return;
        }
        if (this.peek) return;
        switch (k) {
            case 'paint': this.setPaintMode(!this.paintMode); break;
            case 'tool': this.bsize = (this.bsize + 1) % TOOLS.length; snd?.click(); this.refreshHover(); this.showMsg('', `{{${this.bsize < TOOL_SIDE ? 'brush' : 'bucket'}}} ${this.toolName()}`, 1); break;
            case 'body': { const i = BODIES.indexOf(this.myBody); this.setBody(BODIES[(i + 1) % BODIES.length]!); break; }
            case 'poseN': case 'poseP': { const i = poseIndex(this.myPose), n = POSES.length; this.setPose(POSES[(i + (k === 'poseN' ? 1 : n - 1)) % n]![0]); break; }
            case 'turnL': if (this.mod) { this.undoPaint(); break; } E.ch.yaw += Math.PI / 8; snd?.click(); break;
            case 'turnR': E.ch.yaw -= Math.PI / 8; snd?.click(); break;
            case 'pick': {
                if (this.paintMode) { const r = this.pointAt(this.mx >= 0 ? this.mx : this.engine!.width / 2, this.my >= 0 ? this.my : this.engine!.height / 2); if (r && !r.body) this.pickColor(r.hex); else if (r && r.body) this.pickColor(E.paint[r.idx]!); }
                else this.pickColor(this.aimSample());
                break;
            }
        }
    }

    canReshape(): boolean { const e = this.me; return !!e && e.p.role === 'hider' && !e.p.found && (this.phase === 'hide' || this.phase === 'intro' || this.phase === 'pre'); }

    setBody(k: BodyId): void {
        if (!isBody(k) || !this.me) return;
        if (!this.canReshape()) { this.showMsg('', 'You can only change your body while hiding · it locks when the hunt starts', 1.6); return; }
        if (this.climber?.c) this.climber.letGo(this.me.ch.body, false);
        this.myBody = k; this.me.body = k;
        applyBody(this.me.ch.av, k); this.engine?.sound.pop();
        if (this.paintMode) this.md = 8.5 * this.me.ch.av.root.scale.x;
    }

    setPose(p: PoseId): void { if (poseIndex(p) < 0) return; this.myPose = p; if (this.me) this.me.pose = p; this.engine?.sound.click(); }

    setPaintMode(on: boolean): void {
        const e = this.me, ph = this.phase;
        if (on && (!e || e.p.role !== 'hider' || e.p.found || ph === 'over' || ph === 'reveal' || this.peek)) return;
        if (this.paintMode === on) return;
        this.paintMode = on; this.hov = null; this.painting = false;
        const engine = this.engine;
        if (on && e) {
            this.myaw = e.ch.yaw + 0.5; this.mp = 0.15; this.md = 8.5 * e.ch.av.root.scale.x; e.ch.av.torso.getWorldPosition(this.camT);
            if (engine) engine.canvas.style.cursor = 'crosshair';
            engine?.sound.pop();
        } else {
            if (engine) engine.canvas.style.cursor = '';
            if (e?.skin) e.skin.draw(e.paint);
            if (e) this.cy = e.ch.yaw + Math.PI;
        }
    }

    pickColor(hex: string | null): void {
        if (!hex) return;
        this.col = hex;
        this.sw = [hex, ...this.sw.filter((c) => c !== hex)].slice(0, 10);
        this.engine?.sound.tone(1100, 0.06, 'sine', 0.05, 1500);
        this.refreshHover();
    }

    /** may I paint myself right now? (a hider still hidden, not watching the others, the round not over) */
    private canPaint(): boolean {
        const e = this.me, ph = this.phase;
        return !!e?.skin && e.p.role === 'hider' && !e.p.found && !this.peek && !this.spectating && ph !== 'over' && ph !== 'reveal';
    }

    /** the colour at the crosshair */
    aimSample(): string | null {
        const o = this.camera.position, d = this.camera.getWorldDirection(new V());
        return this.map?.boxes.ray(o, d, 120, this.clipT(o, d))?.hex ?? null;
    }

    /** E: the colour of what I'm standing next to (the wall at my back, else beside me, else the floor) */
    pickNear(): void {
        const e = this.me; if (!e || !this.map || !this.canPaint()) return;
        const B = BODY[this.bodyOfEnt(e)], c = e.ch;
        const hex = sampleAround(this.map.boxes, c.x, c.y, c.z, c.yaw, B.H, B.R);
        if (hex) { this.pickColor(hex); this.showMsg('', '{{pick}} Copied the colour next to you', 1); }
        else this.showMsg('', 'Nothing close enough to copy · stand right next to a wall', 1.4);
    }

    /** where a ray from o along d comes out past the wall the camera is looking through (0 = it isn't) */
    private clipT(o: THREE.Vector3, d: THREE.Vector3): number {
        if (!this.clipOn) return 0;
        const dist = this.clip.distanceToPoint(o), den = this.clip.normal.dot(d);
        return dist < 0 && den > 1e-6 ? -dist / den : 0;
    }

    /**
     * What's under the pointer in mirror mode: a cell of me, or scenery. `loose` forgives a near miss: when the
     * pointer is just off my outline, a few rays round it look for me too (small touchpads and fingers miss a lot).
     */
    pointAt(cx: number, cy: number, loose = false): Hit | PickHit | null {
        const e = this.me, engine = this.engine; if (!e?.skin || !engine || !this.map) return null;
        const rect = engine.canvas.getBoundingClientRect(), meshes = e.skin.meshes(), boxes = this.map.boxes;
        e.ch.av.root.updateMatrixWorld(true);
        const cast = (x: number, y: number): { body: Hit | null; sc: ReturnType<typeof boxes.ray> } => {
            this.ray.setFromCamera(new THREE.Vector2((x - rect.left) / rect.width * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1), this.camera); this.ray.far = 200;
            const o = this.ray.ray.origin, d = this.ray.ray.direction;
            const hits = this.ray.intersectObjects(meshes, false), sc = boxes.ray(o, d, 120, this.clipT(o, d));
            const c = hits.length && (!sc || hits[0]!.distance < sc.t) ? e.skin!.cellOf(hits[0]!) : null;
            return { body: c ? { body: true, ...c } : null, sc };
        };
        const mid = cast(cx, cy);
        if (mid.body) return mid.body;
        if (loose) {
            const R = this.touchDown ? 26 : 14;
            for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4, r = cast(cx + Math.cos(a) * R, cy + Math.sin(a) * R); if (r.body) return r.body; }
        }
        return mid.sc ? { body: false, hex: mid.sc.hex } : null;
    }

    /** the cells the current tool covers at a spot on me */
    private toolCells(r: Hit): number[] {
        const sk = this.me!.skin!;
        if (this.bsize === TOOL_PART) return fillCells('part', r.idx);
        if (this.bsize === TOOL_SIDE) return fillCells('side', r.idx);
        return sk.brushCells(r, TOOLS[this.bsize]![1]);
    }

    private toolName(): string { const t = TOOLS[this.bsize]![0]; return this.bsize < TOOL_SIDE ? `${t} brush` : `Fill: ${t.toLowerCase()}`; }

    /** paint cells with the brush colour (saving the coat for undo first); stroke = part of a drag, saved once */
    private paintNow(cells: readonly number[], stroke: boolean): boolean {
        const e = this.me; if (!e) return false;
        if (!cells.some((i) => e.paint[i] !== this.col)) return false;
        if (!stroke) this.undos.push(e.paint);
        else if (!this.strokeSaved) { this.undos.push(e.paint); this.strokeSaved = true; }
        paintCells(e.paint, cells, this.col);
        e.pdirty = true;
        const now = performance.now();
        if (now - this.paintSndT > 90) { this.paintSndT = now; this.engine?.sound.noise(0.1, 0.06, 2200 + Math.random() * 600, 1.2); }
        return true;
    }

    /** keys 1 to 5 and the quick buttons: a whole group of parts (GROUPS in constants) in the brush colour, mirror or not */
    paintGroup(g: number): void {
        const G_ = GROUPS[g], e = this.me; if (!G_ || !e || !this.canPaint()) return;
        if (this.paintNow(groupCells(G_[1], G_[2]), false)) {
            e.skin!.draw(e.paint, this.hov, this.col);
            this.engine?.sound.pop();
            if (!this.paintMode) this.showMsg('', `{{bucket}} ${G_[0] === 'All' ? 'Painted all of you' : 'Painted your ' + G_[0].toLowerCase()} · [[U]] undo`, 1.1);
        } else this.engine?.sound.click();
    }

    /** take back the last stroke or fill */
    undoPaint(): void {
        const e = this.me; if (!e?.skin || !this.canPaint()) return;
        if (!this.undos.undo(e.paint)) { this.engine?.sound.click(); return; }
        e.pdirty = true;
        e.skin.draw(e.paint, this.hov, this.col);
        this.engine?.sound.tone(620, 0.07, 'triangle', 0.05, 420);
    }

    private refreshHover(): void { if (this.paintMode && this.mx >= 0) this.hover(this.mx, this.my); }

    private hover(cx: number, cy: number): void {
        const e = this.me; if (!e?.skin) return;
        const r = this.pointAt(cx, cy, true);
        if (r && r.body) {
            const cells = this.toolCells(r);
            this.hov = new Set(cells);
            if (this.painting) { this.paintNow(cells, true); this.lastP = { x: cx, y: cy }; }
            e.skin.draw(e.paint, this.hov, this.col);
            const what = r.idx === ACC ? 'Hair & hat' : this.bsize === TOOL_SIDE ? `${PARTN[partOf(r.idx)]}, ${SIDEN[((r.idx % PC) / FC) | 0]}` : PARTN[partOf(r.idx)]!;
            this.setTip(this.bsize < TOOL_SIDE ? { col: this.col, text: `{{brush}} ${this.toolName()}`, sub: 'click or drag to paint' } : { col: this.col, text: `{{bucket}} ${what}`, sub: 'click to fill' });
        } else {
            if (this.hov) { this.hov = null; e.skin.draw(e.paint); }
            this.setTip(r ? { col: r.hex, text: '{{pick}}', sub: 'click to pick this colour' } : null);
        }
        camoLive.tipX = cx + 18; camoLive.tipY = cy + 14;
    }

    /** once a frame: the newest pointer position in the mirror (hover, and paint along a drag) */
    private pointerFrame(): void {
        const p = this.pend; this.pend = null;
        if (!p || !this.paintMode) return;
        const l = this.lastP;
        if (this.painting && l && this.bsize < TOOL_SIDE) {   // fill in between, so a quick stroke leaves no gaps
            const dx = p.x - l.x, dy = p.y - l.y, n = Math.min(6, Math.floor(Math.hypot(dx, dy) / 14));
            for (let k = 1; k <= n; k++) { const r = this.pointAt(l.x + dx * k / (n + 1), l.y + dy * k / (n + 1), true); if (r && r.body) this.paintNow(this.toolCells(r), true); }
        }
        this.hover(p.x, p.y);
    }

    private setTip(t: CamoHud['tip']): void {
        const cur = camoHud.getState().tip;
        if (cur === t || (cur && t && cur.col === t.col && cur.text === t.text && cur.sub === t.sub)) return;
        camoHud.setState({ tip: t });
    }

    private paintAt(r: Hit): void { this.paintNow(this.toolCells(r), this.painting); }

    /** paint where the pointer is (tests and touch use this too) */
    paintAtScreen(cx: number, cy: number): boolean {
        const r = this.pointAt(cx, cy, true);
        if (!r || !r.body) return false;
        this.paintAt(r); this.me!.skin!.draw(this.me!.paint, this.hov, this.col);
        return true;
    }

    /** a press on me starts a stroke: it paints at once, so a single click or tap is enough */
    private startStroke(cx: number, cy: number): void { this.painting = true; this.strokeSaved = false; this.lastP = null; this.pend = null; this.hover(cx, cy); }

    private pointerDown(ev: PointerEvent): void {
        if (!this.started || !this.engine) return;
        const touch = ev.pointerType === 'touch';
        this.mx = ev.clientX; this.my = ev.clientY;
        if (this.paintMode) {
            if (ev.button !== 0 && !touch) return;
            if (touch) this.touchDown = { x: ev.clientX, y: ev.clientY, moved: 0, body: false };
            const r = this.pointAt(ev.clientX, ev.clientY, true);
            if (touch) { this.touchDown!.body = !!(r && r.body); if (r && r.body) this.startStroke(ev.clientX, ev.clientY); return; }
            if (!r) return;
            if (r.body) this.startStroke(ev.clientX, ev.clientY);
            else this.pickColor(r.hex);
            return;
        }
        if (touch || ev.button !== 0) return;
        if (!this.engine.input.locked && this.engine.input.wantLock) return;   // this click locks the mouse
        this.click();
    }

    private pointerMove(ev: PointerEvent): void {
        if (!this.paintMode || !this.started) return;
        if (ev.target !== this.engine?.canvas && !this.painting) { if (camoHud.getState().tip) this.setTip(null); this.pend = null; return; }
        this.mx = ev.clientX; this.my = ev.clientY;
        if (this.touchDown) this.touchDown.moved += Math.abs(ev.movementX) + Math.abs(ev.movementY);
        if (ev.pointerType === 'touch' && !this.touchDown) return;
        this.pend = { x: ev.clientX, y: ev.clientY };
    }

    private pointerUp(ev: PointerEvent): void {
        const td = this.touchDown; this.touchDown = null;
        if (this.painting) { if (this.pend) this.pointerFrame(); this.painting = false; this.lastP = null; return; }
        if (td && this.paintMode && !td.body && td.moved < 10) {   // a tap on the scenery picks its colour
            const r = this.pointAt(ev.clientX, ev.clientY);
            if (r && !r.body) this.pickColor(r.hex);
        }
    }

    /** a click while walking: seekers tag, hiders copy the colour at the crosshair, watchers switch player */
    private click(): void {
        const E = this.me;
        if (this.spectating || this.peek || !E) { this.specNext(); return; }
        if (E.p.role === 'seeker') this.tryTag();
        else if (!E.p.found) this.pickColor(this.aimSample());
    }

    private specList(): Ent[] { return this.ents.filter((o) => !o.p.gone && !o.p.spect && o !== this.me && (o.p.role === 'seeker' || !o.p.found)); }
    specNext(): void {
        if (!(this.spectating || this.peek || !this.me)) return;
        const list = this.specList(); if (!list.length) return;
        const k = list.findIndex((o) => o.i === this.spec);
        this.spec = list[(k + 1) % list.length]!.i;
        this.engine?.sound.click();
    }

    // ---------- seeking ----------
    tryTag(): void {
        const e = this.me, snd = this.engine?.sound;
        if (!e || e.p.role !== 'seeker' || this.phase !== 'hunt' || this.spectating) return;
        if (this.tagCd > 0) { snd?.click(); return; }
        const o = this.camera.position.clone(), d = this.camera.getWorldDirection(new V());
        const meshes: THREE.Object3D[] = [], who = new Map<THREE.Object3D, Ent>();
        for (const h of this.ents) if (h.p.role === 'hider' && !h.p.found && !h.p.gone && h !== e && h.skin && !h.ch.hidden) { for (const m of h.skin.meshes()) { meshes.push(m); who.set(m, h); } }
        this.ray.set(o, d); this.ray.far = 80;
        const hits = meshes.length ? this.ray.intersectObjects(meshes, false) : [];
        const sc = this.map!.boxes.ray(o, d, 80);
        if (hits.length && (!sc || hits[0]!.distance < sc.t + 0.05)) {
            const h = who.get(hits[0]!.object)!, hp = hits[0]!.point, reach = Math.hypot(hp.x - o.x, hp.z - o.z, (hp.y - o.y) * 0.35);
            if (reach > TAGR + 4) { this.showMsg('', 'Too far away · get closer to tag', 0.9); this.tagCd = FAR_CD; return; }
            this.tagCd = TAG_CD;
            if (this.sim) this.rules.find(h.i, e.i); else this.send({ k: 'tag', h: h.i, by: e.i }, this.simId);
            return;
        }
        if (!sc) return;
        this.tagCd = MISS_CD;
        const p = o.clone().addScaledVector(d, sc.t), n = new V(); n.setComponent(sc.ax, -Math.sign(d.getComponent(sc.ax)) || 1);
        this.missFx(p, n, e.i);
        if (this.sim) this.rules.miss(e.i);
        this.send({ k: 'miss', by: e.i, p: [r2(p.x), r2(p.y), r2(p.z)], n: [n.x, n.y, n.z] });
    }

    private missFx(p: THREE.Vector3, n: THREE.Vector3, by: number): void {
        this.fx.splat(p, n);
        this.engine?.sound.noise(0.18, 0.12, 700, 1);
        if (this.ents[by] === this.me) { this.showMsg('', '##Miss! That\'s just scenery · −10##', 0.9); this.engine?.sound.tone(180, 0.18, 'square', 0.05, 90); }
    }

    resetCharacter(): void {
        const e = this.me; if (!e) return;
        const seekerWait = e.p.role === 'seeker' && (this.phase === 'intro' || this.phase === 'hide');
        const s = seekerWait ? SSP[0]! : HSP[(Math.random() * HSP.length) | 0]!;
        if (this.climber) this.climber.c = null;
        e.ch.place(s[0] * S, 0, s[1] * S);
    }

    // ---------- the network ----------
    private send(d: Json | Uint8Array, to?: string, reliable = true): void {
        if (!this.ctx.mesh || this.watching) return;
        this.ctx.mesh.send(d, { ...(to ? { to } : {}), reliable });
    }

    private sendPhase(): void { if (this.sim) this.send(this.rules.phaseMsg() as unknown as Json); }

    private owns(e: Ent): boolean { return e.ctl === 'me' || (e.ctl === 'bot' && this.sim); }

    private fullCoat(e: Ent): Json { return { k: 'p', r: e.copy.round, i: e.i, v: e.copy.ver, d: encodePaint(e.paint) as unknown as Json }; }

    private netTick(dt: number): void {
        if (!this.online || this.watching) return;
        this.sendT -= dt;
        const now = performance.now();
        if (this.sendT <= 0 && now - this.lastSend > 70) {
            this.sendT = 0.08; this.lastSend = now;
            const list: NetState[] = [];
            for (const e of this.ents) if (this.owns(e) && !e.p.gone) {
                const c = e.ch;
                list.push({ i: e.i, x: c.x, y: c.y, z: c.z, yaw: c.yaw, st: Math.max(0, ANIM.indexOf(c.state as typeof ANIM[number])), pose: poseIndex(e.pose), cl: e.ctl === 'me' && this.climber?.c ? (this.climber.c.m === 'ceil' ? 2 : 1) : 0, body: Math.max(0, BODIES.indexOf(e.body)) });
            }
            if (list.length) this.send(encodeStates(now, list), undefined, false);
        }
        for (const e of this.ents) {
            if (!this.owns(e) || e.p.gone) continue;
            e.psT -= dt;
            if (!e.pdirty || e.psT > 0) continue;
            e.pdirty = false; e.psT = 0.25;
            if (e.p.role !== 'hider' || e.p.found) continue;
            const d = diffPaint(e.sent, e.paint);
            if (!d) continue;
            e.copy.ver++;
            e.sent = e.paint.slice();
            const json = JSON.stringify(d);
            if (json.length > 2600) this.send(this.fullCoat(e));
            else this.send({ k: 'pd', r: e.copy.round, i: e.i, v: e.copy.ver, d: d as unknown as Json });
        }
    }

    private onMessage(from: string, d: Json | Uint8Array): void {
        if (this.disposed || !this.started) return;
        if (d instanceof Uint8Array) {
            const s = decodeStates(d); if (!s) return;
            const now = performance.now();
            for (const st of s.list) {
                const e = this.ents[st.i];
                if (!e || e.ctl !== 'peer' || !e.buf || (e.p.bot ? from !== this.simId : e.e.id !== from)) continue;
                e.buf.push(from, s.t, now, st);
                if (this.sim && !e.p.bot) this.guard.seen(e.i, now, st.x, st.z);
            }
            return;
        }
        if (!d || typeof d !== 'object' || Array.isArray(d)) return;
        const n = this.ents.length, num = (v: Json | undefined): number => typeof v === 'number' && Number.isFinite(v) ? v : NaN;
        const idx = (v: Json | undefined) => { const x = num(v); return Number.isInteger(x) && x >= 0 && x < n ? x : -1; };
        const ownerOf = (e: Ent) => e.p.bot ? this.simId : e.e.id;
        switch (d.k) {
            case 'ph': { if (from !== this.simId) return; const m = readPhaseMsg(d, n); if (m) this.rules.applyPhase(m); return; }
            case 'f': { if (from !== this.simId) return; const h = idx(d.h), by = idx(d.by); if (h >= 0) this.rules.onFound(h, by); return; }
            case 'tag': {   // the seeker's own game saw the hit; the sim only checks it's plausible (positions arrive a little late)
                if (!this.sim) return;
                const S_ = this.ents[idx(d.by)], H = this.ents[idx(d.h)];
                if (!S_ || !H || S_.p.bot || S_.e.id !== from) return;
                // the tag cooldown, and no tagging straight after an impossible move (guard.ts)
                const at = performance.now();
                if (!this.guard.canTag(S_.i, at)) return;
                this.guard.tagged(S_.i, at);
                const sp = S_.buf?.latest ?? S_.ch, hp = H.buf?.latest ?? H.ch;   // where they are now, not where they're drawn
                if (Math.hypot(sp.x - hp.x, sp.z - hp.z) < TAGR + 14 && this.canFind(H.i)) this.rules.find(H.i, S_.i);
                return;
            }
            case 'miss': {
                const S_ = this.ents[idx(d.by)];
                if (!S_ || !Array.isArray(d.p) || !Array.isArray(d.n) || d.p.length !== 3 || d.n.length !== 3) return;
                if (ownerOf(S_) !== from) return;
                const p = new V(num(d.p[0]), num(d.p[1]), num(d.p[2])), nn = new V(num(d.n[0]), num(d.n[1]), num(d.n[2]));
                if (![p.x, p.y, p.z, nn.x, nn.y, nn.z].every(Number.isFinite)) return;
                if (S_.ctl === 'peer') this.missFx(p, nn, S_.i);
                if (this.sim && !S_.p.bot) { this.rules.miss(S_.i); this.guard.missed(S_.i, performance.now()); }
                return;
            }
            case 'p': case 'pd': {
                const e = this.ents[idx(d.i)];
                if (!e || this.owns(e) || ownerOf(e) !== from) return;
                this.gotCoat(e, from, d.k, num(d.r), num(d.v), d.d);
                return;
            }
            case 'pq': { const e = this.ents[idx(d.i)]; if (e && this.owns(e)) this.send(this.fullCoat(e), from); return; }
            case 'hi': {
                for (const e of this.ents) if (this.owns(e) && e.p.role === 'hider' && !e.p.found) this.send(this.fullCoat(e), from);
                if (this.sim) this.send(this.rules.phaseMsg() as unknown as Json, from);
                return;
            }
            case 'snap': {
                if (!this.watching || from !== this.simId) return;
                const m = readPhaseMsg({ ...d, k: 'ph' }, n); if (m) this.rules.applyPhase(m);
                if (Array.isArray(d.coats)) for (const c of d.coats) {
                    if (!Array.isArray(c) || c.length !== 4) continue;
                    const e = this.ents[idx(c[0])]; if (!e) continue;
                    this.gotCoat(e, from, 'p', num(c[1]), num(c[2]), c[3]);
                }
                return;
            }
        }
    }

    private gotCoat(e: Ent, from: string, k: 'p' | 'pd', r: number, v: number, data: Json | undefined): void {
        if (!Number.isInteger(r) || !Number.isInteger(v)) return;
        if (k === 'p') {
            const P = decodePaint(data); if (!P) return;
            if (!takeFull(e.copy, r, v, P)) return;
        } else {
            const res = takeChanges(e.copy, r, v, data);
            if (res === 'gap') { if (!this.watching) this.send({ k: 'pq', i: e.i }, from); return; }
            if (res !== 'ok') return;
        }
        if (e.copy.round === this.rules.round && e.look === 'paint' && e.skin) e.skin.draw(e.paint);
    }

    // ---------- every frame ----------
    update(dt: number, alpha: number): void {
        if (!this.engine || this.disposed) return;
        this.gt += dt;
        const viewer = this.me, iHide = !!viewer && viewer.p.role === 'hider' && !viewer.p.found, showAll = this.phase === 'reveal' || this.phase === 'over';
        const now = performance.now();
        for (const e of this.ents) {
            const ch = e.ch;
            if (e.ctl === 'peer' && e.buf) {
                if (e.buf.sample(now, e.ns)) {
                    const s = e.ns, px = ch.x, pz = ch.z;
                    ch.body.x = s.x; ch.body.y = s.y; ch.body.z = s.z; ch.yaw = s.yaw; ch.snap();
                    const st = ANIM[s.st] ?? 'idle';
                    ch.netState = st; ch.netSpeed = dt > 0 ? Math.min(Math.hypot(ch.x - px, ch.z - pz) / dt, 26) : 0;
                    ch.body.grounded = st !== 'jump' && st !== 'fall';
                    const p = poseAt(s.pose); if (p) e.pose = p;
                    const b = BODIES[s.body]; if (b) e.body = b;
                    e.cl = s.cl;
                }
                ch.animate(dt, this.gt, 1);
            } else ch.animate(dt, this.gt, alpha);
            const rp = ch.av.root.position, hv = dt > 0 ? Math.hypot(rp.x - e.lx, rp.z - e.lz) / dt : 0; e.lx = rp.x; e.lz = rp.z;
            e.spd = lerp(e.spd, Math.min(hv, 40), 0.25);
            if (e.ctl === 'me') { e.pose = this.myPose; e.cl = this.climber?.c ? (this.climber.c.m === 'ceil' ? 2 : 1) : 0; }
            const still = ch.state === 'idle' && ch.grounded !== false;
            const posing = e.p.role === 'hider' && !e.p.found && still && !e.p.gone;
            e.poseW = posing ? Math.min(1, e.poseW + dt * 6) : Math.max(0, e.poseW - dt * 8);
            const av = ch.av, want = this.bodyOfEnt(e);
            if (bodyOf(av) !== want) applyBody(av, want);
            if (e.poseW > 0) applyPose(av, e.pose, e.poseW, needsWall(e.pose) ? wallOff(this.map!.boxes, ch.x, ch.y, ch.z, ch.yaw, av.root.scale.x, e.pose) : 0);
            else { av.body.position.z = 0; av.body.rotation.x = 0; av.legL.rotation.z = 0; av.legR.rotation.z = 0; }
            av.root.rotation.z = e.cl === 2 ? Math.PI : 0;
            if (e.cl && e.spd > 1.5 && e.poseW < 0.5) {   // scrambling along
                e.clPh += dt * 9; const sw = Math.sin(e.clPh);
                av.armL.rotation.x = -2.6 + sw * 0.6; av.armR.rotation.x = -2.6 - sw * 0.6; av.armL.rotation.z = 0.25; av.armR.rotation.z = -0.25;
                av.legL.rotation.x = sw * 0.6; av.legR.rotation.x = -sw * 0.6;
            } else if (e.cl === 1 && e.poseW < 0.5) { av.armL.rotation.x = av.armR.rotation.x = -2.7; av.armL.rotation.z = 0.35; av.armR.rotation.z = -0.35; av.legL.rotation.z = 0.2; av.legR.rotation.z = -0.2; }
            if (e.ctl === 'me') ch.hidden = this.spectating || this.firstPerson();
            else ch.hidden = e.p.gone || e.p.spect || ch.y < -100;
            av.root.visible = !ch.hidden;
            if (ch.tag) ch.tag.visible = e !== viewer && !e.p.gone && (e.p.role === 'seeker' || iHide || showAll || this.watching);
            // hiders who move during the hunt leave little paint puffs behind
            if (e.p.role === 'hider' && !e.p.found && !e.p.gone && this.phase === 'hunt' && e.spd > 3) {
                e.puffT -= dt;
                if (e.puffT <= 0) {
                    e.puffT = 0.16; this.fx.puff(rp.x, rp.y, rp.z, e.paint[PUFF_CELL] ?? '#ffffff');
                    if (viewer && viewer.p.role === 'seeker' && viewer.ch.distanceTo(rp.x, rp.y, rp.z) < 30) this.engine.sound.tone(1400 + Math.random() * 300, 0.04, 'sine', 0.025);
                }
            }
        }
        this.xrayStep();
        this.fx.update(dt, this.gt, (i) => this.ents[i]?.ch.av.root.position ?? null);
        this.pointerFrame();
        this.cameraUpdate(dt);
        this.hideBehindClip();
        this.applyLight();
        this.sky?.follow(this.camera);
        const touch = hudStore.getState().touch;
        this.engine.input.wantLock = !touch && !this.paintMode && this.phase !== 'over' && !this.resultsShown && this.started;
        this.touchButtons(touch);
        this.publish(dt);
    }

    /** the x-ray cheat: a marker over every hider still hidden (rebuilt only when that list changes) */
    private xrayStep(): void {
        const ph = this.phase, on = this.cheat.xray && (ph === 'hide' || ph === 'hunt');
        const list = on ? this.ents.filter((e) => e !== this.me && e.p.role === 'hider' && !e.p.found && !e.p.gone).map((e) => ({ i: e.i, name: e.p.name })) : [];
        const key = list.map((h) => h.i + ':' + h.name).join(',');
        if (key !== this.xrayKey) { this.xrayKey = key; this.fx.setXray(list); }
    }

    /** cheat, alone: swap between hider and seeker in the middle of a round */
    switchRole(): void {
        const e = this.me; if (!e || this.online) return;
        const P = e.p, R = this.rules;
        if (this.paintMode) this.setPaintMode(false);
        this.peek = false; this.spectating = false; P.spect = false;
        if (this.climber) this.climber.c = null;
        if (P.role === 'seeker') { P.role = 'hider'; P.found = false; P.wasHider = false; R.sk = R.sk.filter((i) => i !== e.i); }
        else { P.role = 'seeker'; P.found = false; P.wasHider = false; if (!R.sk.includes(e.i)) R.sk.push(e.i); }
        this.updateLook(e);
        this.resetCharacter();
        this.cy = e.ch.yaw + Math.PI; this.cp = P.role === 'seeker' ? 0.05 : 0.3; this.camSnap = true;
        this.showMsg('', P.role === 'seeker' ? 'You\'re a ##SEEKER## now' : 'You\'re a %%HIDER%% now', 1.6);
    }

    firstPerson(): boolean { const e = this.me; return !!e && e.p.role === 'seeker' && !this.spectating && this.phase !== 'reveal' && !this.paintMode; }

    private cameraUpdate(dt: number): void {
        const inp = this.engine!.input, cam = this.camera, snap = this.camSnap, k = snap ? 1 : 1 - Math.pow(0.000001, dt);
        this.camSnap = false;
        this.clipOff();
        const first = this.firstPerson();
        // looking about
        if (this.paintMode) {
            if (!this.painting) { this.myaw += inp.look.x * (0.006 / 0.0045); this.mp = clamp(this.mp + inp.look.y * (0.005 / 0.0035), -0.6, 1.2); }
            if (inp.zoom) this.md = clamp(this.md * Math.pow(1.12, inp.zoom), 2, 18);
        } else {
            this.cy += inp.look.x;
            this.cp = clamp(this.cp + inp.look.y, first ? -1.45 : -1.2, first ? 1.45 : 1.35);
            if (inp.zoom) this.cd = clamp(this.cd * Math.pow(1.12, inp.zoom), 5, 30);
        }
        const e = this.me;
        const fov = cam.aspect < 1 ? 70 + (1 - cam.aspect) * 40 : 70;
        if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
        if (this.paintMode && e) {
            const t = new V(); e.ch.av.torso.getWorldPosition(t);
            this.camT.lerp(t, k);
            const off = new V(Math.sin(this.myaw) * Math.cos(this.mp), Math.sin(this.mp), Math.cos(this.myaw) * Math.cos(this.mp));
            this.mirD = this.boom(off, this.md, Math.min(this.md, 4), this.mirD, dt, snap || this.mirD <= 0);
            cam.position.copy(this.camT).addScaledVector(off, this.mirD); cam.lookAt(this.camT);
            this.camD = -1;   // the walking camera starts from scratch when the mirror closes
            return;
        }
        this.mirD = -1;
        if (first && e) {
            const r = e.ch.av.root.position;
            cam.position.set(r.x, r.y + 4.7, r.z);
            const dir = new V(-Math.sin(this.cy) * Math.cos(this.cp), -Math.sin(this.cp), -Math.cos(this.cy) * Math.cos(this.cp));
            cam.lookAt(cam.position.clone().add(dir));
            this.camT.set(r.x, r.y + 4.6, r.z);
            this.camD = -1;
            return;
        }
        let tgt: THREE.Vector3 = e ? e.ch.av.root.position : new V(0, 0, 18 * S);
        let th = e ? BODY[this.bodyOfEnt(e)].H : BODY.normal.H;
        const spec = this.spectating || this.peek || !e;
        if (spec) {
            const list = this.specList();
            if (!list.includes(this.ents[this.spec]!)) this.spec = list.length ? list[0]!.i : -1;
            const s = this.ents[this.spec];
            if (s) { tgt = s.ch.av.root.position; th = BODY[this.bodyOfEnt(s)].H; }
        }
        // over the shoulder, but never into the wall beside you
        const hy = tgt.y + th * 0.87, sx = Math.cos(this.cy), sz = -Math.sin(this.cy);
        let sh = spec ? 0 : 2.2;
        if (sh > 0 && this.map) { const h = this.map.boxes.ray({ x: tgt.x, y: hy, z: tgt.z }, { x: sx, y: 0, z: sz }, sh + 0.6); if (h) sh = Math.max(0, h.t - 0.6); }
        this.camT.lerp(new V(tgt.x + sx * sh, hy, tgt.z + sz * sh), k);
        const off = new V(Math.sin(this.cy) * Math.cos(this.cp), Math.sin(this.cp), Math.cos(this.cy) * Math.cos(this.cp));
        this.camD = this.boom(off, this.cd, Math.min(this.cd, 6), this.camD, dt, snap || this.camD <= 0);
        cam.position.copy(this.camT).addScaledVector(off, this.camD); cam.lookAt(this.camT);
    }

    /**
     * How far back along `off` the camera goes from camT this frame (cam.ts): a wall pulls it in only down to minD;
     * closer than that it stays on the far side and the map between it and the wall's face is cut away.
     */
    private boom(off: THREE.Vector3, want: number, minD: number, cur: number, dt: number, snap: boolean): number {
        const hit = this.map ? this.map.boxes.ray(this.camT, off, want + 1) : null;
        const w = boomWant(want, minD, hit, off.y < 0);
        const d = snap ? Math.min(w.want, w.hard) : easeBoom(cur, w, dt);
        if (hit && boomThrough(d, w, hit)) {
            const ax = hit.ax, s = -Math.sign(off.getComponent(ax)) || 1;   // the plane faces back towards the target
            const n = new V(); n.setComponent(ax, s);
            const p = this.camT.clone().addScaledVector(off, hit.t);
            p.setComponent(ax, p.getComponent(ax) - s * 0.02);   // a hair towards the camera, so the face you see stays
            this.clip.setFromNormalAndCoplanarPoint(n, p);
            this.clipOn = true;
        }
        return d;
    }

    /** other people on the cut-away side of a wall aren't drawn (no peeking into the next room) */
    private hideBehindClip(): void {
        if (!this.clipOn) return;
        for (const o of this.ents) {
            if (o === this.me || !o.ch.av.root.visible) continue;
            const p = o.ch.av.root.position;
            if (this.clip.normal.x * p.x + this.clip.normal.y * (p.y + 1) + this.clip.normal.z * p.z + this.clip.constant < 0) o.ch.av.root.visible = false;
        }
    }

    private touchButtons(touch: boolean): void {
        const B = this.buttons, e = this.me, hider = !!e && e.p.role === 'hider' && !e.p.found && !this.watching, ph = this.phase;
        const hiding = hider && ph !== 'over' && ph !== 'reveal' && ph !== 'intro' && ph !== 'pre';
        const show = (k: string, on: boolean) => { const b = B[k]; if (b && b.el.classList.contains('hide') === on) b.show(on); };
        show('paint', touch && hiding && !this.peek);
        show('pick', touch && hiding && !this.peek);
        show('fill', touch && hiding && !this.peek);
        show('undo', touch && hiding && !this.peek && this.undos.size > 0);
        show('pose', touch && hiding && !this.peek && !this.paintMode);
        show('body', touch && hiding && !this.peek && this.canReshape() && !this.paintMode);
        show('peek', touch && hiding && !this.paintMode);
        show('tag', touch && !!e && e.p.role === 'seeker' && ph === 'hunt' && !this.spectating);
        show('next', touch && (this.spectating || this.peek || this.watching));
        this.engine?.input.touch.showBuiltIn('jump', !this.watching && !this.spectating && !this.paintMode);
        B.paint?.el.classList.toggle('lit', this.paintMode);
    }

    // ---------- the HUD ----------
    private showMsg(big: string, small: string, t = 2.5): void { this.msgT = t; camoHud.setState({ msg: { key: ++this.msgKey, big, small } }); }

    private addFeed(text: string): void {
        this.feed.unshift({ id: ++this.feedN, text, until: this.time + 7 });
        if (this.feed.length > 5) this.feed.length = 5;
        camoHud.setState({ feed: this.feed.map(({ id, text: t }) => ({ id, text: t })) });
    }

    private publish(dt: number): void {
        const st = camoHud.getState(), patch: Partial<CamoHud> = {}, e = this.me, R = this.rules, ph = this.phase;
        const seeker = e?.p.role === 'seeker', hider = !!e && !seeker && !e.p.found;
        if (st.msg) { this.msgT -= dt; if (this.msgT <= 0) patch.msg = null; }
        if (this.feed.length && this.feed[this.feed.length - 1]!.until < this.time) { this.feed = this.feed.filter((x) => x.until >= this.time); patch.feed = this.feed.map(({ id, text }) => ({ id, text })); }
        const phN = { pre: 'Get ready', intro: 'Get ready', hide: seeker ? 'Hiders are painting' : 'Paint & hide', hunt: seeker ? 'Find the hiders' : 'Keep still', reveal: 'Round over', over: 'Game over' }[ph];
        const top = { round: `Round ${Math.max(1, R.round + 1)}/${R.rounds}`, time: fmt(R.t), low: ph === 'hunt' && R.t < 15, phase: phN };
        if (st.top.round !== top.round || st.top.time !== top.time || st.top.low !== top.low || st.top.phase !== top.phase) patch.top = top;
        const left = R.hiders().length, watching = this.ents[this.spec]?.p.name ?? '';
        const role: CamoHud['role'] = this.peek ? { cls: 'sp', title: '{{watch}} WATCHING', sub: 'You\'re still hiding · [[Click]] next player · [[V]] back' }
            : this.watching ? { cls: 'sp', title: '{{watch}} WATCHING', sub: `${watching ? watching + ' · ' : ''}[[Click]] next player` }
            : !e ? { cls: 'sp', title: '{{watch}} WATCHING', sub: '' }
            : e.p.spect ? { cls: 'sp', title: '{{watch}} WATCHING', sub: 'You were found · [[Click]] next player' }
            : seeker ? { cls: 'sk', title: '{{watch}} SEEKER', sub: `${left} hider${left === 1 ? '' : 's'} left` }
            : { cls: 'hd', title: '{{paint}} HIDER', sub: `${left} hider${left === 1 ? '' : 's'} still hidden` };
        if (st.role.cls !== role.cls || st.role.title !== role.title || st.role.sub !== role.sub) patch.role = role;
        // the player list
        const showAll = ph === 'reveal' || ph === 'over', iHide = hider && ph !== 'over';
        const rows: ListRow[] = [...this.ents].sort((a, b) => Number(a.p.role === 'seeker') - Number(b.p.role === 'seeker') || b.p.score - a.p.score).map((o) => ({
            i: o.i, thumb: o.thumb, name: o.p.name, score: Math.round(o.p.score), me: o === e, gone: o.p.gone, seeker: o.p.role === 'seeker',
            status: o.p.gone ? 'left' : o.p.role === 'seeker' ? (o.p.wasHider ? '{{watch}} found' : '{{watch}} seeker') : o.p.found || o.p.spect ? '{{check}} found' : (iHide || showAll || o === e || this.watching) ? '{{paint}} hiding' : '{{paint}} ???',
        }));
        if (JSON.stringify(rows) !== JSON.stringify(st.list)) patch.list = rows;
        if (this.showList !== st.showList) patch.showList = this.showList;
        // eyes shut
        const blind = seeker && (ph === 'hide' || ph === 'intro') ? fmt(ph === 'intro' ? this.cfg.hide : R.t) : null;
        if (blind !== st.blind) patch.blind = blind;
        const cross = (this.firstPerson() && ph === 'hunt') || (hider && !this.paintMode && !this.spectating && !this.peek && ph !== 'intro' && ph !== 'over');
        if (cross !== st.cross) patch.cross = cross;
        const crossCd = this.tagCd > 0.7; if (crossCd !== st.crossCd) patch.crossCd = crossCd;
        // the colour under the crosshair (hiders, walking about)
        let aim: string | null = null;
        if (hider && !this.paintMode && ph !== 'over' && !this.peek) { this.aimT -= dt; if (this.aimT <= 0) { this.aimT = 0.1; this.aim = this.aimSample(); } aim = this.aim; }
        if (aim !== st.aim) patch.aim = aim;
        const cd = seeker && this.tagCd > 0.7 ? Math.round(this.tagCd / 2 * 100) : null;
        if (cd !== st.cd) patch.cd = cd;
        // the painting panel
        let paint: PaintPanel | null = null;
        if (hider && ph !== 'intro' && ph !== 'pre' && ph !== 'over') paint = { col: this.col, sw: this.sw, bsize: this.bsize, canUndo: this.undos.size > 0, body: this.myBody, canBody: this.canReshape(), pose: this.myPose, mode: this.paintMode };
        if (JSON.stringify(paint) !== JSON.stringify(st.paint)) patch.paint = paint;
        if (!this.paintMode && st.tip) patch.tip = null;
        // the hints
        const C = this.climber?.c;
        const climb = C ? (C.m === 'ceil' ? '{{ceil}} On the ceiling · [[WASD]] move · [[Space]] drop' : '{{climb}} On the wall · [[W]]/[[S]] up and down · [[A]]/[[D]] along · climb to the top to get on the ceiling · [[Space]] let go') : '';
        const hint = ph === 'over' ? '' : this.peek ? '[[Click]] watch the next player · [[V]] back to hiding' : climb ? climb + (seeker ? '' : ' · [[R]]/[[F]] pose')
            : this.paintMode ? '[[Click]] yourself to paint (no need to drag) · [[G]] tool: brush, side or whole part · [[1]]–[[5]] paint head, torso, arms, legs, all · [[Click]] a wall or [[E]] the wall next to you to copy its colour · [[U]] undo · drag [[Right]] or [[A]]/[[D]] turn the mirror · [[Wheel]] zoom · [[Q]] back to walking'
            : !e || e.p.spect ? '[[Click]] watch the next player · [[Esc]] menu'
            : seeker ? (ph === 'hunt' ? '[[WASD]] move · jump into a wall to climb · [[Mouse]] look · [[Click]] tag a hider (up close) · misses cost 2 s and 10 points · [[Tab]] players' : 'Eyes shut! The hiders are painting themselves…')
            : '[[WASD]] move · jump into a wall to climb it · [[Click]] copy the colour at the crosshair · [[E]] copy the wall next to you · [[1]]–[[5]] paint head, torso, arms, legs, all · [[U]] undo · [[Q]] mirror for details · [[B]] body type · [[R]]/[[F]] pose · [[Z]]/[[X]] turn · [[V]] watch the others';
        if (hint !== st.hint) patch.hint = hint;
        const click = !hudStore.getState().touch && !!this.engine?.input.wantLock && !this.engine.input.locked && !this.paintMode && blind === null;
        if (click !== st.click) patch.click = click;
        if (st.results && st.results.left !== null && Math.ceil(this.resultsLeft) !== st.results.left) patch.results = { ...st.results, left: Math.ceil(this.resultsLeft) };
        if (Object.keys(patch).length) camoHud.setState(patch);
        if (this.paintMode) { const [h, s, v] = hexHsv(this.col); if (s > 0.02) this.hsv[0] = h; this.hsv[1] = s; this.hsv[2] = v; }
    }

    // ---------- the end ----------
    private showResults(): void {
        if (this.resultsShown) return;
        this.resultsShown = true;
        const rows = this.rules.ranked(), meP = this.me?.p ?? null, top = rows[0] ?? null, snd = this.engine?.sound;
        this.resultsLeft = this.online ? RESULTS_FOR : 0;
        const res: Results = {
            title: top && top === meP ? '{{trophy}} YOU WIN!' : 'GAME OVER',
            sub: top ? `${top.name} wins with ${Math.round(top.score)} points` : '',
            rows: rows.map((p, n) => ({ n: n + 1, thumb: this.ents[p.i]?.thumb ?? '', name: p.name, bot: p.bot, finds: p.finds, hidden: fmt(p.hidT), misses: p.misses, score: Math.round(p.score), me: p === meP, gone: p.gone })),
            main: this.watching ? 'Back to town' : this.online ? (this.ctx.isSim() ? 'Back to lobby' : 'Leave') : 'Rematch',
            alt: this.online ? null : 'Back to Town',
            left: this.online ? RESULTS_FOR : null,
        };
        camoHud.setState({ results: res });
        const inp = this.engine?.input;
        if (inp && !this.releaseKeys) { const rel = inp.capture(['Escape', 'Enter']); inp.bind('caMain', ['Enter', 'NumpadEnter']); inp.bind('caAlt', ['Escape']); this.releaseKeys = () => { rel(); inp.unbind('caMain'); inp.unbind('caAlt'); }; }
        if (top && top === meP) snd?.win();
        if (meP && !this.statted) {
            this.statted = true;
            if (top === meP) this.ctx.stats({ wins: 1, w_camo: 1 });
            if (meP.finds > 0) this.ctx.stats({ kills: meP.finds });
        }
    }

    private endMatch(): void {
        if (this.ended) return;
        this.ended = true;
        const top = this.rules.ranked().slice(0, 3).map((p) => p.name);
        this.ctx.end({ top });
    }

    private resultsMain(): void {
        if (!this.resultsShown) return;
        if (this.watching) { this.ctx.leave(); return; }
        if (!this.online) { this.rematch(); return; }
        if (this.ctx.isSim()) this.endMatch(); else this.ctx.leave();
    }

    private resultsAlt(): void {
        if (!this.resultsShown) return;
        if (this.online) this.ctx.leave(); else this.ctx.end();
    }

    /** alone: the same settings again, with new bots */
    private rematch(): void {
        const meE = this.entries.find((x) => x.id === this.ctx.me && !x.bot);
        const players: LobbyPlayer[] = [{ id: this.ctx.me, name: this.ctx.myAvatar.name, pick: { ...(meE?.pick as Record<string, Json> | undefined ?? {}), body: this.myBody }, party: null, av: this.ctx.myAvatar }];
        this.entries = buildRoster({ cfg: this.ctx.cfg, players, seed: (Math.random() * 0x7fffffff) | 0 }).map(readEntry);
        for (const e of this.ents) { e.skin?.dispose(); e.ch.dispose(); }
        this.ents = []; this.me = null;
        this.fx.clearMarks();
        this.releaseKeys?.(); this.releaseKeys = null;
        this.resultsShown = false; this.ended = false; this.statted = false; this.feed = []; this.spec = -1; this.spectating = false; this.peek = false;
        this.makeRules();
        this.makeEnts();
        camoHud.setState({ ...initialHud(), on: true, watching: false });
        this.rules.start();
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        const mins = Math.floor(this.time / 60);
        if (mins > 0 && !this.watching) this.ctx.stats({ mins });
        for (const off of this.offs) off();
        this.offs = [];
        this.cleanup();
        for (const e of this.ents) { e.skin?.dispose(); e.ch.dispose(); }
        this.ents = []; this.me = null;
        this.fx.dispose();
        this.map?.dispose(); this.map = null;
        this.world.dispose();
        this.lib.dispose();
        this.sky?.dispose(); this.sky = null;
        this.sun.shadow.map?.dispose();
        resetCamoHud();
        Object.assign(this.cheat, { xray: false, fast: false, safe: false, freeze: false });
    }
}

const r2 = (v: number) => Math.round(v * 100) / 100;
