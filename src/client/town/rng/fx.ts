// One Wobble RNG aura on one player: a cloud of sparks moved by the GPU, and on top of it a layer for each tier
// it reaches, so a rarer aura always looks bigger:
//
//   every aura   sparks (THREE.Points; the vertex shader moves them: no work per spark on the CPU)
//   uncommon+    a soft glow round the body
//   rare+        a ring on the ground, and the aura's title over the head
//   epic+        a pillar of light
//   legendary+   lights orbiting the player
//   mythic+      wings of light
//   celestial+   a halo and a shimmering shell
//   impossible   a beam into the sky and shockwaves along the ground
//
// ...and the aura's own centrepiece (sigs.ts), if it has one. Everything is additive light in HDR colours, so the
// bloom pass makes it glow (and it still looks right without bloom on low quality).
//
// The group isn't parented to the avatar (which is rebuilt when the look changes): the AuraLayer moves it.

import * as THREE from 'three';
import { AURA, TIERS, tierRank, oddsText, type Aura, type Motion, type Tier } from '../../../shared/rng/auras';
import { glowTexture, sparkTexture, titleCanvas, wingTexture } from './textures';
import { makeSig, type SigFx } from './sigs';

/** a GLSL hue wheel, shared with the centrepieces */
export const HUE_GLSL = 'vec3 hue(float h){ vec3 k = clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); return k * k * (3.0 - 2.0 * k); }';

const MOTION: Record<Motion, number> = { rise: 0, fall: 1, orbit: 2, swirl: 3, spiral: 4, pulse: 5, burst: 6 };
/** sparks for each tier at full detail (quality and distance take some away) */
const SPARKS: Record<Tier, number> = { common: 16, uncommon: 26, rare: 44, epic: 72, legendary: 110, mythic: 150, celestial: 200, divine: 260, impossible: 380 };
/** how bright, in HDR (the bloom pass picks up anything over about 1.25 by day) */
const BRIGHT: Record<Tier, number> = { common: 1, uncommon: 1.15, rare: 1.35, epic: 1.55, legendary: 1.75, mythic: 1.9, celestial: 2.05, divine: 2.2, impossible: 2.4 };
/** how big the whole aura is */
const SCALE: Record<Tier, number> = { common: 0.9, uncommon: 1, rare: 1.05, epic: 1.12, legendary: 1.2, mythic: 1.3, celestial: 1.4, divine: 1.5, impossible: 1.65 };

/** an aura colour as HDR light: its brightest channel lifted to `k` (so dark colours glow as much as light ones) */
export function hdr(hex: string, k: number): THREE.Color {
    const c = new THREE.Color(hex);
    const m = Math.max(c.r, c.g, c.b, 0.08);
    return c.multiplyScalar(k / m);
}

const SPARK_VS = /* glsl */ `
uniform float uT; uniform float uSize; uniform float uScale; uniform float uMotion; uniform float uPx; uniform float uSpeed;
uniform vec3 uCol; uniform vec3 uCol2; uniform float uRain; uniform float uBright;
attribute vec4 seed;
varying vec3 vCol; varying float vA; varying float vRot;
const float TAU = 6.2831853;
${HUE_GLSL}
void main() {
    float ph = fract(uT * uSpeed * (0.7 + seed.w * 0.6) + seed.x);
    float a0 = seed.z * TAU;
    float fade = sin(ph * 3.14159);
    float phi = acos(2.0 * seed.y - 1.0);
    vec3 dir = vec3(sin(phi) * cos(a0), cos(phi), sin(phi) * sin(a0));
    vec3 p;
    int m = int(uMotion + 0.5);
    if (m == 0) {          // rise: drifting up round the body
        float r = 0.9 + seed.y * 1.8, a = a0 + ph * 1.6;
        p = vec3(cos(a) * r, ph * 8.5, sin(a) * r);
    } else if (m == 1) {   // fall: drifting down from over the head
        float r = 0.8 + seed.y * 2.4, a = a0 + ph * 0.8;
        p = vec3(cos(a) * r + sin(ph * 6.0 + seed.w * 6.0) * 0.35, 9.5 - ph * 9.5, sin(a) * r);
    } else if (m == 2) {   // orbit: rings round the body, always there, twinkling
        float dirn = seed.x > 0.5 ? 1.0 : -1.0;
        float r = 2.0 + seed.y * 1.4, a = a0 + uT * (0.6 + seed.w * 0.9) * dirn;
        p = vec3(cos(a) * r, 0.8 + seed.y * 7.0 + sin(uT * 1.3 + a0) * 0.4, sin(a) * r);
        fade = 0.55 + 0.45 * sin(uT * 3.0 + seed.x * TAU);
    } else if (m == 3) {   // swirl: a little whirlwind, narrowing as it climbs
        float a = a0 + ph * TAU * 1.5 + uT * 0.8, r = 0.6 + (1.0 - ph) * 2.8;
        p = vec3(cos(a) * r, 0.4 + ph * 8.5, sin(a) * r);
    } else if (m == 4) {   // spiral: three strands winding up
        float strand = floor(seed.w * 3.0);
        float a = ph * TAU * 2.0 + strand * TAU / 3.0 + uT * 0.5, r = 2.3 - ph * 0.6 + (seed.y - 0.5) * 0.3;
        p = vec3(cos(a) * r, ph * 10.0, sin(a) * r);
    } else if (m == 5) {   // pulse: breathing out from the chest
        p = vec3(0.0, 3.6, 0.0) + dir * (1.0 + ph * 3.2);
        fade = (1.0 - ph) * smoothstep(0.0, 0.12, ph);
    } else {               // burst: thrown out and falling
        p = vec3(0.0, 3.6, 0.0) + dir * ph * 6.5 - vec3(0.0, ph * ph * 3.0, 0.0);
        fade = pow(1.0 - ph, 1.5) * smoothstep(0.0, 0.05, ph);
    }
    p.xz *= uScale; p.y *= mix(1.0, uScale, 0.5);
    vec3 c = mix(uCol, uCol2, seed.y);
    if (uRain > 0.5) c = hue(fract(seed.y + uT * 0.12 + p.y * 0.03)) * uBright;
    vCol = c;
    vRot = seed.x * TAU + uT * (seed.y - 0.5) * 4.0;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    // (a spark right at the camera fades rather than filling the screen)
    float d = -mv.z;
    vA = fade * smoothstep(0.8, 3.0, d);
    gl_PointSize = min(uSize * (0.55 + seed.w * 0.9) * (0.5 + 0.5 * fade) * uPx / max(0.5, d), 0.12 * uPx);
}`;

const SPARK_FS = /* glsl */ `
uniform sampler2D uTex; uniform float uAlpha;
varying vec3 vCol; varying float vA; varying float vRot;
void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float c = cos(vRot), s = sin(vRot);
    uv = mat2(c, -s, s, c) * uv + 0.5;
    vec4 t = texture2D(uTex, uv);
    float a = t.a * vA * uAlpha;
    if (a < 0.004) discard;
    gl_FragColor = vec4(vCol * t.rgb, a);
}`;

const RING_FS = /* glsl */ `
uniform float uT; uniform vec3 uCol; uniform vec3 uCol2; uniform float uAlpha; uniform float uRain; uniform float uBright; uniform float uK;
varying vec2 vUv;
${HUE_GLSL}
void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p), a = atan(p.y, p.x), u = a / 6.2831853;
    float v = smoothstep(0.035, 0.0, abs(r - 0.93)) + smoothstep(0.02, 0.0, abs(r - 0.78)) * 0.7;
    v += step(0.5, fract(u * 28.0 + uT * 0.35)) * smoothstep(0.025, 0.0, abs(r - 0.855));
    v += step(0.55, fract(u * 9.0 - uT * 0.12)) * smoothstep(0.06, 0.0, abs(r - 0.6)) * 0.55;
    v += smoothstep(1.0, 0.0, r) * 0.16 * (0.7 + 0.3 * sin(uT * 2.0));
    vec3 c = mix(uCol, uCol2, 0.5 + 0.5 * sin(a * 3.0 + uT));
    if (uRain > 0.5) c = hue(fract(u + uT * 0.1)) * uBright;
    gl_FragColor = vec4(c, v * uAlpha * uK * smoothstep(1.0, 0.96, r));
}`;

const PILLAR_FS = /* glsl */ `
uniform float uT; uniform vec3 uCol; uniform vec3 uCol2; uniform float uAlpha; uniform float uRain; uniform float uBright; uniform float uK;
varying vec2 vUv;
${HUE_GLSL}
void main() {
    float y = vUv.y;
    float v = pow(1.0 - y, 1.7) * (0.55 + 0.45 * sin(y * 28.0 - uT * 5.0)) * (0.65 + 0.35 * sin(vUv.x * 6.2831853 * 5.0 + uT * 1.7));
    vec3 c = mix(uCol, uCol2, y);
    if (uRain > 0.5) c = hue(fract(y * 0.6 - uT * 0.15)) * uBright;
    gl_FragColor = vec4(c, v * uAlpha * uK * smoothstep(0.0, 0.04, y));
}`;

const SHELL_VS = /* glsl */ `
varying vec3 vN; varying vec3 vV; varying vec3 vP;
void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); vP = position;
    gl_Position = projectionMatrix * mv;
}`;
const SHELL_FS = /* glsl */ `
uniform float uT; uniform vec3 uCol; uniform vec3 uCol2; uniform float uAlpha; uniform float uRain; uniform float uBright; uniform float uK;
varying vec3 vN; varying vec3 vV; varying vec3 vP;
${HUE_GLSL}
void main() {
    float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.6);
    float shimmer = 0.6 + 0.4 * sin(vP.y * 3.0 + uT * 2.0 + sin(vP.x * 2.0 + uT));
    vec3 c = mix(uCol, uCol2, 0.5 + 0.5 * sin(vP.y + uT));
    if (uRain > 0.5) c = hue(fract(vP.y * 0.08 + uT * 0.1)) * uBright;
    gl_FragColor = vec4(c, f * shimmer * uAlpha * uK);
}`;

const BEAM_FS = /* glsl */ `
uniform float uT; uniform vec3 uCol; uniform vec3 uCol2; uniform float uAlpha; uniform float uRain; uniform float uBright; uniform float uK;
varying vec2 vUv;
${HUE_GLSL}
void main() {
    float v = (0.65 + 0.35 * sin(vUv.y * 260.0 - uT * 14.0)) * (0.7 + 0.3 * sin(vUv.x * 6.2831853 * 3.0 - uT * 3.0));
    v *= smoothstep(1.0, 0.6, vUv.y) * smoothstep(0.0, 0.01, vUv.y);
    vec3 c = mix(uCol, uCol2, 0.5 + 0.5 * sin(vUv.y * 40.0 - uT * 2.0));
    if (uRain > 0.5) c = hue(fract(vUv.y * 4.0 - uT * 0.2)) * uBright;
    gl_FragColor = vec4(c, v * uAlpha * uK);
}`;

const UV_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';

/** the uniforms every layer of one aura shares (one object: changing it changes them all) */
export interface AuraUniforms {
    uT: THREE.IUniform<number>;
    uCol: THREE.IUniform<THREE.Color>;
    uCol2: THREE.IUniform<THREE.Color>;
    uRain: THREE.IUniform<number>;
    uBright: THREE.IUniform<number>;
    uAlpha: THREE.IUniform<number>;
    /** the screen's pixels per world unit at one unit away (point sizes) */
    uPx: THREE.IUniform<number>;
}

/** an additive, glowing shader material on the aura's shared uniforms */
export function glowMaterial(u: AuraUniforms, fs: string, vs = UV_VS, gain = 1, side: THREE.Side = THREE.DoubleSide): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
        uniforms: { ...u, uK: { value: gain } }, vertexShader: vs, fragmentShader: fs,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side, toneMapped: false,
    });
}

/** an additive sprite material in an HDR colour */
export const glowSprite = (map: THREE.Texture, col: THREE.Color, opacity = 1): THREE.SpriteMaterial =>
    new THREE.SpriteMaterial({ map, color: col, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });

/** sparks are seeded once and shared by every aura (each aura draws as many of them as it needs) */
let sparkGeo: THREE.BufferGeometry | null = null;
function sparkGeometry(): THREE.BufferGeometry {
    if (sparkGeo) return sparkGeo;
    const n = SPARKS.impossible, pos = new Float32Array(n * 3), seed = new Float32Array(n * 4);
    let s = 1234567;
    const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (let i = 0; i < n * 4; i++) seed[i] = rnd();
    sparkGeo = new THREE.BufferGeometry();
    sparkGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    sparkGeo.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
    // the shader moves them anywhere within a few metres of the player
    sparkGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 5, 0), 9);
    return sparkGeo;
}

export interface FxOpts {
    /** 0..1 of the full detail (the quality setting) */
    detail: number;
    /** where the name tag sits (the title goes over it) */
    tagY: number;
    /** draw the title over the head */
    title: boolean;
}

/** one aura on one player */
export class AuraFx {
    readonly group = new THREE.Group();
    readonly aura: Aura;
    readonly u: AuraUniforms;
    private points: THREE.Points;
    private sparkMat: THREE.ShaderMaterial;
    private sparkN: number;
    private glow: THREE.Sprite | null = null;
    private ring: THREE.Mesh | null = null;
    private pillar: THREE.Mesh | null = null;
    private orbiters: THREE.Group | null = null;
    private wings: THREE.Object3D[] = [];
    private halo: THREE.Mesh | null = null;
    private shell: THREE.Mesh | null = null;
    private beam: THREE.Group | null = null;
    private waves: THREE.Mesh[] = [];
    private title: THREE.Sprite | null = null;
    private sig: SigFx | null = null;
    private rank: number;
    /** plain materials that fade with the aura, and their own opacity */
    private fades: [THREE.Material, number][] = [];
    /** how much of it shows (the layer fades auras in and out) */
    private shown = 0;
    target = 1;

    constructor(id: string, private opts: FxOpts) {
        const a = AURA.get(id) ?? AURA.get('fizz')!;
        this.aura = a;
        const tier = a.tier, k = BRIGHT[tier];
        this.rank = tierRank(tier);
        this.u = {
            uT: { value: 0 }, uCol: { value: hdr(a.col, k) }, uCol2: { value: hdr(a.col2, k) },
            uRain: { value: a.rainbow ? 1 : 0 }, uBright: { value: k }, uAlpha: { value: 0 }, uPx: { value: 600 },
        };
        const scale = SCALE[tier];
        this.group.name = 'aura:' + a.id;

        // ---- sparks ----
        this.sparkN = Math.max(6, Math.round(SPARKS[tier] * opts.detail));
        this.sparkMat = new THREE.ShaderMaterial({
            uniforms: {
                ...this.u, uTex: { value: sparkTexture(a.spark) }, uSize: { value: 0.75 + this.rank * 0.05 }, uScale: { value: scale },
                uMotion: { value: MOTION[a.motion] }, uSpeed: { value: a.motion === 'burst' ? 0.55 : a.motion === 'orbit' ? 0.2 : 0.3 },
            },
            vertexShader: SPARK_VS, fragmentShader: SPARK_FS,
            transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
        });
        this.points = new THREE.Points(sparkGeometry(), this.sparkMat);
        this.points.onBeforeRender = () => { this.points.geometry.setDrawRange(0, this.sparkN); };
        this.points.renderOrder = 3;
        this.group.add(this.points);

        // ---- the layers for each tier it reaches ----
        if (this.rank >= tierRank('uncommon')) {
            this.glow = new THREE.Sprite(glowSprite(glowTexture(), this.u.uCol.value.clone().multiplyScalar(0.22)));
            this.glow.scale.setScalar(6.5 * scale);
            this.glow.position.y = 3.6;
            this.group.add(this.glow);
        }
        if (this.rank >= tierRank('rare')) {
            this.ring = new THREE.Mesh(new THREE.PlaneGeometry(7 * scale, 7 * scale), glowMaterial(this.u, RING_FS, UV_VS, 0.6));
            this.ring.rotation.x = -Math.PI / 2;
            this.ring.position.y = 0.06;
            this.group.add(this.ring);
            if (opts.title) this.makeTitle();
        }
        if (this.rank >= tierRank('epic')) {
            this.pillar = new THREE.Mesh(new THREE.CylinderGeometry(1.6 * scale, 1.9 * scale, 11, 32, 1, true), glowMaterial(this.u, PILLAR_FS, UV_VS, 0.13));
            this.pillar.position.y = 5.5;
            this.group.add(this.pillar);
        }
        if (this.rank >= tierRank('legendary')) {
            this.orbiters = new THREE.Group();
            const n = 3 + Math.min(4, this.rank - tierRank('legendary'));
            for (let i = 0; i < n; i++) {
                const tilt = new THREE.Group();
                tilt.rotation.set((i * 1.1) % 1.2 - 0.6, i * 2.1, (i * 0.7) % 0.9 - 0.45);
                const s = new THREE.Sprite(this.fade(glowSprite(sparkTexture('star'), (i % 2 ? this.u.uCol2 : this.u.uCol).value.clone())));
                s.scale.setScalar(1.1);
                s.position.x = 3.1 * scale;
                tilt.add(s);
                tilt.userData.speed = 1.3 + (i % 3) * 0.45;
                this.orbiters.add(tilt);
            }
            this.orbiters.position.y = 3.8;
            this.group.add(this.orbiters);
        }
        if (this.rank >= tierRank('mythic')) {
            const mat = glowSprite(wingTexture(), this.u.uCol.value.clone().lerp(this.u.uCol2.value, 0.4).multiplyScalar(0.7));
            const wmat = this.fade(new THREE.MeshBasicMaterial({ map: mat.map, color: mat.color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false }));
            mat.dispose();
            for (const side of [-1, 1]) {
                const pivot = new THREE.Group();
                pivot.position.set(side * 0.35, 4.6, -0.75);
                const w = new THREE.Mesh(new THREE.PlaneGeometry(5.6 * scale, 2.8 * scale), wmat);
                w.position.x = side * 2.8 * scale;
                if (side < 0) w.scale.x = -1;
                w.rotation.z = side * 0.28;
                pivot.add(w);
                pivot.userData.side = side;
                this.wings.push(pivot);
                this.group.add(pivot);
            }
        }
        if (this.rank >= tierRank('celestial')) {
            this.halo = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.09, 8, 40), this.fade(new THREE.MeshBasicMaterial({ color: this.u.uCol2.value.clone().multiplyScalar(1.2), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })));
            this.halo.rotation.x = Math.PI / 2 - 0.15;
            this.halo.position.y = 6.75;
            this.group.add(this.halo);
            this.shell = new THREE.Mesh(new THREE.SphereGeometry(3.3 * scale, 32, 20), glowMaterial(this.u, SHELL_FS, SHELL_VS, 0.14, THREE.FrontSide));
            this.shell.position.y = 3.4;
            this.shell.scale.y = 1.2;
            this.group.add(this.shell);
        }
        if (this.rank >= tierRank('impossible')) {
            this.beam = new THREE.Group();
            const core = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.8, 320, 16, 1, true), glowMaterial(this.u, BEAM_FS, UV_VS, 0.45));
            const outer = new THREE.Mesh(new THREE.CylinderGeometry(2, 2.6, 320, 24, 1, true), glowMaterial(this.u, BEAM_FS, UV_VS, 0.07));
            this.beam.add(core, outer);
            this.beam.position.y = 160;
            this.group.add(this.beam);
            for (let i = 0; i < 3; i++) {
                const w = new THREE.Mesh(new THREE.RingGeometry(0.96, 1, 96), new THREE.MeshBasicMaterial({ color: this.u.uCol.value.clone(), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false }));
                w.rotation.x = -Math.PI / 2;
                w.position.y = 0.1;
                w.userData.off = i / 3;
                this.waves.push(w);
                this.group.add(w);
            }
        }
        if (a.sig) {
            this.sig = makeSig(a.sig, a, this.u, opts.detail);
            this.group.add(this.sig.obj);
        }
        this.group.visible = false;
    }

    private fade<M extends THREE.Material>(m: M): M { this.fades.push([m, m.opacity]); return m; }

    private makeTitle(): void {
        const a = this.aura, t = TIERS[a.tier];
        const c = titleCanvas(a.name, a.rainbow ? '#ffffff' : a.col, this.rank >= tierRank('legendary') ? `${t.name} · ${oddsText(a.n)}` : '', !!a.rainbow);
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        const m = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false });
        this.title = new THREE.Sprite(m);
        const w = 5.2;
        this.title.scale.set(w, w * c.height / c.width, 1);
        this.title.position.y = this.opts.tagY + 1.3;
        this.title.renderOrder = 10;
        this.group.add(this.title);
    }

    /** the name tag moved (a tall hat went on) */
    setTagY(y: number): void { if (this.title) this.title.position.y = y + 1.3; }

    /** show or hide the title over the head (it's only for players close by) */
    setTitle(on: boolean): void { if (this.title) this.title.visible = on; }

    /** fewer sparks for one far away */
    setDetail(k: number): void { this.sparkN = Math.max(4, Math.round(SPARKS[this.aura.tier] * this.opts.detail * k)); }

    /** done fading out (the layer can let it go) */
    get gone(): boolean { return this.target === 0 && this.shown <= 0.001; }

    /** the screen's pixels per world unit at one unit away, for the spark sizes */
    setPx(px: number): void { this.u.uPx.value = px; }

    update(t: number, dt: number): void {
        this.shown += Math.sign(this.target - this.shown) * Math.min(Math.abs(this.target - this.shown), dt * 2.5);
        this.group.visible = this.shown > 0.001;
        if (!this.group.visible) return;
        const u = this.u;
        u.uT.value = t;
        u.uAlpha.value = this.shown;
        if (this.glow) this.glow.material.opacity = this.shown * (0.75 + 0.25 * Math.sin(t * 2.2));
        if (this.pillar) this.pillar.rotation.y = t * 0.4;
        if (this.ring) this.ring.rotation.z = -t * 0.15;
        if (this.orbiters) for (const o of this.orbiters.children) { o.rotation.y += dt * (o.userData.speed as number); }
        for (const w of this.wings) {
            const side = w.userData.side as number;
            w.rotation.y = side * (0.28 + 0.22 * Math.sin(t * 2.1));
        }
        if (this.halo) { this.halo.position.y = 6.75 + Math.sin(t * 1.6) * 0.08; this.halo.rotation.z = t * 0.6; }
        if (this.beam) this.beam.rotation.y = t * 0.5;
        for (const w of this.waves) {
            const ph = (t * 0.4 + (w.userData.off as number)) % 1;
            w.scale.setScalar(1 + ph * 18);
            (w.material as THREE.MeshBasicMaterial).opacity = this.shown * (1 - ph) * (1 - ph) * 0.35;
        }
        if (this.title) this.title.material.opacity = this.shown;
        for (const [m, o] of this.fades) m.opacity = o * this.shown;
        this.sig?.update(t, dt, this.shown);
    }

    dispose(): void {
        this.group.removeFromParent();
        this.group.traverse((o) => {
            const m = o as THREE.Mesh;
            // (a sprite's geometry is three's own, shared by every sprite)
            if (m.geometry && m.geometry !== sparkGeo && !(o as THREE.Sprite).isSprite) m.geometry.dispose();
            const mats = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
            for (const mat of mats) mat.dispose();
        });
        this.title?.material.map?.dispose();
        this.sig?.dispose?.();
    }
}
