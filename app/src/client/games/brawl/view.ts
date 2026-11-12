// How a fighter looks: their avatar with glowing fists in their element's colour, a ring under their feet in their
// player colour, a cartoon outline (red = enemy, blue = teammate), the shield while blocking, a block of ice when
// frozen, an aura for stone skin and fade, and the poses of every move.

import * as THREE from 'three';
import { animateAvatar, buildAvatar, disposeAvatar, type AvatarConfig, type AvatarMesh } from '../../engine/avatar';
import { angLerp, ease, lerp } from '../../engine/math';
import { brawlGeo } from './fx';
import type { Fighter } from './model';

const hdr = (hex: string, k: number): THREE.Color => new THREE.Color(hex).multiplyScalar(k);
const addMat = (col: THREE.Color, op = 1): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: op, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });

export class FighterView {
    readonly av: AvatarMesh;
    private fistM: THREE.MeshBasicMaterial;
    private ringM: THREE.MeshBasicMaterial;
    private auraM: THREE.MeshBasicMaterial;
    private aura: THREE.Mesh;
    private shieldM: THREE.MeshBasicMaterial;
    private shield: THREE.Mesh;
    private iceM: THREE.MeshStandardMaterial;
    private ice: THREE.Mesh;
    private olM: THREE.MeshBasicMaterial | null;
    /** this fighter's own copies of its avatar's materials (avatar materials are shared by look, so fading them would fade others) */
    private mats: THREE.Material[] = [];
    private matT: boolean[] = [];
    private faded = false;
    private walkPh = 0;

    constructor(readonly f: Fighter, cfg: AvatarConfig, outline: string | null, parent: THREE.Object3D) {
        const g = brawlGeo();
        const av = this.av = buildAvatar(cfg);
        parent.add(av.root);
        const own = new Map<THREE.Material, THREE.Material>();
        const mine = (m: THREE.Material) => { let c = own.get(m); if (!c) { c = m.clone(); own.set(m, c); this.mats.push(c); this.matT.push(c.transparent); } return c; };
        for (const p of av.parts) p.material = Array.isArray(p.material) ? p.material.map(mine) : mine(p.material);
        this.fistM = new THREE.MeshBasicMaterial({ color: hdr(f.el, 2.4) });
        for (const arm of [av.armL, av.armR]) { const s = new THREE.Mesh(g.fist, this.fistM); s.position.y = -2.1; arm.add(s); }
        this.ringM = addMat(hdr(f.color, 1.8), 0.9);
        const ring = new THREE.Mesh(g.ring, this.ringM); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.15; av.root.add(ring);
        this.auraM = addMat(hdr(f.el, 0.6), 0.25);
        this.aura = new THREE.Mesh(g.sph, this.auraM); this.aura.scale.set(2.6, 3.5, 2.6); this.aura.position.y = 2.8; this.aura.visible = false; av.root.add(this.aura);
        this.shieldM = addMat(hdr('#7fd4ff', 1.6), 0.4);
        this.shield = new THREE.Mesh(g.disc, this.shieldM); this.shield.position.set(0, 3, 1.7); this.shield.scale.setScalar(2.5); this.shield.visible = false; av.root.add(this.shield);
        this.iceM = new THREE.MeshStandardMaterial({ color: '#c8f2ff', transparent: true, opacity: 0.55, roughness: 0.08, metalness: 0.1, emissive: '#3fb8ff', emissiveIntensity: 0.5 });
        this.ice = new THREE.Mesh(g.box, this.iceM); this.ice.scale.set(3.8, 6.4, 3.8); this.ice.position.y = 3; this.ice.visible = false; av.root.add(this.ice);
        this.olM = outline ? this.outline(outline) : null;
        av.root.position.copy(f.pos); av.root.rotation.y = f.yaw;
    }

    /** cartoon outline: a slightly bigger back-faced copy of every body part */
    private outline(col: string): THREE.MeshBasicMaterial {
        const m = new THREE.MeshBasicMaterial({ color: hdr(col, 1.4), side: THREE.BackSide }), sz = new THREE.Vector3(), c = new THREE.Vector3(), T = 0.17;
        for (const p of this.av.parts) {
            const ms = Array.isArray(p.material) ? p.material : [p.material];
            if (!p.geometry || ms.some((x) => x.transparent)) continue;
            const geo = p.geometry; if (!geo.boundingBox) geo.computeBoundingBox(); geo.boundingBox!.getSize(sz); geo.boundingBox!.getCenter(c);
            const o = new THREE.Mesh(geo, m), k = (v: number, s: number) => 1 + 2 * T / Math.max(0.05, v * Math.abs(s));
            o.scale.set(k(sz.x, p.scale.x), k(sz.y, p.scale.y), k(sz.z, p.scale.z));
            o.position.set(c.x * (1 - o.scale.x), c.y * (1 - o.scale.y), c.z * (1 - o.scale.z));
            p.add(o);
        }
        return m;
    }

    /** the outline colour (watchers of a free for all see everyone in their own colour) */
    setOutline(col: string): void { this.olM?.color.copy(hdr(col, 1.4)); }

    private setFade(on: boolean): void {
        this.faded = on;
        this.mats.forEach((m, i) => { m.transparent = on || this.matT[i]; m.opacity = on ? 0.22 : 1; m.needsUpdate = true; });
        if (this.olM) this.olM.visible = !on;
    }

    /** every drawn frame: `time` = a running clock, `fight` = the fight is on, `alpha` = how far between the last two steps */
    draw(dt: number, time: number, fight: boolean, alpha: number): void {
        const f = this.f, av = this.av;
        if (f.dead) { av.root.visible = false; return; }
        av.root.position.lerpVectors(f.prev, f.pos, alpha);
        av.root.rotation.y = angLerp(f.prevYaw, f.yaw, alpha);
        av.root.visible = !(f.inv > 0.2 && fight && Math.floor(time * 16) % 2 === 0 && f.dashT <= 0);
        if (f.fadeT > 0 !== this.faded) this.setFade(f.fadeT > 0);
        this.ice.visible = f.freezeT > 0;
        this.shield.visible = f.block; this.shieldM.opacity = 0.15 + 0.4 * Math.max(0, f.en) / 100;
        this.aura.visible = f.armorT > 0 || f.fadeT > 0;
        if (f.armorT > 0) this.auraM.color.copy(hdr('#d9a066', 0.7)); else if (f.fadeT > 0) this.auraM.color.copy(hdr('#b56cff', 0.8));
        this.fistM.color.copy(hdr(f.el, 2 + Math.sin(time * 6) * 0.5 + (f.act ? 1.5 : 0)));
        if (f.freezeT > 0) return;
        const hs = Math.hypot(f.vel.x, f.vel.z);
        let st = 'idle'; if (!f.ground) st = f.vel.y > 0 ? 'jump' : 'fall'; else if (hs > 2) st = 'walk';
        this.walkPh += dt * hs * (f.sprinting ? 0.48 : 0.55);
        animateAvatar(av, st, dt, this.walkPh, hs * 0.75, time);
        const a = f.act ? f.act.anim : (f.block ? 'block' : f.stun > 0 ? 'hurt' : null), k = ease(0.5, dt);
        const R = (o: THREE.Object3D, ax: 'x' | 'y' | 'z', v: number) => { o.rotation[ax] = lerp(o.rotation[ax], v, k); };
        switch (a) {
            case 'cast': R(av.armL, 'x', -1.55); R(av.armR, 'x', -1.55); R(av.armL, 'z', -0.15); R(av.armR, 'z', 0.15); break;
            case 'punchR': R(av.armR, 'x', -1.65); R(av.armL, 'x', 0.35); av.body.rotation.y = lerp(av.body.rotation.y, -0.4, k); break;
            case 'punchL': R(av.armL, 'x', -1.65); R(av.armR, 'x', 0.35); av.body.rotation.y = lerp(av.body.rotation.y, 0.4, k); break;
            case 'kick': R(av.legR, 'x', -1.6); R(av.armL, 'x', 0.6); R(av.armR, 'x', 0.6); break;
            case 'raise': R(av.armL, 'x', -3.0); R(av.armR, 'x', -3.0); break;
            case 'slam': R(av.armL, 'x', -2.8); R(av.armR, 'x', -2.8); R(av.legL, 'x', -0.6); R(av.legR, 'x', -0.6); break;
            case 'uppercut': R(av.armR, 'x', -3.0); R(av.armL, 'x', 0.4); break;
            case 'dash': R(av.armL, 'x', 1.1); R(av.armR, 'x', 1.1); break;
            case 'hover': R(av.armL, 'z', 1.4); R(av.armR, 'z', -1.4); R(av.legL, 'x', 0.3); R(av.legR, 'x', -0.3); break;
            case 'block': R(av.armL, 'x', -1.45); R(av.armR, 'x', -1.45); R(av.armL, 'z', -0.6); R(av.armR, 'z', 0.6); break;
            case 'hurt': R(av.armL, 'z', 0.9); R(av.armR, 'z', -0.9); R(av.headPivot, 'x', 0.4); break;
        }
        // tumbling through the air after a big hit (spin around the waist)
        const spin = !!f.tumble && !f.ground && f.stun > 0;
        const rx = spin ? av.body.rotation.x + dt * 13 : lerp(av.body.rotation.x, a === 'dash' ? 0.5 : 0, ease(0.3, dt));
        av.body.rotation.x = spin ? rx % (Math.PI * 2) : rx;
        if (Math.abs(av.body.rotation.x) > 0.01) { av.body.position.y = 3 - 3 * Math.cos(av.body.rotation.x); av.body.position.z = -3 * Math.sin(av.body.rotation.x); } else av.body.position.z = 0;
    }

    dispose(): void {
        disposeAvatar(this.av);
        for (const m of this.mats) m.dispose();
        for (const m of [this.fistM, this.ringM, this.auraM, this.shieldM, this.iceM, this.olM]) m?.dispose();
    }
}
