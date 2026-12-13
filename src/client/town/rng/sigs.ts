// The centrepieces: one shape of its own for each of the rarest auras (and a few others), on top of the layers its
// tier gives it (fx.ts). Each is built from a handful of simple meshes, sprites and GPU-moved points in additive
// HDR light, and moved a little every frame. A centrepiece fades with its aura: shader materials through the
// aura's shared uAlpha, everything else through `fade`.
//
// Each has to read at a glance as the thing it is (a lighthouse, a crown, a black hole...), from any side and with
// the player still plainly visible: the big shapes sit over the head, round the body at arm's length, or behind
// the player (`back`: kept on the far side from the camera, so they frame the body rather than cover it).
// Calm (reduced motion): no flashing, no jitter, gentler swings; the time itself is already slowed (fx.ts).

import * as THREE from 'three';
import type { Aura, Sig } from '../../../shared/rng/auras';
import { ADD, Backs, FLIP_FS, FLIP_VS, HUE_GLSL, SAFE_GLSL, auraHooks, flipUniforms, glowMaterial, glowSprite, wingSee, type AuraUniforms } from './fx';
import { dropFlipSprite, emblemTexture, flipSprite, flipTexture, glowTexture, paintTexture, setFlipFrame, sparkTexture, wingTexture, type Emblem, type Flip } from './textures';

export interface SigFx {
    obj: THREE.Object3D;
    /** `eye`: the camera, in the aura's own frame (for what stays behind the player) */
    update(t: number, dt: number, shown: number, eye?: THREE.Vector3): void;
    dispose?(): void;
}

const UV_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
/** uv, and how side-on the surface is to the camera (1 at its outline) */
const EDGE_VS = `varying vec2 vUv; varying float vEdge; void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0);
vEdge = 1.0 - abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz))); gl_Position = projectionMatrix * mv; }`;
// (functions, not constants: fx.ts and this file import each other, so fx's constants aren't there yet when this one loads)
const uHead = (): string => `uniform float uT; uniform vec3 uCol; uniform vec3 uCol2; uniform float uAlpha; uniform float uRain; uniform float uBright; uniform float uK; uniform float uBeat;
${HUE_GLSL}
${SAFE_GLSL}`;

/** what a centrepiece is built with */
class Kit {
    readonly obj = new THREE.Group();
    readonly c1: THREE.Color;
    readonly c2: THREE.Color;
    readonly backs = new Backs();
    /** the camera in the aura's frame, as of this frame */
    readonly eye = new THREE.Vector3(0, 9, 40);
    private fades: [THREE.Material & { opacity: number }, number][] = [];
    private rains: [THREE.Material & { color: THREE.Color }, number, number][] = [];
    ticks: ((t: number, dt: number) => void)[] = [];
    private copies: THREE.Texture[] = [];
    constructor(readonly a: Aura, readonly u: AuraUniforms, readonly detail: number, readonly calm: boolean) {
        this.obj.name = 'sig:' + a.id;
        // the centrepiece's plain materials are a little softer than the sparks (they're bigger)
        this.c1 = u.uCol.value.clone().multiplyScalar(0.7); this.c2 = u.uCol2.value.clone().multiplyScalar(0.7);
    }
    /** a plain material that fades with the aura (and cycles colours on a rainbow aura) */
    fade<M extends THREE.Material & { opacity: number; color: THREE.Color }>(m: M, hueOff = -1): M {
        this.fades.push([m, m.opacity]);
        if (this.a.rainbow && hueOff >= 0) this.rains.push([m, hueOff, this.u.uBright.value * 0.7]);
        return m;
    }
    basic(col: THREE.Color, opacity = 1, map: THREE.Texture | null = null, hueOff = -1): THREE.MeshBasicMaterial {
        return this.fade(new THREE.MeshBasicMaterial({ color: col.clone(), map, opacity, side: THREE.DoubleSide, ...ADD }), hueOff);
    }
    sprite(map: THREE.Texture, col: THREE.Color, scale: number, opacity = 1, hueOff = -1): THREE.Sprite {
        const s = new THREE.Sprite(this.fade(glowSprite(map, col.clone(), opacity), hueOff));
        s.scale.setScalar(scale);
        return s;
    }
    /** a sprite playing a flipbook: its own copy of the strip, a frame at a time; step it with setFlipFrame */
    flipSprite(kind: Flip, col: THREE.Color, scale: number, opacity = 1, hueOff = -1): THREE.Sprite {
        const t = flipSprite(kind);
        this.copies.push(t);
        return this.sprite(t, col, scale, opacity, hueOff);
    }
    line(col: THREE.Color, opacity = 1, hueOff = -1): THREE.LineBasicMaterial {
        return this.fade(new THREE.LineBasicMaterial({ color: col.clone(), transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }), hueOff);
    }
    /** a shader on the aura's uniforms; `uK` (gain) is there for it to use */
    shader(fs: string, vs = UV_VS, gain = 1): THREE.ShaderMaterial { return glowMaterial(this.u, fs, vs, gain); }
    /**
     * GPU-moved points: `body` sets p (position), vA (alpha), sz (size) and may set vC (colour) from seed and uT
     * (uCalm is 1 for less motion). `ordered`: seed.x is i / n, evenly round, rather than random. With a flipbook
     * texture each point plays it: a loop on its own, or one played once if `body` sets fr (how far through its life, 0..1).
     */
    points(n: number, body: string, tex: THREE.Texture, size: number, ordered = false, at?: Float32Array): THREE.Points {
        n = at ? at.length / 3 : ordered ? n : Math.max(8, Math.round(n * this.detail));
        const g = new THREE.BufferGeometry(), seed = new Float32Array(n * 4);
        for (let i = 0; i < seed.length; i++) seed[i] = ordered && i % 4 === 0 ? i / 4 / n : Math.random();
        // (`at`: where each point starts, as p, for points fixed to something; otherwise all at the origin)
        g.setAttribute('position', new THREE.BufferAttribute(at ?? new Float32Array(n * 3), 3));
        g.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
        g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 5, 0), 30);
        const m = new THREE.ShaderMaterial({
            uniforms: { ...this.u, uTex: { value: tex }, ...flipUniforms(tex), uSize: { value: size }, uCalm: { value: this.calm ? 1 : 0 } },
            vertexShader: `uniform float uT; uniform float uSize; uniform float uPx; uniform vec3 uCol; uniform vec3 uCol2; uniform float uRain; uniform float uBright; uniform float uBeat; uniform float uCalm;
attribute vec4 seed; varying vec3 vC; varying float vA; const float TAU = 6.2831853; ${HUE_GLSL} ${SAFE_GLSL}
${FLIP_VS}
void main(){ vec3 p = position; float sz = 1.0; vA = 1.0; vC = mix(uCol, uCol2, seed.y); float fr = -1.0;
${body}
setFlip(flipFrame(fr, seed.z));
if (uRain > 0.5) vC = hue(fract(seed.y + uT * 0.12)) * uBright;
vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; float camD = -mv.z; vA *= smoothstep(0.8, 3.0, camD);
gl_PointSize = min(uSize * sz * uPx / max(0.5, camD), 0.12 * uPx); }`,
            fragmentShader: `uniform sampler2D uTex; uniform float uAlpha; varying vec3 vC; varying float vA; ${FLIP_FS}
void main(){ vec4 t = flipTex(uTex, vec2(gl_PointCoord.x, 1.0 - gl_PointCoord.y)); float a = t.a * vA * uAlpha; if (a < 0.004) discard; gl_FragColor = vec4(vC * t.rgb, a); }`,
            transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
        });
        const p = new THREE.Points(g, m);
        p.renderOrder = 3;
        return p;
    }
    add<O extends THREE.Object3D>(o: O, x = 0, y = 0, z = 0): O { o.position.set(x, y, z); this.obj.add(o); return o; }
    /** a group at (x, y, 0) kept `push` behind the player from wherever the camera is (and facing it, if `face`) */
    back(x: number, y: number, push: number, face = false): THREE.Group { return this.backs.add(this.add(new THREE.Group(), x, y, 0), push, face); }
    tick(f: (t: number, dt: number) => void): void { this.ticks.push(f); }
    fx(): SigFx {
        const hsl = new THREE.Color();
        return {
            obj: this.obj,
            update: (t, dt, shown, eye) => {
                if (eye) { this.eye.copy(eye); this.backs.place(eye); }
                for (const [m, o] of this.fades) m.opacity = o * shown;
                for (const [m, off, k] of this.rains) m.color.copy(hsl.setHSL((off + t * 0.12) % 1, 1, 0.5)).multiplyScalar(k);
                for (const f of this.ticks) f(t, dt);
            },
            dispose: () => { for (const t of this.copies.splice(0)) dropFlipSprite(t); },
        };
    }
}

/** an outline round a flat shape (for gears, petals, the Tear) as line segments */
const circle = (r: number, n = 64): THREE.BufferGeometry => new THREE.BufferGeometry().setFromPoints(Array.from({ length: n + 1 }, (_, i) => new THREE.Vector3(Math.cos(i / n * Math.PI * 2) * r, 0, Math.sin(i / n * Math.PI * 2) * r)));

function gearShape(r: number, teeth: number): THREE.Shape {
    const s = new THREE.Shape(), inner = r * 0.82;
    for (let i = 0; i < teeth * 4; i++) {
        const a = i / (teeth * 4) * Math.PI * 2, rr = i % 4 < 2 ? r : inner;
        if (i === 0) s.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); else s.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    s.closePath();
    const hole = new THREE.Path(); hole.absarc(0, 0, r * 0.35, 0, Math.PI * 2, true); s.holes.push(hole);
    return s;
}

function petalShape(len: number, w: number): THREE.Shape {
    const s = new THREE.Shape();
    s.moveTo(0, 0); s.quadraticCurveTo(w, len * 0.45, 0, len); s.quadraticCurveTo(-w, len * 0.45, 0, 0);
    return s;
}

/** a soft shell lit at its outline (a snow globe, a bubble), clear in the middle */
const shellFs = (): string => `${uHead()} varying vec2 vUv; varying float vEdge;
void main(){ float f = spow(vEdge, 2.5); vec3 c = mix(uCol, uCol2, vUv.y); if (uRain > 0.5) c = hue(fract(vUv.y + uT * 0.1)) * uBright; gl_FragColor = vec4(c, f * uAlpha * uK); }`;

// ---------------------------------------------------------------- lightning
/**
 * one forked lightning bolt: a jagged ribbon of light from a to b, turned every frame to face the camera (so it
 * reads as a bolt from any side), white-hot down its middle and the aura's colour at its edges. `strike` draws a
 * new path and lights it; it then flickers out over `life` seconds (a steady fade when calm).
 */
/** what a bolt needs from whatever it belongs to (a centrepiece's kit, or a lobby event) */
export interface BoltHost { u: AuraUniforms; obj: THREE.Object3D; eye: THREE.Vector3; calm: boolean }

export class Bolt {
    readonly mesh: THREE.Mesh;
    private pts: THREE.Vector3[] = [];
    private pos: THREE.BufferAttribute;
    private flash: THREE.IUniform<number>;
    private age = 99;
    private w = 0.2;
    static readonly N = 17;
    constructor(private k: BoltHost, private life = 0.28) {
        const n = Bolt.N, g = new THREE.BufferGeometry();
        this.pos = new THREE.BufferAttribute(new Float32Array(n * 2 * 3), 3);
        const uv = new Float32Array(n * 4), idx: number[] = [];
        for (let i = 0; i < n; i++) { uv.set([i / (n - 1), 0, i / (n - 1), 1], i * 4); if (i < n - 1) { const o = i * 2; idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); } }
        g.setAttribute('position', this.pos); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx);
        for (let i = 0; i < n; i++) this.pts.push(new THREE.Vector3());
        this.flash = { value: 0 };
        this.mesh = new THREE.Mesh(g, glowMaterial(k.u, `${uHead()} uniform float uFlash; varying vec2 vUv;
void main(){ float x = clamp(vUv.x, 0.0, 1.0), y = abs(clamp(vUv.y, 0.0, 1.0) - 0.5) * 2.0;
float core = spow(1.0 - y, 6.0), halo = spow(1.0 - y, 1.6) * 0.45;
vec3 c = mix(uCol2, vec3(uBright * 1.4), core); if (uRain > 0.5) c = mix(hue(fract(x * 0.5 + uT * 0.2)) * uBright, vec3(uBright * 1.4), core);
gl_FragColor = vec4(c, (core + halo) * uFlash * uAlpha * smoothstep(0.0, 0.04, x)); }`, UV_VS, 1, THREE.DoubleSide, { uFlash: this.flash }));
        this.mesh.frustumCulled = false;   // re-shaped every strike
        this.mesh.renderOrder = 4;
        k.obj.add(this.mesh);
    }
    /** a new bolt from a to b, `jag` how wild it is (0..1 of its length), `w` its width */
    strike(a: THREE.Vector3, b: THREE.Vector3, jag = 0.2, w = 0.22): void {
        const n = Bolt.N, L = a.distanceTo(b), P = this.pts;
        P[0]!.copy(a); P[n - 1]!.copy(b);
        // midpoint displacement: each level halves the step and the jitter
        for (let step = n - 1, amp = L * jag; step > 1; step /= 2, amp *= 0.55) {
            for (let i = step / 2; i < n; i += step) {
                const m = P[i]!.copy(P[i - step / 2]!).lerp(P[i + step / 2]!, 0.5);
                m.x += (Math.random() - 0.5) * amp; m.y += (Math.random() - 0.5) * amp * 0.5; m.z += (Math.random() - 0.5) * amp;
            }
        }
        this.w = w; this.age = 0;
    }
    /** a point part way along the last bolt (for a fork to start from) */
    at(f: number, out: THREE.Vector3): THREE.Vector3 { return out.copy(this.pts[Math.round(f * (Bolt.N - 1))]!); }
    get live(): boolean { return this.age < this.life; }
    update(dt: number): void {
        this.age += dt;
        const u = this.age / this.life;
        // a white flash, then two or three flickers before it's gone
        this.flash.value = u >= 1 ? 0 : this.k.calm ? (1 - u) * 0.55 : (1 - u) * (u < 0.15 ? 1.4 : 0.55 + 0.45 * Math.sign(Math.sin(this.age * 95)));
        this.mesh.visible = this.flash.value > 0.001;
        if (!this.mesh.visible) return;
        const n = Bolt.N, P = this.pts, e = this.k.eye;
        for (let i = 0; i < n; i++) {
            const p = P[i]!, t = tA.copy(P[Math.min(n - 1, i + 1)]!).sub(P[Math.max(0, i - 1)]!);
            const side = tB.copy(e).sub(p).cross(t).normalize().multiplyScalar(this.w * (1 - 0.6 * i / n));
            this.pos.setXYZ(i * 2, p.x - side.x, p.y - side.y, p.z - side.z);
            this.pos.setXYZ(i * 2 + 1, p.x + side.x, p.y + side.y, p.z + side.z);
        }
        this.pos.needsUpdate = true;
    }
}
const tA = new THREE.Vector3(), tB = new THREE.Vector3(), tC = new THREE.Vector3(), tD = new THREE.Vector3();

/** where a bolt lands: a flash on the ground, and short arcs running out from the strike point along it */
function impact(k: Kit): { at(p: THREE.Vector3): void; update(dt: number): void } {
    const flash = k.add(k.sprite(glowTexture(), k.c2.clone().multiplyScalar(1.6), 3, 0));
    const fm = flash.material;
    const arcs = [0, 1, 2].map(() => new Bolt(k, 0.22));
    let age = 9;
    return {
        at(p) {
            flash.position.copy(p).y += 0.4; age = 0;
            const a0 = Math.random() * Math.PI * 2;
            arcs.forEach((b, i) => {
                const a = a0 + i * 2.1 + (Math.random() - 0.5) * 0.8, r = 0.9 + Math.random() * 1.1;
                b.strike(p, tE.set(p.x + Math.cos(a) * r, 0.06 + Math.random() * 0.2, p.z + Math.sin(a) * r), 0.32, 0.07);
            });
        },
        update(dt) {
            age += dt;
            for (const b of arcs) b.update(dt);
            const v = Math.max(0, 1 - age / 0.35) * k.u.uAlpha.value * (k.calm ? 0.4 : 1);
            fm.opacity = v * 0.9;
            flash.scale.setScalar(3 + age * 6);
        },
    };
}
const tE = new THREE.Vector3();

// points on the player's body (head, cheeks, shoulders, hands, hips, feet), and which neighbours static can jump between
const BODY: readonly (readonly [number, number])[] = [[0, 5.35], [0.95, 4.5], [-0.95, 4.5], [1.45, 3.6], [-1.45, 3.6], [1.6, 2.1], [-1.6, 2.1], [0.7, 1.9], [-0.7, 1.9], [0.55, 0.15], [-0.55, 0.15]];
const LINKS: readonly (readonly [number, number])[] = [[0, 1], [0, 2], [1, 3], [2, 4], [3, 5], [4, 6], [3, 7], [4, 8], [7, 9], [8, 10], [1, 2], [7, 8], [5, 7], [6, 8], [3, 4]];

/**
 * static crawling over the player: little arcs jumping between neighbouring points on the body, so the energy always
 * clings to something. Each point sits just in front of the body, on the camera's side, so the arcs are never inside it.
 */
function bodyArcs(k: Kit, n: number, every: number): { update(dt: number): void; near(p: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 } {
    const arcs = Array.from({ length: n }, () => new Bolt(k, 0.13));
    const toward = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
    const point = (i: number, out: THREE.Vector3) => {
        const [x, y] = BODY[i]!;
        toward.set(k.eye.x, 0, k.eye.z).normalize();
        // out from the middle, and towards the camera
        return out.set(x * 1.08 + toward.x * 0.6, y, toward.z * 0.6);
    };
    let next = 0, which = 0;
    return {
        update(dt) {
            if ((next -= dt) <= 0) {
                next = k.calm ? every * 6 : every * (0.5 + Math.random());
                const [i, j] = LINKS[Math.floor(Math.random() * LINKS.length)]!;
                arcs[which]!.strike(point(i, a), point(j, b), 0.35, 0.06);
                which = (which + 1) % n;
            }
            for (const arc of arcs) arc.update(dt);
        },
        /** the point on the body nearest p */
        near(p, out) {
            let best = 0, d = Infinity;
            for (let i = 0; i < BODY.length; i++) { const e = point(i, a).distanceToSquared(p); if (e < d) { d = e; best = i; } }
            return point(best, out);
        },
    };
}

/** tell whoever's listening (the town's sound) that a bolt struck here */
const zap = (k: Kit, p: THREE.Vector3): void => { auraHooks.zap?.(k.a.id, p, k.obj); };

// ---------------------------------------------------------------- the centrepieces
const BUILD: Record<Sig, (k: Kit) => void> = {
    beam(k) {
        // a lighthouse lamp over the head in its little lantern, sweeping two beams round the town
        const Y = 8.8;
        k.add(k.sprite(glowTexture(), k.c1, 3.2), 0, Y, 0);
        k.add(k.sprite(sparkTexture('star'), k.c2.clone().multiplyScalar(1.3), 1.6), 0, Y, 0);
        const cage = k.add(new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.CylinderGeometry(0.75, 0.9, 1.5, 8, 1, true)), k.line(k.c2, 0.8)), 0, Y, 0);
        k.add(new THREE.Mesh(new THREE.ConeGeometry(1.1, 0.8, 8, 1, true), k.basic(k.c2, 0.5)), 0, Y + 1.15, 0);
        const spin = k.add(new THREE.Group(), 0, Y, 0);
        // bright at the lamp, fading out along the beam, softest at its outline
        const fs = `${uHead()} varying vec2 vUv; varying float vEdge;
void main(){ float y = clamp(vUv.y, 0.0, 1.0); float v = spow(y, 1.6) * (0.75 + 0.25 * sin(y * 30.0 - uT * 6.0)) * (1.0 - 0.7 * spow(vEdge, 2.0));
gl_FragColor = vec4(mix(uCol2, uCol, y), v * 0.45 * uAlpha); }`;
        for (const side of [1, -1]) {
            const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 2.4, 16, 20, 1, true), k.shader(fs, EDGE_VS));
            cone.rotation.z = side * Math.PI / 2; cone.position.x = side * 8.2;
            spin.add(cone);
        }
        k.tick((t) => { spin.rotation.y = t * 1.1; cage.rotation.y = t * 0.3; });
    },
    carousel(k) {
        // a little merry-go-round of stars on poles, rising and falling under a striped canopy ringed with bulbs
        const top = k.add(new THREE.Group(), 0, 0, 0);
        const n = 8, poleGeo = new THREE.CylinderGeometry(0.05, 0.05, 6.5, 6);
        const stars: THREE.Sprite[] = [];
        for (let i = 0; i < n; i++) {
            const a = i / n * Math.PI * 2, x = Math.cos(a) * 3.6, z = Math.sin(a) * 3.6;
            const pole = new THREE.Mesh(poleGeo, k.basic(i % 2 ? k.c2 : k.c1, 0.5)); pole.position.set(x, 3.6, z); top.add(pole);
            const s = k.sprite(sparkTexture('star'), i % 2 ? k.c2 : k.c1, 1.4, 1, i / n); s.position.set(x, 3, z); top.add(s); stars.push(s);
        }
        const canopy = new THREE.LineSegments(new THREE.WireframeGeometry(new THREE.ConeGeometry(4.4, 1.8, 16, 1, true)), k.line(k.c1, 0.8, 0));
        canopy.position.y = 7.6; top.add(canopy);
        const rim = new THREE.Line(circle(4.4), k.line(k.c2, 0.9, 0.5)); rim.position.y = 6.7; top.add(rim);
        // bulbs round the rim, the light chasing round them
        top.add(k.points(24, `float a = seed.x * TAU; p = vec3(cos(a) * 4.4, 6.7, sin(a) * 4.4);
float on = uCalm > 0.5 ? 0.7 : step(0.5, fract(seed.x * 6.0 - uT * 1.2)); vA = 0.35 + 0.65 * on; sz = 0.6 + 0.3 * on; vC = mix(uCol, uCol2, step(0.5, fract(seed.x * 12.0))) * (1.0 + on * 0.5);`, sparkTexture('dot'), 0.7, true));
        k.tick((t) => { top.rotation.y = t * 0.5; stars.forEach((s, i) => { s.position.y = 3 + Math.sin(t * 2 + i * 1.7) * 1.1; }); });
    },
    fireworks(k) {
        // rockets climbing from the shoulders and bursting over the head, one after another, each its own colour
        k.add(k.points(260, `
float shell = floor(seed.x * 4.0); float cyc = uT * 0.4 + shell * 0.25; float ph = fract(cyc); float id = floor(cyc) + shell * 7.0;
vec3 c0 = vec3(sin(id * 12.9) * 4.5, 12.0 + sin(id * 4.1) * 1.5, cos(id * 7.3) * 4.5);
if (ph < 0.2) {
    float r = ph / 0.2; vec3 s0 = vec3(c0.x * 0.25, 6.5, c0.z * 0.25);
    p = mix(s0, c0, 1.0 - (1.0 - r) * (1.0 - r)) - normalize(c0 - s0) * seed.w * 1.4;
    vA = step(seed.y, 0.3) * (1.0 - seed.w); sz = 0.45; vC = mix(uCol, vec3(1.0), 0.5) * uBright * 0.8;
} else {
    float q = (ph - 0.2) / 0.8;
    float th = seed.z * TAU, ph2 = acos(clamp(2.0 * seed.w - 1.0, -1.0, 1.0)); vec3 d = vec3(sin(ph2) * cos(th), cos(ph2), sin(ph2) * sin(th));
    float e = 1.0 - spow(1.0 - min(1.0, q * 2.4), 3.0);
    p = c0 + d * e * 5.0 - vec3(0.0, q * q * 4.0, 0.0);
    float crackle = uCalm > 0.5 ? 1.0 : 0.6 + 0.4 * sin(uT * 22.0 + seed.z * 50.0);
    vA = smoothstep(0.0, 0.03, q) * (1.0 - q) * mix(1.0, crackle, step(0.5, q)); sz = 1.1 - q * 0.6;
    vC = (fract(id * 0.37) > 0.5 ? uCol : uCol2) * (1.0 + (1.0 - q) * 0.9);
}`, sparkTexture('spark'), 1.1));
    },
    serpent(k) {
        // a sea serpent of light, swimming round the player and diving through the ground (its body one draw: a sphere
        // a segment, shading from the first colour at the head to the second at the tail)
        const n = Math.round(22 + 10 * k.detail);
        const body = k.add(new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 8), k.basic(new THREE.Color(1, 1, 1), 0.5), n));
        body.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        for (let i = 0; i < n; i++) body.setColorAt(i, new THREE.Color().copy(k.c1).lerp(k.c2, i / n));
        // (it swims anywhere within a few metres of the player)
        body.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 3.2, 0), 9);
        const seg = new THREE.Object3D();
        const fin = new THREE.Mesh(new THREE.ConeGeometry(0.35, 1.2, 4), k.basic(k.c2, 0.7));
        const eyes = [k.add(k.sprite(glowTexture(), k.c2.clone().multiplyScalar(1.5), 0.9)), k.add(k.sprite(glowTexture(), k.c2.clone().multiplyScalar(1.5), 0.9)), k.add(fin)];
        const p = new THREE.Vector3(), q = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), side = new THREE.Vector3(), fwd = new THREE.Vector3(0, 0, 1), dir = new THREE.Vector3();
        const at = (s: number, out: THREE.Vector3) => out.set(Math.cos(s) * 5, 3.2 + Math.sin(s * 2.5) * 3.4, Math.sin(s) * 5);
        k.tick((t) => {
            at(t * 0.9 + 0.08, p); at(t * 0.9, q);
            for (let i = 0; i < n; i++) {
                at(t * 0.9 - i * 0.12, seg.position);
                // the head is longer than it is tall, and faces the way it swims
                if (i === 0) { seg.scale.set(0.95, 0.75, 1.25); seg.quaternion.setFromUnitVectors(fwd, dir.copy(p).sub(q).normalize()); }
                else { seg.scale.setScalar(0.85 * (1 - i / n * 0.75)); seg.quaternion.identity(); }
                seg.updateMatrix();
                body.setMatrixAt(i, seg.matrix);
            }
            body.instanceMatrix.needsUpdate = true;
            side.copy(q).sub(p).cross(up).normalize().multiplyScalar(0.4);
            eyes[0]!.position.copy(p).add(side).y += 0.3; eyes[1]!.position.copy(p).sub(side).y += 0.3;
            at(t * 0.9 - 0.36, fin.position); fin.position.y += 0.9;
        });
    },
    sun(k) {
        // a blazing sun over the head, two crowns of rays turning against each other, swelling on the beat
        k.add(k.sprite(glowTexture(), k.c1, 9, 0.9), 0, 10, 0);
        const rays = k.add(k.sprite(emblemTexture('rays'), k.c2, 11, 0.85), 0, 10, 0);
        const rays2 = k.add(k.sprite(emblemTexture('rays'), k.c1, 7.5, 0.7), 0, 10, 0);
        k.add(k.sprite(glowTexture(), k.c2.clone().multiplyScalar(1.5), 3.6), 0, 10, 0);
        // flares licking off it
        k.add(k.points(70, `float ph = fract(uT * 0.35 + seed.x); float a = seed.z * TAU; vec3 d = vec3(cos(a), (seed.w - 0.5) * 1.4, sin(a));
p = vec3(0.0, 10.0, 0.0) + normalize(d) * (2.0 + ph * 4.5); vA = sin(ph * 3.14159); sz = 0.9 - ph * 0.5; vC = mix(uCol2, uCol, ph) * 1.3;`, sparkTexture('spark'), 1.0));
        k.tick((t) => { const b = k.u.uBeat.value; rays.material.rotation = t * 0.3; rays2.material.rotation = -t * 0.2; rays.scale.setScalar(11 + b * 1.4); });
    },
    crown(k) {
        // a floating crown with gems, turning over the head, a little light falling from it
        const g = k.add(new THREE.Group(), 0, 7.9, 0);
        const gold = k.basic(k.c1, 0.9, null, 0);
        // (two bands, laid flat: Object3D.add hands back the parent, so set each band's own rotation)
        for (const [r, y] of [[0.12, 0], [0.06, 0.45]] as const) {
            const band = new THREE.Mesh(new THREE.TorusGeometry(1.15, r, 8, 32), gold);
            band.rotation.x = Math.PI / 2; band.position.y = y; g.add(band);
        }
        const gems: THREE.Sprite[] = [];
        for (let i = 0; i < 7; i++) {
            const a = i / 7 * Math.PI * 2;
            const spike = new THREE.Mesh(new THREE.ConeGeometry(0.22, 1.1, 6), gold);
            spike.position.set(Math.cos(a) * 1.15, 0.55, Math.sin(a) * 1.15); g.add(spike);
            const gem = k.sprite(glowTexture(), i % 2 ? k.c2 : k.c1, 0.8, 1, i / 7); gem.position.set(Math.cos(a) * 1.15, 1.2, Math.sin(a) * 1.15); g.add(gem); gems.push(gem);
        }
        k.add(k.sprite(glowTexture(), k.c1, 4, 0.35, 0), 0, 8.3, 0);
        k.add(k.points(40, `float ph = fract(uT * 0.3 + seed.x); float a = seed.z * TAU; p = vec3(cos(a) * 1.15, 7.9 - ph * 2.0, sin(a) * 1.15); vA = (1.0 - ph) * 0.8; sz = 0.4;`, sparkTexture('star'), 0.7));
        k.tick((t) => {
            g.rotation.y = t * 0.7; g.position.y = 7.9 + Math.sin(t * 1.8) * 0.15;
            gems.forEach((s, i) => s.scale.setScalar(0.8 + (k.calm ? 0 : 0.3 * Math.max(0, Math.sin(t * 3 + i * 0.9)))));
        });
    },
    nebula(k) {
        // clouds of stars turning slowly behind the player
        const b = k.back(0, 6, 2.8);
        const layers = [k.sprite(emblemTexture('nebula'), k.c1, 10, 0.45), k.sprite(emblemTexture('nebula'), k.c2, 8, 0.4), k.sprite(emblemTexture('nebula'), k.c1.clone().lerp(k.c2, 0.5), 12, 0.22)];
        for (const s of layers) b.add(s);
        b.add(k.points(130, `float a = seed.x * TAU + uT * 0.1 * (seed.w - 0.5); float r = 1.0 + seed.y * 6.0; p = vec3(cos(a) * r, sin(a) * r * 0.7, seed.z - 0.5); vA = 0.4 + 0.6 * sin(uT * 3.0 + seed.z * 30.0); sz = 0.4 + seed.w * 0.6;`, sparkTexture('star'), 0.9));
        k.tick((t) => { layers.forEach((s, i) => { s.material.rotation = t * (0.05 + i * 0.03) * (i % 2 ? -1 : 1); }); });
    },
    anvil(k) {
        // a hammer striking a star over the head, throwing sparks every blow
        const star = k.add(k.sprite(sparkTexture('star'), k.c1, 3.2, 1, 0), 0, 10, 0);
        const flash = k.add(k.sprite(glowTexture(), k.c2, 4.5, 0.8), 0, 10, 0);
        k.add(k.sprite(glowTexture(), k.c1, 7, 0.3), 0, 10, 0);
        const arm = k.add(new THREE.Group(), 1.8, 10.4, 0);
        const head = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.4, 0.7), k.basic(k.c2, 0.9)); head.position.set(0, 2.4, 0); head.rotation.z = Math.PI / 2;
        const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 2.4, 6), k.basic(k.c1, 0.6)); handle.position.y = 1.2;
        arm.add(head, handle);
        k.add(k.points(140, `float ph = fract(uT * 0.8); float th = seed.z * TAU; vec3 d = normalize(vec3(cos(th), seed.y * 1.6 - 0.2, sin(th)));
p = vec3(0.0, 10.0, 0.0) + d * ph * (3.0 + seed.w * 4.0) - vec3(0.0, ph * ph * 6.0, 0.0); vA = (1.0 - ph) * step(seed.x, 0.95); sz = 0.6 + (1.0 - ph) * 0.6; vC = mix(uCol, uCol2, seed.w) * 1.4;`, sparkTexture('spark'), 0.8));
        k.tick((t) => {
            const ph = (t * 0.8) % 1;
            arm.rotation.z = ph < 0.15 ? 1.1 * (1 - ph / 0.15) - 0.15 : -0.15 + 1.25 * Math.min(1, (ph - 0.15) / 0.85);
            arm.rotation.z = Math.PI / 2 - arm.rotation.z;
            // the flash on each blow (a soft glow, not a flash, when calm)
            flash.material.opacity *= k.calm ? 0.35 : Math.max(0, 1 - ph * 4);
            star.scale.setScalar(3.2 + (k.calm ? 0 : Math.max(0, 1 - ph * 5) * 1.5));
        });
    },
    moon(k) {
        // a great crescent moon behind the head, stars twinkling round it
        const b = k.back(0, 8.6, 2);
        const moon = k.sprite(emblemTexture('moon'), k.c2, 7.5); b.add(moon);
        b.add(k.sprite(glowTexture(), k.c1, 12, 0.5));
        b.add(k.points(70, `float a = seed.x * TAU; float r = 3.5 + seed.y * 3.5; p = vec3(cos(a) * r, sin(a) * r * 0.8, 0.1); vA = spow(0.5 + 0.5 * sin(uT * (1.5 + seed.w * 3.0) + seed.z * 20.0), 3.0); sz = 0.5 + seed.w;`, sparkTexture('star'), 0.9));
        k.tick((t) => { moon.material.rotation = Math.sin(t * 0.5) * 0.15; });
    },
    gears(k) {
        // clockwork turning behind the shoulders, the teeth meeting
        const b = k.back(0, 6.4, 1.8, true);
        const specs: [number, number, number, number, number][] = [[1.9, 14, 0, -0.6, 1], [1.2, 9, 2.75, 1.1, -14 / 9], [1.0, 7, -2.6, 1.3, -2]];
        const gs = specs.map(([r, teeth, x, y, sp], i) => {
            const m = new THREE.Mesh(new THREE.ShapeGeometry(gearShape(r, teeth)), k.basic(i % 2 ? k.c2 : k.c1, 0.75));
            m.position.set(x, y, 0); b.add(m);
            m.userData.sp = sp;
            return m;
        });
        b.add(k.sprite(glowTexture(), k.c1, 8, 0.4));
        k.tick((t) => { gs.forEach((g) => { g.rotation.z = t * 0.6 * (g.userData.sp as number); }); });
    },
    flower(k) {
        // a huge flower opening and closing under the player's feet, pollen drifting up from it
        // (each ring of petals is one draw: the petals turn round it, and all of them open together)
        const rings: [number, number, number, THREE.Color][] = [[12, 4.2, 1.6, k.c1], [8, 2.8, 1.2, k.c2]];
        const petals = rings.map(([n, len, w, col], ri) => {
            const m = k.add(new THREE.InstancedMesh(new THREE.ShapeGeometry(petalShape(len, w)), k.basic(col, 0.55), n), 0, 0.15 + ri * 0.1, 0);
            m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            m.boundingSphere = new THREE.Sphere(new THREE.Vector3(), len + 0.5);
            return m;
        });
        const petal = new THREE.Object3D(), turn = new THREE.Quaternion(), open = new THREE.Quaternion(), yAxis = new THREE.Vector3(0, 1, 0), xAxis = new THREE.Vector3(1, 0, 0);
        k.add(k.sprite(glowTexture(), k.c2, 5, 0.8), 0, 0.6, 0);
        k.add(k.points(60, `float ph = fract(uT * 0.12 + seed.x); float a = seed.z * TAU + ph * 2.0; float r = 1.6 + seed.w * 2.6; p = vec3(cos(a) * r, 0.5 + ph * 9.0, sin(a) * r); vA = sin(ph * 3.14159) * 0.9; sz = 0.4 + seed.y * 0.3;`, sparkTexture('dot'), 0.6));
        k.tick((t) => {
            const o = 0.5 + 0.5 * Math.sin(t * 0.7);
            petals.forEach((m, ri) => {
                const n = m.count;
                open.setFromAxisAngle(xAxis, -Math.PI / 2 + (0.25 + o * 0.55) * (ri ? 1.6 : 1));
                for (let i = 0; i < n; i++) {
                    petal.quaternion.multiplyQuaternions(turn.setFromAxisAngle(yAxis, i / n * Math.PI * 2 + ri * 0.3), open);
                    petal.updateMatrix();
                    m.setMatrixAt(i, petal.matrix);
                }
                m.instanceMatrix.needsUpdate = true;
            });
        });
    },
    galaxy(k) {
        // a spiral galaxy turning round the player, its bright core behind them
        k.add(k.points(900, `float arm = floor(seed.x * 3.0); float r = 2.2 + spow(seed.y, 0.6) * 10.0; float a = arm * TAU / 3.0 + r * 0.45 + uT * (0.35 - r * 0.012) + (seed.z - 0.5) * 0.6;
p = vec3(cos(a) * r, 1.1 + r * 0.06 + (seed.w - 0.5) * (1.2 - r * 0.06), sin(a) * r); vA = 0.35 + 0.65 * (1.0 - seed.y); sz = 0.35 + (1.0 - seed.y) * 0.9;
vC = mix(uCol2, uCol, seed.y) * (1.6 - seed.y); if (uRain > 0.5) vC = hue(fract(seed.y * 0.8 + uT * 0.05 + arm * 0.33)) * uBright;`, sparkTexture('dot'), 0.9));
        const b = k.back(0, 3.6, 2);
        b.add(k.sprite(glowTexture(), k.c2, 7, 0.9, 0.1));
        b.add(k.sprite(glowTexture(), k.c1, 12, 0.35, 0.6));
    },
    eye(k) {
        // a great eye over the head, always looking at you, blinking now and then
        const eye = k.add(k.sprite(emblemTexture('eye'), k.c1, 6.5, 1, 0), 0, 11, 0);
        const glow = k.add(k.sprite(glowTexture(), k.c2, 10, 0.5, 0.5), 0, 11, 0);
        const cubes = new THREE.Group(); k.add(cubes, 0, 11, 0);
        const geo = new THREE.EdgesGeometry(new THREE.BoxGeometry(0.6, 0.6, 0.6));
        for (let i = 0; i < 6; i++) { const c = new THREE.LineSegments(geo, k.line(i % 2 ? k.c1 : k.c2, 1, i / 6)); const a = i / 6 * Math.PI * 2; c.position.set(Math.cos(a) * 4.2, 0, Math.sin(a) * 4.2); cubes.add(c); }
        k.tick((t) => {
            const open = k.calm || Math.abs(Math.sin(t * 0.35)) > 0.04 ? 1 : 0.1;
            eye.scale.set(6.5, 6.5 * open, 1);
            glow.scale.setScalar(10 + k.u.uBeat.value * 1.5);
            cubes.rotation.y = t * 0.6; cubes.rotation.x = Math.sin(t * 0.3) * 0.4; cubes.children.forEach((c, i) => { c.rotation.set(t * (1 + i * 0.2), t, 0); });
        });
    },
    hourglass(k) {
        // an hourglass over the head, sand of light running down, turning over when it's empty
        const g = k.add(new THREE.Group(), 0, 10, 0);
        const glass = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.LatheGeometry([0, 1.6, 1.7, 1.2, 0.25, 0.25, 1.2, 1.7, 1.6, 0].map((r, i) => new THREE.Vector2(Math.max(0.01, r), -2.2 + i * 0.49)), 10), 1), k.line(k.c2, 0.9, 0));
        g.add(glass);
        for (const y of [-2.3, 2.3]) { const d = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 1.9, 0.18, 24), k.basic(k.c1, 0.8, null, 0.5)); d.position.y = y; g.add(d); }
        g.add(k.points(160, `float ph = fract(uT * 0.25 + seed.x); p = vec3((seed.z - 0.5) * 0.12, 0.3 - ph * 2.0, (seed.w - 0.5) * 0.12); if (seed.y > 0.55) { float a = seed.z * TAU, r = sqrt(seed.w) * 1.2; p = vec3(cos(a) * r, -1.9 + (1.0 - r / 1.2) * 0.8 * fract(uT * 0.125), sin(a) * r); } vA = 0.9; sz = 0.5;`, sparkTexture('dot'), 0.6));
        g.add(k.sprite(glowTexture(), k.c1, 5, 0.4, 0.2));
        k.tick((t) => { const c = (t / 8) % 1; g.rotation.z = c > 0.9 ? (c - 0.9) * 10 * Math.PI : 0; g.rotation.y = t * 0.3; });
    },
    blackhole(k) {
        // a black sphere that eats the light round it, a glowing disc pouring in and jets out of its poles
        // (normal blending: additive light can't be black)
        const Y = 11.5;
        const core = new THREE.Mesh(new THREE.SphereGeometry(2.1, 32, 20), k.fade(new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true })));
        core.renderOrder = 4;
        k.add(core, 0, Y, 0);
        const tilt = k.add(new THREE.Group(), 0, Y, 0);
        tilt.rotation.x = 0.35;
        const disc = new THREE.Mesh(new THREE.RingGeometry(2.4, 7.5, 96, 1), k.shader(`${uHead()} varying vec2 vUv;
void main(){ vec2 p = vUv * 2.0 - 1.0; float r = length(p); float a = atan(p.y, p.x); float sw = sin(a * 5.0 + r * 18.0 - uT * 4.0) * 0.5 + 0.5;
float v = smoothstep(1.0, 0.35, r) * smoothstep(0.25, 0.32, r) * (0.45 + 0.55 * sw); vec3 c = mix(uCol2, uCol, r) * (1.6 - r);
if (uRain > 0.5) c = hue(fract(a / 6.283 + uT * 0.1)) * uBright; gl_FragColor = vec4(c, v * uAlpha * uK); }`, UV_VS, 0.8));
        disc.rotation.x = -Math.PI / 2;
        tilt.add(disc);
        const jetFs = `${uHead()} varying vec2 vUv; void main(){ float y = clamp(vUv.y, 0.0, 1.0); float v = spow(y, 2.0) * (0.6 + 0.4 * sin(y * 30.0 + uT * 8.0)); gl_FragColor = vec4(mix(uCol, uCol2, y), v * uAlpha * uK); }`;
        for (const s of [1, -1]) {
            const jet = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 1.1, 8, 16, 1, true), k.shader(jetFs, UV_VS, 0.5));
            jet.position.y = s * 6; if (s > 0) jet.rotation.x = Math.PI;
            tilt.add(jet);
        }
        const lens = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.06, 8, 64), k.basic(k.c2, 1, null, 0.3));
        k.add(lens, 0, Y, 0);
        // the bright ring round the hole always faces the camera
        const q = new THREE.Quaternion();
        lens.onBeforeRender = (_r, _s, cam) => { lens.parent!.getWorldQuaternion(q); lens.quaternion.copy(q.invert().multiply(cam.quaternion)); lens.updateMatrixWorld(); };
        k.add(k.points(260, `float ph = fract(uT * 0.3 + seed.x); float a = seed.z * TAU + ph * 9.0; float r = mix(12.0, 2.2, spow(ph, 0.7)); p = vec3(cos(a) * r, 11.5 + (seed.y - 0.5) * r * 0.3, sin(a) * r); vA = smoothstep(0.0, 0.2, ph) * (1.0 - smoothstep(0.85, 1.0, ph)); sz = 0.4 + ph * 0.6;`, sparkTexture('spark'), 0.8));
        k.tick((t) => { disc.rotation.z = t * 0.3; });
    },
    cube(k) {
        // a cube of the Rift turning round the player, glitching in and out
        const geo = new THREE.EdgesGeometry(new THREE.BoxGeometry(6, 6, 6));
        const main = k.add(new THREE.LineSegments(geo, k.line(k.c1, 1, 0)), 0, 4, 0);
        const ghosts = [k.add(new THREE.LineSegments(geo, k.line(new THREE.Color(3, 0, 0.6), 0.6)), 0, 4, 0), k.add(new THREE.LineSegments(geo, k.line(new THREE.Color(0, 2.5, 2.5), 0.6)), 0, 4, 0)];
        k.tick((t) => {
            main.rotation.set(t * 0.4, t * 0.6, 0);
            const g = !k.calm && Math.sin(t * 13) > 0.85 ? 0.35 : 0.04;
            ghosts.forEach((c, i) => { c.rotation.copy(main.rotation); c.position.set((i ? g : -g), 4 + (i ? -g : g) * 0.5, 0); });
        });
    },
    fang(k) {
        // a red moon behind the head, and claw marks torn across it
        const b = k.back(0, 8.6, 2, true);
        b.add(k.sprite(emblemTexture('moon'), k.c1, 6));
        b.add(k.sprite(glowTexture(), k.c1, 10, 0.6));
        const claws = new THREE.Group(); claws.position.z = 0.2; b.add(claws);
        const mats = [0, 1, 2].map((i) => {
            const m = k.basic(k.c2, 0);
            const s = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 5.5), m); s.position.x = (i - 1) * 0.9; s.rotation.z = 0.6; claws.add(s);
            return m;
        });
        k.tick((t) => { const ph = (t * 0.5) % 1; claws.scale.y = k.calm ? 1 : Math.min(1, ph * 8); mats.forEach((m) => { m.opacity = (k.calm ? 0.5 : Math.max(0, 1 - ph * 2.5) * 0.9) * k.u.uAlpha.value; }); });
    },
    clouds(k) {
        // a raincloud over the head, pouring down, lit from inside now and then
        for (let i = 0; i < 3; i++) k.add(k.sprite(emblemTexture('nebula'), k.c2.clone().multiplyScalar(0.5), 7 - i, 0.8), (i - 1) * 1.6, 10 + (i % 2) * 0.4, 0);
        const flash = k.add(k.sprite(glowTexture(), k.c2.clone().multiplyScalar(1.4), 7, 0), 0, 10, 0);
        k.add(k.points(260, `float ph = fract(uT * 1.4 + seed.x); p = vec3((seed.z - 0.5) * 5.0, 9.5 - ph * 9.5, (seed.w - 0.5) * 3.0); vA = 0.8 * smoothstep(0.0, 0.5, p.y); sz = 0.6;`, sparkTexture('spark'), 0.7));
        k.tick((t) => { const ph = (t * 0.23) % 1; flash.material.opacity = k.calm ? 0 : (ph < 0.06 ? (1 - ph / 0.06) * 0.8 : 0) * k.u.uAlpha.value; });
    },
    ribbon(k) {
        // ribbons of the northern lights hanging over the player, rippling
        const fs = `${uHead()} varying vec2 vUv;
void main(){ float x = clamp(vUv.x, 0.0, 1.0), y = clamp(vUv.y, 0.0, 1.0); float w = 0.5 + 0.5 * sin(x * 18.0 + uT * 1.5 + sin(x * 7.0 - uT) * 2.0);
float v = smoothstep(0.0, 0.3, y) * spow(1.0 - y, 1.5) * (0.4 + 0.6 * w) * smoothstep(0.0, 0.1, x) * smoothstep(1.0, 0.9, x);
gl_FragColor = vec4(mix(uCol, uCol2, y + 0.2 * sin(x * 9.0 + uT)), v * 0.8 * uAlpha); }`;
        const ribbons = [0, 1].map((i) => {
            const geo = new THREE.PlaneGeometry(1, 1, 48, 1);
            const m = new THREE.Mesh(geo, k.shader(fs));
            m.frustumCulled = false;   // bent every frame: its bounds don't follow
            k.add(m, 0, 6.5 + i * 1.2, 0);
            m.userData.base = geo.attributes.position!.array.slice();
            return m;
        });
        k.tick((t) => ribbons.forEach((m, j) => {
            const pos = m.geometry.attributes.position as THREE.BufferAttribute, base = m.userData.base as Float32Array;
            for (let i = 0; i < pos.count; i++) {
                const u = base[i * 3]! + 0.5, a = -1.2 + u * 2.4 + j * 0.5, r = 6 + j * 1.2 + Math.sin(u * 7 + t * 0.9) * 0.6;
                pos.setXYZ(i, Math.sin(a) * r, base[i * 3 + 1]! * 5 + Math.sin(u * 5 + t) * 0.6, -Math.cos(a) * r + 2);
            }
            pos.needsUpdate = true;
        }));
    },
    snowflake(k) {
        // a giant turning snowflake, in a snow globe round the player
        const flake = k.add(k.sprite(emblemTexture('flake'), k.c1, 5), 0, 9.6, 0);
        const globe = k.add(new THREE.Mesh(new THREE.SphereGeometry(5, 32, 20), k.shader(shellFs(), EDGE_VS, 0.2)), 0, 4.6, 0);
        (globe.material as THREE.ShaderMaterial).side = THREE.FrontSide;
        k.add(k.points(150, `float ph = fract(uT * 0.15 + seed.x); float a = seed.z * TAU + ph * 2.0; float r = 1.4 + sqrt(seed.w) * 3.0; p = vec3(cos(a) * r, 8.5 - ph * 8.5, sin(a) * r); vA = 0.8; sz = 0.5 + seed.y * 0.5;`, sparkTexture('flake'), 0.9));
        k.tick((t) => { flake.material.rotation = t * 0.4; });
    },
    comet(k) {
        // a comet circling overhead with a long tail
        k.add(k.points(200, `float lag = seed.x; float tt = uT * 0.9 - lag * 1.6; float a = tt; p = vec3(cos(a) * 6.0, 9.5 + sin(tt * 2.0) * 1.2, sin(a) * 6.0) + (seed.yzw - 0.5) * lag * 1.2;
vA = spow(1.0 - lag, 1.6); sz = 0.3 + spow(1.0 - lag, 4.0) * 1.5; vC = mix(uCol * 1.6, uCol2, lag);`, sparkTexture('dot'), 1.0));
    },
    tesseract(k) {
        // Everything At Once: every aura at the same time. A four-dimensional cube turning through itself over the
        // head, and round the player a carousel of the other auras' emblems (a moon, a sun, a snowflake, an eye, a
        // gear, a heart, a star, a petal), each in its own colour; every few beats they all flare together.
        const Y = 11.6;
        const verts: number[][] = [];
        for (let i = 0; i < 16; i++) verts.push([i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1, i & 8 ? 1 : -1]);
        const edges: [number, number][] = [];
        for (let i = 0; i < 16; i++) for (let b = 0; b < 4; b++) { const j = i ^ (1 << b); if (i < j) edges.push([i, j]); }
        const geo = new THREE.BufferGeometry(); const pos = new Float32Array(edges.length * 6);
        geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 10);
        const lines = k.add(new THREE.LineSegments(geo, k.line(k.c1, 1, 0)), 0, Y, 0);
        const lines2 = k.add(new THREE.LineSegments(geo, k.line(k.c2, 0.5, 0.5)), 0, Y, 0);
        lines2.scale.setScalar(1.06);
        const core = k.add(k.sprite(glowTexture(), k.c1, 5, 0.9, 0.2), 0, Y, 0);
        k.add(k.sprite(sparkTexture('star'), k.c2, 2.2, 1, 0.7), 0, Y, 0);
        const P = verts.map(() => new THREE.Vector3());
        // the carousel of emblems
        const kinds: (Emblem | 'star' | 'petal')[] = ['moon', 'rays', 'flake', 'eye', 'gear', 'heart', 'star', 'petal'];
        const ring = k.add(new THREE.Group(), 0, 8.4, 0);
        ring.rotation.set(0.18, 0, -0.12);
        const hsl = new THREE.Color();
        const marks = kinds.map((kind, i) => {
            const s = k.sprite(kind === 'star' || kind === 'petal' ? sparkTexture(kind) : emblemTexture(kind), hsl.setHSL(i / kinds.length, 1, 0.5).clone().multiplyScalar(k.u.uBright.value * 0.8), 2.1, 1, i / kinds.length);
            ring.add(s);
            return s;
        });
        k.tick((t) => {
            const a = t * 0.5, b = t * 0.3, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
            verts.forEach(([x, y, z, w], i) => {
                const x1 = x! * ca - w! * sa, w1 = x! * sa + w! * ca;
                const y1 = y! * cb - z! * sb, z1 = y! * sb + z! * cb;
                const s = 2.6 / (2.6 - w1 * 0.9);
                P[i]!.set(x1 * s * 1.15, y1 * s * 1.15, z1 * s * 1.15);
            });
            edges.forEach(([i, j], e) => { const p = P[i]!, q = P[j]!; pos.set([p.x, p.y, p.z, q.x, q.y, q.z], e * 6); });
            geo.attributes.position!.needsUpdate = true;
            lines.rotation.y = t * 0.2; lines2.rotation.y = t * 0.2;
            // every fourth beat the chord: everything flares at once (not when calm)
            const chord = k.calm ? 0 : Math.max(0, 1 - ((t * 0.75 / 4) % 1) * 5);
            core.scale.setScalar(5 + chord * 3);
            ring.rotation.y = t * 0.35;
            marks.forEach((s, i) => {
                const ang = i / marks.length * Math.PI * 2, r = 4.6 + chord * 0.9;
                s.position.set(Math.cos(ang) * r, Math.sin(t * 1.3 + i * 0.8) * 0.45, Math.sin(ang) * r);
                s.scale.setScalar(2.1 + chord * 1.1);
                s.material.rotation = t * (i % 2 ? 0.4 : -0.4);
            });
        });
    },
    shards(k) {
        // shards of ice turning slowly round the player
        const geo = new THREE.OctahedronGeometry(0.6, 0);
        const g = k.add(new THREE.Group(), 0, 0, 0);
        for (let i = 0; i < 9; i++) {
            const m = new THREE.Mesh(geo, k.basic(i % 2 ? k.c1 : k.c2, 0.75));
            const a = i / 9 * Math.PI * 2;
            m.position.set(Math.cos(a) * 3.3, 1.5 + (i % 3) * 2.2, Math.sin(a) * 3.3);
            m.scale.set(0.6, 1.8 + (i % 2), 0.6);
            g.add(m);
        }
        k.tick((t) => { g.rotation.y = t * 0.25; g.children.forEach((m, i) => { m.rotation.y = t * (1 + i * 0.1); m.position.y = 1.5 + (i % 3) * 2.2 + Math.sin(t + i) * 0.3; }); });
    },
    orrery(k) {
        // the planets on their rings round the player, the sun glowing behind them
        const sun = k.back(0, 4.2, 1.6);
        sun.add(k.sprite(glowTexture(), k.c1, 6, 0.9, 0));
        sun.add(k.sprite(emblemTexture('rays'), k.c2, 8, 0.4, 0.5));
        const rings = [3.2, 4.4, 5.6, 7].map((r, i) => {
            const piv = k.add(new THREE.Group(), 0, 4, 0);
            piv.rotation.set(0.3 * Math.sin(i * 2.1), 0, 0.35 * Math.cos(i * 1.3));
            piv.add(new THREE.Line(circle(r), k.line(i % 2 ? k.c2 : k.c1, 0.55, i / 4)));
            const planet = new THREE.Mesh(new THREE.SphereGeometry(0.28 + i * 0.08, 12, 8), k.basic(i % 2 ? k.c1 : k.c2, 1, null, i / 4 + 0.1));
            planet.position.x = r; const hold = new THREE.Group(); hold.add(planet); piv.add(hold);
            if (i === 2) { const ring = new THREE.Mesh(new THREE.RingGeometry(0.6, 0.85, 32), k.basic(k.c2, 0.6)); ring.rotation.x = 1.2; planet.add(ring); }
            hold.userData.sp = 1.2 / (i + 1);
            return hold;
        });
        k.tick((t) => { rings.forEach((h) => { h.rotation.y = t * (h.userData.sp as number); }); });
    },
    angel(k) {
        // great wings of light, feathers falling and light pouring down from the sky
        const wmat = k.basic(k.c1.clone().lerp(k.c2, 0.3).multiplyScalar(0.6), 0.85, wingTexture());
        const wings: THREE.Group[] = [];
        for (const side of [-1, 1]) for (let layer = 0; layer < 3; layer++) {
            const piv = k.add(new THREE.Group(), side * 0.6, 5 - layer * 0.5, -1 - layer * 0.1);
            const w = new THREE.Mesh(new THREE.PlaneGeometry(9 - layer * 2, 4.5 - layer), wmat);
            w.position.x = side * (4.5 - layer); if (side < 0) w.scale.x = -1; w.rotation.z = side * (0.45 - layer * 0.35);
            piv.add(w); piv.userData.side = side; piv.userData.layer = layer; wings.push(piv);
        }
        // the light from above: lit at its outline, so it doesn't fog the player inside it
        const fs = `${uHead()} varying vec2 vUv; varying float vEdge; void main(){ float v = clamp(vUv.y, 0.0, 1.0) * 0.35 * (0.7 + 0.3 * sin(vUv.x * 40.0 + uT)) * mix(0.25, 1.0, vEdge); gl_FragColor = vec4(uCol2, v * uAlpha); }`;
        k.add(new THREE.Mesh(new THREE.CylinderGeometry(1, 5, 26, 32, 1, true), k.shader(fs, EDGE_VS)), 0, 13, 0);
        k.add(k.points(80, `float ph = fract(uT * 0.08 + seed.x); p = vec3((seed.z - 0.5) * 9.0 + sin(ph * 12.0 + seed.w * 6.0) * 0.8, 12.0 - ph * 12.0, (seed.w - 0.5) * 6.0); vA = sin(ph * 3.14159); sz = 0.8;`, sparkTexture('petal'), 1.0));
        const wo = wmat.opacity;
        k.tick((t) => wings.forEach((w) => {
            wmat.opacity = wo * k.u.uAlpha.value * wingSee(k.eye); w.rotation.y = (w.userData.side as number) * (0.35 + (k.calm ? 0.06 : 0.22) * Math.sin(t * 1.1 - (w.userData.layer as number) * 0.3)); }));
    },
    tear(k) {
        // a tear in the town behind the player: a jagged crack with the colours of everything pouring through
        const s = new THREE.Shape(); const H = 14, pts: [number, number][] = [];
        for (let i = 0; i <= 12; i++) pts.push([Math.sin(i / 12 * Math.PI) * (1.6 + (i % 2) * 0.9), i / 12 * H]);
        s.moveTo(0, 0); for (const [x, y] of pts) s.lineTo(x, y);
        for (let i = 11; i >= 1; i--) s.lineTo(-pts[i]![0] * (0.8 + (i % 3) * 0.15), pts[i]![1]);
        s.closePath();
        const b = k.back(0, 0.5, 3.6, true);
        const geo = new THREE.ShapeGeometry(s);
        geo.computeBoundingBox();
        const crack = new THREE.Mesh(geo, k.shader(`uniform float uT; uniform float uAlpha; uniform float uBright; uniform float uK; varying vec2 vUv; varying vec3 vP; ${HUE_GLSL}
void main(){ float n = sin(vP.y * 3.0 + uT * 4.0) * sin(vP.x * 8.0 - uT * 6.0) + sin((vP.x + vP.y) * 5.0 + uT * 3.0);
float g = step(0.92, fract(sin(floor(vP.y * 6.0 + uT * 10.0) * 43.1) * 4375.5)); vec3 c = hue(fract(n * 0.15 + vP.y * 0.04 - uT * 0.2)) * uBright * (0.9 + g);
gl_FragColor = vec4(c, clamp(0.55 + 0.45 * n, 0.0, 1.0) * uAlpha * uK); }`, 'varying vec2 vUv; varying vec3 vP; void main(){ vUv = uv; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', 0.45));
        b.add(crack);
        const edge = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(s.getPoints().map((p) => new THREE.Vector3(p.x * 1.05, p.y, 0.05))), k.line(new THREE.Color(4, 4, 4), 1));
        b.add(edge);
        const glow = k.sprite(glowTexture(), k.c1, 14, 0.3, 0); glow.position.set(0, 6.5, -0.1); b.add(glow);
        b.add(k.points(220, `float ph = fract(uT * 0.25 + seed.x); vec3 d = normalize(vec3(seed.z - 0.5, seed.w - 0.5, 0.8)); p = vec3(0.0, 0.5 + seed.y * 13.0, 0.0) + d * ph * 9.0; vA = (1.0 - ph) * (uCalm > 0.5 ? 0.7 : step(0.3, fract(uT * 3.0 + seed.y * 7.0))); sz = 0.7 + seed.w * 0.8;`, sparkTexture('square'), 0.8));
        k.tick((t) => { const j = !k.calm && Math.sin(t * 17) > 0.9 ? 0.25 : 0; crack.position.x = j; edge.position.x = j * 1.2; crack.scale.x = 1 + Math.sin(t * 2) * 0.06; });
    },
    storm(k) {
        // Thunderclap: a little thundercloud over the head, lit from inside, throwing forked bolts into the ground round the player
        const Y = 9.6;
        const puffs = [0, 1, 2, 3].map((i) => k.add(k.sprite(paintTexture('smoke'), k.c2.clone().multiplyScalar(0.32), 3.4 - (i % 2) * 0.8, 0.85), (i - 1.5) * 1.1, Y + (i % 2) * 0.35, (i % 2 - 0.5) * 0.6));
        const glow = k.add(k.sprite(glowTexture(), k.c1.clone().multiplyScalar(1.2), 6, 0), 0, Y, 0);
        const bolts = [new Bolt(k), new Bolt(k), new Bolt(k, 0.2)], hit = impact(k);
        // the player's charged up too: static crawling over them
        const stat = bodyArcs(k, 2, 0.32);
        let next = 0.4;
        k.tick((t, dt) => {
            puffs.forEach((p, i) => { p.material.rotation = t * 0.1 * (i % 2 ? -1 : 1); p.position.y = Y + (i % 2) * 0.35 + Math.sin(t * 0.8 + i) * 0.08; });
            if ((next -= dt) <= 0) {
                next = k.calm ? 2.5 + Math.random() : 0.45 + Math.random() * 0.9;
                const a = Math.random() * Math.PI * 2, r = 2.2 + Math.random() * 1.8;
                tC.set((Math.random() - 0.5) * 2.4, Y - 0.3, (Math.random() - 0.5) * 1);
                tD.set(Math.cos(a) * r, 0.05, Math.sin(a) * r);
                bolts[0]!.strike(tC, tD, 0.24, 0.2);
                // a fork off it, and now and then a second strike
                bolts[2]!.strike(bolts[0]!.at(0.45, tA.set(0, 0, 0)), tB.set(tD.x * 1.4 + Math.cos(a + 1.2), 0.9 + Math.random(), tD.z * 1.4 + Math.sin(a + 1.2)), 0.3, 0.1);
                if (Math.random() < 0.35) bolts[1]!.strike(tC.set(-tC.x, Y - 0.3, 0), tB.set(-tD.x, 0.05, -tD.z), 0.25, 0.16);
                hit.at(tD); zap(k, tD);
            }
            for (const b of bolts) b.update(dt);
            hit.update(dt);
            stat.update(dt);
            const lit = Math.max(...bolts.map((b) => (b.live ? 1 : 0)));
            glow.material.opacity = (lit ? 0.9 : 0.12 + 0.06 * Math.sin(t * 3)) * k.u.uAlpha.value * (k.calm ? 0.5 : 1);
        });
    },
    tesla(k) {
        // High Voltage: three plasma orbs orbiting the player with arcs crawling between them, and bolts slamming down out of the sky
        const orbs = [0, 1, 2].map((i) => {
            const g = k.add(new THREE.Group());
            g.add(k.sprite(glowTexture(), k.c1, 2.2, 0.9));
            g.add(k.flipSprite('glitter', k.c2.clone().multiplyScalar(1.3), 1.5, 1));
            g.userData.i = i;
            return g;
        });
        const sparkles = orbs.map((g) => (g.children[1] as THREE.Sprite).material.map!);
        const arcs = [0, 1, 2].map(() => new Bolt(k, 0.12));
        const strikes = [new Bolt(k, 0.3), new Bolt(k, 0.3), new Bolt(k, 0.18)];
        const hits = [impact(k), impact(k)];
        // static over the player, and each orb reaching for the nearest part of them now and then
        const stat = bodyArcs(k, 3, 0.11), reach = [0, 1, 2].map(() => new Bolt(k, 0.16));
        let crawl = 0, next = 0.3, which = 0, grab = 0.5;
        k.tick((t, dt) => {
            orbs.forEach((g, i) => {
                const a = t * 1.1 + i * Math.PI * 2 / 3;
                g.position.set(Math.cos(a) * 2.7, 4.6 + Math.sin(t * 2 + i * 2) * 0.9, Math.sin(a) * 2.7);
                g.scale.setScalar(1 + (k.calm ? 0 : 0.25 * Math.sin(t * 13 + i * 4)));
                setFlipFrame(sparkles[i]!, t * 12 + i * 3);
            });
            if ((crawl -= dt) <= 0) {
                crawl = k.calm ? 0.5 : 0.07;
                arcs.forEach((b, i) => b.strike(orbs[i]!.position, orbs[(i + 1) % 3]!.position, 0.28, 0.09));
            }
            if ((next -= dt) <= 0) {
                next = k.calm ? 2 + Math.random() : 0.3 + Math.random() * 0.6;
                const a = Math.random() * Math.PI * 2, r = 2.4 + Math.random() * 2.4;
                tD.set(Math.cos(a) * r, 0.05, Math.sin(a) * r);
                which = (which + 1) % 2;
                strikes[which]!.strike(tC.set(tD.x * 0.4, 15, tD.z * 0.4), tD, 0.2, 0.3);
                strikes[2]!.strike(strikes[which]!.at(0.55, tA.set(0, 0, 0)), tB.copy(orbs[Math.floor(Math.random() * 3)]!.position), 0.25, 0.12);
                hits[which]!.at(tD); zap(k, tD);
            }
            if ((grab -= dt) <= 0) {
                grab = k.calm ? 3 : 0.25 + Math.random() * 0.5;
                const i = Math.floor(Math.random() * 3), o = orbs[i]!.position;
                reach[i]!.strike(o, stat.near(o, tE), 0.3, 0.08);
            }
            for (const b of arcs) b.update(dt);
            for (const b of reach) b.update(dt);
            for (const b of strikes) b.update(dt);
            for (const h of hits) h.update(dt);
            stat.update(dt);
        });
    },
    stardust(k) {
        // Stardust: a river of glittering dust winding up round the player, shooting stars falling past, and a little constellation turning over the head
        k.add(k.points(240, `float strand = step(0.5, seed.w); float ph = fract(uT * 0.09 + seed.x);
float a = ph * TAU * 1.6 + strand * 3.14159 + uT * 0.35; float r = 2.7 - ph * 0.9 + (seed.y - 0.5) * 0.45;
p = vec3(cos(a) * r, 0.3 + ph * 9.0 + (seed.z - 0.5) * 0.5, sin(a) * r);
vA = sin(ph * 3.14159) * (uCalm > 0.5 ? 0.8 : 0.45 + 0.55 * spow(0.5 + 0.5 * sin(uT * 7.0 + seed.z * 60.0), 3.0)); sz = 0.35 + seed.y * 0.8;
vC = mix(uCol, uCol2, seed.y) * (1.0 + 0.6 * spow(seed.w, 4.0));`, flipTexture('glitter'), 0.9));
        // three shooting stars, each a head and a tail of fading dots
        k.add(k.points(48, `float s = floor(seed.x * 3.0), kk = fract(seed.x * 3.0); float cyc = uT * 0.32 + s * 0.37; float ph = fract(cyc); float id = floor(cyc) + s * 5.0;
float a = id * 2.4; vec3 from = vec3(cos(a) * 7.0, 15.0, sin(a) * 7.0), to = vec3(cos(a + 1.3) * 4.5, 0.5, sin(a + 1.3) * 4.5);
p = mix(from, to, clamp(ph * 1.6 - kk * 0.12, 0.0, 1.0)); vA = (1.0 - kk) * (1.0 - kk) * step(ph * 1.6, 1.0) * smoothstep(0.0, 0.05, ph);
sz = mix(1.4, 0.2, kk); vC = mix(vec3(uBright * 1.2), uCol, kk);`, sparkTexture('dot'), 1.1, true));
        const crown = k.add(new THREE.Group(), 0, 8.7, 0);
        const stars: THREE.Sprite[] = [], pts: THREE.Vector3[] = [];
        for (let i = 0; i < 6; i++) {
            const a = i / 6 * Math.PI * 2, r = 1.5 + (i % 2) * 0.35, p = new THREE.Vector3(Math.cos(a) * r, (i % 3) * 0.25, Math.sin(a) * r);
            const s = k.sprite(sparkTexture('spark'), i % 2 ? k.c2 : k.c1, 0.9); s.position.copy(p); crown.add(s); stars.push(s); pts.push(p);
        }
        crown.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), k.line(k.c2, 0.45)));
        k.tick((t) => { crown.rotation.y = t * 0.25; stars.forEach((s, i) => s.scale.setScalar(0.7 + (k.calm ? 0.1 : 0.45 * Math.max(0, Math.sin(t * 2.3 + i * 1.9))))); });
    },
    flames(k) {
        // Wildfire: a ring of real flames licking up round the feet, embers spiralling off them and smoke rolling up
        const flames: [THREE.Sprite, number, number][] = [];
        const ring = (n: number, r: number, h: number, col: THREE.Color) => {
            for (let i = 0; i < n; i++) {
                const a = i / n * Math.PI * 2 + r, s = k.flipSprite('flame', col, 1, 0.95, i / n);
                s.center.set(0.5, 0.13);   // standing on the ground (the flipbook's flames stand an eighth of the frame up)
                s.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
                k.obj.add(s); flames.push([s, h * (0.8 + Math.random() * 0.4), Math.random() * 10]);
            }
        };
        ring(10, 2.1, 2.4, k.c1.clone().multiplyScalar(1.1));
        ring(7, 2.9, 3.6, k.c2.clone().lerp(k.c1, 0.4));
        const floor = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), k.basic(k.c1, 0.55, glowTexture()));
        floor.rotation.x = -Math.PI / 2; k.add(floor, 0, 0.08, 0);
        k.add(k.points(110, `float ph = fract(uT * 0.42 + seed.x); float a = seed.z * TAU + ph * 3.0; float r = 2.0 + seed.w * 1.4 + ph * 0.8;
p = vec3(cos(a) * r + sin(ph * 9.0 + seed.y * 6.0) * 0.3, ph * 9.0, sin(a) * r); vA = (1.0 - ph) * smoothstep(0.0, 0.08, ph) * (uCalm > 0.5 ? 0.8 : 0.6 + 0.4 * sin(uT * 19.0 + seed.y * 40.0));
sz = 0.25 + (1.0 - ph) * 0.45; vC = mix(uCol2 * 1.4, uCol, ph);`, sparkTexture('spark'), 0.8));
        k.add(k.points(28, `float ph = fract(uT * 0.12 + seed.x); float a = seed.z * TAU; float r = 2.4 + ph * 1.2;
p = vec3(cos(a) * r, 2.2 + ph * 8.0, sin(a) * r); vA = sin(ph * 3.14159) * 0.22; sz = 1.4 + ph * 2.6; vC = mix(uCol, vec3(0.35), 0.7) * 0.6; fr = ph;`, flipTexture('smoke'), 1.6));
        k.tick((t) => {
            for (const [s, h, o] of flames) {
                const f = k.calm ? 1 : 0.78 + 0.22 * Math.sin(t * 9 + o) + 0.12 * Math.sin(t * 23 + o * 3);
                // (x 1.4: a flipbook flame fills about 70% of its frame)
                s.scale.set(h * 0.77 * (1.1 - 0.15 * f), h * f * 1.4, 1);
                s.material.rotation = k.calm ? 0 : Math.sin(t * 3 + o) * 0.08;
                // each licks through the flipbook on its own beat (slower when calm)
                setFlipFrame(s.material.map!, t * (k.calm ? 6 : 13) * (0.85 + (o % 1) * 0.3) + o * 8);
            }
        });
    },
    whirlpool(k) {
        // Riptide: a whirlpool turning under the feet, and two waterspouts winding up round the player, flinging spray off the top
        const disc = new THREE.Mesh(new THREE.CircleGeometry(4.8, 64), k.shader(`${uHead()} varying vec2 vUv;
void main(){ vec2 p = vUv * 2.0 - 1.0; float r = length(p), a = atan(p.y, p.x);
float sw = 0.5 + 0.5 * sin(a * 3.0 + log(max(r, 0.02)) * 7.0 - uT * 3.2);
float foam = smoothstep(0.75, 1.0, sw) * smoothstep(0.25, 0.5, r);
float v = (0.25 + 0.75 * sw) * smoothstep(1.0, 0.7, r) * smoothstep(0.18, 0.38, r) + foam * 0.8 + smoothstep(0.03, 0.0, abs(r - 0.94)) * 0.6;
vec3 c = mix(uCol, uCol2 * 1.3, foam + r * 0.3); if (uRain > 0.5) c = hue(fract(a / 6.283 + uT * 0.1)) * uBright;
gl_FragColor = vec4(c, v * 0.55 * uAlpha * uK); }`, UV_VS, 1));
        disc.rotation.x = -Math.PI / 2; k.add(disc, 0, 0.07, 0);
        k.add(k.points(200, `float strand = step(0.5, seed.w); float ph = fract(uT * 0.26 + seed.x); vec3 q;
if (ph < 0.75) { float u = ph / 0.75; float a = u * TAU * 2.2 + strand * 3.14159 + uT * 1.2; float r = 2.6 - u * 1.0 + (seed.y - 0.5) * 0.35;
  q = vec3(cos(a) * r, u * 8.5, sin(a) * r); vA = 0.85; sz = 0.55 + seed.y * 0.5; }
else { float u = (ph - 0.75) / 0.25; float a = strand * 3.14159 + uT * 1.2 + seed.z * 1.4; float r = 1.6 + u * (2.0 + seed.y * 2.0);
  q = vec3(cos(a) * r, 8.5 + u * 1.2 - u * u * 6.0, sin(a) * r); vA = 1.0 - u; sz = 0.4 + u * 0.5; }
p = q; vC = mix(uCol, uCol2 * 1.3, seed.y); fr = ph;`, flipTexture('spray'), 0.9));
        k.add(k.sprite(glowTexture(), k.c2, 3, 0.35), 0, 8.6, 0);
    },
    tree(k) {
        // Petal Storm: a blossom tree of light growing behind the player, its branches swaying, petals torn off it in gusts
        const b = k.back(0, 0, 2.4, true);
        const quads: number[] = [], tips: number[] = [];
        const grow = (x: number, y: number, ang: number, len: number, w: number, depth: number) => {
            const x2 = x + Math.sin(ang) * len, y2 = y + Math.cos(ang) * len, nx = Math.cos(ang), ny = -Math.sin(ang), w2 = w * 0.62;
            quads.push(x - nx * w, y - ny * w, 0, x + nx * w, y + ny * w, 0, x2 + nx * w2, y2 + ny * w2, 0, x - nx * w, y - ny * w, 0, x2 + nx * w2, y2 + ny * w2, 0, x2 - nx * w2, y2 - ny * w2, 0);
            if (depth === 0) { tips.push(x2, y2, 0); return; }
            const spread = 0.42 + 0.12 * Math.sin(depth * 7.1 + x);
            grow(x2, y2, ang - spread, len * 0.74, w2, depth - 1);
            grow(x2, y2, ang + spread * 0.9, len * 0.7, w2, depth - 1);
            if (depth === 3) grow(x2, y2, ang + 0.05, len * 0.6, w2 * 0.8, depth - 2);
        };
        grow(0, 0, 0.04, 3.3, 0.32, 4);
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(quads), 3));
        const wood = new THREE.Mesh(g, k.basic(k.c1.clone().lerp(k.c2, 0.5).multiplyScalar(0.45), 0.8));
        const sway = new THREE.Group(); b.add(sway); sway.add(wood);
        // blossoms at every twig, nodding in the wind
        sway.add(k.points(0, `float s = sin(uT * 1.3 + p.x * 0.8 + p.y * 0.5); p += vec3(s * 0.12, abs(s) * 0.05, 0.05); sz = 0.9 + 0.35 * seed.y + (uCalm > 0.5 ? 0.0 : 0.15 * sin(uT * 2.0 + seed.z * 9.0)); vC = mix(uCol, uCol2, seed.y * 0.6) * 1.15;`, paintTexture('blossom'), 1.5, false, new Float32Array(tips)));
        // petals torn off the canopy, blown sideways across the town
        for (const [tex, n] of [[flipTexture('blossom'), 50], [sparkTexture('petal'), 70]] as const) {
            sway.add(k.points(n, `float ph = fract(uT * 0.13 + seed.x); vec3 o = vec3((seed.z - 0.5) * 6.0, 5.0 + (seed.w - 0.5) * 3.5, 0.3);
float gust = uCalm > 0.5 ? 0.6 : 0.8 + 0.6 * sin(uT * 0.7);
p = o + vec3(ph * 11.0 * gust + sin(ph * 14.0 + seed.y * 6.0) * 0.5, -ph * 5.5 + sin(ph * 9.0) * 0.6, ph * (seed.y - 0.5) * 4.0);
vA = smoothstep(0.0, 0.08, ph) * (1.0 - ph); sz = 0.45 + seed.y * 0.4;`, tex, 0.9));
        }
        k.tick((t) => { sway.rotation.z = k.calm ? 0 : Math.sin(t * 0.6) * 0.025 + Math.sin(t * 1.7) * 0.008; });
    },
};

/** the centrepiece for an aura */
export function makeSig(kind: Sig, a: Aura, u: AuraUniforms, detail: number, calm = false): SigFx {
    const k = new Kit(a, u, detail, calm);
    BUILD[kind](k);
    return k.fx();
}
