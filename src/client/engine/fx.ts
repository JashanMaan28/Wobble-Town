// Little effects: confetti (the obby finish, wins) and fireworks (supporters, the New Server Fund's milestones).
// Confetti pieces come from a pool, so nothing is made per frame. A firework is one Points object (one draw call) that
// climbs as a single spark, then bursts.

import * as THREE from 'three';

const COLS = ['#ff2d55', '#ffcc00', '#34c759', '#0a84ff', '#bf5af2'];

interface Piece { m: THREE.Mesh; vx: number; vy: number; vz: number; life: number; w: number }

/** one firework: a spark that climbs to `top`, then a shell of sparks that falls and fades */
interface Shell {
    pts: THREE.Points; mat: THREE.PointsMaterial;
    pos: Float32Array; vel: Float32Array;
    /** seconds until it's launched, then how long it has climbed / burst */
    wait: number; t: number;
    x: number; y: number; z: number; top: number; climb: number;
    burst: boolean; life: number; size: number;
    onBurst?: () => void;
}
const SPARKS = 96;
let sparkTex: THREE.Texture | null = null;
/** a soft round dot, so sparks aren't squares */
function sparkTexture(): THREE.Texture | null {
    if (sparkTex || typeof document === 'undefined') return sparkTex;
    const c = document.createElement('canvas'); c.width = c.height = 32;
    const g = c.getContext('2d'); if (!g) return null;
    const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(0.35, 'rgba(255,255,255,0.85)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 32, 32);
    sparkTex = new THREE.CanvasTexture(c);
    return sparkTex;
}

export interface FireworkOpts {
    /** colours, used in turn by its sparks */
    cols: readonly string[];
    /** how high above the spot it bursts */
    height?: number;
    /** the burst's size (1 = normal) */
    scale?: number;
    /** seconds before it goes up */
    delay?: number;
    /** called the moment it bursts (a sound) */
    onBurst?: () => void;
}

export class Effects {
    private geo = new THREE.PlaneGeometry(0.5, 0.3);
    private mats = COLS.map((c) => new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide }));
    private live: Piece[] = [];
    private pool: Piece[] = [];

    private shells: Shell[] = [];

    constructor(private parent: THREE.Object3D) {}

    /** a firework from (x, y, z): climbs, then bursts in its colours */
    firework(x: number, y: number, z: number, o: FireworkOpts): void {
        if (this.shells.length > 24) return;   // a busy sky: skip rather than slow everyone down
        const pos = new Float32Array(SPARKS * 3), vel = new Float32Array(SPARKS * 3), col = new Float32Array(SPARKS * 3);
        const c = new THREE.Color(), sc = o.scale ?? 1;
        for (let i = 0; i < SPARKS; i++) {
            pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
            // an even shell: a random direction on a sphere, a little spread in speed
            const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u), sp = (20 + Math.random() * 6) * sc;
            vel[i * 3] = r * Math.cos(a) * sp; vel[i * 3 + 1] = u * sp; vel[i * 3 + 2] = r * Math.sin(a) * sp;
            c.set(o.cols[i % o.cols.length] ?? '#ffffff');
            col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
        geo.setDrawRange(0, 1);   // only the climbing spark until it bursts
        const mat = new THREE.PointsMaterial({ size: 2.2, map: sparkTexture(), vertexColors: true, transparent: true, depthWrite: false, toneMapped: false });   // normal blending: additive washes out to white against a day sky
        const pts = new THREE.Points(geo, mat);
        pts.frustumCulled = false;
        pts.renderOrder = 6;
        pts.visible = false;
        this.parent.add(pts);
        this.shells.push({ pts, mat, pos, vel, wait: o.delay ?? 0, t: 0, x, y, z, top: y + (o.height ?? 42), climb: 0.9, burst: false, life: 2.6, size: 1.7 * sc, onBurst: o.onBurst });
    }

    private shellsUpdate(dt: number): void {
        for (let i = this.shells.length - 1; i >= 0; i--) {
            const s = this.shells[i]!;
            if (s.wait > 0) { s.wait -= dt; continue; }
            s.pts.visible = true;
            s.t += dt;
            const attr = s.pts.geometry.getAttribute('position') as THREE.BufferAttribute;
            if (!s.burst) {
                // the climb: one bright spark, slowing near the top
                const f = Math.min(1, s.t / s.climb), e = 1 - (1 - f) * (1 - f);
                s.pos[0] = s.x + Math.sin(s.t * 9) * 0.25; s.pos[1] = s.y + (s.top - s.y) * e; s.pos[2] = s.z;
                s.mat.size = 1.6;
                attr.needsUpdate = true;
                if (f >= 1) {
                    s.burst = true; s.t = 0;
                    for (let k = 0; k < SPARKS; k++) { s.pos[k * 3] = s.x; s.pos[k * 3 + 1] = s.top; s.pos[k * 3 + 2] = s.z; }
                    s.pts.geometry.setDrawRange(0, SPARKS);
                    s.onBurst?.();
                }
                continue;
            }
            // the burst: sparks fly out, slow, fall a little and fade
            const drag = Math.max(0, 1 - 2.2 * dt);
            for (let k = 0; k < SPARKS; k++) {
                const j = k * 3;
                s.vel[j]! *= drag; s.vel[j + 1] = s.vel[j + 1]! * drag - 9 * dt; s.vel[j + 2]! *= drag;
                s.pos[j]! += s.vel[j]! * dt; s.pos[j + 1]! += s.vel[j + 1]! * dt; s.pos[j + 2]! += s.vel[j + 2]! * dt;
            }
            attr.needsUpdate = true;
            const left = 1 - s.t / s.life;
            s.mat.opacity = Math.max(0, Math.min(1, left * 1.6));
            s.mat.size = s.size * (0.55 + 0.45 * left) * (0.85 + 0.15 * Math.sin(s.t * 40 + i));   // a little twinkle
            if (s.t >= s.life) {
                s.pts.removeFromParent(); s.pts.geometry.dispose(); s.mat.dispose();
                this.shells[i] = this.shells[this.shells.length - 1]!; this.shells.pop();
            }
        }
    }

    confetti(x: number, y: number, z: number, n = 60): void {
        for (let i = 0; i < n; i++) {
            const p = this.pool.pop() ?? { m: new THREE.Mesh(this.geo, this.mats[0]), vx: 0, vy: 0, vz: 0, life: 0, w: 0 };
            p.m.material = this.mats[(Math.random() * this.mats.length) | 0]!;
            p.m.position.set(x, y + 6, z);
            p.vx = (Math.random() - 0.5) * 30; p.vy = 20 + Math.random() * 25; p.vz = (Math.random() - 0.5) * 30;
            p.life = 3; p.w = Math.random() * 10;
            this.parent.add(p.m);
            this.live.push(p);
        }
    }

    update(dt: number): void {
        if (this.shells.length) this.shellsUpdate(dt);
        for (let i = this.live.length - 1; i >= 0; i--) {
            const f = this.live[i]!;
            f.life -= dt; f.vy -= 40 * dt;
            const drag = 1 - 1.2 * dt;
            f.vx *= drag; f.vy *= drag; f.vz *= drag;
            f.m.position.x += f.vx * dt; f.m.position.y += f.vy * dt; f.m.position.z += f.vz * dt;
            f.m.rotation.x += f.w * dt; f.m.rotation.y += f.w * 0.7 * dt;
            if (f.life <= 0) { f.m.removeFromParent(); this.live[i] = this.live[this.live.length - 1]!; this.live.pop(); this.pool.push(f); }
        }
    }

    dispose(): void {
        for (const p of this.live) p.m.removeFromParent();
        this.live = []; this.pool = [];
        for (const s of this.shells) { s.pts.removeFromParent(); s.pts.geometry.dispose(); s.mat.dispose(); }
        this.shells = [];
        this.geo.dispose();
        for (const m of this.mats) m.dispose();
    }
}
