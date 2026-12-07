// Wobble Gum: blow a bubble, sell it for coins, buy bigger flavours, and let the bubble carry you up to the next
// floating island. There is no winner and no end: it's a place you drop into, alone or with whoever else is there.
// Everyone simulates only themselves and tells the others where they are and how big their bubble is.

import * as THREE from 'three';
import { CameraRig, Character, Effects, GRAV, MaterialLib, Sky, WALK, World, signTex, type Engine, type QualitySpec, type QualityTier, type Scene, type Solid, type TouchButton } from '../../engine';
import type { MatchContext } from '../types';
import {
    AIR_SPEED, FLAVORS, GUMS, ISLE, PUFF, THICK, ZONES, bubbleFor, bubbleRadius, firstVisit, jumpArc, jumpHeight, pickupValue, readSave, sellValue, short, zonePos,
    type Save,
} from './data';
import { CAPSULES, MAX_EQUIPPED, RARITY, bestPets, petById, petMult, rank, rollPet, type Pet } from './pets';
import { PetTrail } from './petMesh';
import { gumActions, gumHud, initialHud, type ShopTab } from './store';

/** someone else in the world */
interface Remote { ch: Character; trail: PetTrail; ball: THREE.Mesh; mat: THREE.MeshStandardMaterial; x: number; y: number; z: number; yaw: number; bubble: number; r: number; seen: number }
interface Coin { m: THREE.Mesh; x: number; y: number; z: number; zone: number; back: number }
/** where things stand on an island */
interface Isle { x: number; y: number; z: number; stall: { x: number; z: number }; ground: Solid }

const SEND = 1 / 12;
const SELL_R = 9;
const MAX_REMOTES = 15;
const num = (v: unknown): v is number => typeof v === 'number' && isFinite(v);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export class GumMatch implements Scene {
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(70, 1, 0.5, 4200);
    world = new World();
    private lib = new MaterialLib();
    private rig = new CameraRig();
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
    private isles: Isle[] = [];
    private coins: Coin[] = [];
    private remotes = new Map<string, Remote>();
    private trail = new PetTrail(this.scene, petById);
    private offs: (() => void)[] = [];
    private buttons: TouchButton[] = [];
    save: Save;
    /** the arc for the bubble I hold now, and the one I took off with */
    private arc = jumpArc(0);
    private air = jumpArc(0);
    private near = false;
    private puffT = 0;
    private touchBlow = false;
    private fullSaid = false;
    private sendT = 0;
    private dirty = false;
    private savedAt = 0;
    private msgId = 0;
    private t = 0;
    private gone = false;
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
        gumActions.sell = () => this.sell();
        gumActions.buyFlavor = (i) => this.buyFlavor(i);
        gumActions.buyGum = (i) => this.buyGum(i);
        gumActions.warp = (i) => this.warp(i);
        gumActions.shop = (tab) => this.openShop(tab);
        gumActions.blow = (on) => { this.touchBlow = on; };
        gumActions.pets = (open) => { gumHud.setState({ petsOpen: open, shop: null }); this.engine?.sound.click(); };
        gumActions.summon = (tier, n) => this.summon(tier, n);
        gumActions.equip = (id) => this.equip(id);
        gumActions.equipBest = () => { this.save.eq = bestPets(this.save.pets); this.petsChanged(); };
        gumActions.closeReveal = () => gumHud.setState({ reveal: null });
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
            spawn: (_ch, out) => { const p = this.isles[this.save.at]!; out.set(p.x, p.y + 0.3, p.z); },
            hooks: {
                jump: (ch) => {
                    // the bubble decides how high: a faster take-off, and it floats on the way
                    this.air = this.arc;
                    ch.body.vy = this.air.v;
                    const big = Math.min(1, this.air.h / 400);
                    engine.sound.tone(260 + big * 120, 0.18 + big * 0.5, 'triangle', 0.06, 520 + big * 700);
                },
                land: () => engine.sound.land(),
                step: () => engine.sound.step(),
                touch: (_ch, s) => { if (s.tag && s.tag[0] === 'z') this.arrive(Number(s.tag.slice(1))); },
            },
        });
        this.me.body.killY = -1e9;
        const p = this.isles[this.save.at]!;
        this.me.place(p.x, p.y + 0.3, p.z, 0);
        const ball = this.makeBall(FLAVORS[this.save.flavor]!.col);
        this.ball = ball.ball; this.ballMat = ball.mat;
        this.me.av.root.add(this.ball);
        this.setArc();
        this.trail.set(this.save.eq);

        const inp = engine.input;
        this.offs.push(inp.pushBindings({ gBlow: ['KeyF'], gShop: ['KeyB'], gPets: ['KeyP'] }));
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
        this.say(s.top > 0 || s.coins > 0 ? `Welcome back to ${ZONES[s.at]!.name}` : 'Hold Click or F to blow a bubble · a bigger bubble jumps higher', 5);
    }

    onPeerLeft(id: string): void { this.dropRemote(id); this.sync(); }

    // ---------- building the islands ----------
    private build(): void {
        const W = this.world, L = this.lib, n = ZONES.length;
        const white = L.get('#ffffff'), trunk = L.get('#8b5a3c'), post = L.get('#e9ecef');
        const coinGeo = L.own(new THREE.CylinderGeometry(1.1, 1.1, 0.3, 14)); coinGeo.rotateX(Math.PI / 2);
        const coinMat = L.own(new THREE.MeshStandardMaterial({ color: '#ffd43b', emissive: '#ff9f1a', emissiveIntensity: 0.5, roughness: 0.3, metalness: 0.6 }));
        const leafGeo = L.own(new THREE.SphereGeometry(3.4, 14, 10));
        const leafMats = FLAVORS.map((f) => L.own(new THREE.MeshStandardMaterial({ color: f.col, roughness: 0.35, flatShading: true })));
        let seed = 1234567;
        const rnd = (): number => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };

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
            const ground = W.solid(c.x - ISLE, y - THICK, c.z - ISLE, c.x + ISLE, y, c.z + ISLE, null, { tag: 'z' + i });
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

            // the launch pad at the edge facing the next island, and a sign saying what it takes
            if (i + 1 < n) {
                const N = ZONES[i + 1]!;
                box(ISLE - 8, 0, -4, ISLE - 0.5, 0.14, 4, L.get(N.top, { emissive: N.top, ei: 0.35, noShadow: true }));
                box(ISLE - 2.4, 0, -9.3, ISLE - 1.8, 7, -8.7, post, true);
                const q = at(ISLE - 2.5, -9);
                this.sign(q.x, y + 8, q.z, 12, 2.4, `UP: ${N.name.toUpperCase()}`, `JUMP WITH A BUBBLE OF ${bubbleFor(N.y - Z.y)}`, N.sign, -ax.x, -ax.z);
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
                const p = at((rnd() * 2 - 1) * (ISLE - 9), (rnd() * 2 - 1) * (ISLE - 9));
                if (Math.hypot(p.x - c.x, p.z - c.z) < 5) continue;
                const m = new THREE.Mesh(coinGeo, coinMat);
                m.position.set(p.x, y + 2.4, p.z);
                this.scene.add(m);
                this.coins.push({ m, x: p.x, y, z: p.z, zone: i, back: 0 });
            }
            this.isles.push({ x: c.x, y, z: c.z, stall, ground });
        }

        // clouds round the lower islands
        const cloud = L.get('#ffffff', { opacity: 0.82, noShadow: true });
        for (let k = 0; k < 26; k++) {
            const a = rnd() * Math.PI * 2, r = 170 + rnd() * 260, y = -30 + rnd() * 520, w = 22 + rnd() * 30, d = 14 + rnd() * 18;
            const x = Math.cos(a) * r, z = Math.sin(a) * r;
            W.deco(x - w / 2, y, z - d / 2, x + w / 2, y + 5, z + d / 2, cloud);
            W.deco(x - w / 4, y + 5, z - d / 4, x + w / 3, y + 9, z + d / 3, cloud);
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
    private setArc(): void { this.arc = jumpArc(this.save.bubble); }

    private say(text: string, _secs = 3): void { gumHud.setState({ msg: { id: ++this.msgId, text } }); }

    private earn(coins: number): void {
        if (coins <= 0) return;
        this.save.coins += coins; this.dirty = true;
        gumHud.setState({ gain: { id: ++this.msgId, text: '+' + short(coins) } });
    }

    private sync(): void {
        const s = this.save, f = FLAVORS[s.flavor]!, here = ZONES[s.at]!, nz = ZONES[s.at + 1];
        const need = nz ? bubbleFor(nz.y - here.y) : 0;
        gumHud.setState({
            coins: s.coins, bubble: s.bubble, cap: f.cap, flavor: s.flavor, gum: s.gum, zone: s.at, top: s.top, jump: Math.round(jumpHeight(s.bubble)),
            next: nz ? { name: nz.name, need, fits: f.cap >= need } : null,
            sell: this.near ? { value: sellValue(s.bubble, s.at, petMult(s.eq)), mult: here.mult } : null,
            others: this.remotes.size,
            pets: { ...s.pets }, eq: s.eq.slice(), mult: petMult(s.eq), rolls: s.rolls,
        });
    }

    /** landed on island i */
    private arrive(i: number): void {
        const s = this.save;
        if (!(i >= 0 && i < ZONES.length) || i === s.at) return;
        s.at = i; this.dirty = true;
        if (i > s.top) {
            s.top = i;
            const Z = ZONES[i]!, bonus = firstVisit(i), p = this.isles[i]!;
            this.earn(bonus);
            this.say(`New island: ${Z.name}! Bubbles sell for ×${Z.mult} here`, 5);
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
            if (!this.fullSaid) { this.fullSaid = true; this.say(s.flavor < FLAVORS.length - 1 ? 'Your bubble is full · sell it, or jump with it' : 'Your bubble is full'); }
            return;
        }
        s.bubble = Math.min(cap, s.bubble + GUMS[s.gum]!.power);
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
        const coins = sellValue(s.bubble, s.at, petMult(s.eq));
        s.bubble = 0; this.fullSaid = false;
        this.earn(coins);
        const snd = this.engine?.sound;
        if (snd) { snd.pop(); [880, 1175, 1568].forEach((f, i) => snd.tone(f, 0.12, 'triangle', 0.06, null, 0.05 + i * 0.07)); }
        this.setArc(); this.sync(); this.writeSave(false);
    }

    private buyFlavor(i: number): void {
        const s = this.save, f = FLAVORS[i];
        if (!f || i !== s.flavor + 1) return;
        if (s.coins < f.price) { this.say(`You need ${short(f.price - s.coins)} more coins`); this.engine?.sound.tone(180, 0.15, 'square', 0.04); return; }
        s.coins -= f.price; s.flavor = i; this.fullSaid = false;
        this.ballMat.color.set(f.col); this.ballMat.emissive.set(f.col);
        this.say(`${f.name}! Your bubble now holds ${short(f.cap)}`);
        this.engine?.sound.spawn();
        this.sync(); this.writeSave(true);
    }

    private buyGum(i: number): void {
        const s = this.save, g = GUMS[i];
        if (!g || i !== s.gum + 1) return;
        if (s.coins < g.price) { this.say(`You need ${short(g.price - s.coins)} more coins`); this.engine?.sound.tone(180, 0.15, 'square', 0.04); return; }
        s.coins -= g.price; s.gum = i;
        this.say(`${g.name}! Every puff adds ${short(g.power)}`);
        this.engine?.sound.spawn();
        this.sync(); this.writeSave(true);
    }

    private warp(i: number): void {
        const s = this.save, p = this.isles[i];
        if (!p || i > s.top) return;
        s.at = i; this.dirty = true;
        this.me.place(p.x, p.y + 0.3, p.z);
        this.me.snap(); this.rig.snap();
        this.engine?.sound.spawn();
        gumHud.setState({ shop: null });
        this.sync();
    }

    private openShop(tab: ShopTab | null): void { gumHud.setState({ shop: tab, petsOpen: false }); this.engine?.sound.click(); }

    // ---------- pets ----------
    private petsChanged(): void {
        this.trail.set(this.save.eq);
        this.dirty = true;
        this.sync(); this.writeSave(false);
    }

    /** take a pet along, or leave it at home */
    private equip(id: string): void {
        const s = this.save, i = s.eq.indexOf(id);
        if (i >= 0) s.eq.splice(i, 1);
        else if (!s.pets[id]) return;
        else { if (s.eq.length >= MAX_EQUIPPED) s.eq.shift(); s.eq.push(id); }
        this.engine?.sound.click();
        this.petsChanged();
    }

    /** open `n` capsules of kind `tier` */
    private summon(tier: number, n: number): void {
        const s = this.save, C = CAPSULES[tier], snd = this.engine?.sound;
        if (!C || !(n >= 1 && n <= 10) || gumHud.getState().reveal) return;
        if (s.top < C.zone) { this.say(`Reach ${ZONES[C.zone]!.name} to open the ${C.name}`); return; }
        const cost = C.price * n;
        if (s.coins < cost) { this.say(`You need ${short(cost - s.coins)} more coins`); snd?.tone(180, 0.15, 'square', 0.04); return; }
        s.coins -= cost; s.rolls += n;
        const items: { pet: string; isNew: boolean }[] = [];
        let best = 0, top: Pet | null = null;
        for (let i = 0; i < n; i++) {
            const p = rollPet(tier, Math.random());
            items.push({ pet: p.id, isNew: !s.pets[p.id] });
            s.pets[p.id] = (s.pets[p.id] ?? 0) + 1;
            if (!top || rank(p.rarity) > rank(top.rarity)) { top = p; best = i; }
        }
        // the best ones come along by themselves
        s.eq = bestPets(s.pets);
        gumHud.setState({ reveal: { id: ++this.msgId, tier, items, best } });
        this.petsChanged(); this.writeSave(true);
        if (!top) return;
        // the capsule rattles, then pops: the rarer the pet, the longer the fanfare
        const r = rank(top.rarity);
        if (snd) {
            for (let i = 0; i < 6; i++) snd.noise(0.05, 0.05, 700 + i * 180, 3, i * 0.13);
            snd.tone(200, 0.5, 'sawtooth', 0.03, 900, 0.3);
            const notes = [523, 659, 784, 1046, 1318, 1568, 2093, 2637].slice(0, 2 + r);
            notes.forEach((f, i) => snd.tone(f, 0.22, 'triangle', 0.07, null, 0.9 + i * 0.09));
            if (r >= 4) notes.forEach((f, i) => snd.tone(f * 1.5, 0.3, 'sine', 0.05, null, 1.0 + notes.length * 0.09 + i * 0.07));
        }
        if (r >= 3) setTimeout(() => { if (!this.gone) { this.fx?.confetti(this.me.x, this.me.y, this.me.z, 60 + r * 40); this.rig.shake = Math.max(this.rig.shake, r >= 5 ? 1.2 : 0.5); } }, 900);
        if (r >= 5) {
            this.ctx.mesh?.send({ w: top.id }, { reliable: true });
            setTimeout(() => { if (!this.gone) this.engine?.sound.win(); }, 1500);
        }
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

        // islands are solid only from above: a bubble carries you up through the one you're aiming for
        for (const il of this.isles) { const under = b.y < il.y - 0.05; il.ground.y1 = under ? -1e6 : il.y; il.ground.y0 = il.ground.y1 - THICK; }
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
        // missed: back to the island I left
        const home = this.isles[s.at]!;
        if (b.y < home.y - 80) {
            me.place(home.x, home.y + 0.3, home.z); me.snap(); this.rig.snap();
            eng.sound.pop();
            this.say(`Missed! Back on ${ZONES[s.at]!.name}`);
        }

        // blowing
        this.puffT -= dt;
        const menu = !!hud.shop || hud.petsOpen || !!hud.reveal;
        const blowing = inp.held('gBlow') || this.touchBlow || (inp.held('mouse0') && !menu);
        if ((blowing || inp.pressed('gBlow')) && this.puffT <= 0) this.puff();
        if (inp.pressed('gShop')) this.openShop(hud.shop ? null : 'flavors');
        if (inp.pressed('gPets') && !hud.reveal) gumActions.pets(!hud.petsOpen);

        // the sell stand
        const near = Math.hypot(me.x - home.stall.x, me.z - home.stall.z) < SELL_R && Math.abs(me.y - home.y) < 6;
        if (near !== this.near) { this.near = near; this.sync(); }
        if (near && inp.pressed('use')) this.sell();

        // coins
        for (const c of this.coins) {
            if (c.back > 0) { c.back -= dt; if (c.back <= 0) c.m.visible = true; continue; }
            if (c.zone !== s.at || Math.abs(me.x - c.x) > 2.4 || Math.abs(me.z - c.z) > 2.4 || me.y - c.y > 5 || me.y < c.y - 1) continue;
            c.back = 25; c.m.visible = false;
            this.earn(pickupValue(c.zone));
            eng.sound.tone(1320, 0.1, 'triangle', 0.05, 1760);
            this.sync();
        }

        // the others, moving toward where they said they are
        const k = Math.min(1, dt * 14);
        for (const [id, r] of this.remotes) {
            r.seen += dt;
            if (r.seen > 12) { this.dropRemote(id); this.sync(); continue; }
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
            this.ctx.mesh.send({ p: [r2(me.x), r2(me.y), r2(me.z), r2(me.yaw)], b: s.bubble, f: s.flavor, e: s.eq, s: b.grounded ? (me.speed > 1 ? 1 : 0) : 2 }, { reliable: false });
        }
        if (this.dirty && performance.now() - this.savedAt > 15000) this.writeSave(true);
    }

    update(dt: number, alpha: number): void {
        const eng = this.engine;
        if (!eng || this.gone) return;
        const me = this.me;
        me.animate(dt, eng.time, alpha);
        this.ballR = this.poseBall(this.ball, this.ballR, bubbleRadius(this.save.bubble), dt);
        this.trail.update(dt, this.t, me.av.root.position.x, me.av.root.position.y, me.av.root.position.z, me.yaw);
        for (const r of this.remotes.values()) {
            r.ch.animate(dt, eng.time, alpha);
            const rp = r.ch.av.root.position;
            r.trail.update(dt, this.t, rp.x, rp.y, rp.z, r.ch.yaw);
            r.r = this.poseBall(r.ball, r.r, bubbleRadius(r.bubble), dt);
        }
        for (const c of this.coins) if (c.m.visible) { c.m.rotation.y += dt * 2.4; c.m.position.y = c.y + 2.4 + Math.sin(this.t * 2 + c.x) * 0.3; }
        this.fx?.update(dt);

        const feet = me.av.root.position;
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
        const m = d as { p?: unknown; b?: unknown; f?: unknown; s?: unknown; e?: unknown; w?: unknown };
        if (typeof m.w === 'string') {
            const pet = petById(m.w);
            if (pet && rank(pet.rarity) >= 5) { this.say(`${this.ctx.nameOf(from)} summoned a ${RARITY[pet.rarity].name.toUpperCase()} pet: ${pet.name}!`); this.engine.sound.win(); }
            return;
        }
        const p = m.p;
        if (!Array.isArray(p) || p.length < 4 || !p.every(num)) return;
        const [x, y, z, yaw] = p as [number, number, number, number];
        if (Math.abs(x) > 5000 || Math.abs(z) > 5000 || y < -500 || y > 20000) return;
        let r = this.remotes.get(from);
        if (!r) {
            if (this.remotes.size >= MAX_REMOTES) return;
            const ch = new Character({ parent: this.scene, world: this.world, avatar: this.ctx.avatarOf(from), name: this.ctx.nameOf(from) });
            ch.place(x, y, z, yaw);
            const { ball, mat } = this.makeBall(FLAVORS[0]!.col);
            ch.av.root.add(ball);
            r = { ch, trail: new PetTrail(this.scene, petById), ball, mat, x, y, z, yaw, bubble: 0, r: 0, seen: 0 };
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
        this.gone = true;
        if (this.me) this.writeSave(true);
        for (const off of this.offs) off();
        this.offs = [];
        for (const b of this.buttons) b.remove();
        this.buttons = [];
        this.engine?.input.touch.showBuiltIn('use', true);
        for (const id of [...this.remotes.keys()]) this.dropRemote(id);
        if (this.me) { this.ball.removeFromParent(); this.ballMat.dispose(); this.me.dispose(); }
        this.trail.dispose();
        this.ballGeo.dispose();
        this.fx?.dispose(); this.sky?.dispose();
        this.world.dispose(); this.lib.dispose();
        this.sun.shadow.map?.dispose();
        const idle = (): void => {};
        Object.assign(gumActions, { sell: idle, buyFlavor: idle, buyGum: idle, warp: idle, shop: idle, blow: idle, pets: idle, summon: idle, equip: idle, equipBest: idle, closeReveal: idle });
        gumHud.setState(initialHud());
    }
}
