// The viewmodel: your arms and gun, drawn on top of the world in a scene of their own (so the gun never goes into
// walls), with the old game's models, bob, sway, kick, reload dip, switch drop and muzzle flash. The engine has no
// overlay pass, so the match draws it from the world scene's onAfterRender (see scene.ts).

import * as THREE from 'three';
import { roundedBox } from '../../engine/avatar/build';
import type { AvatarConfig } from '../../engine/avatar';
import { clamp, lerp } from '../../engine/math';
import type { Fighter } from './model';
import { curWid, reloadMul, RUN } from './rules';
import { WEAPONS } from './weapons';

const V = THREE.Vector3;

interface GunUser { hip: THREE.Vector3; ads: THREE.Vector3; muzzle: THREE.Object3D; flash: THREE.Mesh }

export class ViewModel {
    readonly scene = new THREE.Scene();
    readonly cam = new THREE.PerspectiveCamera(72, 1, 0.01, 30);
    private root = new THREE.Group();
    private flashL = new THREE.PointLight('#ffd27a', 0, 4);
    private guns: Record<string, THREE.Group> = {};
    private t = 0; private bobT = 0;
    swayX = 0; swayY = 0; kick = 0; flash = 0; land = 0;
    private built = '';

    constructor() {
        this.scene.add(new THREE.HemisphereLight('#ffffff', '#6a5a4a', 1.25));
        const sun = new THREE.DirectionalLight('#fff1d8', 1.9); sun.position.set(-1.5, 3, 2); this.scene.add(sun);
        this.scene.add(this.root); this.scene.add(this.flashL);
    }

    /** the gun went off: kick and flash */
    shot(wid: string): void { const w = WEAPONS[wid]; if (!w || w.melee) return; this.kick = Math.min(1.4, (w.kick || 1) * 0.5); this.flash = 0.05; }

    build(cfg: AvatarConfig): void {
        const key = JSON.stringify([cfg.skin, cfg.shirt]);
        if (this.built === key) return;
        this.built = key;
        this.clear();
        const dark = new THREE.MeshStandardMaterial({ color: '#33363d', roughness: 0.5, metalness: 0.35 });
        const mid = new THREE.MeshStandardMaterial({ color: '#61666f', roughness: 0.5, metalness: 0.3 });
        const wood = new THREE.MeshStandardMaterial({ color: '#7a5232', roughness: 0.7 });
        const sleeve = new THREE.MeshStandardMaterial({ color: cfg.shirt.style === 'tank' ? cfg.skin : cfg.shirt.color, roughness: 0.65 });
        const skin = new THREE.MeshStandardMaterial({ color: cfg.skin, roughness: 0.6 });
        const paint = (c: string) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.45, metalness: 0.2 });
        type M = THREE.Material;
        const box = (parent: THREE.Object3D, w: number, h: number, d: number, m: M, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
            const o = new THREE.Mesh(roundedBox(w, h, d, Math.min(w, h, d) * 0.2, 2), m);
            o.position.set(x, y, z); o.rotation.set(rx, ry, rz); parent.add(o); return o;
        };
        const cyl = (parent: THREE.Object3D, r: number, len: number, m: M, x: number, y: number, z: number) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 12), m); o.rotation.x = Math.PI / 2; o.position.set(x, y, z); parent.add(o); return o; };
        const arm = (g: THREE.Object3D, x: number, y: number, z: number, left: boolean) => {
            const hand = new V(x, y, z), sh = hand.clone().add(left ? new V(-0.5, -0.62, 0.42) : new V(0.38, -0.66, 0.4));
            const len = hand.distanceTo(sh) + 0.5, m0 = hand.clone().lerp(sh, 0.5).add(sh.clone().sub(hand).normalize().multiplyScalar(0.25));
            const m = new THREE.Mesh(roundedBox(0.34, 0.34, len, 0.07, 2), sleeve); m.position.copy(m0); g.add(m); m.lookAt(sh); m.updateMatrix();
            box(g, 0.3, 0.3, 0.32, skin, x, y, z + 0.02);
        };
        const make = (id: string, hip: [number, number, number], adsP: [number, number, number], build: (g: THREE.Group, mz: THREE.Object3D, ac: M) => void) => {
            const g = new THREE.Group(), mz = new THREE.Object3D();
            build(g, mz, paint(WEAPONS[id]!.color));
            const fl = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5), new THREE.MeshBasicMaterial({ color: '#ffd27a', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
            mz.add(fl); if (!mz.parent) g.add(mz);
            const u: GunUser = { hip: new V(...hip), ads: new V(...adsP), muzzle: mz, flash: fl };
            g.userData = u as unknown as Record<string, unknown>;
            g.visible = false; this.root.add(g); this.guns[id] = g;
        };
        const sil = (id: string) => !!WEAPONS[id]!.silent;
        const pistol = (id: string, big = false, stub = false) => make(id, [0.3, -0.29, -0.62], [0, -0.15, -0.5], (g, mz, ac) => {
            const L = big ? 0.62 : 0.5;
            box(g, 0.13, 0.15, L, dark, 0, 0.06, -0.2 - (L - 0.5) / 2); box(g, 0.12, 0.08, 0.4, mid, 0, -0.03, -0.17);
            box(g, 0.11, 0.27, 0.14, ac, 0, -0.17, 0.01, 0.3); box(g, 0.136, 0.03, 0.3, ac, 0, 0.14, -0.2);
            if (stub) { cyl(g, 0.045, 0.3, mid, -0.04, 0.06, -0.55); cyl(g, 0.045, 0.3, mid, 0.04, 0.06, -0.55); }
            if (big) cyl(g, 0.05, 0.36, mid, 0, 0.06, -0.64);
            if (sil(id)) cyl(g, 0.05, 0.3, dark, 0, 0.06, -0.6);
            box(g, 0.03, 0.04, 0.04, mid, 0, 0.16, -0.42); box(g, 0.06, 0.04, 0.03, mid, 0, 0.155, -0.02);
            mz.position.set(0, 0.06, big || sil(id) || stub ? -0.78 : -0.48); arm(g, 0, -0.18, 0.02, false); arm(g, -0.07, -0.2, 0.06, true);
        });
        pistol('pip'); pistol('stub', false, true); pistol('buzz'); pistol('hush'); pistol('magnum', true);
        const smg = (id: string) => make(id, [0.3, -0.3, -0.6], [0, -0.19, -0.48], (g, mz, ac) => {
            box(g, 0.14, 0.19, 0.6, dark, 0, 0, -0.22); box(g, 0.07, 0.07, 0.3, mid, 0, 0.03, -0.66); box(g, 0.1, 0.32, 0.12, ac, 0, -0.22, -0.32, -0.15);
            box(g, 0.1, 0.22, 0.12, dark, 0, -0.16, -0.01, 0.3); box(g, 0.06, 0.12, 0.3, mid, 0, -0.02, 0.22); box(g, 0.146, 0.03, 0.34, ac, 0, 0.1, -0.24);
            if (sil(id)) cyl(g, 0.055, 0.34, dark, 0, 0.03, -0.9);
            mz.position.set(0, 0.03, sil(id) ? -1.08 : -0.82); arm(g, 0, -0.16, 0, false); arm(g, 0, -0.12, -0.5, true);
        });
        smg('wasp'); smg('viper');
        const shotty = (id: string, drum = false) => make(id, [0.3, -0.31, -0.6], [0, -0.17, -0.46], (g, mz, ac) => {
            box(g, 0.18, 0.2, 0.62, dark, 0, 0, -0.2); cyl(g, 0.055, 0.66, mid, 0, 0.07, -0.74);
            box(g, 0.17, 0.12, 0.3, drum ? ac : wood, 0, -0.06, -0.72); box(g, 0.14, 0.18, 0.36, drum ? dark : wood, 0, -0.03, 0.28); box(g, 0.11, 0.22, 0.12, dark, 0, -0.15, 0.0, 0.3);
            if (drum) cyl(g, 0.16, 0.14, ac, 0, -0.17, -0.28); else box(g, 0.19, 0.03, 0.46, ac, 0, 0.11, -0.24);
            mz.position.set(0, 0.07, -1.08); arm(g, 0, -0.16, 0.0, false); arm(g, 0, -0.1, -0.72, true);
        });
        shotty('mule'); shotty('hound', true);
        const rifle = (id: string, len: number, si = false) => make(id, [0.3, -0.3, -0.6], [0, -0.2, -0.5], (g, mz, ac) => {
            box(g, 0.14, 0.2, 0.82, dark, 0, 0, -0.3); box(g, 0.08, 0.08, len, mid, 0, 0.03, -0.69 - len / 2); box(g, 0.12, 0.18, 0.38, dark, 0, -0.03, 0.29);
            box(g, 0.1, 0.3, 0.14, ac, 0, -0.22, -0.3, -0.2); box(g, 0.1, 0.22, 0.12, dark, 0, -0.16, -0.01, 0.3); box(g, 0.05, 0.09, 0.26, mid, 0, 0.145, -0.25);
            box(g, 0.146, 0.04, 0.5, ac, 0, 0.06, -0.32); box(g, 0.12, 0.12, 0.22, mid, 0, 0.02, -0.75);
            if (si) cyl(g, 0.06, 0.42, dark, 0, 0.03, -0.69 - len - 0.2);
            mz.position.set(0, 0.03, -0.69 - len - (si ? 0.42 : 0)); arm(g, 0, -0.16, 0, false); arm(g, 0, -0.1, -0.62, true);
        });
        rifle('verdict', 0.34); rifle('sentry', 0.56); rifle('halo', 0.36, true); rifle('reaper', 0.46);
        const sniper = (id: string, big = false) => make(id, [0.3, -0.3, -0.6], [0, -0.2, -0.42], (g, mz, ac) => {
            box(g, 0.13, 0.18, 0.92, dark, 0, 0, -0.3); box(g, 0.07, 0.07, big ? 1.1 : 0.9, mid, 0, 0.02, big ? -1.26 : -1.15); box(g, 0.12, 0.2, 0.42, ac, 0, -0.04, 0.32);
            cyl(g, big ? 0.075 : 0.06, 0.5, dark, 0, 0.17, -0.3); cyl(g, 0.05, 0.02, ac, 0, 0.17, -0.56); box(g, 0.04, 0.07, 0.06, mid, 0, 0.1, -0.3);
            box(g, 0.1, 0.22, 0.12, dark, 0, -0.15, -0.02, 0.3); box(g, 0.09, 0.2, 0.12, mid, 0, -0.18, -0.36, -0.2);
            mz.position.set(0, 0.02, big ? -1.82 : -1.6); arm(g, 0, -0.15, 0, false); arm(g, 0, -0.1, -0.72, true);
        });
        sniper('pike'); sniper('longshot', true);
        make('brute', [0.32, -0.34, -0.62], [0.05, -0.26, -0.56], (g, mz, ac) => {
            box(g, 0.24, 0.26, 0.9, dark, 0, 0, -0.3); for (const [x, y] of [[-0.05, 0.08], [0.05, 0.08], [0, -0.01]] as const) cyl(g, 0.035, 0.6, mid, x, y, -1.0);
            box(g, 0.22, 0.26, 0.3, ac, 0, -0.22, -0.3); box(g, 0.12, 0.24, 0.13, dark, 0, -0.18, 0.05, 0.3); box(g, 0.05, 0.12, 0.4, mid, 0, 0.17, -0.3);
            mz.position.set(0, 0.04, -1.32); arm(g, 0, -0.16, 0.04, false); arm(g, 0, -0.12, -0.66, true);
        });
        make('knife', [0.34, -0.36, -0.62], [0.34, -0.36, -0.62], (g, mz) => {
            const hilt = new THREE.Group(); hilt.rotation.set(-0.95, 0.15, 0.55); g.add(hilt);
            const h = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.32, 10), dark); h.position.y = -0.05; hilt.add(h);
            box(hilt, 0.2, 0.05, 0.09, mid, 0, 0.12, 0);
            const bl = new THREE.MeshStandardMaterial({ color: '#d9e4ee', roughness: 0.2, metalness: 0.9 });
            box(hilt, 0.04, 0.55, 0.12, bl, 0, 0.42, 0); box(hilt, 0.03, 0.12, 0.08, bl, 0, 0.74, -0.02);
            mz.position.set(0, 0.6, 0); hilt.add(mz);
            arm(g, 0, -0.17, 0.03, false);
        });
    }

    /** every frame: `f` is who you see the gun of (you, or who a watcher follows); `hide` when there's nothing to hold */
    update(dt: number, f: Fighter | null, aspect: number, hide: boolean): void {
        this.cam.aspect = aspect; this.cam.updateProjectionMatrix();
        this.t += dt;
        this.swayX = lerp(this.swayX, 0, Math.min(1, dt * 9)); this.swayY = lerp(this.swayY, 0, Math.min(1, dt * 9));
        this.kick = lerp(this.kick, 0, Math.min(1, dt * 16));
        this.land = lerp(this.land, 0, Math.min(1, dt * 8));
        this.flash -= dt;
        const wid = f ? curWid(f) : '', w = WEAPONS[wid];
        const ws = f?.ws, sp = f ? Math.hypot(f.vel.x, f.vel.z) : 0, moving = !!f && f.body.grounded && sp > 1.5;
        if (moving) this.bobT += dt * sp * 0.5;
        for (const id in this.guns) {
            const g = this.guns[id]!;
            g.visible = !!f && !!ws && !!w && id === wid && !f.dead && !hide && !(w.scope && ws.ads > 0.82) && !ws.useT;
            if (!g.visible || !f || !ws || !w) continue;
            const u = g.userData as unknown as GunUser, k = 1 - ws.ads * 0.85, runK = clamp(sp / RUN, 0, 1);
            const bx = moving ? Math.sin(this.bobT) * 0.016 * k * runK : Math.sin(this.t * 1.4) * 0.003;
            const by = moving ? -Math.abs(Math.cos(this.bobT)) * 0.016 * k * runK : Math.sin(this.t * 2) * 0.003;
            const dip = ws.reloadT > 0 ? Math.sin((1 - ws.reloadT / (w.reload * reloadMul(f.buffT > 0))) * Math.PI) : 0;
            const drop = ws.switchT / 0.5;
            const swing = ws.swingT > 0 ? Math.sin((1 - ws.swingT / 0.32) * Math.PI) : 0;
            g.position.set(lerp(u.hip.x, u.ads.x, ws.ads) + bx + this.swayX - swing * 0.3,
                lerp(u.hip.y, u.ads.y, ws.ads) + by + this.swayY - dip * 0.16 - drop * 0.5 - this.land * 0.06 + swing * 0.1,
                lerp(u.hip.z, u.ads.z, ws.ads) + this.kick * 0.07);
            g.rotation.set(this.kick * 0.18 - dip * 0.75 + swing * -1.0, this.swayX * 2 + swing * 0.7, dip * 0.45 + swing * 1.1);
            const fm = u.flash.material as THREE.MeshBasicMaterial;
            fm.opacity = this.flash > 0 && !w.silent ? 0.95 : 0; u.flash.scale.setScalar(0.5 + Math.random() * 0.5); u.flash.rotation.z = Math.random() * 3;
        }
        this.flashL.intensity = this.flash > 0 && w && !w.silent ? 5 : 0;
        const g = this.guns[wid];
        if (this.flash > 0 && g) (g.userData as unknown as GunUser).muzzle.getWorldPosition(this.flashL.position);
    }

    /** where tracers start in the world: the muzzle, mapped from viewmodel space through the world camera */
    muzzleWorld(f: Fighter, camera: THREE.Camera): THREE.Vector3 {
        const g = this.guns[curWid(f)]; if (!g) return camera.position.clone();
        this.root.updateMatrixWorld(true);
        const p = new V(); (g.userData as unknown as GunUser).muzzle.getWorldPosition(p);
        camera.updateMatrixWorld();
        return camera.localToWorld(p.multiplyScalar(1.2));
    }

    get visible(): boolean { return Object.values(this.guns).some((g) => g.visible); }

    private clear(): void {
        this.root.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry) m.geometry.dispose(); if (m.material) (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => x.dispose()); });
        this.root.clear(); this.guns = {};
    }

    dispose(): void { this.clear(); this.flashL.dispose(); this.built = ''; }
}
