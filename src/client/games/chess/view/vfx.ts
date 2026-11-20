// Particles on a fixed budget (CAG's Vfx.cs). Ambient emitters (fireflies or crows in the dark ring, motes in the
// stage light, mist banks) are built once per board; bursts come from pools of 6 one-shot emitters reused round-robin.
// Every particle is a flat, camera-facing ink sketch: a wobbly violet-black outline around a vibrant flat fill, with
// lines that "boil" between three hand-drawn frames at a stepped 8 fps. Drawn after the post pass (layer OVERLAY), so
// they stay ungraded; alpha-blended, never additive. Simulated on the CPU (the counts are small: ~600 at most).

import * as THREE from 'three';
import { srgb } from './assets';
import { OVERLAY } from './look';
import { GROUND_Y } from './realmView';
import type { RealmStyle, SpriteKind } from './realms';
import { center, type BoardShape } from './space';

export type Burst = 'dust' | 'sparks' | 'smoke' | 'heal' | 'mana' | 'thud' | 'fire' | 'breath';

const POOL = 6;
const CELL = 64;
const FRAMES = 3;
const BOIL_FPS = 8;
const INK: [number, number, number] = [0.07, 0.04, 0.09];

interface Spec {
    sprite: SpriteKind; amount: number; life: number; color: THREE.Color; size: number; speedMin: number; speedMax: number;
    spread: number; gravity: number; grow: number; radius: number; damping: number;
}

const HOT = srgb(1.5, 1.4, 1.3);
const BREATH_LIFE = 0.7;
const SPECS: Record<Burst, Spec> = {
    dust: { sprite: 'puff', amount: 8, life: 0.8, color: srgb(1, 0.72, 0.3), size: 0.3, speedMin: 0.25, speedMax: 0.55, spread: 80, gravity: -0.3, grow: 1.6, radius: 0.25, damping: 1.5 },
    thud: { sprite: 'puff', amount: 14, life: 0.9, color: srgb(1, 0.72, 0.3), size: 0.55, speedMin: 1.2, speedMax: 2.0, spread: 90, gravity: -0.6, grow: 1.8, radius: 0.45, damping: 3 },
    sparks: { sprite: 'star', amount: 24, life: 0.7, color: srgb(1.7, 1.35, 0.3), size: 0.4, speedMin: 3, speedMax: 6, spread: 90, gravity: -9, grow: 0.6, radius: 0.08, damping: 0 },
    smoke: { sprite: 'puff', amount: 10, life: 1.3, color: srgb(0.75, 0.35, 1), size: 0.45, speedMin: 0.3, speedMax: 0.7, spread: 25, gravity: 1.2, grow: 1.8, radius: 0.2, damping: 0.2 },
    heal: { sprite: 'cross', amount: 10, life: 1.2, color: srgb(1.5, 1.15, 0.25), size: 0.26, speedMin: 0.35, speedMax: 0.7, spread: 10, gravity: 0.2, grow: 0.5, radius: 0.35, damping: 0.3 },
    mana: { sprite: 'dot', amount: 10, life: 1.2, color: srgb(0.25, 0.8, 1.6), size: 0.22, speedMin: 0.35, speedMax: 0.7, spread: 10, gravity: 0.2, grow: 0.5, radius: 0.35, damping: 0.3 },
    fire: { sprite: 'flame', amount: 7, life: 0.9, color: HOT, size: 0.38, speedMin: 0.3, speedMax: 0.7, spread: 20, gravity: 1, grow: 0.35, radius: 0.28, damping: 0.6 },
    breath: { sprite: 'flame', amount: 30, life: BREATH_LIFE, color: HOT, size: 0.4, speedMin: 0, speedMax: 0, spread: 7, gravity: 1.2, grow: 1.8, radius: 0.06, damping: 0 },
};

/** a gradient: offsets with rgba stops (Godot Gradient, linear) */
type Ramp = { at: number[]; c: [number, number, number, number][] };
const alphaRamp = (at: number[], a: number[]): Ramp => ({ at, c: a.map((x) => [1, 1, 1, x] as [number, number, number, number]) });
const FIRE_RAMP: Ramp = {
    at: [0, 0.1, 0.3, 0.6, 1],
    c: [[1, 1, 1, 1], [1, 0.92, 0.35, 1], [1, 0.5, 0.08, 1], [0.9, 0.12, 0.04, 1], [0.6, 0.05, 0.03, 0]].map(([r, g, b, a]) => {
        const l = srgb(r, g, b);
        return [l.r, l.g, l.b, a] as [number, number, number, number];
    }),
};

function sampleRamp(r: Ramp, t: number, out: number[]): void {
    const { at, c } = r;
    if (t <= at[0]) { out.splice(0, 4, ...c[0]); return; }
    for (let i = 1; i < at.length; i++) {
        if (t <= at[i]) {
            const k = (t - at[i - 1]) / (at[i] - at[i - 1]);
            for (let j = 0; j < 4; j++) out[j] = c[i - 1][j] + (c[i][j] - c[i - 1][j]) * k;
            return;
        }
    }
    out.splice(0, 4, ...c[c.length - 1]);
}

/** scale over life: points (x, y) joined smoothly (Godot curves with flat tangents) */
type Curve = [number, number][];
function sampleCurve(c: Curve, t: number, smooth: boolean): number {
    if (t <= c[0][0]) return c[0][1];
    for (let i = 1; i < c.length; i++) {
        if (t <= c[i][0]) {
            let k = (t - c[i - 1][0]) / (c[i][0] - c[i - 1][0]);
            if (smooth) k = k * k * (3 - 2 * k);
            return c[i - 1][1] + (c[i][1] - c[i - 1][1]) * k;
        }
    }
    return c[c.length - 1][1];
}

const popIn = (end: number): Curve => [[0, 0.3], [0.12, 1], [1, end]];
function flameCurve(grow: number): Curve {
    const c: Curve = [[0, 0.3]];
    for (let i = 1; i <= 8; i++) { const t = i / 8; c.push([t, (1 + (grow - 1) * t) * (i % 2 === 0 ? 0.8 : 1.2)]); }
    return c;
}

// ---------- sprite sheets: three hand-drawn variants of each shape, from signed distances ----------

const sheets = new Map<SpriteKind, THREE.Texture>();

function sheet(sprite: SpriteKind): THREE.Texture {
    const cached = sheets.get(sprite);
    if (cached) return cached;
    const canvas = document.createElement('canvas');
    canvas.width = CELL * FRAMES;
    canvas.height = CELL;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(CELL * FRAMES, CELL);
    const aa = 2 / CELL;
    for (let f = 0; f < FRAMES; f++) {
        for (let py = 0; py < CELL; py++) {
            for (let px = 0; px < CELL; px++) {
                const x = (px + 0.5) / CELL * 2 - 1, y = (py + 0.5) / CELL * 2 - 1;
                const d = shape(sprite, x, y, f);
                const weight = 0.15 + 0.06 * Math.sin(Math.atan2(y, x) * 2 + f * 2.3);
                let ink = ss(-weight - aa, -weight + aa, d);
                if (sprite === 'puff' && x + y > 0.25 && d > -0.32 && posMod((x - y) * 6 + f * 0.3, 1) < 0.22) ink = Math.max(ink, 0.85);
                const i = (py * CELL * FRAMES + f * CELL + px) * 4;
                img.data[i] = Math.round((1 + (INK[0] - 1) * ink) * 255);
                img.data[i + 1] = Math.round((1 + (INK[1] - 1) * ink) * 255);
                img.data[i + 2] = Math.round((1 + (INK[2] - 1) * ink) * 255);
                img.data[i + 3] = Math.round(ss(aa, -aa, d) * 255);
            }
        }
    }
    ctx.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    sheets.set(sprite, t);
    return t;
}

/** Godot's SmoothStep(from, to, x), which also works when from > to */
function ss(a: number, b: number, x: number): number {
    if (a === b) return x < a ? 0 : 1;
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
}
const posMod = (a: number, b: number) => ((a % b) + b) % b;
const len = (x: number, y: number) => Math.sqrt(x * x + y * y);

function shape(sprite: SpriteKind, x: number, y: number, f: number): number {
    const a = Math.atan2(y, x);
    const wobble = 0.05 * Math.sin(3 * a + f * 2.1) + 0.035 * Math.sin(5 * a + f * 4.7) + 0.025 * Math.sin(2 * a + f * 1.3);
    const r = len(x, y);
    switch (sprite) {
        case 'dot': return r - 0.62 * (1 + wobble);
        case 'star': return Math.min(rhombus(x, y, 0.9, 0.3), rhombus(x, y, 0.3, 0.9)) + wobble * 0.3;
        case 'puff': {
            const jx = Math.sin(f * 2.4) * 0.03, jy = Math.cos(f * 1.7) * 0.03;
            return Math.min(Math.min(len(x + 0.3 - jx, y - 0.12 - jy) - 0.36, len(x - 0.27 + jx, y - 0.15 + jy) - 0.34),
                len(x - jx, y + 0.2 - jy) - 0.42) + wobble * 0.4;
        }
        case 'flame': {
            const sx = x + (0.35 - y) * 0.09 * Math.sin(f * 2.1 + 0.5), sy = y;
            const body = drop(sx, sy - 0.3, 0.48, 1.02);
            const [lx, ly] = rot(sx + 0.26, sy - 0.38, 0.55);
            const [rx, ry] = rot(sx - 0.28, sy - 0.38, -0.5);
            return Math.min(body, Math.min(drop(lx, ly, 0.3, 0.72), drop(rx, ry, 0.3, 0.66))) + wobble * 0.15;
        }
        case 'crow': {
            const flap = (f - 1) * 0.28;
            const body = ellipse(x, y - 0.05, 0.2, 0.36);
            const head = len(x, y + 0.34) - 0.17;
            const tail = rhombus(x, y - 0.45, 0.26, 0.26);
            return Math.min(Math.min(body, head), Math.min(tail, Math.min(wing(-x, y, flap), wing(x, y, flap)))) + wobble * 0.08;
        }
        default: return Math.min(box(x, y, 0.6, 0.2), box(x, y, 0.2, 0.6)) - 0.08 + wobble * 0.3;
    }
}

/** Godot's Vector2.Rotated */
function rot(x: number, y: number, a: number): [number, number] {
    const c = Math.cos(a), s = Math.sin(a);
    return [x * c - y * s, x * s + y * c];
}

function wing(px: number, py: number, flap: number): number {
    const seg = (ax: number, ay: number, bx: number, by: number, ra: number, rb: number) => {
        const pax = px - ax, pay = py - ay, bax = bx - ax, bay = by - ay;
        const t = Math.min(1, Math.max(0, (pax * bax + pay * bay) / (bax * bax + bay * bay)));
        return len(pax - bax * t, pay - bay * t) - (ra + (rb - ra) * t);
    };
    const sx = 0.08, sy = -0.02, ex = 0.48, ey = -0.12 + flap * 0.5, tx = 0.88, ty = 0.08 + flap;
    return Math.min(seg(sx, sy, ex, ey, 0.2, 0.17), seg(ex, ey, tx, ty, 0.17, 0.05));
}

function ellipse(x: number, y: number, rx: number, ry: number): number {
    const m = Math.min(rx, ry);
    return len(x / rx, y / ry) * m - m;
}

function rhombus(x: number, y: number, hx: number, hy: number): number {
    x = Math.abs(x); y = Math.abs(y);
    const h = Math.min(1, Math.max(-1, ((hx - 2 * x) * hx - (hy - 2 * y) * hy) / (hx * hx + hy * hy)));
    const d = len(x - 0.5 * hx * (1 - h), y - 0.5 * hy * (1 + h));
    return d * Math.sign(x * hy + y * hx - hx * hy);
}

function drop(x: number, y: number, r: number, h: number): number {
    x = Math.abs(x); y = -y;
    const tip = 0.02;
    const b = (r - tip) / h;
    const a = Math.sqrt(1 - b * b);
    const k = x * -b + y * a;
    if (k < 0) return len(x, y) - r;
    if (k > a * h) return len(x, y - h) - tip;
    return x * a + y * b - r;
}

function box(x: number, y: number, hx: number, hy: number): number {
    const qx = Math.abs(x) - hx, qy = Math.abs(y) - hy;
    return len(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0);
}

// ---------- drawing: one instanced quad mesh per emitter ----------

const VERT = /* glsl */ `
attribute vec4 iPos;     // xyz, size
attribute vec4 iColor;
attribute vec2 iRot;     // angle, frame
varying vec2 vUv;
varying vec4 vColor;
varying float vY;
void main() {
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    float c = cos(iRot.x), s = sin(iRot.x);
    vec2 q = vec2(c * position.x - s * position.y, s * position.x + c * position.y) * iPos.w;
    vec3 world = (modelMatrix * vec4(iPos.xyz, 1.0)).xyz + right * q.x + up * q.y;
    vY = world.y;
    vUv = vec2((iRot.y + uv.x) / ${FRAMES.toFixed(1)}, uv.y);
    vColor = iColor;
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}`;

const FRAG = /* glsl */ `
uniform sampler2D map;
uniform float soft;
uniform float groundY;
varying vec2 vUv;
varying vec4 vColor;
varying float vY;
void main() {
    vec4 t = texture2D(map, vUv);
    vec4 c = t * vColor;
    if (soft > 0.0) c.a *= clamp((vY - groundY) / soft, 0.0, 1.0);
    if (c.a < 0.003) discard;
    gl_FragColor = c;
}`;

interface Particle { age: number; life: number; delay: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; angle: number; spin: number; scale: number; offset: number; infl: number; alive: boolean }

class Emitter {
    readonly mesh: THREE.InstancedMesh;
    readonly ps: Particle[] = [];
    private pos: Float32Array;
    private col: Float32Array;
    private rotA: Float32Array;
    private aPos: THREE.InstancedBufferAttribute;
    private aCol: THREE.InstancedBufferAttribute;
    private aRot: THREE.InstancedBufferAttribute;
    private tmp = [0, 0, 0, 0];

    constructor(readonly sprite: SpriteKind, readonly size: number, capacity: number, readonly color: THREE.Color, readonly alpha: number,
        readonly ramp: Ramp, readonly scaleCurve: Curve | null, readonly fps: number, soft = 0) {
        const geo = new THREE.InstancedBufferGeometry();
        const quad = new THREE.PlaneGeometry(1, 1);
        geo.index = quad.index;
        geo.setAttribute('position', quad.attributes.position);
        geo.setAttribute('uv', quad.attributes.uv);
        this.pos = new Float32Array(capacity * 4);
        this.col = new Float32Array(capacity * 4);
        this.rotA = new Float32Array(capacity * 2);
        this.aPos = new THREE.InstancedBufferAttribute(this.pos, 4).setUsage(THREE.DynamicDrawUsage);
        this.aCol = new THREE.InstancedBufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage);
        this.aRot = new THREE.InstancedBufferAttribute(this.rotA, 2).setUsage(THREE.DynamicDrawUsage);
        geo.setAttribute('iPos', this.aPos);
        geo.setAttribute('iColor', this.aCol);
        geo.setAttribute('iRot', this.aRot);
        const mat = new THREE.ShaderMaterial({
            vertexShader: VERT, fragmentShader: FRAG,
            uniforms: { map: { value: sheet(sprite) }, soft: { value: soft }, groundY: { value: GROUND_Y } },
            transparent: true, depthWrite: false, toneMapped: false,
        });
        this.mesh = new THREE.InstancedMesh(geo as unknown as THREE.BufferGeometry, mat, capacity);
        this.mesh.count = 0;
        this.mesh.frustumCulled = false;
        this.mesh.layers.set(OVERLAY);
        for (let i = 0; i < capacity; i++) this.ps.push({ age: 0, life: 1, delay: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, angle: 0, spin: 0, scale: 1, offset: 0, infl: 0, alive: false });
    }

    /** write the live particles into the instance buffers */
    draw(frame: (p: Particle) => [number, number, number]): void {
        let n = 0;
        for (const p of this.ps) {
            if (!p.alive || p.delay > 0) continue;
            const t = Math.min(1, p.age / p.life);
            sampleRamp(this.ramp, t, this.tmp);
            const s = (this.scaleCurve ? sampleCurve(this.scaleCurve, t, this.sprite !== 'flame') : 1) * p.scale;
            const [x, y, z] = frame(p);
            this.pos[n * 4] = x; this.pos[n * 4 + 1] = y; this.pos[n * 4 + 2] = z; this.pos[n * 4 + 3] = this.size * s;
            this.col[n * 4] = this.color.r * this.tmp[0];
            this.col[n * 4 + 1] = this.color.g * this.tmp[1];
            this.col[n * 4 + 2] = this.color.b * this.tmp[2];
            this.col[n * 4 + 3] = this.alpha * this.tmp[3];
            const phase = p.offset + (p.age * this.fps) / FRAMES;
            this.rotA[n * 2] = p.angle;
            this.rotA[n * 2 + 1] = Math.floor(posMod(phase, 1) * FRAMES) % FRAMES;
            n++;
        }
        this.mesh.count = n;
        this.aPos.needsUpdate = true;
        this.aCol.needsUpdate = true;
        this.aRot.needsUpdate = true;
    }

    dispose(): void {
        this.mesh.geometry.dispose();
        (this.mesh.material as THREE.Material).dispose();
    }
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);

/** a random direction within `spread` degrees of `dir` (Godot's cone spread) */
function spreadDir(dir: THREE.Vector3, spreadDeg: number, out: THREE.Vector3): THREE.Vector3 {
    const s = THREE.MathUtils.degToRad(spreadDeg);
    const theta = Math.acos(1 - Math.random() * (1 - Math.cos(s)));
    const phi = Math.random() * Math.PI * 2;
    out.set(Math.sin(theta) * Math.cos(phi), Math.cos(theta), Math.sin(theta) * Math.sin(phi));
    return out.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir));
}

type Shape = { kind: 'ring'; inner: number; outer: number; height: number } | { kind: 'box'; ex: number; ey: number; ez: number };

interface Ambient {
    e: Emitter; shape: Shape; at: THREE.Vector3; life: number; vMin: number; vMax: number; dir: THREE.Vector3; spread: number;
    turbulence: boolean; spin: number; angleRange: number; local: boolean;
}

/** what the particle system needs from the quality setting: 1 = full, 0.5 = halved, 0 = none */
export type VfxQuality = number;

export class Vfx {
    readonly root = new THREE.Group();
    private ambients: Ambient[] = [];
    private bursts = new Map<Burst, { e: Emitter; spec: Spec; next: number; amount: number; curve: Curve; ramp: Ramp }>();
    private time = 0;

    constructor(s: BoardShape, realm: RealmStyle, private quality: VfxQuality) {
        this.root.name = 'Vfx';
        if (quality <= 0) return;
        const w = s.width, h = s.height;
        const c = center(s);
        const reach = Math.sqrt(w * w + h * h) / 2;
        const crows = realm.wispSprite === 'crow';
        const flickerRamp = alphaRamp([0, 0.15, 0.3, 0.45, 0.6, 0.8, 1], [0, 1, 0.15, 1, 0.1, 1, 0]);
        const fadeRamp = alphaRamp([0, 0.3, 0.7, 1], [0, 1, 1, 0]);
        const wisps = srgb(...realm.wisps);
        if (crows) {
            this.ambient(this.scaled(Math.min(Math.trunc((w + h) / 2), 12)), 12, wisps, 1, 0.9, fadeRamp, 'crow', 6,
                { kind: 'ring', inner: reach + 0.5, outer: reach + 3, height: 1.2 }, c.clone().setY(3.2), { local: true, angleRange: 15 });
        } else {
            this.ambient(this.scaled(Math.min(Math.trunc(w + h) * 2, 40)), 6, wisps, 1, 0.2, flickerRamp, 'dot', BOIL_FPS,
                { kind: 'ring', inner: reach + 0.8, outer: reach + 6, height: 0.8 }, c.clone().setY(0.5));
        }
        const motes = srgb(realm.motes[0], realm.motes[1], realm.motes[2]);
        this.ambient(this.scaled(Math.min(Math.trunc(w * h / 3), 24)), 8, motes, realm.motes[3], 0.1, fadeRamp, 'dot', BOIL_FPS,
            { kind: 'box', ex: w / 2, ey: 0.6, ez: h / 2 }, c.clone().setY(0.8));
        if (realm.mist) {
            const m = realm.mist;
            this.ambient(this.scaled(Math.min(Math.trunc((w + h) * 3 / 4), 16)), 16, srgb(m[0], m[1], m[2]), m[3], 5, fadeRamp, 'puff', 3,
                { kind: 'ring', inner: reach + 1.5, outer: reach + 7, height: 0.3 }, c.clone().setY(0.3),
                { vMin: 0.05, vMax: 0.15, dir: new THREE.Vector3(1, 0, 0), spread: 60, soft: 1.2 });
        }
        for (const kind of Object.keys(SPECS) as Burst[]) {
            const spec = SPECS[kind];
            const amount = this.scaled(spec.amount);
            const flame = spec.sprite === 'flame';
            const ramp = flame ? FIRE_RAMP : alphaRamp([0, 0.7, 1], [1, 1, 0]);
            const curve = flame ? flameCurve(spec.grow) : popIn(spec.grow);
            const e = new Emitter(spec.sprite, spec.size, amount * POOL, spec.color, 1, ramp, curve, flame ? 12 : BOIL_FPS);
            this.root.add(e.mesh);
            this.bursts.set(kind, { e, spec, next: 0, amount, curve, ramp });
        }
    }

    private scaled(n: number): number { return Math.max(1, Math.trunc(n * this.quality)); }

    private ambient(amount: number, life: number, color: THREE.Color, alpha: number, size: number, ramp: Ramp, sprite: SpriteKind, fps: number,
        shape: Shape, at: THREE.Vector3, o: { local?: boolean; angleRange?: number; vMin?: number; vMax?: number; dir?: THREE.Vector3; spread?: number; soft?: number } = {}): void {
        const e = new Emitter(sprite, size, amount, color, alpha, ramp, null, fps, o.soft ?? 0);
        this.root.add(e.mesh);
        const a: Ambient = {
            e, shape, at, life, vMin: o.vMin ?? 0.03, vMax: o.vMax ?? 0.12, dir: o.dir ?? new THREE.Vector3(0, 1, 0), spread: o.spread ?? 180,
            turbulence: true, spin: 0, angleRange: o.angleRange ?? 180, local: o.local ?? false,
        };
        // preprocess = life: already populated, ages spread evenly like a running emitter
        e.ps.forEach((p, i) => { this.spawnAmbient(a, p); p.age = (i / amount) * life; this.advance(p, p.age, 0, 0, true); });
        this.ambients.push(a);
    }

    private spawnAmbient(a: Ambient, p: Particle): void {
        const s = a.shape;
        if (s.kind === 'ring') {
            const ang = Math.random() * Math.PI * 2;
            const r = Math.sqrt(Math.random() * (s.outer * s.outer - s.inner * s.inner) + s.inner * s.inner);
            p.x = Math.cos(ang) * r; p.z = Math.sin(ang) * r; p.y = (Math.random() - 0.5) * s.height;
        } else {
            p.x = (Math.random() * 2 - 1) * s.ex; p.y = (Math.random() * 2 - 1) * s.ey; p.z = (Math.random() * 2 - 1) * s.ez;
        }
        if (!a.local) { p.x += a.at.x; p.y += a.at.y; p.z += a.at.z; }
        const v = spreadDir(a.dir, a.spread, new THREE.Vector3()).multiplyScalar(rand(a.vMin, a.vMax));
        p.vx = v.x; p.vy = v.y; p.vz = v.z;
        p.angle = THREE.MathUtils.degToRad(rand(-a.angleRange, a.angleRange));
        p.spin = 0; p.scale = 1; p.offset = Math.random(); p.infl = rand(0.02, 0.06);
        p.age = 0; p.life = a.life; p.delay = 0; p.alive = true;
    }

    /** move a particle: gravity, damping, and (ambient) a turbulent drift that steers it but keeps its speed */
    private advance(p: Particle, dt: number, gravity: number, damping: number, turbulence: boolean): void {
        if (turbulence) {
            const t = this.time * 0.3;
            const nx = Math.sin(p.y * 1.3 + p.z * 0.7 + t) + Math.sin(p.z * 2.1 - t * 0.7);
            const ny = Math.sin(p.x * 1.1 - p.z * 0.9 + t * 1.3) * 0.6;
            const nz = Math.cos(p.x * 0.8 + p.y * 1.7 - t) + Math.cos(p.x * 1.9 + t * 0.5);
            const nl = Math.hypot(nx, ny, nz) || 1;
            const v = Math.hypot(p.vx, p.vy, p.vz);
            const k = Math.min(1, p.infl * 0.6);
            p.vx += (nx / nl * v - p.vx) * k; p.vy += (ny / nl * v - p.vy) * k; p.vz += (nz / nl * v - p.vz) * k;
        }
        p.vy += gravity * dt;
        if (damping > 0) {
            const v = Math.hypot(p.vx, p.vy, p.vz), nv = Math.max(0, v - damping * dt);
            const k = v > 0 ? nv / v : 0;
            p.vx *= k; p.vy *= k; p.vz *= k;
        }
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        p.angle += p.spin * dt;
    }

    /** a burst at a board-space position */
    play(kind: Burst, at: THREE.Vector3): void { this.next(kind, at); }

    /** a stream of flames from `from` to `to` (board space) lasting 0.7 s; the front lands as it ends */
    breathe(from: THREE.Vector3, to: THREE.Vector3): void {
        const span = to.clone().sub(from);
        const speed = span.length() / BREATH_LIFE;
        this.next('breath', from, span.normalize(), [0.85 * speed, 1.1 * speed]);
    }

    private next(kind: Burst, at: THREE.Vector3, dir = new THREE.Vector3(0, 1, 0), speed?: [number, number]): void {
        const b = this.bursts.get(kind);
        if (!b) return;
        const slot = b.next;
        b.next = (b.next + 1) % POOL;
        const { spec, amount } = b;
        const flame = spec.sprite === 'flame';
        const stream = kind === 'breath';
        for (let i = 0; i < amount; i++) {
            const p = b.e.ps[slot * amount + i];
            // inside a sphere of the emission radius
            let ox: number, oy: number, oz: number;
            do { ox = Math.random() * 2 - 1; oy = Math.random() * 2 - 1; oz = Math.random() * 2 - 1; } while (ox * ox + oy * oy + oz * oz > 1);
            p.x = at.x + ox * spec.radius; p.y = at.y + oy * spec.radius; p.z = at.z + oz * spec.radius;
            const v = spreadDir(dir, spec.spread, new THREE.Vector3()).multiplyScalar(speed ? rand(speed[0], speed[1]) : rand(spec.speedMin, spec.speedMax));
            p.vx = v.x; p.vy = v.y; p.vz = v.z;
            p.angle = THREE.MathUtils.degToRad(flame ? rand(-15, 15) : rand(-180, 180));
            p.spin = THREE.MathUtils.degToRad(flame ? rand(-40, 40) : rand(-90, 90));
            p.scale = rand(0.7, 1.3);
            p.offset = Math.random();
            p.age = 0; p.life = spec.life; p.alive = true;
            p.delay = stream ? (i / amount) * spec.life : 0;
        }
    }

    update(dt: number): void {
        this.time += dt;
        for (const a of this.ambients) {
            for (const p of a.e.ps) {
                p.age += dt;
                if (p.age >= p.life) this.spawnAmbient(a, p);
                else this.advance(p, dt, 0, 0, a.turbulence);
            }
            if (a.local) {
                // the crows' emitter turns once every 40 s, carrying them round
                const yaw = (this.time / 40) * Math.PI * 2;
                const cy = Math.cos(yaw), sy = Math.sin(yaw);
                a.e.draw((p) => [a.at.x + p.x * cy + p.z * sy, a.at.y + p.y, a.at.z - p.x * sy + p.z * cy]);
            } else a.e.draw((p) => [p.x, p.y, p.z]);
        }
        for (const b of this.bursts.values()) {
            for (const p of b.e.ps) {
                if (!p.alive) continue;
                if (p.delay > 0) { p.delay -= dt; if (p.delay > 0) continue; }
                p.age += dt;
                if (p.age >= p.life) { p.alive = false; continue; }
                this.advance(p, dt, b.spec.gravity, b.spec.damping, false);
            }
            b.e.draw((p) => [p.x, p.y, p.z]);
        }
    }

    dispose(): void {
        for (const a of this.ambients) a.e.dispose();
        for (const b of this.bursts.values()) b.e.dispose();
        this.root.clear();
    }
}
