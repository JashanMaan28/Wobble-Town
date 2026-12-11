// Wobble Defense in play: one scene that is both the hub (walk the map, pick what to play, summon, train) and
// the match (place units where you aim, upgrade them, hold the gate). The rules are all in core/; this file
// ties them to the engine, the network and the HUD.
//
// Online, the sim runs the match (core/sim) and sends snapshots ten times a second; everyone else mirrors
// them into a State of their own (net/mirror) and sends their commands to the sim. Alone, I am the sim.

import * as THREE from 'three';
import { CameraRig, Character, Effects, MaterialLib, Sky, WALK, World, type Engine, type QualitySpec, type QualityTier, type Scene, type TouchButton } from '../../engine';
import type { Cheat, MatchContext } from '../types';
import type { Json } from '../../../shared/protocol';
import { applyCommand, isCommand, statsFor, type Command } from './core/commands';
import { TARGET_MODES, type ModifierDef, type TargetMode } from './core/defs';
import { canPlace, capOf, hillAt, placeCost, upgradeCost } from './core/placement';
import { refund } from './core/economy';
import { resolveRules } from './core/rules';
import { createState, step } from './core/sim';
import { isCurve } from './core/curve';
import type { MatchEvent, Placed, State } from './core/state';
import { MAX_LEVEL, MAX_STARS, levelsOf, maxLevel } from './core/stats';
import { CATALOG, ENEMIES, UNITS, WORLDS, actOf, worldOf } from './content/index';
import { MASTERY } from './content/mastery';
import { MODIFIERS } from './content/modifiers';
import { applyMatch } from './meta/rewards';
import { HARD, NORMAL, actOpen, challengesOpen, infiniteOpen } from './meta/progress';
import { challengeKey, challenges } from './meta/rotation';
import { newOwned, readSave, writeSave, SAVE_KEY, type Save } from './meta/save';
import { summon } from './meta/summon';
import { awaken, buyWithEchoes, choosePerk, goldToNext, loadoutOf, rerollTrait, setTeam, train } from './meta/units';
import { addPlayer, applySnapshot, snapshot, takeOver } from './net/mirror';
import { cleanTeam, isMsg, type Msg, type PlayerInfo, type Selection, type Snapshot } from './net/protocol';
import { ReplyGate, cleanSay, cleanSel, newEndView, observeSnap, rateOk, settleEnd, type EndView } from './net/verify';
import { SIM_DT } from './sim/autoplayer';
import { defaultSel, defenseActions, defenseHud, initialHud, type CardView, type SlotView } from './store';
import { AUTO_KEY, abilityDue, dpsOf, newFlags, pickUpgrade, readAuto, rowOf, skipDue, treeFull, upgradesWithin, type AutoSettings } from './manager';
import { HILL_H, buildMap, type MapView } from './view/mapView';
import { ChalkFx } from './view/chalk';
import { setTree, setTreeLevel, setLevelParts, setZzz, enemyModel, setPips, unitModel, loadAllUnitArt, loadAllEnemyArt, unitArtLoaded, playClip, playEnemyClip, setUnitState, stepEnemy, type EnemyModel, type UnitModel } from './view/models';
import type { UnitClip } from './view/anim';

/** how far from my character I may place or pick a unit */
export const REACH = 26;
const SNAP_EVERY = 0.1;
const AV_EVERY = 1 / 12;
const HUD_EVERY = 1 / 8;
const FLY_Y = 5;
const MAX_REMOTES = 3;
const ELEMENT_COL: Record<string, string> = { fire: '#ff7a3a', frost: '#a5d8ff', storm: '#ffe24a', shadow: '#b197fc', light: '#fff3bf', void: '#cc5de8', none: '#ffffff' };

interface Remote { ch: Character; x: number; y: number; z: number; yaw: number; s: number; seen: number }
interface Tracer { m: THREE.Mesh; t: number }

const num = (v: unknown): v is number => typeof v === 'number' && isFinite(v);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export class DefenseMatch implements Scene {
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(60, 1, 0.5, 3000);
    world = new World();
    private lib = new MaterialLib();
    private rig = new CameraRig();
    private engine: Engine | null = null;
    private sky: Sky | null = null;
    private fx: Effects | null = null;
    private chalk: ChalkFx | null = null;
    private sun = new THREE.DirectionalLight('#fff3dc', 2.2);
    private hemi = new THREE.HemisphereLight('#eaf6ff', '#7a6f8a', 1.1);
    private fog = new THREE.Fog('#ffe4ee', 160, 520);
    private mapRoot = new THREE.Group();
    private viewRoot = new THREE.Group();
    private map: MapView | null = null;
    private worldId = '';
    me: Character | null = null;
    private remotes = new Map<string, Remote>();
    private offs: (() => void)[] = [];
    private buttons: TouchButton[] = [];
    save: Save;
    private sel: Selection = defaultSel();
    /** the teams of everyone in the room, from their hellos (and mine) */
    private infos = new Map<string, PlayerInfo>();

    /** the match being played (mine as the sim, or a mirror of the sim's) */
    state: State | null = null;
    private ended = false;
    private acc = 0;
    private snapT = 0;
    private unitsChanged = false;
    private evBuf: MatchEvent[] = [];
    private matchStart = 0;
    /** what I (a guest) saw of the match, to check the sim's result against (see net/verify) */
    private view: EndView | null = null;
    /** the sim's "say" only answers a command I sent; a Mythic toast once a while per peer */
    private replies = new ReplyGate();
    private mythicAt = new Map<string, number>();

    private units = new Map<number, UnitModel & { level: number; fighterOut?: boolean; asleep?: boolean }>();
    /** clips the sim's events asked for, played when the unit is next drawn (a placed unit has no view yet) */
    private clipQueue = new Map<number, UnitClip[]>();
    private enemies = new Map<number, EnemyModel>();
    private tracers: Tracer[] = [];
    private tracerGeo = new THREE.CylinderGeometry(0.08, 0.08, 1, 5);
    private ghost = new THREE.Group();
    private ghostDisc!: THREE.Mesh;
    private ghostRange!: THREE.Mesh;
    private ghostOk = false;
    private aim = { x: 0, z: 0, ok: false };
    private mouse = { x: 0, y: 0, in: false };
    private ray = new THREE.Raycaster();
    private picked = -1;
    private cardUid = -1;
    /** the unit manager's autopilot, its per-unit switches for this match, and its pacing */
    private auto: AutoSettings;
    private flags = newFlags();
    private autoT = 0;
    /** the wave auto-skip last voted in (it votes once a wave: see skipDue) */
    private skipWave = -1;
    /** the manager's "show me": the camera looks at this unit for a moment */
    private peek: { uid: number; t: number } | null = null;

    private avT = 0;
    private hudT = 0;
    private msgId = 0;
    private t = 0;
    private gone = false;
    private dirty = false;
    private savedAt = 0;
    private minutes = 0;
    /** admin powers that stay on (see cheats()), and whether this match used any (then it adds no wins or kills to my stats) */
    private cheatGod = false;
    private cheatFast = false;
    private cheated = false;
    private readonly tmp = { x: 0, z: 0 };
    private readonly v3 = new THREE.Vector3();
    private readonly v2 = new THREE.Vector2();
    private readonly plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

    constructor(private ctx: MatchContext) {
        this.save = readSave(ctx.load(SAVE_KEY));
        this.auto = readAuto(ctx.load(AUTO_KEY));
        this.scene.add(this.hemi);
        this.sun.castShadow = true;
        Object.assign(this.sun.shadow.camera, { left: -80, right: 80, top: 80, bottom: -80, near: 1, far: 400 });
        this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.05;
        this.scene.add(this.sun); this.scene.add(this.sun.target);
        this.scene.fog = this.fog;
        this.scene.add(this.mapRoot); this.scene.add(this.viewRoot);
        this.infos.set(ctx.me, { id: ctx.me, name: ctx.nameOf(ctx.me), team: loadoutOf(this.save) });
        if (ctx.mesh) this.offs.push(ctx.mesh.on('message', (from, d) => this.onMessage(from, d)));
        this.wireActions();
    }

    private get isSim(): boolean { return !this.ctx.mesh || this.ctx.isSim(); }

    // ---------- the Scene ----------
    enter(engine: Engine): void {
        this.engine = engine;
        this.sky = new Sky(this.scene);
        this.fx = new Effects(this.scene);
        this.chalk = new ChalkFx(this.viewRoot);
        this.buildGhost();
        this.loadWorld(this.sel.world);
        this.onQuality(engine.quality, engine.spec);
        const inp = engine.input;
        this.offs.push(inp.pushBindings({
            dSlot1: ['Digit1'], dSlot2: ['Digit2'], dSlot3: ['Digit3'], dSlot4: ['Digit4'], dSlot5: ['Digit5'], dSlot6: ['Digit6'],
            dCancel: ['KeyQ'], dUpgrade: ['KeyF'], dSell: ['KeyX'], dTarget: ['KeyR'], dSkip: ['KeyG'], dHarvest: ['KeyC'], dSummon: ['KeyV'], dManage: ['KeyM'],
        }));
        inp.wantLock = false;
        inp.touch.showBuiltIn('use', false);
        this.buttons.push(inp.touch.addButton({ action: 'dPlace', label: 'PLACE', big: true }));
        this.buttons.push(inp.touch.addButton({ action: 'dSkip', label: 'SKIP' }));
        const cv = engine.canvas;
        const move = (e: PointerEvent): void => { if (e.pointerType === 'mouse') { this.mouse.x = e.clientX; this.mouse.y = e.clientY; this.mouse.in = true; } };
        const leave = (): void => { this.mouse.in = false; };
        cv.addEventListener('pointermove', move); cv.addEventListener('pointerleave', leave);
        this.offs.push(() => { cv.removeEventListener('pointermove', move); cv.removeEventListener('pointerleave', leave); });
        this.rig.dist = this.rig.distT = 34; this.rig.pitch = 0.72; this.rig.snap();
        defenseHud.setState({ ...initialHud(), on: true, auto: this.auto, save: this.save, sel: this.sel, host: this.isSim, touch: !!engine.input.touch.stick && 'ontouchstart' in window });
        this.say(this.save.played ? 'Pick an act in Play, or walk the map' : 'Welcome to Wobble Defense! Pick Petal Road in Play to begin');
    }

    exit(): void { /* dispose() does it */ }

    onQuality(_q: QualityTier, spec: QualitySpec): void {
        const sz = spec.shadowSize;
        this.sun.castShadow = spec.shadows;
        if (this.sun.shadow.mapSize.x !== sz) { this.sun.shadow.mapSize.set(sz, sz); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; }
    }

    bloom(): readonly [number, number] { return [0.4, 0.85]; }

    // ---------- the Match ----------
    start(): void {
        void loadAllUnitArt(UNITS.values());   // units placed before it arrives are boxes until then
        void loadAllEnemyArt(ENEMIES.values());   // so are enemies that come in before theirs
        this.hello();
    }

    onPeerLeft(id: string): void {
        this.dropRemote(id);
        this.infos.delete(id);
        this.syncHub();
    }

    onSimChange(_sim: string, mine: boolean): void {
        if (mine && this.state && !this.ended) {
            takeOver(this.state);
            this.say('You are running the match now');
        }
        defenseHud.setState({ host: this.isSim });
        if (mine) this.broadcast({ t: 'sel', sel: this.sel });
    }

    onWatcher(id: string): void {
        this.send({ t: 'sel', sel: this.sel }, id);
        if (this.state && !this.ended) {
            this.send({ t: 'go', sel: this.sel, seed: 0, players: this.state.players.map((p) => ({ id: p.id, name: p.name, team: p.team })) }, id);
            this.send(snapshot(this.state, true, []), id);
        }
    }

    // ---------- the map ----------
    private loadWorld(id: string): void {
        if (id === this.worldId || !this.engine) return;
        const w = worldOf(id);
        if (!w) return;
        this.worldId = id;
        // throw the old map away, characters included (they collide with its world)
        for (const r of [...this.remotes.keys()]) this.dropRemote(r);
        this.me?.dispose(); this.me = null;
        this.mapRoot.clear();
        this.world.dispose();
        this.world = new World();
        this.world.groundY = 0;
        this.map = buildMap(w, this.world, this.lib, this.mapRoot, this.engine.quality === 'low');
        this.world.flush(this.mapRoot);
        const L = w.look, sky = this.sky;
        if (sky) { sky.top.set(L.sky[0]); sky.bottom.set(L.sky[1]); sky.starOpacity = w.id === 'neon' ? 0.6 : 0; }
        this.fog.color.set(L.fog);
        this.hemi.intensity = w.id === 'neon' ? 0.75 : 1.1;
        this.sun.intensity = w.id === 'neon' ? 1.2 : 2.2;
        const [sx, sz] = w.map.spawn;
        this.me = new Character({
            parent: this.scene, world: this.world, avatar: this.ctx.myAvatar, name: this.ctx.nameOf(this.ctx.me),
            spawn: (_ch, out) => out.set(sx, 0.3, sz),
            hooks: { land: () => this.engine?.sound.land(), step: () => this.engine?.sound.step() },
        });
        this.me.place(sx, 0.3, sz, Math.PI);
        this.rig.snap();
    }

    private buildGhost(): void {
        const L = this.lib;
        this.ghostDisc = new THREE.Mesh(L.own(new THREE.CylinderGeometry(1.3, 1.3, 0.3, 24)), L.own(new THREE.MeshBasicMaterial({ color: '#51cf66', transparent: true, opacity: 0.6 })));
        this.ghostDisc.position.y = 0.2;
        this.ghostRange = new THREE.Mesh(L.own(new THREE.RingGeometry(0.96, 1, 64)), L.own(new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.7, side: THREE.DoubleSide })));
        this.ghostRange.rotation.x = -Math.PI / 2; this.ghostRange.position.y = 0.3;
        this.ghost.add(this.ghostDisc, this.ghostRange);
        this.ghost.visible = false;
        this.scene.add(this.ghost);
        for (let i = 0; i < 48; i++) {
            const m = new THREE.Mesh(this.tracerGeo, this.lib.get('#ffffff', { emissive: '#ffffff', ei: 1.5, noShadow: true }));
            m.visible = false; m.castShadow = false;
            this.viewRoot.add(m);
            this.tracers.push({ m, t: 0 });
        }
    }

    // ---------- the hub ----------
    private wireActions(): void {
        const A = defenseActions;
        A.panel = (p) => { defenseHud.setState({ panel: p, unitPage: null }); this.engine?.sound.click(); };
        A.select = (sel) => this.choose(sel);
        A.start = () => this.startMatch();
        A.summon = (n) => this.doSummon(n);
        A.closeReveal = () => defenseHud.setState({ reveal: null });
        A.setTeam = (slot, id) => { setTeam(this.save, slot, id); this.saved(true); this.hello(); };
        A.train = (id, levels) => {
            let ok = false;
            for (let i = 0; i < levels; i++) { const u = this.save.units[id]; if (!u) break; const g = goldToNext(u); if (!g || !train(this.save, id, g)) break; ok = true; }
            if (ok) { this.engine?.sound.spawn(); this.saved(true); this.hello(); } else this.say('Not enough gold');
        };
        A.reroll = (id) => { const t = rerollTrait(this.save, id, Math.random); if (t) { this.engine?.sound.win(); this.saved(true); this.hello(); } else this.say('A reroll takes a Trait Crystal and 500 gold'); };
        A.awaken = (id) => { if (awaken(this.save, id)) { this.engine?.sound.win(); this.fx?.confetti(this.me?.x ?? 0, 2, this.me?.z ?? 0, 120); this.saved(true); this.hello(); } else this.say('Not ready to awaken yet'); };
        A.perk = (id, tier, p) => { if (choosePerk(this.save, id, tier, p)) { this.engine?.sound.click(); this.saved(true); this.hello(); } };
        A.buyEcho = (id) => { if (buyWithEchoes(this.save, id)) { this.engine?.sound.win(); this.saved(true); this.hello(); } else this.say('Not enough Echoes'); };
        A.unitPage = (id) => defenseHud.setState({ unitPage: id });
        A.pick = (slot) => this.pickSlot(slot);
        A.place = () => this.tryPlace();
        A.upgrade = () => this.cardCmd('upgrade');
        A.sell = () => this.cardCmd('sell');
        A.harvest = () => this.cardCmd('collect');
        A.callAj = () => this.cardCmd('summon');
        A.target = (mode) => this.cardCmd('target', mode);
        A.closeCard = () => { this.cardUid = -1; defenseHud.setState({ card: null }); };
        A.skip = () => this.skip();
        A.manager = (open) => {
            const on = open ?? !defenseHud.getState().mgr;
            defenseHud.setState({ mgr: on });
            this.engine?.sound.click();
            this.syncMatch();
        };
        A.mUpgrade = (uid, max) => this.unitCmd(uid, max ? 'max' : 'upgrade');
        A.mSell = (uid) => this.unitCmd(uid, 'sell');
        A.mTarget = (uid, mode) => this.unitCmd(uid, 'target', mode);
        A.mHarvest = (uid) => this.unitCmd(uid, 'collect');
        A.mAbility = (uid) => this.unitCmd(uid, 'summon');
        A.mLocate = (uid) => { this.openCard(uid); this.peek = { uid, t: 2.5 }; };
        A.mAuto = (uid) => this.setFlag(uid, 'auto', !this.flags.auto.has(uid));
        A.mFocus = (uid) => this.setFlag(uid, 'focus', !this.flags.focus.has(uid));
        A.allAuto = (uids, on) => { for (const uid of uids) this.setFlag(uid, 'auto', on, true); this.engine?.sound.click(); this.syncMatch(); };
        A.allUpgrade = (uids) => this.upgradeAll(uids);
        A.allHarvest = (uids) => this.forMine(uids, (u) => u.stash >= 1, 'collect', 'No trees to harvest', (n) => `Harvested ${n} tree${n > 1 ? 's' : ''}`);
        A.allAbility = (uids) => {
            const s = this.state;
            if (s && s.phase !== 'run') { this.say('Wait for a wave'); return; }
            this.forMine(uids, (u) => !!u.stats.ability && u.abil <= 0 && u.active <= 0, 'summon', 'No abilities ready', (n) => `${n} abilit${n > 1 ? 'ies' : 'y'} called`);
        };
        A.allTarget = (uids, mode) => {
            this.forMine(uids, (u) => u.def.kind !== 'farm' && u.def.kind !== 'stash' && u.mode !== mode, 'target', 'They all target that already', null, mode);
        };
        A.allSell = (uids) => {
            if (uids.includes(this.cardUid)) { this.cardUid = -1; defenseHud.setState({ card: null }); }
            this.forMine(uids, () => true, 'sell', 'Nothing to sell', (n) => `Sold ${n} unit${n > 1 ? 's' : ''}`);
        };
        A.setAuto = (patch) => {
            this.auto = { ...this.auto, ...patch };
            this.ctx.save(AUTO_KEY, JSON.stringify(this.auto));
            defenseHud.setState({ auto: this.auto });
            this.autoT = 0;
            this.engine?.sound.click();
        };
        A.closeResults = () => this.backToHub();
    }

    /** tell the room my team (and so the sim, who needs it for the match) */
    private hello(): void {
        const team = loadoutOf(this.save);
        this.infos.set(this.ctx.me, { id: this.ctx.me, name: this.ctx.nameOf(this.ctx.me), team });
        if (this.ctx.mesh && !this.ctx.watching) this.broadcast({ t: 'hello', name: this.ctx.nameOf(this.ctx.me), team });
        this.syncHub();
    }

    private choose(sel: Selection): void {
        if (!this.isSim) { this.say('The host picks what to play'); return; }
        if (this.state && !this.ended) return;
        const why = this.cantPlay(sel);
        if (why) { this.say(why); return; }
        this.sel = sel;
        this.loadWorld(sel.world);
        this.broadcast({ t: 'sel', sel });
        this.syncHub();
        this.engine?.sound.click();
    }

    /** is this selection open to me? (null = yes) */
    private cantPlay(sel: Selection): string | null {
        const s = this.save;
        if (sel.mode === 'story') return sel.act && actOpen(s, sel.act, sel.hard) ? null : sel.hard ? 'Clear it on Normal first' : 'Clear the act before it first';
        if (sel.mode === 'infinite') return infiniteOpen(s, sel.world) ? null : 'Clear this world\'s last act to open Infinite';
        if (!challengesOpen(s)) return 'Clear Lantern Bridge (World 1, act 3) to open challenges';
        const now = Date.now(), c = challenges(now).find((x) => `${challengeKey(now)}:${x.slot}` === sel.challenge);
        return c ? null : 'That challenge has changed: pick it again';
    }

    private startMatch(): void {
        if (!this.isSim || (this.state && !this.ended)) return;
        const why = this.cantPlay(this.sel);
        if (why) { this.say(why); return; }
        this.hello();
        const players = [...this.infos.values()].filter((p) => p.team.length > 0);
        if (!players.some((p) => p.id === this.ctx.me)) { this.say('Put a unit on your team first'); return; }
        const seed = (Math.random() * 2 ** 31) | 0;
        this.broadcast({ t: 'go', sel: this.sel, seed, players });
        this.beginMatch(this.sel, seed, players);
    }

    private modsOf(sel: Selection): ModifierDef[] {
        const w = worldOf(sel.world);
        const ids = [w?.rule, ...sel.curses, sel.mode === 'challenge' ? sel.mod : null].filter((x): x is string => !!x);
        return ids.map((id) => MODIFIERS[id]).filter((m): m is ModifierDef => !!m);
    }

    private beginMatch(sel: Selection, seed: number, players: PlayerInfo[]): void {
        const w = worldOf(sel.world);
        if (!w) return;
        const act = sel.mode === 'infinite' ? null : sel.act ? actOf(sel.act)?.act ?? null : null;
        if (sel.mode !== 'infinite' && !act) return;
        this.sel = sel;
        this.loadWorld(sel.world);
        this.clearViews();
        this.state = createState({ world: w, act, hard: sel.hard, seed, rules: resolveRules(this.modsOf(sel)), catalog: CATALOG, players: players.map((p) => ({ id: p.id, name: p.name, team: p.team })) });
        this.ended = false; this.acc = 0; this.snapT = 0; this.unitsChanged = true; this.evBuf = []; this.cheated = false;
        this.view = newEndView(this.state.waves);
        this.matchStart = performance.now();
        this.picked = -1; this.cardUid = -1;
        this.flags = newFlags(); this.autoT = 0; this.skipWave = -1; this.peek = null;
        const title = act ? `${w.name} · ${act.name}${sel.hard ? ' · Hard' : ''}` : `${w.name} · Infinite`;
        defenseHud.setState({ screen: 'match', panel: null, results: null, card: null, picked: -1, sel, banner: { id: ++this.msgId, title, sub: 'Place units with 1-6 · the first wave comes in 20 s' } });
        this.engine?.sound.spawn();
        this.syncMatch();
    }

    private clearViews(): void {
        for (const v of this.units.values()) { v.root.removeFromParent(); for (const a of v.anims.values()) a.dispose(); }
        for (const v of this.enemies.values()) v.root.removeFromParent();
        this.units.clear(); this.enemies.clear(); this.clipQueue.clear();
        for (const t of this.tracers) { t.m.visible = false; t.t = 0; }
        this.chalk?.clear();
    }

    private backToHub(): void {
        this.state = null; this.ended = false;
        this.clearViews();
        this.picked = -1; this.cardUid = -1;
        this.ghost.visible = false;
        defenseHud.setState({ screen: 'hub', panel: 'play', results: null, match: null, card: null, slots: [], picked: -1, mgr: false, rows: [] });
        this.syncHub();
    }

    private doSummon(n: 1 | 10): void {
        if (defenseHud.getState().reveal) return;
        const pulls = summon(this.save, n, Date.now(), Math.random);
        if (!pulls) { this.say('Not enough gems'); this.engine?.sound.tone(180, 0.15, 'square', 0.04); return; }
        defenseHud.setState({ reveal: { id: ++this.msgId, pulls } });
        const best = Math.max(...pulls.map((p) => ['rare', 'epic', 'legendary', 'mythic'].indexOf(p.rarity)));
        const snd = this.engine?.sound;
        if (snd) {
            for (let i = 0; i < 5; i++) snd.noise(0.05, 0.05, 700 + i * 200, 3, i * 0.12);
            [523, 659, 784, 1046, 1318].slice(0, 2 + best).forEach((f, i) => snd.tone(f, 0.22, 'triangle', 0.07, null, 0.7 + i * 0.09));
            if (best >= 2) setTimeout(() => { if (!this.gone) snd.win(); }, 1200);
        }
        if (best >= 2 && this.me) this.fx?.confetti(this.me.x, 2, this.me.z, 80 + best * 40);
        if (best >= 3) this.broadcast({ t: 'mythic' });
        this.saved(true);
        this.hello();
    }

    // ---------- commands ----------
    private issue(cmd: Command): void {
        if (this.ctx.watching || !this.state || this.ended) return;
        if (this.isSim) {
            const r = applyCommand(this.state, cmd);
            if (!r.ok) { this.say(r.why); this.engine?.sound.tone(180, 0.12, 'square', 0.04); return; }
            this.unitsChanged = true;
            if (cmd.c === 'place' && r.uid) { this.cardUid = -1; }
        } else {
            this.replies.sent(performance.now());
            this.send({ t: 'cmd', cmd }, this.ctx.simId());
        }
    }

    private pickSlot(slot: number): void {
        if (!this.state) return;
        this.picked = this.picked === slot ? -1 : slot;
        if (this.picked >= 0) { this.cardUid = -1; defenseHud.setState({ card: null }); }
        defenseHud.setState({ picked: this.picked });
        this.engine?.sound.click();
    }

    private tryPlace(): void {
        const s = this.state;
        if (!s || this.picked < 0) return;
        if (!this.aim.ok) { this.say(`Stand closer: you can place within ${REACH} studs`); return; }
        const p = s.players.find((q) => q.id === this.ctx.me);
        if (!p) return;
        const chk = canPlace(s, p, this.picked, this.aim.x, this.aim.z);
        if (!chk.ok) { this.say(chk.why); this.engine?.sound.tone(180, 0.12, 'square', 0.04); return; }
        this.issue({ c: 'place', p: this.ctx.me, slot: this.picked, x: Math.round(this.aim.x * 10) / 10, z: Math.round(this.aim.z * 10) / 10 });
        this.engine?.sound.pop();
    }

    private cardCmd(c: 'upgrade' | 'sell' | 'target' | 'collect' | 'summon', mode?: TargetMode): void {
        this.unitCmd(this.cardUid, c, mode);
    }

    /** what the card's buttons (and the manager's) do to one unit; 'max' upgrades as far as my cash goes */
    private unitCmd(uid: number, c: 'upgrade' | 'max' | 'sell' | 'target' | 'collect' | 'summon', mode?: TargetMode): void {
        const s = this.state, u = s?.byUid.get(uid);
        if (!s || !u) return;
        if (u.owner !== this.ctx.me) { this.say('That one belongs to someone else'); return; }
        if (c === 'upgrade') { this.issue({ c: 'upgrade', p: this.ctx.me, uid: u.uid }); this.engine?.sound.tone(660, 0.1, 'triangle', 0.06, 990); }
        else if (c === 'max') {
            const cash = s.players.find((p) => p.id === this.ctx.me)?.cash ?? 0, n = upgradesWithin(s, u, cash).n;
            if (!n) { this.issue({ c: 'upgrade', p: this.ctx.me, uid: u.uid }); return; }   // says why
            for (let i = 0; i < n; i++) this.issue({ c: 'upgrade', p: this.ctx.me, uid: u.uid });
            this.engine?.sound.tone(660, 0.16, 'triangle', 0.07, 1320);
        }
        else if (c === 'collect' || c === 'summon') this.issue({ c, p: this.ctx.me, uid: u.uid });
        else if (c === 'sell') {
            this.issue({ c: 'sell', p: this.ctx.me, uid: u.uid });
            if (this.cardUid === u.uid) { this.cardUid = -1; defenseHud.setState({ card: null }); }
            this.engine?.sound.pop();
        }
        else {
            const next = mode ?? TARGET_MODES[(TARGET_MODES.indexOf(u.mode) + 1) % TARGET_MODES.length]!;
            this.issue({ c: 'target', p: this.ctx.me, uid: u.uid, mode: next });
            this.engine?.sound.click();
        }
        this.syncMatch();
    }

    /** one command for each of my units in `uids` that passes `ok`, then one sound and one line */
    private forMine(uids: number[], ok: (u: Placed) => boolean, c: 'collect' | 'summon' | 'target' | 'sell', none: string,
        done: ((n: number) => string) | null, mode?: TargetMode): void {
        const s = this.state;
        if (!s || this.ended) return;
        let n = 0;
        for (const uid of uids) {
            const u = s.byUid.get(uid);
            if (!u || u.owner !== this.ctx.me || !ok(u)) continue;
            this.issue(c === 'target' ? { c, p: this.ctx.me, uid, mode: mode ?? 'first' } : { c, p: this.ctx.me, uid });
            n++;
        }
        if (!n) { this.say(none); this.engine?.sound.tone(180, 0.12, 'square', 0.04); return; }
        if (c === 'sell') this.engine?.sound.pop(); else this.engine?.sound.click();
        if (done) this.say(done(n));
        this.syncMatch();
    }

    /** one level for every unit in `uids` I can pay for, cheapest first */
    private upgradeAll(uids: number[]): void {
        const s = this.state;
        if (!s || this.ended) return;
        let cash = s.players.find((p) => p.id === this.ctx.me)?.cash ?? 0, n = 0;
        const list = uids.map((uid) => s.byUid.get(uid)).filter((u): u is Placed => !!u && u.owner === this.ctx.me)
            .map((u) => ({ u, cost: upgradeCost(s, u) })).filter((x): x is { u: Placed; cost: number } => x.cost !== null)
            .sort((a, b) => a.cost - b.cost);
        if (!list.length) { this.say('All fully upgraded'); return; }
        for (const { u, cost } of list) {
            if (cost > cash) break;
            cash -= cost; n++;
            this.issue({ c: 'upgrade', p: this.ctx.me, uid: u.uid });
        }
        if (!n) { this.say(`Needs ${list[0]!.cost} cash`); this.engine?.sound.tone(180, 0.12, 'square', 0.04); return; }
        this.engine?.sound.tone(660, 0.16, 'triangle', 0.07, 1320);
        this.say(`Upgraded ${n} unit${n > 1 ? 's' : ''}`);
        this.syncMatch();
    }

    /** a focused unit is always in auto-upgrade: focusing adds it, taking it out of auto-upgrade unfocuses it */
    private setFlag(uid: number, k: 'auto' | 'focus', on: boolean, quiet = false): void {
        const u = this.state?.byUid.get(uid);
        if (!u || u.owner !== this.ctx.me) return;
        const f = this.flags;
        if (on) { f[k].add(uid); if (k === 'focus') f.auto.add(uid); }
        else { f[k].delete(uid); if (k === 'auto') f.focus.delete(uid); }
        if (quiet) return;
        this.engine?.sound.click();
        this.syncMatch();
    }

    /** the autopilot: one thing at a time, spaced out so a mirror sees each result before the next */
    private autoTick(dt: number): void {
        const s = this.state, a = this.auto;
        if (!s || this.ended || this.ctx.watching || !(a.upgrade || a.harvest || a.ability || a.skip)) return;
        // alone, the pause menu pauses the match: the autopilot waits too
        if (!this.ctx.mesh && this.engine && !this.engine.input.enabled) return;
        this.autoT -= dt;
        if (this.autoT > 0) return;
        const me = s.players.find((p) => p.id === this.ctx.me);
        if (!me) return;
        const gap = this.isSim ? 0.15 : 0.45;
        this.autoT = 0.1;
        for (const u of s.units) {
            if (u.owner !== me.id) continue;
            if (a.ability && abilityDue(s, u)) { this.issue({ c: 'summon', p: me.id, uid: u.uid }); this.autoT = gap; return; }
            if (a.harvest && treeFull(u)) { this.issue({ c: 'collect', p: me.id, uid: u.uid }); this.autoT = gap; return; }
        }
        if (a.skip && skipDue(s, me.skip, this.skipWave)) { this.issue({ c: 'skip', p: me.id }); this.skipWave = s.wave; }
        if (a.upgrade) {
            const u = pickUpgrade(s, me.id, me.cash, a, this.flags, (x, level) => statsFor(s, { def: x.def, level, load: x.load }));
            if (u) {
                this.issue({ c: 'upgrade', p: me.id, uid: u.uid });
                this.engine?.sound.tone(720, 0.07, 'triangle', 0.03, 960);
                this.autoT = gap;
            }
        }
    }

    private skip(): void {
        if (!this.state || this.ended) return;
        this.issue({ c: 'skip', p: this.ctx.me });
        this.engine?.sound.click();
    }

    /** pick the placed unit nearest a point (within r) */
    private unitAt(x: number, z: number, r: number): number {
        let best = -1, bd = r * r;
        for (const u of this.state?.units ?? []) { const d = (u.x - x) ** 2 + (u.z - z) ** 2; if (d < bd) { bd = d; best = u.uid; } }
        return best;
    }

    // ---------- the match running ----------
    private runSim(dt: number): void {
        const s = this.state!;
        // alone, a pause menu pauses the match
        if (!this.ctx.mesh && this.engine && !this.engine.input.enabled) return;
        this.acc += dt * (this.cheatFast ? 4 : 1);
        while (this.acc >= SIM_DT) {
            this.acc -= SIM_DT;
            if (this.cheatGod) this.guardBase(s);
            step(s, SIM_DT);
            for (const e of s.events) {
                this.evBuf.push(e);
                if (e.k === 'place' || e.k === 'upgrade' || e.k === 'sell' || e.k === 'summon' || e.k === 'collect' || e.k === 'sleep' || e.k === 'wake') this.unitsChanged = true;
            }
            this.onEvents(s.events);
            s.events.length = 0;
        }
        this.snapT += dt;
        if (this.ctx.mesh && this.snapT >= SNAP_EVERY) {
            this.snapT = 0;
            // hits are many: keep a few for the effects
            let hits = 0;
            const ev = this.evBuf.filter((e) => e.k !== 'hit' || ++hits <= 24);
            // stash units keep timers and a tree that fills, dozers a nap timer: send them every time
            this.broadcast(snapshot(s, this.unitsChanged || s.units.some((u) => u.stats.stash || u.sleep > 0), ev));
            this.unitsChanged = false;
        }
        this.evBuf.length = 0;
        if ((s.phase === 'won' || s.phase === 'lost') && !this.ended) {
            const waves = s.phase === 'won' ? s.waves : Math.max(0, s.wave - 1);
            this.broadcast({ t: 'end', report: s.report, waves });
            this.finish(waves);
        }
    }

    /** the match is over: rewards, the save, and the results card */
    private finish(waves: number): void {
        const s = this.state;
        if (!s || this.ended) return;
        this.ended = true;
        this.picked = -1; this.ghost.visible = false;
        const sel = this.sel, won = s.report.won;
        const me = s.players.find((p) => p.id === this.ctx.me);
        let rewards = null;
        if (me && !this.ctx.watching) {
            const now = Date.now();
            rewards = applyMatch(this.save, {
                mode: sel.mode, world: sel.world, act: sel.act, hard: sel.hard, curses: sel.curses, challenge: sel.challenge, report: s.report,
                me: this.ctx.me, waves, players: s.players.length, team: me.team.map((l) => l.unit), now,
            });
            this.saved(true);
            this.hello();
            if (won && !this.cheated) this.ctx.stats({ wins: 1, w_defense: 1 });
            const kills = s.report.players[this.ctx.me]?.kills ?? 0;
            if (kills && !this.cheated) this.ctx.stats({ kills: Math.min(kills, 2000) });
        }
        const w = worldOf(sel.world);
        const act = sel.act ? actOf(sel.act)?.act : null;
        const title = sel.mode === 'infinite' ? `${w?.name ?? ''} · Infinite` : `${act?.name ?? ''}${sel.hard ? ' · Hard' : ''}`;
        setTimeout(() => {
            if (this.gone) return;
            defenseHud.setState({
                results: { won, waves, title, rewards: rewards ?? { gems: 0, gold: 0, crystals: 0, mats: {}, xp: 0, firstClear: false, feats: [], quests: [], lines: [] } },
                card: null,
            });
        }, 1400);
        if (won) { this.engine?.sound.win(); if (this.me) this.fx?.confetti(this.me.x, 2, this.me.z, 160); }
        else this.engine?.sound.tone(150, 0.6, 'sawtooth', 0.06, 80);
    }

    /** effects and sounds for what happened */
    private onEvents(evs: readonly MatchEvent[]): void {
        const snd = this.engine?.sound, s = this.state;
        let hitSounds = 0;
        for (const e of evs) {
            switch (e.k) {
                case 'hit': {
                    const u = s?.byUid.get(e.uid), v = this.units.get(e.uid);
                    if (v) { v.swing = 1; v.body.rotation.y = Math.atan2(e.tx - e.x, e.tz - e.z); if (v.fighter) ((v.fighter.userData.turn as THREE.Object3D | undefined) ?? v.fighter).rotation.y = v.body.rotation.y; playClip(v, 'attack'); }
                    if (u && isCurve(u.stats.shape)) this.graphFx(u, e.x, e.z, e.tx, e.tz);
                    else if (u) this.tracer(e.x, e.z, e.tx, e.tz, ELEMENT_COL[u.def.element] ?? '#ffffff', u.stats.hill);
                    if (snd && hitSounds++ < 2) {
                        if (u && isCurve(u.stats.shape)) {   // a chalk scratch: two short hisses, high and higher
                            snd.noise(0.07, 0.035, 3600 + Math.random() * 600, 5);
                            snd.noise(0.05, 0.03, 5200 + Math.random() * 800, 7, 0.07);
                        } else snd.tone(900 + Math.random() * 300, 0.04, 'square', 0.012);
                    }
                    break;
                }
                case 'die': snd?.pop(); if (e.boss) { snd?.win(); this.fx?.confetti(e.x, 3, e.z, 120); } break;
                case 'leak': snd?.tone(110, 0.3, 'sawtooth', 0.05, 70); this.rig.shake = Math.max(this.rig.shake, 0.4); break;
                case 'wave': {
                    snd?.spawn();
                    const intro = e.intro ? CATALOG.enemy(e.intro) : null;
                    const title = e.boss ? 'Boss wave!' : `Wave ${e.wave}`;
                    const sub = intro ? `New: ${intro.name}. ${introLine(intro.id)}` : s && s.waves ? `of ${s.waves}` : 'Infinite';
                    defenseHud.setState({ banner: { id: ++this.msgId, title, sub } });
                    break;
                }
                case 'fx':
                    if (e.what === 'phase') {
                        const en = s?.enemies.find((x) => x.id === e.eid), ph = en?.def.phases?.[en.phase];
                        if (ph?.say) defenseHud.setState({ banner: { id: ++this.msgId, title: en!.def.name, sub: `"${ph.say}"` } });
                        const ev = this.enemies.get(e.eid);
                        if (ev) playEnemyClip(ev, 'roar');
                        this.rig.shake = Math.max(this.rig.shake, 0.8);
                    } else if (e.what === 'freeze') snd?.tone(1500, 0.12, 'sine', 0.03, 2200);
                    else if (e.what === 'detonate') snd?.noise(0.12, 0.06, 2500, 2);
                    break;
                case 'place': this.queueClip(e.uid, 'place'); break;
                case 'upgrade': this.queueClip(e.uid, 'upgrade'); break;
                case 'summon': snd?.spawn(); { const v = this.units.get(e.uid); if (v) this.fx?.confetti(v.root.position.x, 2, v.root.position.z, 24); } this.queueClip(e.uid, 'summon'); break;
                case 'collect': snd?.win(); this.queueClip(e.uid, 'harvest'); break;
                case 'sleep': snd?.tone(220, 0.5, 'sine', 0.03, 140); break;
                case 'wake': snd?.tone(520, 0.08, 'square', 0.02, 900); break;
                case 'cash': if (e.owner === this.ctx.me && e.why === 'farm') snd?.tone(1320, 0.08, 'triangle', 0.04, 1760); break;
                default: break;
            }
        }
    }

    private queueClip(uid: number, clip: UnitClip): void {
        const q = this.clipQueue.get(uid);
        if (q) q.push(clip); else this.clipQueue.set(uid, [clip]);
    }

    /** a curve shot: chalk dust along its graph, then its formula (view/chalk.ts) */
    private graphFx(u: Placed, x0: number, z0: number, tx: number, tz: number): void {
        const shape = u.stats.shape;
        if (!isCurve(shape)) return;
        this.chalk?.shot(shape, u.stats.range, x0, z0, tx, tz, (u.stats.hill ? HILL_H : 0) + 2);
    }

    private tracer(x0: number, z0: number, x1: number, z1: number, col: string, hill: boolean): void {
        const t = this.tracers.find((q) => q.t <= 0);
        if (!t) return;
        const y0 = (hill ? HILL_H : 0) + 2.4, y1 = 1.5;
        const a = this.v3.set(x0, y0, z0), len = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
        t.m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
        t.m.scale.set(1, Math.max(0.1, len), 1);
        t.m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(x1 - a.x, y1 - y0, z1 - a.z).normalize());
        (t.m.material as THREE.MeshStandardMaterial) = this.lib.get(col, { emissive: col, ei: 1.6, noShadow: true });
        t.m.visible = true; t.t = 0.12;
    }

    // ---------- every step ----------
    fixedUpdate(dt: number): void {
        const eng = this.engine, me = this.me;
        if (!eng || this.gone || !me) return;
        this.t += dt;
        const inp = eng.input, hud = defenseHud.getState();
        const menu = !!hud.panel || !!hud.reveal || !!hud.results;

        me.beginStep();
        const mv = inp.readMove(), w = this.rig.wish(mv.x, mv.y, this.tmp);
        me.walk(dt, w.x, w.z, inp.held('jump') || inp.pressed('jump'), inp.held('sprint') ? WALK * 1.4 : WALK);
        me.faceMove(dt, w.x, w.z);

        const s = this.state;
        if (s && !this.ended) {
            if (this.isSim) this.runSim(dt);
            for (let i = 0; i < 6; i++) if (inp.pressed(`dSlot${i + 1}`)) this.pickSlot(i);
            if (inp.pressed('dCancel')) { if (this.picked >= 0) this.pickSlot(this.picked); else defenseActions.closeCard(); }
            if (inp.pressed('dSkip')) this.skip();
            if (inp.pressed('dManage')) defenseActions.manager();
            this.autoTick(dt);
            if (this.cardUid >= 0) {
                if (inp.pressed('dUpgrade')) this.cardCmd('upgrade');
                if (inp.pressed('dSell')) this.cardCmd('sell');
                if (inp.pressed('dTarget')) this.cardCmd('target');
                if (inp.pressed('dHarvest')) this.cardCmd('collect');
                if (inp.pressed('dSummon')) this.cardCmd('summon');
            }
            this.updateAim();
            if (inp.pressed('dPlace')) this.picked >= 0 ? this.tryPlace() : this.pickNear();
            if (inp.pressed('use')) this.picked >= 0 ? this.tryPlace() : this.pickNear();
            if (inp.pressed('mouse0') && !menu && this.mouse.in) {
                if (this.picked >= 0) this.tryPlace();
                else { const uid = this.unitAt(this.aim.x, this.aim.z, 3); this.openCard(uid); }
            }
        } else {
            this.ghost.visible = false;
        }

        // the others
        const k = Math.min(1, dt * 14);
        for (const [id, r] of this.remotes) {
            r.seen += dt;
            if (r.seen > 12) { this.dropRemote(id); continue; }
            const rb = r.ch.body;
            r.ch.beginStep();
            if (Math.abs(r.x - rb.x) + Math.abs(r.z - rb.z) > 60) { rb.x = r.x; rb.y = r.y; rb.z = r.z; r.ch.snap(); }
            else { rb.x = lerp(rb.x, r.x, k); rb.y = lerp(rb.y, r.y, k); rb.z = lerp(rb.z, r.z, k); }
            let dy = r.yaw - r.ch.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
            r.ch.yaw += dy * k;
        }
        this.avT += dt;
        if (this.ctx.mesh && !this.ctx.watching && this.avT >= AV_EVERY) {
            this.avT = 0;
            const r2 = (v: number): number => Math.round(v * 100) / 100;
            this.ctx.mesh.send({ t: 'av', p: [r2(me.x), r2(me.y), r2(me.z), r2(me.yaw), me.body.grounded ? (me.speed > 1 ? 1 : 0) : 2] }, { reliable: false });
        }
        this.hudT += dt;
        if (this.hudT >= HUD_EVERY) { this.hudT = 0; if (this.state) this.syncMatch(); }
        if (this.dirty && performance.now() - this.savedAt > 15000) this.saved(true);
    }

    /** open the card of my nearest unit within reach */
    private pickNear(): void {
        if (!this.me) return;
        this.openCard(this.unitAt(this.me.x, this.me.z, 8));
    }

    private openCard(uid: number): void {
        this.cardUid = uid;
        if (uid < 0) defenseHud.setState({ card: null });
        else { this.engine?.sound.click(); this.syncMatch(); }
    }

    /** where a placement would go: the mouse on the ground, or in front of me on touch */
    private updateAim(): void {
        const me = this.me!, eng = this.engine!;
        let x: number, z: number;
        if (this.mouse.in) {
            const rect = eng.canvas.getBoundingClientRect();
            this.v2.set(((this.mouse.x - rect.left) / rect.width) * 2 - 1, -((this.mouse.y - rect.top) / rect.height) * 2 + 1);
            this.ray.setFromCamera(this.v2, this.camera);
            this.plane.constant = 0;
            const hit = this.ray.ray.intersectPlane(this.plane, this.v3);
            if (!hit) { this.aim.ok = false; this.ghost.visible = false; return; }
            x = hit.x; z = hit.z;
            // the pads are raised: aim at their top when the ray crosses one
            this.plane.constant = -HILL_H;
            const top = this.ray.ray.intersectPlane(this.plane, this.v3);
            if (top && this.state && hillAt(this.state.hills, top.x, top.z)) { x = top.x; z = top.z; }
        } else {
            x = me.x + Math.sin(me.yaw) * 6; z = me.z + Math.cos(me.yaw) * 6;
        }
        const d = Math.hypot(x - me.x, z - me.z);
        this.aim.x = x; this.aim.z = z; this.aim.ok = d <= REACH;
        const s = this.state!;
        if (this.picked < 0) { this.ghost.visible = false; return; }
        const p = s.players.find((q) => q.id === this.ctx.me), load = p?.team[this.picked];
        const def = load && UNITS.get(load.unit);
        if (!p || !def) { this.ghost.visible = false; return; }
        const ok = this.aim.ok && canPlace(s, p, this.picked, x, z).ok;
        if (ok !== this.ghostOk) { this.ghostOk = ok; (this.ghostDisc.material as THREE.MeshBasicMaterial).color.set(ok ? '#51cf66' : '#ff6b6b'); }
        const lv = levelsOf(def, false)[0]!;
        const range = (lv.range ?? 10) * s.rules.range * (def.terrain === 'hill' ? s.rules.hillRange : 1);
        this.ghost.position.set(x, hillAt(s.hills, x, z) ? HILL_H : 0, z);
        this.ghostRange.scale.setScalar(Math.max(1, range));
        this.ghost.visible = true;
    }

    update(dt: number, alpha: number): void {
        const eng = this.engine, me = this.me;
        if (!eng || this.gone || !me) return;
        me.animate(dt, eng.time, alpha);
        for (const r of this.remotes.values()) r.ch.animate(dt, eng.time, alpha);
        if (this.state) this.drawMatch(dt);
        for (const t of this.tracers) if (t.t > 0) { t.t -= dt; if (t.t <= 0) t.m.visible = false; }
        if (this.map) for (const o of this.map.spin) o.rotation.y += dt * 0.8;
        this.fx?.update(dt);
        this.chalk?.update(dt);
        const feet = me.av.root.position;
        this.rig.applyInput(eng.input);
        let focus = me.focus(this.v3);
        if (this.peek) {
            const u = this.state?.byUid.get(this.peek.uid);
            this.peek.t -= dt;
            if (!u || this.peek.t <= 0) this.peek = null;
            else focus = this.v3.set(u.x, (u.stats.hill ? HILL_H : 0) + 2, u.z);
        }
        this.rig.update(dt, this.camera, feet, focus, this.world);
        this.sun.position.set(feet.x + 60, feet.y + 140, feet.z + 40);
        this.sun.target.position.copy(feet);
        this.sky?.follow(this.camera);
    }

    private drawMatch(dt: number): void {
        const s = this.state!, L = this.lib;
        // units
        const seen = new Set<number>();
        for (const u of s.units) {
            seen.add(u.uid);
            let v = this.units.get(u.uid);
            if (v?.pending && unitArtLoaded(u.def.id)) {
                // its modelled art arrived after it was placed: swap the boxes for it, quietly
                const turn = v.body.rotation.y;
                v.root.removeFromParent();
                for (const a of v.anims.values()) a.dispose();
                v = { ...unitModel(L, u.def), level: -1 };
                v.body.rotation.y = turn;
                this.viewRoot.add(v.root);
            }
            if (!v || v.level !== u.level) {
                if (!v) {
                    v = { ...unitModel(L, u.def), level: -1 };
                    this.viewRoot.add(v.root);
                    v.root.position.set(u.x, u.stats.hill ? HILL_H : 0, u.z);
                    this.fx?.confetti(u.x, 1, u.z, 14);
                }
                v.level = u.level;
                setPips(L, v, u.level, maxLevel(u.def, u.load.awakened));
                setTreeLevel(v, u.level);
                setLevelParts(v, u.level);
                this.units.set(u.uid, v);
            }
            v.root.position.set(u.x, u.stats.hill ? HILL_H : 0, u.z);
            v.swing = Math.max(0, v.swing - dt * 5);
            v.arm.rotation.x = -v.swing * 1.6;
            if (v.tree && u.stats.stash) setTree(L, v, u.def.fruit?.[u.level] ?? '', u.stash / Math.max(1, Math.round(u.stats.income) * u.stats.stash.waves));
            const queued = this.clipQueue.get(u.uid);
            if (queued) { for (const c of queued) playClip(v, c); this.clipQueue.delete(u.uid); }
            if (v.fighter) {
                const out = u.active > 0;
                if (v.anims.size) {
                    // modelled: AJ waits behind the tree, jumps out front for the ability (the summon event plays
                    // that; Harry gets on his phone) and back when it runs out (no event: its timer ends)
                    if (out !== (v.fighterOut ?? false)) {
                        if (!out) playClip(v, 'dismiss');
                        setUnitState(v, out ? 'summoned' : 'idle');
                        v.fighterOut = out;
                    }
                } else {
                    // boxes: shown only while out, kicking back by hand
                    v.fighter.visible = out;
                    v.fighter.position.z = (v.fighter.userData.base as THREE.Vector3).z - v.swing * 0.25;
                }
            }
            if (u.stats.sleep) {
                // dozers: nod off and jolt awake (modelled), or tip back (boxes); Zs either way
                const asleep = u.sleep > 0;
                if (asleep !== (v.asleep ?? false)) {
                    v.asleep = asleep;
                    if (v.anims.size) { playClip(v, asleep ? 'doze' : 'wake'); setUnitState(v, asleep ? 'asleep' : 'idle'); }
                }
                if (!v.anims.size) v.body.rotation.x = asleep ? -0.35 : 0;
                setZzz(v, asleep, s.t);
            }
            for (const a of v.anims.values()) a.update(dt);
            v.range.visible = u.uid === this.cardUid;
            if (v.range.visible) v.range.scale.setScalar(u.stats.range / v.root.scale.x);
        }
        for (const [uid, v] of this.units) if (!seen.has(uid)) { v.root.removeFromParent(); for (const a of v.anims.values()) a.dispose(); this.units.delete(uid); this.clipQueue.delete(uid); }
        // enemies
        const alive = new Set<number>();
        const k = Math.min(1, dt * 12);
        for (const e of s.enemies) {
            if (e.dead) continue;
            alive.add(e.id);
            let v = this.enemies.get(e.id);
            if (!v) {
                v = enemyModel(L, e.def, e.boss);
                v.root.position.set(e.x, e.flying ? FLY_Y : 0, e.z);
                this.viewRoot.add(v.root);
                this.enemies.set(e.id, v);
            }
            v.t += dt;
            const p = v.root.position;
            p.x = lerp(p.x, e.x, k); p.z = lerp(p.z, e.z, k);
            p.y = lerp(p.y, e.flying ? FLY_Y + Math.sin(v.t * 3) * 0.3 : 0, k * 0.5);
            const P = s.paths[e.path];
            if (P) v.body.rotation.y = P.heading(e.dist);
            stepEnemy(v, dt, e.st.frozenT > 0 || e.st.stunT > 0, e.flying);
            v.ice.visible = e.st.frozenT > 0;
            v.shield.visible = e.shield > 0;
            v.fill.scale.x = Math.max(0.001, (e.hp / e.max) * (v.fill.parent!.children[0]!.scale.x - 0.08));
            v.fill.position.x = -((v.fill.parent!.children[0]!.scale.x - 0.08) - v.fill.scale.x) / 2;
            v.hp.quaternion.copy(this.camera.quaternion);
        }
        for (const [id, v] of this.enemies) if (!alive.has(id)) { v.root.removeFromParent(); this.enemies.delete(id); }
    }

    // ---------- admin powers ----------
    /**
     * The admin panel's powers. My saved progress (currency, units, acts) is mine alone and works anywhere. The match
     * itself (cash, waves, the base, enemies) is run by the sim, so those powers are left out when I'm not it.
     */
    cheats(): Cheat[] {
        if (this.ctx.watching || this.gone) return [];
        const out: Cheat[] = [];
        const s = this.state;
        if (s && !this.ended && this.isSim) {
            const run = (fn: (s: State) => void) => () => { const st = this.state; if (!st || this.ended || !this.isSim) return; this.cheated = true; fn(st); this.unitsChanged = true; this.syncMatch(); };
            out.push(
                { id: 'cash', label: 'Lots of cash', hint: 'Everyone in the match gets 10,000 cash', act: run((st) => { for (const p of st.players) p.cash += 10000; this.say('+10,000 cash for everyone'); }) },
                { id: 'maxunits', label: 'Max my placed units', hint: 'Upgrades every unit I placed to its top level, for free', act: run((st) => this.cheatMaxPlaced(st)) },
                { id: 'kill', label: 'Kill every enemy', hint: 'Every enemy on the map drops at once (no cash for them)', act: run((st) => this.cheatKill(st)) },
                { id: 'clear', label: 'Clear this wave', hint: 'Kills every enemy and cancels the rest of this wave', act: run((st) => { st.spawns = st.spawns.filter((x) => x.wave !== st.wave); this.cheatKill(st); }) },
                {
                    id: 'next', label: 'Next wave now', hint: 'Starts the next wave without waiting',
                    act: run((st) => { if (st.phase === 'prep' || st.waves === 0 || st.wave < st.waves) st.nextAt = st.t; else this.say('This is the last wave'); }),
                },
            );
            if (s.waves > 0) out.push({ id: 'win', label: 'Win the act', hint: 'Ends the match as won, with the act\'s rewards (no win added to my stats)', act: run((st) => this.cheatWin(st)) });
            out.push(
                { id: 'lose', label: 'Lose now', hint: 'The gate falls and the match ends', act: run((st) => { this.cheatGod = false; st.base = 0; }) },
                { id: 'god', label: 'God base', hint: 'The gate never loses HP and nothing gets through', on: () => this.cheatGod, act: () => { this.cheatGod = !this.cheatGod; } },
                { id: 'fast', label: 'Fast-forward (4x)', hint: 'The match runs four times as fast', on: () => this.cheatFast, act: () => { this.cheatFast = !this.cheatFast; } },
            );
        }
        const prog = (fn: (sv: Save) => string) => () => {
            if (this.gone) return;
            const msg = fn(this.save);
            // through the save's own reader, so whatever was changed lands in a valid save
            this.save = readSave(writeSave(this.save));
            this.saved(true);
            this.hello();
            this.say(msg);
        };
        out.push(
            {
                id: 'currency', label: 'Lots of currency', hint: '100,000 gems, a million gold, 100 Trait Crystals, 10,000 Echoes and 100 of every material',
                act: prog((sv) => {
                    sv.gems += 100000; sv.gold += 1000000; sv.crystals += 100; sv.echoes += 10000;
                    for (const w of WORLDS) sv.mats[w.material.id] = (sv.mats[w.material.id] ?? 0) + 100;
                    return 'Currency added';
                }),
            },
            {
                id: 'units', label: 'Unlock every unit', hint: 'Adds every unit to my collection',
                act: prog((sv) => { let n = 0; for (const id of UNITS.keys()) if (!sv.units[id]) { sv.units[id] = newOwned(); n++; } return n ? `${n} units unlocked` : 'I already own every unit'; }),
            },
            {
                id: 'maxlevels', label: 'Max every unit', hint: `Level ${MAX_LEVEL}, ${MAX_STARS} stars, every mastery tier and awakened, for every unit I own`,
                act: prog((sv) => {
                    const td = MASTERY[MASTERY.length - 1]?.takedowns ?? 0;
                    for (const [id, u] of Object.entries(sv.units)) {
                        u.lv = MAX_LEVEL; u.xp = 0; u.st = MAX_STARS; u.td = Math.max(u.td, td); u.mg = true;
                        u.aw = UNITS.get(id)?.awaken !== undefined;
                    }
                    return 'Every unit I own is maxed';
                }),
            },
            {
                id: 'acts', label: 'Open every act', hint: 'Marks every act cleared on Normal and Hard: opens Hard, Infinite and challenges',
                act: prog((sv) => { for (const w of WORLDS) for (const a of w.acts) sv.clears[a.id] = NORMAL | HARD; return 'Every act is open'; }),
            },
        );
        return out;
    }

    /** god base, before each step: the gate is topped up and anyone about to walk through it is taken off the map */
    private guardBase(s: State): void {
        this.cheated = true;
        s.base = s.baseMax;
        for (const e of s.enemies) {
            const path = s.paths[e.path];
            if (!e.dead && path && e.dist + e.speed * SIM_DT * 3 >= path.length) { e.dead = true; s.events.push({ k: 'die', eid: e.id, x: e.x, z: e.z, boss: e.boss, by: null }); }
        }
    }

    private cheatKill(s: State): void {
        let n = 0;
        for (const e of s.enemies) if (!e.dead) { e.dead = true; n++; s.events.push({ k: 'die', eid: e.id, x: e.x, z: e.z, boss: e.boss, by: null }); }
        this.say(n ? `${n} enemies gone` : 'No enemies on the map');
    }

    /** every unit I placed, upgraded through the game's own command until it can't go higher (the cash is given) */
    private cheatMaxPlaced(s: State): void {
        const me = s.players.find((p) => p.id === this.ctx.me);
        if (!me) return;
        let n = 0;
        for (const u of s.units) {
            if (u.owner !== this.ctx.me) continue;
            for (let i = 0; i < 12; i++) {
                const cost = upgradeCost(s, u);
                if (cost === null) break;
                me.cash += cost;
                if (!applyCommand(s, { c: 'upgrade', p: this.ctx.me, uid: u.uid }).ok) { me.cash -= cost; break; }
                n++;
            }
        }
        this.say(n ? `${n} upgrades done` : 'Nothing to upgrade: place some units first');
    }

    /** the act ends as won, the way the rules end it (sim.ts end()) */
    private cheatWin(s: State): void {
        s.spawns = [];
        s.enemies = [];
        s.phase = 'won';
        s.report.won = true;
        s.report.waves = s.waves;
        s.report.seconds = Math.round(s.t);
        s.events.push({ k: 'end', won: true });
    }

    // ---------- the HUD ----------
    private syncHub(): void {
        defenseHud.setState({
            save: { ...this.save }, sel: this.sel, host: this.isSim, now: Date.now(),
            others: [...this.infos.values()].filter((p) => p.id !== this.ctx.me).map((p) => ({ id: p.id, name: p.name })),
        });
    }

    private syncMatch(): void {
        const s = this.state;
        if (!s) return;
        const me = s.players.find((p) => p.id === this.ctx.me);
        const boss = s.enemies.find((e) => e.boss && !e.dead);
        const w = worldOf(this.sel.world);
        const act = this.sel.act ? actOf(this.sel.act)?.act : null;
        const slots: SlotView[] = (me?.team ?? []).map((l, slot) => {
            const def = UNITS.get(l.unit)!;
            const placed = s.units.filter((u) => u.owner === this.ctx.me && u.def.id === l.unit).length;
            const cost = placeCost(s, def, l);
            return { slot, unit: l.unit, cost, placed, cap: capOf(def, l, s.rules.basics), can: !!me && me.cash >= cost };
        });
        let card: CardView | null = null;
        const u = s.byUid.get(this.cardUid);
        if (u) {
            const st = u.stats, top = maxLevel(u.def, u.load.awakened && !s.rules.basics);
            const lines = [
                st.damage > 0 ? `Damage ${Math.round(st.damage * st.own * (1 + u.buff.damage))}${st.hits > 1 ? ` × ${st.hits}` : ''}` : '',
                st.damage > 0 ? `Every ${(st.cooldown / (1 + u.buff.speed)).toFixed(2)} s` : '',
                `Range ${st.range.toFixed(1)}`,
                st.stash ? `+${Math.round(st.income)} into the tree a wave` : st.income > 0 ? `+${Math.round(st.income)} cash a wave` : '',
                st.stash ? `AJ shoots for ${Math.round((st.damage + u.stash * st.stash.scale) * st.own * (1 + u.buff.damage))} now (${Math.round(st.stash.scale * 100)}% of the tree)` : '',
                u.buff.damage > 0 ? `Ally buffs +${Math.round(u.buff.damage * 100)}%` : '',
                st.sleep ? `Naps: ${Math.round(st.sleep.chance * 100)}% a hit, ${st.sleep.dur} s` : '',
                u.sleep > 0 ? `Asleep! (${Math.ceil(u.sleep)} s)` : '',
                st.hybrid ? 'Hits flyers' : 'Ground only',
            ].filter(Boolean);
            const nextLv = levelsOf(u.def, u.load.awakened && !s.rules.basics)[u.level + 1];
            card = {
                uid: u.uid, unit: u.def.id, mine: u.owner === this.ctx.me, owner: s.players.find((p) => p.id === u.owner)?.name ?? '',
                level: u.level, top, next: upgradeCost(s, u), nextNote: nextLv?.note ?? null, sell: refund(u), mode: u.mode, lines, kills: u.kills, dealt: Math.round(u.dealt),
                tree: st.stash ? { have: Math.floor(u.stash), cap: Math.round(st.income) * st.stash.waves, fruit: u.def.fruit?.[u.level] ?? '' } : null,
                aj: st.ability ? { name: u.def.name.split(' & ')[0]!, ready: u.abil <= 0, wait: Math.ceil(u.abil), out: Math.ceil(u.active) } : null,
            };
        } else if (this.cardUid >= 0) this.cardUid = -1;
        const cash = me?.cash ?? 0, mine = s.units.filter((x) => x.owner === this.ctx.me);
        const army = {
            placed: mine.length, maxPlaced: s.rules.maxPlaced,
            dps: Math.round(mine.reduce((t, x) => t + dpsOf(x), 0)),
            income: Math.round(mine.reduce((t, x) => t + x.stats.income, 0)),
            worth: mine.reduce((t, x) => t + refund(x), 0),
            ready: mine.filter((x) => x.stats.ability && x.abil <= 0 && x.active <= 0).length,
            full: mine.filter(treeFull).length,
            upgrades: mine.filter((x) => { const c = upgradeCost(s, x); return c !== null && c <= cash; }).length,
        };
        const rows = defenseHud.getState().mgr ? s.units.map((x) => rowOf(s, x, this.ctx.me, cash, this.flags, refund(x))) : [];
        defenseHud.setState({ army, rows,
            match: {
                phase: s.phase, wave: s.wave, waves: s.waves, next: isFinite(s.nextAt) ? Math.max(0, Math.ceil(s.nextAt - s.t)) : -1,
                base: Math.max(0, Math.ceil(s.base)), baseMax: s.baseMax, cash: Math.floor(me?.cash ?? 0),
                skips: s.players.filter((p) => p.skip).length, players: s.players.length, mySkip: !!me?.skip,
                boss: boss ? { name: boss.def.name, hp: boss.hp, max: boss.max, shield: boss.shield } : null,
                title: act ? `${act.name}${this.sel.hard ? ' (Hard)' : ''}` : `${w?.name ?? ''} Infinite`,
            },
            slots, picked: this.picked, card,
        });
    }

    private say(text: string): void { defenseHud.setState({ msg: { id: ++this.msgId, text } }); }

    private saved(now: boolean): void {
        this.dirty = true;
        const t = performance.now();
        if (!now && t - this.savedAt < 4000) return;
        this.savedAt = t; this.dirty = false;
        this.ctx.save(SAVE_KEY, writeSave(this.save));
        this.syncHub();
    }

    // ---------- the network ----------
    private send(m: Msg, to: string): void { this.ctx.mesh?.send(m as unknown as Json, { to }); }
    private broadcast(m: Msg): void { if (this.ctx.mesh && !this.ctx.watching) this.ctx.mesh.send(m as unknown as Json); }

    private onMessage(from: string, d: unknown): void {
        if (this.gone || from === this.ctx.me || !isMsg(d)) return;
        const fromSim = from === this.ctx.simId();
        switch (d.t) {
            case 'av': {
                const p = d.p;
                if (!Array.isArray(p) || p.length < 5 || !p.every(num) || !this.me) return;
                const [x, y, z, yaw, st] = p;
                if (Math.abs(x) > 500 || Math.abs(z) > 500 || y < -50 || y > 200) return;
                let r = this.remotes.get(from);
                if (!r) {
                    if (this.remotes.size >= MAX_REMOTES) return;
                    const ch = new Character({ parent: this.scene, world: this.world, avatar: this.ctx.avatarOf(from), name: this.ctx.nameOf(from) });
                    ch.place(x, y, z, yaw);
                    r = { ch, x, y, z, yaw, s: 0, seen: 0 };
                    this.remotes.set(from, r);
                }
                Object.assign(r, { x, y, z, yaw, s: st, seen: 0 });
                r.ch.netState = st === 2 ? 'jump' : st === 1 ? 'walk' : 'idle';
                r.ch.netSpeed = st === 1 ? WALK : 0;
                return;
            }
            case 'hello': {
                const team = cleanTeam(d.team, (id) => UNITS.has(id));
                const info = { id: from, name: this.ctx.nameOf(from), team };
                this.infos.set(from, info);
                // a team is fixed once its player is in the match: a hello mid-match only counts for the next one
                const inMatch = !!this.state && !this.ended && this.state.players.some((p) => p.id === from);
                if (this.isSim) {
                    this.send({ t: 'sel', sel: this.sel }, from);
                    // dropping into a running match (or back into it: then with the team they started with)
                    if (this.state && !this.ended && (team.length || inMatch)) {
                        if (!inMatch) {
                            addPlayer(this.state, info);
                            this.broadcast({ t: 'join', player: info });
                        }
                        this.send({ t: 'go', sel: this.sel, seed: 0, players: this.state.players.map((p) => ({ id: p.id, name: p.name, team: p.team })) }, from);
                        this.unitsChanged = true;
                    }
                }
                this.syncHub();
                return;
            }
            case 'cmd':
                if (this.isSim && this.state && !this.ended && isCommand(d.cmd) && d.cmd.p === from) {
                    const r = applyCommand(this.state, d.cmd);
                    if (r.ok) this.unitsChanged = true;
                    else this.send({ t: 'say', text: r.why }, from);
                }
                return;
            case 'say': {
                // only the sim, only as the answer to a command I sent
                const text = cleanSay(d.text);
                if (fromSim && text && this.replies.take(performance.now())) this.say(text);
                return;
            }
            case 'mythic':
                if (this.ctx.roster.some((r) => r.id === from) && rateOk(this.mythicAt, from, performance.now(), 10_000)) this.say(`${this.ctx.nameOf(from)} summoned a Mythic!`);
                return;
            case 'sel': {
                const sel = cleanSel(d.sel);
                if (!fromSim || !sel || (this.state && !this.ended)) return;
                this.sel = sel; this.loadWorld(sel.world); this.syncHub();
                return;
            }
            case 'go': {
                const sel = cleanSel(d.sel);
                if (!fromSim || !sel || !Array.isArray(d.players)) return;
                const seed = typeof d.seed === 'number' && isFinite(d.seed) ? d.seed | 0 : 0;
                this.beginMatch(sel, seed, d.players.slice(0, 8).map((p) => ({ id: String(p.id), name: String(p.name).slice(0, 40), team: cleanTeam(p.team, (id) => UNITS.has(id)) })));
                return;
            }
            case 'join':
                if (fromSim && this.state && d.player) addPlayer(this.state, { ...d.player, team: cleanTeam(d.player.team, (id) => UNITS.has(id)) });
                return;
            case 'snap':
                if (!fromSim || !this.state || this.ended || this.isSim) return;
                applySnapshot(this.state, d as Snapshot);
                if (this.view) observeSnap(this.view, d as Snapshot, this.state, this.ctx.me);
                this.onEvents((d as Snapshot).ev ?? []);
                return;
            case 'end': {
                if (!fromSim || !this.state || this.ended) return;
                // pay myself from what I saw, never more than the sim claims
                const team = this.state.players.find((p) => p.id === this.ctx.me)?.team.map((l) => l.unit) ?? [];
                const r = settleEnd(d.report, d.waves, this.view ?? newEndView(this.state.waves), this.ctx.me, team);
                this.state.report = r.report; this.state.phase = r.report.won ? 'won' : 'lost';
                this.finish(r.waves);
                return;
            }
            case 'hub': return;
        }
    }

    private dropRemote(id: string): void {
        const r = this.remotes.get(id); if (!r) return;
        r.ch.dispose();
        this.remotes.delete(id);
    }

    dispose(): void {
        if (this.gone) return;
        this.gone = true;
        this.cheatGod = this.cheatFast = false;
        const mins = Math.floor((performance.now() - (this.matchStart || performance.now())) / 60000);
        if (mins > 0 && this.minutes === 0) this.ctx.stats({ mins });
        this.saved(true);
        for (const off of this.offs) off();
        this.offs = [];
        for (const b of this.buttons) b.remove();
        this.buttons = [];
        this.engine?.input.touch.showBuiltIn('use', true);
        for (const id of [...this.remotes.keys()]) this.dropRemote(id);
        this.me?.dispose();
        this.clearViews();
        this.tracerGeo.dispose();
        this.fx?.dispose(); this.chalk?.dispose(); this.sky?.dispose();
        this.world.dispose(); this.lib.dispose();
        this.sun.shadow.map?.dispose();
        const idle = (): void => {};
        for (const k of Object.keys(defenseActions) as (keyof typeof defenseActions)[]) (defenseActions as Record<string, unknown>)[k] = idle;
        defenseHud.setState(initialHud());
    }
}

/** one line on what a new enemy needs, for its first wave */
function introLine(id: string): string {
    const d = CATALOG.enemy(id);
    if (!d) return '';
    const t = d.traits;
    if (t.includes('boss')) return 'Bosses shrug off most control. Break its armour and focus it.';
    if (t.includes('flying')) return 'Only Hill units and Hybrids can hit flyers.';
    if (t.includes('shielded')) return 'Shields lose a point per hit: many small hits beat one big one.';
    if (t.includes('armored')) return 'Armour halves circle and full-range damage. Use single or line attacks.';
    if (t.includes('regen')) return 'It heals. Bleed stops that, or burst it down.';
    if (t.includes('splitter')) return 'It splits when it falls: splash cleans up.';
    if (t.includes('fireborn')) return 'No Chill, no Freeze, no Burn: use Stun and Storm.';
    if (t.includes('frostborn')) return 'Fire does double. Everything else does less.';
    if (t.includes('healer')) return 'It heals those around it. Kill it first.';
    if (t.includes('tank')) return 'Lots of HP: single-target damage and Armor Break.';
    if (t.includes('fast')) return 'Fast: slow it, or reach it from far away.';
    return '';
}

