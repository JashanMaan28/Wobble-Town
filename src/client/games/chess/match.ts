// Wobble Chess's match: CAG's Main.cs (and App.cs's glue to the main page) on three.js. Turns clicks into rules
// commands and plays the rules' events back as visuals; it never changes the game state itself.
//
// Alone: CAG's main page first (vs CPU or hotseat, the realm and medals), then a match; R = a new board, M = back
// to the main page. Vs CPU the human is White and the CPU deploys Black in secret at the start.
// Online: White and Black are the roster's two players (or a person and the CPU, which the sim runs). Each deploys
// on their own screen in secret; Ready sends the army to everyone, and once both are known every client builds the
// same match from the `opening` command. Moves are commands sent reliably, in order, numbered; anyone (watchers
// too) can rebuild the match from the armies and the numbered commands.

import * as THREE from 'three';
import type { Engine, Scene } from '../../engine';
import type { QualitySpec, QualityTier } from '../../engine/quality';
import type { Json } from '../../../shared/protocol';
import type { Cheat, MatchContext } from '../types';
import { toast } from '../../state/hud';
import {
    MatchPhase, MatchResult, MatchState, PlayerProfile, Side, Tiers, Coord, Deploy, Move,
    applyCommand, armyEntries, cpuPlanArmy, defaultLibrary, defaultMedalRules, moveCommand, deployCommand, openingCommand, parseCommand, replay, startMatch,
    type ArmyEntryJson, type CpuRequest, type CpuResponse, type MatchCommand, type MatchEvent, type MatchSetupJson,
    type MedalRules, type Piece, type PieceDefinition, type PieceLibrary, type AnyMatchEvent, SeededRandom,
} from './core';
import { Animations, instance, loadModel, releaseModel } from './view/assets';
import { Attacks, PACE } from './view/attacks';
import { CameraRig } from './view/camera';
import { buildFoliage, foliageTime } from './view/foliage';
import { Hand, type HandPose } from './view/hand';
import { Look } from './view/look';
import { highlight, loadRunes, marker, markerMaterial, obstacle, perk as perkModel, piece as pieceModel, piecePath, PIECE_IDS, perkId, setStone, topOf, type MarkerKind, type PerkName } from './view/pieces';
import { realmById, realmModels, type RealmStyle } from './view/realms';
import { buildRealm, type RealmRuntime } from './view/realmView';
import { center, toCoord, toWorld, type BoardShape } from './view/space';
import { Tweens } from './view/tween';
import { Vfx } from './view/vfx';
import { useLightSpecular } from './home/specular';
import { sideOf } from './roster';
import { chessActions, chessStore, chessUi, initialHud, type PaletteTier, type PieceCard } from './store';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';

const MIN_CPU_TURN = 0.6;    // so CPU moves never snap in instantly
const PICK_RADIUS = 0.38;    // a piece's clickable column: just inside its plinth
const EDGE_BUFFER = 0.6;     // a click this far past the board's edge still counts as the edge tile
const RESULT_SECONDS = 12;   // online: the result stays up this long before everyone goes back to the lobby
const BACK_RANK = ['rook', 'knight', 'bishop', 'queen', 'king', 'bishop', 'knight', 'rook'];
const UP = new THREE.Vector3(0, 1, 0);

type Mode = 'cpu' | 'hotseat' | 'online';
type Control = 'local' | 'remote' | 'cpu' | 'none';

/** what goes over the mesh */
type Msg =
    | { t: 'army'; side: Side; deploys: ArmyEntryJson[] }
    | { t: 'cmd'; n: number; cmd: MatchCommand }
    | { t: 'snap'; white: ArmyEntryJson[] | null; black: ArmyEntryJson[] | null; cmds: MatchCommand[] };

const newSeed = () => Math.floor(Math.random() * 1_000_000); // short enough to read out and share

interface HomeLike {
    load(): Promise<void>;
    update(dt: number): void;
    render(r: THREE.WebGLRenderer, w: number, h: number): void;
    dispose(): void;
}

export class ChessGame implements Scene {
    // ---------- engine Scene ----------
    readonly scene = new THREE.Scene();
    readonly camera = new THREE.PerspectiveCamera(); // the engine wants one; the board draws with the rig's ortho camera
    private engine: Engine | null = null;

    // ---------- rules ----------
    private readonly lib: PieceLibrary = defaultLibrary();
    private readonly rules: MedalRules = defaultMedalRules();
    private state: MatchState;
    private setup: MatchSetupJson;
    private commands: MatchCommand[] = [];
    private realm: RealmStyle = realmById('meadow');
    private seed = newSeed();

    // ---------- mode ----------
    private mode: Mode;
    private mySide: Side | null = null;
    private sideIds: Record<Side, string> = { White: '', Black: '' };
    private botSide: Side | null = null;
    private deployer: Side = Side.White;
    private profile: PlayerProfile;
    private medalsShown = 0;
    private allRealmsOpen = false;
    /** admin power: the CPU plays a random legal move instead of thinking */
    private cheatDumb = false;

    // online
    private armies: Record<Side, ArmyEntryJson[] | null> = { White: null, Black: null };
    private base = 0;                          // commands before this index are the opening (not numbered)
    private inbox = new Map<number, MatchCommand>();
    private overAt: number | null = null;      // when the result showed (online), to go back to the lobby
    private forfeit: MatchResult | null = null; // the other player left
    private statsSent = false;
    private startedAt = performance.now();
    private ended = false;

    // ---------- view ----------
    private look = new Look();
    private rig = new CameraRig();
    private anims = new Animations();
    private tw = new Tweens();
    private attacks: Attacks;
    private board: THREE.Group | null = null;
    private markers = new THREE.Group();
    private vfx: Vfx | null = null;
    private runtime: RealmRuntime | null = null;
    private hand: Hand;
    private oppHand: Hand;
    private gltf = new Map<string, GLTF>();
    /** Godot's per-light specular (0.5, the rim light 0): each lit material's variant, made once */
    private specs = new Map<THREE.Material, THREE.Material>();
    private views = new Map<number, THREE.Object3D>();
    private sides = new Map<number, Side>();
    private perkViews = new Map<number, THREE.Object3D>();
    private gen = 0;
    private time = 0;
    private quality: QualityTier = 'high';
    private spec: QualitySpec | null = null;
    private home: HomeLike | null = null;
    private homeStep: ((road: MedalRules['road'], medals: number, picked: string, allOpen?: boolean) => number) | null = null;
    private screen: 'loading' | 'home' | 'match' = 'loading';

    // ---------- interaction (Main.cs fields) ----------
    private deployPick: string | null = null;
    private selected: Piece | null = null;
    private targets = new Set<number>();
    private busy = false;
    private cpuThinking = false;
    private oppActing = false;
    private ponder = 0;
    private handoff: string | null = null;
    private promotion: Move[] | null = null;
    private mouse = new THREE.Vector2();        // CSS pixels in the canvas
    private ndc = new THREE.Vector2();
    private mouseSeen = false;
    private overCanvas = false;
    private grabPress: THREE.Vector2 | null = null;
    private rotating: { id: number; x: number } | null = null;
    private touches = new Map<number, { x: number; y: number }>();
    private gesture: { x: number; d: number } | null = null;
    private wheel = 0;
    private worker: Worker | null = null;
    private cpuReq = 0;
    private cpuWaits = new Map<number, (r: CpuResponse) => void>();
    private offs: (() => void)[] = [];
    private freeEsc: (() => void) | null = null;
    private touchShown = false;

    constructor(private ctx: MatchContext) {
        this.mode = ctx.mesh ? 'online' : 'cpu';
        this.profile = this.loadProfile();
        this.medalsShown = this.profile.medals;
        if (this.mode === 'online') {
            for (const e of ctx.roster) {
                const s = sideOf(e);
                if (!s) continue;
                this.sideIds[s] = e.id;
                if (e.bot) this.botSide = s;
                if (e.id === ctx.me && !ctx.watching) this.mySide = s;
            }
            this.seed = Math.abs(ctx.seed | 0) % 1_000_000;
            this.realm = realmById(String(ctx.cfg.realm ?? 'meadow'));
        }
        this.setup = this.setupFor(this.seed, this.realm);
        this.state = startMatch({ setup: this.setup }, this.lib);
        this.attacks = new Attacks(this.tw, () => this.vfx, this.scene);
        this.hand = new Hand(false, 30, this.anims);
        this.oppHand = new Hand(true, 9, this.anims);
        this.scene.add(this.rig.rig, this.hand.root, this.oppHand.root);
        ctx.mesh?.on('message', (from, data) => this.onMessage(from, data as Json));
    }

    // ================= lifecycle =================

    enter(engine: Engine): void {
        if (this.engine) return;
        this.engine = engine;
        this.quality = engine.quality;
        this.spec = engine.spec;
        const c = engine.canvas;
        const on = <K extends keyof HTMLElementEventMap>(el: HTMLElement | Window, k: K, f: (e: HTMLElementEventMap[K]) => void, o?: AddEventListenerOptions) => {
            el.addEventListener(k, f as EventListener, o);
            this.offs.push(() => el.removeEventListener(k, f as EventListener, o));
        };
        on(c, 'pointerdown', (e) => this.pointerDown(e));
        on(window, 'pointermove', (e) => this.pointerMove(e));
        on(window, 'pointerup', (e) => this.pointerUp(e));
        on(window, 'pointercancel', (e) => { this.touches.delete(e.pointerId); if (this.touches.size < 2) this.gesture = null; if (this.rotating?.id === e.pointerId) this.rotating = null; });
        on(c, 'wheel', (e) => this.onWheel(e), { passive: false });
        on(c, 'contextmenu', (e) => e.preventDefault());
        on(window, 'keydown', (e) => this.keyDown(e));
        this.touchShown = engine.input.touch.visible;
        if (this.touchShown) engine.input.touch.show(false);
        engine.input.wantLock = false;
        chessActions.pick = (id) => this.grabFromPalette(id);
        chessActions.ready = () => this.onReadyPressed();
        chessActions.standardArmy = () => this.onStandardArmyPressed();
        chessActions.handoff = () => { this.handoff = null; this.refreshHud(); };
        chessActions.promote = (id) => this.choosePromotion(id);
        chessActions.newBoard = () => this.key('KeyR');
        chessActions.mainPage = () => this.key('KeyM');
    }

    exit(): void { /* only one scene: kept until dispose */ }

    start(): void {
        this.startedAt = performance.now();
        void this.boot();
    }

    private async boot(): Promise<void> {
        await Promise.all([this.hand.load(), this.oppHand.load(), loadRunes(), ...PIECE_IDS.map(async (id) => {
            const g = await loadModel(piecePath(id));
            if (g) this.gltf.set(id, g);
        })]);
        useLightSpecular([this.hand.root, this.oppHand.root], this.specs);
        if (this.mode === 'online') await this.newMatch();
        else await this.showHome();
    }

    dispose(): void {
        if (this.ended) return;
        this.ended = true;
        const mins = Math.floor((performance.now() - this.startedAt) / 60000);
        if (!this.ctx.watching && mins > 0) this.ctx.stats({ mins });
        this.gen++;
        this.tw.dispose();
        for (const off of this.offs) off();
        this.offs = [];
        this.freeEsc?.(); this.freeEsc = null;
        if (this.engine) {
            if (this.touchShown) this.engine.input.touch.show(true);
            this.engine.canvas.style.cursor = '';
        }
        this.home?.dispose(); this.home = null;
        this.clearBoard();
        this.hand.dispose(); this.oppHand.dispose();
        this.worker?.terminate(); this.worker = null;
        for (const w of this.cpuWaits.values()) w({ id: -1, kind: 'error', message: 'closed' });
        this.cpuWaits.clear();
        this.anims.clear();
        this.look.dispose();
        this.cheatDumb = false;
        chessStore.setState(initialHud(), true);
    }

    onPeerLeft(id: string): void {
        if (this.mode !== 'online') return;
        const side = this.sideIds.White === id ? Side.White : this.sideIds.Black === id ? Side.Black : null;
        if (!side || this.state.result || this.forfeit) return;
        this.forfeit = new MatchResult(side === Side.White ? Side.Black : Side.White, `${this.ctx.nameOf(id)} left`);
        this.finished(this.forfeit);
        this.refreshHud();
    }

    onSimChange(): void { /* the CPU side and the lobby timer follow ctx.isSim() every frame */ }

    onWatcher(id: string): void {
        if (!this.ctx.mesh) return;
        const msg: Msg = { t: 'snap', white: this.armies.White, black: this.armies.Black, cmds: this.base > 0 ? this.commands.slice(this.base) : [] };
        this.ctx.mesh.send(msg as unknown as Json, { to: id });
    }

    // ================= Scene =================

    fixedUpdate(): void { /* turn-based: everything runs per frame */ }

    update(dt: number): void {
        this.time += dt;
        this.tw.update(dt);
        if (this.screen === 'home') { this.home?.update(dt); return; }
        foliageTime.value = this.time;
        this.anims.update(dt);
        this.rig.update(dt);
        for (const f of this.runtime?.flickers ?? []) f.update(dt);
        this.vfx?.update(dt);
        if (this.screen !== 'match') return;
        this.updatePointer(dt);
        this.hand.update(dt, this.rig.camera);
        this.oppHand.update(dt, this.rig.camera);
        if (this.selected || this.hand.held || this.promotion) { this.freeEsc ??= this.engine!.input.capture(['Escape']); }
        else if (this.freeEsc) { this.freeEsc(); this.freeEsc = null; }
        this.runNext();
        if (this.mode === 'online' && this.overAt !== null && this.ctx.isSim() && this.time - this.overAt > RESULT_SECONDS) {
            this.overAt = null;
            this.ctx.end();
        }
        if (this.overAt !== null) {
            const left = Math.max(0, Math.ceil(RESULT_SECONDS - (this.time - this.overAt)));
            const note = `Back to the lobby in ${left} s`;
            if (chessStore.getState().note !== note) chessStore.setState({ note });
        }
    }

    render(r: THREE.WebGLRenderer, w: number, h: number): void {
        if (this.screen === 'home' && this.home) { this.home.render(r, w, h); return; }
        this.rig.resize(w / Math.max(1, h));
        const bg = this.runtime?.background ?? new THREE.Color(0, 0, 0);
        const low = this.quality === 'low';
        this.look.render(r, this.scene, this.rig.camera, w, h, this.time, { look: true, normals: !low, glow: !low, background: bg, exposure: 1.15 });
    }

    bloom(): null { return null; }

    onQuality(q: QualityTier, spec: QualitySpec): void { this.quality = q; this.spec = spec; }

    // ================= main page (alone) =================

    private async showHome(): Promise<void> {
        const gen = ++this.gen;
        this.clearBoard();
        this.screen = 'loading';
        this.refreshHud();
        const ui = document.createElement('div');
        ui.className = 'chess-home-ui';
        chessUi.el = ui;
        chessStore.setState({ screen: 'loading' });
        const { HomeScreen, homeStep } = await import('./home');
        this.homeStep = homeStep;
        if (gen !== this.gen || this.ended) return;
        const home: HomeLike = new HomeScreen({
            engine: this.engine!, ui, rules: this.rules, profile: this.profile,
            medals: this.profile.medals, medalsBefore: this.medalsShown, allRealmsOpen: this.allRealmsOpen,
            onPlay: () => { void this.playFromHome(); },
            onProfileChanged: (p: PlayerProfile) => { this.profile = p; this.saveProfile(); },
            onToggleAllRealms: () => { this.allRealmsOpen = !this.allRealmsOpen; void this.showHome(); },
        });
        this.medalsShown = this.profile.medals;
        await home.load();
        if (gen !== this.gen || this.ended) { home.dispose(); return; }
        this.home = home;
        this.screen = 'home';
        this.refreshHud();
    }

    private async playFromHome(): Promise<void> {
        this.mode = this.profile.vsCpu ? 'cpu' : 'hotseat';
        // the realm the main page shows: the profile's pick while it's open on the road, else the furthest one reached
        const road = this.rules.road;
        const step = this.homeStep ? road.steps[this.homeStep(road, this.profile.medals, this.profile.realm, this.allRealmsOpen)] : null;
        this.realm = realmById(step?.realm ?? this.profile.realm);
        this.seed = newSeed();
        await this.newMatch();
    }

    private loadProfile(): PlayerProfile {
        const text = this.ctx.load('profile');
        if (!text) return new PlayerProfile({ name: this.ctx.nameOf(this.ctx.me) });
        try { return PlayerProfile.parse(text); } catch { return new PlayerProfile(); }
    }

    private saveProfile(): void { this.ctx.save('profile', this.profile.toJson()); }

    // ================= building a match (NewMatch) =================

    private setupFor(seed: number, realm: RealmStyle): MatchSetupJson {
        // MatchSetup.Hotseat: 39 mana, at least 20 spent in the opening
        return { stadium: { kind: 'generated', seed, extraPerks: realm.perks }, startingMana: 39, openingSpend: 20 };
    }

    private clearBoard(): void {
        highlight(null, false);
        this.hand.release()?.removeFromParent();
        this.hand.unlock();
        this.oppHand.release()?.removeFromParent();
        this.oppHand.unlock();
        if (this.board) {
            releaseModel(this.board, this.anims);
            this.board.traverse((o) => {
                const m = o as THREE.Mesh;
                if (m.isMesh && m.geometry && !m.geometry.userData.cached) m.geometry.dispose();
            });
            this.board.removeFromParent();
            this.board = null;
        }
        this.vfx?.dispose(); this.vfx = null;
        this.runtime = null;
        this.views.clear(); this.sides.clear(); this.perkViews.clear();
        this.markers.clear();
    }

    private async newMatch(): Promise<void> {
        const gen = ++this.gen;
        this.home?.dispose(); this.home = null;
        chessUi.el = null;
        this.tw.dispose();
        this.tw = new Tweens();
        this.attacks = new Attacks(this.tw, () => this.vfx, this.scene);
        this.clearBoard();
        this.busy = false; this.cpuThinking = false; this.oppActing = false;
        this.grabPress = null; this.selected = null; this.deployPick = null; this.targets.clear();
        this.deployer = Side.White; this.handoff = null; this.promotion = null;
        if (this.mode !== 'online') this.forfeit = null;   // alone, an admin's "win now" result goes with the old board
        this.screen = 'loading';
        this.refreshHud();

        const realm = this.realm;
        this.setup = this.setupFor(this.seed, realm);
        this.state = startMatch({ setup: this.setup }, this.lib);
        this.commands = [];
        this.base = 0;
        const st = this.state.stadium;
        const shape: BoardShape = {
            width: st.width, height: st.height,
            contains: (c) => st.contains(new Coord(c.x, c.y)),
            isObstacle: (c) => st.obstacles.has(new Coord(c.x, c.y)),
            voidCount: st.voids.size, obstacleCount: st.obstacles.size,
        };
        await Promise.all([...realmModels(realm).map(loadModel), ...(['ManaShrine', 'HealingSpring', 'Heartwood', 'BountyNotice'] as PerkName[])
            .map((p) => loadModel(`perks/${perkId(p)}/${perkId(p)}.glb`))]);
        if (gen !== this.gen) return;

        const board = new THREE.Group();
        board.name = 'Board';
        const rng = new SeededRandom(st.width * 1000 + st.height + st.voids.size * 7 + st.obstacles.size * 13);
        const runtime = await buildRealm(board, shape, realm, rng, this.anims, this.scene, (this.spec?.shadowSize ?? 2048) >= 2048);
        await buildFoliage(board, shape, realm, rng);
        const vfx = new Vfx(shape, realm, this.quality === 'low' ? 0.5 : 1);
        board.add(vfx.root);
        for (let x = 0; x < st.width; x++) for (let y = 0; y < st.height; y++) {
            const c = new Coord(x, y);
            const p = st.perks.get(c);
            if (p) {
                const view = await perkModel(p as PerkName, this.anims);
                view.position.add(toWorld(c));
                if (y >= st.height / 2) view.rotation.y = Math.PI; // face the side it's on
                board.add(view);
                this.perkViews.set(c.key, view);
            }
            if (st.obstacles.has(c)) {
                const o = await obstacle(realm.obstacle, x * 31 + y, this.anims);
                o.position.add(toWorld(c));
                board.add(o);
            }
        }
        if (gen !== this.gen) { releaseModel(board, this.anims); vfx.dispose(); return; }
        useLightSpecular([board], this.specs);
        this.markers = new THREE.Group();
        this.markers.name = 'Markers';
        board.add(this.markers);
        this.board = board;
        this.vfx = vfx;
        this.runtime = runtime;
        this.scene.add(board);
        this.rig.frame(st);
        this.rig.faceSide(this.mySide ?? Side.White);
        this.screen = 'match';

        if (this.mode === 'cpu') {
            // the CPU deploys first, from the setup alone, and stays hidden until play starts
            void this.play(this.exec(cpuPlanArmy(this.setup, Side.Black, newSeed(), this.lib)));
        } else if (this.mode === 'online') {
            if (this.botSide) this.armies[this.botSide] = cpuPlanArmy(this.setup, this.botSide, this.seed, this.lib).deploys.slice();
            this.tryOpening(this.ctx.watching);
        }
        this.refreshHud();
    }

    // ================= who plays what =================

    private control(side: Side): Control {
        if (this.mode === 'hotseat') return 'local';
        if (this.mode === 'cpu') return side === Side.White ? 'local' : 'cpu';
        if (side === this.mySide) return 'local';
        if (side === this.botSide) return 'cpu';
        return 'remote';
    }

    /** the side at the screen: who deploys now, or whose turn it is */
    private get acting(): Side | null {
        if (this.mode === 'online') return this.mySide;
        if (this.state.phase === MatchPhase.Deployment) return this.mode === 'cpu' ? Side.White : this.deployer;
        return this.state.toMove;
    }

    /** whose hidden pieces this screen may see during opening deployment */
    private get viewer(): Side | null {
        if (this.mode === 'online') return this.mySide;
        return this.mode === 'cpu' ? Side.White : this.deployer;
    }

    private get cpuToMove(): boolean {
        return this.state.phase === MatchPhase.Play && !this.over && this.control(this.state.toMove) === 'cpu';
    }

    private get over(): boolean { return this.state.result !== null || this.forfeit !== null; }

    /** can the person at this screen act now? */
    private get myTurn(): boolean {
        if (this.over || this.screen !== 'match') return false;
        const a = this.acting;
        if (!a) return false;
        if (this.state.phase === MatchPhase.Deployment) return !this.state.isReady(a);
        return this.control(this.state.toMove) === 'local';
    }

    private get runsCpu(): boolean { return this.mode !== 'online' || this.ctx.isSim(); }

    // ================= commands =================

    /** apply a command to the match (and log it); null if it's illegal */
    private exec(cmd: MatchCommand): MatchEvent[] {
        try {
            const events = applyCommand(this.state, cmd);
            this.commands.push(cmd);
            return events;
        } catch (e) {
            console.warn('[chess] illegal command', cmd, e);
            return [];
        }
    }

    /** a command made on this screen during play: applied, and sent online */
    private execLocal(cmd: MatchCommand): MatchEvent[] {
        const events = this.exec(cmd);
        if (events.length && this.mode === 'online' && this.base > 0) this.send({ t: 'cmd', n: this.commands.length - 1 - this.base, cmd });
        return events;
    }

    private send(msg: Msg): void {
        if (!this.ctx.watching) this.ctx.mesh?.send(msg as unknown as Json, { reliable: true });
    }

    private onMessage(from: string, data: Json): void {
        if (typeof data !== 'object' || data === null || Array.isArray(data)) return;
        const m = data as Record<string, unknown>;
        if (m.t === 'army') {
            const side = m.side === Side.White || m.side === Side.Black ? m.side : null;
            if (!side || this.sideIds[side] !== from || side === this.mySide) return;
            const cmd = parseCommand({ type: 'army', side, deploys: m.deploys });
            if (cmd?.type !== 'army') return;
            this.armies[side] = cmd.deploys.slice();
            this.tryOpening();
        } else if (m.t === 'cmd') {
            const cmd = parseCommand(m.cmd);
            const n = Number(m.n);
            if (!cmd || !Number.isInteger(n) || n < 0 || !('side' in cmd)) return;
            if (cmd.side === this.mySide) return;
            const owner = this.sideIds[cmd.side];
            if (cmd.side === this.botSide ? from !== this.ctx.simId() && from !== owner : from !== owner) return;
            this.inbox.set(n, cmd);
        } else if (m.t === 'snap') {
            if (!this.ctx.watching || this.base > 0) return;
            const white = parseCommand({ type: 'army', side: Side.White, deploys: m.white ?? [] });
            const black = parseCommand({ type: 'army', side: Side.Black, deploys: m.black ?? [] });
            if (m.white && white?.type === 'army') this.armies.White = white.deploys.slice();
            if (m.black && black?.type === 'army') this.armies.Black = black.deploys.slice();
            const cmds = Array.isArray(m.cmds) ? m.cmds : [];
            cmds.forEach((c, i) => { const cmd = parseCommand(c); if (cmd && !this.inbox.has(i)) this.inbox.set(i, cmd); });
            this.tryOpening(true);
        }
    }

    /** online: both armies known → every client builds the same match */
    private tryOpening(fastForward = false): void {
        if (this.base > 0 || this.screen !== 'match' || !this.armies.White || !this.armies.Black) return;
        const fresh = startMatch({ setup: this.setup }, this.lib);
        try {
            applyCommand(fresh, openingCommand(this.armies.White, this.armies.Black));
        } catch (e) {
            console.warn('[chess] the armies don\'t make a match', e);
            return;
        }
        this.hand.release()?.removeFromParent();
        this.clearSelection();
        this.state = fresh;
        this.commands = [openingCommand(this.armies.White, this.armies.Black)];
        this.base = 1;
        if (fastForward) {
            // a watcher catching up: everything played so far, at once
            for (;;) {
                const cmd = this.inbox.get(this.commands.length - this.base);
                if (!cmd) break;
                this.inbox.delete(this.commands.length - this.base);
                if (!this.exec(cmd).length) break;
            }
        }
        this.rebuildPieces();
        this.rig.faceSide(this.mySide ?? Side.White);
        if (this.state.result) this.finished(this.state.result);
        this.refreshHud();
    }

    private rebuildPieces(): void {
        for (const v of this.views.values()) { releaseModel(v, this.anims); v.removeFromParent(); }
        this.views.clear(); this.sides.clear();
        for (const p of this.state.pieces) {
            const view = this.makePiece(p.definition.id, p.side);
            view.position.copy(toWorld(p.position));
            this.board!.add(view);
            this.views.set(p.id, view);
            this.sides.set(p.id, p.side);
            if (p.stone) void setStone(view, true);
        }
        for (const [key, view] of this.perkViews) {
            if (!this.state.perks.has(Coord.fromKey(key))) { view.removeFromParent(); this.perkViews.delete(key); }
        }
    }

    /** next remote command (or the CPU's turn), when nothing is playing */
    private runNext(): void {
        if (this.busy || this.oppActing || this.over) return;
        if (this.mode === 'online' && this.base > 0) {
            const n = this.commands.length - this.base;
            const cmd = this.inbox.get(n);
            if (cmd) {
                this.inbox.delete(n);
                if (this.state.phase === MatchPhase.Play && this.oppHand.visible) void this.actOut(cmd);
                else void this.play(this.exec(cmd));
                return;
            }
        }
        if (this.cpuToMove && !this.cpuThinking && this.runsCpu) void this.cpuTurn();
    }

    // ================= the CPU =================

    private askCpu(req: CpuRequest extends infer T ? T extends unknown ? Omit<T, 'id'> : never : never): Promise<CpuResponse> {
        this.worker ??= new Worker(new URL('./core/cpu.worker.ts', import.meta.url), { type: 'module' });
        if (!this.worker.onmessage) this.worker.onmessage = (e: MessageEvent<CpuResponse>) => {
            const w = this.cpuWaits.get(e.data.id);
            this.cpuWaits.delete(e.data.id);
            w?.(e.data);
        };
        const id = ++this.cpuReq;
        return new Promise((resolve) => {
            this.cpuWaits.set(id, resolve);
            this.worker!.postMessage({ ...req, id } as CpuRequest);
        });
    }

    private async cpuTurn(): Promise<void> {
        this.busy = true;
        this.cpuThinking = true;
        this.refreshHud();
        const gen = this.gen, side = this.state.toMove, t0 = performance.now();
        const res = (this.cheatDumb ? this.randomAction(side) : null)
            ?? await this.askCpu({ kind: 'action', log: { setup: this.setup, commands: this.commands.slice() }, side, budgetMs: 1200 });
        if (gen !== this.gen || this.ended) return;
        if (res.kind !== 'action') {
            console.error('[chess] CPU failed to choose a move:', res);
            this.cpuThinking = false;
            this.busy = false;
            this.refreshHud();
            return;
        }
        const wait = MIN_CPU_TURN - (performance.now() - t0) / 1000;
        if (wait > 0) await this.tw.wait(wait);
        if (gen !== this.gen) return;
        this.cpuThinking = false;
        if (this.mode === 'online') this.send({ t: 'cmd', n: this.commands.length - this.base, cmd: res.command });
        if (this.oppHand.visible) await this.actOut(res.command);
        else void this.play(this.exec(res.command));
    }

    /**
     * The opponent's onyx hand plays its turn like a person across the table: reaches to the piece and taps it, moves
     * over to the destination and taps, then points while the move plays. A deploy: the new piece pops into its pinch,
     * is carried over the tile and dropped.
     */
    private async actOut(cmd: MatchCommand): Promise<void> {
        const gen = this.gen;
        const h = this.oppHand;
        this.oppActing = true;
        this.busy = true;
        if (cmd.type === 'move') {
            h.pose = 'point';
            h.follow(this.pointOver(new Coord(cmd.from[0], cmd.from[1])));
            await this.tw.wait(0.6); if (gen !== this.gen) return;
            h.tap();
            await this.tw.wait(0.35); if (gen !== this.gen) return;
            h.follow(this.pointOver(new Coord(cmd.to[0], cmd.to[1])));
            await this.tw.wait(0.55); if (gen !== this.gen) return;
            h.tap();
            await this.tw.wait(0.2); if (gen !== this.gen) return;
            await this.play(this.exec(cmd));
        } else if (cmd.type === 'deploy') {
            const view = this.makePiece(cmd.pieceId, cmd.side);
            h.hold(view, this.board!, null);
            h.pose = 'pinch';
            await this.tw.wait(0.35); if (gen !== this.gen) return;
            h.follow(toWorld(new Coord(cmd.at[0], cmd.at[1])).add(new THREE.Vector3(0, topOf(view) + 0.45, 0)));
            await this.tw.wait(0.8); if (gen !== this.gen) return;
            await this.dropHeld(h, new Coord(cmd.at[0], cmd.at[1]), () => this.exec(cmd));
        } else await this.play(this.exec(cmd));
        if (gen === this.gen) this.oppActing = false;
    }

    /**
     * The opponent's hand between turns: rests just past its back rank; while they think it drifts from piece to piece
     * like someone weighing their options (purely visual).
     */
    private updateOppHand(dt: number): void {
        const opp = this.mode === 'cpu' ? Side.Black : this.mySide ? (this.mySide === Side.White ? Side.Black : Side.White) : null;
        const h = this.oppHand;
        h.visible = this.mode !== 'hotseat' && !!opp && !this.handoff && this.screen === 'match';
        if (!h.visible || this.oppActing || !opp) return;
        h.pose = 'idle';
        const st = this.state.stadium;
        const thinking = this.state.phase === MatchPhase.Play && !this.over && this.state.toMove === opp;
        if (thinking && (this.cpuThinking || this.control(opp) === 'remote')) {
            this.ponder -= dt;
            if (this.ponder > 0) return;
            this.ponder = 0.6 + Math.random() * 0.7;
            const own = this.state.pieces.filter((p) => p.side === opp && this.views.has(p.id));
            if (own.length) h.follow(this.pointOver(own[Math.floor(Math.random() * own.length)]!.position).add(new THREE.Vector3(0, 0.35, 0)));
            return;
        }
        this.ponder = 0;
        const far = opp === Side.Black ? -1 : 1;
        h.follow(center(st).add(new THREE.Vector3(1.2 * -far, 1.0, far * (st.height / 2 + 0.5)))); // close enough that its cuff stays on screen
    }

    // ================= input =================

    private toLocal(e: { clientX: number; clientY: number }): THREE.Vector2 {
        const r = this.engine!.canvas.getBoundingClientRect();
        return new THREE.Vector2(e.clientX - r.left, e.clientY - r.top);
    }

    private ndcOf(p: THREE.Vector2): THREE.Vector2 {
        const r = this.engine!.canvas.getBoundingClientRect();
        return new THREE.Vector2(p.x / Math.max(1, r.width) * 2 - 1, -(p.y / Math.max(1, r.height) * 2 - 1));
    }

    private blocked(): boolean {
        return this.screen !== 'match' || !this.engine?.input.enabled;
    }

    private pointerDown(e: PointerEvent): void {
        if (this.blocked()) return;
        const at = this.toLocal(e);
        this.mouse.copy(at); this.ndc.copy(this.ndcOf(at)); this.mouseSeen = true; this.overCanvas = true;
        if (e.pointerType === 'touch') {
            this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
            if (this.touches.size >= 2) { this.startGesture(); return; }
        }
        if (e.button === 2) { this.rotating = { id: e.pointerId, x: e.clientX }; return; }
        if (e.button !== 0) return;
        // _UnhandledInput: a left click
        if (this.promotion || this.busy || this.handoff) return;
        const tile = this.tileUnder(this.ndc);
        if (tile) this.onTileClicked(tile, at);
        else this.clearSelection();
    }

    private pointerMove(e: PointerEvent): void {
        const c = this.engine?.canvas;
        if (!c) return;
        this.overCanvas = e.target === c;
        const at = this.toLocal(e);
        this.mouse.copy(at); this.ndc.copy(this.ndcOf(at));
        if (this.overCanvas) this.mouseSeen = true;
        if (e.pointerType === 'touch' && this.touches.has(e.pointerId)) {
            this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
            if (this.gesture) this.moveGesture();
        }
        if (this.rotating && this.rotating.id === e.pointerId) {
            this.rig.drag(e.clientX - this.rotating.x);
            this.rotating.x = e.clientX;
        }
    }

    private pointerUp(e: PointerEvent): void {
        const c = this.engine?.canvas;
        if (!c) return;
        if (this.rotating?.id === e.pointerId) { this.rotating = null; return; }
        const wasGesture = this.gesture !== null || (e.pointerType === 'touch' && this.touches.size >= 2);
        this.touches.delete(e.pointerId);
        if (this.touches.size < 2) this.gesture = null;
        if (wasGesture || e.button !== 0 || this.blocked()) return;
        // _Input: dropping a carried piece, on release wherever the press began
        if (!this.hand.held || this.busy || e.target !== c) return; // released over the UI: keep carrying
        const at = this.toLocal(e);
        const clicked = this.grabPress !== null && this.grabPress.distanceTo(at) < 8;
        this.grabPress = null;
        if (!clicked) void this.dropAt(this.ndcOf(at)); // a click on a piece picks it up; the next click puts it down
    }

    private startGesture(): void {
        const [a, b] = [...this.touches.values()];
        if (!a || !b) return;
        this.gesture = { x: (a.x + b.x) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) };
    }

    private moveGesture(): void {
        const [a, b] = [...this.touches.values()];
        if (!a || !b || !this.gesture) return;
        const x = (a.x + b.x) / 2, d = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
        this.rig.drag(x - this.gesture.x);
        this.gesture.x = x;
        while (d > this.gesture.d * 1.1) { this.rig.zoom(-1); this.gesture.d *= 1.1; }
        while (d < this.gesture.d / 1.1) { this.rig.zoom(1); this.gesture.d /= 1.1; }
    }

    private onWheel(e: WheelEvent): void {
        e.preventDefault();
        if (this.blocked()) return;
        this.wheel += e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY;
        while (this.wheel <= -100) { this.rig.zoom(-1); this.wheel += 100; }
        while (this.wheel >= 100) { this.rig.zoom(1); this.wheel -= 100; }
        if (Math.abs(e.deltaY) >= 100 || e.deltaMode !== 0) return;
        // a mouse wheel notch is usually ~100; smaller deltas (trackpads) add up above
    }

    private keyDown(e: KeyboardEvent): void {
        const t = e.target as HTMLElement | null;
        if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
        if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || this.blocked()) return;
        this.key(e.code);
    }

    private key(code: string): void {
        if (this.screen !== 'match') return;
        if (this.promotion) {
            if (code === 'Escape') { this.promotion = null; this.hand.unlock(); this.refreshHud(); } // cancel: pick another move
            return;
        }
        if (code === 'ArrowLeft' || code === 'ArrowRight') { this.rig.snap(code === 'ArrowRight'); return; }
        if (this.busy || this.handoff) return;
        if (code === 'Escape') this.clearSelection();
        if (this.mode === 'online') return;
        if (code === 'KeyR') { this.seed = newSeed(); void this.newMatch(); } // restart on a fresh stadium
        else if (code === 'KeyM') void this.showHome();
    }

    // ================= what's under the mouse =================

    /**
     * The visible piece whose model the mouse is over, its head included (from the tilted camera a piece's head covers
     * the ground behind it). Each piece is a column of PICK_RADIUS up to its top; the one nearest the camera wins.
     */
    private pieceUnder(ndc: THREE.Vector2): Piece | null {
        const ray = this.rig.ray(ndc);
        const from = ray.origin, dir = ray.direction;
        if (dir.y > -1e-4) return null;
        let best: Piece | null = null, bestT = Infinity;
        for (const p of this.state.pieces) {
            const view = this.views.get(p.id);
            if (!view || !view.visible) continue;
            const c = toWorld(p.position);
            for (let y = topOf(view); y >= 0; y -= 0.1) {
                const t = (y - from.y) / dir.y;
                const px = from.x + dir.x * t, pz = from.z + dir.z * t;
                if (Math.hypot(px - c.x, pz - c.z) > PICK_RADIUS) continue;
                if (t < bestT) { best = p; bestT = t; }
                break;
            }
        }
        return best;
    }

    /** the stadium tile under the mouse, snapped onto the nearest tile within EDGE_BUFFER of one; null further out */
    private boardTile(ndc: THREE.Vector2): Coord | null {
        const g = this.rig.groundAt(ndc);
        if (!g) return null;
        const u = toCoord(g);
        const under = new Coord(u.x, u.y);
        const st = this.state.stadium;
        if (st.contains(under)) return under;
        let best: Coord | null = null, bestD = EDGE_BUFFER;
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
            const c = new Coord(under.x + dx, under.y + dy);
            if (!st.contains(c)) continue;
            const w = toWorld(c);
            const d = Math.hypot(Math.max(Math.abs(g.x - w.x) - 0.5, 0), Math.max(Math.abs(g.z - w.z) - 0.5, 0));
            if (d < bestD) { best = c; bestD = d; }
        }
        return best;
    }

    private tileUnder(ndc: THREE.Vector2): Coord | null {
        return this.pieceUnder(ndc)?.position ?? this.boardTile(ndc);
    }

    /** where the fingertip goes to point at a tile: just over it, or on top of the piece standing there */
    private pointOver(tile: Coord): THREE.Vector3 {
        const p = this.state.at(tile);
        const v = p ? this.views.get(p.id) : undefined;
        return toWorld(tile).add(new THREE.Vector3(0, v ? topOf(v) + 0.08 : 0.3, 0));
    }

    /** the hand replaces the OS cursor over the board; over the UI the normal cursor comes back */
    private updatePointer(dt: number): void {
        this.updateOppHand(dt);
        const ground = this.rig.groundAt(this.ndc);
        const shown = this.mouseSeen && ground !== null && this.overCanvas && !this.handoff;
        const cursor = shown ? 'none' : '';
        if (this.engine!.canvas.style.cursor !== cursor) this.engine!.canvas.style.cursor = cursor;
        const h = this.hand;
        h.visible = shown || h.locked;
        if (!ground) return;

        const under = h.held ? null : this.pieceUnder(this.ndc);
        const view = under ? this.views.get(under.id) ?? null : null;
        const idle = this.busy || this.over || !this.myTurn || this.cpuThinking;
        h.pose = h.held ? 'pinch'
            : h.lockPose ? h.lockPose as HandPose // pointing at a move's destination, or letting go of a piece
                : !idle && this.state.phase === MatchPhase.Deployment && under?.side === this.acting ? 'reach'
                    : !idle && this.state.phase === MatchPhase.Play ? 'point'
                        : 'idle';
        // over a piece the fingertip or pinch rests on its top; otherwise right above the ground point under the mouse,
        // so a carried piece hangs over the tile it will land on
        h.follow(view && under
            ? toWorld(under.position).add(new THREE.Vector3(0, topOf(view) + (h.pose === 'reach' ? 0 : 0.08), 0))
            : ground.clone().add(new THREE.Vector3(0, h.held ? topOf(h.held) + 0.45 : 0.3, 0)));
        // play: the piece being pointed at glows (gold if it's yours, ember if it's the opponent's)
        const glow = !idle && this.state.phase === MatchPhase.Play && view && !h.lockPose ? view : null;
        highlight(glow, under?.side === this.state.toMove);
    }

    // ================= clicks (OnTileClicked and friends) =================

    private onTileClicked(tile: Coord, screen: THREE.Vector2): void {
        if (this.over || !this.myTurn) return;
        if (this.hand.held) return; // carrying a piece: it goes down when the button is released
        const acting = this.acting!;
        if (this.state.phase === MatchPhase.Deployment) {
            const own = this.state.at(tile);
            if (own && own.side === acting) this.grabFromTile(tile, screen);
            return;
        }
        if (this.selected && this.targets.has(tile.key)) {
            const sel = this.selected;
            const variants = this.state.movesFor(sel).filter((m) => m.to.equals(tile));
            this.hand.lockAt(this.pointOver(tile), 'point', true); // point at the destination while the move plays
            if (variants[0]!.promotion === null) void this.play(this.execLocal(moveCommand(acting, variants[0]!)));
            else this.askPromotion(variants);
            return;
        }
        const piece = this.state.at(tile);
        if (piece && piece.side === this.state.toMove && piece !== this.selected) {
            this.select(piece);
            this.hand.tap();
        } else this.clearSelection();
    }

    /** deployment: pick a placed piece back up (its mana returns); drop it on another tile, or off the board to keep it off */
    private grabFromTile(tile: Coord, screen: THREE.Vector2): void {
        const side = this.acting!;
        const id = this.state.at(tile)!.definition.id;
        void this.play(this.exec({ type: 'recall', side, at: [tile.x, tile.y] })); // nothing to wait for in a recall
        this.deployPick = id;
        this.hand.hold(this.makePiece(id, side), this.board!, toWorld(tile));
        this.grabPress = screen.clone();
        this.showDeployTiles();
        this.refreshHud();
    }

    /** palette pick: the piece pops into the hand's pinch. Picking the same entry again puts it back. */
    private grabFromPalette(id: string): void {
        if (this.screen !== 'match' || this.busy || !this.myTurn) return;
        const same = this.deployPick === id;
        this.clearSelection(); // also lets go of anything already in the hand
        if (same) return;
        this.deployPick = id;
        this.hand.hold(this.makePiece(id, this.acting!), this.board!, null);
        this.grabPress = null;
        this.showDeployTiles();
        this.refreshHud();
    }

    /** let go over a tile: a valid tile takes the piece; off the board puts it away; elsewhere it stays in hand */
    private async dropAt(ndc: THREE.Vector2): Promise<void> {
        const tile = this.boardTile(ndc);
        if (!tile) { this.clearSelection(); return; } // off the board (beyond the edge buffer): put it away
        const deploy = new Deploy(this.acting!, this.deployPick!, tile);
        if (this.state.deployError(deploy) !== null) return;
        const cmd = deployCommand(deploy);
        await this.dropHeld(this.hand, tile, () => this.state.phase === MatchPhase.Play ? this.execLocal(cmd) : this.exec(cmd));
    }

    /** a hand lets go of the piece it carries over a tile: it falls, the deploy is applied, it lands with a squash and a thud */
    private async dropHeld(hand: Hand, tile: Coord, apply: () => MatchEvent[]): Promise<void> {
        const gen = this.gen;
        this.busy = true;
        const piece = hand.release()!;
        const hover = piece.position.clone().add(new THREE.Vector3(0, topOf(piece) + 0.6, 0));
        hand.lockAt(hover, 'reach', false); // fingers open, hand lifts clear of the landing
        const from = piece.position.clone(), to = toWorld(tile);
        const upright = piece.quaternion.clone();
        const e = new THREE.Euler().setFromQuaternion(upright, 'YXZ');
        const level = new THREE.Quaternion().setFromAxisAngle(UP, e.y); // the swing settles out as it falls
        await this.tw.run(0.2, (t) => {
            piece.position.lerpVectors(from, to, t * t); // accelerates like a drop
            piece.quaternion.slerpQuaternions(upright, level, t);
        });
        if (gen !== this.gen) return;
        releaseModel(piece, this.anims);
        piece.removeFromParent();

        const events = apply();
        void this.play(events);
        hand.lockAt(hover, 'reach', false); // play unlocked it: stay lifted a beat so the puff shows
        const deployed = events.find((x) => (x as AnyMatchEvent).type === 'PieceDeployed') as Extract<AnyMatchEvent, { type: 'PieceDeployed' }> | undefined;
        const landed = deployed ? this.views.get(deployed.pieceId) : undefined;
        if (landed) {
            this.vfx?.play('thud', landed.position.clone().add(new THREE.Vector3(0, 0.2, 0))); // dust kicked out past the plinth
            void this.tw.seq([
                () => this.tw.run(0.06, (t) => landed.scale.set(1 + 0.1 * t, 1 - 0.14 * t, 1 + 0.1 * t)),
                () => this.tw.run(0.22, (t) => landed.scale.set(1.1 - 0.1 * t, 0.86 + 0.14 * t, 1.1 - 0.1 * t), 'back', 'out'),
            ]);
        }
        await this.tw.wait(0.25);
        if (gen !== this.gen) return;
        if (!this.busy || hand !== this.hand) hand.unlock(); // (the player's: a CPU turn started meanwhile owns the lock now)
    }

    /** a pawn is about to promote: let the player pick which piece (one variant of the move per choice) */
    private askPromotion(variants: Move[]): void {
        this.promotion = variants;
        this.refreshHud();
    }

    private choosePromotion(id: string): void {
        const move = this.promotion?.find((m) => m.promotion === id);
        this.promotion = null;
        if (!move || !this.acting) { this.refreshHud(); return; }
        void this.play(this.execLocal(moveCommand(this.acting, move)));
    }

    private select(piece: Piece): void {
        this.clearSelection();
        this.selected = piece;
        this.targets = new Set(this.state.movesFor(piece).map((m) => m.to.key));
        this.addMarker(piece.position, 'select');
        for (const k of this.targets) {
            const t = Coord.fromKey(k);
            this.addMarker(t, this.state.at(t) ? 'capture' : 'move');
        }
        this.refreshHud();
    }

    private showDeployTiles(): void {
        this.markers.clear();
        const a = this.acting;
        if (!this.deployPick || !a) return;
        for (const c of this.state.stadium.zone(a))
            if (this.state.deployError(new Deploy(a, this.deployPick, c)) === null) this.addMarker(c, 'move');
    }

    private clearSelection(): void {
        const held = this.hand.release(); // a carried piece is put away (a recalled one stays recalled)
        if (held) { releaseModel(held, this.anims); held.removeFromParent(); }
        this.grabPress = null;
        this.selected = null;
        this.deployPick = null;
        this.targets.clear();
        this.markers.clear();
        this.refreshHud();
    }

    private addMarker(at: Coord, kind: MarkerKind): void {
        const m = marker(markerMaterial(kind));
        m.position.add(toWorld(at));
        this.markers.add(m);
    }

    private onReadyPressed(): void {
        const side = this.acting;
        if (this.busy || !side || !this.myTurn || this.state.readyError(side) !== null) return;
        this.clearSelection();
        if (this.mode === 'online') {
            // my army goes to everyone; the match starts when both are known
            const mine = this.state.pieces.filter((p) => p.side === side).sort((a, b) => a.id - b.id)
                .map((p) => new Deploy(side, p.definition.id, p.position));
            const deploys = armyEntries(mine);
            this.exec({ type: 'ready', side });
            this.armies[side] = deploys;
            this.send({ t: 'army', side, deploys });
            this.tryOpening();
            this.refreshHud();
            return;
        }
        const events = this.exec({ type: 'ready', side: this.deployer });
        this.deployPick = null;
        if (this.state.phase === MatchPhase.Deployment) {
            this.deployer = this.deployer === Side.White ? Side.Black : Side.White;
            this.handoff = `Pass to ${this.deployer}\n\nClick when ready to deploy`;
        }
        // hotseat: the side at the screen looks from its own end
        if (this.mode === 'hotseat') this.rig.faceSide(this.state.phase === MatchPhase.Deployment ? this.deployer : this.state.toMove);
        void this.play(events);
    }

    /**
     * Testing aid: deploys the classic chess set (39 mana) for the side at the screen, centred on its back two ranks.
     * A piece whose tile is off the board, blocked or taken goes on the nearest legal zone tile; one that can't be
     * deployed (mana) is skipped.
     */
    private onStandardArmyPressed(): void {
        const side = this.acting;
        if (this.busy || !side || !this.myTurn || this.state.phase !== MatchPhase.Deployment) return;
        this.clearSelection();
        const s = this.state.stadium;
        const back = side === Side.White ? 0 : s.height - 1, front = side === Side.White ? 1 : s.height - 2;
        const x0 = Math.trunc((s.width - 8) / 2); // negative on 6–7 wide boards: the outer files fall back
        const wanted = [...BACK_RANK.map((id, i) => ({ id, at: new Coord(x0 + i, back) })), ...Array.from({ length: 8 }, (_, i) => ({ id: 'pawn', at: new Coord(x0 + i, front) }))];
        const events: MatchEvent[] = [];
        for (const { id, at } of wanted) {
            const legal = (c: Coord) => this.state.deployError(new Deploy(side, id, c)) === null;
            let tile: Coord | null = legal(at) ? at : null;
            if (!tile) {
                const options = s.zone(side).filter(legal).sort((a, b) => (Math.abs(a.x - at.x) + Math.abs(a.y - at.y)) - (Math.abs(b.x - at.x) + Math.abs(b.y - at.y)));
                tile = options[0] ?? null;
            }
            if (tile) events.push(...this.exec(deployCommand(new Deploy(side, id, tile))));
        }
        void this.play(events);
    }

    // ================= playing events back (Main.Play) =================

    private makePiece(id: string, side: Side): THREE.Object3D {
        const g = this.gltf.get(id);
        const view = pieceModel(id, side, g ? instance(g, this.anims) : null, this.anims);
        useLightSpecular([view], this.specs);
        return view;
    }

    private async play(list: MatchEvent[]): Promise<void> {
        const gen = this.gen;
        const events = list as AnyMatchEvent[];
        this.busy = true;
        highlight(null, false); // before events: setStone uses the same overlay slot
        this.selected = null;
        this.targets.clear();
        this.deployPick = null;
        this.markers.clear();
        const board = this.board!;
        const W = (c: Coord) => toWorld(c);
        const up = (c: Coord, y: number) => toWorld(c).add(new THREE.Vector3(0, y, 0));
        const shown = new Set<AnyMatchEvent>(); // victims already felled inside an attack animation
        const vfx = (k: Parameters<Vfx['play']>[0], at: THREE.Vector3) => this.vfx?.play(k, at);

        for (const e of events) {
            if (gen !== this.gen) return;
            switch (e.type) {
                case 'PieceDeployed': {
                    const view = this.makePiece(e.definitionId, e.side);
                    view.position.copy(W(e.at));
                    board.add(view);
                    this.views.set(e.pieceId, view);
                    this.sides.set(e.pieceId, e.side);
                    if (this.state.phase === MatchPhase.Play) vfx('dust', view.position); // not in hidden deployment: it'd give the tile away
                    break;
                }
                case 'PieceRecalled': {
                    const gone = this.views.get(e.pieceId);
                    this.views.delete(e.pieceId);
                    this.sides.delete(e.pieceId);
                    if (gone) { releaseModel(gone, this.anims); gone.removeFromParent(); }
                    break;
                }
                case 'PiecePulled':
                    await this.attacks.pull(this.views.get(e.pullerId)!, this.views.get(e.pieceId)!, W(e.to));
                    break;
                case 'BreathAttack':
                    await this.attacks.breathe(this.views.get(e.attackerId)!, e.tiles.map(W), async () => {
                        await Promise.all(e.tiles.map((t) => { vfx('fire', up(t, 0.1)); return this.flashTile(t, 'capture'); })); // tiles light as the fire lands
                    });
                    break;
                case 'PieceRose': { // its old view already fell with the capture; a fresh one pulls itself together
                    const risen = this.makePiece(e.definitionId, e.side);
                    risen.position.copy(W(e.at));
                    risen.scale.setScalar(0.01);
                    board.add(risen);
                    this.views.set(e.pieceId, risen);
                    this.sides.set(e.pieceId, e.side);
                    vfx('smoke', risen.position);
                    await this.tw.run(0.3 * PACE, (t) => risen.scale.setScalar(0.01 + 0.99 * t), 'back', 'out');
                    break;
                }
                case 'RangedAttack': {
                    const kill = events.find((c) => c.type === 'PieceCaptured' && c.at.equals(e.at) && c.capturedById === e.attackerId) as Extract<AnyMatchEvent, { type: 'PieceCaptured' }> | undefined;
                    if (kill) shown.add(kill);
                    await this.attacks.shoot(this.views.get(e.attackerId)!, W(e.at), async () => {
                        vfx('sparks', up(e.at, 0.3));
                        if (kill) await this.fall(kill.pieceId);
                    });
                    break;
                }
                case 'PieceDamaged': {
                    const ranged = events.some((r) => r.type === 'RangedAttack' && r.attackerId === e.attackerId && r.at.equals(e.at));
                    const burnt = events.some((b) => b.type === 'BreathAttack' && b.attackerId === e.attackerId && b.tiles.some((t) => t.equals(e.at)));
                    if (ranged || burnt) break;
                    await this.attacks.strike(this.views.get(e.attackerId)!, W(e.at), false, async () => { vfx('sparks', up(e.at, 0.3)); });
                    break;
                }
                case 'ZoneTriggered':
                    vfx('smoke', W(e.at));
                    await this.flashTile(e.at, 'zoneFired');
                    break;
                case 'PerkTaken': {
                    const pv = this.perkViews.get(e.at.key);
                    if (pv) {
                        this.perkViews.delete(e.at.key);
                        const s0 = pv.scale.x;
                        void this.tw.run(0.25, (t) => pv.scale.setScalar(s0 + (0.01 - s0) * t)).then(() => { releaseModel(pv, this.anims); pv.removeFromParent(); });
                    }
                    if (e.perk === 'ManaShrine') {
                        vfx('mana', W(e.at));
                        await this.flashTile(e.at, 'mana');
                    }
                    break;
                }
                case 'PieceStoned': {
                    const v = this.views.get(e.pieceId)!;
                    void setStone(v, e.stone);
                    vfx('dust', v.position);
                    break;
                }
                case 'PieceHealed':
                    vfx('heal', W(e.at));
                    await this.flashTile(e.at, 'heal');
                    break;
                case 'BountyCashed': // the capture paid out a bounty: gold-and-mana pop on the tile
                    vfx('mana', W(e.at));
                    vfx('sparks', up(e.at, 0.3));
                    await this.flashTile(e.at, 'mana');
                    break;
                case 'PieceMoved': {
                    const mover = this.views.get(e.pieceId)!;
                    // a capturing move by a piece with its own attack (orb, saber): strike first, the victim falls, then move in
                    const takes = events.find((c) => c.type === 'PieceCaptured' && c.at.equals(e.to) && c.capturedById === e.pieceId) as Extract<AnyMatchEvent, { type: 'PieceCaptured' }> | undefined;
                    if (takes && Attacks.hasCustomAttack(mover)) {
                        shown.add(takes);
                        await this.attacks.strike(mover, W(e.to), true, () => this.fall(takes.pieceId));
                    }
                    if (gen !== this.gen) return;
                    await this.hop(mover, W(e.to));
                    break;
                }
                case 'PiecePromoted': { // swap the pawn's model for the new piece's, in place
                    const old = this.views.get(e.pieceId)!;
                    const replacement = this.makePiece(e.definitionId, this.sides.get(e.pieceId)!);
                    replacement.position.copy(old.position);
                    releaseModel(old, this.anims);
                    old.removeFromParent();
                    board.add(replacement);
                    this.views.set(e.pieceId, replacement);
                    break;
                }
                case 'PieceCaptured':
                    if (!shown.has(e)) await this.fall(e.pieceId);
                    break;
                default:
                    break;
            }
        }
        if (gen !== this.gen) return;

        // hidden deployment: only the side at the screen sees its own pieces until play starts
        const viewer = this.viewer;
        for (const [id, view] of this.views) view.visible = this.state.phase === MatchPhase.Play || this.sides.get(id) === viewer;

        this.showDeployTiles();
        this.hand.unlock();
        const ended = events.find((x) => x.type === 'MatchEnded') as Extract<AnyMatchEvent, { type: 'MatchEnded' }> | undefined;
        if (ended) this.finished(ended.result);
        this.busy = false;
        this.refreshHud();
    }

    /** a captured piece shrinks away */
    private async fall(pieceId: number): Promise<void> {
        const victim = this.views.get(pieceId);
        if (!victim) return;
        this.views.delete(pieceId);
        this.vfx?.play('smoke', victim.position.clone());
        const s0 = victim.scale.x;
        await this.tw.run(0.2 * PACE, (t) => victim.scale.setScalar(s0 + (0.01 - s0) * t));
        releaseModel(victim, this.anims);
        victim.removeFromParent();
    }

    /** the tile glows (red = shadow zone fired, blue = mana, gold = heal), holds while the effect plays, then fades */
    private async flashTile(at: Coord, kind: MarkerKind): Promise<void> {
        const material = markerMaterial(kind, true); // its own copy, so the fade is per flash
        const flash = marker(material);
        flash.position.add(toWorld(at)).add(new THREE.Vector3(0, 0.01, 0)); // above move markers
        this.board!.add(flash);
        const full = material.opacity;
        void this.tw.seq([
            () => this.tw.run(0.1, (t) => { material.opacity = full * 0.85 * t; }),
            () => this.tw.wait(0.9),
            () => this.tw.run(0.5, (t) => { material.opacity = full * 0.85 * (1 - t); }),
        ]).then(() => { flash.removeFromParent(); material.dispose(); });
        await this.tw.wait(0.35); // the strike plays while it's lit
    }

    /**
     * A piece moving to a tile: a smooth glide with a slight lift. Time grows with distance, so long moves read as
     * travel rather than a jump.
     */
    private async hop(view: THREE.Object3D, target: THREE.Vector3): Promise<void> {
        const start = view.position.clone();
        const tiles = start.distanceTo(target);
        const seconds = Math.min(0.45 + 0.12 * tiles, 1.3);
        const lift = Math.min(0.1 + 0.025 * tiles, 0.22);
        await this.tw.run(seconds, (t) => {
            view.position.lerpVectors(start, target, t);
            view.position.y += Math.sin(t * Math.PI) * lift;
        }, 'sine', 'inOut');
        this.vfx?.play('dust', target.clone()); // landing puff
    }

    // ================= admin powers =================

    /**
     * The admin panel's powers. Alone everything works. Online the match is rebuilt by every client from the same
     * commands, so a result or a take-back can't be forced there: only my own moves, the CPU (when I'm the sim and
     * run it), ending the match (sim) and my own saved medals.
     */
    cheats(): Cheat[] {
        if (this.ctx.watching || this.ended) return [];
        const out: Cheat[] = [];
        const alone = this.mode !== 'online', sim = this.ctx.isSim();
        const hasCpu = this.mode === 'cpu' || (this.mode === 'online' && this.botSide !== null);
        if (alone) {
            out.push(
                { id: 'win', label: 'Win now', hint: 'Ends this board with me as the winner (vs the CPU it counts for medals)', act: () => this.cheatEnd(true) },
                { id: 'lose', label: 'Lose now', hint: 'Ends this board with me losing (vs the CPU it costs medals)', act: () => this.cheatEnd(false) },
                { id: 'undo', label: 'Take back my move', hint: 'Undoes my last move (and the CPU\'s answer to it)', act: () => this.cheatUndo() },
            );
        }
        out.push({ id: 'best', label: 'Play the best move for me', hint: 'The CPU thinks for me and plays my turn', act: () => { void this.cheatBestMove(); } });
        if (hasCpu && (alone || sim)) {
            out.push({ id: 'dumb', label: 'CPU plays random moves', hint: 'The CPU stops thinking and plays any legal move', on: () => this.cheatDumb, act: () => { this.cheatDumb = !this.cheatDumb; } });
        }
        if (!alone && sim) out.push({ id: 'end', label: 'End the match', hint: 'Everyone goes back to the lobby now', act: () => this.ctx.end() });
        const road = this.rules.road, last = road.steps[road.steps.length - 1]!;
        out.push(
            { id: 'realm', label: 'Reach the next realm', hint: 'Sets my medals to what the next realm on the road needs', act: () => this.cheatMedals(road.next(this.profile.medals)?.medals ?? this.profile.medals) },
            { id: 'medals', label: 'Max medals', hint: `Every realm reached (${last.medals} medals)`, act: () => this.cheatMedals(Math.max(this.profile.medals, last.medals)) },
            { id: 'reset', label: 'Reset medals', hint: 'Back to 0 medals and the first realm', act: () => this.cheatMedals(0) },
        );
        if (alone) {
            out.push({
                id: 'realms', label: 'Every realm open', hint: 'Lets me pick any realm on the main page, whatever my medals',
                on: () => this.allRealmsOpen,
                act: () => { this.allRealmsOpen = !this.allRealmsOpen; if (this.screen === 'home') void this.showHome(); },
            });
        }
        return out;
    }

    /** alone: end the board now with me winning or losing (medals change vs the CPU; no win goes to my stats) */
    private cheatEnd(win: boolean): void {
        if (this.mode === 'online' || this.screen !== 'match' || this.over) { toast('No board is being played right now', 2000); return; }
        const me = this.mode === 'cpu' ? Side.White : this.acting ?? this.state.toMove;
        const other = me === Side.White ? Side.Black : Side.White;
        const result = new MatchResult(win ? me : other, 'admin');
        // a CPU turn or an animation in flight is dropped
        this.gen++;
        this.busy = false; this.cpuThinking = false; this.oppActing = false;
        this.promotion = null; this.handoff = null;
        this.hand.unlock();
        this.forfeit = result;
        if (this.mode === 'cpu') { this.profile = this.profile.afterCpuMatch(result, Side.White, this.rules); this.saveProfile(); }
        this.clearSelection();
    }

    /** alone: back to before my last move (vs the CPU, its answer goes too), replayed from the commands */
    private cheatUndo(): void {
        if (this.mode === 'online' || this.screen !== 'match' || this.busy || this.promotion || this.handoff) { toast('Wait for the board to settle first', 2000); return; }
        for (let n = this.commands.length - 1; n > 0; n--) {
            let st: MatchState;
            try { st = replay({ setup: this.setup, commands: this.commands.slice(0, n) }, this.lib); } catch { return; }
            if (st.phase !== MatchPhase.Play) break;   // that would undo the deployment: nothing played to take back
            if (this.mode === 'cpu' && st.toMove !== Side.White) continue;
            this.state = st;
            this.commands = this.commands.slice(0, n);
            this.forfeit = null;
            this.clearSelection();
            this.hand.unlock();
            this.rebuildPieces();
            void this.restorePerks();
            if (this.mode === 'hotseat') this.rig.faceSide(st.toMove);
            this.refreshHud();
            return;
        }
        toast('No move to take back yet', 2000);
    }

    /** the bonus tiles a take-back brought back (rebuildPieces only removes the ones taken) */
    private async restorePerks(): Promise<void> {
        const gen = this.gen, board = this.board, st = this.state.stadium;
        if (!board) return;
        for (let x = 0; x < st.width; x++) for (let y = 0; y < st.height; y++) {
            const c = new Coord(x, y), p = this.state.perks.get(c);
            if (!p || this.perkViews.has(c.key)) continue;
            const view = await perkModel(p as PerkName, this.anims);
            if (gen !== this.gen || this.board !== board || this.perkViews.has(c.key)) { releaseModel(view, this.anims); if (gen !== this.gen || this.board !== board) return; continue; }
            view.position.add(toWorld(c));
            if (y >= st.height / 2) view.rotation.y = Math.PI;
            useLightSpecular([view], this.specs);
            board.add(view);
            this.perkViews.set(c.key, view);
        }
    }

    /** my turn, played by the CPU's search (alone or online: it's my own move) */
    private async cheatBestMove(): Promise<void> {
        if (!this.myTurn || this.busy || this.promotion || this.handoff || this.state.phase !== MatchPhase.Play) { toast('Only on my turn, once the pieces are deployed', 2000); return; }
        const gen = this.gen, side = this.state.toMove;
        this.clearSelection();
        this.busy = true;
        this.refreshHud();
        const res = await this.askCpu({ kind: 'action', log: { setup: this.setup, commands: this.commands.slice() }, side, budgetMs: 1200 });
        if (gen !== this.gen || this.ended) return;
        this.busy = false;
        if (res.kind !== 'action' || this.over || this.state.toMove !== side) { this.refreshHud(); return; }
        void this.play(this.execLocal(res.command));
    }

    /** a random legal move for the CPU (the "random moves" power); null = it has none, so let it think */
    private randomAction(side: Side): CpuResponse | null {
        const moves = this.state.legalMoves();
        const m = moves[Math.floor(Math.random() * moves.length)];
        return m ? { id: 0, kind: 'action', command: moveCommand(side, m), depth: 0 } : null;
    }

    /** set my saved medals (written through the profile's own JSON) and redraw the main page if it's up */
    private cheatMedals(medals: number): void {
        this.profile = this.profile.with({ medals: Math.max(0, Math.floor(medals)) });
        this.saveProfile();
        toast(`Medals: ${this.profile.medals}`, 1800);
        if (this.screen === 'home') void this.showHome();
    }

    // ================= the end =================

    private finished(result: MatchResult): void {
        if (this.mode === 'online') {
            if (this.overAt === null) this.overAt = this.time;
            if (!this.statsSent && !this.ctx.watching && this.mySide && result.winner === this.mySide) {
                this.statsSent = true;
                this.ctx.stats({ wins: 1, w_chess: 1 });
            }
            return;
        }
        if (this.mode !== 'cpu') return;
        // medals change when a human-vs-CPU match ends (the human is always White)
        this.profile = this.profile.afterCpuMatch(result, Side.White, this.rules);
        this.saveProfile();
        if (result.winner === Side.White) this.ctx.stats({ wins: 1, w_chess: 1 });
    }

    // ================= HUD (UpdateHud) =================

    private statusText(): string {
        const result = this.forfeit ?? this.state.result;
        const deploying = this.state.phase === MatchPhase.Deployment;
        const name = (s: Side) => this.mode === 'online' ? this.ctx.nameOf(this.sideIds[s]) || s : s;
        if (result) {
            if (result.winner === null) return result.reason ? `Draw (${result.reason})` : 'Draw';
            if (this.mode === 'cpu') return result.winner === Side.White ? 'You win' : 'The CPU wins';
            if (this.mode === 'online') {
                const why = this.forfeit ? `${this.forfeit.reason}. ` : '';
                return why + (result.winner === this.mySide ? 'You win' : `${name(result.winner)} wins`);
            }
            return `${result.winner} wins`;
        }
        if (this.mode === 'online') {
            if (deploying) {
                const a = this.mySide;
                if (!a) return 'Both sides are deploying...';
                if (this.state.isReady(a)) return `Waiting for ${name(a === Side.White ? Side.Black : Side.White)} to deploy...`;
                return '';
            }
            if (this.cpuThinking) return 'CPU is thinking...';
            if (this.state.toMove === this.mySide) return 'Your move';
            return `${name(this.state.toMove)} to move`;
        }
        if (deploying) return ''; // the Ready button, handoff screen and cards say who's deploying
        if (this.cpuThinking) return 'CPU is thinking...';
        if (this.mode === 'cpu') return '';
        return `${this.state.toMove} to move`;
    }

    private refreshHud(): void {
        if (this.ended) return;
        if (this.screen !== 'match') {
            chessStore.setState({ ...initialHud(), screen: this.screen });
            return;
        }
        const st = this.state;
        const deploying = st.phase === MatchPhase.Deployment;
        const acting = this.acting;
        const over = this.over;
        const canAct = this.myTurn && !this.cpuToMove;

        let palette: PaletteTier[] | null = null;
        if (acting) {
            const tiers = new Map<number, PieceDefinition[]>();
            for (const d of this.lib.all) { const l = tiers.get(d.tier) ?? []; l.push(d); tiers.set(d.tier, l); }
            palette = [...tiers.keys()].sort((a, b) => a - b).map((tier) => {
                const defs = tiers.get(tier)!.slice().sort((a, b) => a.cost - b.cost || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
                const shown = defs.find((d) => d.id === this.deployPick)?.id ?? null;
                return {
                    tier: Tiers.name(tier), shown,
                    items: defs.map((d) => ({
                        id: d.id, label: `${d.name}  (${d.cost})`, desc: d.description,
                        disabled: over || !canAct || d.cost > st.mana(acting) || (d.royal && !deploying),
                    })),
                };
            });
        }
        const cardSide = this.mode === 'cpu' ? Side.White : this.mode === 'online' ? (this.mySide ?? st.toMove) : acting ?? st.toMove;
        const pieces: PieceCard[] = st.pieces.filter((p) => p.side === cardSide).sort((a, b) => a.id - b.id).map((p) => ({
            key: p.id, name: p.definition.name, desc: p.definition.description, hp: p.hp, maxHp: p.maxHp, stone: p.stone,
            lines: [...p.definition.abilities.map((id) => id === 'stone_skin' ? (p.stone ? 'STONE (immune)' : 'Stone skin: ready')
                : id === 'reassemble' ? (p.risen ? 'Risen (last life)' : 'Rises once')
                    : id.split('_').map((w) => w[0]!.toUpperCase() + w.slice(1)).join(' ')), ...(p.definition.royal ? ['Royal'] : [])],
        }));
        const readyShown = deploying && !!acting && !st.isReady(acting) && !over;
        const readyError = readyShown ? st.readyError(acting!) : null;
        chessStore.setState({
            screen: 'match',
            status: this.statusText(),
            palette,
            ready: readyShown ? { text: readyError ?? `Ready (${acting})`, disabled: readyError !== null } : null,
            standardArmy: readyShown,
            cards: { side: cardSide.toUpperCase(), mana: st.mana(cardSide), bounties: st.bounties(cardSide), pieces },
            handoff: this.handoff,
            promotion: this.promotion ? this.promotion.map((m) => { const d = this.lib.get(m.promotion!); return { id: d.id, name: d.name, desc: d.description }; }) : null,
            keys: this.mode !== 'online' && !!this.engine?.input.touch && (navigator.maxTouchPoints > 0),
            note: this.overAt !== null ? chessStore.getState().note : this.mode === 'online' && this.mySide && deploying ? `You play ${this.mySide}` : '',
        });
    }
}

