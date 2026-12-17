// Wobble Gum: blow a bubble, sell it for coins, buy bigger flavors, and hop up to the next floating island. Eggs
// stand on some islands and hatch pets that multiply your coins and your bubble; five of a kind fuse up a step (plain
// to shiny, shiny to rainbow, rainbow to cosmic), and pets can be traded; a rebirth starts the climb again with a
// lasting boost. At the top of World 1, with enough rebirths, a portal opens to World 2: shaped islands, each with its
// own way up (bobbing shells, blinking storm clouds, bounce pads, sliding ice, wind, cogs, crumbling moon rocks...),
// new pets and eggs. At the top of World 2 a second portal opens to World 3, fifteen more islands with two new ways up
// (drifting rafts, orbiting rings). Gems lie on every island: they enchant pets, and pets level up as you blow (every
// puff teaches the ones walking with you). There is no winner and no end: it's a place you drop into, alone or with
// whoever else is there.
// Everyone simulates only themselves and tells the others where they are, how big their bubble is and which pets
// follow them.

import * as THREE from 'three';
import { CameraRig, Character, Effects, GRAV, MaterialLib, Sky, WALK, World, signTex, type Engine, type QualitySpec, type QualityTier, type Scene, type Solid, type TouchButton } from '../../engine';
import type { Cheat, MatchContext } from '../types';
import type { Json } from '../../../shared/protocol';
import { gumCoinScore } from '../../../shared/api';
import { accountStore } from '../../state/account';
import {
    AIR_SPEED, BIG_GEM, BIG_GEM_ODDS, CRUMBLE_AFTER, CRUMBLE_BACK, FLAVORS, GEM_BACK, GEMS_PER_ISLE, GUMS, GUST, ISLE, PATH_HINT, PUFF, SPOTS, THICK, W2, W2_REBIRTHS, W2_X, W3,
    W3_REBIRTHS, W3_X, ZONES, bubbleFor, bubbleRadius, canEnterW2, canEnterW3, cloudPose, cloudsOf, eggPrice, firstOf, firstVisit, frameOf, gemValue, gustAt, isleAt, jumpArc,
    jumpHeight, lastOf, openWorld, pickupValue, readSave, rebirthCoins, rebirthCost, rebirthPuff, rebirthZone, sellValue, short, worldOf, zonePos, PH_KEEP, type Cloud,
    type CloudPose, type Save, type WorldN,
} from './data';
import { colBox, isleId, isleYaw, onPad, padStrips, stripBox } from './isles';
import { passable, pushOut, sweep, type Query } from './collide';
import { gumModel, loadGumIsles3, loadGumModels, placeModel, whenGumModels } from './models';
import {
    EGGS, FUSE, MAX_EQUIPPED, MAX_LEVEL, PETS, RARITY, SLOT_PRICES, TOP_VARIANT, VARIANTS, XP_PER_PUFF, addXp, bestPets, enchantCost, enchantName, gemBonus, hatchTimes,
    instXp, maxPets, petById, petCode, petMult, petPuff, rank, readCode, readEnchant, rollEnchant, rollPet, rollVariant, variantName, asVariant, type GumPass, type Pet,
    type PetInst, type Variant,
} from './pets';
import { PetTrail, animatePet, freePet, makePet } from './petMesh';
import { eggAnchor, gumActions, gumHud, initialHud, resetActions, type ElevMark, type PetsTab, type ShopTab } from './store';
import { Trader, readTradeMsg } from './trade';
import { SHOUT_GAP, rateOk } from './gate';
import { animateCyber, cyberEgg } from './cyberMesh';
import { PREMIUM_EGGS, premiumEgg, premiumLocked, type PremiumEgg, type PremiumHatch } from '../../../shared/premium';
import { eventLive } from '../../../shared/events';
import { eventStore, eventView, serverNow } from '../../state/events';
import { flushSave, refreshAccount, serverCall, signedIn } from '../../state/server';

/** someone else in the world */
interface Remote { ch: Character; trail: PetTrail; ball: THREE.Mesh; mat: THREE.MeshStandardMaterial; x: number; y: number; z: number; yaw: number; bubble: number; world: WorldN; r: number; seen: number }
interface Coin { m: THREE.Mesh; x: number; y: number; z: number; zone: number; back: number }
/** a gem lying on an island: a small one or (now and then) a big one, back a while after it's picked up */
interface Gem { g: THREE.Group; x: number; y: number; z: number; zone: number; back: number; big: boolean }
/** a portal at the top of a world, to the next */
interface Portal { to: 2 | 3; x: number; y: number; z: number; mesh: THREE.Group; swirl: THREE.Object3D | null }
/** where things stand on an island: where you appear, and the sell stand */
interface Isle { x: number; y: number; z: number; stall: { x: number; z: number } }
/** something to stand on: solid only from above */
interface Plat { s: Solid; y: number }
/** an egg on its stand (tier: an index into EGGS; -1 for a premium egg's, whose shows don't stay: `temp` ones are
 *  taken away when the show ends) */
interface EggStand { tier: number; zone: number; x: number; y: number; z: number; mesh: THREE.Group; temp?: boolean }
/** a premium egg's stand (shared/premium.ts): on the first island of its world, there only while its event is on */
interface PremStand { egg: PremiumEgg; zone: number; x: number; y: number; z: number; mesh: THREE.Group; root: THREE.Group }
/** where a premium stand is on its island (u along the way up, v across): on World 1's square lawn and World 2's first */
const PREM_SPOT = [-10, 12] as const;
/** an egg being opened: it rattles, bursts, and the pets hang in the air for a moment */
interface Hatching {
    t: number; egg: EggStand; items: { inst: PetInst; pet: Pet; isNew: boolean; gone: boolean }[]; best: number; shown: THREE.Group[]; beam: THREE.Mesh | null; burst: boolean;
    burstAt: number; hold: number;
}
/** a platform on a World 2 course (or a still one): its box, its look, and where it was last step */
interface Course {
    c: Cloud; zone: number; rise: number; s: Solid; mesh: THREE.Group; moves: boolean;
    x: number; y: number; z: number; half: number; on: boolean;
    /** how long I've stood on it (crumbling ones), and how long it stays gone */
    stood: number; down: number;
}

const SEND = 1 / 12;
const SELL_R = 9;
const EGG_R = 8;
const MAX_REMOTES = 15;
const PORTAL_R = 3.6;
const REPORT_EVERY = 20;
const num = (v: unknown): v is number => typeof v === 'number' && isFinite(v);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const ELEV_KEY = 'gum.elev';

export class GumMatch implements Scene {
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(70, 1, 0.5, 4200);
    world = new World();
    private lib = new MaterialLib();
    rig = new CameraRig();
    private engine: Engine | null = null;
    private sky: Sky | null = null;
    private fx: Effects | null = null;
    private sun = new THREE.DirectionalLight('#fff3dc', 2.3);
    private hemi = new THREE.HemisphereLight('#eaf6ff', '#8a7f9a', 1.05);
    private fog = new THREE.Fog('#cfeeff', 500, 3800);
    me!: Character;
    private ball!: THREE.Mesh;
    private ballMat!: THREE.MeshStandardMaterial;
    private ballR = 0;
    private ballGeo = new THREE.SphereGeometry(1, 24, 16);
    private beamGeo = new THREE.CylinderGeometry(3.2, 0.6, 22, 16, 1, true);
    private boxGeo = new THREE.BoxGeometry(1, 1, 1);
    isles: Isle[] = [];
    private plats: Plat[] = [];
    courses: Course[] = [];
    private byMover = new Map<Solid, Course>();
    private ice = new Set<Solid>();
    private bouncy = new Set<Solid>();
    /** World 2's islands as drawn: the stand-in shapes until the models come */
    private isleArt = new Map<number, THREE.Group>();
    /** stops swapping models in as files arrive */
    private stopModels: () => void = () => {};
    eggs: EggStand[] = [];
    private prem: PremStand[] = [];
    /** the premium stand I'm at, a purchase going through, the shows' eggs (one per premium egg, made once), and the
     *  shop tab to open again when a premium show ends */
    private premNear: string | null = null;
    private premBusy = false;
    private premShow = new Map<string, THREE.Group>();
    private premAfter = false;
    private premT = 0;
    private portals: Portal[] = [];
    private coins: Coin[] = [];
    private gems: Gem[] = [];
    remotes = new Map<string, Remote>();
    private trail = new PetTrail(this.scene);
    private wind: THREE.LineSegments | null = null;
    private windPts: Float32Array | null = null;
    private offs: (() => void)[] = [];
    private buttons: TouchButton[] = [];
    save: Save;
    private trader: Trader;
    /** the arc for the bubble I hold now, and the one I took off with */
    private arc = jumpArc(0);
    private air = jumpArc(0);
    /** where I come back to after a fall, and the height of the last thing I stood on */
    private cp = { x: 0, y: 0, z: 0 };
    private floorY = 0;
    /** what I'm standing on (null in the air), and the moving platform I ride */
    private ground: Solid | null = null;
    private ride: Course | null = null;
    private near = false;
    private nearEgg: EggStand | null = null;
    private hatching: Hatching | null = null;
    /** Auto Summon is on */
    private auto = false;
    private puffT = 0;
    /** how long E has been held: holding it keeps opening eggs */
    private useT = 0;
    private fullSaid = false;
    private portalSaid = 0;
    private sendT = 0;
    private reportT = 0;
    private hudT = 0;
    private tradeT = 0;
    /** when each player last got a "rare pet" shout through (see gate.ts) */
    private shoutAt = new Map<string, number>();
    private dirty = false;
    private savedAt = 0;
    private msgId = 0;
    private t = 0;
    private gone = false;
    /** admin powers: the bubble is kept full; every pass, for this visit */
    private cheatFull = false;
    private cheatPasses = false;
    private elevOn = true;
    private readonly tmp = { x: 0, z: 0 };
    /** the world's solids round a rectangle, for collide.ts */
    private readonly query: Query = (x0, z0, x1, z1, out) => this.world.query(x0, z0, x1, z1, out);
    private readonly v3 = new THREE.Vector3();
    private readonly pose: CloudPose = { dx: 0, dy: 0, dz: 0, half: 0, on: true, warn: false };
    private readonly cTop = new THREE.Color();
    private readonly cBot = new THREE.Color();
    private readonly cA = new THREE.Color();

    constructor(private ctx: MatchContext) {
        this.save = readSave(ctx.load('p'));
        try { this.elevOn = localStorage.getItem(ELEV_KEY) !== '0'; } catch { /* no storage: on */ }
        this.scene.add(this.hemi);
        this.sun.castShadow = true;
        Object.assign(this.sun.shadow.camera, { left: -55, right: 55, top: 55, bottom: -55, near: 1, far: 420 });
        this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.05;
        this.scene.add(this.sun); this.scene.add(this.sun.target);
        this.scene.fog = this.fog;
        this.trader = new Trader(ctx.me, {
            send: (peer, m) => this.ctx.mesh?.send({ tr: m as unknown as Json }, { to: peer, reliable: true }),
            codeOf: (id) => { const p = this.save.inv.find((q) => q.id === id); return p ? petCode(p) : null; },
            valid: (c) => readCode(c) !== null,
            room: (give, get) => this.save.inv.length - give + get <= maxPets(this.save.slots),
            exec: (give, get) => this.tradeDo(give, get),
            say: (text, bad) => (bad ? this.no(text) : this.say(text)),
            nameOf: (p) => this.ctx.nameOf(p),
        });
        if (ctx.mesh) this.offs.push(ctx.mesh.on('message', (from, d) => this.onMessage(from, d)));
        this.offs.push(accountStore.subscribe(() => this.sync()));
        const A = gumActions;
        A.sell = () => this.sell();
        A.buyFlavor = (i) => this.buyFlavor(i);
        A.buyGum = (i) => this.buyGum(i);
        A.warp = (i) => this.warp(i);
        A.shop = (tab) => this.openShop(tab);
        A.rebirth = () => this.rebirth();
        A.pets = (tab) => this.openPets(tab);
        A.hatch = (n) => this.hatch(n);
        A.auto = () => this.toggleAuto();
        A.trash = (k) => this.toggleTrash(k);
        A.elev = () => this.toggleElev();
        A.equip = (id) => this.equip(id);
        A.equipBest = () => { this.save.eq = bestPets(this.save.inv); this.petsChanged(); };
        A.release = (id) => this.release(id);
        A.fuse = (k, from) => this.fuse(k, from);
        A.buySlots = () => this.buySlots();
        A.tradeAsk = (peer) => { if (this.remotes.has(peer) && this.trader.ask(peer, this.t)) { this.engine?.sound.click(); this.sync(); } };
        A.tradeAnswer = (yes) => { this.trader.answer(yes, this.t); if (yes && this.trader.state) gumHud.setState({ petsOpen: 'trade', shop: null }); this.sync(); };
        A.tradeToggle = (id) => { this.trader.toggle(id); this.engine?.sound.click(); this.sync(); };
        A.tradeReady = (on) => { this.trader.setReady(on, this.t); this.engine?.sound.click(); this.sync(); };
        A.tradeCancel = () => { if (this.trader.cancel()) this.say('You cancelled the trade'); this.sync(); };
        A.buyPremium = (egg, n) => this.buyPremium(egg, n);
        A.enchant = (id) => this.enchant(id);
        this.offs.push(eventStore.subscribe(() => this.premRefresh()));
    }

    // ---------- the Scene ----------
    enter(engine: Engine): void {
        this.engine = engine;
        this.sky = new Sky(this.scene);
        this.sky.moon.material.opacity = 0;
        this.fx = new Effects(this.scene);
        this.world.groundY = null;
        this.build();
        this.world.flush(this.scene);
        this.onQuality(engine.quality, engine.spec);
        void loadGumModels();
        this.stopModels = whenGumModels(() => { if (!this.gone) this.useModels(); });

        this.me = new Character({
            parent: this.scene, world: this.world, avatar: this.ctx.myAvatar, name: this.ctx.nameOf(this.ctx.me),
            spawn: (_ch, out) => { out.set(this.cp.x, this.cp.y + 0.3, this.cp.z); },
            hooks: {
                jump: (ch) => {
                    // the bubble decides how high: a faster take-off, and it floats on the way. A bounce pad doubles it.
                    const pad = !!this.ground && this.bouncy.has(this.ground);
                    this.air = pad ? jumpArc(this.save.bubble, worldOf(this.save.at), 2) : this.arc;
                    ch.body.vy = this.air.v;
                    const big = Math.min(1, this.air.h / 300);
                    engine.sound.tone(260 + big * 120, 0.18 + big * 0.5, 'triangle', 0.06, 520 + big * 700);
                    if (pad) engine.sound.tone(180, 0.3, 'sine', 0.08, 720);
                },
                land: () => engine.sound.land(),
                step: () => engine.sound.step(),
                touch: (_ch, s) => this.touched(s),
            },
        });
        this.me.body.killY = -1e9;
        this.goTo(this.save.at);
        const ball = this.makeBall(FLAVORS[this.save.flavor]!.col);
        this.ball = ball.ball; this.ballMat = ball.mat;
        this.me.av.root.add(this.ball);
        this.setArc();
        this.trail.set(this.eqCodes());

        const inp = engine.input;
        this.offs.push(inp.pushBindings({ gBlow: ['KeyF'], gShop: ['KeyB'], gPets: ['KeyP'], gOpen3: ['KeyR'], gOpen10: ['KeyT'], gAuto: ['KeyQ'], gElev: ['KeyL'] }));
        inp.wantLock = false;
        inp.touch.showBuiltIn('use', false);
        this.buttons.push(inp.touch.addButton({ action: 'gBlow', label: 'BLOW', big: true }));
        this.rig.dist = this.rig.distT = 20; this.rig.pitch = 0.3; this.rig.snap();
        gumHud.setState({ ...initialHud(), on: true, elevOn: this.elevOn });
        this.sync();
    }

    exit(): void { /* dispose() does it */ }

    onQuality(_q: QualityTier, spec: QualitySpec): void {
        const sz = spec.shadowSize;
        this.sun.castShadow = spec.shadows;
        if (this.sun.shadow.mapSize.x !== sz) { this.sun.shadow.mapSize.set(sz, sz); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; }
    }

    bloom(): readonly [number, number] { return [0.35, 0.9]; }

    // ---------- the Match ----------
    start(): void {
        void this.premWaiting();
        const s = this.save;
        this.say(s.top > 0 || s.coins > 0 || s.rebirths > 0 ? `Welcome back to ${ZONES[s.at]!.name}` : 'Hold Click or F to blow a bubble · a bigger bubble jumps higher');
    }

    onPeerLeft(id: string): void {
        if (this.trader.left(id)) this.say('They left · trade cancelled');
        this.dropRemote(id); this.sync();
    }

    // ---------- building the islands ----------
    private rnd = ((seed: number) => (): number => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; })(1234567);

    private build(): void {
        const L = this.lib;
        const coinGeo = L.own(new THREE.CylinderGeometry(1.1, 1.1, 0.3, 14)); coinGeo.rotateX(Math.PI / 2);
        const coinMat = L.own(new THREE.MeshStandardMaterial({ color: '#ffd43b', emissive: '#ff9f1a', emissiveIntensity: 0.5, roughness: 0.3, metalness: 0.6 }));
        for (let i = 0; i < ZONES.length; i++) {
            if (worldOf(i) === 1) this.buildW1(i); else this.buildShaped(i);
            // coins lying about, on the lawn and clear of everything
            const Z = ZONES[i]!, c = zonePos(i), lawn = Z.pads[0]!;
            for (let k = 0, tries = 0; k < 6 && tries < 60; tries++) {
                const u = (this.rnd() * 2 - 1) * (ISLE - 9), v = (this.rnd() * 2 - 1) * (ISLE - 6);
                if (Math.hypot(u, v) < 5 || !onPad(lawn, u, v)) continue;
                if (!this.clear(i, u, v)) continue;
                const p = isleAt(i, u, v), m = new THREE.Mesh(coinGeo, coinMat);
                m.position.set(p.x, c.y + 2.4, p.z);
                this.scene.add(m);
                this.coins.push({ m, x: p.x, y: c.y, z: p.z, zone: i, back: 0 });
                k++;
            }
            // and gems, further out
            for (let k = 0, tries = 0; k < GEMS_PER_ISLE && tries < 80; tries++) {
                const u = (this.rnd() * 2 - 1) * (ISLE - 5), v = (this.rnd() * 2 - 1) * (ISLE - 4);
                if (Math.hypot(u, v) < 9 || !onPad(lawn, u, v) || !this.clear(i, u, v)) continue;
                if (this.coins.some((q) => q.zone === i && Math.hypot(q.x - isleAt(i, u, v).x, q.z - isleAt(i, u, v).z) < 4)) continue;
                const p = isleAt(i, u, v), g = new THREE.Group();
                g.add(this.gemLook(false), this.gemLook(true));
                g.position.set(p.x, c.y + 2.2, p.z);
                this.scene.add(g);
                const gem: Gem = { g, x: p.x, y: c.y, z: p.z, zone: i, back: 0, big: false };
                this.rollGem(gem);
                this.gems.push(gem);
                k++;
            }
        }
        this.windStreaks();
        for (const E of PREMIUM_EGGS) this.premStand(E);
    }

    /** is (u, v) on island i clear of its stands and raised pads (World 1's square lawns have nothing in the way)? */
    private clear(i: number, u: number, v: number): boolean {
        // World 1: the stall, the egg, the way up, the name board, and the trees in the corners
        if (worldOf(i) === 1) return ![[0, ISLE - 6], [-3, -(ISLE - 8)], [ISLE - 5, 0], [-ISLE + 3, 0]].some(([a, b]) => Math.hypot(u - a!, v - b!) < 5) && !(Math.abs(u) > ISLE - 8 && Math.abs(v) > ISLE - 8);
        return !(Object.values(SPOTS).some(([a, b]) => Math.hypot(u - a, v - b) < 5) || ZONES[i]!.pads.slice(1).some((p) => onPad(p, u, v)));
    }

    /** a gem's look: its model, or a cut crystal in its colours (a big one is bigger, and deeper violet) */
    private gemLook(big: boolean): THREE.Object3D {
        const m = placeModel(big ? 'biggem' : 'gem');
        if (m) { m.userData.big = big; return m; }
        const L = this.lib, col = big ? '#be4bdb' : '#e599f7';
        const g = new THREE.Group(), r = big ? 1.25 : 0.8;
        const top = new THREE.Mesh(L.own(new THREE.OctahedronGeometry(r, 0)), L.get(col, { emissive: col, ei: 0.55, rough: 0.15, metal: 0.2 }));
        top.scale.set(1, 1.4, 1); top.castShadow = true; g.add(top);
        g.userData.standIn = true; g.userData.big = big;
        return g;
    }

    /** a gem comes back: a big one one time in BIG_GEM_ODDS */
    private rollGem(gem: Gem): void {
        gem.big = Math.random() * BIG_GEM_ODDS < 1;
        for (const ch of gem.g.children) ch.visible = !!ch.userData.big === gem.big;
        gem.g.visible = true;
    }

    /** a premium egg's stand: a glowing plinth with the egg turning on it and a sign, hidden while its event is off */
    private premStand(E: PremiumEgg): void {
        const i = E.world === 1 ? 0 : W2, y = ZONES[i]!.y, [u, v] = PREM_SPOT, L = this.lib, root = new THREE.Group();
        this.scene.add(root);
        const dark = L.get('#1b2333', { metal: 0.5, rough: 0.35 }), lit = L.get(E.col, { emissive: E.col, ei: 1.1 }), green = L.get('#40c057', { emissive: '#40c057', ei: 1.2 });
        const p = isleAt(i, u, v);
        // square, so it needn't turn with the island
        for (const [h0, h1, r, m] of [[0, 1.2, 2.4, dark], [1.2, 1.45, 2.1, lit], [1.45, 1.6, 1.7, green]] as const) {
            const b = new THREE.Mesh(this.boxGeo, m); b.scale.set(r * 2, h1 - h0, r * 2); b.position.set(p.x, y + (h0 + h1) / 2, p.z); b.castShadow = b.receiveShadow = true; root.add(b);
        }
        const mesh = new THREE.Group();
        mesh.add(cyberEgg(E.col, E.col2, L));
        mesh.position.set(p.x, y + 3.9, p.z);
        root.add(mesh);
        // the sign stands behind it, facing the middle of the island
        const f = isleAt(i, 0, -1), c = isleAt(i, 0, 0), sp = isleAt(i, u, v + 3.6);
        for (const a of [-3.2, 3.2]) { const q = isleAt(i, u + a, v + 3.6), pole = new THREE.Mesh(this.boxGeo, dark); pole.scale.set(0.5, 8, 0.5); pole.position.set(q.x, y + 4, q.z); root.add(pole); }
        root.add(this.sign(sp.x, y + 8.4, sp.z, 9, 2.4, E.name.toUpperCase(), `${E.price} WOBUX · PRESS E`, E.col, f.x - c.x, f.z - c.z));
        root.visible = false;
        this.prem.push({ egg: E, zone: i, x: p.x, y: y + 3.9, z: p.z, mesh, root });
    }

    /** whether a premium egg is on sale now (its event is on) */
    private premLive(E: PremiumEgg): boolean { return eventLive(eventView(E.event), serverNow()); }
    private premRefresh(): void { for (const P of this.prem) P.root.visible = this.premLive(P.egg); }

    /** a box given along the way (u) and across it (v) from island i's middle, `y` up from its lawn */
    private box(i: number, u0: number, y0: number, v0: number, u1: number, y1: number, v1: number, m: Parameters<World['deco']>[6], solid = false): void {
        const p = isleAt(i, u0, v0), q = isleAt(i, u1, v1), y = ZONES[i]!.y, W = this.world;
        if (solid) W.solid(p.x, y + y0, p.z, q.x, y + y1, q.z, m); else W.deco(p.x, y + y0, p.z, q.x, y + y1, q.z, m);
    }

    private plat(x0: number, z0: number, x1: number, z1: number, y: number, thick: number, tag: string): Solid {
        const s = this.world.solid(x0, y - thick, z0, x1, y, z1, null, { tag });
        this.plats.push({ s, y });
        return s;
    }

    /** World 1: a square lawn, its stands and trees, and still clouds up to the next */
    private buildW1(i: number): void {
        const W = this.world, L = this.lib, Z = ZONES[i]!, c = zonePos(i), y = c.y, last = i === lastOf(1);
        const white = L.get('#ffffff'), trunk = L.get('#8b5a3c'), post = L.get('#e9ecef');
        const f = isleAt(i, 1, 0), ax = { x: f.x - c.x, z: f.z - c.z }, pp = { x: -ax.z, z: ax.x };
        const box = this.box.bind(this, i);

        W.deco(c.x - ISLE, y - 1.2, c.z - ISLE, c.x + ISLE, y, c.z + ISLE, L.get(Z.top));
        W.deco(c.x - ISLE, y - THICK, c.z - ISLE, c.x + ISLE, y - 1.2, c.z + ISLE, L.get(Z.side));
        this.plat(c.x - ISLE, c.z - ISLE, c.x + ISLE, c.z + ISLE, y, THICK, 'z' + i);
        const soil = L.get(Z.soil);
        W.deco(c.x - ISLE + 4, y - THICK - 5, c.z - ISLE + 4, c.x + ISLE - 4, y - THICK, c.z + ISLE - 4, soil);
        W.deco(c.x - ISLE + 10, y - THICK - 10, c.z - ISLE + 10, c.x + ISLE - 10, y - THICK - 5, c.z + ISLE - 10, soil);
        W.deco(c.x - ISLE + 16, y - THICK - 14, c.z - ISLE + 16, c.x + ISLE - 16, y - THICK - 10, c.z + ISLE - 16, soil);
        W.deco(c.x - 3.5, y, c.z - 3.5, c.x + 3.5, y + 0.12, c.z + 3.5, L.get('#ffffff', { emissive: '#ffffff', ei: 0.25, noShadow: true }));

        const stall = this.stand(i, 0, ISLE - 6, white, post);
        // the island's name, on the far side from the way up
        for (const b of [-7, 7]) box(-ISLE + 2.2, 0, b - 0.3, -ISLE + 2.8, 9, b + 0.3, post, true);
        const np = isleAt(i, -ISLE + 2.9, 0);
        this.sign(np.x, y + 8.2, np.z, 16, 3, Z.name.toUpperCase(), `ISLAND ${i + 1} OF ${lastOf(1) + 1} · WORLD 1`, Z.sign, ax.x, ax.z);

        if (!last) {
            const N = ZONES[i + 1]!;
            box(ISLE - 8, 0, -4, ISLE - 0.5, 0.14, 4, L.get(N.top, { emissive: N.top, ei: 0.35, noShadow: true }));
            box(ISLE - 2.4, 0, -9.3, ISLE - 1.8, 7, -8.7, post, true);
            const q = isleAt(i, ISLE - 2.5, -9);
            this.sign(q.x, y + 8, q.z, 12, 2.4, `UP: ${N.name.toUpperCase()}`, `HOP THE CLOUDS · BUBBLE OF ${short(bubbleFor(Z.rise))}`, N.sign, -ax.x, -ax.z);
            const cloudM = L.get('#ffffff', { rough: 0.9 }), puffM = L.get('#eef6ff', { rough: 0.9 }), restM = L.get(N.top, { emissive: N.top, ei: 0.3 });
            for (const cl of cloudsOf(i)) {
                const h = cl.half;
                W.deco(cl.x - h, cl.y - 1.6, cl.z - h, cl.x + h, cl.y, cl.z + h, cl.rest ? restM : cloudM);
                W.deco(cl.x - h * 0.7, cl.y - 3.2, cl.z - h * 0.7, cl.x + h * 0.7, cl.y - 1.6, cl.z + h * 0.7, puffM);
                W.deco(cl.x - h * 1.25, cl.y - 1.3, cl.z - h * 0.5, cl.x + h * 1.25, cl.y - 0.3, cl.z + h * 0.5, puffM);
                this.plat(cl.x - h, cl.z - h, cl.x + h, cl.z + h, cl.y, 1.6, cl.rest ? 'r' : 'c');
            }
        } else this.buildPortal(i, ISLE - 9, 0, 2);

        this.eggStand(i, -3, -(ISLE - 8));

        // gumball trees in the corners
        const leafGeo = L.own(new THREE.SphereGeometry(3.4, 14, 10));
        for (const [a, b] of [[ISLE - 4, -ISLE + 4], [-ISLE + 4, -ISLE + 4], [-ISLE + 9, ISLE - 3.5], [ISLE - 4, ISLE - 3.5]] as const) {
            const p = isleAt(i, a, b), h = 5 + this.rnd() * 3;
            W.solid(p.x - 0.7, y, p.z - 0.7, p.x + 0.7, y + h, p.z + 0.7, trunk);
            const m = new THREE.Mesh(leafGeo, L.get(FLAVORS[(i + ((this.rnd() * 4) | 0)) % 8]!.col, { rough: 0.35 }));
            m.position.set(p.x, y + h + 2.4, p.z); m.castShadow = true;
            this.scene.add(m);
        }
        this.isles.push({ x: c.x, y, z: c.z, stall });
    }

    /** Worlds 2 and 3: a shaped island (its pads), its stands, and a course of its own up to the next */
    private buildShaped(i: number): void {
        const L = this.lib, Z = ZONES[i]!, c = zonePos(i), y = c.y, w = worldOf(i), last = i === lastOf(w);
        const white = L.get('#ffffff'), post = L.get('#e9ecef');
        const f = isleAt(i, 1, 0), ax = { x: f.x - c.x, z: f.z - c.z };

        // what you walk on: every pad cut into strips (raised ones are solid all round)
        for (const pad of Z.pads) for (const st of padStrips(pad)) {
            const [x0, z0, x1, z1] = stripBox(i, st);
            const s = pad.wall ? this.world.solid(x0, y + pad.y - pad.depth, z0, x1, y + pad.y, z1, null, { tag: 'z' + i }) : this.plat(x0, z0, x1, z1, y + pad.y, pad.depth, 'z' + i);
            if (pad.ice) this.ice.add(s);
        }
        // drawn as plain shapes until the model comes
        const art = this.isleShapes(i);
        this.scene.add(art); this.isleArt.set(i, art);

        const [su, sv] = SPOTS.stall, [nu] = SPOTS.sign;
        const stall = this.stand(i, su, sv, white, post);
        // high enough that the camera, behind you as you arrive, looks under it
        for (const b of [-5.5, 5.5]) this.box(i, nu - 0.3, 0, b - 0.3, nu + 0.3, 12.4, b + 0.3, post, true);
        const np = isleAt(i, nu + 0.1, 0);
        this.sign(np.x, y + 11.6, np.z, 12.5, 2.8, Z.name.toUpperCase(), `ISLAND ${i - firstOf(w) + 1} OF ${lastOf(w) - firstOf(w) + 1} · WORLD ${w}`, Z.sign, ax.x, ax.z);

        if (!last) {
            const N = ZONES[i + 1]!, [lu] = SPOTS.launch, hop = Z.path === 'bounce' ? Z.rise / 2 : Z.rise;
            this.box(i, lu - 3.5, 0, -4, lu + 2.5, 0.14, 4, L.get(N.top, { emissive: N.top, ei: 0.35, noShadow: true }));
            this.box(i, lu + 0.2, 0, -6.8, lu + 0.8, 7, -6.2, post, true);
            const q = isleAt(i, lu + 0.5, -6.5);
            this.sign(q.x, y + 8, q.z, 13, 2.6, `UP: ${N.name.toUpperCase()}`, `${PATH_HINT[Z.path]} · BUBBLE OF ${short(bubbleFor(hop, w))}`, N.sign, -ax.x, -ax.z);
            for (const cl of cloudsOf(i)) this.addCourse(i, cl);
        } else if (w === 2) this.buildPortal(i, SPOTS.launch[0], SPOTS.launch[1], 3);
        const [eu, ev] = SPOTS.egg;
        this.eggStand(i, eu, ev);
        const [pu, pv] = SPOTS.spawn, sp = isleAt(i, pu, pv);
        this.isles.push({ x: sp.x, y, z: sp.z, stall });
    }

    /** an island's pads as plain extruded shapes (the stand-in for its model) */
    private isleShapes(i: number): THREE.Group {
        const Z = ZONES[i]!, c = zonePos(i), L = this.lib, g = new THREE.Group();
        const top = L.get(Z.top), side = L.get(Z.side);
        for (const pad of Z.pads) {
            const sh = new THREE.Shape(pad.pts.map(([u, v]) => new THREE.Vector2(u, v)));
            if (pad.hole) sh.holes.push(new THREE.Path(pad.hole.map(([u, v]) => new THREE.Vector2(u, v))));
            const geo = L.own(new THREE.ExtrudeGeometry(sh, { depth: pad.depth, bevelEnabled: false, curveSegments: 4 }));
            geo.rotateX(Math.PI / 2); geo.translate(0, pad.y, 0);
            const m = new THREE.Mesh(geo, [top, side]);
            m.castShadow = m.receiveShadow = true;
            g.add(m);
        }
        g.position.set(c.x, c.y, c.z); g.rotation.y = isleYaw(i);
        return g;
    }

    /** one platform on a World 2 course */
    private addCourse(i: number, cl: Cloud): void {
        const Z = ZONES[i]!, moves = cl.kind !== 'clouds' && cl.kind !== 'bounce' && cl.kind !== 'wind';
        const s = moves ? this.world.mover({ tag: cl.rest ? 'r' : 'c' }) : this.plat(cl.x - cl.half, cl.z - cl.half, cl.x + cl.half, cl.z + cl.half, cl.y, 1.6, cl.rest ? 'r' : 'c');
        if (cl.kind === 'bounce') this.bouncy.add(s);
        const mesh = this.platMesh(i, cl.rest);
        mesh.position.set(cl.x, cl.y, cl.z); mesh.scale.setScalar(cl.half);
        mesh.rotation.y = isleYaw(i);
        this.scene.add(mesh);
        const co: Course = { c: cl, zone: i, rise: Z.rise, s, mesh, moves, x: cl.x, y: cl.y, z: cl.z, half: cl.half, on: true, stood: 0, down: 0 };
        this.courses.push(co);
        if (moves) { this.byMover.set(s, co); this.placeCourse(co, 0); }
    }

    /** a platform's look, at unit size: the island's own (from its model), or a plain cloud in its colours */
    private platMesh(i: number, rest: boolean): THREE.Group {
        const id = rest ? 'plat_rest' : 'plat_' + isleId(i), m = placeModel(id);
        if (m) return m;
        const Z = ZONES[Math.min(ZONES.length - 1, i + 1)]!, L = this.lib, g = new THREE.Group();
        const a = rest ? L.get(Z.top, { emissive: Z.top, ei: 0.3 }) : L.get(ZONES[i]!.top, { rough: 0.8 }), b = L.get(ZONES[i]!.side, { rough: 0.9 });
        for (const [x, y, z, w, h, d, mm] of [[0, -0.175, 0, 2, 0.35, 2, a], [0, -0.525, 0, 1.4, 0.35, 1.4, b], [0, -0.17, 0, 2.5, 0.22, 1, b]] as const) {
            const k = new THREE.Mesh(this.boxGeo, mm); k.position.set(x, y, z); k.scale.set(w, h, d); k.castShadow = true; g.add(k);
        }
        g.userData.standIn = true;
        return g;
    }

    /** the sell stand at (u, v) on island i; returns where it is */
    private stand(i: number, u: number, S: number, white: Parameters<World['deco']>[6], post: Parameters<World['deco']>[6]): { x: number; z: number } {
        const Z = ZONES[i]!, sm = this.lib.get(Z.sign), y = Z.y, box = this.box.bind(this, i);
        const f = isleAt(i, 0, 1), c = isleAt(i, 0, 0), pp = { x: f.x - c.x, z: f.z - c.z };
        box(u - 4, 0, S - 1.2, u + 4, 3, S + 1.2, white, true);
        box(u - 4.2, 3, S - 1.5, u + 4.2, 3.4, S + 1.5, sm);
        for (const a of [-3.8, 3.8]) for (const b of [-1, 1]) box(u + a - 0.2, 3.4, S + b - 0.2, u + a + 0.2, 8, S + b + 0.2, post);
        for (let k = 0; k < 8; k++) box(u - 5 + k * 1.25, 8, S - 2.6, u - 5 + (k + 1) * 1.25, 8.6, S + 2.6, k % 2 ? white : sm);
        const sp = isleAt(i, u, S - 2.7);
        this.sign(sp.x, y + 10.4, sp.z, 9, 2.4, 'SELL', `×${short(Z.mult)} COINS`, Z.sign, -pp.x, -pp.z);
        return isleAt(i, u, S);
    }

    /** an egg on its plinth at (u, v), on the islands that have one */
    private eggStand(i: number, u: number, v: number): void {
        const tier = EGGS.findIndex((e) => e.zone === i);
        if (tier < 0) return;
        const E = EGGS[tier]!, Z = ZONES[i]!, y = Z.y, L = this.lib, box = this.box.bind(this, i);
        const f = isleAt(i, 0, 1), c = isleAt(i, 0, 0), pp = { x: f.x - c.x, z: f.z - c.z };
        const stone = L.get('#ced4da'), post = L.get('#e9ecef');
        box(u - 2.2, 0, v - 2.2, u + 2.2, 1.2, v + 2.2, stone, true);
        box(u - 1.6, 1.2, v - 1.6, u + 1.6, 1.5, v + 1.6, L.get(E.col, { emissive: E.col, ei: 0.3 }));
        const g = new THREE.Group();
        g.add(this.eggLook(tier));
        const ep = isleAt(i, u, v);
        g.position.set(ep.x, y + 3.7, ep.z);
        this.scene.add(g);
        for (const a of [-3.6, 3.6]) box(u + a - 0.25, 0, v - 4.6 - 0.25, u + a + 0.25, 8, v - 4.6 + 0.25, post, true);
        const es = isleAt(i, u, v - 4.3);
        this.sign(es.x, y + 8.6, es.z, 10, 2.4, E.name.toUpperCase(), `${short(eggPrice(tier))} COINS · PRESS E`, Z.sign, pp.x, pp.z);
        this.eggs.push({ tier, zone: i, x: ep.x, y: y + 3.7, z: ep.z, mesh: g });
    }

    /** an egg's shell: its model for World 2's and 3's, else a spotted egg in its colours */
    private eggLook(tier: number): THREE.Object3D {
        const E = EGGS[tier]!, L = this.lib;
        const m = E.world >= 2 ? placeModel('egg_' + E.id) : null;
        if (m) return m;
        const g = new THREE.Group();
        const shell = new THREE.Mesh(L.own(new THREE.SphereGeometry(1, 18, 14)), L.get(E.col, { rough: 0.3, emissive: E.col, ei: 0.15 }));
        shell.scale.set(1.7, 2.2, 1.7); shell.castShadow = true; g.add(shell);
        const spot = L.own(new THREE.SphereGeometry(0.34, 8, 6)), sm2 = L.get(E.col2, { rough: 0.4 });
        for (let k = 0; k < 9; k++) {
            const a = k * 2.4, v = -0.6 + (k % 5) * 0.32, r = Math.sqrt(1 - v * v);
            const sp2 = new THREE.Mesh(spot, sm2); sp2.position.set(Math.cos(a) * r * 1.66, v * 2.16, Math.sin(a) * r * 1.66); g.add(sp2);
        }
        g.userData.standIn = true;
        return g;
    }

    /** the portal to World `to`, at (u, v) on island i, facing the middle */
    private buildPortal(i: number, u: number, v: number, to: 2 | 3): void {
        const c = zonePos(i), p = isleAt(i, u, v), mesh = new THREE.Group();
        mesh.position.set(p.x, c.y, p.z);
        // its opening (the model's +z) faces back across the island
        mesh.rotation.y = isleYaw(i) - Math.PI / 2;
        this.scene.add(mesh);
        const P: Portal = { to, x: p.x, y: c.y, z: p.z, mesh, swirl: null };
        this.portals.push(P);
        this.portalLook(P);
        // its sides are solid
        const f = isleAt(i, 0, 1), o = isleAt(i, 0, 0), side = { x: f.x - o.x, z: f.z - o.z };
        for (const k of [-1, 1]) {
            const q = { x: p.x + side.x * 5.6 * k, z: p.z + side.z * 5.6 * k };
            this.world.solid(q.x - 1, c.y, q.z - 1, q.x + 1, c.y + 12, q.z + 1, null);
        }
        const sg = isleAt(i, u - 2, 8.5), ux = isleAt(i, 1, 0).x - o.x, uz = isleAt(i, 1, 0).z - o.z;
        this.sign(sg.x, c.y + 3.2, sg.z, 9, 2.2, `WORLD ${to}`, `REBIRTH ${to === 2 ? W2_REBIRTHS : W3_REBIRTHS} OPENS IT`, to === 2 ? '#e64980' : '#f59f00', -ux, -uz);
    }

    /** a portal's look: its model, or a ring with a swirling disc */
    private portalLook(P: Portal): void {
        P.mesh.clear();
        const m = placeModel(P.to === 2 ? 'portal' : 'portal3');
        P.mesh.userData.standIn = !m;
        if (m) { P.mesh.add(m); P.swirl = m.getObjectByName('swirl') ?? null; return; }
        const L = this.lib, [rc, re, dc] = P.to === 2 ? ['#ffd6f5', '#ff6bd6', '#c13bd0'] : ['#fff3bf', '#fcc419', '#f08c00'];
        const ring = new THREE.Mesh(L.own(new THREE.TorusGeometry(5.6, 0.9, 12, 40)), L.get(rc, { emissive: re, ei: 0.4 }));
        ring.position.y = 6.4; P.mesh.add(ring);
        const disc = new THREE.Mesh(L.own(new THREE.CircleGeometry(5, 40)), L.own(new THREE.MeshBasicMaterial({ color: dc, transparent: true, opacity: 0.75, side: THREE.DoubleSide })));
        disc.position.y = 6.4; P.mesh.add(disc);
        P.swirl = disc;
    }

    /** the models have come: swap the stand-ins (islands, their colliders, platforms, eggs, the portal) */
    private useModels(): void {
        for (const [i, art] of this.isleArt) {
            // models come a file at a time: an island already swapped has its colliders
            const md = gumModel(isleId(i)); if (!md || art.userData.model) continue;
            const m = placeModel(isleId(i))!; m.userData.model = true;
            m.position.copy(art.position); m.rotation.copy(art.rotation);
            art.removeFromParent(); this.scene.add(m); this.isleArt.set(i, m);
            // its colliders: boxes in the island's frame (it only turns by quarter turns, so they stay boxes)
            for (const b of md.cols) { const [x0, y0, z0, x1, y1, z1] = colBox(i, b); this.world.solid(x0, y0, z0, x1, y1, z1, null); }
        }
        for (const co of this.courses) if (co.mesh.userData.standIn) {
            const m = this.platMesh(co.zone, co.c.rest); if (m.userData.standIn) continue;
            m.position.copy(co.mesh.position); m.scale.copy(co.mesh.scale); m.rotation.copy(co.mesh.rotation); m.visible = co.mesh.visible;
            co.mesh.removeFromParent(); this.scene.add(m); co.mesh = m;
        }
        for (const e of this.eggs) if (EGGS[e.tier]!.world >= 2 && e.mesh.children[0]?.userData.standIn) { const m = this.eggLook(e.tier); if (!m.userData.standIn) { e.mesh.clear(); e.mesh.add(m); } }
        for (const P of this.portals) if (P.mesh.userData.standIn && gumModel(P.to === 2 ? 'portal' : 'portal3')) this.portalLook(P);
        if (gumModel('gem')) for (const gem of this.gems) if (gem.g.children.some((c) => c.userData.standIn)) {
            gem.g.clear(); gem.g.add(this.gemLook(false), this.gemLook(true));
            for (const ch of gem.g.children) ch.visible = !!ch.userData.big === gem.big;
        }
    }

    /** a board with words on its front, facing (fx, fz) */
    private sign(x: number, y: number, z: number, w: number, h: number, text: string, sub: string, bg: string, fx: number, fz: number): THREE.Mesh {
        const L = this.lib, tex = L.own(signTex(text, sub, bg));
        const back = L.get(bg, { rough: 0.8 });
        const front = L.own(new THREE.MeshBasicMaterial({ map: tex }));
        const m = new THREE.Mesh(L.own(new THREE.BoxGeometry(w, h, 0.4)), [back, back, back, back, front, back]);
        m.position.set(x, y, z); m.rotation.y = Math.atan2(fx, fz);
        this.scene.add(m);
        return m;
    }

    /** streaks of wind, shown round me while a gust blows */
    private windStreaks(): void {
        const n = 40, pts = new Float32Array(n * 6), geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
        const ls = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.55, fog: false }));
        ls.frustumCulled = false; ls.visible = false;
        this.scene.add(ls);
        this.wind = ls; this.windPts = pts;
    }

    private makeBall(col: string): { ball: THREE.Mesh; mat: THREE.MeshStandardMaterial } {
        const mat = new THREE.MeshStandardMaterial({ color: col, transparent: true, opacity: 0.72, roughness: 0.12, metalness: 0.05, emissive: col, emissiveIntensity: 0.18, depthWrite: false });
        const ball = new THREE.Mesh(this.ballGeo, mat);
        ball.visible = false; ball.renderOrder = 3;
        return { ball, mat };
    }

    /** grow or shrink a bubble toward its size, in front of the mouth */
    private poseBall(ball: THREE.Mesh, r: number, want: number, dt: number): number {
        r = Math.abs(want - r) < 0.01 ? want : lerp(r, want, Math.min(1, dt * 10));
        ball.visible = r > 0.05;
        if (ball.visible) {
            const wob = 1 + Math.sin(this.t * 3) * 0.02;
            ball.scale.set(r * wob, r / wob, r * wob);
            ball.position.set(0, 4.5 + r * 0.25, 0.75 + r * 0.92);
        }
        return r;
    }

    // ---------- the rules ----------
    private curWorld(): WorldN { return worldOf(this.save.at); }
    setArc(): void { this.arc = jumpArc(this.save.bubble, this.curWorld()); }
    private coinBoost(): number { return petMult(this.save.inv, this.save.eq) * rebirthCoins(this.save.rebirths); }
    private puffBoost(): number { return petPuff(this.save.inv, this.save.eq) * rebirthPuff(this.save.rebirths); }
    /** the pets walking with me, as codes of kind and variant only (so a level up doesn't make them anew) */
    private eqCodes(): string[] { const s = this.save; return s.eq.map((id) => s.inv.find((p) => p.id === id)).filter((p): p is PetInst => !!p).map((p) => petCode({ k: p.k, s: p.s })); }
    /** do I own this pass? (bought with Wobux on my account) */
    private has(p: GumPass): boolean { return this.cheatPasses || (accountStore.getState().acct?.owned ?? []).includes(p); }
    private passes(): GumPass[] { return (['gum_fast', 'gum_x10', 'gum_luck', 'gum_trash', 'gum_auto'] as const).filter((p) => this.has(p)); }

    private say(text: string): void { gumHud.setState({ msg: { id: ++this.msgId, text } }); }
    private no(text: string): void { this.say(text); this.engine?.sound.tone(180, 0.15, 'square', 0.04); }

    private earn(coins: number): void {
        if (coins <= 0) return;
        this.save.coins += coins; this.save.earned += coins; this.dirty = true;
        gumHud.setState({ gain: { id: ++this.msgId, text: '+' + short(coins) } });
    }

    sync(): void {
        // World 3's islands (the biggest file) once World 2 is open: its last island has the portal to World 3
        if (this.save.w2) void loadGumIsles3();
        const s = this.save, f = FLAVORS[s.flavor]!, here = ZONES[s.at]!, w = this.curWorld(), last = s.at === lastOf(w), T = this.trader.state;
        const hop = here.path === 'bounce' ? here.rise / 2 : here.rise, need = last ? 0 : bubbleFor(hop, w);
        const nz = last ? null : ZONES[s.at + 1]!;
        gumHud.setState({
            coins: s.coins, bubble: s.bubble, cap: f.cap, flavor: s.flavor, gum: s.gum, zone: s.at, top: s.top, jump: Math.round(jumpHeight(s.bubble, w)), w2: s.w2, w3: s.w3,
            gems: s.gems, gemBoost: gemBonus(s.inv, s.eq),
            next: nz ? { name: nz.name, need, fits: f.cap >= need, path: here.path } : null,
            portal: last && w < 3 ? { open: w === 1 ? canEnterW2(s) : canEnterW3(s), rebirths: s.rebirths, to: w === 1 ? 2 : 3, need: w === 1 ? W2_REBIRTHS : W3_REBIRTHS } : null,
            sell: this.near ? { value: sellValue(s.bubble, s.at, this.coinBoost()), mult: here.mult } : null,
            egg: this.nearEgg ? { tier: this.nearEgg.tier } : null,
            players: [...this.remotes.keys()].map((id) => ({ id, name: this.ctx.nameOf(id) })),
            inv: s.inv.slice(), eq: s.eq.slice(), seen: s.seen.slice(), rolls: s.rolls, slots: s.slots, maxPets: maxPets(s.slots),
            boost: this.coinBoost(), puff: this.puffBoost(), rebirths: s.rebirths, passes: this.passes(), auto: this.auto, trash: s.trash.slice(),
            trade: T ? { phase: T.phase, name: this.ctx.nameOf(T.peer), mine: T.mine.slice(), theirs: T.theirs.slice(), ready: T.ready, theirReady: T.theirReady } : null,
        });
        this.syncElev(true);
    }

    /** the elevation bar: how high I am in this world, and where its islands are */
    private syncElev(all: boolean): void {
        if (!this.me) return;
        const s = this.save, w = this.curWorld(), y = Math.round(this.me.y);
        if (!all) { if (gumHud.getState().elev?.y !== y) gumHud.setState({ elev: { ...gumHud.getState().elev!, y } }); return; }
        const marks: ElevMark[] = [];
        for (let i = firstOf(w); i <= lastOf(w); i++) marks.push({ i, name: ZONES[i]!.name, y: ZONES[i]!.y, col: ZONES[i]!.sign, reached: i <= s.top || w < openWorld(s), here: i === s.at });
        gumHud.setState({ elev: { world: w, y, top: ZONES[lastOf(w)]!.y + 40, marks } });
    }

    /** put me on island i */
    private goTo(i: number): void {
        const p = this.isles[i]!;
        this.cp.x = p.x; this.cp.y = p.y; this.cp.z = p.z; this.floorY = p.y;
        this.me.place(p.x, p.y + 0.3, p.z);
        this.me.snap(); this.rig.snap();
        this.ground = null; this.ride = null;
    }

    /** landed on (or standing on) something */
    private touched(s: Solid): void {
        this.ground = s;
        const co = this.byMover.get(s);
        this.ride = co ?? null;
        const tag = s.tag; if (!tag) return;
        this.floorY = s.y1;
        if (tag === 'r') { if (this.cp.y !== s.y1) { this.cp.x = (s.x0 + s.x1) / 2; this.cp.y = s.y1; this.cp.z = (s.z0 + s.z1) / 2; this.engine?.sound.pop(); this.say('Checkpoint!'); } }
        else if (tag[0] === 'z') this.arrive(Number(tag.slice(1)));
    }

    /** landed on island i */
    private arrive(i: number): void {
        const s = this.save, p = this.isles[i];
        if (!p) return;
        this.cp.x = p.x; this.cp.y = p.y; this.cp.z = p.z;
        if (i === s.at) return;
        const was = this.curWorld();
        s.at = i; this.dirty = true;
        if (worldOf(i) !== was) this.setArc();
        if (i > s.top && worldOf(i) <= openWorld(s)) {
            s.top = i;
            const Z = ZONES[i]!;
            this.earn(Math.floor(firstVisit(i) * rebirthCoins(s.rebirths)));
            this.say(`New island: ${Z.name}! Bubbles sell for ×${short(Z.mult)} here`);
            this.fx?.confetti(this.me.x, p.y, this.me.z, 90);
            this.engine?.sound.win();
            this.writeSave(true);
        }
        this.sync();
    }

    private puff(): void {
        const s = this.save, cap = FLAVORS[s.flavor]!.cap;
        this.puffT = PUFF;
        if (s.bubble >= cap) {
            if (!this.fullSaid) { this.fullSaid = true; this.say('Your bubble is full · sell it, or jump with it'); }
            return;
        }
        s.bubble = Math.min(cap, s.bubble + Math.max(1, Math.floor(GUMS[s.gum]!.power * this.puffBoost())));
        this.fullSaid = false; this.dirty = true;
        this.teach();
        const f = s.bubble / cap;
        const sound = this.engine?.sound;
        sound?.noise(0.13, 0.04, 640 + f * 460, 0.8);
        sound?.tone(155 + f * 160, 0.085, 'sine', 0.032, 250 + f * 320, 0.015);
        if (s.bubble >= cap) sound?.tone(490, 0.18, 'sine', 0.035, 740, 0.085);
        this.ballR *= 1.08;
        this.setArc(); this.sync();
    }

    /** every puff teaches the pets walking with me: each a little, more with Fast Learner. Every tenth level (and the
     *  first few) is worth a word. */
    private teach(): void {
        const s = this.save;
        let said = false;
        for (const id of s.eq) {
            const p = s.inv.find((q) => q.id === id); if (!p || (p.lv ?? 0) >= MAX_LEVEL) continue;
            if (!addXp(p, XP_PER_PUFF * instXp(p))) continue;
            const lv = p.lv ?? 0, pet = petById(p.k);
            this.engine?.sound.tone(880 + lv * 6, 0.12, 'triangle', 0.03, 1320 + lv * 8);
            if (!said && pet && (lv <= 3 || lv % 10 === 0 || lv === MAX_LEVEL)) {
                said = true;
                this.say(lv === MAX_LEVEL ? `${variantName(p.s, pet.name)} reached level ${MAX_LEVEL}, the top!` : `${variantName(p.s, pet.name)} is level ${lv}`);
                if (lv % 10 === 0) this.fx?.confetti(this.me.x, this.me.y, this.me.z, 30 + lv / 2);
            }
        }
    }

    private sell(): void {
        const s = this.save;
        if (!this.near) { this.say('Stand at the SELL stand to sell your bubble'); return; }
        if (s.bubble <= 0) { this.say('Blow a bubble first'); return; }
        const coins = sellValue(s.bubble, s.at, this.coinBoost());
        s.bubble = 0; this.fullSaid = false;
        this.earn(coins);
        const snd = this.engine?.sound;
        if (snd) {
            snd.pop();
            snd.tone(784, 0.095, 'triangle', 0.04, null, 0.075);
            snd.tone(1175, 0.17, 'sine', 0.029, null, 0.135);
        }
        this.setArc(); this.sync(); this.writeSave(false);
    }

    private paint(): void { const f = FLAVORS[this.save.flavor]!; this.ballMat.color.set(f.col); this.ballMat.emissive.set(f.col); }

    private buyFlavor(i: number): void {
        const s = this.save, f = FLAVORS[i];
        if (!f || i !== s.flavor + 1) return;
        if (i >= W2 && !s.w2) { this.no('World 2\'s flavors come with World 2'); return; }
        if (i >= W3 && !s.w3) { this.no('World 3\'s flavors come with World 3'); return; }
        if (s.coins < f.price) { this.no(`You need ${short(f.price - s.coins)} more coins`); return; }
        s.coins -= f.price; s.flavor = i; this.fullSaid = false;
        this.paint();
        this.say(`${f.name}! Your bubble now holds ${short(f.cap)}`);
        this.engine?.sound.spawn();
        this.sync(); this.writeSave(true);
    }

    private buyGum(i: number): void {
        const s = this.save, g = GUMS[i];
        if (!g || i !== s.gum + 1) return;
        if (i >= W2 && !s.w2) { this.no('World 2\'s gum comes with World 2'); return; }
        if (i >= W3 && !s.w3) { this.no('World 3\'s gum comes with World 3'); return; }
        if (s.coins < g.price) { this.no(`You need ${short(g.price - s.coins)} more coins`); return; }
        s.coins -= g.price; s.gum = i;
        this.say(`${g.name}! Every puff adds ${short(Math.floor(g.power * this.puffBoost()))}`);
        this.engine?.sound.spawn();
        this.sync(); this.writeSave(true);
    }

    private warp(i: number): void {
        const s = this.save;
        if (!this.isles[i] || !(i <= s.top || (s.w2 && i < W2) || (s.w3 && i < W3))) return;
        s.at = i; this.dirty = true;
        this.goTo(i);
        this.setArc();
        this.engine?.sound.spawn();
        gumHud.setState({ shop: null });
        this.sync();
    }

    /** through a portal: World 2 (or 3) opens for good, with its first flavor and gum */
    private enterWorld(to: 2 | 3): void {
        const s = this.save, ok = to === 2 ? canEnterW2(s) : canEnterW3(s), need = to === 2 ? W2_REBIRTHS : W3_REBIRTHS, base = firstOf(to);
        if (!ok) {
            if (this.t - this.portalSaid > 4) { this.portalSaid = this.t; this.no(`World ${to} opens at rebirth ${need} · you have ${s.rebirths}`); }
            return;
        }
        const first = to === 2 ? !s.w2 : !s.w3;
        if (to === 2) s.w2 = 1; else s.w3 = 1;
        s.flavor = Math.max(s.flavor, base); s.gum = Math.max(s.gum, base); s.top = Math.max(s.top, base); s.at = base; s.bubble = 0;
        this.fullSaid = false; this.paint();
        this.goTo(base); this.setArc();
        this.say(first ? `World ${to}! ${FLAVORS[base]!.name} and ${GUMS[base]!.name} are yours` : `Back to ${ZONES[base]!.name}`);
        this.fx?.confetti(this.me.x, this.me.y, this.me.z, 160);
        this.rig.shake = 0.8;
        if (first) this.engine?.sound.win(); else this.engine?.sound.spawn();
        this.sync(); this.writeSave(true);
    }

    /** start the climb again: coins, flavor, gum and islands go; pets stay; coins and puffs are boosted for good */
    private rebirth(): void {
        const s = this.save, ow = openWorld(s), z = rebirthZone(s.rebirths, ow), cost = rebirthCost(s.rebirths, ow);
        if (s.top < z) { this.no(`Reach ${ZONES[z]!.name} to rebirth`); return; }
        if (s.coins < cost) { this.no(`You need ${short(cost - s.coins)} more coins`); return; }
        const home = firstOf(ow);
        s.rebirths++; s.coins = 0; s.bubble = 0; s.flavor = home; s.gum = home; s.top = home; s.at = home; this.fullSaid = false;
        this.paint();
        this.goTo(home);
        this.setArc();
        gumHud.setState({ shop: null });
        this.say(`Rebirth ${s.rebirths}! Coins ×${rebirthCoins(s.rebirths)} and puffs ×${rebirthPuff(s.rebirths)} for good`);
        this.fx?.confetti(this.me.x, this.me.y, this.me.z, 160);
        this.rig.shake = 1;
        this.engine?.sound.win();
        this.sync(); this.writeSave(true); this.report();
    }

    private openShop(tab: ShopTab | null): void { gumHud.setState({ shop: tab, petsOpen: null }); this.engine?.sound.click(); }
    private openPets(tab: PetsTab | null): void { gumHud.setState({ petsOpen: tab, shop: null }); this.engine?.sound.click(); }
    private toggleElev(): void {
        this.elevOn = !this.elevOn;
        try { localStorage.setItem(ELEV_KEY, this.elevOn ? '1' : '0'); } catch { /* fine */ }
        gumHud.setState({ elevOn: this.elevOn });
    }

    // ---------- pets ----------
    private petsChanged(): void {
        const s = this.save;
        s.eq = s.eq.filter((id) => s.inv.some((p) => p.id === id));
        this.trail.set(this.eqCodes());
        this.dirty = true;
        this.setArc(); this.sync(); this.writeSave(false);
    }

    private addPet(k: string, v: Variant): PetInst {
        const s = this.save, inst: PetInst = { id: s.next++, k, s: v };
        s.inv.push(inst);
        if (!s.seen.includes(k)) s.seen.push(k);
        return inst;
    }

    /** take a pet along, or leave it at home */
    private equip(id: number): void {
        const s = this.save, i = s.eq.indexOf(id);
        if (i >= 0) s.eq.splice(i, 1);
        else if (!s.inv.some((p) => p.id === id)) return;
        else { if (s.eq.length >= MAX_EQUIPPED) s.eq.shift(); s.eq.push(id); }
        this.engine?.sound.click();
        this.petsChanged();
    }

    private busy(): number[] { return this.trader.state?.mine ?? []; }

    private release(id: number): void {
        const s = this.save, i = s.inv.findIndex((p) => p.id === id);
        if (i < 0) return;
        if (this.busy().includes(id)) { this.no('That pet is on the trading table'); return; }
        s.inv.splice(i, 1);
        this.engine?.sound.pop();
        this.petsChanged();
    }

    /** five pets of one kind in one variant become one of the next: plain to shiny, shiny to rainbow, rainbow to cosmic,
     *  and on to void, celestial and divine. The new one keeps the highest level and the best enchant of the five. */
    private fuse(k: string, from: Variant): void {
        const s = this.save, busy = this.busy();
        if (from >= TOP_VARIANT) return;
        const same = s.inv.filter((p) => p.k === k && p.s === from && !busy.includes(p.id));
        const pet = petById(k), to = (from + 1) as Variant;
        if (!pet || same.length < FUSE) return;
        // the ones left at home go first, then the least grown
        const tier = (p: PetInst): number => readEnchant(p.e)?.tier ?? 0;
        same.sort((a, b) => (s.eq.includes(a.id) ? 1 : 0) - (s.eq.includes(b.id) ? 1 : 0) || (a.lv ?? 0) - (b.lv ?? 0) || tier(a) - tier(b));
        const five = same.slice(0, FUSE), used = new Set(five.map((p) => p.id));
        s.inv = s.inv.filter((p) => !used.has(p.id));
        const made = this.addPet(k, to), lv = Math.max(...five.map((p) => p.lv ?? 0)), best = five.reduce((a, p) => (tier(p) > tier(a) ? p : a), five[0]!);
        if (lv) { made.lv = lv; const xp = Math.max(...five.filter((p) => (p.lv ?? 0) === lv).map((p) => p.xp ?? 0)); if (xp && lv < MAX_LEVEL) made.xp = xp; }
        if (readEnchant(best.e)) made.e = best.e;
        s.eq = bestPets(s.inv);
        this.say(`${variantName(to, pet.name)}! Worth ${VARIANTS[to]!.bonus} times a plain one`);
        const snd = this.engine?.sound;
        if (snd) [784, 988, 1318, 1568, 2093, 2637, 3136, 3520, 4186].slice(0, 3 + to).forEach((f, i) => snd.tone(f, 0.2, 'triangle', 0.07, null, i * 0.08));
        this.fx?.confetti(this.me.x, this.me.y, this.me.z, 50 + 40 * to);
        if (to >= 2) { this.rig.shake = Math.max(this.rig.shake, Math.min(1.6, 0.4 * to)); this.ctx.mesh?.send({ w: petCode({ k, s: to }) }, { reliable: true }); }
        this.petsChanged(); this.writeSave(true);
    }

    /** spend gems on a pet: a new enchant, rolled (it replaces the one it had) */
    private enchant(id: number): void {
        const s = this.save, p = s.inv.find((q) => q.id === id), pet = p && petById(p.k);
        if (!p || !pet) return;
        if (this.busy().includes(id)) { this.no('That pet is on the trading table'); return; }
        const cost = enchantCost(p.k);
        if (s.gems < cost) { this.no(`You need ${cost - s.gems} more gems · they lie about on every island`); return; }
        s.gems -= cost;
        p.e = rollEnchant(Math.random(), Math.random());
        const tier = readEnchant(p.e)!.tier;
        this.say(`${variantName(p.s, pet.name)}: ${enchantName(p.e)}!`);
        const snd = this.engine?.sound;
        if (snd) [659, 880, 1175, 1568, 2093].slice(0, tier).forEach((f, i) => snd.tone(f, 0.18, 'sine', 0.06, null, i * 0.07));
        if (tier >= 4) { this.fx?.confetti(this.me.x, this.me.y, this.me.z, 40 * tier); this.rig.shake = Math.max(this.rig.shake, 0.3 * tier); }
        this.petsChanged(); this.writeSave(true);
    }

    private buySlots(): void {
        const s = this.save, price = SLOT_PRICES[s.slots];
        if (price === undefined) return;
        if (s.coins < price) { this.no(`You need ${short(price - s.coins)} more coins`); return; }
        s.coins -= price; s.slots++;
        this.say(`Pet storage is now ${maxPets(s.slots)}`);
        this.engine?.sound.spawn();
        this.sync(); this.writeSave(true);
    }

    private toggleAuto(): void {
        if (!this.has('gum_auto')) { this.no('Auto Summon is a pass · get it in the shop'); this.openShop('passes'); return; }
        this.auto = !this.auto;
        this.say(this.auto ? 'Auto Summon on: it opens eggs while you stand here' : 'Auto Summon off');
        this.engine?.sound.click();
        this.sync();
    }

    private toggleTrash(k: string): void {
        const s = this.save, p = petById(k);
        if (!p || p.rarity === 'secret') return;
        if (!this.has('gum_trash')) { this.no('Auto Pet Delete is a pass · get it in the shop'); this.openShop('passes'); return; }
        const i = s.trash.indexOf(k);
        if (i >= 0) s.trash.splice(i, 1); else s.trash.push(k);
        this.engine?.sound.click();
        this.dirty = true;
        this.sync(); this.writeSave(false);
    }

    /** how many eggs one open is: 10 with the pass, else 3 if R, else 1 */
    private hatch(n: number): void {
        const s = this.save, egg = this.nearEgg, snd = this.engine?.sound;
        if (!egg || this.hatching || !(n === 1 || n === 3 || n === 10)) return;
        if (n === 10 && !this.has('gum_x10')) { this.no('Summon 10x is a pass · get it in the shop'); this.openShop('passes'); return; }
        const price = eggPrice(egg.tier), cost = price * n;
        if (s.inv.length + n > maxPets(s.slots)) { this.auto = false; this.no('Your pet storage is full · release some, or buy more room (P)'); this.sync(); return; }
        if (s.coins < cost) { this.no(`You need ${short(cost - s.coins)} more coins`); return; }
        s.coins -= cost; s.rolls += n;
        // the pets are mine from this moment (or gone, if I throw that kind away); the rest is the show
        const items: Hatching['items'] = [], luck = this.has('gum_luck'), bin = this.has('gum_trash') ? s.trash : [];
        let best = 0, binned = 0;
        for (let i = 0; i < n; i++) {
            const pet = rollPet(egg.tier, Math.random(), luck), v = rollVariant(Math.random()), isNew = !s.seen.includes(pet.id);
            // shinies (and better) and secrets are never thrown away
            const gone = !v && pet.rarity !== 'secret' && bin.includes(pet.id);
            const inst: PetInst = gone ? { id: 0, k: pet.id, s: v } : this.addPet(pet.id, v);
            if (gone) { binned++; if (!s.seen.includes(pet.id)) s.seen.push(pet.id); }
            items.push({ inst, pet, isNew, gone });
            const b = items[best]!;
            if ((b.gone && !gone) || (!gone && (rank(pet.rarity) > rank(b.pet.rarity) || (rank(pet.rarity) === rank(b.pet.rarity) && inst.s > b.inst.s)))) best = i;
        }
        s.eq = bestPets(s.inv);
        const T = hatchTimes(this.has('gum_fast'));
        this.hatching = { t: 0, egg, items, best, shown: [], beam: null, burst: false, burstAt: T.burst, hold: T.hold };
        this.dirty = true;
        if (binned) this.say(`${binned} thrown away (Auto Pet Delete)`);
        this.sync(); this.writeSave(true);
        if (snd) { for (let i = 0; i < 6; i++) snd.noise(0.05, 0.05, 700 + i * 180, 3, i * T.burst / 7); snd.tone(200, T.burst * 0.55, 'sawtooth', 0.03, 900, T.burst / 3); }
    }

    /** the egg rattles, bursts, and the pets hang there until you've had a look */
    private stepHatch(dt: number): void {
        const H = this.hatching, eng = this.engine;
        if (!H || !eng) return;
        H.t += dt;
        // how big a show: the rarity, and more for each step of variant
        const egg = H.egg, top = H.items[H.best]!, r = top.gone ? 0 : rank(top.pet.rarity) + top.inst.s;
        if (!H.burst) {
            const k = Math.min(1, H.t / H.burstAt);
            egg.mesh.rotation.z = Math.sin(H.t * 42) * 0.32 * k;
            egg.mesh.scale.setScalar(1 + k * 0.35);
            if (H.t < H.burstAt) return;
            H.burst = true;
            egg.mesh.visible = false;
            // in rows of five, facing me
            const dx = this.me.x - egg.x, dz = this.me.z - egg.z, d = Math.hypot(dx, dz) || 1, px = -dz / d, pz = dx / d, n = H.items.length;
            const cols = Math.min(5, n), gap = n > 3 ? 3.2 : 5.2, sc = n > 3 ? 0.55 : 1;
            H.items.forEach((it, i) => {
                const g = makePet(it.pet, it.inst.s), col = i % cols, row = Math.floor(i / cols), o = (col - (Math.min(cols, n - row * cols) - 1) / 2) * gap;
                g.position.set(egg.x + px * o, egg.y + row * 3, egg.z + pz * o);
                g.rotation.y = Math.atan2(dx, dz);
                g.scale.setScalar(0.1);
                g.userData.row = row; g.userData.sc = sc * (it.gone ? 0.6 : 1);
                this.scene.add(g); H.shown.push(g);
            });
            const col = top.inst.s === 1 ? '#fff7c2' : top.inst.s ? VARIANTS[top.inst.s]!.col : RARITY[top.pet.rarity].col === '#1d2350' ? '#ffd43b' : RARITY[top.pet.rarity].col;
            const beam = new THREE.Mesh(this.beamGeo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.16 + r * 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
            beam.position.set(egg.x, egg.y + 10, egg.z);
            this.scene.add(beam); H.beam = beam;
            this.fx?.confetti(egg.x, egg.y - 4, egg.z, 40 + r * 35);
            if (r >= 3) this.rig.shake = Math.max(this.rig.shake, r >= 5 ? 1.2 : 0.5);
            const snd = eng.sound, notes = [523, 659, 784, 1046, 1318, 1568, 2093, 2637].slice(0, Math.min(8, 2 + r));
            notes.forEach((f, i) => snd.tone(f, 0.22, 'triangle', 0.07, null, i * 0.09));
            if (r >= 4) notes.forEach((f, i) => snd.tone(f * 1.5, 0.3, 'sine', 0.05, null, 0.1 + notes.length * 0.09 + i * 0.07));
            if (r >= 5 || top.inst.s >= 2) { snd.win(); this.ctx.mesh?.send({ w: petCode(top.inst) }, { reliable: true }); }
            gumHud.setState({ hatch: { id: ++this.msgId, items: H.items.map((it) => ({ code: petCode(it.inst), isNew: it.isNew, gone: it.gone })), best: H.best } });
            this.trail.set(this.eqCodes());
            return;
        }
        const u = H.t - H.burstAt, pop = Math.min(1, u / 0.3), size = 2.3 * (pop < 1 ? pop * (2.2 - 1.2 * pop) : 1);
        H.shown.forEach((g, i) => {
            g.scale.setScalar(size * (g.userData.sc as number) * (i === H.best ? 1.15 : 0.9));
            g.position.y = egg.y + (g.userData.row as number) * 3 + Math.min(1, u / 0.4) * 3.2 + Math.sin(this.t * 3 + i) * 0.3;
            g.rotation.y += dt * (i === H.best ? 1.6 : 0.8);
            animatePet(g, this.t + i * 0.7);
        });
        if (H.beam) { H.beam.rotation.y += dt * 0.8; H.beam.scale.x = H.beam.scale.z = 1 + Math.sin(this.t * 5) * 0.08; }
        // a look at it, then on to the next (sooner if you press E again; rare ones stay a little longer)
        const hold = H.hold + Math.min(2, r * 0.25) * (H.hold / 2.2), inp = eng.input;
        const skip = u > Math.min(0.6, H.hold * 0.5) && (inp.pressed('use') || inp.pressed('gOpen3') || inp.pressed('gOpen10'));
        if (u > hold || skip) this.endHatch();
    }

    private endHatch(): void {
        const H = this.hatching; if (!H) return;
        this.hatching = null;
        for (const g of H.shown) freePet(g);
        if (H.beam) { H.beam.removeFromParent(); (H.beam.material as THREE.Material).dispose(); }
        H.egg.mesh.visible = true; H.egg.mesh.rotation.z = 0; H.egg.mesh.scale.setScalar(1);
        if (H.egg.temp) H.egg.mesh.removeFromParent();
        gumHud.setState({ hatch: null });
        // a premium show opened from the shop goes back to it
        if (this.premAfter && !this.gone) { this.premAfter = false; const st = gumHud.getState(); if (!st.shop && !st.petsOpen) gumHud.setState({ shop: 'premium' }); }
    }

    // ---------- premium eggs (shared/premium.ts: bought with Wobux, rolled by the server) ----------
    /** buy and hatch n of a premium egg: null when it went through, else what went wrong */
    private async buyPremium(id: string, n: number): Promise<string | null> {
        const s = this.save, E = premiumEgg(id);
        if (!E || this.gone || this.ctx.watching) return 'That egg isn\'t for sale';
        if (this.premBusy || this.hatching) return 'Wait for this hatch to finish';
        if (!signedIn()) return 'Make a free account from the menu to buy premium eggs';
        if (!E.counts.includes(n)) return `${E.name} isn't sold in that many`;
        if (!this.premLive(E)) return `${E.name} isn't on sale right now`;
        const lock = premiumLocked(E, { w2: !!s.w2, top: s.top, rebirths: s.rebirths });
        if (lock) return lock;
        if (s.inv.length + n > maxPets(s.slots)) return 'Your pet storage is full · release some, or buy more room (P)';
        const wobux = accountStore.getState().acct?.wobux ?? 0, cost = E.price * n;
        if (wobux < cost) return `You need ${(cost - wobux).toLocaleString('en-US')} more Wobux`;
        this.premBusy = true; gumHud.setState({ premBusy: true });
        // the server checks the egg's lock against my saved progress: send it first
        this.writeSave(true); await flushSave();
        const r = await serverCall('gegg', { egg: id, n });
        this.premBusy = false;
        if (this.gone) return null;   // the pets wait on the server; the next visit takes them
        gumHud.setState({ premBusy: false });
        if (!r.ok) { this.no(r.e); return r.e; }
        void refreshAccount();
        this.premDeliver(r.pets, E);
        return null;
    }

    /** premium pets from an earlier visit that never got into the save (a page closed mid-hatch) */
    private async premWaiting(): Promise<void> {
        if (!signedIn() || this.ctx.watching) return;
        const r = await serverCall('gwait', {});
        if (r.ok && r.pets.length && !this.gone) this.premDeliver(r.pets, null);
    }

    /** put premium hatches in my save (once each), tell the server, and (bought just now) put on the show */
    private premDeliver(list: PremiumHatch[], E: PremiumEgg | null): void {
        const s = this.save, bin = this.has('gum_trash') ? s.trash : [];
        const already = list.filter((h) => s.ph.includes(h.id)).map((h) => h.id);
        const fresh = list.filter((h) => !s.ph.includes(h.id) && petById(h.k));
        // ones bought just now were checked for room; ones from before wait while storage is full
        const take = E ? fresh : fresh.slice(0, Math.max(0, maxPets(s.slots) - s.inv.length));
        const items: Hatching['items'] = [];
        let best = 0, binned = 0;
        for (const h of take) {
            const pet = petById(h.k)!, v = asVariant(h.s), isNew = !s.seen.includes(pet.id);
            const gone = !v && pet.rarity !== 'secret' && bin.includes(pet.id);
            const inst: PetInst = gone ? { id: 0, k: pet.id, s: v } : this.addPet(pet.id, v);
            if (gone) { binned++; if (!s.seen.includes(pet.id)) s.seen.push(pet.id); }
            s.ph.push(h.id); s.rolls++;
            items.push({ inst, pet, isNew, gone });
            const b = items[best]!, i = items.length - 1;
            if ((b.gone && !gone) || (!gone && (rank(pet.rarity) > rank(b.pet.rarity) || (rank(pet.rarity) === rank(b.pet.rarity) && inst.s > b.inst.s)))) best = i;
        }
        s.ph = s.ph.slice(-PH_KEEP);
        s.eq = bestPets(s.inv);
        this.dirty = true;
        const wait = fresh.length - take.length;
        gumHud.setState({ premWait: wait });
        if (wait) this.no(`${wait} premium pet${wait > 1 ? 's wait' : ' waits'} for room · release some, or buy more room (P)`);
        this.petsChanged(); this.writeSave(true);
        // once the save with them is on the server, they stop waiting there
        const got = [...already, ...take.map((h) => h.id)];
        if (got.length) void flushSave().then(() => serverCall('ggot', { ids: got }));
        if (!items.length) return;
        if (binned) this.say(`${binned} thrown away (Auto Pet Delete)`);
        if (!E) { this.say(`${take.length} premium pet${take.length > 1 ? 's' : ''} from your last visit ${take.length > 1 ? 'are' : 'is'} in your pets`); return; }
        // the show: at the stand if I'm at it, else an egg in front of me
        const P = this.prem.find((q) => q.egg.id === E.id && this.premNear === E.id);
        let egg: EggStand;
        if (P) egg = { tier: -1, zone: P.zone, x: P.x, y: P.y, z: P.z, mesh: P.mesh };
        else {
            let g = this.premShow.get(E.id);
            if (!g) { g = new THREE.Group(); g.add(cyberEgg(E.col, E.col2, this.lib)); this.premShow.set(E.id, g); }
            const yaw = this.me.yaw, x = this.me.x + Math.sin(yaw) * 7, z = this.me.z + Math.cos(yaw) * 7, y = this.me.y + 3.4;
            g.position.set(x, y, z); g.visible = true; g.rotation.set(0, 0, 0); g.scale.setScalar(1);
            this.scene.add(g);
            egg = { tier: -1, zone: s.at, x, y, z, mesh: g, temp: true };
        }
        this.premAfter = gumHud.getState().shop === 'premium';
        gumHud.setState({ shop: null });
        const T = hatchTimes(this.has('gum_fast')), snd = this.engine?.sound;
        this.hatching = { t: 0, egg, items, best, shown: [], beam: null, burst: false, burstAt: T.burst, hold: T.hold };
        this.sync();
        if (snd) { for (let i = 0; i < 6; i++) snd.noise(0.05, 0.05, 700 + i * 180, 3, i * T.burst / 7); snd.tone(200, T.burst * 0.55, 'sawtooth', 0.03, 900, T.burst / 3); }
    }

    // ---------- trading (the protocol is in trade.ts) ----------
    private tradeDo(give: number[], get: string[]): void {
        const s = this.save, out = new Set(give);
        s.inv = s.inv.filter((p) => !out.has(p.id));
        for (const c of get) {
            const p = readCode(c); if (!p) continue;
            const got = this.addPet(p.k, p.s);
            if (p.lv) got.lv = p.lv;
            if (p.e) got.e = p.e;
        }
        s.eq = bestPets(s.inv);
        this.say('Trade done!');
        this.engine?.sound.tone(392, 0.14, 'triangle', 0.045, null, 0, -0.3);
        this.engine?.sound.tone(587, 0.21, 'triangle', 0.04, null, 0.09, 0.3);
        this.fx?.confetti(this.me.x, this.me.y, this.me.z, 60);
        this.petsChanged(); this.writeSave(true);
    }

    // ---------- the leaderboards ----------
    /** tell my account what's new since last time: eggs opened, coins earned (as a score), rebirths */
    private report(): void {
        if (!accountStore.getState().acct || this.ctx.watching) return;
        const s = this.save, add: Record<string, number> = {};
        const eggs = Math.min(3000, s.rolls - s.told.eggs), score = Math.min(300, gumCoinScore(s.earned) - s.told.coins), reb = Math.min(5, s.rebirths - s.told.reb);
        if (eggs > 0) { add.gum_eggs = eggs; s.told.eggs += eggs; }
        if (score > 0) { add.gum_coins = score; s.told.coins += score; }
        if (reb > 0) { add.gum_rebirth = reb; s.told.reb += reb; }
        if (!Object.keys(add).length) return;
        this.ctx.stats(add);
        this.writeSave(true);
    }

    // ---------- admin powers ----------
    /** the admin panel's powers. Everyone in Wobble Gum runs only themselves, so they all work alone and online. */
    cheats(): Cheat[] {
        if (this.ctx.watching || this.gone || !this.me) return [];
        const s = this.save, ow = openWorld(s), last = lastOf(ow);
        const done = (msg: string) => { this.say(msg); this.engine?.sound.spawn(); this.sync(); this.writeSave(true); };
        return [
            { id: 'coins', label: 'Lots of coins', hint: 'Adds a lot of coins for where you are', act: () => { this.earn(rebirthCost(s.rebirths + 3, openWorld(s))); done('Coins!'); } },
            { id: 'gems', label: 'Lots of gems', hint: 'Adds 5,000 gems, for enchanting', act: () => { s.gems += 5000; done('Gems!'); } },
            {
                id: 'gear', label: 'Best flavor and gum', hint: 'The best of the world you are in',
                act: () => {
                    const top = lastOf(openWorld(s));
                    s.flavor = top; s.gum = top; this.fullSaid = false;
                    this.paint(); this.setArc();
                    done('The best flavor and gum');
                },
            },
            { id: 'fill', label: 'Fill my bubble', hint: 'Blows my bubble up to the flavor\'s limit at once', act: () => { this.fillBubble(); done('Bubble full'); } },
            { id: 'full', label: 'Bubble always full', hint: 'My bubble refills by itself, even after selling it', on: () => this.cheatFull, act: () => { this.cheatFull = !this.cheatFull; } },
            { id: 'isles', label: 'Unlock every island', hint: 'Every island opens for warping (no first-visit coins)', act: () => { s.top = last; done('Every island is open'); } },
            { id: 'top', label: 'Warp to the top island', hint: `Opens and goes to ${ZONES[last]!.name}`, act: () => { s.top = last; this.warp(last); done(ZONES[last]!.name); } },
            {
                id: 'w2', label: 'Open World 2', hint: `Rebirth ${W2_REBIRTHS}, The Wobbleverse reached, and through the portal`,
                act: () => { s.rebirths = Math.max(s.rebirths, W2_REBIRTHS); s.top = Math.max(s.top, W2 - 1); this.enterWorld(2); done('World 2'); },
            },
            {
                id: 'w3', label: 'Open World 3', hint: `World 2, rebirth ${W3_REBIRTHS}, The Gum Core reached, and through the portal`,
                act: () => { s.w2 = 1; s.rebirths = Math.max(s.rebirths, W3_REBIRTHS); s.top = Math.max(s.top, W3 - 1); this.enterWorld(3); done('World 3'); },
            },
            { id: 'passes', label: 'Every pass (this visit)', hint: 'Fast Summon, Summon 10x, Extra Luck, Auto Pet Delete and Auto Summon, until you leave', on: () => this.cheatPasses, act: () => { this.cheatPasses = !this.cheatPasses; this.sync(); } },
            {
                id: 'pets', label: 'Every pet (shiny)', hint: 'The most pet storage, and a shiny of every kind of pet that still fits',
                act: () => {
                    s.slots = SLOT_PRICES.length;
                    let n = 0;
                    for (const p of PETS) { if (s.inv.length >= Math.min(500, maxPets(s.slots))) break; this.addPet(p.id, 1); n++; }
                    s.eq = bestPets(s.inv);
                    this.petsChanged();
                    done(n ? `${n} shiny pets added` : 'No room for more pets');
                },
            },
            {
                id: 'tiers', label: 'Rainbow to divine pets', hint: 'One of each variant from rainbow to divine, of the best kind of pet you have (or a Gum Pup)',
                act: () => {
                    const k = [...s.inv].sort((a, b) => (petById(b.k)?.coins ?? 0) - (petById(a.k)?.coins ?? 0))[0]?.k ?? 'pup';
                    if (s.inv.length + 5 > maxPets(s.slots)) { done('No room for more pets'); return; }
                    for (let v = 2; v <= TOP_VARIANT; v++) this.addPet(k, v as Variant);
                    s.eq = bestPets(s.inv);
                    this.petsChanged();
                    done(`${variantName(2, petById(k)!.name)} to ${variantName(TOP_VARIANT, petById(k)!.name)}`);
                },
            },
            {
                id: 'levels', label: 'Pets to level 100', hint: 'The pets walking with you go to the top level',
                act: () => { for (const id of s.eq) { const p = s.inv.find((q) => q.id === id); if (p) { p.lv = MAX_LEVEL; delete p.xp; } } this.petsChanged(); done(`Level ${MAX_LEVEL}`); },
            },
            { id: 'rebirth', label: 'Add a rebirth', hint: 'One more rebirth boost, keeping everything else', act: () => { s.rebirths++; this.setArc(); done(`Rebirth ${s.rebirths}: coins ×${rebirthCoins(s.rebirths)}, puffs ×${rebirthPuff(s.rebirths)}`); } },
        ];
    }

    private fillBubble(): void {
        const s = this.save;
        s.bubble = FLAVORS[s.flavor]!.cap;
        this.fullSaid = true; this.dirty = true;
        this.setArc(); this.sync();
    }

    private writeSave(now: boolean): void {
        const t = performance.now();
        if (!now && t - this.savedAt < 4000) { this.dirty = true; return; }
        this.savedAt = t; this.dirty = false;
        this.ctx.save('p', JSON.stringify(this.save));
    }

    // ---------- every step ----------
    /** where a moving platform is at this moment; carries whoever stands on it */
    private placeCourse(co: Course, dt: number): void {
        const b = this.me?.body, p = cloudPose(co.c, co.rise, this.t, this.pose);
        let on = p.on;
        if (co.c.kind === 'crumble') {
            if (co.down > 0) { co.down -= dt; on = false; if (co.down <= 0) co.stood = 0; }
            else if (co.stood > CRUMBLE_AFTER) { co.down = CRUMBLE_BACK; on = false; this.engine?.sound.noise(0.25, 0.06, 300, 2); }
        }
        const x = co.c.x + p.dx, y = co.c.y + p.dy, z = co.c.z + p.dz, half = p.half;
        // ride along: whoever stood on it last step moves with it (and stops at anything in the way)
        if (b && this.ride === co && b.grounded) { b.y += y - co.y; sweep(b, this.query, x - co.x, z - co.z, co.s); }
        co.x = x; co.y = y; co.z = z; co.half = half; co.on = on;
        const s = co.s, under = !on || (b ? b.y < y - 0.05 : false);
        s.x0 = x - half; s.x1 = x + half; s.z0 = z - half; s.z1 = z + half;
        s.y1 = under ? -1e6 : y; s.y0 = s.y1 - 1.6;
        const m = co.mesh;
        m.position.set(x, y, z); m.scale.setScalar(half);
        m.visible = on && !(p.warn && Math.floor(this.t * 10) % 2 === 0);
        if (co.c.kind === 'crumble' && co.stood > 0 && on) { m.position.x += (Math.random() - 0.5) * 0.25; m.position.z += (Math.random() - 0.5) * 0.25; }
    }

    fixedUpdate(dt: number): void {
        const eng = this.engine;
        if (!eng || this.gone) return;
        this.t += dt;
        const inp = eng.input, me = this.me, b = me.body, s = this.save, hud = gumHud.getState();
        if (this.cheatFull && s.bubble < FLAVORS[s.flavor]!.cap) this.fillBubble();

        // World 2's moving platforms first (they carry whoever rides them), then the still ones
        for (const co of this.courses) if (co.moves) this.placeCourse(co, dt);
        // islands and clouds let you through only on the way up from below (a bubble carries you up through the one you're
        // aiming for); walking, standing or falling, their sides are solid
        for (const pl of this.plats) { const th = pl.s.y1 - pl.s.y0; pl.s.y1 = passable(b.y, b.vy, pl.y) ? -1e6 : pl.y; pl.s.y0 = pl.s.y1 - th; }
        b.grip = this.ground && this.ice.has(this.ground) ? 0.07 : 1;
        me.beginStep();
        const mv = inp.readMove(), w = this.rig.wish(mv.x, mv.y, this.tmp);
        const jump = inp.held('jump') || inp.pressed('jump');
        const floating = !b.grounded && this.air.g < GRAV;
        // the bubble holds me up: take back the part of gravity it carries
        if (floating) b.vy += (GRAV - this.air.g) * dt;
        if (b.grounded) this.air = this.arc;
        me.walk(dt, w.x, w.z, jump, b.grounded ? (inp.held('sprint') ? WALK * 1.4 : WALK) : this.air.g < GRAV ? AIR_SPEED : WALK);
        me.faceMove(dt, w.x, w.z);
        // never left inside anything (a platform that moved into me, a model's colliders that came in under me)
        if (!b.noclip && !b.fly) { const lift = pushOut(b, this.query); if (lift) this.touched(lift); }
        if (!b.grounded) { this.ground = null; this.ride = null; }
        // stepped off it onto something else without leaving the ground
        else if (this.ride) { const r = this.ride; if (Math.abs(b.y - r.y) > 0.1 || Math.abs(b.x - r.x) > r.half + 1 || Math.abs(b.z - r.z) > r.half + 1) { this.ride = null; this.ground = null; } }
        if (!b.grounded && this.air.g < GRAV) { const cap = Math.min(220, 34 + this.air.h * 0.2); if (b.vy < -cap) b.vy = -cap; }
        // standing on a crumbling rock
        if (this.ride?.c.kind === 'crumble') this.ride.stood += dt;
        // a gusty course blows me across the way while I'm in the air
        const here = ZONES[s.at]!, gust = here.path === 'wind' && !b.grounded && me.y > here.y + 1 && me.y < here.y + (here.clouds + 1) * here.rise + 4 ? gustAt(this.t) : 0;
        if (gust) { const f = frameOf(s.at); sweep(b, this.query, f.vx * gust * GUST * dt, f.vz * gust * GUST * dt); }
        this.windGust = gust;
        // missed: back to the island, or the checkpoint
        if (b.y < Math.min(this.floorY, this.cp.y) - 70 || (b.y < this.floorY - 70 && b.vy < 0)) {
            me.place(this.cp.x, this.cp.y + 0.3, this.cp.z); me.snap(); this.rig.snap();
            this.floorY = this.cp.y; this.ground = null; this.ride = null;
            eng.sound.noise(0.24, 0.06, 400, 0.8);
            eng.sound.tone(310, 0.19, 'sine', 0.038, 105);
            this.say(this.cp.y === this.isles[s.at]!.y ? `Missed! Back on ${ZONES[s.at]!.name}` : 'Missed! Back on the checkpoint');
        }

        // blowing
        this.puffT -= dt;
        const menu = !!hud.shop || !!hud.petsOpen;
        const blowing = inp.held('gBlow') || (inp.held('mouse0') && !menu);
        if ((blowing || inp.pressed('gBlow')) && this.puffT <= 0) this.puff();
        if (inp.pressed('gShop')) this.openShop(hud.shop ? null : 'flavors');
        if (inp.pressed('gPets')) this.openPets(hud.petsOpen ? null : 'pets');
        if (inp.pressed('gElev')) this.toggleElev();

        // the sell stand, the egg stand and the portal
        const home = this.isles[s.at]!, onIsle = Math.abs(me.y - home.y) < 6;
        const near = onIsle && Math.hypot(me.x - home.stall.x, me.z - home.stall.z) < SELL_R;
        let egg: EggStand | null = null;
        for (const e of this.eggs) if (e.zone === s.at && onIsle && Math.hypot(me.x - e.x, me.z - e.z) < EGG_R) egg = e;
        let pn: string | null = null;
        for (const P of this.prem) if (P.root.visible && P.zone === s.at && onIsle && Math.hypot(me.x - P.x, me.z - P.z) < EGG_R) pn = P.egg.id;
        if (pn !== this.premNear) { this.premNear = pn; gumHud.setState({ premNear: pn }); }
        if ((this.premT -= dt) <= 0) { this.premT = 1; this.premRefresh(); }
        if (near !== this.near || egg !== this.nearEgg) {
            this.near = near; this.nearEgg = egg;
            if (!egg && this.auto) { this.auto = false; this.say('Auto Summon off'); }
            this.sync();
        }
        for (const P of this.portals) if (s.at === lastOf((P.to - 1) as WorldN) && Math.hypot(me.x - P.x, me.z - P.z) < PORTAL_R && Math.abs(me.y - P.y) < 8) this.enterWorld(P.to);
        this.useT = inp.held('use') ? this.useT + dt : 0;
        if (this.hatching) this.stepHatch(dt);
        else if (egg && !menu) {
            const price = eggPrice(egg.tier), most = this.has('gum_x10') ? 10 : 3;
            if (inp.pressed('gAuto')) this.toggleAuto();
            // hold E to keep opening; Auto Summon opens as many as it can afford each time
            if (this.auto) { const n = s.coins >= price * most ? most : s.coins >= price * 3 ? 3 : s.coins >= price ? 1 : 0; if (n) this.hatch(n); }
            else if (inp.pressed('use') || (this.useT > 0.45 && s.coins >= price)) this.hatch(1);
            else if (inp.pressed('gOpen3')) this.hatch(3);
            else if (inp.pressed('gOpen10')) this.hatch(10);
        } else if (pn && !menu && inp.pressed('use')) this.openShop('premium');
        else if (near && inp.pressed('use')) this.sell();

        // coins
        for (const c of this.coins) {
            if (c.back > 0) { c.back -= dt; if (c.back <= 0) c.m.visible = true; continue; }
            if (c.zone !== s.at || Math.abs(me.x - c.x) > 2.4 || Math.abs(me.z - c.z) > 2.4 || me.y - c.y > 5 || me.y < c.y - 1) continue;
            c.back = 25; c.m.visible = false;
            this.earn(Math.floor(pickupValue(c.zone) * rebirthCoins(s.rebirths)));
            eng.sound.tone(1320, 0.1, 'triangle', 0.05, 1760);
            this.sync();
        }
        // gems
        for (const g of this.gems) {
            if (g.back > 0) { g.back -= dt; if (g.back <= 0) this.rollGem(g); continue; }
            if (g.zone !== s.at || Math.abs(me.x - g.x) > 2.6 || Math.abs(me.z - g.z) > 2.6 || me.y - g.y > 5 || me.y < g.y - 1) continue;
            g.back = GEM_BACK * (0.8 + Math.random() * 0.4); g.g.visible = false;
            const n = Math.max(1, Math.round(gemValue(g.zone) * (g.big ? BIG_GEM : 1) * (1 + gemBonus(s.inv, s.eq))));
            s.gems += n; this.dirty = true;
            gumHud.setState({ gemGain: { id: ++this.msgId, text: `+${n}` } });
            eng.sound.tone(g.big ? 1568 : 1975, 0.14, 'sine', 0.05, g.big ? 2637 : 2960);
            if (g.big) { eng.sound.tone(2093, 0.2, 'triangle', 0.04, null, 0.08); this.fx?.confetti(g.x, g.y + 2, g.z, 24); }
            this.sync();
        }

        // the others, moving toward where they said they are
        const k = Math.min(1, dt * 14);
        for (const [id, r] of this.remotes) {
            r.seen += dt;
            if (r.seen > 12) { this.onPeerLeft(id); continue; }
            const rb = r.ch.body;
            r.ch.beginStep();
            if (Math.abs(r.x - rb.x) + Math.abs(r.y - rb.y) + Math.abs(r.z - rb.z) > 120) { rb.x = r.x; rb.y = r.y; rb.z = r.z; r.ch.snap(); }
            else { rb.x = lerp(rb.x, r.x, k); rb.y = lerp(rb.y, r.y, k); rb.z = lerp(rb.z, r.z, k); }
            let dy = r.yaw - r.ch.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
            r.ch.yaw += dy * k;
        }

        // telling the others
        this.sendT += dt;
        if (this.ctx.mesh && this.sendT >= SEND) {
            this.sendT = 0;
            const r2 = (v: number): number => Math.round(v * 100) / 100;
            this.ctx.mesh.send({ p: [r2(me.x), r2(me.y), r2(me.z), r2(me.yaw)], b: s.bubble, f: s.flavor, e: this.eqCodes(), s: b.grounded ? (me.speed > 1 ? 1 : 0) : 2 }, { reliable: false });
        }
        // trades that wait too long, the elevation bar, the leaderboards, the save
        this.tradeT += dt; if (this.tradeT > 1) { this.tradeT = 0; if (this.trader.tick(this.t)) this.sync(); }
        this.hudT += dt; if (this.hudT > 0.1) { this.hudT = 0; this.syncElev(false); if (!!gust !== !!hud.gust) gumHud.setState({ gust }); }
        this.reportT += dt; if (this.reportT > REPORT_EVERY) { this.reportT = 0; this.report(); }
        if (this.dirty && performance.now() - this.savedAt > 15000) this.writeSave(true);
    }
    private windGust = 0;

    update(dt: number, alpha: number): void {
        const eng = this.engine;
        if (!eng || this.gone) return;
        const me = this.me;
        me.animate(dt, eng.time, alpha);
        this.ballR = this.poseBall(this.ball, this.ballR, bubbleRadius(this.save.bubble, worldOf(this.save.flavor)), dt);
        const feet = me.av.root.position;
        this.trail.update(dt, this.t, feet.x, feet.y, feet.z, me.yaw);
        for (const r of this.remotes.values()) {
            r.ch.animate(dt, eng.time, alpha);
            const rp = r.ch.av.root.position;
            r.trail.update(dt, this.t, rp.x, rp.y, rp.z, r.ch.yaw);
            r.r = this.poseBall(r.ball, r.r, bubbleRadius(r.bubble, r.world), dt);
        }
        for (const c of this.coins) if (c.m.visible) { c.m.rotation.y += dt * 2.4; c.m.position.y = c.y + 2.4 + Math.sin(this.t * 2 + c.x) * 0.3; }
        for (const g of this.gems) if (g.g.visible) { g.g.rotation.y += dt * 1.6; g.g.position.y = g.y + 2.2 + Math.sin(this.t * 2.4 + g.z) * 0.35; }
        for (const e of this.eggs) if (e !== this.hatching?.egg) { e.mesh.position.y = e.y + Math.sin(this.t * 1.6 + e.x) * 0.25; e.mesh.rotation.y += dt * 0.5; }
        for (const P of this.prem) if (P.root.visible && P.mesh !== this.hatching?.egg.mesh) { P.mesh.position.y = P.y + Math.sin(this.t * 1.6) * 0.3; P.mesh.rotation.y += dt * 0.5; animateCyber(P.mesh, this.t); }
        if (this.hatching?.egg.temp) animateCyber(this.hatching.egg.mesh, this.t);
        for (const P of this.portals) if (P.swirl) P.swirl.rotation.z += dt * (P.to === 3 ? -1.8 : 1.4);
        this.updateWind(dt, feet);
        this.fx?.update(dt);

        this.rig.applyInput(eng.input);
        this.rig.update(dt, this.camera, feet, me.focus(this.v3), this.world);
        // the sun and its shadow follow me
        this.sun.position.set(feet.x + 70, feet.y + 150, feet.z + 45);
        this.sun.target.position.copy(feet);
        this.paintSky(feet.y);
        this.sky?.follow(this.camera);
        this.anchorEgg(eng);
    }

    /** where the egg I stand at is on screen, for its odds card */
    private anchorEgg(eng: Engine): void {
        const e = this.nearEgg, c = eng.renderer.domElement;
        if (!e || this.hatching) { eggAnchor.on = false; return; }
        this.v3.set(e.x, e.y + 3, e.z).project(this.camera);
        eggAnchor.on = this.v3.z < 1 && Math.abs(this.v3.x) < 1.2 && Math.abs(this.v3.y) < 1.2;
        eggAnchor.x = (this.v3.x + 1) / 2 * c.clientWidth;
        eggAnchor.y = (1 - this.v3.y) / 2 * c.clientHeight;
    }

    /** streaks blowing past while a gust blows */
    private updateWind(dt: number, at: THREE.Vector3): void {
        const ls = this.wind, pts = this.windPts; if (!ls || !pts) return;
        const g = this.windGust;
        ls.visible = g !== 0;
        if (!g) return;
        const f = frameOf(this.save.at);
        const n = pts.length / 6, len = 3 + Math.abs(g) * 4;
        for (let i = 0; i < n; i++) {
            const o = i * 6;
            let x = pts[o]!, y = pts[o + 1]!, z = pts[o + 2]!;
            if (!x || Math.hypot(x - at.x, z - at.z) > 40 || Math.abs(y - at.y) > 20) { x = at.x + (Math.random() - 0.5) * 60; y = at.y + (Math.random() - 0.3) * 24; z = at.z + (Math.random() - 0.5) * 60; }
            x += f.vx * g * 60 * dt; z += f.vz * g * 60 * dt;
            pts[o] = x; pts[o + 1] = y; pts[o + 2] = z;
            pts[o + 3] = x - f.vx * Math.sign(g) * len; pts[o + 4] = y; pts[o + 5] = z - f.vz * Math.sign(g) * len;
        }
        ls.geometry.attributes.position!.needsUpdate = true;
    }

    /** the sky changes with height: each island of the world I'm in has its own, blended on the way up */
    private paintSky(y: number): void {
        const sky = this.sky; if (!sky) return;
        const w = this.curWorld(), f0 = firstOf(w), l0 = lastOf(w);
        let i = f0;
        while (i < l0 - 1 && y > ZONES[i + 1]!.y) i++;
        const a = ZONES[i]!, b = ZONES[Math.min(l0, i + 1)]!, f = b.y > a.y ? Math.max(0, Math.min(1, (y - a.y) / (b.y - a.y))) : 0;
        this.cTop.set(a.sky[0]).lerp(this.cA.set(b.sky[0]), f);
        this.cBot.set(a.sky[1]).lerp(this.cA.set(b.sky[1]), f);
        sky.top.copy(this.cTop); sky.bottom.copy(this.cBot);
        const stars = lerp(a.sky[2], b.sky[2], f);
        sky.starOpacity = stars;
        this.fog.color.copy(this.cBot);
        this.hemi.intensity = 1.05 - stars * 0.3;
        sky.sun.position.set(700, 1000, 450); sky.sun.lookAt(0, 0, 0);
        sky.sun.material.opacity = 1 - stars * 0.6;
    }

    // ---------- the others ----------
    private onMessage(from: string, d: unknown): void {
        if (this.gone || !this.engine || from === this.ctx.me || !d || typeof d !== 'object') return;
        const m = d as { p?: unknown; b?: unknown; f?: unknown; s?: unknown; e?: unknown; w?: unknown; tr?: unknown };
        if (m.tr !== undefined) {
            const tm = readTradeMsg(m.tr);
            if (!tm || !this.remotes.has(from)) return;
            const before = this.trader.state?.phase;
            if (!this.trader.receive(from, tm, this.t)) return;
            const T = this.trader.state;
            if (tm.t === 'req' && T?.phase === 'in') this.engine.sound.spawn();
            // they said yes (or we asked each other at once): open the table
            if (T?.phase === 'open' && before !== 'open') gumHud.setState({ petsOpen: 'trade', shop: null });
            this.sync();
            return;
        }
        if (typeof m.w === 'string') {
            const c = readCode(m.w), pet = c && petById(c.k);
            // only real pets worth a shout, and one shout per player every few seconds
            if (pet && (rank(pet.rarity) >= 5 || c.s >= 2) && rateOk(this.shoutAt, from, performance.now(), SHOUT_GAP)) { this.say(`${this.ctx.nameOf(from)} got a ${(VARIANTS[c.s]!.name ? VARIANTS[c.s]!.name + ' ' : '') + RARITY[pet.rarity].name.toUpperCase()} pet: ${variantName(c.s, pet.name)}!`); }
            return;
        }
        const p = m.p;
        if (!Array.isArray(p) || p.length < 4 || !p.every(num)) return;
        const [x, y, z, yaw] = p as [number, number, number, number];
        if (x < W3_X - 3000 || x > W2_X + 3000 || Math.abs(z) > 3000 || y < -500 || y > 50000) return;
        let r = this.remotes.get(from);
        if (!r) {
            if (this.remotes.size >= MAX_REMOTES) return;
            const ch = new Character({ parent: this.scene, world: this.world, avatar: this.ctx.avatarOf(from), name: this.ctx.nameOf(from) });
            ch.place(x, y, z, yaw);
            const { ball, mat } = this.makeBall(FLAVORS[0]!.col);
            ch.av.root.add(ball);
            r = { ch, trail: new PetTrail(this.scene), ball, mat, x, y, z, yaw, bubble: 0, world: 1, r: 0, seen: 0 };
            this.remotes.set(from, r);
            this.sync();
        }
        r.x = x; r.y = y; r.z = z; r.yaw = yaw; r.seen = 0;
        const fi = num(m.f) ? Math.max(0, Math.min(FLAVORS.length - 1, Math.floor(m.f))) : 0, fl = FLAVORS[fi]!;
        r.world = worldOf(fi);
        r.bubble = num(m.b) ? Math.max(0, Math.min(fl.cap, m.b)) : 0;
        r.mat.color.set(fl.col); r.mat.emissive.set(fl.col);
        if (Array.isArray(m.e)) r.trail.set(m.e.filter((id): id is string => typeof id === 'string').slice(0, MAX_EQUIPPED));
        r.ch.netState = m.s === 2 ? 'jump' : m.s === 1 ? 'walk' : 'idle';
        r.ch.netSpeed = m.s === 1 ? WALK : 0;
    }

    private dropRemote(id: string): void {
        const r = this.remotes.get(id); if (!r) return;
        r.ball.removeFromParent(); r.mat.dispose(); r.trail.dispose(); r.ch.dispose();
        this.remotes.delete(id);
    }

    dispose(): void {
        if (this.gone) return;
        this.trader.cancel();
        this.endHatch();
        if (this.me) this.report();
        this.gone = true;
        this.stopModels();
        this.cheatFull = false; this.cheatPasses = false;
        if (this.me) this.writeSave(true);
        for (const off of this.offs) off();
        this.offs = [];
        for (const b of this.buttons) b.remove();
        this.buttons = [];
        this.engine?.input.touch.showBuiltIn('use', true);
        for (const id of [...this.remotes.keys()]) this.dropRemote(id);
        if (this.me) { this.ball.removeFromParent(); this.ballMat.dispose(); this.me.dispose(); }
        this.trail.dispose();
        for (const e of this.eggs) e.mesh.removeFromParent();
        for (const P of this.prem) P.root.removeFromParent();
        for (const g of this.premShow.values()) g.removeFromParent();
        for (const co of this.courses) co.mesh.removeFromParent();
        for (const a of this.isleArt.values()) a.removeFromParent();
        for (const P of this.portals) P.mesh.removeFromParent();
        for (const g of this.gems) g.g.removeFromParent();
        if (this.wind) { this.wind.removeFromParent(); this.wind.geometry.dispose(); (this.wind.material as THREE.Material).dispose(); }
        this.ballGeo.dispose(); this.beamGeo.dispose(); this.boxGeo.dispose();
        this.fx?.dispose(); this.sky?.dispose();
        this.world.dispose(); this.lib.dispose();
        this.sun.shadow.map?.dispose();
        eggAnchor.on = false;
        resetActions();
        gumHud.setState(initialHud());
    }
}
