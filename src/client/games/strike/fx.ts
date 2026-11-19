// What Strike draws besides the map and the fighters: tracers, sparks, bullet holes, explosions, the flash of a
// flashbang, the Core, the things abilities leave in the world (built from sim.ents and kept in step with it), and
// the red markers over revealed enemies. Built the old way; on low quality there are no bullet holes.

import * as THREE from 'three';
import type { Core, Ent, Fighter, Round, V3 } from './model';
import type { Fx } from './sim';
import { isEnemy } from './trace';

const V = THREE.Vector3;
const glowMat = (c: string, op = 1) => new THREE.MeshBasicMaterial({ color: c, transparent: op < 1, opacity: op, toneMapped: false, depthWrite: op >= 1 });

interface Beam { m: THREE.Mesh; core: THREE.Mesh; life: number; max: number }
interface Spark { p: V3; v: V3; life: number; rx: number; ry: number; w: number }
interface Boom { m: THREE.Mesh; life: number; r: number }
interface EntView { g: THREE.Object3D; mats: THREE.Material[]; geos: THREE.BufferGeometry[]; head?: THREE.Object3D; light?: THREE.Object3D; rings: THREE.Mesh[]; ringN: number; dome?: THREE.Mesh; ringM?: THREE.MeshBasicMaterial }

const MAX_SPARKS = 600;
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

export class StrikeFx implements Fx {
    private beamGeo = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true);
    private sparkGeo = new THREE.BoxGeometry(0.18, 0.18, 0.18);
    private decalGeo = new THREE.PlaneGeometry(0.45, 0.45);
    private decalMat = new THREE.MeshBasicMaterial({ color: '#1d1d1f', transparent: true, opacity: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    private boomGeo = new THREE.SphereGeometry(1, 20, 14);
    private beams: Beam[] = [];
    private sp: Spark[] = [];
    private sparkMesh: THREE.InstancedMesh;
    private sparkHead = 0;
    private decals: THREE.Mesh[] = [];
    private booms: Boom[] = [];
    private lights: { l: THREE.PointLight; t: number }[] = [];
    private ents = new Map<Ent, EntView>();
    private marks = new Map<Fighter, THREE.Sprite>();
    private markMat = new THREE.SpriteMaterial({ color: '#ff3b3b', depthTest: false, transparent: true, opacity: 0.9 });
    private dm = new THREE.Object3D();
    readonly coreG: THREE.Group;
    private coreU: { core: THREE.Mesh; ring: THREE.Mesh; light: THREE.PointLight };
    low = false;

    constructor(private parent: THREE.Object3D) {
        this.beamGeo.translate(0, 0.5, 0);
        this.sparkMesh = new THREE.InstancedMesh(this.sparkGeo, new THREE.MeshBasicMaterial({ toneMapped: false }), MAX_SPARKS);
        this.sparkMesh.frustumCulled = false; this.sparkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        const c = new THREE.Color();
        for (let i = 0; i < MAX_SPARKS; i++) { this.sparkMesh.setMatrixAt(i, ZERO); this.sparkMesh.setColorAt(i, c); this.sp.push({ p: new V(), v: new V(), life: 0, rx: 0, ry: 0, w: 8 }); }
        parent.add(this.sparkMesh);
        // the Core
        const g = this.coreG = new THREE.Group();
        const body = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.1, 1.6, 10), new THREE.MeshStandardMaterial({ color: '#2b2f36', roughness: 0.4, metalness: 0.6 })); body.position.y = 0.8; g.add(body);
        const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.75), glowMat('#ff3bd4')); core.position.y = 2.1; g.add(core);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.12, 8, 30), glowMat('#ff3bd4')); ring.rotation.x = Math.PI / 2; ring.position.y = 1.0; g.add(ring);
        const light = new THREE.PointLight('#ff3bd4', 0, 24); light.position.y = 2.2; g.add(light);
        this.coreU = { core, ring, light }; g.visible = false; parent.add(g);
    }

    // ---------- the Fx the match calls ----------
    beam(from: V3, to: V3, color: string, width = 0.05): void {
        const d = to.clone().sub(from), L = d.length(); if (L < 0.01) return;
        const m = new THREE.Mesh(this.beamGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }));
        m.position.copy(from); m.scale.set(width, L, width);
        m.quaternion.setFromUnitVectors(new V(0, 1, 0), d.normalize());
        const core = new THREE.Mesh(this.beamGeo, new THREE.MeshBasicMaterial({ color: '#fff6d8', transparent: true, opacity: 0.8, depthWrite: false }));
        core.scale.set(0.4, 1, 0.4); m.add(core);
        this.parent.add(m); this.beams.push({ m, core, life: 0.06, max: 0.06 });
    }

    sparks(p: V3, color: string, n = 8, speed = 12): void {
        const c = new THREE.Color(color);
        for (let i = 0; i < n; i++) {
            const k = this.sparkHead, s = this.sp[k]!; this.sparkHead = (k + 1) % MAX_SPARKS;
            s.p.copy(p); s.v.set((Math.random() - 0.5) * speed, Math.random() * speed * 0.8, (Math.random() - 0.5) * speed);
            s.life = 0.25 + Math.random() * 0.2; s.rx = 0; s.ry = 0;
            this.sparkMesh.setColorAt(k, c);
        }
        if (this.sparkMesh.instanceColor) this.sparkMesh.instanceColor.needsUpdate = true;
    }

    /** little dark marks where bullets hit walls (the oldest go) */
    hole(p: V3, d: V3): void {
        if (this.low) return;
        const m = new THREE.Mesh(this.decalGeo, this.decalMat);
        // face back toward the shooter, snapped to the box face it most likely hit
        const ax = Math.abs(d.x), ay = Math.abs(d.y), az = Math.abs(d.z);
        const n = ax > az ? (ax > ay ? new V(-Math.sign(d.x), 0, 0) : new V(0, -Math.sign(d.y), 0)) : (az > ay ? new V(0, 0, -Math.sign(d.z)) : new V(0, -Math.sign(d.y), 0));
        m.position.copy(p).addScaledVector(n, 0.03); m.lookAt(m.position.clone().add(n));
        this.parent.add(m); this.decals.push(m);
        if (this.decals.length > 60) this.decals.shift()!.removeFromParent();
    }

    clearHoles(): void { for (const d of this.decals) d.removeFromParent(); this.decals = []; }

    boom(p: V3, r: number, color = '#ffb347'): void {
        const m = new THREE.Mesh(this.boomGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
        m.position.copy(p); this.parent.add(m); this.booms.push({ m, life: 0.45, r });
        this.sparks(p, '#ffcf6b', 18, 30);
    }

    flashLight(p: V3): void {
        const l = new THREE.PointLight('#ffffff', 40, 60); l.position.copy(p); this.parent.add(l);
        this.lights.push({ l, t: 0.12 });
    }

    // ---------- every frame ----------
    update(dt: number, time: number, ents: readonly Ent[], fighters: readonly Fighter[], me: Fighter | null, myTeam: number, core: Core | null, rd: Round | null, eye: V3): void {
        for (let i = this.beams.length - 1; i >= 0; i--) {
            const b = this.beams[i]!; b.life -= dt; const k = Math.max(0, b.life / b.max);
            (b.m.material as THREE.MeshBasicMaterial).opacity = 0.7 * k; (b.core.material as THREE.MeshBasicMaterial).opacity = 0.8 * k;
            if (b.life <= 0) { b.m.removeFromParent(); (b.m.material as THREE.Material).dispose(); (b.core.material as THREE.Material).dispose(); this.beams.splice(i, 1); }
        }
        for (let i = this.booms.length - 1; i >= 0; i--) {
            const b = this.booms[i]!; b.life -= dt; const k = 1 - b.life / 0.45;
            b.m.scale.setScalar(0.5 + b.r * Math.sqrt(Math.max(0, k))); (b.m.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - k);
            if (b.life <= 0) { b.m.removeFromParent(); (b.m.material as THREE.Material).dispose(); this.booms.splice(i, 1); }
        }
        for (let i = this.lights.length - 1; i >= 0; i--) { const L = this.lights[i]!; L.t -= dt; if (L.t <= 0) { L.l.removeFromParent(); L.l.dispose(); this.lights.splice(i, 1); } }
        // sparks: gravity, drag, spin
        let any = false;
        for (let k = 0; k < MAX_SPARKS; k++) {
            const s = this.sp[k]!;
            if (s.life <= 0) continue;
            any = true;
            s.life -= dt; s.v.y -= 40 * dt; s.v.multiplyScalar(1 - 1.2 * dt); s.p.addScaledVector(s.v, dt); s.rx += s.w * dt; s.ry += s.w * 0.7 * dt;
            if (s.life <= 0) { this.sparkMesh.setMatrixAt(k, ZERO); continue; }
            this.dm.position.copy(s.p); this.dm.rotation.set(s.rx, s.ry, 0); this.dm.updateMatrix();
            this.sparkMesh.setMatrixAt(k, this.dm.matrix);
        }
        if (any || this.sparkMesh.count) this.sparkMesh.instanceMatrix.needsUpdate = true;
        this.entVisuals(dt, time, ents, me, myTeam, eye);
        this.coreVisual(dt, time, core, rd);
        // revealed enemies: a red marker you can see through walls
        for (const f of fighters) {
            const show = !f.dead && !f.gone && f.team !== myTeam && f.revealT > 0 && f.revealTeam === myTeam && (!me || isEnemy(me, f));
            let m = this.marks.get(f);
            if (show && !m) { m = new THREE.Sprite(this.markMat); m.scale.set(1.6, 1.6, 1); m.renderOrder = 9; this.parent.add(m); this.marks.set(f, m); }
            if (m) { m.visible = show; if (show) m.position.copy(f.pos).add(new V(0, 7, 0)); }
        }
        this.markMat.rotation = time * 2;
    }

    private coreVisual(dt: number, time: number, C: Core | null, R: Round | null): void {
        const g = this.coreG, u = this.coreU;
        g.visible = !!C && !!C.pos && (C.state === 'dropped' || C.state === 'planted' || C.state === 'defused');
        if (!g.visible || !C || !C.pos) return;
        g.position.copy(C.pos);
        u.core.rotation.y += dt * 2;
        u.ring.scale.setScalar(1 + Math.sin(time * (C.state === 'planted' && R && R.t < 10 ? 18 : 6)) * 0.08);
        u.light.intensity = C.state === 'planted' ? 3 + Math.sin(time * 8) * 2 : C.state === 'defused' ? 0 : 1;
    }

    // ---------- the things abilities leave ----------
    private entVisuals(dt: number, time: number, ents: readonly Ent[], me: Fighter | null, myTeam: number, eye: V3): void {
        const live = new Set<Ent>();
        for (const e of ents) {
            if (e.dead) continue;
            live.add(e);
            let v = this.ents.get(e);
            if (!v) { v = this.build(e); this.ents.set(e, v); }
            const g = v.g;
            if (e.type === 'proj') g.position.copy(e.p);
            if (e.type === 'smoke') { const life = e.life ?? 10; g.scale.setScalar(Math.max(0.05, e.grow ?? 0) * (life - e.t < 1 ? Math.max(0.05, life - e.t) : 1)); }
            if (e.type === 'wall') g.scale.y = Math.min(1, 0.05 + e.t * 3);
            if (e.type === 'zone') {
                // pulses (scouting): a ring that grows and fades
                while (v.ringN < (e.rings ?? 0)) {
                    v.ringN++;
                    const geo = new THREE.TorusGeometry(1, 0.2, 6, 40), mat = glowMat(e.col ?? '#ff9f43', 0.8);
                    const ring = new THREE.Mesh(geo, mat); ring.rotation.x = Math.PI / 2; ring.userData.grow = e.kind === 'scout' ? e.r ?? 0 : 0;
                    v.geos.push(geo); v.mats.push(mat); g.add(ring); v.rings.push(ring);
                }
                for (const c of g.children) {
                    if (c.userData.ph !== undefined) c.scale.y = 0.75 + Math.sin(time * 13 + (c.userData.ph as number)) * 0.25;
                    if (c.userData.grow !== undefined) { const k = (c.userData.grow as number) || 60; c.scale.setScalar(c.scale.x + dt * k * 1.4); const m = (c as THREE.Mesh).material as THREE.MeshBasicMaterial; m.opacity = Math.max(0, m.opacity - dt * 0.6); }
                }
                if (e.kind === 'grid' && v.ringM) v.ringM.color.set(Math.sin(time * (6 + e.t * 6)) > 0 ? '#ffffff' : e.col ?? '#5fb8ff');
                if (e.kind === 'fire' && e.life !== undefined && e.life - e.t < 1) g.scale.setScalar(Math.max(0.05, e.life - e.t));
            }
            if (e.type === 'dev') {
                if (v.head) v.head.rotation.y = e.headYaw ?? 0;
                if (v.light) {
                    // enemies only see a faint blink; the owner's team sees it clearly
                    const mine = e.owner.team === myTeam && (!me || !isEnemy(e.owner, me));
                    v.light.visible = mine || Math.sin(time * 3) > 0.92;
                    g.visible = mine || eye.distanceTo(e.p) < 26;
                }
                if (e.trig && v.light) v.light.visible = Math.sin(time * 40) > 0;
            }
        }
        for (const [e, v] of this.ents) if (!live.has(e)) { this.drop(v); this.ents.delete(e); }
    }

    private build(e: Ent): EntView {
        const g = new THREE.Group(), mats: THREE.Material[] = [], geos: THREE.BufferGeometry[] = [];
        const M = <T extends THREE.Material>(m: T): T => { mats.push(m); return m; };
        const G = <T extends THREE.BufferGeometry>(x: T): T => { geos.push(x); return x; };
        const v: EntView = { g, mats, geos, rings: [], ringN: e.rings ?? 0 };
        const low = this.low;
        if (e.type === 'proj') {
            g.add(new THREE.Mesh(G(new THREE.SphereGeometry(e.big ? 1.2 : 0.42, 12, 10)), M(glowMat(e.col ?? '#ffffff'))));
            g.position.copy(e.p);
        } else if (e.type === 'smoke') {
            const r = e.smoke ?? 8, m = M(new THREE.MeshStandardMaterial({ color: e.col ?? '#8a8d93', roughness: 1, side: THREE.DoubleSide }));
            const puffs: [number, number, number, number][] = low ? [[0, 0, 0, 1], [0.35, 0.25, 0.2, 0.75]] : [[0, 0, 0, 1], [0.35, 0.25, 0.2, 0.75], [-0.3, -0.2, 0.3, 0.7], [0.1, 0.35, -0.35, 0.65]];
            for (const [dx, dy, dz, s] of puffs) { const p = new THREE.Mesh(G(new THREE.IcosahedronGeometry(r * s, low ? 1 : 2)), m); p.position.set(dx * r, dy * r, dz * r); g.add(p); }
            g.position.copy(e.p); g.scale.setScalar(0.05);
        } else if (e.type === 'zone') {
            const r = e.r ?? 1, col = e.col ?? '#ffffff';
            if (e.kind === 'fire') {
                const disc = new THREE.Mesh(G(new THREE.CylinderGeometry(r, r, 0.25, 28)), M(glowMat(col, 0.55))); disc.position.y = 0.15; g.add(disc);
                const fm = M(glowMat('#ffcf6b', 0.85)), n = e.wall ? 3 : Math.round(r * (low ? 0.5 : 0.9)), cg = G(new THREE.ConeGeometry(e.wall ? 1.2 : 0.8, e.wall ? 8 : 2.6, 6));
                for (let i = 0; i < n; i++) { const c = new THREE.Mesh(cg, fm); const a = Math.random() * 6.3, d = Math.sqrt(Math.random()) * r * 0.85; c.position.set(Math.cos(a) * d, e.wall ? 4 : 1.3, Math.sin(a) * d); c.userData.ph = Math.random() * 6; g.add(c); }
            } else if (e.kind === 'slow') {
                const disc = new THREE.Mesh(G(new THREE.CylinderGeometry(r, r, 0.3, 28)), M(glowMat(col, 0.45))); disc.position.y = 0.15; g.add(disc);
            } else if (e.kind === 'heal' || e.kind === 'grid') {
                const dome = new THREE.Mesh(G(new THREE.SphereGeometry(r, 28, 16, 0, Math.PI * 2, 0, Math.PI / 2)), M(new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }))); g.add(dome);
                const rm = M(glowMat(col)); v.ringM = rm;
                const ring = new THREE.Mesh(G(new THREE.TorusGeometry(r, 0.35, 8, 48)), rm); ring.rotation.x = Math.PI / 2; ring.position.y = 0.3; g.add(ring);
            } else if (e.kind === 'scout') {
                g.add(new THREE.Mesh(G(new THREE.CylinderGeometry(0.25, 0.25, 1.4, 8)), M(glowMat(col))));
            }
            g.position.copy(e.p); if (e.kind !== 'scout') g.position.y = Math.max(0, e.p.y - 0.5);
        } else if (e.type === 'dev') {
            const body = M(new THREE.MeshStandardMaterial({ color: '#2b2f36', roughness: 0.5, metalness: 0.4 })), lt = M(glowMat(e.kind === 'turret' ? '#5fb8ff' : '#ff3b3b'));
            if (e.kind === 'turret') {
                const lg = G(new THREE.BoxGeometry(0.25, 2.2, 0.25));
                for (const a of [0, 2.1, 4.2]) { const leg = new THREE.Mesh(lg, body); leg.position.set(Math.cos(a) * 0.7, 1, Math.sin(a) * 0.7); leg.rotation.set(Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35); g.add(leg); }
                const head = new THREE.Group(); head.position.y = 2.3; g.add(head);
                head.add(new THREE.Mesh(G(new THREE.BoxGeometry(1.2, 0.9, 1.4)), body));
                const bar = new THREE.Mesh(G(new THREE.CylinderGeometry(0.12, 0.12, 1.4, 8)), body); bar.rotation.x = Math.PI / 2; bar.position.z = 1.2; head.add(bar);
                const eyeM = new THREE.Mesh(G(new THREE.BoxGeometry(0.5, 0.2, 0.05)), lt); eyeM.position.set(0, 0.15, 0.72); head.add(eyeM);
                v.head = head;
            } else {
                const disc = new THREE.Mesh(G(new THREE.CylinderGeometry(0.75, 0.9, 0.35, 12)), body); disc.position.y = 0.18; g.add(disc);
                const l = new THREE.Mesh(G(new THREE.SphereGeometry(0.18, 8, 6)), lt); l.position.y = 0.45; g.add(l); v.light = l;
            }
            g.position.copy(e.p);
        } else if (e.type === 'wall' && e.solid) {
            const s = e.solid;
            const m = new THREE.Mesh(G(new THREE.BoxGeometry(s.x1 - s.x0, s.y1 - s.y0, s.z1 - s.z0)), M(new THREE.MeshStandardMaterial({ color: '#8de8b0', emissive: '#1d6b40', emissiveIntensity: 0.6, roughness: 0.3 })));
            m.position.y = (s.y1 - s.y0) / 2; m.castShadow = !low; g.add(m);
            g.position.set((s.x0 + s.x1) / 2, s.y0, (s.z0 + s.z1) / 2); g.scale.y = 0.05;
        }
        this.parent.add(g);
        return v;
    }

    private drop(v: EntView): void {
        v.g.removeFromParent();
        for (const m of v.mats) m.dispose();
        for (const g of v.geos) g.dispose();
    }

    /** a new round: all of it goes */
    clear(): void {
        for (const v of this.ents.values()) this.drop(v);
        this.ents.clear();
        this.clearHoles();
    }

    dispose(): void {
        this.clear();
        for (const b of this.beams) { b.m.removeFromParent(); (b.m.material as THREE.Material).dispose(); (b.core.material as THREE.Material).dispose(); }
        for (const b of this.booms) { b.m.removeFromParent(); (b.m.material as THREE.Material).dispose(); }
        for (const L of this.lights) { L.l.removeFromParent(); L.l.dispose(); }
        for (const m of this.marks.values()) m.removeFromParent();
        this.beams = []; this.booms = []; this.lights = []; this.marks.clear();
        this.sparkMesh.removeFromParent(); this.sparkMesh.dispose(); (this.sparkMesh.material as THREE.Material).dispose();
        this.coreG.removeFromParent();
        this.coreG.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry) m.geometry.dispose(); if (m.material) (m.material as THREE.Material).dispose(); });
        for (const g of [this.beamGeo, this.sparkGeo, this.decalGeo, this.boomGeo]) g.dispose();
        this.decalMat.dispose(); this.markMat.dispose();
    }
}
