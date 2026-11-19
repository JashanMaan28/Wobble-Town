// CH 2: Wobble Brawl in a little studio: four CPU fighters (each one of the game's champions, with its element's
// colour) knocking each other off a floating stage with two ledges, first to 5 KOs. The old TV's own small match,
// ported as it was; the champions' names, icons and colours come from the brawl game's tiny info table.

import * as THREE from 'three';
import { animateAvatar, buildAvatar, disposeAvatar, randomAvatar, type AvatarMesh } from '../../engine/avatar';
import { clamp, pick } from '../../engine/math';
import { CHAMP_INFO, CHAMP_ORDER, EL_COL } from '../../games/brawl/info';
import { OH, OW, type ChannelEnv, type Kit, type TvChannel } from './channel';
import { panel, shout, star, text } from './paint';
import { TV_NAMES, shuffled } from './names';
import { Studio } from './studio';

const rand = (a: number, b: number) => a + Math.random() * (b - a);

interface Fighter {
    n: string; champ: string; icon: string; col: string; av: AvatarMesh;
    pos: THREE.Vector3; vel: THREE.Vector3; face: number; dmg: number; kos: number; ground: boolean; air: number;
    stun: number; atk: number; cd: number; hitDone: boolean; special: boolean; out: number; inv: number; phase: number; by: number; i: number;
}
interface Orb { on: boolean; p: THREE.Vector3; v: THREE.Vector3; t: number; by: Fighter | null; m: THREE.Mesh }
interface Fx { on: boolean; ko: boolean; t: number; m: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial> }

const PLATS = [{ x0: -20, x1: 20, top: 0 }, { x0: -17, x1: -7, top: 10.35 }, { x0: 7, x1: 17, top: 10.35 }];
const FIRST = 5;

export function make(env: ChannelEnv): TvChannel { return new BrawlChannel(env); }

class BrawlChannel implements TvChannel {
    private S: Studio;
    private F: Fighter[] = [];
    private orbs: Orb[] = [];
    private fx: Fx[] = [];
    private winT = 0;
    private win: Fighter | null = null;
    private shake = 0;
    private time = 0;
    private drawDt = 0;
    private camPos = new THREE.Vector3(0, 10, 60);
    private camLook = new THREE.Vector3(0, 4, 0);
    private want = new THREE.Vector3();
    private wantLook = new THREE.Vector3();

    constructor(private env: ChannelEnv) {
        const S = this.S = new Studio(env, '#2a1a4a', '#2a1a4a', 120, 320);
        const G = S.scene;
        const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) => { const b = new THREE.Mesh(S.geo(new THREE.BoxGeometry(w, h, d)), m); b.position.set(x, y, z); G.add(b); return b; };
        // the main stage and two floating ledges
        box(40, 1.2, 14, S.std('#e9dcc0'), 0, -0.6, 0); box(40.6, 0.4, 14.6, S.std('#b56cff', { emissive: '#5a1f99', emissiveIntensity: 0.5 }), 0, -1.35, 0);
        const rock = new THREE.Mesh(S.geo(new THREE.ConeGeometry(12, 26, 7)), S.std('#6e5a7a')); rock.rotation.x = Math.PI; rock.position.set(0, -14.5, 0); rock.scale.set(1.6, 1, 0.55); G.add(rock);
        const ledge = S.std('#d7c8ff'), ledgeGlow = S.std('#ff8ad8', { emissive: '#8a1f6e', emissiveIntensity: 0.5 });
        for (const sx of [-1, 1]) { box(10, 0.7, 8, ledge, sx * 12, 10, 0); box(10.4, 0.25, 8.4, ledgeGlow, sx * 12, 9.55, 0); }
        // pillars, banners, a crowd of floating orbs in the distance (one instanced mesh)
        const pillar = S.std('#3b2a55');
        for (const sx of [-1, 1]) { box(2, 18, 2, pillar, sx * 34, 2, -26); box(5, 8, 0.3, S.std(sx > 0 ? '#ff5a5a' : '#3b8cff', { emissive: sx > 0 ? '#5a0000' : '#002a66' }), sx * 34, 7, -24.8); }
        const crowd = new THREE.InstancedMesh(S.geo(new THREE.SphereGeometry(1, 10, 8)), S.std('#ffffff', { emissive: '#331144', emissiveIntensity: 0.6 }), 26);
        const mx = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3(), c = new THREE.Color();
        for (let i = 0; i < 26; i++) {
            const r = rand(1, 3.5);
            crowd.setMatrixAt(i, mx.compose(v.set(rand(-120, 120), rand(-10, 60), rand(-140, -60)), q, sc.set(r, r, r)));
            crowd.setColorAt(i, c.set(pick(['#b56cff', '#ff8ad8', '#6fd8ff', '#ffe24a'])));
        }
        G.add(crowd);
        // the fighters
        const champs = shuffled(CHAMP_ORDER).slice(0, 4), names = shuffled(TV_NAMES);
        const ringG = S.geo(new THREE.TorusGeometry(1.3, 0.12, 6, 24));
        this.F = champs.map((id, n) => {
            const C = CHAMP_INFO[id], col = EL_COL[C.el], av = buildAvatar(randomAvatar(names[n]));
            G.add(av.root);
            const ring = new THREE.Mesh(ringG, S.mat(new THREE.MeshBasicMaterial({ color: col }))); ring.rotation.x = Math.PI / 2; ring.position.y = 0.15; av.root.add(ring);
            return { n: names[n]!, champ: C.name, icon: C.icon, col, av, pos: new THREE.Vector3((n - 1.5) * 8, 2, rand(-1.5, 1.5)), vel: new THREE.Vector3(), face: n < 2 ? 1 : -1, dmg: 0, kos: 0, ground: false, air: 1, stun: 0, atk: 0, cd: rand(0.5, 1.5), hitDone: true, special: false, out: 0, inv: 0, phase: Math.random() * 6, by: -1, i: n };
        });
        // fireballs and hit flashes come from small pools
        const orbG = S.geo(new THREE.SphereGeometry(0.9, 12, 8));
        const orbM = this.F.map((f) => S.mat(new THREE.MeshBasicMaterial({ color: f.col })));
        for (let i = 0; i < 8; i++) { const m = new THREE.Mesh(orbG, orbM[0]!); m.visible = false; G.add(m); this.orbs.push({ on: false, p: new THREE.Vector3(), v: new THREE.Vector3(), t: 0, by: null, m }); }
        this.orbMats = orbM;
        const fxG = S.geo(new THREE.SphereGeometry(1, 12, 8));
        for (let i = 0; i < 12; i++) {
            const m = new THREE.Mesh(fxG, S.mat(new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })));
            m.visible = false; G.add(m); this.fx.push({ on: false, ko: false, t: 0, m });
        }
    }
    private orbMats: THREE.MeshBasicMaterial[] = [];

    get texture(): THREE.Texture { return this.S.texture; }

    private flash(ko: boolean, x: number, y: number, z: number, col: string): void {
        const X = this.fx.find((e) => !e.on);
        if (!X) return;
        X.on = true; X.ko = ko; X.t = 0; X.m.position.set(x, y, z); X.m.material.color.set(col); X.m.visible = true;
    }

    step(dt: number): void {
        let n = 0;
        for (let rem = Math.min(dt, 0.25); rem > 1e-4; rem -= 0.05) { this.sub(Math.min(0.05, rem)); n++; }
        this.env.tv.stats.steps += n;
        this.drawDt += dt;
    }

    private sub(dt: number): void {
        this.time += dt;
        if (this.winT > 0) {
            this.winT -= dt;
            if (this.winT <= 0) { for (const f of this.F) { f.kos = 0; f.dmg = 0; f.out = 0; f.pos.set((f.i - 1.5) * 8, 4, 0); f.vel.set(0, 0, 0); f.av.root.visible = true; } this.win = null; }
        }
        for (const f of this.F) {
            if (f.out > 0) { f.out -= dt; if (f.out <= 0) { f.pos.set(rand(-6, 6), 26, 0); f.vel.set(0, 0, 0); f.dmg = 0; f.inv = 1.5; f.av.root.visible = true; } continue; }
            f.inv -= dt; f.cd -= dt; f.stun -= dt;
            // pick someone to fight: the nearest one still in
            let T: Fighter | null = null, bd = 1e9;
            for (const o of this.F) { if (o === f || o.out > 0) continue; const d = Math.abs(o.pos.x - f.pos.x) + Math.abs(o.pos.y - f.pos.y) * 0.5; if (d < bd) { bd = d; T = o; } }
            let wish = 0, jump = false;
            const off = f.pos.x < -20 || f.pos.x > 20;
            if (f.stun > 0) wish = 0;
            else if (off || f.pos.y < -1) { wish = -Math.sign(f.pos.x); if (f.vel.y < 4 && f.air > 0) jump = true; }   // get back on the stage
            else if (T && this.winT <= 0) {
                const dx = T.pos.x - f.pos.x, dy = T.pos.y - f.pos.y;
                if (Math.abs(dx) > 3.0) wish = Math.sign(dx);
                if ((dy > 4 && f.ground) || (Math.random() < 0.006 && f.ground)) jump = true;
                if (Math.abs(dx) < 3.6 && Math.abs(dy) < 3.2 && f.cd <= 0) { f.atk = 0.3; f.cd = rand(0.45, 0.85); f.hitDone = false; f.special = false; f.face = Math.sign(dx) || f.face; }
                else if (Math.abs(dx) < 22 && Math.abs(dy) < 4 && f.cd <= 0 && Math.random() < 0.012) {
                    f.atk = 0.35; f.cd = rand(1.2, 2); f.special = true; f.face = Math.sign(dx) || f.face;
                    const O = this.orbs.find((o) => !o.on);
                    if (O) { O.on = true; O.t = 0; O.by = f; O.p.set(f.pos.x + f.face * 1.5, f.pos.y + 3, f.pos.z); O.v.set(f.face * 34, 0, 0); O.m.material = this.orbMats[f.i]!; O.m.visible = true; }
                }
            }
            if (wish) f.face = wish;
            const sp = f.atk > 0 ? 6 : 16;
            f.vel.x += (wish * sp - f.vel.x) * Math.min(1, dt * (f.ground ? 10 : 2.5)) * (f.stun > 0 ? 0.1 : 1);
            if (jump && (f.ground || f.air > 0)) { if (!f.ground) f.air--; f.vel.y = 25; f.ground = false; }
            f.vel.y -= 62 * dt;
            const py = f.pos.y; f.pos.addScaledVector(f.vel, dt); f.pos.z += (0 - f.pos.z) * dt * 0.5;
            f.ground = false;
            for (const P of PLATS) if (f.pos.x > P.x0 && f.pos.x < P.x1 && f.vel.y <= 0 && py >= P.top - 0.05 && f.pos.y <= P.top) { f.pos.y = P.top; f.vel.y = 0; f.ground = true; f.air = 1; }
            if (f.pos.y < 0 && f.pos.y > -1.5 && py >= 0 && f.pos.x > -20 && f.pos.x < 20) { f.pos.y = 0; f.vel.y = 0; f.ground = true; f.air = 1; }
            // the swing lands halfway through
            if (f.atk > 0) {
                f.atk -= dt;
                if (!f.hitDone && !f.special && f.atk < 0.17) {
                    f.hitDone = true;
                    for (const o of this.F) {
                        if (o === f || o.out > 0 || o.inv > 0) continue;
                        const dx = o.pos.x - f.pos.x; if (Math.sign(dx) !== f.face && Math.abs(dx) > 0.6) continue;
                        if (Math.abs(dx) < 4 && Math.abs(o.pos.y - f.pos.y) < 3.5) this.hit(f, o, rand(5, 10), 1);
                    }
                }
            }
            // knocked out
            if (f.pos.y < -34 || Math.abs(f.pos.x) > 75 || f.pos.y > 95) {
                f.out = 2.4; f.av.root.visible = false;
                const by = f.by >= 0 ? this.F[f.by]! : null; if (by && by !== f) by.kos++;
                this.flash(true, clamp(f.pos.x, -48, 48), clamp(f.pos.y, -20, 50), 0, f.col); this.shake = 1;
                if (by && by.kos >= FIRST && this.winT <= 0) { this.win = by; this.winT = 5; }
                f.by = -1;
            }
        }
        // fireballs
        for (const O of this.orbs) {
            if (!O.on) continue;
            O.t += dt; O.p.addScaledVector(O.v, dt); O.m.position.copy(O.p);
            let hit = false;
            for (const o of this.F) if (o !== O.by && o.out <= 0 && o.inv <= 0 && Math.abs(o.pos.x - O.p.x) < 1.6 && O.p.y > o.pos.y && O.p.y < o.pos.y + 5.3) { this.hit(O.by!, o, 8, 1.25); hit = true; break; }
            if (hit || O.t > 1.6) { O.on = false; O.m.visible = false; }
        }
        this.shake = Math.max(0, this.shake - dt * 2.5);
    }

    private hit(a: Fighter, t: Fighter, dmg: number, mul: number): void {
        t.dmg += dmg; t.by = a.i;
        const dir = Math.sign(t.pos.x - a.pos.x) || a.face, kb = (9 + t.dmg * 0.24) * mul;
        t.vel.set(dir * kb, kb * 0.62 + 6, 0); t.ground = false; t.stun = 0.18 + t.dmg * 0.004;
        this.flash(false, t.pos.x, t.pos.y + 3, t.pos.z, a.col); this.shake = Math.max(this.shake, 0.25 + t.dmg * 0.003);
    }

    draw(): void {
        const dt = Math.min(0.25, this.drawDt); this.drawDt = 0;
        const T = this.time;
        for (const f of this.F) {
            if (f.out > 0) continue;
            const sp = Math.abs(f.vel.x); f.phase += sp * dt * 0.62;
            animateAvatar(f.av, !f.ground ? (f.vel.y > 0 ? 'jump' : 'fall') : sp > 1 ? 'walk' : 'idle', dt, f.phase, sp, T);
            f.av.root.position.copy(f.pos); f.av.root.rotation.y = f.face > 0 ? Math.PI / 2 : -Math.PI / 2;
            if (f.atk > 0) { const k = 1 - f.atk / 0.3; f.av.armR.rotation.x = -1.4 - Math.sin(k * Math.PI) * 1.4; if (f.special) f.av.armL.rotation.x = -1.6; }
            f.av.root.visible = !(f.inv > 0 && Math.floor(T * 12) % 2);
        }
        for (const X of this.fx) {
            if (!X.on) continue;
            X.t += dt;
            const life = X.ko ? 0.8 : 0.25, k = X.t / life;
            X.m.scale.setScalar((X.ko ? 14 : 2.6) * (0.3 + k)); X.m.material.opacity = Math.max(0, 1 - k);
            if (k >= 1) { X.on = false; X.m.visible = false; }
        }
        // the camera frames everyone still on the stage
        let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, any = false;
        for (const f of this.F) { if (f.out > 0) continue; any = true; x0 = Math.min(x0, f.pos.x); x1 = Math.max(x1, f.pos.x); y0 = Math.min(y0, f.pos.y); y1 = Math.max(y1, f.pos.y); }
        if (any) { x0 -= 6; x1 += 6; y1 += 6; } else { x0 = -14; x1 = 14; y0 = 0; y1 = 10; }
        const cx = clamp((x0 + x1) / 2, -30, 30), cy = clamp((y0 + y1) / 2, -6, 30), span = Math.max(x1 - x0, (y1 - y0) * 1.8, 20);
        this.want.set(cx * 0.9, cy + 4 + span * 0.1, Math.min(80, span * 0.82 + 5));
        this.wantLook.set(cx, cy + 2, 0);
        const k = 1 - Math.pow(0.15, dt);
        this.camPos.lerp(this.want, k); this.camLook.lerp(this.wantLook, k);
        const s = this.shake * this.shake, cam = this.S.cam;
        cam.position.copy(this.camPos); cam.position.x += (Math.random() - 0.5) * s; cam.position.y += (Math.random() - 0.5) * s;
        cam.lookAt(this.camLook);
        this.S.render(this.env.renderer);
    }

    resize(w: number, h: number, samples: number): void { this.S.resize(w, h, samples); }

    /** the fighters' cards along the bottom: damage, champion, KOs */
    overlay(g: CanvasRenderingContext2D, k: Kit): void {
        const cw = 232, W = OW, H = OH;
        for (const f of this.F) {
            const x = 24 + f.i * (cw + 14), y = H - 100;
            panel(g, k, x, y, cw, 78, k.plate, 18);
            g.fillStyle = f.col; g.beginPath(); g.roundRect(x + 10, y + 12, 10, 54, 5); g.fill(); g.lineWidth = 3; g.strokeStyle = k.ink; g.stroke();
            text(g, k, f.n.slice(0, 12), x + 30, y + 25, 21, k.white);
            const cw2 = text(g, k, f.champ, x + 30, y + 54, 15, k.onPlate2, 'left', 600, false);
            for (let s = 0; s < Math.min(f.kos, FIRST); s++) star(g, k, x + 42 + cw2 + s * 18, y + 54, 7, k.sun);
            const d = Math.round(f.dmg);
            text(g, k, f.out > 0 ? 'KO' : d + '%', x + cw - 14, y + 40, 34, f.out > 0 ? k.onPlate2 : d < 40 ? k.white : d < 80 ? k.sun : d < 120 ? k.tang : k.red, 'right');
        }
        if (this.win) shout(g, k, `${this.win.n.toUpperCase()} WINS!`, W / 2, H / 2 - 30, 66, this.win.col);
        else { panel(g, k, 24, 86, 200, 40, k.plate); star(g, k, 50, 106, 10, k.sun); text(g, k, `FIRST TO ${FIRST} KOS`, 66, 107, 19, k.white); }
    }

    dispose(): void {
        for (const f of this.F) disposeAvatar(f.av);
        this.F.length = 0;
        this.S.dispose();
    }
}
