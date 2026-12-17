// The town scene: Wobble Town with you and everyone online walking around it.
//
// Seams for the rest of the game:
//   town.addBuilder(fn)        add geometry, seats and interactables to the town (a minigame's spot in town)
//   town.addInteractable(i)    something to press E on
//   town.takeOver(t)           a minigame playing inside the town takes your movement, camera and prompt
//   town.attachNet(net)        other players (remotes.ts) and the cars they drive (vehicles/)
//   town.events                chat lines, system messages and minigame spots for the UI
//   town.freeMe()              out of any car, seat or plane, emote cleared (before a minigame takes you)
//   town.spawnCar(color)       a car of your own in front of you; town.vehicles has the rest
//   town.tv                    Wobble TV at the back of the Bluff Café (tv/)
//   town.trial                 the Festival Dash, an optional footrace round the plaza from its arch (trial/)
//   town.rng                   Wobble RNG: the Lucky Shrine and everyone's auras (rng/)

import { phoneStore } from '../state/phone';
import * as THREE from 'three';
import { CameraRig } from '../engine/camera';
import { InstanceCuller } from '../engine/instcull';
import { Character } from '../engine/character';
import type { TagBadge } from '../engine/sprites';
import { JUMP, SPRINT, STAMINA_REFILL, STAMINA_RUN, STAMINA_WAIT, WALK } from '../engine/constants';
import { activePowers, powersStore } from '../state/powers';
import { Emitter } from '../engine/emitter';
import type { Engine, Scene } from '../engine/engine';
import { Effects } from '../engine/fx';
import type { Input } from '../engine/input';
import { keyLabel } from '../engine/keys';
import { MaterialLib, type MatOpts } from '../engine/materials';
import { seededRng } from '../engine/math';
import { QUALITY, type QualitySpec, type QualityTier } from '../engine/quality';
import { Sky, skyEnvironment } from '../engine/sky';
import { signTex } from '../engine/textures';
import { World } from '../engine/world';
import { clearArrival } from './arrival';
import { islandGround, shoreSpot } from './coast';
import { EMOTES, isEmote, type Emote } from '../engine/avatar/animate';
import { randomAvatar, type AvatarConfig } from '../engine/avatar/items';
import type { NetClient, Off } from '../net/types';
import { settingsStore, type Settings } from '../state/settings';
import { hudStore, setHud, toast } from '../state/hud';
import type { MoveState } from '../../shared/townMove';
import { buildTown, makeTownMaterials, makeTownTextures, type Interactable, type Seat, type TownBuildContext, type TownLayout, type TownMaterials } from './build';
import { DayNight } from './daynight';
import { PLAZA } from './layout';
import { Footwork, turnAssist } from './move';
import { Remotes, type LocalState, type RemoteHost } from './remotes';
import { CAR_COLORS, Vehicles } from './vehicles';
import { WobbleTv } from './tv';
import { FestivalTrial } from './trial/trial';
import { RngTown } from './rng/rngtown';
import { TownAudio } from './audio/soundscape';
import { deviceMix } from '../engine/audio-mix';

export type { Interactable, Seat, TownBuildContext };
export { CAR_COLORS };

const EMOTE_KEYS = EMOTES.map((_, i) => 'emote' + (i + 1));
/** how long the third hop's twirl takes (s); shorter than the hop, so it always finishes in the air */
const TWIRL_S = 0.45;

/** what's on the prompt right now (the closest thing you can use) */
export interface Prompt { text: string; obj: string; act: () => void; x: number; y: number; z: number }

/**
 * A minigame playing inside the town (the café card table, a court): while it holds the takeover it moves you
 * (step), places the camera (camera), shows its own prompt and can hide you. Leave any of them out to keep the
 * town's own behaviour for that part.
 */
export interface TownTakeover {
    /** replaces your walking each fixed step */
    step?(dt: number, input: Input): void;
    /** replaces the town camera each frame */
    camera?(dt: number, alpha: number, camera: THREE.PerspectiveCamera): void;
    /** the prompt to show instead of the town's (null = none) */
    prompt?(): Prompt | null;
    hideMe?: boolean;
    /** keep the mouse locked */
    wantLock?: boolean;
}

export interface TownEvents {
    /** a chat line to show in the log: I said something in town */
    chat: (msg: { name: string; user: string; text: string; me: boolean }) => void;
    /** a grey system line ("X beat the obby!") */
    system: (text: string) => void;
    /** one of the town's minigame spots was used (the arcade cabinets, the kart arch) */
    gameSpot: (id: string) => void;
}

export interface TownOptions {
    /** your look (default: a random one) */
    avatar?: AvatarConfig;
    /** the town's minigame spots call this (default: logs) */
    onGameSpot?: (id: string) => void;
    /** the town is built from this seed, so it's the same for everyone */
    seed?: number;
}

export class TownScene implements Scene {
    readonly scene = new THREE.Scene();
    readonly camera = new THREE.PerspectiveCamera(70, 1, 0.1, 2000);
    readonly world = new World();
    readonly rig = new CameraRig();
    readonly events = new Emitter<TownEvents>();
    readonly seats: Seat[] = [];
    readonly interactables: Interactable[] = [];
    readonly remotes: Remotes;
    /** cars, passengers and the plane */
    readonly vehicles: Vehicles;
    /** Wobble TV at the Jelly Bar */
    readonly tv: WobbleTv;
    /** the Festival Dash: its arch, its guidance and the run you're on */
    readonly trial: FestivalTrial;
    readonly rng: RngTown;
    readonly lib = new MaterialLib();
    /** the player */
    me!: Character;
    day!: DayNight;
    layout!: TownLayout;
    M!: TownMaterials;
    engine: Engine | null = null;
    /** what you can use right now */
    prompt: Prompt | null = null;
    /** sprint stamina 0..1 */
    stamina = 1;
    sprinting = false;
    /** an admin stopped the clock (for everyone, or just for themselves) */
    clockFrozen = false;
    /** the town's sounds: the soundscape round you, your footsteps by surface, the sound of using things (audio/) */
    readonly audio = new TownAudio(() => this.engine?.sound ?? null, { lowEnd: deviceMix().lowEnd });
    /**
     * Turns the town's environment sounds down, 0..1 (1 = as set). The town keeps running behind menus: a screen
     * that wants it quieter (the pause screen) can set this; the title backdrop and a minigame in town hush it anyway.
     */
    ambienceDuck = 1;

    private built = false;
    private boxes: THREE.LineSegments | null = null;
    private ray = new THREE.Raycaster();
    /** the town's big instanced props, drawn only where you can see them */
    readonly culler = new InstanceCuller();
    private builders: ((c: TownBuildContext) => void)[] = [];
    private ctx!: TownBuildContext;
    private sky: Sky;
    private sun: THREE.DirectionalLight;
    private hemi: THREE.HemisphereLight;
    private fog: THREE.Fog;
    private fx: Effects;
    private signMats: THREE.MeshStandardMaterial[] = [];
    titleBackdrop = false;
    private takeover: TownTakeover | null = null;
    private checkpoint = 'spawn';
    private wonObby = false;
    private stamWait = 0;
    private offs: (() => void)[] = [];
    private opts: TownOptions;
    private tmpWish = { x: 0, z: 0 };
    private feet = new THREE.Vector3();
    private focusV = new THREE.Vector3();
    private proj = new THREE.Vector3();
    private clockShown = '';
    private seatPrompts = new Map<Seat, Prompt>();
    private itPrompts = new WeakMap<Interactable, Prompt>();
    private lastEmote: Emote | null = null;
    // ---------- how walking feels (see move.ts Footwork) ----------
    private foot = new Footwork();
    private turnOut = { x: 0, z: 0 };
    /** walked on foot in the last fixed step (follow mode swings the camera only then), and the stick's forward */
    private walked = false;
    private fwd = 0;
    /** squash and stretch: + flattens (a landing), - stretches (a take-off). A bouncy spring, run in the fixed step */
    private sq = 0;
    private sqV = 0;
    private sqPrev = 0;
    /** the third hop's twirl: seconds into it (>= TWIRL_S = none) */
    private twirlT = 9;
    /** the feet height the camera rides from while you hop (the last ground you stood on) */
    private camRef = 0;
    private earDir = new THREE.Vector3();
    private ear = { x: 0, y: 0, z: 0, rx: 1, rz: 0, dayK: 1, dawn: 0 };

    constructor(opts: TownOptions = {}) {
        this.opts = opts;
        this.fog = new THREE.Fog('#cfe8fb', 180, 700);
        this.scene.fog = this.fog;
        this.sky = new Sky(this.scene);
        this.hemi = new THREE.HemisphereLight('#e3f2ff', '#6b7a5a', 0.85);
        this.scene.add(this.hemi);
        this.sun = new THREE.DirectionalLight('#fff3dc', 2.4);
        this.sun.castShadow = true;
        Object.assign(this.sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 1, far: 400 });
        this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.05;
        this.scene.add(this.sun); this.scene.add(this.sun.target);
        this.fx = new Effects(this.scene);
        const rh: RemoteHost = { root: this.scene, world: this.world, seats: this.seats, local: () => this.localState() };
        this.remotes = new Remotes(rh);
        this.vehicles = new Vehicles({
            root: this.scene, world: this.world, rig: this.rig, remotes: this.remotes,
            me: () => this.me, engine: () => this.engine,
            dayK: () => this.day?.dayK ?? 1,
            confetti: (x, y, z) => this.fx.confetti(x, y, z),
        });
        rh.vehicles = this.vehicles.remoteHook;
        this.builders.push((c) => this.vehicles.buildTown(c));
        this.tv = new WobbleTv(this);
        this.builders.push((c) => this.tv.buildTown(c));
        this.trial = new FestivalTrial({
            me: () => this.me, rig: this.rig, camera: this.camera, engine: () => this.engine,
            place: (x, y, z, yaw) => { this.moveMe(x, y, z, yaw); this.rig.yaw = yaw; this.me.yaw = this.me.prevYaw = this.rig.facing; this.rig.snap(); this.foot.reset(); this.stamina = 1; },
            confetti: (x, y, z, n) => this.fx.confetti(x, y, z, n),
            inVehicle: () => this.vehicles.active,
            takenOver: () => !!this.takeover,
            addInteractable: (i) => this.addInteractable(i),
        });
        this.builders.push((c) => this.trial.buildTown(c));
        this.rng = new RngTown({ root: this.scene, camera: this.camera, me: () => this.me, remotes: this.remotes, engine: () => this.engine, rig: this.rig, busy: () => !!this.takeover });
        this.builders.push((c) => this.rng.buildTown(c));
    }

    // ---------- seams ----------
    /** add to the town: runs when the town is built (or at once, if it already is) */
    addBuilder(fn: (c: TownBuildContext) => void): void {
        if (!this.built) { this.builders.push(fn); return; }
        fn(this.ctx);
        this.world.flush(this.scene);
    }

    /** something to press E on; returns a function that removes it */
    addInteractable(i: Interactable): () => void {
        this.interactables.push(i);
        return () => { const k = this.interactables.indexOf(i); if (k >= 0) this.interactables.splice(k, 1); };
    }

    /** let a minigame drive your character and camera inside the town; call the returned function to give it back */
    takeOver(t: TownTakeover): () => void {
        this.trial.cancel('minigame');
        this.freeMe();
        this.takeover = t;
        return () => { if (this.takeover === t) { this.takeover = null; this.rig.snap(); } };
    }

    attachNet(net: NetClient): Off {
        const a = this.remotes.attach(net), b = this.vehicles.attach(net), c = this.rng.attach(net);
        return () => { c(); b(); a(); };
    }

    /** out of any car or plane, off any seat, emote cleared: call before a minigame takes you out of the town */
    freeMe(): void {
        if (!this.built) return;
        this.vehicles.freeMe();
        if (this.me.seat) this.me.standUp();
        this.me.emote = null;
    }

    /** spawn a car of your own in front of you (one of CAR_COLORS, or any '#rrggbb'; model: a Wobble Kart car's id, else
     *  the town car); everyone online sees it */
    spawnCar(color?: string, model: string | null = null): boolean { return !!(this.built && !this.takeover && this.vehicles.spawnCar(color, model)); }

    /** climb into the plane at the airfield (as if you'd pressed E by it) */
    boardPlane(): void { if (this.built && !this.takeover) this.vehicles.boardPlane(); }

    // ---------- the Scene ----------
    enter(engine: Engine): void {
        this.engine = engine;
        if (!this.built) this.build();
        const inp = engine.input;
        // admin fly: Space climbs, Q or C sinks
        this.offs.push(inp.pushBindings({ flyDown: ['KeyQ', 'KeyC'] }));
        this.offs.push(inp.onPress('shiftLock', () => {
            if (!settingsStore.getState().shiftLock || this.takeover || this.vehicles.myCar) return;
            this.setShiftLock(!this.rig.shiftLock);
        }));
        this.onSettings(settingsStore.getState());
        this.rig.snap();
    }

    exit(): void {
        // a minigame scene takes over: leave whatever vehicle I'm in
        if (this.built) this.vehicles.leaveScene();
        this.trial.release();
        this.audio.stop();
        for (const off of this.offs) off();
        this.offs = [];
        setHud({ prompt: null });
        if (this.engine) this.engine.input.wantLock = false;
        this.engine = null;
    }

    /** brighter by day, dimmer at night */
    exposure(): number { return this.day?.exposure ?? 1; }

    onSettings(s: Settings): void {
        this.rig.mode = s.camMode;
        if (!s.shiftLock && this.rig.shiftLock) this.setShiftLock(false);
    }

    onQuality(_q: QualityTier, spec: QualitySpec): void {
        const sz = spec.shadowSize;
        if (this.sun.shadow.mapSize.x !== sz) { this.sun.shadow.mapSize.set(sz, sz); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; }
        // no streaks of self-shadow (acne) on walls the sun grazes: push the lookup out by about a shadow-map texel
        this.sun.shadow.normalBias = Math.max(0.05, 140 / sz * 0.9);
        // a soft edge about a tenth of a stud wide, whatever the map's size, so what's left of the texel stairs blends away
        this.sun.shadow.radius = Math.max(1, 0.1 / (140 / sz));
        if (this.day) { this.day.fogNear = spec.fogNear; this.day.fogFar = spec.fogFar; }
        this.vehicles.onQuality(spec);
    }

    resetCharacter(): void {
        this.trial.cancel('reset');
        this.vehicles.freeMe(true);
        if (this.me.seat) this.me.standUp();
        this.me.die();
    }

    bloom(): readonly [number, number] { return this.day.bloom(); }

    private build(): void {
        const rng = seededRng(this.opts.seed ?? 20251110);
        const tex = makeTownTextures(rng);
        for (const t of Object.values(tex)) this.lib.own(t);
        this.M = makeTownMaterials(this.lib, tex);
        const lib = this.lib;
        this.ctx = {
            world: this.world, root: this.scene, lib, M: this.M, tex, rng,
            cmat: (c: string, o?: MatOpts) => lib.get(c, o),
            signTex,
            addSign: (x, y, z, w, h, t, rotY = 0) => {
                lib.own(t);
                const m = lib.own(new THREE.MeshStandardMaterial({ map: t, roughness: 0.6, emissive: '#ffffff', emissiveMap: t, emissiveIntensity: 0.15 }));
                this.signMats.push(m);
                const mesh = new THREE.Mesh(this.signGeo(w, h), m);
                mesh.position.set(x, y, z); mesh.rotation.y = rotY;
                mesh.matrixAutoUpdate = false; mesh.updateMatrix();
                // the back: a turned copy, so a sign on a post reads the right way round from behind too
                // (a plain double-sided sign would show its lettering mirrored)
                const back = new THREE.Mesh(mesh.geometry, m);
                back.rotation.y = Math.PI; back.matrixAutoUpdate = false; back.updateMatrix();
                mesh.add(back);
                this.scene.add(mesh);
                return mesh;
            },
            addSeat: (x, y, z, yaw, label = 'Bench') => { const s: Seat = { x, y, z, yaw, label, by: null }; this.seats.push(s); return s; },
            addInteractable: (i) => this.addInteractable(i),
            cull: (im, far) => this.culler.add(im, far),
            uncull: (im) => this.culler.remove(im),
            addMesh: (m) => { this.scene.add(m); if (!(m as unknown as THREE.InstancedMesh).isInstancedMesh && m.matrixAutoUpdate) { m.updateMatrix(); } return m; },
        };
        this.layout = buildTown(this.ctx, (id) => this.gameSpot(id));
        for (const b of this.builders) b(this.ctx);
        this.builders = [];
        this.world.flush(this.scene);
        // static meshes never move: skip their matrix updates
        for (const o of this.scene.children) if (o instanceof THREE.Mesh && o !== this.sky.mesh) { o.updateMatrix(); o.matrixAutoUpdate = false; }
        // soft all-round light for shiny things to reflect
        if (this.engine) this.scene.environment = this.lib.own(skyEnvironment(this.engine.renderer));
        this.day = new DayNight({ sky: this.sky, fog: this.fog, sun: this.sun, hemi: this.hemi, windows: this.M.window, lamps: this.M.lamp, signs: this.signMats, scene: this.scene });
        const spec = QUALITY[this.engine?.quality ?? 'high'];
        this.day.fogNear = spec.fogNear; this.day.fogFar = spec.fogFar;
        // you
        this.me = new Character({
            parent: this.scene, world: this.world, avatar: this.opts.avatar ?? randomAvatar('Wobbler'),
            hooks: {
                jump: (ch) => this.audio.jump(ch.x, ch.y, ch.z),
                land: (ch, speed) => this.audio.land(ch.x, ch.y, ch.z, speed),
                step: (ch) => this.audio.step(ch.x, ch.y, ch.z, this.sprinting),
                die: () => this.engine?.sound.die(),
                respawn: (ch) => { this.engine?.sound.spawn(); this.faceSpawn(ch); this.rig.snap(); this.foot.reset(); this.remotes.resend(); },
                touch: (_ch, s) => this.touched(s),
            },
            spawn: (_ch, out) => {
                const cp = this.layout.checkpoints[this.checkpoint];
                if (cp) out.copy(cp);
                else out.set(this.layout.spawn.x + (Math.random() - 0.5) * 6, this.layout.spawn.y, this.layout.spawn.z + (Math.random() - 0.5) * 6);
            },
        });
        this.rig.soft = true;
        this.me.respawn();
        this.me.ff = 0;
        this.vehicles.build();
        this.built = true;
        this.day.apply(this.me.focus(this.focusV));
    }

    /**
     * Where you look when you come back. On the spawn pad: at the fountain, the plaza's landmark (the camera looks
     * along (-sin yaw, -cos yaw), so yaw = atan2(dx, dz) from the fountain to you), with the camera behind your back.
     * At an obby checkpoint: up the course, which climbs toward -z.
     */
    private faceSpawn(ch: Character): void {
        const rig = this.rig;
        if (this.checkpoint.startsWith('obby')) rig.yaw = 0;
        else { rig.yaw = Math.atan2(ch.x - PLAZA.x, ch.z - PLAZA.z); rig.pitch = 0.35; }
        ch.yaw = ch.prevYaw = rig.facing;
    }

    private signGeos = new Map<string, THREE.PlaneGeometry>();
    private signGeo(w: number, h: number): THREE.PlaneGeometry {
        const k = w + 'x' + h;
        let g = this.signGeos.get(k);
        if (!g) { g = this.lib.own(new THREE.PlaneGeometry(w, h)); this.signGeos.set(k, g); }
        return g;
    }

    private gameSpot(id: string): void {
        this.events.emit('gameSpot', id);
        if (this.opts.onGameSpot) this.opts.onGameSpot(id);
        else console.log('[town] minigame spot:', id);
    }

    /** landed on a box: checkpoints and the obby finish */
    private touched(s: { checkpoint?: string; finish?: boolean }): void {
        const sound = this.engine?.sound;
        if (s.checkpoint && this.checkpoint !== s.checkpoint) {
            this.checkpoint = s.checkpoint;
            if (s.checkpoint !== 'spawn') { toast('Checkpoint!'); sound?.spawn(); }
        }
        if (s.finish && !this.wonObby) {
            this.wonObby = true;
            toast('You beat the obby!'); sound?.win();
            this.events.emit('system', `${this.me.name} beat the obby!`);
            this.fx.confetti(this.me.x, this.me.y, this.me.z);
            setTimeout(() => { this.wonObby = false; }, 8000);
        }
    }

    // ---------- people ----------
    /** say something in town: a bubble over your head, the chat log, the server */
    say(text: string): void {
        text = text.trim();
        if (!text) return;
        const m = text.match(/^\/e\s+(\w+)/i);
        if (m) {
            const e = m[1]!.toLowerCase();
            if (isEmote(e)) this.playEmote(e);
            else this.events.emit('system', 'Emotes: ' + EMOTES.map((x) => '/e ' + x).join(', '));
            return;
        }
        if (text === '/help' || text === '/?') { this.events.emit('system', 'Commands: /e wave · /e dance · /e cheer · /e point · /e laugh'); return; }
        this.me.say(text);
        this.events.emit('chat', { name: this.me.name, user: this.me.cfg.user, text, me: true });
        this.engine?.sound.pop();
        const net = this.remotes.attached;
        if (net && net.status === 'on') net.chat(text.slice(0, 200));
    }

    playEmote(e: Emote): void {
        if (this.me.dead || this.me.seat || this.vehicles.active) return;
        this.me.emote = e;
        const net = this.remotes.attached;
        if (net && net.status === 'on') net.emote(e);
    }

    /** a new look for you */
    setAvatar(cfg: AvatarConfig): void { this.me.setAvatar(cfg); }

    /** move you somewhere at once (a race you're in is called off) */
    teleport(x: number, y: number, z: number, yaw?: number): void {
        this.trial.cancel('teleport');
        this.moveMe(x, y, z, yaw);
    }

    private moveMe(x: number, y: number, z: number, yaw?: number): void {
        this.vehicles.freeMe(true);
        if (this.me.seat) this.me.standUp();
        this.me.place(x, y, z, yaw);
        this.rig.snap();
        this.remotes.resend();
    }

    setShiftLock(on: boolean): void {
        this.rig.shiftLock = on;
        setHud({ shiftLock: on });
        toast(on ? 'Shift Lock on' : 'Shift Lock off', 900);
    }

    private local: LocalState = { x: 0, y: 0, z: 0, yaw: 0, st: 'idle' };
    private localState(): LocalState | null {
        if (!this.built) return null;
        const me = this.me, o = this.local;
        if (!me.dead && this.vehicles.localState(o)) return o;
        o.x = me.x; o.y = me.y; o.z = me.z; o.yaw = me.yaw; o.st = me.dead ? 'dead' : me.state as MoveState; o.held = me.held;
        o.veh = -1; o.seat = 0; o.spd = 0; o.pitch = 0; o.roll = 0;
        return o;
    }

    // ---------- the fixed step ----------
    fixedUpdate(dt: number): void {
        const eng = this.engine;
        if (!eng || !this.built) return;
        const input = eng.input, me = this.me, s = settingsStore.getState();
        this.day.advance(dt, s.dayCycle && !this.clockFrozen);
        me.beginStep();
        const mv = input.readMove();
        // held (hold to keep hopping), or tapped since the last step (a tap shorter than a frame still counts)
        const jump = input.held('jump') || input.pressed('jump');
        // admin powers (only while nothing else drives you), and what an admin set for everyone
        const P = activePowers(), ps = powersStore.getState(), mine = !this.takeover;
        const b = me.body;
        b.fly = mine && P.fly; b.noclip = mine && P.noclip;
        b.gravMul = mine ? P.grav * ps.event.grav : 1; b.jumpMul = mine ? P.jump * ps.event.jump : 1;
        me.god = mine && P.god; me.flying = b.fly;
        this.walked = false;
        const ax = me.x, az = me.z;
        if (this.takeover?.step) { this.takeover.step(dt, input); this.foot.reset(); }
        else if (me.dead) { me.stepDead(dt); this.foot.reset(); }
        else if (this.vehicles.stepMe(dt, input, mv)) { this.foot.reset(); /* driving, riding along or flying */ }
        else if (me.seat) { if (!ps.frozen && (jump || mv.x || mv.y)) me.standUp(); this.foot.reset(); }
        else {
            const ground = islandGround(ax, az);
            this.world.groundY = ground;
            if (ps.frozen || this.trial.holding) { me.walk(dt, 0, 0, false); this.foot.reset(); }
            else this.stepFoot(dt, input, mv);
            this.world.groundY = 0;
            if (ground === null && me.y <= -6 && !b.fly && !b.noclip && !me.dead) {
                const shore = shoreSpot(me.x, me.z);
                const safe = clearArrival(this.world, shore.x, 0.5, shore.z) ?? this.layout.spawn;
                this.teleport(safe.x, safe.y, safe.z, shore.yaw);
                this.foot.reset();
            }
        }
        this.stepSquash(dt);
        // the Festival Dash: the gates you crossed in this step, and its R / X keys
        this.trial.fixed(dt, ax, az);
        if (!this.takeover) {
            this.trial.input(input);
            if (input.pressed('use') && this.prompt) this.usePrompt();
            for (let i = 0; i < EMOTES.length; i++) if (input.pressed(EMOTE_KEYS[i]!)) this.playEmote(EMOTES[i]!);
        }
        if (me.emote !== this.lastEmote) this.lastEmote = me.emote;
        // cars: mine drives, the rest roll on and settle; they push people out of the way
        this.vehicles.fixedUpdate(dt);
        const lava = this.M.lava.map;
        if (lava) { lava.offset.x += dt * 0.02; lava.offset.y += dt * 0.012; }
    }

    /**
     * One step on foot. Jumps go through Footwork: a tap just before landing or just after running off a ledge
     * still jumps, and taps in rhythm with your landings build the skip chain (each hop higher and farther, the
     * third one twirls). Turning round gets extra grip on dry ground; starts and stops keep their weight.
     */
    private stepFoot(dt: number, input: Input, mv: { x: number; y: number }): void {
        const eng = this.engine!, me = this.me, b = me.body, P = activePowers(), ps = powersStore.getState();
        const wish = this.rig.wish(mv.x, mv.y, this.tmpWish);
        const up = b.fly ? (input.held('jump') ? 1 : 0) - (input.held('flyDown') ? 1 : 0) : 0;
        const fw = this.foot.decide({ dt, pressed: input.pressed('jump'), held: input.held('jump'), grounded: b.grounded, rising: b.jumped, vy: b.vy, speed: me.speed, fly: b.fly });
        if (!fw.jump && P.airJump && !b.fly && !me.grounded && input.pressed('jump')) { b.vy = JUMP * b.jumpMul; b.jumped = true; this.audio.jump(me.x, me.y, me.z, false); }
        if (b.grounded && !b.fly && b.grip >= 0.99) { const v = turnAssist(b.vx, b.vz, wish.x, wish.z, dt, this.turnOut); b.vx = v.x; b.vz = v.z; }
        const spd = this.sprintSpeed(dt, input, wish.x * wish.x + wish.z * wish.z) * P.speed * ps.event.speed * (b.fly ? 1.5 : 1) * fw.airMul;
        const jumpMul = b.jumpMul, vy0 = b.vy;
        if (fw.jump) { b.jumpMul *= fw.vyMul; if (fw.coyote) b.grounded = true; }
        me.walk(dt, wish.x, wish.z, fw.jump, spd, up);
        b.jumpMul = jumpMul;
        const l = this.foot.after(b.ev.jumped, b.grounded, Math.max(b.ev.landed, -vy0));
        if (l.took) {
            this.sqV -= 2.2 + 1.2 * (l.took - 1);
            // a chained hop rings higher than the plain jump under it, so the rhythm can be heard
            if (l.took > 1) eng.sound.tone(l.took === 2 ? 400 : 520, l.took === 2 ? 0.12 : 0.18, 'sine', 0.035, l.took === 2 ? 800 : 1300);
            if (l.took === 3) { this.twirlT = 0; this.fx.confetti(me.x, me.y - 5.5, me.z, 12); }
            this.trial.hop(l.took);
        }
        if (l.landed && l.impact > 0) { this.sqV += 2 + 7 * l.impact; this.rig.land(l.impact); }
        if (this.rig.shiftLock || this.rig.first) me.yaw = this.rig.facing;
        else me.faceMove(dt, wish.x, wish.z);
        this.walked = true; this.fwd = mv.y;
    }

    /** the squash spring: about 4.5 wobbles a second, half damped (a fixed step, so it's the same at any frame rate) */
    private stepSquash(dt: number): void {
        this.sqPrev = this.sq;
        const k = 800, c = 26;
        this.sqV += (-k * this.sq - c * this.sqV) * dt;
        this.sq = Math.max(-0.22, Math.min(0.28, this.sq + this.sqV * dt));
    }

    /** hold Shift (or the run button) to sprint: stamina lasts about 5 s and refills */
    private sprintSpeed(dt: number, input: Input, wishLen2: number): number {
        const want = input.held('sprint') && wishLen2 > 0.05;
        const endless = activePowers().stamina;
        if (endless) this.stamina = 1;
        const run = want && this.stamina > 0.02;
        if (run && !endless) { this.stamina = Math.max(0, this.stamina - dt / STAMINA_RUN); this.stamWait = STAMINA_WAIT; }
        else if (this.stamWait > 0) this.stamWait -= dt;
        else this.stamina = Math.min(1, this.stamina + dt / STAMINA_REFILL);
        this.sprinting = run;
        return run ? WALK * SPRINT : WALK;
    }

    // ---------- every frame ----------
    update(dt: number, alpha: number): void {
        const eng = this.engine;
        if (!eng || !this.built) return;
        const t = eng.time, me = this.me, input = eng.input;
        const now = performance.now();
        // vehicles first: the cars others drive are placed before the people in them
        this.vehicles.planeMouse(input);
        this.vehicles.frame(now, dt, alpha);
        this.remotes.update(now, dt, t, this.titleBackdrop);
        // on my own feet in the town (not in a car, on a seat, in pieces or in a minigame): the walking feel applies
        const foot = !this.takeover && !this.vehicles.active && !me.seat && !me.dead;
        me.hidden = this.titleBackdrop || (!this.vehicles.active && (this.rig.first || !!this.takeover?.hideMe || (foot && this.rig.tooClose)));
        // the phone in my hand while it's out (others see it through my movement frames)
        me.held = phoneStore.getState().out && !this.takeover && !this.vehicles.active ? 1 : 0;
        me.animate(dt, t, alpha);
        if (me.tag) me.tag.visible = !!this.takeover;
        // admin size (only drawn on this screen), with the squash and stretch of hops and landings on top
        const size = this.takeover || this.vehicles.active ? 1 : activePowers().size;
        const sq = foot ? this.sqPrev + (this.sq - this.sqPrev) * alpha : 0;
        const sc = me.av.root.scale, sy = size * (1 - sq), sxz = size * (1 + sq * 0.5);
        if (sc.x !== sxz || sc.y !== sy) sc.set(sxz, sy, sxz);
        this.vehicles.afterMe();
        if (!foot) { this.twirlT = TWIRL_S; this.camRef = me.av.root.position.y; }
        // camera
        if (this.takeover?.camera) this.takeover.camera(dt, alpha, this.camera);
        else if (this.vehicles.camera(dt, this.camera, input, this.focusV)) { /* the car or plane camera */ }
        else {
            // follow mode swings in behind the drawn yaw every frame (smooth at any refresh rate)
            if (this.walked && foot) this.rig.follow(dt, me.av.root.rotation.y, me.speed, this.fwd);
            this.rig.applyInput(input);
            this.feet.copy(me.av.root.position);
            if (!(me.dead && me.debrisFocus(this.focusV))) me.focus(this.focusV, 4.6 * size);
            // the camera rides only half of a hop (at most 3.5 studs short), so a skip chain doesn't bounce the view;
            // zoomed in close it rides more of it (so the hop stays in frame), and falling below where you took off
            // it follows all the way
            if (foot && !me.body.fly && !me.grounded) {
                const rise = this.feet.y - this.camRef, k = 0.5 * Math.max(0, Math.min(1, (this.rig.dist - 4) / 8));
                if (rise > 0) this.focusV.y -= Math.min(3.5, rise * k);
            } else this.camRef = this.feet.y;
            this.rig.update(dt, this.camera, this.feet, this.focusV, this.world);
        }
        if (foot) {
            // shift lock and first person: face where the camera looks as it turns this frame, not at the last fixed
            // step (a fast mouse on a 144 Hz screen would otherwise make the body judder against the view)
            const r = me.av.root.rotation;
            if (this.walked && (this.rig.shiftLock || this.rig.first)) r.y = this.rig.facing;
            // the third hop's twirl: one turn, quick then settling (a function of time, so the same at any frame rate)
            if (this.twirlT < TWIRL_S) {
                this.twirlT += dt;
                const u = Math.min(1, this.twirlT / TWIRL_S);
                r.y += Math.PI * 2 * (1 - Math.pow(1 - u, 3));
            }
        }
        input.wantLock = this.takeover ? !!this.takeover.wantLock : this.vehicles.active ? this.vehicles.wantLock && !input.touch.visible : this.rig.wantsLock;
        // sky, sun, glow
        this.day.apply(this.feet.copy(me.av.root.position));
        this.sky.follow(this.camera);
        this.culler.update(this.camera, this.feet, dt);
        this.fx.update(dt);
        this.trial.frame(dt);
        this.rng.frame(t, dt);
        // the TV runs only while it's near and on screen
        this.tv.frame(dt);
        this.hear(dt);
        // the prompt
        this.prompt = this.takeover?.prompt ? this.takeover.prompt() : this.takeover ? null : this.findPrompt();
        input.touch.showBuiltIn('use', !!this.prompt && !this.vehicles.active);
        let shown = false;
        if (this.prompt) {
            const p = this.proj.set(this.prompt.x, this.prompt.y, this.prompt.z).project(this.camera);
            if (p.z < 1) {
                shown = true;
                const x = Math.round((p.x + 1) / 2 * eng.width), y = Math.round((1 - p.y) / 2 * eng.height), key = input.touch.visible ? '' : keyLabel(input.keysOf('use')[0] ?? '');
                const h = hudStore.getState().prompt;
                if (!h || h.x !== x || h.y !== y || h.text !== this.prompt.text || h.obj !== this.prompt.obj || h.key !== key) hudStore.setState({ prompt: { text: this.prompt.text, obj: this.prompt.obj, x, y, key } });
            }
        }
        if (!shown && hudStore.getState().prompt) hudStore.setState({ prompt: null });
        // the clock and the stamina bar
        const time = this.day.time;
        if (time !== this.clockShown) { this.clockShown = time; setHud({ clock: { time, day: this.day.day } }); }
        const st = Math.round(this.stamina * 100) / 100;
        if (st !== hudStore.getState().stamina) hudStore.setState({ stamina: st });
    }

    /** the soundscape follows your feet and turns with the camera; it's hushed behind the title and under a minigame */
    private hear(dt: number): void {
        const e = this.ear, f = this.feet, d = this.camera.getWorldDirection(this.earDir);
        const l = Math.hypot(d.x, d.z);
        e.x = f.x; e.y = f.y; e.z = f.z;
        // the camera's right on the ground: forward (fx, fz) turned a quarter clockwise seen from above
        if (l > 1e-4) { e.rx = -d.z / l; e.rz = d.x / l; }
        e.dayK = this.day.dayK; e.dawn = this.day.clockMin < 720 ? this.day.goldK : 0;
        // behind the title screen the town is silent (only the music plays there), so its beds stop altogether
        const hush = (this.titleBackdrop ? 0 : 1) * (this.takeover ? 0.5 : 1) * Math.max(0, Math.min(1, this.ambienceDuck));
        this.audio.frame(dt, e, hush);
    }

    /** the closest thing you can use: a minigame spot, a free seat */
    private findPrompt(): Prompt | null {
        const me = this.me;
        if (this.vehicles.active) return me.dead ? null : this.vehicles.prompt();
        if (me.dead) return null;
        if (me.seat) return this.tv.seatPrompt(me.seat);
        let best: Prompt | null = null, bd = 1e9;
        const car = this.vehicles.nearPrompt(me, bd);
        if (car) { best = car.p; bd = car.d; }
        for (const it of this.interactables) {
            if (it.enabled && !it.enabled()) continue;
            const d = me.distanceTo(it.x, it.y, it.z);
            if (d < it.r && d < bd) {
                bd = d;
                let p = this.itPrompts.get(it);
                if (!p) { p = { text: it.text, obj: it.obj, act: it.act, x: it.x, y: it.y + (it.h ?? 4), z: it.z }; this.itPrompts.set(it, p); }
                best = p;
            }
        }
        for (const s of this.seats) {
            if (s.by) continue;
            const d = me.distanceTo(s.x, s.y, s.z);
            if (d < 5 && d < bd) {
                bd = d;
                let p = this.seatPrompts.get(s);
                if (!p) { p = { text: 'Sit', obj: s.label, act: () => { me.sit(s); }, x: s.x, y: s.y + 2.5, z: s.z }; this.seatPrompts.set(s, p); }
                best = p;
            }
        }
        return best;
    }

    // ---------- admin powers ----------
    /** confetti at a spot (an admin's fireworks) */
    celebrate(x: number, y: number, z: number): void {
        this.fx.confetti(x, y, z);
        this.engine?.sound.win();
    }

    // ---------- supporters ----------
    /**
     * fireworks going up from a spot: `bursts` shells in `cols`, spread round it and a moment apart. Each whistles up
     * and pops, quieter the further away it is.
     */
    fireworks(x: number, y: number, z: number, cols: readonly string[], bursts = 1, scale = 1): void {
        if (!this.built) return;
        const snd = this.engine?.sound;
        const near = Math.max(0, 1 - this.me.distanceTo(x, y, z) / 260);
        for (let i = 0; i < bursts; i++) {
            const a = Math.random() * Math.PI * 2, r = i ? 4 + Math.random() * 8 : 0, delay = i * 0.35;
            const c = i % 2 ? [...cols].reverse() : cols;
            this.fx.firework(x + Math.sin(a) * r, y + 1, z + Math.cos(a) * r, {
                cols: c, height: 14 + Math.random() * 5 + (i ? 3 : 0), scale: scale * (i ? 0.85 + Math.random() * 0.3 : 1), delay,
                onBurst: () => { if (snd && near > 0.02) { snd.noise(0.5, 0.22 * near, 300, 0.6); snd.tone(1400, 0.25, 'triangle', 0.035 * near, 700); } },
            });
            if (snd && near > 0.02) snd.tone(500, 0.8, 'sine', 0.03 * near, 1500, delay);
        }
    }

    /** where I'm standing (for fireworks at my feet) */
    myPos(): { x: number; y: number; z: number } | null {
        return this.built && !this.me.dead ? { x: this.me.x, y: this.me.y, z: this.me.z } : null;
    }

    /** where my fireworks go up: a little way ahead of where the camera looks, so the burst is in my own view
     *  (straight overhead it would be above the top of the screen) */
    launchSpot(ahead = 20): { x: number; y: number; z: number } | null {
        const p = this.myPos();
        if (!p) return null;
        const yaw = this.rig.yaw;   // the rig's forward is (-sin yaw, -cos yaw)
        return { x: p.x - Math.sin(yaw) * ahead, y: p.y, z: p.z - Math.cos(yaw) * ahead };
    }

    /** my own name tag's supporter badge and name colour (undefined = none) */
    setMyTag(badge: TagBadge | undefined, color = '#ffffff'): void {
        if (!this.me) return;
        this.me.setTag(this.me.name, color, badge);
    }

    /** set the clock (minutes since midnight) */
    setClock(min: number): void {
        if (!this.built || !Number.isFinite(min)) return;
        this.day.clockMin = ((min % 1440) + 1440) % 1440;
        this.day.apply(this.feet.copy(this.me.av.root.position));
    }

    /** an admin threw you into the air */
    launch(power = 1): void {
        if (!this.built || this.me.dead) return;
        this.vehicles.freeMe(true);
        if (this.me.seat) this.me.standUp();
        this.trial.assist();
        const b = this.me.body, a = Math.random() * Math.PI * 2;
        b.vy = 140 * power; b.vx = Math.sin(a) * 30 * power; b.vz = Math.cos(a) * 30 * power;
        b.grounded = false; b.jumped = true;
        this.audio.jump(b.x, b.y, b.z, false);
    }

    /** the point in the world under a spot on the screen (-1..1 both ways, like three.js NDC), or null */
    pickPoint(nx: number, ny: number): THREE.Vector3 | null {
        if (!this.built) return null;
        this.ray.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
        this.ray.far = 1500;
        const meRoot = this.me.av.root;
        const hits = this.ray.intersectObjects(this.scene.children, true);
        for (const h of hits) {
            let o: THREE.Object3D | null = h.object, skip = false;
            if ((o as THREE.Sprite).isSprite || o === this.sky.mesh || !o.visible) continue;
            while (o) { if (o === meRoot) { skip = true; break; } o = o.parent; }
            if (!skip) return h.point.clone();
        }
        // nothing in the way: the ground
        const r = this.ray.ray;
        if (r.direction.y < -0.01) { const k = -r.origin.y / r.direction.y; return r.origin.clone().addScaledVector(r.direction, k); }
        return null;
    }

    /** jump to where that spot on the screen points (see pickPoint) */
    teleportToScreen(nx: number, ny: number): boolean {
        const p = this.pickPoint(nx, ny);
        if (!p) return false;
        this.teleport(p.x, p.y + 0.2, p.z);
        this.fx.confetti(p.x, p.y, p.z);
        return true;
    }

    /** draw every collision box (red: kills, green: checkpoints) */
    showBoxes(on: boolean): void {
        if (!this.built) return;
        if (!on) {
            if (this.boxes) { this.scene.remove(this.boxes); this.boxes.geometry.dispose(); (this.boxes.material as THREE.Material).dispose(); this.boxes = null; }
            return;
        }
        if (this.boxes) return;
        const pos: number[] = [], col: number[] = [];
        const E = [[0, 1], [1, 3], [3, 2], [2, 0], [4, 5], [5, 7], [7, 6], [6, 4], [0, 4], [1, 5], [2, 6], [3, 7]] as const;
        for (const s of this.world.solids) {
            const c = s.kill ? [1, 0.2, 0.2] : s.checkpoint || s.finish ? [0.2, 1, 0.3] : s.cam === false ? [0.4, 0.6, 1] : [0, 0.9, 1];
            const P = [[s.x0, s.y0, s.z0], [s.x1, s.y0, s.z0], [s.x0, s.y0, s.z1], [s.x1, s.y0, s.z1], [s.x0, s.y1, s.z0], [s.x1, s.y1, s.z0], [s.x0, s.y1, s.z1], [s.x1, s.y1, s.z1]];
            for (const [a, b] of E) { pos.push(...P[a]!, ...P[b]!); col.push(...c, ...c); }
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        this.boxes = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true, opacity: 0.75, fog: false }));
        this.boxes.renderOrder = 999;
        this.boxes.frustumCulled = false;
        this.scene.add(this.boxes);
    }

    /** use the current prompt (the HUD calls this when it's tapped) */
    usePrompt(): void {
        const p = this.prompt;
        if (!p) return;
        p.act();
        this.audio.use(p.text, p.obj);
    }

    dispose(): void {
        this.showBoxes(false);
        this.exit();
        this.remotes.detach();
        this.vehicles.dispose();
        this.tv.dispose();
        this.trial.dispose();
        this.rng.dispose();
        this.audio.stop();
        this.me?.dispose();
        this.fx.dispose();
        this.sky.dispose();
        this.world.dispose();
        this.lib.dispose();
        this.sun.shadow.map?.dispose();
        this.events.clear();
    }
}
