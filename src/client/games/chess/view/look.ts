// The game's "dusk ink" look (CAG's Look.cs) as a render pipeline, in the order Godot drew it:
//   1. opaque scene (layer 0) into an HDR target with a depth texture, plus a view-space normal pass
//   2. the post pass: ink outlines (depth Laplacian + normal creases), split-tone, vibrance, hatching in the dim band,
//      12 fps grain and a vignette (Godot drew it as the first transparent object, so everything opaque is graded)
//   3. transparent things (layer OVERLAY: tile runes, particles, text) on top, ungraded but depth-tested
//   4. glow from HDR pixels only (threshold 1), then exposure 1.15 + AgX, sRGB, contrast 1.08 and saturation 1.05.

import * as THREE from 'three';

/** objects on this layer draw after the post pass (Godot's transparent pass): markers, particles, 3D text */
export const OVERLAY = 1;

const FULL_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const INK_FRAG = /* glsl */ `
#include <packing>
uniform sampler2D screen_tex;
uniform sampler2D depth_tex;
uniform sampler2D normal_tex;
uniform float use_normals;
uniform vec2 viewport;      // pixels
uniform float time;
uniform float near;
uniform float far;
uniform float ortho;

uniform vec3 ink;
uniform float depth_edge;
uniform float normal_edge;
uniform vec3 shadow_tint;
uniform vec3 light_tint;
uniform float tone_pivot;
uniform float vibrance;
uniform float hatch;
uniform float grain;
uniform float vignette;
uniform float enabled;

varying vec2 vUv;

float lin_depth(vec2 uv) {
    float d = texture2D(depth_tex, uv).r;
    float vz = ortho > 0.5 ? orthographicDepthToViewZ(d, near, far) : perspectiveDepthToViewZ(d, near, far);
    return -vz;
}
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

void main() {
    vec3 c = texture2D(screen_tex, vUv).rgb;
    if (enabled < 0.5) { gl_FragColor = vec4(c, 1.0); return; }
    float scale = max(1.0, viewport.y / 720.0);
    vec2 px = scale / viewport;
    vec2 uv = vUv;

    float dc = lin_depth(uv);
    float dl = lin_depth(uv - vec2(px.x, 0.0)), dr = lin_depth(uv + vec2(px.x, 0.0));
    // Godot's SCREEN_UV runs top-down; "up" one pixel there is down here
    float du = lin_depth(uv + vec2(0.0, px.y)), dd = lin_depth(uv - vec2(0.0, px.y));
    float e_depth = smoothstep(depth_edge, depth_edge * 1.6, abs(dl + dr + du + dd - 4.0 * dc));
    float e_norm = 0.0;
    if (use_normals > 0.5) {
        vec3 nc = texture2D(normal_tex, uv).xyz * 2.0 - 1.0;
        vec3 nr = texture2D(normal_tex, uv + vec2(px.x, 0.0)).xyz * 2.0 - 1.0;
        vec3 nd = texture2D(normal_tex, uv - vec2(0.0, px.y)).xyz * 2.0 - 1.0;
        e_norm = smoothstep(normal_edge, normal_edge + 0.3, distance(nc, nr) + distance(nc, nd));
    }
    float edge = max(e_depth, e_norm * 0.8);

    float l = luma(c);
    float lit = smoothstep(tone_pivot * 0.3, tone_pivot * 2.5, l);
    c *= mix(shadow_tint, light_tint, lit);
    float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
    float sat = (mx - mn) / (mx + 1e-4);
    c = mix(vec3(luma(c)), c, 1.0 + vibrance * lit * smoothstep(0.2, 0.45, sat) * (1.0 - sat));

    // Godot's FRAGCOORD starts at the top left
    vec2 f = vec2(gl_FragCoord.x, viewport.y - gl_FragCoord.y) / scale;
    float shade = smoothstep(tone_pivot * 0.08, tone_pivot * 0.16, l) * (1.0 - smoothstep(tone_pivot * 0.35, tone_pivot * 0.55, l));
    float deep = smoothstep(tone_pivot * 0.05, tone_pivot * 0.1, l) * (1.0 - smoothstep(tone_pivot * 0.2, tone_pivot * 0.35, l));
    float h1 = step(fract((f.x + f.y) / 5.0), 0.28);
    float h2 = step(fract((f.x - f.y) / 7.0), 0.22);
    c *= 1.0 - hatch * max(h1 * shade, h2 * deep) * (1.0 - edge);

    c *= mix(vec3(1.0), ink * 0.25, edge);

    float t = floor(time * 12.0);
    c *= 1.0 + (hash(floor(f) + t) - 0.5) * 2.0 * grain;
    vec2 v = uv - 0.5;
    c *= 1.0 - vignette * smoothstep(0.25, 0.85, dot(v, v) * 2.0);
    gl_FragColor = vec4(c, 1.0);
}`;

const COPY_FRAG = /* glsl */ `
uniform sampler2D tex;
varying vec2 vUv;
void main() { gl_FragColor = vec4(texture2D(tex, vUv).rgb, 1.0); }`;

// Godot's glow (copy.glsl, MODE_GAUSSIAN_GLOW), one mip level at a time: a horizontal pass that halves the source
// (7 taps, every other row) and, on the first level only, keeps the bright part = colour × smoothstep(threshold,
// threshold + hdr_scale, max channel), capped at 12; then a vertical 5-tap pass at the new size.
const GLOW_H_FRAG = /* glsl */ `
uniform sampler2D tex;
uniform float first;
uniform float threshold;
vec3 tap(ivec2 p, ivec2 size) { return texelFetch(tex, clamp(p, ivec2(0), size - 1), 0).rgb; }
void main() {
    ivec2 size = textureSize(tex, 0);
    ivec2 base = ivec2(gl_FragCoord.xy) * 2;
    vec3 c = tap(base, size) * 0.174938;
    c += (tap(base + ivec2(1, 0), size) + tap(base - ivec2(1, 0), size)) * 0.165569;
    c += (tap(base + ivec2(2, 0), size) + tap(base - ivec2(2, 0), size)) * 0.140367;
    c += (tap(base + ivec2(3, 0), size) + tap(base - ivec2(3, 0), size)) * 0.106595;
    if (first > 0.5) {
        float lum = max(c.r, max(c.g, c.b));
        c = min(c * smoothstep(threshold, threshold + 2.0, lum), vec3(12.0));
    }
    gl_FragColor = vec4(c, 1.0);
}`;

const GLOW_V_FRAG = /* glsl */ `
uniform sampler2D tex;
vec3 tap(ivec2 p, ivec2 size) { return texelFetch(tex, clamp(p, ivec2(0), size - 1), 0).rgb; }
void main() {
    ivec2 size = textureSize(tex, 0);
    ivec2 p = ivec2(gl_FragCoord.xy);
    vec3 c = tap(p, size) * 0.288713;
    c += (tap(p + ivec2(0, 1), size) + tap(p - ivec2(0, 1), size)) * 0.233062;
    c += (tap(p + ivec2(0, 2), size) + tap(p - ivec2(0, 2), size)) * 0.122581;
    gl_FragColor = vec4(c, 1.0);
}`;

// Godot 4.7's AgX (tonemap.glsl, allenwp's curve) with the Environment defaults CAG keeps: contrast 1.25, white
// 16.29, SDR output (max 1). The curve's constants are what environment_storage.cpp works out from those.
const AGX_CONTRAST = 1.25, AGX_WHITE = 16.29, AWP_CROSS = 0.18, AWP_SHOULDER = 1.0 - AWP_CROSS;
const AWP_TOE_A = (1 / AWP_CROSS - 1) * AWP_CROSS ** AGX_CONTRAST;
const AWP_SLOPE = (AGX_CONTRAST * AWP_CROSS ** (AGX_CONTRAST - 1) * AWP_TOE_A) / (AWP_CROSS ** AGX_CONTRAST + AWP_TOE_A) ** 2;
const AWP_W = ((AGX_WHITE - AWP_CROSS) ** 2 / AWP_SHOULDER) * AWP_SLOPE;
const f = (x: number) => x.toFixed(9);

const FINAL_FRAG = /* glsl */ `
uniform sampler2D tex;
uniform sampler2D glow_a;
uniform sampler2D glow_b;
uniform float glow;
uniform float toneMappingExposure;
uniform float contrast;
uniform float saturation;
varying vec2 vUv;
vec3 allenwp_curve(vec3 x) {
    const float cross_point = ${f(AWP_CROSS)};
    const float shoulder_max = ${f(AWP_SHOULDER)};
    vec3 s = x - cross_point;
    vec3 slope_s = ${f(AWP_SLOPE)} * s;
    s = slope_s * (1.0 + s / ${f(AWP_W)}) / (1.0 + (slope_s / shoulder_max));
    s += cross_point;
    vec3 t = pow(max(x, vec3(0.0)), vec3(${f(AGX_CONTRAST)}));
    t = t / (t + ${f(AWP_TOE_A)});
    return mix(s, t, vec3(lessThan(x, vec3(cross_point))));
}
vec3 tonemap_agx(vec3 color) {
    const mat3 inset = mat3(
        0.544814746488245, 0.140416948464053, 0.0888104196149096,
        0.373787398372697, 0.754137554567394, 0.178871756420858,
        0.0813978551390581, 0.105445496968552, 0.732317823964232);
    const mat3 outset = mat3(
        1.96488741169489, -0.299313364904742, -0.164352742528393,
        -0.855988495690215, 1.32639796461980, -0.238183969428088,
        -0.108898916004672, -0.0270845997150571, 1.40253671195648);
    color = inset * color;
    color = allenwp_curve(color);
    color = min(vec3(1.0), color);
    return outset * color;
}
vec3 to_srgb(vec3 c) {
    return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
}
void main() {
    vec3 c = texture2D(tex, vUv).rgb * toneMappingExposure;
    // each level at 0.3: fitted to a Godot render of the same emissive shapes (glowprobe), which the plain sum overshot ~3x
    c += (texture2D(glow_a, vUv).rgb + texture2D(glow_b, vUv).rgb) * (0.3 * glow);
    c = tonemap_agx(max(c, vec3(0.0)));
    c = to_srgb(clamp(c, 0.0, 1.0));
    c = mix(vec3(0.5), c, contrast);
    c = mix(vec3(dot(vec3(1.0), c) * 0.33333), c, saturation);
    gl_FragColor = vec4(c, 1.0);
}`;

function pass(frag: string, uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({ vertexShader: FULL_VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, toneMapped: false });
}

export interface LookOptions {
    /** the stylised post pass (CAG's --no-look turned it off) */
    look: boolean;
    /** normal creases (skipped on low quality: one less scene render) */
    normals: boolean;
    /** glow on emissives */
    glow: boolean;
    /** the scene's clear colour (Godot's background colour), linear */
    background: THREE.Color;
    exposure: number;
}

const FLAT_NORMAL = new THREE.Color().setRGB(0.5, 0.5, 1, THREE.LinearSRGBColorSpace);

export class Look {
    private sceneRT: THREE.WebGLRenderTarget;
    private normalRT: THREE.WebGLRenderTarget;
    private postRT: THREE.WebGLRenderTarget;
    /** Godot's glow mips: 1/2, 1/4 ... 1/32 of the screen, each a blurred half of the one before; levels 3 and 5 (1/8, 1/32) are drawn */
    private chain: THREE.WebGLRenderTarget[] = [];
    private glowTmp: THREE.WebGLRenderTarget[] = [];
    private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    private quadScene = new THREE.Scene();
    private quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    private normalMat = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide });
    private ink: THREE.ShaderMaterial;
    private copy = pass(COPY_FRAG, { tex: { value: null } });
    private glowH = pass(GLOW_H_FRAG, { tex: { value: null }, first: { value: 0 }, threshold: { value: 1.0 } });
    private glowV = pass(GLOW_V_FRAG, { tex: { value: null } });
    private final: THREE.ShaderMaterial;
    private black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    private w = 0;
    private h = 0;

    constructor() {
        const hdr = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, colorSpace: THREE.LinearSRGBColorSpace } as const;
        this.sceneRT = new THREE.WebGLRenderTarget(1, 1, { ...hdr, depthBuffer: true });
        this.sceneRT.depthTexture = new THREE.DepthTexture(1, 1, THREE.FloatType);
        this.sceneRT.texture.minFilter = this.sceneRT.texture.magFilter = THREE.NearestFilter;
        this.normalRT = new THREE.WebGLRenderTarget(1, 1, { type: THREE.UnsignedByteType, depthBuffer: true });
        this.normalRT.texture.minFilter = this.normalRT.texture.magFilter = THREE.NearestFilter;
        this.postRT = new THREE.WebGLRenderTarget(1, 1, { ...hdr, depthBuffer: false });
        for (let i = 0; i < 5; i++) this.chain.push(new THREE.WebGLRenderTarget(1, 1, { ...hdr, depthBuffer: false }));
        for (let i = 0; i < 5; i++) this.glowTmp.push(new THREE.WebGLRenderTarget(1, 1, { ...hdr, depthBuffer: false }));
        this.black.needsUpdate = true;
        this.ink = pass(INK_FRAG, {
            screen_tex: { value: null }, depth_tex: { value: null }, normal_tex: { value: null }, use_normals: { value: 1 },
            viewport: { value: new THREE.Vector2(1, 1) }, time: { value: 0 }, near: { value: 0.1 }, far: { value: 100 }, ortho: { value: 1 },
            ink: { value: new THREE.Vector3(0.55, 0.42, 0.6) },
            depth_edge: { value: 0.3 },
            normal_edge: { value: 1.1 },
            shadow_tint: { value: new THREE.Vector3(0.86, 0.92, 1.06) },
            light_tint: { value: new THREE.Vector3(1.05, 1.0, 0.95) },
            tone_pivot: { value: 0.025 },
            vibrance: { value: 0.6 },
            hatch: { value: 0.55 },
            grain: { value: 0.035 },
            vignette: { value: 0.55 },
            enabled: { value: 1 },
        });
        this.final = pass(FINAL_FRAG, {
            tex: { value: null }, glow_a: { value: null }, glow_b: { value: null }, glow: { value: 0.9 },
            toneMappingExposure: { value: 1.15 }, contrast: { value: 1.08 }, saturation: { value: 1.05 },
        });
        this.quadScene.add(this.quad);
        this.quad.frustumCulled = false;
    }

    private size(w: number, h: number): void {
        if (w === this.w && h === this.h) return;
        this.w = w; this.h = h;
        this.sceneRT.setSize(w, h);
        this.normalRT.setSize(w, h);
        this.postRT.setSize(w, h);
        // Godot's glow mips: the first is half the screen, each next one half of that
        this.chain.forEach((t, i) => t.setSize(Math.max(1, Math.round(w / 2 ** (i + 1))), Math.max(1, Math.round(h / 2 ** (i + 1)))));
        this.chain.forEach((t, i) => this.glowTmp[i].setSize(t.width, t.height));
    }

    private blit(r: THREE.WebGLRenderer, m: THREE.Material, target: THREE.WebGLRenderTarget | null): void {
        this.quad.material = m;
        r.setRenderTarget(target);
        r.render(this.quadScene, this.quadCam);
    }

    render(r: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.OrthographicCamera | THREE.PerspectiveCamera, cssW: number, cssH: number, time: number, o: LookOptions): void {
        const pr = r.getPixelRatio();
        const w = Math.max(1, Math.floor(cssW * pr)), h = Math.max(1, Math.floor(cssH * pr));
        this.size(w, h);
        const autoShadow = r.shadowMap.autoUpdate;
        r.shadowMap.autoUpdate = false;
        r.shadowMap.needsUpdate = true;
        const prevClear = r.getClearColor(new THREE.Color()), prevAlpha = r.getClearAlpha();
        const layers = camera.layers.mask;

        // 1. opaque scene
        camera.layers.set(0);
        // (three converts the clear colour for the target bound when it's set: bind the linear HDR target first)
        r.setRenderTarget(this.sceneRT);
        r.setClearColor(o.background, 1);
        r.clear(true, true, true);
        r.render(scene, camera);

        if (o.look && o.normals) {
            const bg = scene.background;
            scene.background = null;
            scene.overrideMaterial = this.normalMat;
            r.setRenderTarget(this.normalRT);
            r.setClearColor(FLAT_NORMAL, 1);
            r.clear(true, true, true);
            r.render(scene, camera);
            scene.overrideMaterial = null;
            scene.background = bg;
        }

        // 2. post pass into postRT, copied back over the scene colour (its depth stays for the overlay pass)
        const u = this.ink.uniforms;
        u.screen_tex.value = this.sceneRT.texture;
        u.depth_tex.value = this.sceneRT.depthTexture;
        u.normal_tex.value = this.normalRT.texture;
        u.use_normals.value = o.normals ? 1 : 0;
        u.viewport.value.set(w, h);
        u.time.value = time;
        u.near.value = camera.near;
        u.far.value = camera.far;
        u.ortho.value = (camera as THREE.OrthographicCamera).isOrthographicCamera ? 1 : 0;
        u.enabled.value = o.look ? 1 : 0;
        this.blit(r, this.ink, this.postRT);
        this.copy.uniforms.tex.value = this.postRT.texture;
        this.blit(r, this.copy, this.sceneRT);

        // 3. transparent things, on top
        camera.layers.set(OVERLAY);
        r.setRenderTarget(this.sceneRT);
        const bg = scene.background;
        scene.background = null;
        r.render(scene, camera);
        scene.background = bg;
        camera.layers.mask = layers;

        // 4. glow, tonemap, grade
        if (o.glow) {
            for (let i = 0; i < this.chain.length; i++) {
                this.glowH.uniforms.tex.value = i === 0 ? this.sceneRT.texture : this.chain[i - 1].texture;
                this.glowH.uniforms.first.value = i === 0 ? 1 : 0;
                this.blit(r, this.glowH, this.glowTmp[i]);
                this.glowV.uniforms.tex.value = this.glowTmp[i].texture;
                this.blit(r, this.glowV, this.chain[i]);
            }
        }
        const f = this.final.uniforms;
        f.tex.value = this.sceneRT.texture;
        f.glow_a.value = o.glow ? this.chain[2].texture : this.black;
        f.glow_b.value = o.glow ? this.chain[4].texture : this.black;
        f.toneMappingExposure.value = o.exposure;
        this.blit(r, this.final, null);

        r.setClearColor(prevClear, prevAlpha);
        r.shadowMap.autoUpdate = autoShadow;
    }

    dispose(): void {
        for (const t of [this.sceneRT, this.normalRT, this.postRT, ...this.chain, ...this.glowTmp]) t.dispose();
        for (const m of [this.ink, this.copy, this.glowH, this.glowV, this.final, this.normalMat]) m.dispose();
        this.quad.geometry.dispose();
        this.black.dispose();
    }
}
