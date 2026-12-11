// Wobble Tower: everyone starts at the bottom of a tall, dark tower of obstacle sections and races to the roof before
// the clock runs out. Falling drops you to whatever is below; touching neon red sends you all the way back down. The
// first one up wins the round; the rest keep climbing until the clock runs out or everyone is up, then a new tower is
// shuffled and it starts again. It goes on until people leave (people can drop in at any time and start at the bottom).
//
// Everyone simulates only themselves and sends where they are ~15 times a second. The sim owns the round: its seed,
// its start, the finish order, when it ends (see rules.ts). Moving parts run on the shared clock, so everyone sees the
// same platform in the same place.

import * as THREE from 'three';
import { CameraRig, Character, Effects, HGT, MaterialLib, RAD, Sky, WALK, World, type Engine, type QualitySpec, type QualityTier, type Scene } from '../../engine';
import type { AnimState } from '../../engine/avatar';
import type { Cheat, MatchContext } from '../types';
import type { Json } from '../../../shared/protocol';
import { CLIMB, ICE_GRIP, LOWG, TIER_NAMES } from './sections';
import { LENGTHS, blinkOn, gustAt, layoutTower, planTower, slideK, progressOf, rot, sectionAt, type TowerLength } from './tower';
import { POST, addFinish, climbOver, finishClaimOk, fmtClock, fmtTime, nextRound, phaseOf, placeOf, postOver, readRound, roundJson, timeLeft, type Phase, type Round } from './rules';
import { ANIMS, decodeState, encodeState, newer } from './net';
import { TowerLooks, buildTower, disposeTower, type BuiltTower, type Dyn, type SolidInfo, type Turn } from './build';
import { initialHud, towerHud, type Climber } from './store';
import { towerCheats } from './cheats';

/** someone else climbing */
interface Remote { ch: Character; x: number; y: number; z: number; yaw: number; anim: number; sp: number; seq: number; seen: number; color: string }

interface Best { t: number; s: number; wins: number }

const SEND = 1 / 15;
/** seconds in pieces before you're back at the bottom */
const DEAD_FOR = 1.4;
const MAX_REMOTES = 15;
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export class TowerMatch implements Scene {
    readonly scene = new THREE.Scene();
    readonly camera = new THREE.PerspectiveCamera(70, 1, 0.3, 600);
    readonly world = new World();
    readonly lib = new MaterialLib();
    readonly looks = new TowerLooks(this.lib);
    readonly rig = new CameraRig();
    engine: Engine | null = null;
    tower: BuiltTower | null = null;
    round: Round;
    me: Character | null = null;
    readonly remotes = new Map<string, Remote>();
    /** admin powers, for this visit */
    readonly cheat = { fly: false, god: false };

    private sky: Sky | null = null;
    private fx: Effects | null = null;
    private hemi = new THREE.HemisphereLight('#b9a7d9', '#2a1c33', 1.25);
    private sun = new THREE.DirectionalLight('#e6dcff', 1.3);
    private fog = new THREE.Fog('#1b1026', 70, 260);
    private outside: THREE.Object3D[] = [];
    private offs: (() => void)[] = [];
    /** the solo clock (ms): it stops while the game is paused */
    private clk = 0;
    private dur: number;
    private len: TowerLength;
    private builtSeed = -1;
    /** what I stand on, the platform I ride, the turntable I'm on */
    private standing: SolidInfo | null = null;
    private ride: Dyn | null = null;
    private spinOn: Turn | null = null;
    private climbing = false;
    /** the round I finished (0 = none yet), the one I was credited a win for */
    private finished = 0;
    private credited = 0;
    /** finishes heard about that the sim hasn't counted yet (a new sim counts them) */
    private pending = new Map<string, [number, number]>();
    /** my bests: fastest climb (s), the highest section ever reached, wins */
    private best: Best = { t: 0, s: 0, wins: 0 };
    private bestDirty = false;
    /** the highest section I've reached this life, and this round */
    private reached = 0;
    private seq = 0;
    private sendT = 0;
    private hudT = 0;
    private flashT = 0;
    private boltT = 6;
    private lastCount = -1;
    private lastPhase: Phase | null = null;
    private followId: string | null = null;
    private playedMs = 0;
    private gone = false;
    private msgId = 0;
    private readonly tmp = { x: 0, z: 0 };
    private readonly v3 = new THREE.Vector3();
    private readonly feet = new THREE.Vector3();
    private rnd = Math.random;

    constructor(readonly ctx: MatchContext) {
        this.dur = Math.max(60, Math.min(1800, (num(ctx.cfg.time) ? ctx.cfg.time : 8) * 60));
        this.len = (typeof ctx.cfg.len === 'string' && ctx.cfg.len in LENGTHS ? ctx.cfg.len : 'normal') as TowerLength;
        // the first round is the same for everyone who starts together; anyone dropping in hears the real one from the sim
        this.round = nextRound(null, ctx.seed, ctx.mesh ? ctx.room?.at ?? this.now() : 0, this.dur);
        try { const b = JSON.parse(ctx.load('best') ?? 'null') as Partial<Best> | null; if (b) this.best = { t: num(b.t) ? b.t : 0, s: num(b.s) ? b.s : 0, wins: num(b.wins) ? b.wins : 0 }; } catch { /* a fresh start */ }
        if (ctx.mesh) this.offs.push(ctx.mesh.on('message', (from, d) => this.onMessage(from, d)));
        this.scene.background = new THREE.Color('#120a1a');
        this.scene.fog = this.fog;
        this.scene.add(this.hemi);
        this.sun.castShadow = true;
        Object.assign(this.sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 160 });
        this.sun.shadow.bias = -0.0005; this.sun.shadow.normalBias = 0.05;
        this.scene.add(this.sun, this.sun.target);
    }

    /** the shared clock (ms): the server's online, my own alone */
    now(): number { return this.ctx.mesh && this.ctx.net ? this.ctx.net.serverNow() : this.clk; }
    isSim(): boolean { return this.ctx.isSim(); }
    /** seconds into this round's climb */
    climbT(): number { return (this.now() - this.round.at) / 1000; }

    // ---------- the Scene ----------
    enter(engine: Engine): void {
        if (this.engine) return;
        this.engine = engine;
        this.sky = new Sky(this.scene, 500);
        this.sky.top.set('#07040c'); this.sky.bottom.set('#3b1248'); this.sky.starOpacity = 0.5;
        this.sky.sun.material.opacity = 0; this.sky.moon.material.color.set('#ffb3c7');
        this.fx = new Effects(this.scene);
        this.world.groundY = -0.95;
        this.buildOutside();
        this.buildRound();
        if (!this.ctx.watching) this.makeMe();

        const inp = engine.input;
        if (this.ctx.watching) {
            inp.arrowsTurnCamera = false;
            this.offs.push(inp.pushBindings({ tPrev: ['ArrowLeft', 'KeyQ'], tNext: ['ArrowRight', 'KeyE'] }));
        }
        inp.wantLock = false;
        inp.touch.showBuiltIn('use', false);
        inp.touch.showBuiltIn('sprint', false);
        this.rig.dist = this.rig.distT = 17; this.rig.pitch = 0.42; this.rig.maxDist = 32; this.rig.snap();
        towerHud.setState({ ...initialHud(), on: true, watching: this.ctx.watching, touch: inp.touch.visible, onNext: this.ctx.watching ? (d) => this.cycle(d) : null });
        this.onQuality(engine.quality, engine.spec);
    }

    exit(): void { /* dispose() does it */ }

    onQuality(_q: QualityTier, spec: QualitySpec): void {
        this.sun.castShadow = spec.shadows;
        const sz = Math.min(1024, spec.shadowSize);
        if (this.sun.shadow.mapSize.x !== sz) { this.sun.shadow.mapSize.set(sz, sz); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; }
    }

    bloom(): readonly [number, number] { return [0.55, 0.82]; }
    exposure(): number { return 1.12 + this.flashT * 1.6; }

    resetCharacter(): void { if (this.me && !this.me.dead && phaseOf(this.round, this.now()) !== 'wait') this.me.die(); }

    // ---------- the Match ----------
    start(): void {
        // anyone who isn't the sim asks it for the round (it may be further on than the one I worked out)
        if (this.ctx.mesh && !this.isSim()) this.ctx.mesh.send({ hi: 1 }, { to: this.ctx.simId() });
        this.banner('WOBBLE TOWER', `${LENGTHS[this.len]} sections · first to the top wins`, 'grape');
    }

    onPeerLeft(id: string): void {
        const r = this.remotes.get(id);
        if (r) { r.ch.dispose(); this.remotes.delete(id); }
        if (this.followId === id) this.followId = null;
    }

    onSimChange(_sim: string, mine: boolean): void {
        if (!mine) return;
        // count the finishes the old sim may not have heard
        let changed = false;
        for (const [id, [n, t]] of this.pending) if (this.claimOk(id, n, t) && addFinish(this.round, id, t)) changed = true;
        if (changed) this.broadcast();
    }

    /** someone who climbs in this match (not a watcher, not a stranger) */
    private isPlayer(id: string): boolean {
        return this.ctx.roster.some((e) => e.id === id && !e.bot) && !this.ctx.watchers().includes(id);
    }

    /** the sim counts a finish claim only if it holds up (rules.finishClaimOk); my own is counted as it is */
    private claimOk(id: string, n: number, t: number): boolean {
        if (id === this.ctx.me) return n === this.round.n;
        const L = this.tower?.layout;
        if (!L) return false;
        const rm = this.remotes.get(id);
        return finishClaimOk(this.round, { player: this.isPlayer(id), n, t, now: this.now(), sections: L.sections.length, top: L.top, y: rm ? rm.y : null });
    }

    /** the sim: a claim that didn't hold up yet (their position hadn't reached the roof) may now */
    private recheckClaim(id: string): void {
        const p = this.pending.get(id);
        if (!p || !this.isSim() || placeOf(this.round, id) > 0 || !this.claimOk(id, p[0], p[1])) return;
        const before = this.round.fin[0]?.[0] ?? null;
        if (addFinish(this.round, id, p[1])) { this.broadcast(); this.announce(before); }
    }

    onWatcher(id: string): void { if (this.isSim()) this.ctx.mesh?.send({ r: roundJson(this.round) }, { to: id }); }

    cheats(): Cheat[] { return towerCheats(this); }

    /** admin: up onto the next section's entry pad */
    teleportUp(): void {
        const T = this.tower, me = this.me;
        if (!T || !me || me.dead) return;
        const i = Math.min(T.layout.sections.length, sectionAt(T.layout, me.body.y) + 1);
        const base = i < T.layout.sections.length ? T.layout.sections[i]!.base : T.layout.top, q = i < T.layout.sections.length ? T.layout.sections[i]!.q : T.layout.topQ;
        const [x, z] = rot(q, 0, 17), [fx, fz] = rot(q, 0, -1);
        me.place(x, base + 0.05, z, Math.atan2(fx, fz));
        this.rig.yaw = Math.atan2(-fx, -fz); this.rig.snap();
        this.ride = null; this.spinOn = null; this.standing = null;
    }

    /** admin (sim): end the climb now, or skip the wait for the next round */
    skipClock(): void {
        if (!this.isSim()) return;
        const now = this.now(), r = this.round, ph = phaseOf(r, now);
        if (ph === 'wait') r.at = now;
        else if (ph === 'climb') r.end = now;
        else r.end = now - POST * 1000;
        this.broadcast();
        this.simStep(now);
    }

    // ---------- building ----------
    /** the ground round the tower, jagged rocks, a dark disc: seen through the windows low down */
    private buildOutside(): void {
        const L = this.lib;
        const ground = new THREE.Mesh(L.own(new THREE.CircleGeometry(420, 40)), L.get('#1c1422', { rough: 1, noShadow: true }));
        ground.rotation.x = -Math.PI / 2; ground.position.y = -1.05; ground.receiveShadow = true;
        this.scene.add(ground); this.outside.push(ground);
        // a ring of black spikes with red tips, one merged mesh each
        const spikes: THREE.BufferGeometry[] = [], tips: THREE.BufferGeometry[] = [];
        let s = 12345;
        const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
        for (let i = 0; i < 26; i++) {
            const a = i / 26 * Math.PI * 2 + r() * 0.2, d = 70 + r() * 110, h = 25 + r() * 70, w = 5 + r() * 8;
            const g = new THREE.ConeGeometry(w, h, 5); g.translate(Math.cos(a) * d, h / 2 - 1, Math.sin(a) * d); spikes.push(g);
            const t = new THREE.ConeGeometry(w * 0.18, h * 0.18, 5); t.translate(Math.cos(a) * d, h * 0.91 - 1, Math.sin(a) * d); tips.push(t);
        }
        const merge = (list: THREE.BufferGeometry[]) => {
            const out = new THREE.BufferGeometry(), pos: number[] = [], nor: number[] = [];
            for (const g of list) { const ng = g.toNonIndexed(); ng.computeVertexNormals(); pos.push(...ng.attributes.position!.array as Float32Array); nor.push(...ng.attributes.normal!.array as Float32Array); ng.dispose(); g.dispose(); }
            out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
            return L.own(out);
        };
        const m1 = new THREE.Mesh(merge(spikes), L.get('#0f0b14', { rough: 0.9, noShadow: true }));
        const m2 = new THREE.Mesh(merge(tips), L.get('#ff2d55', { emissive: '#ff2d55', ei: 1.6, noShadow: true }));
        this.scene.add(m1, m2); this.outside.push(m1, m2);
    }

    /** build the tower for this round's seed (again only when it changed) */
    private buildRound(): void {
        if (!this.engine || this.builtSeed === this.round.seed) return;
        if (this.tower) { disposeTower(this.tower); this.tower = null; }
        this.world.dispose();
        this.world.groundY = -0.95;
        const layout = layoutTower(planTower(this.round.seed, LENGTHS[this.len]));
        const detail = this.engine.quality === 'low' ? 'low' : this.engine.quality === 'medium' ? 'medium' : 'high';
        this.tower = buildTower(this.world, this.scene, this.looks, layout, detail);
        this.builtSeed = this.round.seed;
        this.standing = null; this.ride = null; this.spinOn = null;
    }

    /** where someone starts: spread along the bottom room's south wall, round its entry pad */
    spawnFor(id: string, out: THREE.Vector3): THREE.Vector3 {
        let k = this.ctx.roster.findIndex((e) => e.id === id);
        if (k < 0) { k = 0; for (let i = 0; i < id.length; i++) k = (k * 31 + id.charCodeAt(i)) % 14; }
        const q = this.tower?.layout.sections[0]?.q ?? 0, lx = -13 + (k % 7) * (26 / 6), lz = 15.5 + Math.floor(k / 7) % 2 * 3;
        const [x, z] = rot(q, lx, lz);
        return out.set(x, 0.05, z);
    }

    private makeMe(): void {
        const eng = this.engine!;
        const me = new Character({
            parent: this.scene, world: this.world, avatar: this.ctx.myAvatar, name: this.ctx.nameOf(this.ctx.me),
            spawn: (_ch, out) => { this.spawnFor(this.ctx.me, out); },
            hooks: {
                jump: () => eng.sound.jump(),
                land: () => eng.sound.land(),
                step: () => eng.sound.step(),
                die: () => this.onDie(),
                respawn: () => { this.rig.snap(); this.reached = 0; },
            },
        });
        me.body.killY = -40;
        this.me = me;
        this.toStart();
    }

    /** back to the bottom for a new round */
    private toStart(): void {
        const me = this.me; if (!me) return;
        if (me.dead) me.respawn();
        this.spawnFor(this.ctx.me, this.v3);
        const q = this.tower?.layout.sections[0]?.q ?? 0, [fx, fz] = rot(q, 0, -1);
        me.place(this.v3.x, this.v3.y, this.v3.z, Math.atan2(fx, fz));
        me.ff = 0;
        this.rig.yaw = Math.atan2(-fx, -fz); this.rig.snap();
        this.standing = null; this.ride = null; this.spinOn = null; this.reached = 0; this.climbing = false;
    }

    private onDie(): void {
        const eng = this.engine; if (!eng) return;
        eng.sound.die();
        this.rig.shake = 0.6;
        this.ride = null; this.spinOn = null; this.standing = null;
        towerHud.setState({ died: towerHud.getState().died + 1 });
        this.banner('BACK TO THE BOTTOM', 'neon red means no', 'berry');
    }

    // ---------- the round ----------
    /** the sim tells everyone the round */
    private broadcast(): void { this.ctx.mesh?.send({ r: roundJson(this.round) }); }

    /** a round arrived (or I made one): a new tower means everyone goes back to the bottom */
    private setRound(r: Round): void {
        const fresh = r.n !== this.round.n || r.seed !== this.round.seed;
        const before = fresh ? null : this.round.fin[0]?.[0] ?? null;
        this.round = r;
        if (fresh) {
            this.buildRound();
            this.toStart();
            for (const rm of this.remotes.values()) rm.seq = -1;
            this.pending.clear();
            towerHud.setState({ results: null });
        } else this.announce(before);
        this.creditWin();
    }

    /** someone else just became the first to the top (before: who was first until now) */
    private announce(before: string | null): void {
        const first = this.round.fin[0]?.[0];
        if (!first || before || first === this.ctx.me) return;
        this.banner(`${this.ctx.nameOf(first).toUpperCase()} MADE IT!`, 'first to the top · keep climbing', 'sun');
        this.engine?.sound.horn();
    }

    /** my win, once per round */
    private creditWin(): void {
        const r = this.round;
        if (this.ctx.watching || this.credited === r.n || placeOf(r, this.ctx.me) !== 1) return;
        this.credited = r.n;
        this.ctx.stats({ wins: 1, w_tower: 1 });
        this.best.wins++;
        this.saveBest();
    }

    private saveBest(): void { this.bestDirty = false; this.ctx.save('best', JSON.stringify(this.best)); }

    /** the people still in the climb (for "everyone made it") */
    private climbers(): string[] {
        const out: string[] = [];
        if (!this.ctx.watching) out.push(this.ctx.me);
        for (const [id, r] of this.remotes) if (r.seen < 6) out.push(id);
        return out;
    }

    /** the sim moves the round along */
    private simStep(now: number): void {
        const r = this.round, ph = phaseOf(r, now);
        if (ph === 'climb' && climbOver(r, now, this.climbers())) {
            r.end = now;
            this.broadcast();
        } else if (ph === 'post' && postOver(r, now)) {
            this.setRound(nextRound(r, this.ctx.seed, now, this.dur));
            this.broadcast();
        }
    }

    /** I reached the roof */
    private finish(): void {
        const t = this.climbT(), r = this.round, eng = this.engine!;
        this.finished = r.n;
        if (this.isSim()) { if (addFinish(r, this.ctx.me, t)) this.broadcast(); }
        else { this.ctx.mesh?.send({ f: Math.round(t * 100) / 100, n: r.n }); this.pending.set(this.ctx.me, [r.n, t]); addFinish(r, this.ctx.me, t); }
        const place = placeOf(r, this.ctx.me);
        eng.sound.win();
        this.fx?.confetti(this.me!.x, this.me!.y, this.me!.z, 90);
        const ord = place === 1 ? '1st' : place === 2 ? '2nd' : place === 3 ? '3rd' : place + 'th';
        this.banner('YOU MADE IT!', `${place ? ord + ' · ' : ''}${fmtTime(t)}`, 'sun');
        if (!this.best.t || t < this.best.t) this.best.t = Math.round(t * 10) / 10;
        this.best.s = Math.max(this.best.s, LENGTHS[this.len] + 1);
        this.saveBest();
        this.creditWin();
    }

    // ---------- every step ----------
    fixedUpdate(dt: number): void {
        const eng = this.engine, T = this.tower;
        if (!eng || this.gone || !T) return;
        const solo = !this.ctx.mesh, paused = solo && !eng.input.enabled;
        if (!paused) { this.clk += dt * 1000; if (!this.ctx.watching) this.playedMs += dt * 1000; }
        const now = this.now(), r = this.round, ph = phaseOf(r, now), t = (now - r.at) / 1000;
        if (this.isSim()) this.simStep(now);
        if (ph !== this.lastPhase) this.phaseChanged(ph);

        const focus = this.focusY(), fs = sectionAt(T.layout, focus);
        this.stepParts(t, fs);
        if (this.me && !paused) this.stepMe(dt, t, ph);
        this.stepRemotes(dt);
        if (this.ctx.watching) {
            const inp = eng.input;
            if (inp.pressed('tPrev')) this.cycle(-1);
            if (inp.pressed('tNext') || (inp.pressed('mouse0') && !this.followId)) this.cycle(1);
        }

        // countdown beeps
        if (ph === 'wait') {
            const c = Math.ceil((r.at - now) / 1000);
            if (c !== this.lastCount && c <= 5 && c >= 1) { this.lastCount = c; eng.sound.tone(520, 0.12, 'square', 0.05); }
        } else this.lastCount = -1;

        // telling the others where I am
        this.sendT += dt;
        if (this.ctx.mesh && this.me && this.sendT >= SEND) { this.sendT = 0; this.sendState(); }
        this.hudT += dt;
        if (this.hudT >= 0.1) { this.hudT = 0; this.syncHud(now); }
    }

    private phaseChanged(ph: Phase): void {
        const eng = this.engine!, prev = this.lastPhase;
        this.lastPhase = ph;
        if (ph === 'climb' && prev === 'wait') { this.banner('GO!', 'climb!', 'leaf'); eng.sound.tone(880, 0.4, 'square', 0.06); }
        if (ph === 'post') {
            if (this.bestDirty && !this.ctx.watching) this.saveBest();
            const w = this.round.fin[0];
            if (!w) this.banner('TIME\'S UP', 'nobody reached the top', 'berry');
            else if (w[0] === this.ctx.me) this.banner('YOU WIN!', `first to the top · ${fmtTime(w[1])}`, 'sun');
            else this.banner(`${this.ctx.nameOf(w[0]).toUpperCase()} WINS`, `first to the top · ${fmtTime(w[1])}`, 'grape');
        }
    }

    /** move the moving parts of the sections near the focus, on the shared clock */
    private stepParts(t: number, fs: number): void {
        const T = this.tower!;
        for (let i = Math.max(0, fs - 1); i <= Math.min(T.secs.length - 1, fs + 2); i++) {
            for (const d of T.secs[i]!.dyn) {
                d.po[0] = d.o[0]; d.po[1] = d.o[1]; d.po[2] = d.o[2];
                const p = d.part;
                // the same fraction of the (turned) slide as partOffset gives the section's own frame
                const k = p.move ? slideK(p.move, t) : 0;
                d.o[0] = d.d[0] * k; d.o[1] = d.d[1] * k; d.o[2] = d.d[2] * k;
                const bl = blinkOn(p.blink, t);
                d.on = bl.on;
                const s = d.solid, b = d.b;
                if (bl.on) { s.x0 = b[0] + d.o[0]; s.x1 = b[3] + d.o[0]; s.z0 = b[2] + d.o[2]; s.z1 = b[5] + d.o[2]; s.y0 = b[1] + d.o[1]; s.y1 = b[4] + d.o[1]; }
                else { s.y0 = s.y1 = -1e6; }
                d.mesh.position.set((b[0] + b[3]) / 2 + d.o[0], (b[1] + b[4]) / 2 + d.o[1], (b[2] + b[5]) / 2 + d.o[2]);
                d.mesh.visible = bl.on && !(bl.warn && Math.floor(t * 12) % 2 === 0);
            }
        }
    }

    private stepMe(dt: number, t: number, ph: Phase): void {
        const eng = this.engine!, T = this.tower!, me = this.me!, b = me.body, inp = eng.input;
        if (me.dead) {
            if (me.stepDead(dt, false) || me.deadT > DEAD_FOR) me.respawn();
            return;
        }
        me.beginStep();
        const frozen = ph === 'wait';
        // riding: a moving platform carries me; a turntable turns me with it
        if (this.ride && b.grounded) { const d = this.ride; b.x += d.o[0] - d.po[0]; b.y += d.o[1] - d.po[1]; b.z += d.o[2] - d.po[2]; }
        if (this.spinOn && b.grounded) {
            const tn = this.spinOn, a = tn.w * dt, c = Math.cos(a), s = Math.sin(a), x = b.x - tn.cx, z = b.z - tn.cz;
            b.x = tn.cx + x * c + z * s; b.z = tn.cz - x * s + z * c; me.yaw += a; this.rig.yaw += a;
        }
        const st = this.standing;
        if (st?.conv && b.grounded) { b.x += st.conv[0] * dt; b.z += st.conv[1] * dt; }
        const mv = frozen ? { x: 0, y: 0 } : inp.readMove(), w = this.rig.wish(mv.x, mv.y, this.tmp);
        const jump = !frozen && (inp.held('jump') || inp.pressed('jump'));
        // zones: wind pushes, low gravity floats
        const fs = sectionAt(T.layout, b.y);
        let grav = 1, hint = '';
        for (let i = Math.max(0, fs - 1); i <= Math.min(T.secs.length - 1, fs); i++) {
            for (const z of T.secs[i]!.zones) {
                if (b.x < z.b[0] || b.x > z.b[3] || b.y < z.b[1] || b.y > z.b[4] || b.z < z.b[2] || b.z > z.b[5]) continue;
                if (z.k === 'lowg') { grav = LOWG; hint = 'LOW GRAVITY'; }
                else { const g = gustAt(z.p, t); if (g > 0) { b.x += z.dir[0] * z.s * g * dt; b.z += z.dir[1] * z.s * g * dt; hint = 'WIND!'; } }
            }
        }
        // trusses: walk into one to climb it
        let climb = false;
        if (!frozen && Math.hypot(mv.x, mv.y) > 0.2 && !this.cheat.fly) {
            for (let i = Math.max(0, fs - 1); i <= Math.min(T.secs.length - 1, fs) && !climb; i++) {
                for (const tb of T.secs[i]!.trusses) {
                    if (b.x > tb[0] - RAD - 0.3 && b.x < tb[3] + RAD + 0.3 && b.z > tb[2] - RAD - 0.3 && b.z < tb[5] + RAD + 0.3 && b.y < tb[4] - 0.2 && b.y + HGT > tb[1]) { climb = true; break; }
                }
            }
        }
        this.climbing = climb;
        b.gravMul = grav;
        b.grip = b.grounded && st?.k === 'ice' ? ICE_GRIP : 1;
        b.fly = this.cheat.fly || climb;
        me.flying = this.cheat.fly;
        me.god = this.cheat.god;
        const up = this.cheat.fly ? (inp.held('jump') ? 1 : inp.held('sprint') ? -1 : 0) : climb ? 1 : 0;
        me.walk(dt, w.x, w.z, jump && !this.cheat.fly && !climb, this.cheat.fly ? WALK * 2 : WALK, up);
        if (climb) b.vy = Math.min(b.vy, CLIMB);
        me.faceMove(dt, w.x, w.z);
        me.netState = climb ? 'climb' : null;
        me.netSpeed = climb ? 9 : 0;
        if (hint === '' && st?.k === 'ice' && b.grounded) hint = 'ICE';
        if (hint === '' && climb) hint = 'CLIMBING';
        this.hint = hint;
        if (me.dead) return;

        // what I'm standing on now
        const touched = b.ev.touched, info = touched ? T.info.get(touched) ?? null : null;
        if (b.grounded) {
            this.standing = info;
            this.ride = null; this.spinOn = null;
            if (touched && info) {
                for (const d of T.secs[info.sec]?.dyn ?? []) if (d.solid === touched) { this.ride = d; break; }
                if (info.k === 'turn') this.spinOn = info.turn ?? null;
                if (info.k === 'bounce') { b.vy = info.v ?? 72; b.grounded = false; b.jumped = true; eng.sound.tone(300, 0.25, 'sine', 0.08, 900); this.standing = null; }
            }
        } else if (!this.ride || Math.abs(b.y - this.ride.solid.y1) > 0.2) { this.ride = null; this.spinOn = null; this.standing = null; }

        // spinning bars
        if (!this.cheat.god) for (let i = Math.max(0, fs - 1); i <= Math.min(T.secs.length - 1, fs); i++) {
            for (const sp of T.secs[i]!.spins) {
                if (b.y > sp.y1 || b.y + HGT < sp.y0) continue;
                for (let a = 0; a < sp.arms; a++) {
                    const ang = sp.ph + sp.w * t + a * 2 * Math.PI / sp.arms, ex = Math.cos(ang), ez = Math.sin(ang);
                    const px = b.x - sp.cx, pz = b.z - sp.cz, along = Math.max(0, Math.min(sp.r, px * ex + pz * ez));
                    if (Math.hypot(px - ex * along, pz - ez * along) < sp.th / 2 + RAD * 0.8) { me.die(); return; }
                }
            }
        }

        // progress, and the roof
        const sec = sectionAt(T.layout, b.y);
        if (b.grounded && sec > this.reached && sec < T.secs.length) {
            this.reached = sec;
            if (sec + 1 > this.best.s) { this.best.s = sec + 1; this.bestDirty = true; }
            if (ph === 'climb') this.banner(T.layout.sections[sec]!.def.name.toUpperCase(), `section ${sec + 1} of ${T.secs.length} · ${TIER_NAMES[T.layout.sections[sec]!.def.tier]}`, sec >= T.secs.length * 0.75 ? 'berry' : 'grape', true);
        }
        if (ph === 'climb' && this.finished !== this.round.n && b.grounded && b.y >= T.layout.top - 0.1 && !this.cheat.fly) this.finish();
    }
    private hint = '';

    /** the others, gliding toward where they last said they were */
    private stepRemotes(dt: number): void {
        const k = Math.min(1, dt * 12);
        for (const [id, r] of this.remotes) {
            r.seen += dt;
            if (r.seen > 15) { this.onPeerLeft(id); continue; }
            const b = r.ch.body;
            r.ch.beginStep();
            if (Math.abs(r.x - b.x) + Math.abs(r.y - b.y) + Math.abs(r.z - b.z) > 25) { b.x = r.x; b.y = r.y; b.z = r.z; r.ch.snap(); }
            else { b.x += (r.x - b.x) * k; b.y += (r.y - b.y) * k; b.z += (r.z - b.z) * k; }
            let dy = r.yaw - r.ch.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
            r.ch.yaw += dy * k;
        }
    }

    private sendState(): void {
        const me = this.me!, b = me.body;
        const anim = me.dead ? 5 : this.climbing ? 4 : !b.grounded ? (b.vy > 0 ? 2 : 3) : me.speed > 0.8 ? 1 : 0;
        this.ctx.mesh!.send(encodeState(this.seq = (this.seq + 1) & 0xffff, { x: b.x, y: b.y, z: b.z, yaw: me.yaw, anim, sp: me.speed, round: this.round.n }), { reliable: false });
    }

    // ---------- every frame ----------
    update(dt: number, alpha: number): void {
        const eng = this.engine, T = this.tower;
        if (!eng || this.gone || !T) return;
        const t = this.climbT();
        this.me?.animate(dt, eng.time, alpha);
        const focus = this.focusY(), fs = sectionAt(T.layout, focus);
        for (const r of this.remotes.values()) {
            const rs = sectionAt(T.layout, r.ch.body.y);
            r.ch.hidden = r.anim === 5 || Math.abs(rs - fs) > 2;
            if (!r.ch.hidden) r.ch.animate(dt, eng.time, alpha); else r.ch.render(alpha);
        }
        // only the sections round the focus are drawn
        T.secs.forEach((s, i) => { s.group.visible = i >= fs - 1 && i <= fs + 2; });
        T.summit.visible = fs >= T.secs.length - 2;
        for (let i = Math.max(0, fs - 1); i <= Math.min(T.secs.length - 1, fs + 2); i++) {
            const s = T.secs[i]!;
            for (const sp of s.spins) sp.g.rotation.y = -(sp.ph + sp.w * t);
            for (const tn of s.turns) tn.g.rotation.y = tn.w * t;
        }
        this.looks.animate(t);
        this.fx?.update(dt);
        // lightning now and then
        this.boltT -= dt;
        if (this.boltT <= 0) { this.boltT = 7 + this.rnd() * 10; this.flashT = 0.22; eng.sound.noise(1.4, 0.07, 90, 0.6, 0.15); }
        this.flashT = Math.max(0, this.flashT - dt);
        this.hemi.intensity = 1.25 + this.flashT * 5;

        // the camera: on me, on whoever I watch, or round the bottom
        const ch = this.me ?? (this.followId ? this.remotes.get(this.followId)?.ch : null) ?? null;
        this.rig.applyInput(eng.input);
        if (ch) {
            this.feet.copy(ch.av.root.position);
            if (ch.dead && ch.debrisFocus(this.v3)) this.feet.copy(this.v3);
            this.v3.copy(this.feet); this.v3.y += 4.6;
            this.rig.update(dt, this.camera, this.feet, this.v3, this.world);
        } else {
            const sp = T.spawn;
            this.feet.set(sp.x, 0, sp.z); this.v3.set(0, 6, 0);
            this.rig.update(dt, this.camera, this.feet, this.v3, this.world);
        }
        this.sun.position.set(this.feet.x + 25, this.feet.y + 60, this.feet.z + 15);
        this.sun.target.position.copy(this.feet);
        this.sky?.follow(this.camera);
    }

    /** the height that decides what's drawn: mine, or the one I watch */
    private focusY(): number {
        if (this.me) return this.me.body.y;
        const f = this.followId ? this.remotes.get(this.followId) : null;
        return f ? f.ch.body.y : 0;
    }

    /** watching: switch to the next or the previous climber */
    cycle(dir: number): void {
        const ids = [...this.remotes.keys()];
        if (!ids.length) { this.followId = null; return; }
        const i = this.followId ? ids.indexOf(this.followId) : -1;
        this.followId = ids[((i + dir) % ids.length + ids.length) % ids.length]!;
        this.rig.snap();
        this.engine?.sound.click();
    }

    // ---------- the HUD ----------
    private banner(text: string, sub: string, tone: 'sun' | 'berry' | 'grape' | 'leaf' | 'sky', quiet = false): void {
        towerHud.setState({ banner: { id: ++this.msgId, text, sub, tone } });
        if (!quiet) this.engine?.sound.pop();
    }

    private colorOf(id: string): string {
        const c = this.ctx.avatarOf(id).shirt?.color;
        return typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c : '#b388ff';
    }

    private syncHud(now: number): void {
        const T = this.tower!, r = this.round, ph = phaseOf(r, now), L = T.layout;
        const board: Climber[] = [];
        if (this.me) board.push({ id: this.ctx.me, name: this.ctx.nameOf(this.ctx.me), color: this.colorOf(this.ctx.me), h: progressOf(L, this.me.body.y), place: placeOf(r, this.ctx.me), me: true, follow: false });
        for (const [id, rm] of this.remotes) {
            if (rm.seen > 6) continue;
            board.push({ id, name: this.ctx.nameOf(id), color: rm.color, h: progressOf(L, rm.y), place: placeOf(r, id), me: false, follow: id === this.followId });
        }
        board.sort((a, b) => (a.place || 99) - (b.place || 99) || b.h - a.h);
        const fy = this.focusY(), sec = Math.min(L.sections.length, sectionAt(L, fy));
        const secDef = L.sections[Math.min(sec, L.sections.length - 1)]!.def;
        const left = ph === 'wait' ? r.dur : timeLeft(r, now);
        const results = ph === 'post' ? {
            title: r.fin.length ? `${r.fin[0]![0] === this.ctx.me ? 'YOU' : this.ctx.nameOf(r.fin[0]![0]).toUpperCase()} WON ROUND ${r.n}` : `ROUND ${r.n}: NOBODY MADE IT`,
            rows: r.fin.map(([id, tt], k) => ({ n: k + 1, name: this.ctx.nameOf(id), time: fmtTime(tt), me: id === this.ctx.me })),
            next: Math.max(0, Math.ceil((r.end + POST * 1000 - now) / 1000)),
        } : null;
        towerHud.setState({
            phase: ph, count: ph === 'wait' ? Math.max(0, Math.ceil((r.at - now) / 1000)) : 0,
            clock: fmtClock(left), low: ph === 'climb' && left < 30, round: r.n,
            section: sec + 1, sections: L.sections.length, secName: sec >= L.sections.length ? 'The Roof' : secDef.name, tier: sec >= L.sections.length ? 4 : secDef.tier,
            board, hint: this.hint, results,
            best: this.best.t ? `Best ${fmtTime(this.best.t)}` : '',
            follow: this.followId ? this.ctx.nameOf(this.followId) : '',
            touch: this.engine?.input.touch.visible ?? false,
        });
    }

    // ---------- the others ----------
    private onMessage(from: string, d: Json | Uint8Array): void {
        if (this.gone || from === this.ctx.me) return;
        if (d instanceof Uint8Array) { this.onState(from, d); return; }
        if (!d || typeof d !== 'object' || Array.isArray(d)) return;
        const m = d as Record<string, Json>;
        if (m.r !== undefined) {
            if (from !== this.ctx.simId()) return;
            const r = readRound(m.r);
            if (!r || r.n < this.round.n) return;
            this.setRound(r);
            return;
        }
        if (m.hi !== undefined) { if (this.isSim()) this.ctx.mesh?.send({ r: roundJson(this.round) }, { to: from }); return; }
        if (num(m.f) && num(m.n)) {
            // only players of this match, about this round; the sim counts it once it holds up
            if (!this.isPlayer(from) || m.n !== this.round.n) return;
            this.pending.set(from, [m.n, m.f]);
            this.recheckClaim(from);
        }
    }

    private onState(from: string, buf: Uint8Array): void {
        const got = decodeState(buf);
        if (!got || got.s.round !== (this.round.n & 0xffff) || !this.engine) return;
        let r = this.remotes.get(from);
        if (!r) {
            if (this.remotes.size >= MAX_REMOTES || !this.ctx.roster.some((e) => e.id === from) && this.ctx.watchers().includes(from)) return;
            const ch = new Character({ parent: this.scene, world: this.world, avatar: this.ctx.avatarOf(from), name: this.ctx.nameOf(from) });
            ch.place(got.s.x, got.s.y, got.s.z, got.s.yaw);
            r = { ch, x: got.s.x, y: got.s.y, z: got.s.z, yaw: got.s.yaw, anim: 0, sp: 0, seq: got.seq, seen: 0, color: this.colorOf(from) };
            this.remotes.set(from, r);
            if (this.ctx.watching && !this.followId) this.followId = from;
        } else if (r.seq >= 0 && !newer(got.seq, r.seq)) return;
        const s = got.s;
        r.seq = got.seq; r.seen = 0;
        r.x = s.x; r.y = s.y; r.z = s.z; r.yaw = s.yaw; r.anim = s.anim; r.sp = s.sp;
        const st = ANIMS[s.anim] ?? 'idle';
        r.ch.netState = (st === 'dead' ? 'idle' : st) as AnimState;
        r.ch.netSpeed = st === 'walk' ? Math.max(4, s.sp) : st === 'climb' ? 9 : 0;
        this.recheckClaim(from);
    }

    dispose(): void {
        if (this.gone) return;
        this.gone = true;
        const mins = Math.floor(this.playedMs / 60000);
        if (mins > 0) this.ctx.stats({ mins });
        if (this.bestDirty && !this.ctx.watching) this.saveBest();
        for (const off of this.offs) off();
        this.offs = [];
        if (this.engine) {
            const inp = this.engine.input;
            inp.touch.showBuiltIn('use', true);
            inp.touch.showBuiltIn('sprint', true);
            inp.arrowsTurnCamera = true;
        }
        for (const id of [...this.remotes.keys()]) this.onPeerLeft(id);
        this.me?.dispose(); this.me = null;
        if (this.tower) { disposeTower(this.tower); this.tower = null; }
        for (const o of this.outside) o.removeFromParent();
        this.fx?.dispose(); this.sky?.dispose();
        this.world.dispose(); this.lib.dispose();
        this.sun.shadow.map?.dispose();
        towerHud.setState(initialHud());
    }
}
