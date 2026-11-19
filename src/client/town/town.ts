// The town scene: Wobble Town with you, the bots and everyone online walking around it.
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

import * as THREE from 'three';
import { CameraRig } from '../engine/camera';
import { Character } from '../engine/character';
import { SPRINT, STAMINA_REFILL, STAMINA_RUN, STAMINA_WAIT, WALK } from '../engine/constants';
import { Emitter } from '../engine/emitter';
import type { Engine, Scene } from '../engine/engine';
import { Effects } from '../engine/fx';
import type { Input } from '../engine/input';
import { MaterialLib, type MatOpts } from '../engine/materials';
import { seededRng } from '../engine/math';
import { QUALITY, type QualitySpec, type QualityTier } from '../engine/quality';
import { Sky } from '../engine/sky';
import { signTex } from '../engine/textures';
import { World } from '../engine/world';
import { EMOTES, isEmote, type Emote } from '../engine/avatar/animate';
import { randomAvatar, type AvatarConfig } from '../engine/avatar/items';
import type { NetClient, Off } from '../net/types';
import { settingsStore, type Settings } from '../state/settings';
import { hudStore, setHud, toast } from '../state/hud';
import type { MoveState } from '../../shared/townMove';
import { BOT_NAMES, Bot, buildBotNodes, type BotNode } from './bots';
import { buildTown, makeTownMaterials, makeTownTextures, type Interactable, type Seat, type TownBuildContext, type TownLayout, type TownMaterials } from './build';
import { DayNight } from './daynight';
import { Remotes, type LocalState, type RemoteHost } from './remotes';
import { CAR_COLORS, Vehicles } from './vehicles';
import { WobbleTv } from './tv';

export type { Interactable, Seat, TownBuildContext };
export { CAR_COLORS };

const EMOTE_KEYS = EMOTES.map((_, i) => 'emote' + (i + 1));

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
    /** a chat line to show in the log: someone (a bot, me) said something in town */
    chat: (msg: { name: string; user: string; text: string; bot: boolean; me: boolean }) => void;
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
    readonly bots: Bot[] = [];
    readonly remotes: Remotes;
    /** cars, passengers and the plane */
    readonly vehicles: Vehicles;
    /** Wobble TV at the Jelly Bar */
    readonly tv: WobbleTv;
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

    private built = false;
    private builders: ((c: TownBuildContext) => void)[] = [];
    private ctx!: TownBuildContext;
    private sky: Sky;
    private sun: THREE.DirectionalLight;
    private hemi: THREE.HemisphereLight;
    private fog: THREE.Fog;
    private fx: Effects;
    private signMats: THREE.MeshStandardMaterial[] = [];
    private nodes: BotNode[] = [];
    private takeover: TownTakeover | null = null;
    private botTarget = 9;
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
            me: () => this.me, engine: () => this.engine, bots: () => this.bots,
            dayK: () => this.day?.dayK ?? 1,
            confetti: (x, y, z) => this.fx.confetti(x, y, z),
        });
        rh.vehicles = this.vehicles.remoteHook;
        this.builders.push((c) => this.vehicles.buildTown(c));
        this.tv = new WobbleTv(this);
        this.builders.push((c) => this.tv.buildTown(c));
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
        this.freeMe();
        this.takeover = t;
        return () => { if (this.takeover === t) { this.takeover = null; this.rig.snap(); } };
    }

    attachNet(net: NetClient): Off {
        const a = this.remotes.attach(net), b = this.vehicles.attach(net);
        return () => { b(); a(); };
    }

    /** out of any car or plane, off any seat, emote cleared: call before a minigame takes you out of the town */
    freeMe(): void {
        if (!this.built) return;
        this.vehicles.freeMe();
        if (this.me.seat) this.me.standUp();
        this.me.emote = null;
    }

    /** spawn a car of your own in front of you (one of CAR_COLORS, or any '#rrggbb'); everyone online sees it */
    spawnCar(color?: string): boolean { return !!(this.built && !this.takeover && this.vehicles.spawnCar(color)); }

    /** climb into the plane at the airfield (as if you'd pressed E by it) */
    boardPlane(): void { if (this.built && !this.takeover) this.vehicles.boardPlane(); }

    // ---------- the Scene ----------
    enter(engine: Engine): void {
        this.engine = engine;
        if (!this.built) this.build();
        const inp = engine.input;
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
        if (this.day) { this.day.fogNear = spec.fogNear; this.day.fogFar = spec.fogFar; }
        this.setBotCount(spec.bots);
        this.vehicles.onQuality(spec);
    }

    resetCharacter(): void {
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
                this.scene.add(mesh);
                return mesh;
            },
            addSeat: (x, y, z, yaw, label = 'Bench') => { const s: Seat = { x, y, z, yaw, label, by: null }; this.seats.push(s); return s; },
            addInteractable: (i) => this.addInteractable(i),
            addMesh: (m) => { this.scene.add(m); if (!(m as unknown as THREE.InstancedMesh).isInstancedMesh && m.matrixAutoUpdate) { m.updateMatrix(); } return m; },
        };
        this.layout = buildTown(this.ctx, (id) => this.gameSpot(id));
        for (const b of this.builders) b(this.ctx);
        this.builders = [];
        this.world.flush(this.scene);
        // static meshes never move: skip their matrix updates
        for (const o of this.scene.children) if (o instanceof THREE.Mesh && o !== this.sky.mesh) { o.updateMatrix(); o.matrixAutoUpdate = false; }
        this.day = new DayNight({ sky: this.sky, fog: this.fog, sun: this.sun, hemi: this.hemi, windows: this.M.window, lamps: this.M.lamp, signs: this.signMats });
        const spec = QUALITY[this.engine?.quality ?? 'high'];
        this.day.fogNear = spec.fogNear; this.day.fogFar = spec.fogFar;
        this.nodes = buildBotNodes();
        // you
        this.me = new Character({
            parent: this.scene, world: this.world, avatar: this.opts.avatar ?? randomAvatar('Wobbler'),
            hooks: {
                jump: () => this.engine?.sound.jump(),
                land: () => this.engine?.sound.land(),
                step: () => this.engine?.sound.step(),
                die: () => this.engine?.sound.die(),
                respawn: () => { this.engine?.sound.spawn(); this.rig.yaw = Math.PI; this.rig.snap(); this.remotes.resend(); },
                touch: (_ch, s) => this.touched(s),
            },
            spawn: (_ch, out) => {
                const cp = this.layout.checkpoints[this.checkpoint];
                if (cp) out.copy(cp);
                else out.set(this.layout.spawn.x + (Math.random() - 0.5) * 6, this.layout.spawn.y, this.layout.spawn.z + (Math.random() - 0.5) * 6);
            },
        });
        this.me.respawn();
        this.me.ff = 0;
        this.vehicles.build();
        this.built = true;
        this.setBotCount(this.botTarget);
        this.day.apply(this.me.focus(this.focusV));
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
    /** how many bots walk the town (the quality tier sets it) */
    setBotCount(n: number): void {
        this.botTarget = n;
        if (!this.built) return;
        while (this.bots.length > n) { const b = this.bots.pop()!; b.ch.dispose(); }
        const used = new Set(this.bots.map((b) => b.user));
        const free = BOT_NAMES.filter(([, u]) => !used.has(u)).sort(() => Math.random() - 0.5);
        while (this.bots.length < n && free.length) {
            const [disp, user] = free.pop()!;
            const ch = new Character({ parent: this.scene, world: this.world, avatar: randomAvatar(disp) });
            const bot = new Bot(ch, user, {
                nodes: this.nodes, seats: this.seats,
                chat: (b, text) => this.events.emit('chat', { name: b.ch.name, user: b.user, text, bot: true, me: false }),
                botChat: () => settingsStore.getState().botChat,
            });
            bot.placeRandom();
            this.bots.push(bot);
        }
    }

    /** say something in town: a bubble over your head, the chat log, the server; bots nearby may answer */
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
        this.events.emit('chat', { name: this.me.name, user: this.me.cfg.user, text, bot: false, me: true });
        this.engine?.sound.pop();
        const net = this.remotes.attached;
        if (net && net.status === 'on') net.chat(text.slice(0, 200));
        // someone might answer
        if (!settingsStore.getState().botChat) return;
        const near = this.bots.filter((b) => b.ch.distanceTo(this.me.x, this.me.y, this.me.z) < 60);
        if (near.length && Math.random() < 0.6) {
            const b = near[(Math.random() * near.length) | 0]!, reply = Bot.reply(text);
            setTimeout(() => { if (!settingsStore.getState().botChat || !this.bots.includes(b)) return; b.ch.say(reply); this.events.emit('chat', { name: b.ch.name, user: b.user, text: reply, bot: true, me: false }); }, 900 + Math.random() * 1800);
        }
    }

    playEmote(e: Emote): void {
        if (this.me.dead || this.me.seat || this.vehicles.active) return;
        this.me.emote = e;
        const net = this.remotes.attached;
        if (net && net.status === 'on') net.emote(e);
    }

    /** a new look for you */
    setAvatar(cfg: AvatarConfig): void { this.me.setAvatar(cfg); }

    /** move you somewhere at once */
    teleport(x: number, y: number, z: number, yaw?: number): void {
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
        o.x = me.x; o.y = me.y; o.z = me.z; o.yaw = me.yaw; o.st = me.dead ? 'dead' : me.state as MoveState;
        o.veh = -1; o.seat = 0; o.spd = 0; o.pitch = 0; o.roll = 0;
        return o;
    }

    // ---------- the fixed step ----------
    fixedUpdate(dt: number): void {
        const eng = this.engine;
        if (!eng || !this.built) return;
        const input = eng.input, me = this.me, s = settingsStore.getState();
        this.day.advance(dt, s.dayCycle);
        me.beginStep();
        const mv = input.readMove();
        // held (hold to keep hopping), or tapped since the last step (a tap shorter than a frame still counts)
        const jump = input.held('jump') || input.pressed('jump');
        if (this.takeover?.step) this.takeover.step(dt, input);
        else if (me.dead) me.stepDead(dt);
        else if (this.vehicles.stepMe(dt, input, mv)) { /* driving, riding along or flying */ }
        else if (me.seat) { if (jump || mv.x || mv.y) me.standUp(); }
        else {
            const wish = this.rig.wish(mv.x, mv.y, this.tmpWish);
            me.walk(dt, wish.x, wish.z, jump, this.sprintSpeed(dt, input, wish.x * wish.x + wish.z * wish.z));
            if (this.rig.shiftLock || this.rig.first) me.yaw = this.rig.facing;
            else me.faceMove(dt, wish.x, wish.z);
            this.rig.follow(dt, me.yaw, me.speed, mv.y);
        }
        if (!this.takeover) {
            if (input.pressed('use') && this.prompt) { this.prompt.act(); eng.sound.click(); }
            for (let i = 0; i < EMOTES.length; i++) if (input.pressed(EMOTE_KEYS[i]!)) this.playEmote(EMOTES[i]!);
        }
        if (me.emote !== this.lastEmote) this.lastEmote = me.emote;
        // cars: mine drives, the rest roll on and settle; they push people out of the way
        this.vehicles.fixedUpdate(dt);
        // bots
        const others = this.remotes.visible;
        for (const b of this.bots) {
            const ch = b.ch;
            ch.beginStep();
            if (ch.dead) { ch.stepDead(dt); continue; }
            b.think(dt);
            ch.walk(dt, b.wishX, b.wishZ, b.jump);
            ch.faceMove(dt, b.wishX, b.wishZ, 10);
            // don't stand inside each other
            this.pushApart(ch, me);
            for (const o of this.bots) if (o !== b) this.pushApart(ch, o.ch);
            for (const o of others) this.pushApart(ch, o);
            if (ch.y < -50) ch.respawn();
        }
        const lava = this.M.lava.map;
        if (lava) { lava.offset.x += dt * 0.02; lava.offset.y += dt * 0.012; }
    }

    private pushApart(ch: Character, o: Character): void {
        if (o.dead || o.seat || ch.seat || (o === this.me && this.vehicles.active)) return;
        const dx = ch.x - o.x, dz = ch.z - o.z, d = Math.hypot(dx, dz);
        if (d < 2.2 && d > 0.001 && Math.abs(ch.y - o.y) < 4) { ch.body.x += dx / d * (2.2 - d) * 0.5; ch.body.z += dz / d * (2.2 - d) * 0.5; }
    }

    /** hold Shift (or the run button) to sprint: stamina lasts about 5 s and refills */
    private sprintSpeed(dt: number, input: Input, wishLen2: number): number {
        const want = input.held('sprint') && wishLen2 > 0.05;
        const run = want && this.stamina > 0.02;
        if (run) { this.stamina = Math.max(0, this.stamina - dt / STAMINA_RUN); this.stamWait = STAMINA_WAIT; }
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
        this.remotes.update(now, dt, t);
        me.hidden = !this.vehicles.active && (this.rig.first || !!this.takeover?.hideMe);
        me.animate(dt, t, alpha);
        this.vehicles.afterMe();
        for (const b of this.bots) b.ch.animate(dt, t, alpha);
        // camera
        if (this.takeover?.camera) this.takeover.camera(dt, alpha, this.camera);
        else if (this.vehicles.camera(dt, this.camera, input, this.focusV)) { /* the car or plane camera */ }
        else {
            this.rig.applyInput(input);
            this.feet.copy(me.av.root.position);
            if (!(me.dead && me.debrisFocus(this.focusV))) me.focus(this.focusV);
            this.rig.update(dt, this.camera, this.feet, this.focusV, this.world);
        }
        input.wantLock = this.takeover ? !!this.takeover.wantLock : this.vehicles.active ? this.vehicles.wantLock && !input.touch.visible : this.rig.wantsLock;
        // sky, sun, glow
        this.day.apply(this.feet.copy(me.av.root.position));
        this.sky.follow(this.camera);
        this.fx.update(dt);
        // the TV runs only while it's near and on screen
        this.tv.frame(dt);
        // the prompt
        this.prompt = this.takeover?.prompt ? this.takeover.prompt() : this.takeover ? null : this.findPrompt();
        input.touch.showBuiltIn('use', !!this.prompt && !this.vehicles.active);
        let shown = false;
        if (this.prompt) {
            const p = this.proj.set(this.prompt.x, this.prompt.y, this.prompt.z).project(this.camera);
            if (p.z < 1) {
                shown = true;
                const x = Math.round((p.x + 1) / 2 * eng.width), y = Math.round((1 - p.y) / 2 * eng.height), key = input.touch.visible ? '' : 'E';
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

    /** use the current prompt (the HUD calls this when it's tapped) */
    usePrompt(): void { if (this.prompt) { this.prompt.act(); this.engine?.sound.click(); } }

    dispose(): void {
        this.exit();
        this.remotes.detach();
        this.vehicles.dispose();
        this.tv.dispose();
        for (const b of this.bots) b.ch.dispose();
        this.bots.length = 0;
        this.me?.dispose();
        this.fx.dispose();
        this.sky.dispose();
        this.world.dispose();
        this.lib.dispose();
        this.sun.shadow.map?.dispose();
        this.events.clear();
    }
}
