// Wobble Gum: blow a bubble, sell it for coins, buy bigger flavours, and hop from cloud to cloud up to the next
// floating island. Eggs stand on some islands and hatch pets that multiply your coins; pets can be fused into shinies
// and traded; a rebirth starts the climb again with a lasting boost. There is no winner and no end: it's a place you
// drop into, alone or with whoever else is there. Everyone simulates only themselves and tells the others where they
// are, how big their bubble is and which pets follow them.

import * as THREE from 'three';
import { CameraRig, Character, Effects, GRAV, MaterialLib, Sky, WALK, World, signTex, type Engine, type QualitySpec, type QualityTier, type Scene, type Solid, type TouchButton } from '../../engine';
import type { Cheat, MatchContext } from '../types';
import type { Json } from '../../../shared/protocol';
import {
    AIR_SPEED, FLAVORS, GUMS, ISLE, PUFF, THICK, ZONES, bubbleFor, bubbleRadius, cloudsOf, firstVisit, jumpArc, jumpHeight, pickupValue, readSave, rebirthCoins, rebirthCost,
    rebirthPuff, rebirthZone, sellValue, short, zonePos, type Save,
} from './data';
import {
    EGGS, FUSE, MAX_EQUIPPED, PETS, RARITY, SHINY_CHANCE, SLOT_PRICES, bestPets, maxPets, petById, petCode, petMult, rank, readCode, rollPet, type Pet, type PetInst,
} from './pets';
import { PetTrail, freePet, makePet } from './petMesh';
import { gumActions, gumHud, initialHud, resetActions, type PetsTab, type ShopTab } from './store';

/** someone else in the world */
interface Remote { ch: Character; trail: PetTrail; ball: THREE.Mesh; mat: THREE.MeshStandardMaterial; x: number; y: number; z: number; yaw: number; bubble: number; r: number; seen: number }
interface Coin { m: THREE.Mesh; x: number; y: number; z: number; zone: number; back: number }
/** where things stand on an island */
interface Isle { x: number; y: number; z: number; stall: { x: number; z: number } }
/** something to stand on: solid only from above */
interface Plat { s: Solid; y: number }
interface EggStand { tier: number; zone: number; x: number; y: number; z: number; mesh: THREE.Group }
/** an egg being opened: it rattles, bursts, and the pets hang in the air for a moment */
interface Hatching { t: number; egg: EggStand; items: { inst: PetInst; pet: Pet; isNew: boolean }[]; best: number; shown: THREE.Group[]; beam: THREE.Mesh | null; burst: boolean }
interface Trade { peer: string; phase: 'out' | 'in' | 'open'; mine: number[]; theirs: { k: string; s: 0 | 1 }[]; ready: boolean; theirReady: boolean; theirSig: string; agreed: string }

const SEND = 1 / 12;
const SELL_R = 9;
const EGG_R = 8;
const MAX_REMOTES = 15;
const MAX_OFFER = 8;
const num = (v: unknown): v is number => typeof v === 'number' && isFinite(v);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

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
    isles: Isle[] = [];
    private plats: Plat[] = [];
    eggs: EggStand[] = [];
    private coins: Coin[] = [];
    remotes = new Map<string, Remote>();
    private trail = new PetTrail(this.scene);
    private offs: (() => void)[] = [];
    private buttons: TouchButton[] = [];
    save: Save;
    /** the arc for the bubble I hold now, and the one I took off with */
    private arc = jumpArc(0);
    private air = jumpArc(0);
    /** where I come back to after a fall, and the height of the last thing I stood on */
    private cp = { x: 0, y: 0, z: 0 };
    private floorY = 0;
    private near = false;
    private nearEgg: EggStand | null = null;
    private hatching: Hatching | null = null;
    private trade: Trade | null = null;
    private puffT = 0;
    /** how long E has been held: holding it keeps opening eggs */
    private useT = 0;
    private fullSaid = false;
    private sendT = 0;
    private dirty = false;
    private savedAt = 0;
    private msgId = 0;
    private t = 0;
    private gone = false;
    /** admin power: the bubble is kept full */
    private cheatFull = false;
    private readonly tmp = { x: 0, z: 0 };
    private readonly v3 = new THREE.Vector3();
    private readonly cTop = new THREE.Color();
    private readonly cBot = new THREE.Color();
    private readonly cA = new THREE.Color();

    constructor(private ctx: MatchContext) {
        this.save = readSave(ctx.load('p'));
        this.scene.add(this.hemi);
        this.sun.castShadow = true;
        Object.assign(this.sun.shadow.camera, { left: -55, right: 55, top: 55, bottom: -55, near: 1, far: 420 });
        this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.05;
        this.scene.add(this.sun); this.scene.add(this.sun.target);
        this.scene.fog = this.fog;
        if (ctx.mesh) this.offs.push(ctx.mesh.on('message', (from, d) => this.onMessage(from, d)));
        const A = gumActions;
        A.sell = () => this.sell();
        A.buyFlavor = (i) => this.buyFlavor(i);
        A.buyGum = (i) => this.buyGum(i);
        A.warp = (i) => this.warp(i);
        A.shop = (tab) => this.openShop(tab);
        A.rebirth = () => this.rebirth();
        A.pets = (tab) => this.openPets(tab);
        A.hatch = (n) => this.hatch(n);
        A.equip = (id) => this.equip(id);
        A.equipBest = () => { this.save.eq = bestPets(this.save.inv); this.petsChanged(); };
        A.release = (id) => this.release(id);
        A.fuse = (k) => this.fuse(k);
        A.buySlots = () => this.buySlots();
        A.tradeAsk = (peer) => this.tradeAsk(peer);
        A.tradeAnswer = (yes) => this.tradeAnswer(yes);
        A.tradeToggle = (id) => this.tradeToggle(id);
        A.tradeReady = (on) => this.tradeReady(on);
        A.tradeCancel = () => this.tradeEnd('You cancelled the trade', true);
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

        this.me = new Character({
            parent: this.scene, world: this.world, avatar: this.ctx.myAvatar, name: this.ctx.nameOf(this.ctx.me),
            spawn: (_ch, out) => { out.set(this.cp.x, this.cp.y + 0.3, this.cp.z); },
            hooks: {
                jump: (ch) => {
                    // the bubble decides how high: a faster take-off, and it floats on the way
                    this.air = this.arc;
                    ch.body.vy = this.air.v;
                    const big = Math.min(1, this.air.h / 300);
                    engine.sound.tone(260 + big * 120, 0.18 + big * 0.5, 'triangle', 0.06, 520 + big * 700);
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
        this.offs.push(inp.pushBindings({ gBlow: ['KeyF'], gShop: ['KeyB'], gPets: ['KeyP'], gOpen3: ['KeyR'] }));
        inp.wantLock = false;
        inp.touch.showBuiltIn('use', false);
        this.buttons.push(inp.touch.addButton({ action: 'gBlow', label: 'BLOW', big: true }));
        this.rig.dist = this.rig.distT = 20; this.rig.pitch = 0.3; this.rig.snap();
        gumHud.setState({ ...initialHud(), on: true });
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
        const s = this.save;
        this.say(s.top > 0 || s.coins > 0 || s.rebirths > 0 ? `Welcome back to ${ZONES[s.at]!.name}` : 'Hold Click or F to blow a bubble · a bigger bubble jumps higher');
    }

    onPeerLeft(id: string): void {
        if (this.trade?.peer === id) this.tradeEnd('They left · trade cancelled', false);
        this.dropRemote(id); this.sync();
    }

    // ---------- building the islands ----------
    private build(): void {
        const W = this.world, L = this.lib, n = ZONES.length;
        const white = L.get('#ffffff'), trunk = L.get('#8b5a3c'), post = L.get('#e9ecef'), stone = L.get('#ced4da');
        const cloudM = L.get('#ffffff', { rough: 0.9 }), puffM = L.get('#eef6ff', { rough: 0.9 });
        const coinGeo = L.own(new THREE.CylinderGeometry(1.1, 1.1, 0.3, 14)); coinGeo.rotateX(Math.PI / 2);
        const coinMat = L.own(new THREE.MeshStandardMaterial({ color: '#ffd43b', emissive: '#ff9f1a', emissiveIntensity: 0.5, roughness: 0.3, metalness: 0.6 }));
        const leafGeo = L.own(new THREE.SphereGeometry(3.4, 14, 10));
        const leafMats = FLAVORS.slice(0, 8).map((f) => L.own(new THREE.MeshStandardMaterial({ color: f.col, roughness: 0.35, flatShading: true })));
        const eggGeo = L.own(new THREE.SphereGeometry(1, 18, 14)), spotGeo = L.own(new THREE.SphereGeometry(0.34, 8, 6));
        let seed = 1234567;
        const rnd = (): number => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
        const plat = (x0: number, z0: number, x1: number, z1: number, y: number, thick: number, tag: string): void => {
            this.plats.push({ s: W.solid(x0, y - thick, z0, x1, y, z1, null, { tag }), y });
        };

        for (let i = 0; i < n; i++) {
            const Z = ZONES[i]!, c = zonePos(i), y = c.y;
            const nx = i + 1 < n ? zonePos(i + 1) : { x: c.x * 2, y: 0, z: c.z * 2 };
            // the way to the next island, along whichever side faces it; and the side to its left
            const dx = nx.x - c.x, dz = nx.z - c.z;
            const ax = Math.abs(dx) > Math.abs(dz) ? { x: Math.sign(dx), z: 0 } : { x: 0, z: Math.sign(dz) };
            const pp = { x: -ax.z, z: ax.x };
            const at = (a: number, b: number): { x: number; z: number } => ({ x: c.x + ax.x * a + pp.x * b, z: c.z + ax.z * a + pp.z * b });
            /** a box given along the way (a) and across it (b), from the island's middle */
            const box = (a0: number, y0: number, b0: number, a1: number, y1: number, b1: number, m: Parameters<World['deco']>[6], solid = false): void => {
                const p = at(a0, b0), q = at(a1, b1);
                if (solid) W.solid(p.x, y + y0, p.z, q.x, y + y1, q.z, m); else W.deco(p.x, y + y0, p.z, q.x, y + y1, q.z, m);
            };

            // the island: lawn, edge, and soil hanging below
            W.deco(c.x - ISLE, y - 1.2, c.z - ISLE, c.x + ISLE, y, c.z + ISLE, L.get(Z.top));
            W.deco(c.x - ISLE, y - THICK, c.z - ISLE, c.x + ISLE, y - 1.2, c.z + ISLE, L.get(Z.side));
            plat(c.x - ISLE, c.z - ISLE, c.x + ISLE, c.z + ISLE, y, THICK, 'z' + i);
            const soil = L.get(Z.soil);
            W.deco(c.x - ISLE + 4, y - THICK - 5, c.z - ISLE + 4, c.x + ISLE - 4, y - THICK, c.z + ISLE - 4, soil);
            W.deco(c.x - ISLE + 10, y - THICK - 10, c.z - ISLE + 10, c.x + ISLE - 10, y - THICK - 5, c.z + ISLE - 10, soil);
            W.deco(c.x - ISLE + 16, y - THICK - 14, c.z - ISLE + 16, c.x + ISLE - 16, y - THICK - 10, c.z + ISLE - 16, soil);
            // where you appear
            W.deco(c.x - 3.5, y, c.z - 3.5, c.x + 3.5, y + 0.12, c.z + 3.5, L.get('#ffffff', { emissive: '#ffffff', ei: 0.25, noShadow: true }));

            // the sell stand, on the left side
            const sm = L.get(Z.sign), S = ISLE - 6;
            box(-4, 0, S - 1.2, 4, 3, S + 1.2, white, true);
            box(-4.2, 3, S - 1.5, 4.2, 3.4, S + 1.5, sm);
            for (const a of [-3.8, 3.8]) for (const b of [-1, 1]) box(a - 0.2, 3.4, S + b - 0.2, a + 0.2, 8, S + b + 0.2, post);
            for (let k = 0; k < 8; k++) box(-5 + k * 1.25, 8, S - 2.6, -5 + (k + 1) * 1.25, 8.6, S + 2.6, k % 2 ? white : sm);
            const sp = at(0, S - 2.7);
            this.sign(sp.x, y + 10.4, sp.z, 9, 2.4, 'SELL', `×${Z.mult} COINS`, Z.sign, -pp.x, -pp.z);
            const stall = at(0, S);

            // the island's name, on the far side from the way up
            for (const b of [-7, 7]) box(-ISLE + 2.2, 0, b - 0.3, -ISLE + 2.8, 9, b + 0.3, post, true);
            const np = at(-ISLE + 2.9, 0);
            this.sign(np.x, y + 8.2, np.z, 16, 3, Z.name.toUpperCase(), `ISLAND ${i + 1} OF ${n}`, Z.sign, ax.x, ax.z);

            // the launch pad at the edge facing the next island, a sign saying what the hops take, and the clouds
            if (i + 1 < n) {
                const N = ZONES[i + 1]!;
                box(ISLE - 8, 0, -4, ISLE - 0.5, 0.14, 4, L.get(N.top, { emissive: N.top, ei: 0.35, noShadow: true }));
                box(ISLE - 2.4, 0, -9.3, ISLE - 1.8, 7, -8.7, post, true);
                const q = at(ISLE - 2.5, -9);
                this.sign(q.x, y + 8, q.z, 12, 2.4, `UP: ${N.name.toUpperCase()}`, `HOP THE CLOUDS · BUBBLE OF ${bubbleFor(Z.rise)}`, N.sign, -ax.x, -ax.z);
                const restM = L.get(N.top, { emissive: N.top, ei: 0.3 });
                for (const cl of cloudsOf(i)) {
                    const h = cl.half;
                    W.deco(cl.x - h, cl.y - 1.6, cl.z - h, cl.x + h, cl.y, cl.z + h, cl.rest ? restM : cloudM);
                    W.deco(cl.x - h * 0.7, cl.y - 3.2, cl.z - h * 0.7, cl.x + h * 0.7, cl.y - 1.6, cl.z + h * 0.7, puffM);
                    W.deco(cl.x - h * 1.25, cl.y - 1.3, cl.z - h * 0.5, cl.x + h * 1.25, cl.y - 0.3, cl.z + h * 0.5, puffM);
                    plat(cl.x - h, cl.z - h, cl.x + h, cl.z + h, cl.y, 1.6, cl.rest ? 'r' : 'c');
                }
            }

            // an egg stand, on the right side, on the islands that have one
            const tier = EGGS.findIndex((e) => e.zone === i);
            if (tier >= 0) {
                const E = EGGS[tier]!, ep = at(-3, -(ISLE - 8));
                box(-5.2, 0, -(ISLE - 8) - 2.2, -0.8, 1.2, -(ISLE - 8) + 2.2, stone, true);
                box(-4.6, 1.2, -(ISLE - 8) - 1.6, -1.4, 1.5, -(ISLE - 8) + 1.6, L.get(E.col, { emissive: E.col, ei: 0.3 }));
                const g = new THREE.Group();
                const shell = new THREE.Mesh(eggGeo, L.own(new THREE.MeshStandardMaterial({ color: E.col, roughness: 0.3, emissive: E.col, emissiveIntensity: 0.15 })));
                shell.scale.set(1.7, 2.2, 1.7); shell.castShadow = true; g.add(shell);
                const sm2 = L.own(new THREE.MeshStandardMaterial({ color: E.col2, roughness: 0.4 }));
                for (let k = 0; k < 9; k++) {
                    const a = k * 2.4, v = -0.6 + (k % 5) * 0.32, r = Math.sqrt(1 - v * v);
                    const sp2 = new THREE.Mesh(spotGeo, sm2); sp2.position.set(Math.cos(a) * r * 1.66, v * 2.16, Math.sin(a) * r * 1.66); g.add(sp2);
                }
                g.position.set(ep.x, y + 3.7, ep.z);
                this.scene.add(g);
                for (const a of [-6.6, 0.6]) box(a - 0.25, 0, -(ISLE - 3.4) - 0.25, a + 0.25, 8, -(ISLE - 3.4) + 0.25, post, true);
                const es = at(-3, -(ISLE - 3.7));
                this.sign(es.x, y + 8.6, es.z, 10, 2.4, E.name.toUpperCase(), `${short(E.price)} COINS · PRESS E`, Z.sign, pp.x, pp.z);
                this.eggs.push({ tier, zone: i, x: ep.x, y: y + 3.7, z: ep.z, mesh: g });
            }

            // gumball trees in the corners
            for (const [a, b] of [[ISLE - 4, -ISLE + 4], [-ISLE + 4, -ISLE + 4], [-ISLE + 9, ISLE - 3.5], [ISLE - 4, ISLE - 3.5]] as const) {
                const p = at(a, b), h = 5 + rnd() * 3;
                W.solid(p.x - 0.7, y, p.z - 0.7, p.x + 0.7, y + h, p.z + 0.7, trunk);
                const m = new THREE.Mesh(leafGeo, leafMats[(i + ((rnd() * 4) | 0)) % leafMats.length]);
                m.position.set(p.x, y + h + 2.4, p.z); m.castShadow = true;
                this.scene.add(m);
            }

            // coins lying about
            for (let k = 0; k < 6; k++) {
                const p = at((rnd() * 2 - 1) * (ISLE - 9), (rnd() * 2 - 1) * (ISLE - 12));
                if (Math.hypot(p.x - c.x, p.z - c.z) < 5) continue;
                const m = new THREE.Mesh(coinGeo, coinMat);
                m.position.set(p.x, y + 2.4, p.z);
                this.scene.add(m);
                this.coins.push({ m, x: p.x, y, z: p.z, zone: i, back: 0 });
            }
            this.isles.push({ x: c.x, y, z: c.z, stall });
        }
    }

    /** a board with words on its front, facing (fx, fz) */
    private sign(x: number, y: number, z: number, w: number, h: number, text: string, sub: string, bg: string, fx: number, fz: number): void {
        const L = this.lib, tex = L.own(signTex(text, sub, bg));
        const back = L.own(new THREE.MeshStandardMaterial({ color: bg, roughness: 0.8 }));
        const front = L.own(new THREE.MeshBasicMaterial({ map: tex }));
        const m = new THREE.Mesh(L.own(new THREE.BoxGeometry(w, h, 0.4)), [back, back, back, back, front, back]);
        m.position.set(x, y, z); m.rotation.y = Math.atan2(fx, fz);
        this.scene.add(m);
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
    setArc(): void { this.arc = jumpArc(this.save.bubble); }
    private boost(): number { return petMult(this.save.inv, this.save.eq) * rebirthCoins(this.save.rebirths); }
    private eqCodes(): string[] { const s = this.save; return s.eq.map((id) => s.inv.find((p) => p.id === id)).filter((p): p is PetInst => !!p).map(petCode); }

    private say(text: string): void { gumHud.setState({ msg: { id: ++this.msgId, text } }); }
    private no(text: string): void { this.say(text); this.engine?.sound.tone(180, 0.15, 'square', 0.04); }

    private earn(coins: number): void {
        if (coins <= 0) return;
        this.save.coins += coins; this.dirty = true;
        gumHud.setState({ gain: { id: ++this.msgId, text: '+' + short(coins) } });
    }

    sync(): void {
        const s = this.save, f = FLAVORS[s.flavor]!, here = ZONES[s.at]!, nz = ZONES[s.at + 1];
        const need = nz ? bubbleFor(here.rise) : 0, T = this.trade;
        gumHud.setState({
            coins: s.coins, bubble: s.bubble, cap: f.cap, flavor: s.flavor, gum: s.gum, zone: s.at, top: s.top, jump: Math.round(jumpHeight(s.bubble)),
            next: nz ? { name: nz.name, need, fits: f.cap >= need } : null,
            sell: this.near ? { value: sellValue(s.bubble, s.at, this.boost()), mult: here.mult } : null,
            egg: this.nearEgg ? { tier: this.nearEgg.tier } : null,
            players: [...this.remotes.keys()].map((id) => ({ id, name: this.ctx.nameOf(id) })),
            inv: s.inv.slice(), eq: s.eq.slice(), seen: s.seen.slice(), rolls: s.rolls, slots: s.slots, maxPets: maxPets(s.slots), boost: this.boost(), rebirths: s.rebirths,
            trade: T ? { phase: T.phase, name: this.ctx.nameOf(T.peer), mine: T.mine.slice(), theirs: T.theirs.map(petCode), ready: T.ready, theirReady: T.theirReady } : null,
        });
    }

    /** put me on island i */
    private goTo(i: number): void {
        const p = this.isles[i]!;
        this.cp.x = p.x; this.cp.y = p.y; this.cp.z = p.z; this.floorY = p.y;
        this.me.place(p.x, p.y + 0.3, p.z);
        this.me.snap(); this.rig.snap();
    }

    /** landed on something */
    private touched(s: Solid): void {
        const tag = s.tag; if (!tag) return;
        this.floorY = s.y1;
        if (tag === 'r') { if (this.cp.y !== s.y1) { this.cp.x = (s.x0 + s.x1) / 2; this.cp.y = s.y1; this.cp.z = (s.z0 + s.z1) / 2; this.engine?.sound.pop(); this.say('Checkpoint cloud!'); } }
        else if (tag[0] === 'z') this.arrive(Number(tag.slice(1)));
    }

    /** landed on island i */
    private arrive(i: number): void {
        const s = this.save, p = this.isles[i];
        if (!p) return;
        this.cp.x = p.x; this.cp.y = p.y; this.cp.z = p.z;
        if (i === s.at) return;
        s.at = i; this.dirty = true;
        if (i > s.top) {
            s.top = i;
            const Z = ZONES[i]!;
            this.earn(Math.floor(firstVisit(i) * rebirthCoins(s.rebirths)));
            this.say(`New island: ${Z.name}! Bubbles sell for ×${Z.mult} here`);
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
        s.bubble = Math.min(cap, s.bubble + Math.max(1, Math.floor(GUMS[s.gum]!.power * rebirthPuff(s.rebirths))));
        this.fullSaid = false; this.dirty = true;
        const f = s.bubble / cap;
        this.engine?.sound.tone(280 + f * 520, 0.1, 'sine', 0.05, 380 + f * 620);
        if (s.bubble >= cap) this.engine?.sound.pop();
        this.ballR *= 1.08;
        this.setArc(); this.sync();
    }

    private sell(): void {
        const s = this.save;
        if (!this.near) { this.say('Stand at the SELL stand to sell your bubble'); return; }
        if (s.bubble <= 0) { this.say('Blow a bubble first'); return; }
        const coins = sellValue(s.bubble, s.at, this.boost());
        s.bubble = 0; this.fullSaid = false;
        this.earn(coins);
        const snd = this.engine?.sound;
        if (snd) { snd.pop(); [880, 1175, 1568].forEach((f, i) => snd.tone(f, 0.12, 'triangle', 0.06, null, 0.05 + i * 0.07)); }
        this.setArc(); this.sync(); this.writeSave(false);
    }

    private buyFlavor(i: number): void {
        const s = this.save, f = FLAVORS[i];
        if (!f || i !== s.flavor + 1) return;
        if (s.coins < f.price) { this.no(`You need ${short(f.price - s.coins)} more coins`); return; }
        s.coins -= f.price; s.flavor = i; this.fullSaid = false;
        this.ballMat.color.set(f.col); this.ballMat.emissive.set(f.col);
        this.say(`${f.name}! Your bubble now holds ${short(f.cap)}`);
        this.engine?.sound.spawn();
        this.sync(); this.writeSave(true);
    }

    private buyGum(i: number): void {
        const s = this.save, g = GUMS[i];
        if (!g || i !== s.gum + 1) return;
        if (s.coins < g.price) { this.no(`You need ${short(g.price - s.coins)} more coins`); return; }
        s.coins -= g.price; s.gum = i;
        this.say(`${g.name}! Every puff adds ${short(Math.floor(g.power * rebirthPuff(s.rebirths)))}`);
        this.engine?.sound.spawn();
        this.sync(); this.writeSave(true);
    }

    private warp(i: number): void {
        const s = this.save;
        if (!this.isles[i] || i > s.top) return;
        s.at = i; this.dirty = true;
        this.goTo(i);
        this.engine?.sound.spawn();
        gumHud.setState({ shop: null });
        this.sync();
    }

    /** start the climb again: coins, flavour, gum and islands go; pets stay; coins and puffs are boosted for good */
    private rebirth(): void {
        const s = this.save, z = rebirthZone(s.rebirths), cost = rebirthCost(s.rebirths);
        if (s.top < z) { this.no(`Reach ${ZONES[z]!.name} to rebirth`); return; }
        if (s.coins < cost) { this.no(`You need ${short(cost - s.coins)} more coins`); return; }
        s.rebirths++; s.coins = 0; s.bubble = 0; s.flavor = 0; s.gum = 0; s.top = 0; s.at = 0; this.fullSaid = false;
        this.ballMat.color.set(FLAVORS[0]!.col); this.ballMat.emissive.set(FLAVORS[0]!.col);
        this.goTo(0);
        this.setArc();
        gumHud.setState({ shop: null });
        this.say(`Rebirth ${s.rebirths}! Coins ×${rebirthCoins(s.rebirths)} and puffs ×${rebirthPuff(s.rebirths)} for good`);
        this.fx?.confetti(this.me.x, this.me.y, this.me.z, 160);
        this.rig.shake = 1;
        this.engine?.sound.win();
        this.sync(); this.writeSave(true);
    }

    private openShop(tab: ShopTab | null): void { gumHud.setState({ shop: tab, petsOpen: null }); this.engine?.sound.click(); }
    private openPets(tab: PetsTab | null): void { gumHud.setState({ petsOpen: tab, shop: null }); this.engine?.sound.click(); }

    // ---------- pets ----------
    private petsChanged(): void {
        const s = this.save;
        s.eq = s.eq.filter((id) => s.inv.some((p) => p.id === id));
        this.trail.set(this.eqCodes());
        this.dirty = true;
        this.sync(); this.writeSave(false);
    }

    private addPet(k: string, shiny: 0 | 1): PetInst {
        const s = this.save, inst: PetInst = { id: s.next++, k, s: shiny };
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

    private release(id: number): void {
        const s = this.save, i = s.inv.findIndex((p) => p.id === id);
        if (i < 0 || this.trade?.mine.includes(id)) return;
        s.inv.splice(i, 1);
        this.engine?.sound.pop();
        this.petsChanged();
    }

    /** five plain pets of one kind become one shiny */
    private fuse(k: string): void {
        const s = this.save, busy = this.trade?.mine ?? [];
        const plain = s.inv.filter((p) => p.k === k && !p.s && !busy.includes(p.id));
        const pet = petById(k);
        if (!pet || plain.length < FUSE) return;
        // the ones left at home go first
        plain.sort((a, b) => (s.eq.includes(a.id) ? 1 : 0) - (s.eq.includes(b.id) ? 1 : 0));
        const used = new Set(plain.slice(0, FUSE).map((p) => p.id));
        s.inv = s.inv.filter((p) => !used.has(p.id));
        this.addPet(k, 1);
        s.eq = bestPets(s.inv);
        this.say(`Shiny ${pet.name}! Worth three times as much`);
        const snd = this.engine?.sound;
        if (snd) [784, 988, 1318, 1568, 2093].forEach((f, i) => snd.tone(f, 0.2, 'triangle', 0.07, null, i * 0.08));
        this.fx?.confetti(this.me.x, this.me.y, this.me.z, 70);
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

    /** open `n` eggs at the stand I'm standing at */
    private hatch(n: number): void {
        const s = this.save, egg = this.nearEgg, snd = this.engine?.sound;
        if (!egg || this.hatching || !(n >= 1 && n <= 3)) return;
        const E = EGGS[egg.tier]!, cost = E.price * n;
        if (s.inv.length + n > maxPets(s.slots)) { this.no('Your pet storage is full · release some, or buy more room (P)'); return; }
        if (s.coins < cost) { this.no(`You need ${short(cost - s.coins)} more coins`); return; }
        s.coins -= cost; s.rolls += n;
        // the pets are mine from this moment; the rest is the show
        const items: Hatching['items'] = [];
        let best = 0;
        for (let i = 0; i < n; i++) {
            const pet = rollPet(egg.tier, Math.random()), isNew = !s.seen.includes(pet.id);
            const inst = this.addPet(pet.id, Math.random() < SHINY_CHANCE ? 1 : 0);
            items.push({ inst, pet, isNew });
            const b = items[best]!;
            if (rank(pet.rarity) > rank(b.pet.rarity) || (rank(pet.rarity) === rank(b.pet.rarity) && inst.s > b.inst.s)) best = i;
        }
        s.eq = bestPets(s.inv);
        this.hatching = { t: 0, egg, items, best, shown: [], beam: null, burst: false };
        this.dirty = true;
        this.sync(); this.writeSave(true);
        if (snd) { for (let i = 0; i < 6; i++) snd.noise(0.05, 0.05, 700 + i * 180, 3, i * 0.13); snd.tone(200, 0.5, 'sawtooth', 0.03, 900, 0.3); }
    }

    /** the egg rattles (0.9 s), bursts, and the pets hang there until you've had a look */
    private stepHatch(dt: number): void {
        const H = this.hatching, eng = this.engine;
        if (!H || !eng) return;
        H.t += dt;
        const egg = H.egg, top = H.items[H.best]!, r = rank(top.pet.rarity) + (top.inst.s ? 1 : 0);
        if (!H.burst) {
            const k = Math.min(1, H.t / 0.9);
            egg.mesh.rotation.z = Math.sin(H.t * 42) * 0.32 * k;
            egg.mesh.scale.setScalar(1 + k * 0.35);
            if (H.t < 0.9) return;
            H.burst = true;
            egg.mesh.visible = false;
            // side by side, facing me
            const dx = this.me.x - egg.x, dz = this.me.z - egg.z, d = Math.hypot(dx, dz) || 1, px = -dz / d, pz = dx / d, n = H.items.length;
            H.items.forEach((it, i) => {
                const g = makePet(it.pet, !!it.inst.s), o = (i - (n - 1) / 2) * 5.2;
                g.position.set(egg.x + px * o, egg.y, egg.z + pz * o);
                g.rotation.y = Math.atan2(dx, dz);
                g.scale.setScalar(0.1);
                this.scene.add(g); H.shown.push(g);
            });
            const col = top.inst.s ? '#fff7c2' : RARITY[top.pet.rarity].col === '#1d2350' ? '#ffd43b' : RARITY[top.pet.rarity].col;
            const beam = new THREE.Mesh(this.beamGeo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.16 + r * 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
            beam.position.set(egg.x, egg.y + 10, egg.z);
            this.scene.add(beam); H.beam = beam;
            this.fx?.confetti(egg.x, egg.y - 4, egg.z, 40 + r * 35);
            if (r >= 3) this.rig.shake = Math.max(this.rig.shake, r >= 5 ? 1.2 : 0.5);
            const snd = eng.sound, notes = [523, 659, 784, 1046, 1318, 1568, 2093, 2637].slice(0, Math.min(8, 2 + r));
            notes.forEach((f, i) => snd.tone(f, 0.22, 'triangle', 0.07, null, i * 0.09));
            if (r >= 4) notes.forEach((f, i) => snd.tone(f * 1.5, 0.3, 'sine', 0.05, null, 0.1 + notes.length * 0.09 + i * 0.07));
            if (r >= 5) { snd.win(); this.ctx.mesh?.send({ w: petCode(top.inst) }, { reliable: true }); }
            gumHud.setState({ hatch: { id: ++this.msgId, items: H.items.map((it) => ({ code: petCode(it.inst), isNew: it.isNew })), best: H.best } });
            this.trail.set(this.eqCodes());
            return;
        }
        const u = H.t - 0.9, pop = Math.min(1, u / 0.35), size = 2.3 * (pop < 1 ? pop * (2.2 - 1.2 * pop) : 1);
        H.shown.forEach((g, i) => {
            g.scale.setScalar(size * (i === H.best ? 1.15 : 0.9));
            g.position.y = egg.y + Math.min(1, u / 0.5) * 3.2 + Math.sin(this.t * 3 + i) * 0.3;
            g.rotation.y += dt * (i === H.best ? 1.6 : 0.8);
        });
        if (H.beam) { H.beam.rotation.y += dt * 0.8; H.beam.scale.x = H.beam.scale.z = 1 + Math.sin(this.t * 5) * 0.08; }
        // a look at it, then on to the next (sooner if you press E again; rare ones stay a little longer)
        const hold = 2.2 + Math.min(2, r * 0.25), inp = eng.input;
        const skip = u > 0.6 && (inp.pressed('use') || inp.pressed('gOpen3'));
        if (u > hold || skip) this.endHatch();
    }

    private endHatch(): void {
        const H = this.hatching; if (!H) return;
        this.hatching = null;
        for (const g of H.shown) freePet(g);
        if (H.beam) { H.beam.removeFromParent(); (H.beam.material as THREE.Material).dispose(); }
        H.egg.mesh.visible = true; H.egg.mesh.rotation.z = 0; H.egg.mesh.scale.setScalar(1);
        gumHud.setState({ hatch: null });
    }

    // ---------- trading ----------
    private tsend(peer: string, m: Record<string, Json>): void { this.ctx.mesh?.send({ tr: m }, { to: peer, reliable: true }); }

    /** both sides of the table as both of us must see it: the lower id's pets first */
    private tradeSig(): string {
        const T = this.trade!, s = this.save;
        const mine = T.mine.map((id) => s.inv.find((p) => p.id === id)).filter((p): p is PetInst => !!p).map(petCode).join(','), theirs = T.theirs.map(petCode).join(',');
        return this.ctx.me < T.peer ? mine + '|' + theirs : theirs + '|' + mine;
    }

    private tradeAsk(peer: string): void {
        if (this.trade) { this.no('Finish your other trade first'); return; }
        if (!this.remotes.has(peer)) return;
        this.trade = { peer, phase: 'out', mine: [], theirs: [], ready: false, theirReady: false, theirSig: '', agreed: '' };
        this.tsend(peer, { t: 'req' });
        this.engine?.sound.click();
        this.sync();
    }

    private tradeAnswer(yes: boolean): void {
        const T = this.trade;
        if (!T || T.phase !== 'in') return;
        if (!yes) { this.tsend(T.peer, { t: 'no' }); this.trade = null; this.sync(); return; }
        T.phase = 'open';
        this.tsend(T.peer, { t: 'yes' });
        gumHud.setState({ petsOpen: 'trade', shop: null });
        this.sync();
    }

    private tradeToggle(id: number): void {
        const T = this.trade, s = this.save;
        if (!T || T.phase !== 'open' || !s.inv.some((p) => p.id === id)) return;
        const i = T.mine.indexOf(id);
        if (i >= 0) T.mine.splice(i, 1); else if (T.mine.length < MAX_OFFER) T.mine.push(id); else { this.no(`Up to ${MAX_OFFER} pets a trade`); return; }
        T.ready = false; T.theirReady = false; T.agreed = '';
        this.tsend(T.peer, { t: 'off', o: T.mine.map((q) => petCode(s.inv.find((p) => p.id === q)!)) });
        this.engine?.sound.click();
        this.sync();
    }

    private tradeReady(on: boolean): void {
        const T = this.trade, s = this.save;
        if (!T || T.phase !== 'open') return;
        if (on && !T.mine.length && !T.theirs.length) { this.no('Put a pet on the table first'); return; }
        if (on && s.inv.length - T.mine.length + T.theirs.length > maxPets(s.slots)) { this.no('Not enough room in your pet storage for this trade'); return; }
        T.ready = on; T.agreed = on ? this.tradeSig() : T.agreed;
        this.tsend(T.peer, { t: 'rdy', on, sig: this.tradeSig() });
        this.engine?.sound.click();
        this.tradeTry();
        this.sync();
    }

    /** the player with the lower id decides the moment; the other follows its word */
    private tradeTry(): void {
        const T = this.trade;
        if (!T || T.phase !== 'open' || this.ctx.me > T.peer) return;
        const sig = this.tradeSig();
        if (T.ready && T.theirReady && T.theirSig === sig) { this.tsend(T.peer, { t: 'go', sig }); this.tradeDo(); }
    }

    private tradeDo(): void {
        const T = this.trade, s = this.save; if (!T) return;
        const give = new Set(T.mine);
        s.inv = s.inv.filter((p) => !give.has(p.id));
        for (const p of T.theirs) this.addPet(p.k, p.s);
        s.eq = bestPets(s.inv);
        this.trade = null;
        this.say('Trade done!');
        this.engine?.sound.win();
        this.fx?.confetti(this.me.x, this.me.y, this.me.z, 60);
        this.petsChanged(); this.writeSave(true);
    }

    private tradeEnd(text: string, tell: boolean): void {
        const T = this.trade; if (!T) return;
        if (tell) this.tsend(T.peer, { t: 'end' });
        this.trade = null;
        this.say(text);
        this.sync();
    }

    private onTrade(from: string, m: Record<string, unknown>): void {
        const T = this.trade, mine = T?.peer === from ? T : null;
        switch (m.t) {
            case 'req':
                if (T || this.hatching) { this.tsend(from, { t: 'no' }); return; }
                this.trade = { peer: from, phase: 'in', mine: [], theirs: [], ready: false, theirReady: false, theirSig: '', agreed: '' };
                this.engine?.sound.spawn();
                break;
            case 'yes': if (mine?.phase === 'out') { mine.phase = 'open'; gumHud.setState({ petsOpen: 'trade', shop: null }); } break;
            case 'no': if (mine?.phase === 'out') { this.trade = null; this.say(`${this.ctx.nameOf(from)} can't trade right now`); } break;
            case 'off':
                if (mine?.phase !== 'open' || !Array.isArray(m.o)) return;
                mine.theirs = m.o.slice(0, MAX_OFFER).map(readCode).filter((p): p is { k: string; s: 0 | 1 } => !!p);
                mine.ready = false; mine.theirReady = false; mine.agreed = '';
                break;
            case 'rdy':
                if (mine?.phase !== 'open') return;
                mine.theirReady = m.on === true; mine.theirSig = typeof m.sig === 'string' ? m.sig : '';
                this.tradeTry();
                break;
            case 'go':
                // their word is final if it's the table I said yes to
                if (mine?.phase === 'open' && this.ctx.me > from && typeof m.sig === 'string' && m.sig === mine.agreed && m.sig === this.tradeSig()) this.tradeDo();
                return;
            case 'end': if (mine) { this.trade = null; this.say(`${this.ctx.nameOf(from)} cancelled the trade`); } break;
            default: return;
        }
        this.sync();
    }

    // ---------- admin powers ----------
    /** the admin panel's powers. Everyone in Wobble Gum runs only themselves, so they all work alone and online. */
    cheats(): Cheat[] {
        if (this.ctx.watching || this.gone || !this.me) return [];
        const s = this.save, last = ZONES.length - 1;
        const done = (msg: string) => { this.say(msg); this.engine?.sound.spawn(); this.sync(); this.writeSave(true); };
        return [
            { id: 'coins', label: 'Lots of coins', hint: 'Adds a trillion coins', act: () => { this.earn(1e12); done('A trillion coins'); } },
            {
                id: 'gear', label: 'Best flavour and gum', hint: `${FLAVORS[FLAVORS.length - 1]!.name} and ${GUMS[GUMS.length - 1]!.name}`,
                act: () => {
                    s.flavor = FLAVORS.length - 1; s.gum = GUMS.length - 1; this.fullSaid = false;
                    const f = FLAVORS[s.flavor]!;
                    this.ballMat.color.set(f.col); this.ballMat.emissive.set(f.col);
                    this.setArc();
                    done('The best flavour and gum');
                },
            },
            { id: 'fill', label: 'Fill my bubble', hint: 'Blows my bubble up to the flavour\'s limit at once', act: () => { this.fillBubble(); done('Bubble full'); } },
            { id: 'full', label: 'Bubble always full', hint: 'My bubble refills by itself, even after selling it', on: () => this.cheatFull, act: () => { this.cheatFull = !this.cheatFull; } },
            { id: 'isles', label: 'Unlock every island', hint: 'Every island opens for warping (no first-visit coins)', act: () => { s.top = last; done('Every island is open'); } },
            { id: 'top', label: 'Warp to the top island', hint: `Opens and goes to ${ZONES[last]!.name}`, act: () => { s.top = last; this.warp(last); done(ZONES[last]!.name); } },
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
    fixedUpdate(dt: number): void {
        const eng = this.engine;
        if (!eng || this.gone) return;
        this.t += dt;
        const inp = eng.input, me = this.me, b = me.body, s = this.save, hud = gumHud.getState();
        if (this.cheatFull && s.bubble < FLAVORS[s.flavor]!.cap) this.fillBubble();

        // islands and clouds are solid only from above: a bubble carries you up through the one you're aiming for
        for (const pl of this.plats) { const under = b.y < pl.y - 0.05, th = pl.s.y1 - pl.s.y0; pl.s.y1 = under ? -1e6 : pl.y; pl.s.y0 = pl.s.y1 - th; }
        me.beginStep();
        const mv = inp.readMove(), w = this.rig.wish(mv.x, mv.y, this.tmp);
        const jump = inp.held('jump') || inp.pressed('jump');
        const floating = !b.grounded && this.air.g < GRAV;
        // the bubble holds me up: take back the part of gravity it carries
        if (floating) b.vy += (GRAV - this.air.g) * dt;
        if (b.grounded) this.air = this.arc;
        me.walk(dt, w.x, w.z, jump, b.grounded ? (inp.held('sprint') ? WALK * 1.4 : WALK) : this.air.g < GRAV ? AIR_SPEED : WALK);
        me.faceMove(dt, w.x, w.z);
        if (!b.grounded && this.air.g < GRAV) { const cap = Math.min(220, 34 + this.air.h * 0.2); if (b.vy < -cap) b.vy = -cap; }
        // missed: back to the island, or the checkpoint cloud
        if (b.y < Math.min(this.floorY, this.cp.y) - 70 || (b.y < this.floorY - 70 && b.vy < 0)) {
            me.place(this.cp.x, this.cp.y + 0.3, this.cp.z); me.snap(); this.rig.snap();
            this.floorY = this.cp.y;
            eng.sound.pop();
            this.say(this.cp.y === this.isles[s.at]!.y ? `Missed! Back on ${ZONES[s.at]!.name}` : 'Missed! Back on the checkpoint cloud');
        }

        // blowing
        this.puffT -= dt;
        const menu = !!hud.shop || !!hud.petsOpen;
        const blowing = inp.held('gBlow') || (inp.held('mouse0') && !menu);
        if ((blowing || inp.pressed('gBlow')) && this.puffT <= 0) this.puff();
        if (inp.pressed('gShop')) this.openShop(hud.shop ? null : 'flavors');
        if (inp.pressed('gPets')) this.openPets(hud.petsOpen ? null : 'pets');

        // the sell stand and the egg stand
        const home = this.isles[s.at]!, onIsle = Math.abs(me.y - home.y) < 6;
        const near = onIsle && Math.hypot(me.x - home.stall.x, me.z - home.stall.z) < SELL_R;
        let egg: EggStand | null = null;
        for (const e of this.eggs) if (e.zone === s.at && onIsle && Math.hypot(me.x - e.x, me.z - e.z) < EGG_R) egg = e;
        if (near !== this.near || egg !== this.nearEgg) { this.near = near; this.nearEgg = egg; this.sync(); }
        this.useT = inp.held('use') ? this.useT + dt : 0;
        if (this.hatching) this.stepHatch(dt);
        else if (egg && !menu) {
            // hold E to keep opening
            if (inp.pressed('use') || (this.useT > 0.45 && s.coins >= EGGS[egg.tier]!.price)) this.hatch(1);
            else if (inp.pressed('gOpen3')) this.hatch(3);
        } else if (near && inp.pressed('use')) this.sell();

        // coins
        for (const c of this.coins) {
            if (c.back > 0) { c.back -= dt; if (c.back <= 0) c.m.visible = true; continue; }
            if (c.zone !== s.at || Math.abs(me.x - c.x) > 2.4 || Math.abs(me.z - c.z) > 2.4 || me.y - c.y > 5 || me.y < c.y - 1) continue;
            c.back = 25; c.m.visible = false;
            this.earn(Math.floor(pickupValue(c.zone) * rebirthCoins(s.rebirths)));
            eng.sound.tone(1320, 0.1, 'triangle', 0.05, 1760);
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
        if (this.dirty && performance.now() - this.savedAt > 15000) this.writeSave(true);
    }

    update(dt: number, alpha: number): void {
        const eng = this.engine;
        if (!eng || this.gone) return;
        const me = this.me;
        me.animate(dt, eng.time, alpha);
        this.ballR = this.poseBall(this.ball, this.ballR, bubbleRadius(this.save.bubble), dt);
        const feet = me.av.root.position;
        this.trail.update(dt, this.t, feet.x, feet.y, feet.z, me.yaw);
        for (const r of this.remotes.values()) {
            r.ch.animate(dt, eng.time, alpha);
            const rp = r.ch.av.root.position;
            r.trail.update(dt, this.t, rp.x, rp.y, rp.z, r.ch.yaw);
            r.r = this.poseBall(r.ball, r.r, bubbleRadius(r.bubble), dt);
        }
        for (const c of this.coins) if (c.m.visible) { c.m.rotation.y += dt * 2.4; c.m.position.y = c.y + 2.4 + Math.sin(this.t * 2 + c.x) * 0.3; }
        for (const e of this.eggs) if (e !== this.hatching?.egg) { e.mesh.position.y = e.y + Math.sin(this.t * 1.6 + e.x) * 0.25; e.mesh.rotation.y += dt * 0.5; }
        this.fx?.update(dt);

        this.rig.applyInput(eng.input);
        this.rig.update(dt, this.camera, feet, me.focus(this.v3), this.world);
        // the sun and its shadow follow me
        this.sun.position.set(feet.x + 70, feet.y + 150, feet.z + 45);
        this.sun.target.position.copy(feet);
        this.paintSky(feet.y);
        this.sky?.follow(this.camera);
    }

    /** the sky darkens with height: each island has its own, blended on the way up */
    private paintSky(y: number): void {
        const sky = this.sky; if (!sky) return;
        let i = 0;
        while (i < ZONES.length - 2 && y > ZONES[i + 1]!.y) i++;
        const a = ZONES[i]!, b = ZONES[i + 1]!, f = Math.max(0, Math.min(1, (y - a.y) / (b.y - a.y)));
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
        if (m.tr && typeof m.tr === 'object') { if (this.remotes.has(from)) this.onTrade(from, m.tr as Record<string, unknown>); return; }
        if (m.w !== undefined) {
            const c = readCode(m.w), pet = c && petById(c.k);
            if (pet && rank(pet.rarity) >= 5) { this.say(`${this.ctx.nameOf(from)} hatched a ${RARITY[pet.rarity].name.toUpperCase()} pet: ${c.s ? 'Shiny ' : ''}${pet.name}!`); this.engine.sound.win(); }
            return;
        }
        const p = m.p;
        if (!Array.isArray(p) || p.length < 4 || !p.every(num)) return;
        const [x, y, z, yaw] = p as [number, number, number, number];
        if (Math.abs(x) > 5000 || Math.abs(z) > 5000 || y < -500 || y > 50000) return;
        let r = this.remotes.get(from);
        if (!r) {
            if (this.remotes.size >= MAX_REMOTES) return;
            const ch = new Character({ parent: this.scene, world: this.world, avatar: this.ctx.avatarOf(from), name: this.ctx.nameOf(from) });
            ch.place(x, y, z, yaw);
            const { ball, mat } = this.makeBall(FLAVORS[0]!.col);
            ch.av.root.add(ball);
            r = { ch, trail: new PetTrail(this.scene), ball, mat, x, y, z, yaw, bubble: 0, r: 0, seen: 0 };
            this.remotes.set(from, r);
            this.sync();
        }
        r.x = x; r.y = y; r.z = z; r.yaw = yaw; r.seen = 0;
        const fl = num(m.f) ? FLAVORS[Math.max(0, Math.min(FLAVORS.length - 1, Math.floor(m.f)))]! : FLAVORS[0]!;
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
        if (this.trade) this.tradeEnd('', true);
        this.endHatch();
        this.gone = true;
        this.cheatFull = false;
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
        this.ballGeo.dispose(); this.beamGeo.dispose();
        this.fx?.dispose(); this.sky?.dispose();
        this.world.dispose(); this.lib.dispose();
        this.sun.shadow.map?.dispose();
        resetActions();
        gumHud.setState(initialHud());
    }
}
