// One Wobble RNG aura on one player: a cloud of sparks moved by the GPU, and on top of it a layer for each tier
// it reaches, so a rarer aura always looks bigger:
//
//   every aura   sparks (THREE.Points; the vertex shader moves them: no work per spark on the CPU)
//   uncommon+    a soft backlight behind the body (it outlines the player rather than covering them)
//   rare+        a sigil on the ground (more of it drawn the rarer it is), and the aura's title over the head
//   epic+        a pillar of light, bright at its edges and clear in front of the player, rings rising up it
//   legendary+   comets orbiting the player, each with a tail (one draw for all of them)
//   mythic+      wings of light (a second, inner pair from celestial)
//   celestial+   a halo and a shimmering shell
//   divine+      a turning sunburst behind the player
//   impossible   a beam into the sky, rings climbing round the player, and shockwaves along the ground
//
// ...and the aura's own centrepiece (sigs.ts), if it has one. Everything is additive light in HDR colours, so the
// bloom pass makes it glow (and it still looks right without bloom on low quality).
//
// Every tier has a rhythm of its own (beatAt): a slow breath for the plainest, a pulse from rare up, a stronger
// one with an off-beat from mythic, a heartbeat for the impossible ones. The layers brighten on the beat.
//
// The player must always show through their aura, close up and from any side: nothing bright sits on the body.
// Glows that belong "behind" the player are pushed away from the camera every frame (Backs), so they frame the
// body from the front, the back and the side alike; shells and pillars light only their edges; sparks keep off
// the body and fade where they cross it.
//
// For anyone who asked for less motion (prefers-reduced-motion) an aura runs at under half speed, with no beat and
// no flashing or jitter.
//
// Less detail (low quality, or a wearer far off: setDetail) means fewer sparks, and past a point the layers that add
// least go too (`lod`): the dust, the shell, the climbing rings, the inner wings, the second sunburst, the beam's haze,
// all but one shockwave and the comets; further still the wings, the sunburst and the shockwaves. The sigil, the pillar,
// the beam and the centrepiece stay, so an aura still reads as itself from across the town.
//
// The group isn't parented to the avatar (which is rebuilt when the look changes): the AuraLayer moves it.

import * as THREE from 'three';
import { AURA, TIERS, tierRank, oddsText, type Aura, type Motion, type Tier } from '../../../shared/rng/auras';
import { emblemTexture, FLIP_FRAMES, flipTexture, glowTexture, isFlip, paintTexture, sparkAtlas, sparkTexture, titleCanvas, wingTexture, type FlipInfo, type Painted } from './textures';
import { makeSig, type SigFx } from './sigs';

/** a GLSL hue wheel, shared with the centrepieces */
export const HUE_GLSL = 'vec3 hue(float h){ vec3 k = clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); return k * k * (3.0 - 2.0 * k); }';
/**
 * pow that can't go wrong: GLSL's pow is undefined below zero, and a uv that runs a hair past 1 makes `1.0 - y`
 * negative. On some GPUs (Direct3D through ANGLE) that's a NaN, and the bloom pass smears one NaN into big black
 * boxes. Every shader here uses spow.
 */
export const SAFE_GLSL = 'float spow(float x, float e){ return pow(max(x, 1e-5), e); }';

/**
 * playing a flipbook (textures.ts) on points: the vertex shader works out which frame a particle is on, the frame after
 * it and how far it has melted into that one (setFlip; a point is one vertex, so that's the same for all its pixels and
 * no pixel works it out again), and the fragment shader reads those frames off the strip (only the one, when it isn't
 * melting). With uFrames 1 the texture is a still picture.
 */
export const FLIP_VS = `uniform float uFrames; uniform float uFps; uniform float uLife; uniform float uSpin; uniform float uBlend; varying vec3 vFlip;
// life: how far through its life the particle is (0..1), for a flipbook played once; off: its own place in a loop
float flipFrame(float life, float off) { return uLife > 0.5 && life >= 0.0 ? clamp(life, 0.0, 0.999) * uFrames : uT * uFps + off * uFrames; }
void setFlip(float fr) {
    float f0 = floor(fr), last = uFrames - 1.0;
    float f1 = uLife > 0.5 ? min(f0 + 1.0, last) : mod(f0 + 1.0, uFrames);
    f0 = uLife > 0.5 ? min(f0, last) : mod(f0, uFrames);
    vFlip = vec3(f0, f1, uBlend < 0.01 ? 0.0 : smoothstep(1.0 - uBlend, 1.0, fract(fr)));
}`;
export const FLIP_FS = `uniform float uFrames; varying vec3 vFlip;
vec4 flipTex(sampler2D tex, vec2 uv) {
    if (uFrames < 1.5) return texture2D(tex, uv);
    vec2 q = vec2(clamp(uv.x, 0.004, 0.996), uv.y);
    vec4 a = texture2D(tex, vec2((vFlip.x + q.x) / uFrames, q.y));
    // (the same for every pixel of a point, so the whole point takes one way or the other)
    if (vFlip.z <= 0.0) return a;
    return mix(a, texture2D(tex, vec2((vFlip.y + q.x) / uFrames, q.y)), vFlip.z);
}`;
/** the uniforms that play `tex` if it's a flipbook (and say it's a still picture if not) */
export function flipUniforms(tex: THREE.Texture): Record<'uFrames' | 'uFps' | 'uLife' | 'uBlend' | 'uSpin', { value: number }> {
    const f = tex.userData.flip as FlipInfo | undefined;
    return {
        uFrames: { value: f ? FLIP_FRAMES : 1 }, uFps: { value: f?.fps ?? 0 }, uLife: { value: f?.life ? 1 : 0 },
        uBlend: { value: f?.blend ?? 0 }, uSpin: { value: f?.upright ? 0 : 1 },
    };
}

const MOTION: Record<Motion, number> = { rise: 0, fall: 1, orbit: 2, swirl: 3, spiral: 4, pulse: 5, burst: 6 };

/**
 * a second cloud of painted particles under every aura's sparks, in the stuff the aura is made of: flames and
 * smoke for the fiery ones, spray for the sea, glitter for ice and stars, blossom for flowers, crackles for the
 * electric ones. [texture, how it moves, how many of the aura's sparks it adds, how big]
 */
type Dust = [Painted, Motion, number, number];
const DUST: Record<string, Dust> = {
    fizz: ['dot', 'rise', 0.5, 0.6], pebble: ['smoke', 'pulse', 0.35, 1.3], seafoam: ['spray', 'rise', 0.5, 0.8], jelly: ['glitter', 'pulse', 0.4, 0.8],
    sprinkle: ['glitter', 'fall', 0.5, 0.7], ember: ['flame', 'rise', 0.45, 0.9], clover: ['petal', 'spiral', 0.4, 0.9], glowworm: ['glitter', 'orbit', 0.5, 0.7],
    lantern: ['flame', 'orbit', 0.3, 0.8], bubblegum: ['bubble', 'swirl', 0.4, 0.9],
    sherbet: ['glitter', 'rise', 0.5, 0.8], tidepool: ['spray', 'swirl', 0.5, 0.9], kite: ['blossom', 'spiral', 0.4, 0.8], cinder: ['smoke', 'rise', 0.35, 1.4],
    frostbite: ['glitter', 'fall', 0.5, 0.8], honeycomb: ['glitter', 'orbit', 0.4, 0.8], neon: ['ring', 'pulse', 0.35, 1.0], thunderclap: ['spark', 'burst', 0.3, 1.0],
    lighthouse: ['glitter', 'orbit', 0.5, 0.8], carousel: ['glitter', 'orbit', 0.5, 0.8], stardust: ['streak', 'fall', 0.3, 1.1], riptide: ['bubble', 'rise', 0.4, 0.8],
    wildfire: ['smoke', 'rise', 0.3, 1.5], moonjelly: ['glitter', 'fall', 0.5, 0.8], prism: ['glitter', 'swirl', 0.5, 0.8],
    finale: ['streak', 'burst', 0.4, 1.0], aurora: ['glitter', 'swirl', 0.5, 0.8], glacier: ['glitter', 'orbit', 0.5, 0.9], voltage: ['glitter', 'pulse', 0.35, 1.0],
    petalstorm: ['blossom', 'swirl', 0.5, 1.0],
    leviathan: ['spray', 'spiral', 0.5, 1.0], solarflare: ['flame', 'burst', 0.4, 1.1], monarch: ['glitter', 'fall', 0.5, 0.9], nebula: ['smoke', 'swirl', 0.3, 1.6],
    starforge: ['flame', 'spiral', 0.4, 1.0], eventide: ['glitter', 'fall', 0.5, 0.9], clockwork: ['glitter', 'orbit', 0.5, 0.8],
    genesis: ['blossom', 'spiral', 0.5, 1.0], cosmic: ['glitter', 'swirl', 0.5, 0.9], lastwobble: ['streak', 'fall', 0.4, 1.0], halcyon: ['blossom', 'fall', 0.4, 1.0],
    everything: ['glitter', 'burst', 0.5, 0.9], zeropoint: ['smoke', 'swirl', 0.35, 1.6], wobbleverse: ['glitter', 'spiral', 0.5, 0.9],
    puddle: ['spray', 'fall', 0.5, 0.8], galerider: ['blossom', 'spiral', 0.4, 0.8], snowglobe: ['glitter', 'fall', 0.5, 0.8], mirage: ['smoke', 'rise', 0.3, 1.5],
    wish: ['streak', 'fall', 0.35, 1.1], pinwheel: ['blossom', 'orbit', 0.4, 0.8], moonfang: ['smoke', 'orbit', 0.3, 1.4], monsoon: ['spray', 'fall', 0.5, 0.9],
    sunburst: ['flame', 'burst', 0.4, 1.0], frostcrown: ['glitter', 'orbit', 0.5, 0.9], riftwalker: ['glitter', 'pulse', 0.45, 0.8], constellation: ['streak', 'fall', 0.35, 1.0],
    bloodtide: ['smoke', 'spiral', 0.3, 1.5], paradox: ['glitter', 'burst', 0.5, 0.9], tear: ['glitter', 'burst', 0.5, 0.9],
};
const dustOf = (a: Aura): Dust => DUST[a.id] ?? ['glitter', a.motion, 0.4, 0.8];

/** things an aura tells the town about (sound): one of its lightning bolts struck `p`, in `obj`'s frame */
export const auraHooks: { zap?: (id: string, p: THREE.Vector3, obj: THREE.Object3D) => void } = {};
/** sparks for each tier at full detail (quality and distance take some away) */
const SPARKS: Record<Tier, number> = { common: 16, uncommon: 26, rare: 44, epic: 72, legendary: 110, mythic: 150, celestial: 200, divine: 260, impossible: 380 };
/** how bright, in HDR (the bloom pass picks up anything over about 1.25 by day) */
const BRIGHT: Record<Tier, number> = { common: 1, uncommon: 1.15, rare: 1.35, epic: 1.55, legendary: 1.75, mythic: 1.9, celestial: 2.05, divine: 2.2, impossible: 2.4 };
/** how big the whole aura is */
const SCALE: Record<Tier, number> = { common: 0.9, uncommon: 1, rare: 1.05, epic: 1.12, legendary: 1.2, mythic: 1.3, celestial: 1.4, divine: 1.5, impossible: 1.65 };
/** the detail (quality times distance) an aura needs to draw every layer, and below which it draws only what reads from far */
const LOD_FULL = 0.6, LOD_FAR = 0.2;
/** beats a second, by tier rank */
const TEMPO = [0.2, 0.24, 0.5, 0.55, 0.6, 0.62, 0.66, 0.7, 0.75];

/**
 * how strong the beat is at time t (0..1), by tier rank: a slow breath for common and uncommon, a pulse from rare,
 * a pulse and an off-beat from mythic, a heartbeat (lub-dub) for impossible. Calm (reduced motion): no beat.
 */
export function beatAt(rank: number, t: number, calm = false): number {
    if (calm) return 0.5;
    const tempo = TEMPO[Math.max(0, Math.min(TEMPO.length - 1, rank))]!;
    if (rank < 2) return 0.5 + 0.5 * Math.sin(t * tempo * Math.PI * 2);
    const ph = (t * tempo) % 1;
    let b = Math.exp(-ph * 7);
    if (rank >= 8) b += ph > 0.2 ? 0.75 * Math.exp(-(ph - 0.2) * 9) : 0;
    else if (rank >= 5) b += 0.4 * Math.exp(-((ph + 0.5) % 1) * 9);
    return Math.min(1, b);
}

/** how vivid a colour is, 0 (grey, white or black) to 1 */
export function vivid(hex: string): number {
    const c = new THREE.Color(hex), mx = Math.max(c.r, c.g, c.b), mn = Math.min(c.r, c.g, c.b);
    return mx - mn;
}

/**
 * how much of a wing (on the player's back) to show with the camera at `eye` (in the aura's frame): all of it
 * from the front or far off, under half from close behind, where the wings would sit between camera and player
 */
export function wingSee(eye: THREE.Vector3): number {
    const d = Math.hypot(eye.x, eye.z) || 1, behind = Math.max(0, -eye.z / d);
    const near = Math.min(1, Math.max(0, (32 - Math.hypot(d, eye.y - 4)) / 20));
    return 1 - 0.55 * behind * near;
}

/** does this browser ask for less motion? */
export const prefersCalm = (): boolean => {
    try { return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
};

/** an aura colour as HDR light: its brightest channel lifted to `k` (so dark colours glow as much as light ones) */
export function hdr(hex: string, k: number): THREE.Color {
    const c = new THREE.Color(hex);
    const m = Math.max(c.r, c.g, c.b, 0.08);
    return c.multiplyScalar(k / m);
}

/**
 * things that belong behind the player, whichever side the camera is on: each frame each is moved `push` away
 * from the camera (on the ground plane) from where it was put, and turned to face it if asked. Only for direct
 * children of the aura's group (or of a centrepiece's, which sits on it): `eye` is the camera in that frame.
 */
export class Backs {
    private list: { o: THREE.Object3D; base: THREE.Vector3; push: number; face: boolean }[] = [];
    add<O extends THREE.Object3D>(o: O, push: number, face = false): O { this.list.push({ o, base: o.position.clone(), push, face }); return o; }
    place(eye: THREE.Vector3): void {
        for (const b of this.list) {
            const dx = eye.x - b.base.x, dz = eye.z - b.base.z, d = Math.hypot(dx, dz) || 1;
            b.o.position.set(b.base.x - dx / d * b.push, b.base.y, b.base.z - dz / d * b.push);
            if (b.face) b.o.rotation.y = Math.atan2(dx, dz);
        }
    }
}

const SPARK_VS = /* glsl */ `
uniform float uT; uniform float uSize; uniform float uScale; uniform float uMotion; uniform float uPx; uniform float uSpeed;
uniform vec3 uCol; uniform vec3 uCol2; uniform float uRain; uniform float uBright; uniform float uBeat; uniform float uAtlas; uniform float uTwinkle; uniform float uOff;
attribute vec4 seed;
varying vec3 vCol; varying float vA; varying vec2 vRot; varying vec2 vCell;
const float TAU = 6.2831853;
${HUE_GLSL}
${SAFE_GLSL}
${FLIP_VS}
void main() {
    // (uOff: the dust layer reuses the sparks' seeds, shifted so it doesn't sit on them)
    float ph = fract(uT * uSpeed * (0.7 + seed.w * 0.6) + seed.x + uOff);
    float a0 = (seed.z + uOff * 0.618) * TAU;
    float fade = sin(ph * 3.14159);
    float phi = acos(clamp(2.0 * seed.y - 1.0, -1.0, 1.0));
    vec3 dir = vec3(sin(phi) * cos(a0), cos(phi), sin(phi) * sin(a0));
    vec3 p;
    int m = int(uMotion + 0.5);
    if (m == 0) {          // rise: drifting up round the body
        float r = 1.4 + seed.y * 1.6, a = a0 + ph * 1.6;
        p = vec3(cos(a) * r, ph * 8.5, sin(a) * r);
    } else if (m == 1) {   // fall: drifting down from over the head
        float r = 1.3 + seed.y * 2.2, a = a0 + ph * 0.8;
        p = vec3(cos(a) * r + sin(ph * 6.0 + seed.w * 6.0) * 0.35, 9.5 - ph * 9.5, sin(a) * r);
    } else if (m == 2) {   // orbit: rings round the body, always there, twinkling
        float dirn = seed.x > 0.5 ? 1.0 : -1.0;
        float r = 2.2 + seed.y * 1.3, a = a0 + uT * (0.6 + seed.w * 0.9) * dirn;
        p = vec3(cos(a) * r, 0.8 + seed.y * 7.0 + sin(uT * 1.3 + a0) * 0.4, sin(a) * r);
        fade = 0.55 + 0.45 * sin(uT * 3.0 + seed.x * TAU);
        // (a flipbook played once over a life goes back to its start each time round: fade it out and in there)
        if (uLife > 0.5 && uFrames > 1.5) fade *= sin(ph * 3.14159);
    } else if (m == 3) {   // swirl: a little whirlwind, narrowing as it climbs
        float a = a0 + ph * TAU * 1.5 + uT * 0.8, r = 1.3 + (1.0 - ph) * 2.4;
        p = vec3(cos(a) * r, 0.4 + ph * 8.5, sin(a) * r);
    } else if (m == 4) {   // spiral: three strands winding up
        float strand = floor(seed.w * 3.0);
        float a = ph * TAU * 2.0 + strand * TAU / 3.0 + uT * 0.5, r = 2.3 - ph * 0.5 + (seed.y - 0.5) * 0.3;
        p = vec3(cos(a) * r, ph * 10.0, sin(a) * r);
    } else if (m == 5) {   // pulse: breathing out from the chest, a ring at a time
        p = vec3(0.0, 3.6, 0.0) + dir * (1.5 + ph * 3.0);
        fade = (1.0 - ph) * smoothstep(0.0, 0.12, ph);
    } else {               // burst: thrown out and falling
        p = vec3(0.0, 3.6, 0.0) + dir * (1.3 + ph * 5.5) - vec3(0.0, ph * ph * 3.0, 0.0);
        fade = spow(1.0 - ph, 1.5) * smoothstep(0.0, 0.05, ph);
    }
    p.xz *= uScale; p.y *= mix(1.0, uScale, 0.5);
    // keep off the player: a spark close to the body (in its height) fades, and none goes under the ground
    float off = max(smoothstep(1.0, 1.8, length(p.xz)), smoothstep(6.8, 7.6, p.y));
    fade *= mix(0.15, 1.0, off) * smoothstep(-0.2, 0.3, p.y);
    // the rarer ones twinkle
    fade *= 1.0 - uTwinkle * 0.55 * (0.5 + 0.5 * sin(uT * 9.0 + seed.z * 40.0));
    vec3 c = mix(uCol, uCol2, seed.y);
    if (uRain > 0.5) c = hue(fract(seed.y + uT * 0.12 + p.y * 0.03)) * uBright;
    vCol = c * (0.85 + 0.35 * uBeat);
    // the spin, as the cosine and sine its pixels turn by
    float rot = (seed.x * TAU + uT * (seed.y - 0.5) * 4.0) * uSpin;
    vRot = vec2(cos(rot), sin(rot));
    setFlip(flipFrame(ph, seed.z));
    float cell = floor(fract(seed.w * 7.31 + seed.x * 3.7) * 8.999);
    vCell = vec2(mod(cell, 3.0), floor(cell / 3.0));
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    // (a spark right at the camera fades rather than filling the screen)
    float d = -mv.z;
    vA = fade * smoothstep(0.8, 3.0, d);
    gl_PointSize = min(uSize * (0.55 + seed.w * 0.9) * (0.5 + 0.5 * fade) * uPx / max(0.5, d), 0.12 * uPx);
}`;

const SPARK_FS = /* glsl */ `
uniform sampler2D uTex; uniform float uAlpha; uniform float uAtlas;
varying vec3 vCol; varying float vA; varying vec2 vRot; varying vec2 vCell;
${FLIP_FS}
void main() {
    vec2 uv = gl_PointCoord - 0.5;
    uv = mat2(vRot.x, -vRot.y, vRot.y, vRot.x) * uv + 0.5;
    uv.y = 1.0 - uv.y;
    // the atlas: three across, three down, its first row at the top of the picture
    if (uAtlas > 0.5) uv = (clamp(uv, 0.02, 0.98) + vec2(vCell.x, 2.0 - vCell.y)) / 3.0;
    vec4 t = flipTex(uTex, uv);
    float a = t.a * vA * uAlpha;
    if (a < 0.004) discard;
    gl_FragColor = vec4(vCol * t.rgb, a);
}`;

const RING_FS = /* glsl */ `
uniform float uT; uniform vec3 uCol; uniform vec3 uCol2; uniform float uAlpha; uniform float uRain; uniform float uBright; uniform float uK;
uniform float uBeat; uniform float uRank;
varying vec2 vUv;
${HUE_GLSL}
float line(vec2 p, float ang, float d, float halfLen, float w) {
    vec2 n = vec2(cos(ang), sin(ang));
    float along = abs(dot(p, vec2(-n.y, n.x)));
    return smoothstep(w, 0.0, abs(dot(p, n) - d)) * step(along, halfLen);
}
void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p), a = atan(p.y, p.x), u = a / 6.2831853;
    // the rims, and a ring of dashes running round
    float v = smoothstep(0.035, 0.0, abs(r - 0.93)) + smoothstep(0.02, 0.0, abs(r - 0.78)) * 0.7;
    v += step(0.5, fract(u * 28.0 + uT * 0.35)) * smoothstep(0.025, 0.0, abs(r - 0.855));
    // epic+: runes between the rims, turning the other way
    if (uRank >= 3.0) v += step(0.62, fract(u * 40.0 - uT * 0.2)) * step(0.3, fract(u * 5.0 + 0.1)) * smoothstep(0.03, 0.0, abs(r - 0.69)) * 0.8;
    else v += step(0.55, fract(u * 9.0 - uT * 0.12)) * smoothstep(0.06, 0.0, abs(r - 0.6)) * 0.55;
    // legendary+: a six-pointed star drawn inside
    if (uRank >= 4.0) {
        float s = 0.0;
        for (int i = 0; i < 6; i++) s += line(p, float(i) * 1.0471976 + 0.5236, 0.3, 0.52, 0.018);
        v += min(s, 1.0) * 0.75;
        v += smoothstep(0.02, 0.0, abs(r - 0.6)) * 0.6;
    }
    // mythic+: an inner wheel of spokes
    if (uRank >= 5.0) v += step(0.82, fract(u * 12.0 + uT * 0.25)) * smoothstep(0.58, 0.5, r) * smoothstep(0.2, 0.3, r) * 0.45;
    // a wave out from the feet on every beat
    float wr = 0.25 + (1.0 - uBeat) * 0.7;
    v += smoothstep(0.05, 0.0, abs(r - wr)) * uBeat * 0.8;
    v += smoothstep(1.0, 0.0, r) * 0.12 * (0.6 + 0.4 * uBeat);
    vec3 c = mix(uCol, uCol2, 0.5 + 0.5 * sin(a * 3.0 + uT));
    if (uRain > 0.5) c = hue(fract(u + uT * 0.1)) * uBright;
    gl_FragColor = vec4(c, v * uAlpha * uK * smoothstep(1.0, 0.96, r) * (0.8 + 0.35 * uBeat));
}`;

/** for a surface lit at its edges: uv, and how side-on the surface is to the camera (1 at the outline) */
const EDGE_VS = /* glsl */ `
varying vec2 vUv; varying float vEdge; varying vec3 vP;
void main() {
    vUv = uv; vP = position;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vEdge = 1.0 - abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz)));
    gl_Position = projectionMatrix * mv;
}`;

const PILLAR_FS = /* glsl */ `
uniform float uT; uniform vec3 uCol; uniform vec3 uCol2; uniform float uAlpha; uniform float uRain; uniform float uBright; uniform float uK; uniform float uBeat;
varying vec2 vUv; varying float vEdge;
${HUE_GLSL}
${SAFE_GLSL}
void main() {
    float y = clamp(vUv.y, 0.0, 1.0);
    // bright at the outline, almost clear where it passes in front of the player
    float edge = mix(0.1, 1.0, spow(vEdge, 1.4));
    float rings = smoothstep(0.82, 1.0, fract(y * 5.0 - uT * 0.55));
    float streaks = 0.65 + 0.35 * sin(vUv.x * 6.2831853 * 5.0 + uT * 1.7);
    float v = spow(1.0 - y, 1.6) * (streaks * 0.7 + rings * 1.2) * edge * (0.75 + 0.5 * uBeat);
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
uniform float uT; uniform vec3 uCol; uniform vec3 uCol2; uniform float uAlpha; uniform float uRain; uniform float uBright; uniform float uK; uniform float uBeat;
varying vec3 vN; varying vec3 vV; varying vec3 vP;
${HUE_GLSL}
${SAFE_GLSL}
void main() {
    float f = spow(1.0 - abs(dot(normalize(vN), normalize(vV))), 3.0);
    float shimmer = 0.6 + 0.4 * sin(vP.y * 3.0 + uT * 2.0 + sin(vP.x * 2.0 + uT));
    // a band of light sweeping up the shell
    float scan = smoothstep(0.08, 0.0, abs(fract(vP.y * 0.1 - uT * 0.22) - 0.5)) * spow(f, 0.4);
    vec3 c = mix(uCol, uCol2, 0.5 + 0.5 * sin(vP.y + uT));
    if (uRain > 0.5) c = hue(fract(vP.y * 0.08 + uT * 0.1)) * uBright;
    gl_FragColor = vec4(c, (f * shimmer + scan * 0.6) * uAlpha * uK * (0.8 + 0.4 * uBeat));
}`;

const BEAM_FS = /* glsl */ `
uniform float uT; uniform vec3 uCol; uniform vec3 uCol2; uniform float uAlpha; uniform float uRain; uniform float uBright; uniform float uK; uniform float uBeat;
varying vec2 vUv;
${HUE_GLSL}
void main() {
    float y = clamp(vUv.y, 0.0, 1.0);
    // strands twisting up it, and bursts of light racing up on the beat
    float strands = 0.5 + 0.5 * sin(vUv.x * 6.2831853 * 3.0 + y * 700.0 - uT * 5.0);
    float surge = smoothstep(0.8, 1.0, fract(y * 30.0 - uT * 0.9));
    float v = (0.45 + 0.35 * strands + 0.7 * surge) * (0.75 + 0.5 * uBeat);
    v *= smoothstep(1.0, 0.55, y) * smoothstep(0.0, 0.006, y);
    vec3 c = mix(uCol, uCol2, 0.5 + 0.5 * sin(y * 40.0 - uT * 2.0));
    if (uRain > 0.5) c = hue(fract(y * 4.0 - uT * 0.2)) * uBright;
    gl_FragColor = vec4(c, v * uAlpha * uK);
}`;

/**
 * impossible: the climbing rings are lit only where CLIMB_FS's ring is (a band 0.035 of the height, two at a time), so
 * rather than shade the whole cone for them, two thin bands of it are drawn and the vertex shader puts each where its
 * ring is now. band: x the angle round, y which edge of the band (-1 bottom, 1 top), z which ring. The cone is the
 * one CylinderGeometry(uR1, uR0, uH) would make, with the same uv and normals, so CLIMB_FS draws exactly what it did.
 */
const CLIMB_VS = /* glsl */ `
uniform float uT; uniform float uR0; uniform float uR1; uniform float uH;
attribute vec3 band;
varying vec2 vUv; varying float vEdge;
void main() {
    // the ring's middle, where CLIMB_FS's ph is 0.5, and the band's edges either side of it (where its ring has faded out)
    float y = clamp(fract((band.z + 0.5 + uT * 0.35) * 0.5) + band.y * 0.0175, 0.0, 1.0);
    float r = mix(uR0, uR1, y);
    vec3 p = vec3(sin(band.x) * r, (y - 0.5) * uH, cos(band.x) * r);
    vec3 n = normalize(vec3(sin(band.x), (uR0 - uR1) / uH, cos(band.x)));
    vUv = vec2(band.x / 6.2831853, y);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vEdge = 1.0 - abs(dot(normalize(normalMatrix * n), normalize(-mv.xyz)));
    gl_Position = projectionMatrix * mv;
}`;

/** the climbing rings' two bands (CLIMB_VS places them), `seg` segments round, for a cone this big */
function climbBands(seg: number, r0: number, r1: number, h: number): THREE.BufferGeometry {
    const band = new Float32Array(2 * (seg + 1) * 2 * 3), idx: number[] = [];
    let v = 0;
    for (let k = 0; k < 2; k++) {
        const base = v;
        for (let i = 0; i <= seg; i++) for (const edge of [-1, 1]) { band.set([i / seg * Math.PI * 2, edge, k], v * 3); v++; }
        for (let i = 0; i < seg; i++) { const a = base + i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(v * 3), 3));
    g.setAttribute('band', new THREE.BufferAttribute(band, 3));
    g.setIndex(idx);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Math.hypot(Math.max(r0, r1), h / 2));
    return g;
}

/** impossible: thin rings of light climbing round the player and widening as they go */
const CLIMB_FS = /* glsl */ `
uniform float uT; uniform vec3 uCol; uniform vec3 uCol2; uniform float uAlpha; uniform float uRain; uniform float uBright; uniform float uK; uniform float uBeat;
varying vec2 vUv; varying float vEdge;
${HUE_GLSL}
${SAFE_GLSL}
void main() {
    float y = clamp(vUv.y, 0.0, 1.0);
    float ph = fract(y * 2.0 - uT * 0.35);
    float ring = smoothstep(0.035, 0.0, abs(ph - 0.5));
    float v = ring * spow(1.0 - y, 0.8) * smoothstep(0.0, 0.08, y) * mix(0.35, 1.0, vEdge) * (0.7 + 0.6 * uBeat);
    vec3 c = mix(uCol2, uCol, y);
    if (uRain > 0.5) c = hue(fract(y * 1.5 + uT * 0.15)) * uBright;
    gl_FragColor = vec4(c, v * uAlpha * uK);
}`;

/** legendary+: comets round the player, all in one draw. seed: x the comet, y how far down its tail (0 its head) */
const COMET_VS = /* glsl */ `
uniform float uT; uniform float uPx; uniform float uSize; uniform float uR; uniform float uBeat;
uniform vec3 uCol; uniform vec3 uCol2; uniform float uRain; uniform float uBright;
attribute vec4 seed;
varying vec3 vC; varying float vA;
${HUE_GLSL}
void main() {
    float i = seed.x, k = seed.y;
    float tx = mod(i * 1.1, 1.2) - 0.6, ty = i * 2.1, tz = mod(i * 0.7, 0.9) - 0.45;
    float th = ty + uT * (1.3 + mod(i, 3.0) * 0.45) - k * 0.9;
    vec3 q = vec3(uR * cos(tz), uR * sin(tz), 0.0);
    q = vec3(q.x * cos(th), q.y, -q.x * sin(th));
    q = vec3(q.x, q.y * cos(tx) - q.z * sin(tx), q.y * sin(tx) + q.z * cos(tx));
    vec3 p = q + vec3(0.0, 3.8, 0.0);
    vC = (mod(i, 2.0) > 0.5 ? uCol2 : uCol) * (1.0 + (1.0 - k) * 0.4 * uBeat);
    if (uRain > 0.5) vC = hue(fract(i * 0.17 + uT * 0.12 + k * 0.1)) * uBright;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float d = -mv.z;
    vA = (1.0 - k) * (1.0 - k) * smoothstep(0.8, 3.0, d);
    gl_PointSize = min(uSize * mix(1.0, 0.25, k) * uPx / max(0.5, d), 0.12 * uPx);
}`;
const COMET_FS = /* glsl */ `
uniform sampler2D uTex; uniform float uAlpha; varying vec3 vC; varying float vA;
void main() { vec4 t = texture2D(uTex, vec2(gl_PointCoord.x, 1.0 - gl_PointCoord.y)); float a = t.a * vA * uAlpha; if (a < 0.004) discard; gl_FragColor = vec4(vC * t.rgb, a); }`;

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
    /** the tier's beat now, 0..1 (beatAt) */
    uBeat: THREE.IUniform<number>;
}

/**
 * Light that adds up, drawn both sides in one go. three draws a transparent two-sided material twice (its back faces,
 * then its front) and flags it changed before each, so it looks up the material's program twice a draw: for light that
 * only adds, the order makes no difference, so every two-sided aura material passes `forceSinglePass` (`ADD`).
 */
export const ADD = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, forceSinglePass: true } as const;

/** an additive, glowing shader material on the aura's shared uniforms */
export function glowMaterial(u: AuraUniforms, fs: string, vs = UV_VS, gain = 1, side: THREE.Side = THREE.DoubleSide, extra: Record<string, THREE.IUniform> = {}): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({ uniforms: { ...u, uK: { value: gain }, ...extra }, vertexShader: vs, fragmentShader: fs, side, ...ADD });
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
    /** less motion: slower, no beat, nothing flashing (left out: the browser's prefers-reduced-motion) */
    calm?: boolean;
}

const eyeV = new THREE.Vector3(), seenP = new THREE.Vector3(), seenBox = new THREE.Box3();

/** one aura on one player */
export class AuraFx {
    readonly group = new THREE.Group();
    readonly aura: Aura;
    readonly u: AuraUniforms;
    /** less motion (reduced motion) */
    readonly calm: boolean;
    private points: THREE.Points;
    private sparkMat: THREE.ShaderMaterial;
    private sparkN: number;
    private dust: THREE.Points;
    private dustK: number;
    private glow: THREE.Sprite | null = null;
    private ring: THREE.Mesh | null = null;
    private pillar: THREE.Mesh | null = null;
    private wings: THREE.Object3D[] = [];
    private wingMats: THREE.Material[] = [];
    private halo: THREE.Mesh | null = null;
    private burst: THREE.Sprite[] = [];
    private beam: THREE.Group | null = null;
    private waves: THREE.Mesh[] = [];
    private title: THREE.Sprite | null = null;
    private sig: SigFx | null = null;
    private rank: number;
    private backs = new Backs();
    /** the camera, in the world, when the aura was last drawn (for what has to stay behind the player) */
    private camW = new THREE.Vector3(0, 9, 40);
    private eye = new THREE.Vector3(0, 9, 40);
    /** plain materials that fade with the aura, and their own opacity */
    private fades: [THREE.Material, number][] = [];
    /** plain materials that go round the colours on a rainbow aura: the material, its place on the wheel, its brightness */
    private rains: [THREE.Material & { color: THREE.Color }, number, number][] = [];
    /** how much of it shows (the layer fades auras in and out) */
    private shown = 0;
    target = 1;
    /** the layers that go with less detail, and from which level of detail (`lod`) they're gone */
    private lods: [THREE.Object3D, 1 | 2][] = [];
    /** the level of detail now: 0 everything, 1 without the layers that add least, 2 only what reads from far off */
    lod = -1;

    constructor(id: string, private opts: FxOpts) {
        const a = AURA.get(id) ?? AURA.get('fizz')!;
        this.aura = a;
        this.calm = opts.calm ?? prefersCalm();
        const tier = a.tier, k = BRIGHT[tier];
        const rank = this.rank = tierRank(tier);
        this.u = {
            uT: { value: 0 }, uCol: { value: hdr(a.col, k) }, uCol2: { value: hdr(a.col2, k) },
            uRain: { value: a.rainbow ? 1 : 0 }, uBright: { value: k }, uAlpha: { value: 0 }, uPx: { value: 600 }, uBeat: { value: 0.5 },
        };
        const scale = SCALE[tier];
        const at = (t: Tier) => rank >= tierRank(t);
        this.group.name = 'aura:' + a.id;

        // ---- sparks ----
        this.sparkN = Math.max(6, Math.round(SPARKS[tier] * opts.detail));
        // the aura that is every aura at once throws every kind of spark
        const atlas = a.id === 'everything';
        // (the flare and the bubble play as flipbooks: a flare turning and breathing, a bubble swelling and popping)
        const sTex = atlas ? sparkAtlas() : a.spark === 'spark' ? flipTexture('star') : a.spark === 'bubble' ? flipTexture('bubble') : sparkTexture(a.spark);
        this.sparkMat = new THREE.ShaderMaterial({
            uniforms: {
                ...this.u, uTex: { value: sTex }, ...flipUniforms(sTex), uAtlas: { value: atlas ? 1 : 0 }, uOff: { value: 0 },
                uSize: { value: 0.75 + rank * 0.05 }, uScale: { value: scale }, uTwinkle: { value: rank >= 3 && !this.calm ? 1 : 0 },
                uMotion: { value: MOTION[a.motion] }, uSpeed: { value: a.motion === 'burst' ? 0.55 : a.motion === 'orbit' ? 0.2 : 0.3 },
            },
            vertexShader: SPARK_VS, fragmentShader: SPARK_FS,
            transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
        });
        this.points = new THREE.Points(sparkGeometry(), this.sparkMat);
        this.points.onBeforeRender = (_r, _s, cam) => { this.points.geometry.setDrawRange(0, this.sparkN); this.camW.setFromMatrixPosition(cam.matrixWorld); };
        this.points.renderOrder = 3;
        this.group.add(this.points);
        // ---- the painted dust under them ----
        const [dKind, dMotion, dK, dSize] = dustOf(a);
        this.dustK = dK;
        const dTex = isFlip(dKind) ? flipTexture(dKind) : paintTexture(dKind);
        const dustMat = new THREE.ShaderMaterial({
            uniforms: {
                ...this.u, uTex: { value: dTex }, ...flipUniforms(dTex), uAtlas: { value: 0 }, uOff: { value: 0.5 },
                uSize: { value: (0.75 + rank * 0.05) * dSize }, uScale: { value: scale * 1.08 }, uTwinkle: { value: 0 },
                uMotion: { value: MOTION[dMotion] }, uSpeed: { value: dMotion === 'burst' ? 0.4 : dMotion === 'orbit' ? 0.15 : 0.22 },
            },
            vertexShader: SPARK_VS, fragmentShader: SPARK_FS,
            transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
        });
        this.dust = new THREE.Points(sparkGeometry(), dustMat);
        this.dust.onBeforeRender = () => { this.dust.geometry.setDrawRange(0, Math.max(3, Math.round(this.sparkN * this.dustK))); };
        this.dust.renderOrder = 2;
        this.group.add(this.drop(this.dust, 1));

        // ---- the layers for each tier it reaches ----
        if (at('uncommon')) {
            // behind the body, so it outlines the player
            this.glow = new THREE.Sprite(this.tint(glowSprite(glowTexture(), this.u.uCol.value.clone().lerp(this.u.uCol2.value, 0.3).multiplyScalar(0.2), 1), 0, 0.4));
            this.glow.scale.set(6 * scale, 7.5 * scale, 1);
            this.glow.position.y = 3.6;
            this.group.add(this.backs.add(this.glow, 1.8));
        }
        if (at('rare')) {
            // (a disc, not a square: RING_FS draws nothing past the rim, and the corners would be shaded for nothing)
            this.ring = new THREE.Mesh(new THREE.CircleGeometry(3.5 * scale, 64), glowMaterial(this.u, RING_FS, UV_VS, 0.6, THREE.DoubleSide, { uRank: { value: rank } }));
            this.ring.rotation.x = -Math.PI / 2;
            this.ring.position.y = 0.06;
            this.group.add(this.ring);
        }
        // every aura shows its name and its odds over the head
        if (opts.title) this.makeTitle();
        if (at('epic')) {
            this.pillar = new THREE.Mesh(new THREE.CylinderGeometry(1.7 * scale, 2 * scale, 11, 32, 1, true), glowMaterial(this.u, PILLAR_FS, EDGE_VS, 0.2));
            this.pillar.position.y = 5.5;
            this.group.add(this.pillar);
        }
        if (at('legendary')) {
            // comets: n heads, each with a tail of m points behind it, all moved by the GPU
            const n = 3 + Math.min(4, rank - tierRank('legendary')), m = Math.max(3, Math.round(10 * opts.detail));
            const g = new THREE.BufferGeometry(), seed = new Float32Array(n * m * 4);
            for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const o = (i * m + j) * 4; seed[o] = i; seed[o + 1] = j / m; }
            g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * m * 3), 3));
            g.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
            g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 3.8, 0), 6 * scale);
            const comets = new THREE.Points(g, new THREE.ShaderMaterial({
                uniforms: { ...this.u, uTex: { value: sparkTexture('star') }, uSize: { value: 1.25 }, uR: { value: 3.1 * scale } },
                vertexShader: COMET_VS, fragmentShader: COMET_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
            }));
            comets.renderOrder = 3;
            this.group.add(this.drop(comets, 1));
        }
        if (at('mythic')) {
            const mk = (col: THREE.Color, opacity: number) => {
                const m = new THREE.MeshBasicMaterial({ map: wingTexture(), color: col, opacity, side: THREE.DoubleSide, ...ADD });
                this.wingMats.push(m);
                return this.fade(m, 0.15, 0.42);
            };
            // in the stronger of its two colours (a wing in white light would wash out the player in front of it)
            const [wa, wb] = vivid(a.col) >= vivid(a.col2) ? [this.u.uCol.value, this.u.uCol2.value] : [this.u.uCol2.value, this.u.uCol.value];
            const outer = mk(wa.clone().lerp(wb, 0.3).multiplyScalar(0.48), 1);
            const inner = at('celestial') ? mk(wb.clone().lerp(wa, 0.5).multiplyScalar(0.4), 0.85) : null;
            for (const side of [-1, 1]) {
                const pivot = new THREE.Group();
                pivot.position.set(side * 0.6, 4.7, -0.9);
                const w = new THREE.Mesh(new THREE.PlaneGeometry(6 * scale, 3 * scale), outer);
                w.position.x = side * 3 * scale;
                if (side < 0) w.scale.x = -1;
                w.rotation.z = side * 0.12;
                pivot.add(w);
                if (inner) {
                    const w2 = new THREE.Mesh(new THREE.PlaneGeometry(3.8 * scale, 1.9 * scale), inner);
                    w2.position.set(side * 1.9 * scale, -0.5, 0.05);
                    if (side < 0) w2.scale.x = -1;
                    w2.rotation.z = -side * 0.35;
                    pivot.add(this.drop(w2, 1));
                }
                pivot.userData.side = side;
                this.wings.push(pivot);
                this.group.add(this.drop(pivot, 2));
            }
        }
        if (at('celestial')) {
            this.halo = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.09, 8, 40), this.fade(new THREE.MeshBasicMaterial({ color: this.u.uCol2.value.clone().multiplyScalar(1.2), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }), 0.3, 1.2));
            this.halo.rotation.x = Math.PI / 2 - 0.15;
            this.halo.position.y = 6.75;
            this.group.add(this.halo);
            const shell = new THREE.Mesh(new THREE.SphereGeometry(3.3 * scale, 32, 20), glowMaterial(this.u, SHELL_FS, SHELL_VS, 0.14, THREE.FrontSide));
            shell.position.y = 3.4;
            shell.scale.y = 1.2;
            this.group.add(this.drop(shell, 1));
        }
        if (at('divine')) {
            // a sunburst behind the player, two layers of rays turning against each other
            for (let i = 0; i < 2; i++) {
                const s = new THREE.Sprite(this.fade(glowSprite(emblemTexture('burst'), (i ? this.u.uCol2 : this.u.uCol).value.clone().multiplyScalar(i ? 0.22 : 0.18), 1), i * 0.5, 0.4));
                s.scale.setScalar((i ? 8 : 11.5) * scale);
                s.position.y = 4.4;
                s.renderOrder = 1;
                this.group.add(this.drop(this.backs.add(s, 2.6 + i * 0.1), i ? 1 : 2));
                this.burst.push(s);
            }
        }
        if (at('impossible')) {
            this.beam = new THREE.Group();
            // (from over the head up: a beam through the body would hide the player)
            const core = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.8, 312, 16, 1, true), glowMaterial(this.u, BEAM_FS, UV_VS, 0.45));
            const outer = new THREE.Mesh(new THREE.CylinderGeometry(2, 2.6, 312, 24, 1, true), glowMaterial(this.u, BEAM_FS, UV_VS, 0.07));
            this.beam.add(core, this.drop(outer, 1));
            this.beam.position.y = 8.5 + 156;
            this.group.add(this.beam);
            const climb = new THREE.Mesh(climbBands(48, 2.4 * scale, 4.2 * scale, 14), glowMaterial(this.u, CLIMB_FS, CLIMB_VS, 0.9, THREE.DoubleSide, { uR0: { value: 2.4 * scale }, uR1: { value: 4.2 * scale }, uH: { value: 14 } }));
            climb.position.y = 7;
            this.group.add(this.drop(climb, 1));
            for (let i = 0; i < 3; i++) {
                const w = new THREE.Mesh(new THREE.RingGeometry(0.96, 1, 96), new THREE.MeshBasicMaterial({ color: this.u.uCol.value.clone(), opacity: 0, side: THREE.DoubleSide, ...ADD }));
                this.tint(w.material as THREE.MeshBasicMaterial, i / 3, 1);
                w.rotation.x = -Math.PI / 2;
                w.position.y = 0.1;
                w.userData.off = i / 3;
                this.waves.push(w);
                this.group.add(this.drop(w, i ? 1 : 2));
            }
        }
        if (a.sig) {
            this.sig = makeSig(a.sig, a, this.u, opts.detail, this.calm);
            this.group.add(this.sig.obj);
        }
        this.group.visible = false;
        this.setDetail(1);
    }

    /** a layer that goes once the level of detail reaches `from` */
    private drop<O extends THREE.Object3D>(o: O, from: 1 | 2): O { this.lods.push([o, from]); return o; }

    /** a plain material that fades with the aura (and, on a rainbow aura, goes round the colours: tint) */
    private fade<M extends THREE.Material & { color: THREE.Color }>(m: M, hueOff = -1, k = 1): M {
        this.fades.push([m, m.opacity]);
        return this.tint(m, hueOff, k);
    }

    /** on a rainbow aura, a plain material goes round the colours, from `hueOff` on the wheel, at brightness `k` */
    private tint<M extends THREE.Material & { color: THREE.Color }>(m: M, hueOff: number, k: number): M {
        if (this.aura.rainbow && hueOff >= 0) this.rains.push([m, hueOff, this.u.uBright.value * k]);
        return m;
    }

    private makeTitle(): void {
        const a = this.aura, t = TIERS[a.tier];
        const c = titleCanvas(a.name, a.rainbow ? '#ffffff' : a.col, oddsText(a.n), !!a.rainbow, t.name, t.col);
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        const m = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false });
        this.title = new THREE.Sprite(m);
        // (the plainest are a little smaller: a rare one should stand out over a crowd)
        const w = this.rank >= tierRank('rare') ? 5.2 : 4.4;
        this.title.scale.set(w, w * c.height / c.width, 1);
        this.title.position.y = this.opts.tagY + 1.3;
        this.title.renderOrder = 10;
        this.group.add(this.title);
    }

    /** the name tag moved (a tall hat went on) */
    setTagY(y: number): void { if (this.title) this.title.position.y = y + 1.3; }

    /** show or hide the title over the head (it's only for players close by) */
    setTitle(on: boolean): void { if (this.title) this.title.visible = on; }

    /**
     * less detail for one far away (k: 1 close, 0.5 and 0.25 further off): fewer sparks, and past a point fewer layers
     * (`lod`: which layers, if not the ones this much detail draws)
     */
    setDetail(k: number, lod?: 0 | 1 | 2): void {
        const e = this.opts.detail * k;
        this.sparkN = Math.max(4, Math.round(SPARKS[this.aura.tier] * e));
        lod ??= e >= LOD_FULL ? 0 : e >= LOD_FAR ? 1 : 2;
        if (lod === this.lod) return;
        this.lod = lod;
        for (const [o, from] of this.lods) o.visible = o.matrixWorldAutoUpdate = lod < from;
    }

    /** done fading out (the layer can let it go) */
    get gone(): boolean { return this.target === 0 && this.shown <= 0.001; }

    /** the screen's pixels per world unit at one unit away, for the spark sizes */
    setPx(px: number): void { this.u.uPx.value = px; }

    /**
     * is any of it in this view? (a box round the player wide enough for wings, sunbursts and the lighthouse's beams,
     * and up into the sky for one with a beam)
     */
    seen(view: THREE.Frustum): boolean {
        const g = this.group, p = g.parent ? g.parent.localToWorld(seenP.copy(g.position)) : g.position, k = g.scale.y * SCALE[this.aura.tier], w = 18 * k;
        seenBox.min.set(p.x - w, p.y - 2 * k, p.z - w);
        seenBox.max.set(p.x + w, p.y + (this.beam ? 330 : 30) * k, p.z + w);
        return view.intersectsBox(seenBox);
    }

    /** `draw` false (out of view): it fades as it would, but nothing moves and nothing is drawn */
    update(t: number, dt: number, draw = true): void {
        this.shown += Math.sign(this.target - this.shown) * Math.min(Math.abs(this.target - this.shown), dt * 2.5);
        const vis = draw && this.shown > 0.001;
        // (three works out where everything is every frame, hidden or not: a hidden aura is left out of that too)
        if (vis && !this.group.matrixWorldAutoUpdate) this.group.updateMatrixWorld(true);
        this.group.visible = this.group.matrixWorldAutoUpdate = vis;
        if (!vis) return;
        // less motion: the same aura at well under half speed, without its beat
        if (this.calm) t *= 0.4;
        const u = this.u, beat = beatAt(this.rank, t, this.calm);
        u.uT.value = t;
        u.uAlpha.value = this.shown;
        u.uBeat.value = beat;
        // where the camera is, from here (it was drawn last frame), for what stays behind the player
        if (this.group.parent) this.eye.copy(this.group.worldToLocal(eyeV.copy(this.camW)));
        this.backs.place(this.eye);
        if (this.glow) this.glow.material.opacity = this.shown * (0.7 + 0.3 * beat);
        if (this.pillar) this.pillar.rotation.y = t * 0.4;
        if (this.ring) this.ring.rotation.z = -t * 0.15;
        for (const w of this.wings) {
            const side = w.userData.side as number, s = Math.sin(t * 1.9);
            // a quick down-stroke and a slower lift; barely a stir when calm
            w.rotation.y = side * (this.calm ? 0.3 + 0.06 * s : 0.3 + 0.24 * (s > 0 ? s : s * 0.55));
            w.rotation.z = this.calm ? 0 : side * 0.05 * Math.sin(t * 1.9 + 0.8);
        }
        if (this.halo) { this.halo.position.y = 6.75 + Math.sin(t * 1.6) * 0.08; this.halo.rotation.z = t * 0.6; }
        this.burst.forEach((s, i) => { s.material.rotation = t * (i ? -0.11 : 0.07); });
        if (this.beam) this.beam.rotation.y = t * 0.5;
        const tempo = TEMPO[this.rank]!;
        for (const w of this.waves) {
            // a shockwave every other beat, the three a beat apart
            const ph = (t * tempo * 0.5 + (w.userData.off as number)) % 1;
            w.scale.setScalar(1 + ph * 18);
            (w.material as THREE.MeshBasicMaterial).opacity = this.shown * (1 - ph) * (1 - ph) * 0.4;
        }
        if (this.title) this.title.material.opacity = this.shown;
        for (const [m, o] of this.fades) m.opacity = o * this.shown;
        // wings are behind the player: with the camera close behind, they'd be in front, so they go fainter
        if (this.wingMats.length) { const k = wingSee(this.eye); for (const m of this.wingMats) m.opacity *= k; }
        for (const [m, off, k] of this.rains) m.color.setHSL((off + t * 0.12) % 1, 1, 0.5).multiplyScalar(k);
        this.sig?.update(t, dt, this.shown, this.eye);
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
