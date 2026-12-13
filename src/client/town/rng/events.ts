// The lobby events: when someone rolls Legendary or rarer, the whole town sees something that fits the aura (a
// black hole over the plaza, meteors raining down, a giant tree bursting into blossom...). What happens and when is
// in eventplan.ts; this draws it, and calls the event's sound (ui/rng/sfx.ts, through the host) at each cue.
//
// An event happens round the roller (where they stood when the orb burst). Things "in the sky" hang on an anchor
// that each screen keeps on the far side of the roller from its own camera, up and away, so everyone looks at it
// whatever way they were facing. A veil round the camera tints the sky (it's drawn behind the world, so only the
// sky and the far distance change colour) and a flash in front of the camera whites the screen out for the big
// hits. Everything is additive HDR light like the auras (bloom makes it glow), moved by the GPU where there's a lot.
//
// Calm (reduced motion): the same events, slower, without flashes, flicker or shaking.

import * as THREE from 'three';
import { AURA, tierRank } from '../../../shared/rng/auras';
import { Bolt } from './sigs';
import { HUE_GLSL, SAFE_GLSL, glowMaterial, glowSprite, hdr, prefersCalm, type AuraUniforms } from './fx';
import { emblemTexture, glowTexture, paintTexture, sparkTexture, wingTexture } from './textures';
import { eventPlan, type EventPlan, type EventSfx, type HitKind, type Where } from './eventplan';

const UV_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const HEAD = (): string => `uniform float uT; uniform vec3 uCol; uniform vec3 uCol2; uniform float uAlpha; uniform float uRain; uniform float uBright; uniform float uK; uniform float uBeat;
${HUE_GLSL}
${SAFE_GLSL}`;

/** at most this many events at once (a burst of lucky rolls shouldn't melt anyone's GPU) */
const MAX_LIVE = 3;

export interface EventHost {
    /** start the sound for an event (null: no sound) */
    sfx?(id: string, w: Where, mine: boolean): EventSfx | null;
    /** shake the camera this much (0..1) this frame */
    shake?(k: number): void;
}

/** what an event is built with */
class Ctx {
    readonly g = new THREE.Group();
    /** the sky anchor: on the far side of the roller from the camera, `skyD` out and `skyH` up, facing the camera */
    readonly sky = new THREE.Group();
    readonly u: AuraUniforms;
    readonly c1: THREE.Color;
    readonly c2: THREE.Color;
    readonly eye = new THREE.Vector3(0, 10, 40);
    readonly obj: THREE.Object3D;
    skyD = 46;
    skyH = 34;
    ticks: ((el: number, dt: number) => void)[] = [];
    cues = new Map<string, (() => void)[]>();
    /** this frame's veil (sky tint) and flash requests */
    veilCol = new THREE.Color();
    veilA = 0;
    flashA = 0;
    shakeA = 0;
    private fades: [THREE.Material & { opacity: number }, number][] = [];
    private rains: [THREE.Material & { color: THREE.Color }, number][] = [];
    private hsl = new THREE.Color();
    constructor(readonly id: string, readonly plan: EventPlan, readonly detail: number, readonly calm: boolean, readonly hitFn: (k: HitKind, p: THREE.Vector3, size: number) => void) {
        const a = AURA.get(id)!;
        this.u = {
            uT: { value: 0 }, uCol: { value: hdr(a.col, 2) }, uCol2: { value: hdr(a.col2, 2) }, uRain: { value: a.rainbow ? 1 : 0 },
            uBright: { value: 2 }, uAlpha: { value: 0 }, uPx: { value: 600 }, uBeat: { value: 0.5 },
        };
        this.c1 = this.u.uCol.value.clone().multiplyScalar(0.8);
        this.c2 = this.u.uCol2.value.clone().multiplyScalar(0.8);
        this.g.add(this.sky);
        this.obj = this.g;
        this.g.name = 'event:' + id;
    }
    get ms(): number { return this.plan.ms; }
    /** the time (s) of a cue */
    at(cue: string, nth = 0): number { const c = this.plan.cues.filter(([, n]) => n === cue)[nth]; return c ? c[0] / 1000 : 0; }
    tick(f: (el: number, dt: number) => void): void { this.ticks.push(f); }
    on(cue: string, f: () => void): void { const l = this.cues.get(cue) ?? []; l.push(f); this.cues.set(cue, l); }
    hit(kind: HitKind, p: THREE.Vector3, size = 0.6): void { this.hitFn(kind, p, size); }
    veil(col: THREE.Color | string, a: number): void {
        if (a <= this.veilA) return;
        this.veilA = a; this.veilCol.set(col);
    }
    flash(a: number): void { if (!this.calm) this.flashA = Math.max(this.flashA, a); }
    shake(a: number): void { if (!this.calm) this.shakeA = Math.max(this.shakeA, a); }
    /** a plain material that fades with the event (and cycles colours on a rainbow aura) */
    fade<M extends THREE.Material & { opacity: number }>(m: M, hue = -1): M {
        this.fades.push([m, m.opacity]);
        if (hue >= 0 && this.u.uRain.value > 0.5 && 'color' in m) this.rains.push([m as unknown as THREE.Material & { color: THREE.Color }, hue]);
        return m;
    }
    basic(col: THREE.Color, opacity = 1, map: THREE.Texture | null = null, hue = -1): THREE.MeshBasicMaterial {
        return this.fade(new THREE.MeshBasicMaterial({ color: col.clone(), map, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false, fog: false }), hue);
    }
    sprite(map: THREE.Texture, col: THREE.Color, scale: number, opacity = 1, hue = -1): THREE.Sprite {
        const m = glowSprite(map, col.clone(), opacity); m.fog = false;
        const s = new THREE.Sprite(this.fade(m, hue));
        s.scale.setScalar(scale);
        return s;
    }
    line(col: THREE.Color, opacity = 1): THREE.LineBasicMaterial {
        return this.fade(new THREE.LineBasicMaterial({ color: col.clone(), transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false }));
    }
    shader(fs: string, vs = UV_VS, gain = 1, extra: Record<string, THREE.IUniform> = {}): THREE.ShaderMaterial { return glowMaterial(this.u, fs, vs, gain, THREE.DoubleSide, extra); }
    /** GPU-moved points: `body` sets p, vA, sz (and may set vC) from seed and uT (the event's seconds) */
    pts(n: number, body: string, tex: THREE.Texture, size: number, extra: Record<string, THREE.IUniform> = {}, ordered = false): THREE.Points {
        n = ordered ? n : Math.max(12, Math.round(n * this.detail));
        const g = new THREE.BufferGeometry(), seed = new Float32Array(n * 4);
        for (let i = 0; i < seed.length; i++) seed[i] = ordered && i % 4 === 0 ? i / 4 / n : Math.random();
        g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
        g.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
        g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 30, 0), 200);
        const decl = Object.keys(extra).map((k) => `uniform ${typeof extra[k]!.value === 'number' ? 'float' : 'vec3'} ${k};`).join(' ');
        const m = new THREE.ShaderMaterial({
            uniforms: { ...this.u, uTex: { value: tex }, uSize: { value: size }, uCalm: { value: this.calm ? 1 : 0 }, ...extra },
            vertexShader: `uniform float uT; uniform float uSize; uniform float uPx; uniform vec3 uCol; uniform vec3 uCol2; uniform float uRain; uniform float uBright; uniform float uCalm; ${decl}
attribute vec4 seed; varying vec3 vC; varying float vA; const float TAU = 6.2831853; ${HUE_GLSL} ${SAFE_GLSL}
void main(){ vec3 p = vec3(0.0); float sz = 1.0; vA = 1.0; vC = mix(uCol, uCol2, seed.y);
${body}
if (uRain > 0.5) vC = hue(fract(seed.y + uT * 0.12)) * uBright;
vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; float camD = -mv.z; vA *= smoothstep(0.8, 4.0, camD);
gl_PointSize = min(uSize * sz * uPx / max(0.5, camD), 0.15 * uPx); }`,
            fragmentShader: 'uniform sampler2D uTex; uniform float uAlpha; varying vec3 vC; varying float vA; void main(){ vec4 t = texture2D(uTex, vec2(gl_PointCoord.x, 1.0 - gl_PointCoord.y)); float a = t.a * vA * uAlpha; if (a < 0.004) discard; gl_FragColor = vec4(vC * t.rgb, a); }',
            transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
        });
        const p = new THREE.Points(g, m);
        p.renderOrder = 3; p.frustumCulled = false;
        return p;
    }
    add<O extends THREE.Object3D>(o: O, x = 0, y = 0, z = 0, parent: THREE.Object3D = this.g): O { o.position.set(x, y, z); parent.add(o); return o; }
    /** run the plain-material fades and colour cycling */
    shade(t: number): void {
        const a = this.u.uAlpha.value;
        for (const [m, o] of this.fades) m.opacity = o * a;
        for (const [m, h] of this.rains) m.color.copy(this.hsl.setHSL((h + t * 0.12) % 1, 1, 0.5)).multiplyScalar(1.6);
    }
}

// ---------------------------------------------------------------- shared pieces

/** a pillar of light up from the roller into the sky, so everyone can see where it happened */
function beacon(c: Ctx, k = 1): void {
    const fs = `${HEAD()} varying vec2 vUv; void main(){ float y = clamp(vUv.y, 0.0, 1.0);
float v = (0.55 + 0.45 * sin(vUv.x * 6.2831853 * 3.0 + y * 300.0 - uT * 6.0)) * smoothstep(1.0, 0.25, y) * smoothstep(0.0, 0.01, y);
vec3 col = mix(uCol, uCol2, 0.5 + 0.5 * sin(y * 30.0 - uT * 2.0)); if (uRain > 0.5) col = hue(fract(y * 3.0 - uT * 0.2)) * uBright;
gl_FragColor = vec4(col, v * uAlpha * uK); }`;
    c.add(new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.2, 240, 16, 1, true), c.shader(fs, UV_VS, 0.35 * k)), 0, 120, 0);
    c.add(new THREE.Mesh(new THREE.CylinderGeometry(3.5, 4.5, 240, 24, 1, true), c.shader(fs, UV_VS, 0.06 * k)), 0, 120, 0);
}

/** shockwaves along the ground: `fire(at, r, secs)` sends one out (a few can run at once) */
function waves(c: Ctx, col: THREE.Color, n = 3): { fire(p: THREE.Vector3, r: number, secs: number, k?: number): void } {
    const list = Array.from({ length: n }, () => {
        const m = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 96), new THREE.MeshBasicMaterial({ color: col.clone(), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false, fog: false }));
        m.rotation.x = -Math.PI / 2; m.visible = false; c.g.add(m);
        return { m, age: 99, life: 1, r: 10, k: 1 };
    });
    let i = 0;
    c.tick((_el, dt) => {
        for (const w of list) {
            w.age += dt;
            const u = w.age / w.life;
            w.m.visible = u < 1;
            if (!w.m.visible) continue;
            const e = 1 - Math.pow(1 - u, 2.2);
            w.m.scale.setScalar(0.5 + e * w.r);
            (w.m.material as THREE.MeshBasicMaterial).opacity = (1 - u) * (1 - u) * 0.85 * w.k * c.u.uAlpha.value;
        }
    });
    return { fire(p, r, secs, k = 1) { const w = list[i++ % n]!; w.m.position.set(p.x, p.y + 0.12, p.z); w.age = 0; w.life = secs; w.r = r; w.k = k; } };
}

/** a burst of sparks thrown out from a point and falling: `fire(at)` (one at a time per burst; make a few for more) */
function burst(c: Ctx, n: number, tex: THREE.Texture, speed: number, life: number, size = 1.2, gravity = 6): { fire(p: THREE.Vector3): void } {
    const u0 = { value: -99 }, P = { value: new THREE.Vector3() };
    const pts = c.pts(n, `float age = uT - uB0; float ph = age / ${life.toFixed(2)};
if (ph < 0.0 || ph > 1.0) { vA = 0.0; } else {
float th = seed.z * TAU, ph2 = acos(clamp(2.0 * seed.w - 1.0, -1.0, 1.0)); vec3 d = vec3(sin(ph2) * cos(th), abs(cos(ph2)) * 0.9 + 0.1, sin(ph2) * sin(th));
p = uBP + d * ${speed.toFixed(2)} * (0.4 + seed.y * 0.6) * age - vec3(0.0, ${(gravity * 0.5).toFixed(2)} * age * age, 0.0); p.y = max(p.y, 0.2);
vA = spow(1.0 - ph, 1.3); sz = 0.6 + (1.0 - ph) * 0.8; vC = mix(vec3(uBright * 1.3), mix(uCol, uCol2, seed.y), smoothstep(0.0, 0.3, ph)); }`, tex, size, { uB0: u0, uBP: P });
    c.g.add(pts);
    return { fire(p) { u0.value = c.u.uT.value; P.value.copy(p); } };
}

/** the shape of an event's whole light: in over a second and a half, out over the last two */
const envOf = (el: number, ms: number): number => Math.min(1, el / 1.5) * Math.min(1, Math.max(0, (ms / 1000 - el) / 2));

/** a dome of twinkling stars over the town (for the night-time events) */
function stars(c: Ctx, n = 500, r = 160): THREE.Points {
    return c.add(c.pts(n, `float th = seed.x * TAU, ph = acos(seed.y * 0.85); p = vec3(sin(ph) * cos(th), cos(ph) * 0.8 + 0.08, sin(ph) * sin(th)) * ${r.toFixed(1)};
vA = (uCalm > 0.5 ? 0.7 : 0.4 + 0.6 * spow(0.5 + 0.5 * sin(uT * (1.0 + seed.w * 3.0) + seed.z * 40.0), 2.0)) * smoothstep(0.0, 2.0, uT); sz = 1.5 + seed.w * 3.5;
vC = mix(vec3(uBright), uCol2, seed.z * 0.5);`, sparkTexture('star'), 1.0));
}

/** meteors: `drop(to)` sends one down out of the sky to land at `to` (a flaming head and a long tail), with a blast where it lands */
function meteors(c: Ctx, col: THREE.Color, n = 10, big = 1): { drop(to: THREE.Vector3, secs?: number): void } {
    const blast = waves(c, col, 6), sparks = [burst(c, 60, sparkTexture('spark'), 16, 1.1), burst(c, 60, paintTexture('flame'), 12, 1.0, 1.6)];
    const list = Array.from({ length: n }, () => {
        const g = new THREE.Group();
        const head = c.sprite(glowTexture(), col.clone().multiplyScalar(1.3), 5 * big, 1);
        const core = c.sprite(paintTexture('flame'), new THREE.Color(3, 2.6, 2), 3.2 * big, 1);
        const tail = new THREE.Mesh(new THREE.PlaneGeometry(2.4 * big, 22 * big), c.basic(col, 0.85, paintTexture('streak')));
        tail.position.y = 10 * big; tail.renderOrder = 3;
        g.add(head, core, tail); g.visible = false; c.g.add(g);
        const crater = c.add(c.sprite(glowTexture(), col.clone().multiplyScalar(0.9), 9 * big, 0));
        return { g, tail, crater, from: new THREE.Vector3(), to: new THREE.Vector3(), age: 99, life: 1, burn: 99 };
    });
    let i = 0, si = 0;
    const tmp = new THREE.Vector3(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    c.tick((_el, dt) => {
        for (const m of list) {
            m.age += dt; m.burn += dt;
            (m.crater.material as THREE.SpriteMaterial).opacity = Math.max(0, 1 - m.burn / 3.5) * 0.7 * c.u.uAlpha.value;
            if (m.age >= m.life) { if (m.g.visible) { m.g.visible = false; m.burn = 0; m.crater.position.copy(m.to).y += 0.6; blast.fire(m.to, 14 * big, 1.2); sparks[si++ % 2]!.fire(m.to); c.hit('meteor', m.to, 0.5 + 0.4 * big); c.shake(0.25 * big); } continue; }
            const u = m.age / m.life;
            m.g.position.lerpVectors(m.from, m.to, u * u);
            // the tail trails back up the way it came, turned towards the camera round its own line
            tmp.copy(m.from).sub(m.to).normalize();
            q.setFromUnitVectors(up, tmp);
            m.g.quaternion.copy(q);
        }
    });
    return {
        drop(to, secs = 1.3) {
            const m = list[i++ % n]!;
            const a = Math.random() * Math.PI * 2;
            m.to.copy(to); m.from.set(to.x + Math.cos(a) * 40, 110 + Math.random() * 20, to.z + Math.sin(a) * 40);
            m.age = 0; m.life = secs; m.g.visible = true;
        },
    };
}

/** a random point on the ground within r of the roller (none right on top of them) */
const around = (r: number, out = new THREE.Vector3()): THREE.Vector3 => { const a = Math.random() * Math.PI * 2, d = 6 + Math.sqrt(Math.random()) * (r - 6); return out.set(Math.cos(a) * d, 0, Math.sin(a) * d); };

/** a world-sized bolt host for lightning (the bolts face this event's camera) */
const bolts = (c: Ctx, n: number, life = 0.35): Bolt[] => Array.from({ length: n }, () => new Bolt(c, life));

function gearShape(r: number, teeth: number): THREE.Shape {
    const s = new THREE.Shape(), inner = r * 0.84;
    for (let i = 0; i < teeth * 4; i++) { const a = i / (teeth * 4) * Math.PI * 2, rr = i % 4 < 2 ? r : inner; if (i === 0) s.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); else s.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
    s.closePath();
    const hole = new THREE.Path(); hole.absarc(0, 0, r * 0.4, 0, Math.PI * 2, true); s.holes.push(hole);
    return s;
}

/** a tree of light: tapered quads in one plane, and where its twigs end */
function treeGeo(scale: number, depth = 5, seed = 3): { geo: THREE.BufferGeometry; tips: THREE.Vector3[] } {
    const q: number[] = [], tips: THREE.Vector3[] = [];
    let s = seed;
    const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    const grow = (x: number, y: number, ang: number, len: number, w: number, d: number) => {
        const x2 = x + Math.sin(ang) * len, y2 = y + Math.cos(ang) * len, nx = Math.cos(ang), ny = -Math.sin(ang), w2 = w * 0.64;
        q.push(x - nx * w, y - ny * w, 0, x + nx * w, y + ny * w, 0, x2 + nx * w2, y2 + ny * w2, 0, x - nx * w, y - ny * w, 0, x2 + nx * w2, y2 + ny * w2, 0, x2 - nx * w2, y2 - ny * w2, 0);
        if (d === 0) { tips.push(new THREE.Vector3(x2, y2, 0)); return; }
        const sp = 0.35 + rnd() * 0.25;
        grow(x2, y2, ang - sp, len * (0.68 + rnd() * 0.12), w2, d - 1);
        grow(x2, y2, ang + sp, len * (0.68 + rnd() * 0.12), w2, d - 1);
        if (d >= 3 && rnd() > 0.4) grow(x2, y2, ang + (rnd() - 0.5) * 0.3, len * 0.6, w2 * 0.8, d - 2);
    };
    grow(0, 0, 0, 3.4 * scale, 0.4 * scale, depth);
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(q), 3));
    return { geo, tips };
}

// ---------------------------------------------------------------- the events
const V = (x = 0, y = 0, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);

const BUILD: Record<string, (c: Ctx) => void> = {
    leviathan(c) {
        // a sea serpent of light bursts out of the ground, arcs over the plaza and dives back in
        const n = 46, geo = new THREE.SphereGeometry(1, 14, 10);
        const mat = c.basic(new THREE.Color(1, 1, 1), 0.65);
        const body = new THREE.InstancedMesh(geo, mat, n);
        const col = new THREE.Color();
        for (let i = 0; i < n; i++) body.setColorAt(i, col.copy(c.c1).lerp(c.c2, i / n));
        body.frustumCulled = false; c.g.add(body);
        const eyes = [c.add(c.sprite(glowTexture(), c.c2.clone().multiplyScalar(2), 3)), c.add(c.sprite(glowTexture(), c.c2.clone().multiplyScalar(2), 3))];
        const splash = burst(c, 160, paintTexture('spray'), 22, 1.8, 2.2, 14), splash2 = burst(c, 120, paintTexture('spray'), 16, 1.5, 1.6, 12), w = waves(c, c.c2, 4);
        const a0 = c.at('breach'), a1 = c.at('dive') + 0.6, from = V(-34, -6, 6), to = V(34, -6, -6);
        const path = (s: number, out: THREE.Vector3) => out.lerpVectors(from, to, s).setY(-6 + Math.sin(Math.PI * Math.min(1, Math.max(0, s))) * 42 + Math.sin(s * 9) * 1.5).add(tmpS.set(0, 0, Math.sin(s * Math.PI * 2) * 8));
        const m4 = new THREE.Matrix4(), p = new THREE.Vector3(), p2 = new THREE.Vector3(), side = new THREE.Vector3();
        c.on('rumble', () => { w.fire(from.clone().setY(0), 16, 2.5, 0.6); c.shake(0.3); });
        c.on('breach', () => { splash.fire(V(from.x * 0.92, 0, from.z)); w.fire(V(from.x * 0.92, 0, from.z), 22, 1.6); c.hit('splash', V(from.x * 0.92, 0, from.z), 1); c.shake(0.6); });
        c.on('splash', () => { splash2.fire(V(to.x * 0.92, 0, to.z)); w.fire(V(to.x * 0.92, 0, to.z), 26, 1.8); c.hit('splash', V(to.x * 0.92, 0, to.z), 1); c.shake(0.5); });
        c.tick((el) => {
            c.veil('#08214f', 0.4);
            const s = (el - a0) / (a1 - a0) * 1.25;
            for (let i = 0; i < n; i++) {
                path(s - i * 0.018, p);
                const k = 2.6 * (1 - i / n * 0.75) * (i === 0 ? 1.3 : 1);
                m4.makeScale(k, k, k).setPosition(p);
                body.setMatrixAt(i, m4);
            }
            body.instanceMatrix.needsUpdate = true;
            path(s, p); path(s - 0.02, p2);
            side.copy(p).sub(p2).cross(tmpS.set(0, 1, 0)).normalize().multiplyScalar(1.4);
            eyes[0]!.position.copy(p).add(side).y += 1; eyes[1]!.position.copy(p).sub(side).y += 1;
            body.visible = s > -0.1 && s - n * 0.018 < 1.1;
            eyes.forEach((e) => { e.visible = body.visible; });
        });
        c.add(c.pts(500, `float ph = fract(uT * 0.4 + seed.x); vec3 o = vec3((seed.z - 0.5) * 70.0, 30.0 - ph * 30.0, (seed.w - 0.5) * 30.0); p = o; vA = 0.5 * step(${a0.toFixed(1)}, uT); sz = 0.5;`, sparkTexture('spark'), 1.0));
    },
    solarflare(c) {
        // the sky burns orange, a flaring sun hangs over the town, and meteors rain down
        const sun = c.add(new THREE.Group(), 0, 0, 0, c.sky);
        sun.add(c.sprite(glowTexture(), c.c1, 60, 0.9), c.sprite(emblemTexture('rays'), c.c2, 70, 0.8), c.sprite(glowTexture(), new THREE.Color(3, 2.6, 1.8), 18));
        const rays = sun.children[1] as THREE.Sprite;
        const m = meteors(c, c.c1, 14, 1.1);
        let next = 0;
        c.on('flare', () => { c.flash(0.35); });
        c.tick((el, dt) => {
            c.veil('#ff5a0a', 0.42);
            rays.material.rotation = el * 0.2; sun.scale.setScalar(1 + 0.04 * Math.sin(el * 3));
            if (el > c.at('meteors') && el < c.at('last') && (next -= dt) <= 0) { next = 0.22 + Math.random() * 0.35; m.drop(around(55)); }
        });
        c.add(c.pts(300, `float ph = fract(uT * 0.25 + seed.x); p = vec3((seed.z - 0.5) * 90.0, 2.0 + ph * 40.0, (seed.w - 0.5) * 90.0); vA = sin(ph * 3.14159) * 0.6; sz = 0.6; vC = mix(uCol, uCol2, seed.y) * 1.2;`, paintTexture('flame'), 1.4));
    },
    monarch(c) {
        // a giant crown comes down out of the sky onto the roller; gold rains on the town
        const crown = c.add(new THREE.Group(), 0, 80, 0);
        const gold = c.basic(c.c1, 0.85);
        for (const [r, y] of [[0.5, 0], [0.25, 1.9]] as const) { const b = new THREE.Mesh(new THREE.TorusGeometry(8, r, 10, 48), gold); b.rotation.x = Math.PI / 2; b.position.y = y; crown.add(b); }
        for (let i = 0; i < 9; i++) {
            const a = i / 9 * Math.PI * 2, sp = new THREE.Mesh(new THREE.ConeGeometry(1.3, 6, 6), gold); sp.position.set(Math.cos(a) * 8, 3, Math.sin(a) * 8); crown.add(sp);
            const gem = c.sprite(glowTexture(), i % 2 ? c.c2 : c.c1, 4, 1); gem.position.set(Math.cos(a) * 8, 6.6, Math.sin(a) * 8); crown.add(gem);
        }
        crown.add(c.sprite(glowTexture(), c.c1, 30, 0.35));
        const shaft = c.add(new THREE.Mesh(new THREE.CylinderGeometry(9, 14, 60, 32, 1, true), c.shader(`${HEAD()} varying vec2 vUv; void main(){ float y = clamp(vUv.y, 0.0, 1.0); gl_FragColor = vec4(uCol, spow(y, 1.5) * 0.25 * (0.7 + 0.3 * sin(vUv.x * 60.0 + uT)) * uAlpha); }`)), 0, 30, 0);
        const w = waves(c, c.c1, 3), fl = burst(c, 200, sparkTexture('star'), 20, 2, 1.8, 8);
        const t0 = c.at('descend'), t1 = c.at('crowned');
        c.on('crowned', () => { w.fire(V(), 40, 2.2); w.fire(V(), 25, 1.6); fl.fire(V(0, 14, 0)); c.flash(0.4); c.shake(0.5); });
        let next = 0;
        c.tick((el, dt) => {
            c.veil('#ffb800', 0.22);
            const u = Math.min(1, Math.max(0, (el - t0) / (t1 - t0)));
            crown.position.y = 80 - (80 - 15) * (1 - Math.pow(1 - u, 3)) + Math.sin(el * 1.4) * 0.6;
            crown.rotation.y = el * 0.4;
            shaft.visible = u > 0.5;
            if (el > c.at('coins') && (next -= dt) <= 0) { next = 0.5 + Math.random() * 0.6; c.hit('coin', around(35), 0.3); }
        });
        c.add(c.pts(700, `float ph = fract(uT * 0.3 + seed.x); p = vec3((seed.z - 0.5) * 90.0, 50.0 - ph * 50.0, (seed.w - 0.5) * 90.0); vA = step(${c.at('coins').toFixed(1)}, uT) * smoothstep(0.0, 0.1, p.y); sz = 1.0 + seed.y; vC = mix(uCol, vec3(uBright * 1.2), seed.y * 0.5);`, sparkTexture('ring'), 0.9));
    },
    nebula(c) {
        // the sky goes dark and a nebula swirls overhead, shooting stars streaking out of it
        c.skyH = 40;
        const neb = c.add(new THREE.Group(), 0, 0, 0, c.sky);
        const layers = [c.sprite(emblemTexture('nebula'), c.c1, 90, 0.7), c.sprite(paintTexture('smoke'), c.c2, 70, 0.6), c.sprite(emblemTexture('nebula'), c.c1.clone().lerp(c.c2, 0.5), 110, 0.4), c.sprite(paintTexture('smoke'), c.c1, 55, 0.5)];
        neb.add(...layers);
        neb.add(c.pts(400, `float a = seed.x * TAU + uT * 0.05 * (seed.w - 0.5); float r = 4.0 + seed.y * 42.0; p = vec3(cos(a) * r, sin(a) * r * 0.6, (seed.z - 0.5) * 6.0); vA = 0.5 + 0.5 * sin(uT * 3.0 + seed.z * 30.0); sz = 1.0 + seed.w * 2.0;`, sparkTexture('star'), 1.4));
        stars(c);
        // shooting stars streaking out of it
        c.add(c.pts(120, `float s = floor(seed.x * 6.0), kk = fract(seed.x * 6.0); float cyc = uT * 0.35 + s * 0.17; float ph = fract(cyc); float id = floor(cyc) + s * 3.0;
vec3 a = vec3(sin(id * 3.1) * 20.0, 55.0, cos(id * 2.3) * 20.0), b = vec3(sin(id * 5.7) * 90.0, 8.0, cos(id * 4.1) * 90.0);
p = mix(a, b, clamp(ph * 1.3 - kk * 0.08, 0.0, 1.0)); vA = (1.0 - kk) * step(${c.at('swirl').toFixed(1)}, uT) * step(ph * 1.3, 1.0); sz = mix(3.0, 0.5, kk); vC = mix(vec3(uBright), uCol2, kk);`, sparkTexture('dot'), 1.2, {}, true));
        let next = 0;
        c.tick((el, dt) => {
            c.veil('#14062e', 0.62);
            layers.forEach((s, i) => { s.material.rotation = el * (0.04 + i * 0.02) * (i % 2 ? -1 : 1); });
            if (el > c.at('swirl') && el < c.at('fade') && (next -= dt) <= 0) { next = 0.6 + Math.random(); c.hit('chime', V(0, 40, 0), 0.3); }
        });
    },
    frostcrown(c) {
        // a blizzard blows in and spires of ice erupt in rings round the roller
        const geo = new THREE.ConeGeometry(1, 1, 5);
        const rings = [8, 15, 23].map((r, ri) => {
            const n = Math.round(10 + ri * 6), m = new THREE.InstancedMesh(geo, c.basic(ri % 2 ? c.c2 : c.c1, 0.75), n);
            m.frustumCulled = false; c.g.add(m);
            const spec = Array.from({ length: n }, (_, i) => ({ a: i / n * Math.PI * 2 + ri, h: 6 + Math.random() * 10 - ri * 1.5, w: 1.2 + Math.random() * 0.8, tilt: (Math.random() - 0.5) * 0.5 }));
            return { m, spec, r, born: 99, n };
        });
        const w = waves(c, c.c2, 3), mat = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
        let k = 0;
        c.on('spikes', () => { const r = rings[k++ % 3]!; r.born = 0; w.fire(V(), r.r + 6, 1.2); c.hit('ice', V(r.r, 0, 0), 0.5 + k * 0.15); c.shake(0.3); });
        c.tick((el, dt) => {
            c.veil('#bfe3ff', 0.35);
            const out = Math.min(1, Math.max(0, (c.ms / 1000 - el) / 3));
            for (const r of rings) {
                r.born += dt;
                const g = Math.min(1, r.born / 0.35), up = r.born < 90 ? (1 - Math.pow(1 - g, 3)) * out : 0;
                r.spec.forEach((sp, i) => {
                    p.set(Math.cos(sp.a) * r.r, sp.h * up * 0.5, Math.sin(sp.a) * r.r);
                    q.setFromEuler(e.set(Math.cos(sp.a) * sp.tilt, 0, Math.sin(sp.a) * sp.tilt));
                    mat.compose(p, q, s.set(sp.w, Math.max(0.001, sp.h * up), sp.w));
                    r.m.setMatrixAt(i, mat);
                });
                r.m.instanceMatrix.needsUpdate = true;
            }
        });
        c.add(c.pts(900, `float ph = fract(uT * 0.5 + seed.x); p = vec3(-45.0 + ph * 90.0 + sin(seed.w * 20.0 + uT) * 3.0, seed.y * 30.0 + sin(ph * 8.0 + seed.z * 9.0) * 2.0, (seed.z - 0.5) * 90.0);
vA = sin(ph * 3.14159) * 0.8; sz = 0.6 + seed.w * 0.8; vC = vec3(uBright) * 0.9;`, sparkTexture('flake'), 1.0));
    },
    riftwalker(c) {
        // the ground cracks open in glitching lines and Rift cubes rise out of it
        const segs: number[] = [];
        for (let k = 0; k < 9; k++) {
            let a = k / 9 * Math.PI * 2, x = 0, z = 0;
            for (let i = 0; i < 9; i++) { const nx = x + Math.cos(a) * 4, nz = z + Math.sin(a) * 4; segs.push(x, 0.15, z, nx, 0.15, nz); x = nx; z = nz; a += (Math.random() - 0.5) * 0.9; }
        }
        const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(segs), 3));
        const cracks = c.add(new THREE.LineSegments(cg, c.line(c.c1, 1))), cracks2 = c.add(new THREE.LineSegments(cg, c.line(c.c2, 0.6)), 0.3, 0, 0.3);
        const cube = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1));
        const cubes = Array.from({ length: 14 }, (_, i) => { const m = c.add(new THREE.LineSegments(cube, c.line(i % 2 ? c.c1 : c.c2, 1))); m.userData.p = around(32); m.userData.s = 2 + Math.random() * 4; m.userData.o = Math.random() * 6; return m; });
        let next = 0, glitch = 0;
        c.tick((el, dt) => {
            const grow = Math.min(1, el / 3);
            cg.setDrawRange(0, Math.round(segs.length / 3 * grow));
            glitch = Math.max(0, glitch - dt);
            if ((next -= dt) <= 0) { next = 0.4 + Math.random() * 0.8; glitch = c.calm ? 0 : 0.12; c.hit('glitch', around(25), 0.4); }
            c.veil(glitch > 0 ? '#ff00e5' : '#002a24', glitch > 0 ? 0.5 : 0.35);
            cracks2.position.set(glitch ? 0.8 : 0.3, 0, glitch ? -0.6 : 0.3);
            cracks.visible = !(glitch > 0.06);
            const rise = Math.max(0, el - c.at('cubes')), sink = Math.max(0, el - c.at('seal'));
            for (const m of cubes) {
                const p = m.userData.p as THREE.Vector3, s = m.userData.s as number, o = m.userData.o as number;
                m.position.set(p.x + (glitch ? (Math.random() - 0.5) : 0), Math.min(rise * 4, 8 + Math.sin(el + o) * 2) - sink * 8, p.z);
                m.scale.setScalar(s); m.rotation.set(el * 0.6 + o, el * 0.9, 0);
            }
        });
    },
    starforge(c) {
        // a giant anvil in the sky; a hammer strikes it four times, flinging new stars across the town
        c.skyH = 30;
        const forge = c.add(new THREE.Group(), 0, 0, 0, c.sky);
        const iron = c.basic(c.c2.clone().multiplyScalar(0.5), 0.8);
        const anvil = new THREE.Group(); forge.add(anvil);
        for (const [w, h, d, y] of [[18, 3, 7, 0], [8, 6, 4, -4.5], [14, 2.5, 7, -8.5]] as const) { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), iron); b.position.y = y; anvil.add(b); }
        const horn = new THREE.Mesh(new THREE.ConeGeometry(1.5, 8, 8), iron); horn.rotation.z = Math.PI / 2; horn.position.set(-13, 0.5, 0); anvil.add(horn);
        const star = c.sprite(sparkTexture('star'), c.c1, 10); star.position.y = 4; forge.add(star);
        const glow = c.sprite(glowTexture(), c.c1, 26, 0.6); glow.position.y = 4; forge.add(glow);
        const arm = new THREE.Group(); arm.position.set(10, 4, 0); forge.add(arm);
        const head = new THREE.Mesh(new THREE.BoxGeometry(4, 7, 4), c.basic(c.c1, 0.9)); head.position.set(0, 13, 0); head.rotation.z = Math.PI / 2;
        const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 13, 8), c.basic(c.c2, 0.6)); handle.position.y = 6.5;
        arm.add(head, handle);
        const sp = [burst(c, 160, sparkTexture('spark'), 30, 1.4, 2, 10), burst(c, 160, paintTexture('flame'), 24, 1.2, 2.4, 10)];
        const m = meteors(c, c.c1, 12, 0.9), wp = new THREE.Vector3();
        const blows = [0, 1, 2, 3].map((i) => c.at('blow', i));
        let bi = 0;
        c.on('blow', () => {
            forge.getWorldPosition(wp); c.g.worldToLocal(wp); wp.y += 4;
            sp[bi % 2]!.fire(wp); bi++; c.flash(0.3); c.shake(0.4); c.hit('strike', wp, 0.6 + bi * 0.1);
        });
        c.on('stars', () => { for (let i = 0; i < 12; i++) setTimeout(() => m.drop(around(60), 1.6), i * 160); });
        c.tick((el) => {
            c.veil('#3a1300', 0.5);
            // the hammer: raised, then down hard on each blow
            let up = 1;
            for (const b of blows) { const d = el - b; if (d >= -0.22 && d < 0) up = Math.min(up, -d / 0.22); else if (d >= 0 && d < 0.8) up = Math.min(up, d / 0.8); }
            arm.rotation.z = -0.15 + 1.2 * up;
            star.scale.setScalar(10 + (c.calm ? 0 : Math.max(0, 1 - Math.min(...blows.map((b) => Math.abs(el - b))) * 4) * 8));
        });
    },
    eventide(c) {
        // day turns to dusk at once and a huge moon rises behind the roller
        c.skyH = 0;
        const moon = c.add(new THREE.Group(), 0, 0, 0, c.sky);
        moon.add(c.sprite(glowTexture(), c.c2, 90, 0.5), c.sprite(emblemTexture('moon'), c.c1.clone().lerp(new THREE.Color(2, 2, 2), 0.5), 60));
        stars(c, 600);
        const t0 = c.at('moonrise');
        let next = 0;
        c.tick((el, dt) => {
            c.veil(new THREE.Color('#2a1f6e').lerp(new THREE.Color('#ff6b9d'), 0.25 + 0.15 * Math.sin(el * 0.3)), 0.6);
            const u = Math.min(1, Math.max(0, (el - t0) / 5));
            moon.position.y = -20 + (1 - Math.pow(1 - u, 2)) * 58;
            if (el > c.at('stars') && (next -= dt) <= 0) { next = 0.8 + Math.random(); c.hit('chime', V(0, 40, 0), 0.25); }
        });
    },
    clockwork(c) {
        // a great clock face fills the sky, gears turning; it ticks, races round and strikes twelve
        c.skyH = 36;
        const face = c.add(new THREE.Group(), 0, 0, 0, c.sky);
        const r = 26;
        face.add(new THREE.Mesh(new THREE.RingGeometry(r - 1.2, r, 96), c.basic(c.c1, 0.9)));
        face.add(new THREE.Mesh(new THREE.CircleGeometry(r - 1.2, 64), c.basic(c.c2.clone().multiplyScalar(0.12), 0.6)));
        for (let i = 0; i < 60; i++) {
            const a = i / 60 * Math.PI * 2, big = i % 5 === 0, t = new THREE.Mesh(new THREE.PlaneGeometry(big ? 1 : 0.4, big ? 4 : 1.6), c.basic(big ? c.c1 : c.c2, 0.9));
            t.position.set(Math.sin(a) * (r - 4), Math.cos(a) * (r - 4), 0.1); t.rotation.z = -a; face.add(t);
        }
        const hand = (len: number, w: number, col: THREE.Color) => { const g = new THREE.Group(); const m = new THREE.Mesh(new THREE.PlaneGeometry(w, len), c.basic(col, 1)); m.position.y = len / 2 - 1.5; g.add(m); g.position.z = 0.3; face.add(g); return g; };
        const hour = hand(14, 1.8, c.c1), min = hand(21, 1.1, c.c2);
        const gears = [[9, 14, -r - 4, -8, 1], [6, 10, r + 2, 10, -1.4], [5, 8, r - 2, -18, 1.8]].map(([gr, teeth, x, y, sp]) => {
            const g = new THREE.Mesh(new THREE.ShapeGeometry(gearShape(gr!, teeth!)), c.basic(c.c1.clone().lerp(c.c2, 0.5), 0.6)); g.position.set(x!, y!, -0.5); g.userData.sp = sp; face.add(g); return g;
        });
        const w = waves(c, c.c1, 3), t0 = c.at('tick'), tr = c.at('race'), ts = c.at('strike');
        let lastTick = -1;
        c.on('strike', () => { c.flash(0.45); c.shake(0.4); w.fire(V(), 50, 2.5); w.fire(V(), 30, 1.8); });
        c.tick((el) => {
            c.veil('#3b2a00', 0.4);
            let m: number;
            if (el < tr) { const s = Math.floor(Math.max(0, el - t0)); m = s * 6; if (s !== lastTick && el > t0) { lastTick = s; c.hit('chime', V(0, 36, 0), 0.15); } }
            else m = (tr - t0) * 6 + Math.pow(Math.min(el, ts) - tr, 2) * 900;
            if (el >= ts) m = 720;   // twelve o'clock
            min.rotation.z = -m * Math.PI / 180; hour.rotation.z = -m / 12 * Math.PI / 180 - (el >= ts ? 0 : 0.6);
            if (el >= ts) hour.rotation.z = 0;
            for (const g of gears) g.rotation.z = el * 0.5 * (g.userData.sp as number) * (el > tr ? 4 : 1);
        });
    },
    constellation(c) {
        // night falls, and the stars join up into constellations over the town before bursting
        c.skyH = 38;
        const sky = c.add(new THREE.Group(), 0, 0, 0, c.sky);
        // a crown and a wobbling W, joined dot to dot
        const figs: [number, number][][] = [
            [[-30, -6], [-24, 6], [-18, -2], [-12, 8], [-6, -2], [0, 6], [-4, -8], [-26, -8], [-30, -6]],
            [[6, 6], [11, -6], [16, 2], [21, -6], [26, 6]],
        ];
        const P: THREE.Vector3[] = [];
        for (const f of figs) for (let i = 0; i < f.length - 1; i++) P.push(V(f[i]![0], f[i]![1], 0), V(f[i + 1]![0], f[i + 1]![1], 0));
        const lg = new THREE.BufferGeometry().setFromPoints(P);
        sky.add(new THREE.LineSegments(lg, c.line(c.c2, 0.9)));
        const dots = figs.flat().map(([x, y]) => { const s = c.sprite(sparkTexture('spark'), c.c1, 5); s.position.set(x, y, 0.2); sky.add(s); return s; });
        stars(c, 700);
        const b = burst(c, 240, sparkTexture('star'), 26, 2.2, 2.4, 3), wp = new THREE.Vector3();
        const t0 = c.at('draw'), t1 = c.at('burst');
        let drawn = 0;
        c.on('burst', () => { sky.getWorldPosition(wp); c.g.worldToLocal(wp); b.fire(wp); c.flash(0.3); });
        c.tick((el) => {
            c.veil('#060a2b', 0.65);
            const segs = P.length / 2, k = Math.floor(Math.min(1, Math.max(0, (el - t0) / (t1 - t0 - 1))) * segs);
            if (k > drawn) { drawn = k; c.hit('chime', V(0, 38, 0), 0.2 + k / segs * 0.4); }
            lg.setDrawRange(0, k * 2);
            sky.visible = el <= t1;
            dots.forEach((d, i) => d.scale.setScalar(4 + (c.calm ? 0 : 2 * Math.max(0, Math.sin(el * 3 + i)))));
        });
    },
    bloodtide(c) {
        // the sky turns red under a crimson moon and blood-red waves roll out across the ground
        const moon = c.add(new THREE.Group(), 0, 0, 0, c.sky);
        moon.add(c.sprite(glowTexture(), c.c1, 80, 0.6), c.sprite(emblemTexture('moon'), c.c2, 50));
        const w = waves(c, c.c2, 5);
        let next = 0;
        c.tick((el, dt) => {
            c.veil('#4a0000', 0.55);
            moon.position.y = Math.min(0, -25 + el * 8);
            if (el > c.at('waves') && (next -= dt) <= 0) { next = 1.4; w.fire(V(), 60, 3.2, 0.9); c.hit('splash', V(10, 0, 0), 0.6); }
        });
        c.add(c.pts(700, `float ph = fract(uT * 0.7 + seed.x); p = vec3((seed.z - 0.5) * 90.0, 40.0 - ph * 40.0, (seed.w - 0.5) * 90.0); vA = 0.55 * step(${c.at('moon').toFixed(1)}, uT); sz = 0.6; vC = uCol2 * 0.9;`, sparkTexture('spark'), 1.0));
    },
    genesis(c) {
        // a great tree grows out of the ground beside the roller and blossoms, petals storming through the town
        const { geo, tips } = treeGeo(4.2, 6, 11);
        const tree = c.add(new THREE.Group(), 9, 0, -6);
        const wood = c.basic(c.c1.clone().lerp(c.c2, 0.4).multiplyScalar(0.55), 0.85);
        for (let i = 0; i < 3; i++) { const m = new THREE.Mesh(geo, wood); m.rotation.y = i * Math.PI / 3; tree.add(m); }
        const tp = new Float32Array(tips.length * 3 * 3);
        tips.forEach((t, i) => { for (let j = 0; j < 3; j++) { const a = j * Math.PI / 3; tp.set([t.x * Math.cos(a), t.y, -t.x * Math.sin(a)], (i * 3 + j) * 3); } });
        const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.BufferAttribute(tp, 3));
        const bseed = new Float32Array(tp.length / 3 * 4).map(() => Math.random()); bg.setAttribute('seed', new THREE.BufferAttribute(bseed, 4));
        const tb = c.at('bloom');
        const blossoms = new THREE.Points(bg, new THREE.ShaderMaterial({
            uniforms: { ...c.u, uTex: { value: paintTexture('blossom') }, uSize: { value: 3.2 } },
            vertexShader: `uniform float uT; uniform float uSize; uniform float uPx; uniform vec3 uCol; uniform vec3 uCol2; attribute vec4 seed; varying vec3 vC; varying float vA;
void main(){ float b = clamp((uT - ${tb.toFixed(2)} - seed.x * 1.2) * 1.5, 0.0, 1.0); vec3 p = position + vec3(sin(uT + position.y) * 0.4, 0.0, 0.0); vC = mix(uCol, uCol2, seed.y);
vA = b; vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = min(uSize * b * (0.7 + seed.z * 0.6) * uPx / max(0.5, -mv.z), 0.15 * uPx); }`,
            fragmentShader: 'uniform sampler2D uTex; uniform float uAlpha; varying vec3 vC; varying float vA; void main(){ vec4 t = texture2D(uTex, vec2(gl_PointCoord.x, 1.0 - gl_PointCoord.y)); float a = t.a * vA * uAlpha; if (a < 0.004) discard; gl_FragColor = vec4(vC * t.rgb, a); }',
            transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
        }));
        blossoms.frustumCulled = false; tree.add(blossoms);
        const crownGlow = c.sprite(glowTexture(), c.c2, 50, 0.3); crownGlow.position.y = 22; tree.add(crownGlow);
        const w = waves(c, c.c1, 3), ts = c.at('sprout'), tg = c.at('grow');
        c.on('sprout', () => { w.fire(V(9, 0, -6), 20, 1.6); c.shake(0.3); });
        c.on('bloom', () => { c.flash(0.25); w.fire(V(9, 0, -6), 45, 2.2); });
        let next = 0;
        c.tick((el, dt) => {
            c.veil('#0e3d22', 0.22);
            const u = Math.min(1, Math.max(0, (el - ts) / (tb - ts)));
            tree.scale.setScalar(Math.max(0.001, el < tg ? u * 0.3 : 1 - Math.pow(1 - u, 2)));
            tree.rotation.y = Math.sin(el * 0.4) * 0.05;
            if (el > c.at('petals') && (next -= dt) <= 0) { next = 0.7 + Math.random() * 0.8; c.hit('bloom', around(30), 0.3); }
        });
        for (const [tex, n] of [[paintTexture('blossom'), 500], [sparkTexture('petal'), 500]] as const) {
            c.add(c.pts(n, `float ph = fract(uT * 0.12 + seed.x); p = vec3(-50.0 + ph * 100.0 + sin(ph * 12.0 + seed.w * 6.0) * 4.0, 2.0 + seed.y * 28.0 + sin(ph * 7.0 + seed.z * 9.0) * 3.0, (seed.z - 0.5) * 100.0);
vA = sin(ph * 3.14159) * step(${c.at('petals').toFixed(1)}, uT); sz = 0.8 + seed.w;`, tex, 1.3));
        }
    },
    cosmic(c) {
        // the sky becomes space: planets wheel overhead round a rainbow sun
        c.skyH = 40;
        const sys = c.add(new THREE.Group(), 0, 0, 0, c.sky);
        const sun = c.sprite(glowTexture(), c.c1, 30, 1, 0); sys.add(sun, c.sprite(emblemTexture('rays'), c.c2, 44, 0.6, 0.4));
        const orbits = [10, 16, 23, 31].map((r, i) => {
            const piv = new THREE.Group(); piv.rotation.x = 1.15 + i * 0.05; sys.add(piv);
            const ring = new THREE.Mesh(new THREE.RingGeometry(r - 0.15, r + 0.15, 96), c.basic(i % 2 ? c.c2 : c.c1, 0.5, null, i / 4)); piv.add(ring);
            const hold = new THREE.Group(); piv.add(hold);
            const planet = new THREE.Mesh(new THREE.SphereGeometry(1.4 + i * 0.5, 20, 14), c.basic(i % 2 ? c.c1 : c.c2, 0.9, null, i / 4 + 0.1)); planet.position.x = r; hold.add(planet);
            if (i === 2) { const rr = new THREE.Mesh(new THREE.RingGeometry(3, 4.4, 40), c.basic(c.c2, 0.6)); rr.rotation.x = 1.2; planet.add(rr); }
            hold.userData.sp = 1.4 / (i + 1);
            return hold;
        });
        stars(c, 700);
        let next = 0;
        c.tick((el, dt) => {
            c.veil(new THREE.Color().setHSL((el * 0.05) % 1, 0.6, 0.08), 0.65);
            const u = Math.min(1, Math.max(0, (el - c.at('planets')) / 3));
            sys.scale.setScalar(Math.max(0.001, u));
            orbits.forEach((h) => { h.rotation.z = el * (h.userData.sp as number); });
            if (el > c.at('planets') && (next -= dt) <= 0) { next = 1.2; c.hit('chime', V(0, 40, 0), 0.3); }
        });
    },
    paradox(c) {
        // a giant eye opens in the sky and stares at the roller as the town glitches
        c.skyH = 34;
        const eye = c.add(new THREE.Group(), 0, 0, 0, c.sky);
        const lid = c.sprite(emblemTexture('eye'), c.c1, 60, 1, 0); eye.add(lid, c.sprite(glowTexture(), c.c2, 80, 0.4, 0.5));
        const cube = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1));
        const cubes = Array.from({ length: 10 }, (_, i) => { const m = new THREE.LineSegments(cube, c.line(i % 2 ? c.c1 : c.c2, 1)); m.scale.setScalar(3 + i % 3 * 2); eye.add(m); return m; });
        const to = c.at('open'), tc = c.at('close');
        let next = 0, glitch = 0;
        c.tick((el, dt) => {
            glitch = Math.max(0, glitch - dt);
            if ((next -= dt) <= 0) { next = 0.3 + Math.random() * 0.9; if (!c.calm) glitch = 0.1; c.hit('glitch', around(30), 0.5); }
            c.veil(glitch > 0 ? '#00ffd5' : '#1a0026', glitch > 0 ? 0.55 : 0.45);
            const open = Math.min(1, Math.max(0, (el - to) * 1.2)) * Math.min(1, Math.max(0, (tc + 1 - el)));
            const blink = c.calm || Math.abs(Math.sin(el * 0.7)) > 0.05 ? 1 : 0.1;
            lid.scale.set(60, Math.max(0.5, 60 * open * blink), 1);
            eye.position.x = glitch ? (Math.random() - 0.5) * 3 : 0;
            cubes.forEach((m, i) => { const a = i / 10 * Math.PI * 2 + el * 0.4; m.position.set(Math.cos(a) * 42, Math.sin(a) * 26, 0); m.rotation.set(el + i, el * 1.3, 0); });
        });
    },
    lastwobble(c) {
        // a giant hourglass hangs in the sky; time stops, everything hangs in the air, then it turns over and the world lurches on
        c.skyH = 34;
        const hg = c.add(new THREE.Group(), 0, 0, 0, c.sky);
        const prof = [0, 1.6, 1.7, 1.2, 0.25, 0.25, 1.2, 1.7, 1.6, 0].map((r, i) => new THREE.Vector2(Math.max(0.01, r) * 9, (-2.2 + i * 0.49) * 9));
        hg.add(new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.LatheGeometry(prof, 12), 1), c.line(c.c2, 0.9)));
        for (const y of [-20.5, 20.5]) { const d = new THREE.Mesh(new THREE.CylinderGeometry(17, 17, 1.4, 32), c.basic(c.c1, 0.8)); d.position.y = y; hg.add(d); }
        hg.add(c.pts(400, `float ph = fract(uT * 0.25 + seed.x); p = vec3((seed.z - 0.5) * 1.0, 2.0 - ph * 18.0, (seed.w - 0.5) * 1.0); if (seed.y > 0.5) { float a = seed.z * TAU, r = sqrt(seed.w) * 11.0; p = vec3(cos(a) * r, -17.0 + (1.0 - r / 11.0) * 7.0, sin(a) * r); } vA = uFrz > 0.5 ? 0.6 : 0.9; sz = 1.3;`, sparkTexture('dot'), 1.4, { uFrz: { value: 0 } }));
        // the moment that hangs: motes all over the town, stopped dead, then thrown outward
        const frz = { value: 99 }, rel = { value: 99 };
        c.add(c.pts(900, `vec3 o = vec3((seed.x - 0.5) * 110.0, 0.5 + seed.y * 26.0, (seed.z - 0.5) * 110.0); float t0 = uFr0, t1 = uRel;
float live = uT < t0 ? fract(uT * 0.3 + seed.w) : (uT < t1 ? fract(t0 * 0.3 + seed.w) : fract(t0 * 0.3 + seed.w));
p = o + vec3(0.0, live * 6.0, 0.0); float out = max(0.0, uT - t1); p += normalize(vec3(o.x, 4.0, o.z)) * out * out * 18.0;
vA = (uT < t0 ? 0.25 : 0.9) * (1.0 - smoothstep(0.0, 1.6, out)); sz = 0.8 + seed.w * 0.6; vC = uT > t0 && uT < t1 ? vec3(uBright) : mix(uCol, uCol2, seed.y);`, paintTexture('glitter'), 1.4, { uFr0: frz, uRel: rel }));
        const w = waves(c, c.c1, 3), ring = waves(c, new THREE.Color(2, 2, 2), 2);
        c.on('freeze', () => { frz.value = c.at('freeze'); rel.value = c.at('release'); ring.fire(V(), 70, 1.4, 0.8); c.flash(0.25); });
        c.on('release', () => { w.fire(V(), 80, 2.6); w.fire(V(), 50, 2); c.flash(0.6); c.shake(0.8); c.hit('shock', V(), 1); });
        c.tick((el) => {
            const frozen = el > c.at('freeze') && el < c.at('release');
            c.veil(frozen ? '#8a8a8a' : '#3a2d10', frozen ? 0.5 : 0.4);
            const tt = c.at('turn'), u = Math.min(1, Math.max(0, (el - tt) / 1.2));
            hg.rotation.z = (1 - Math.cos(u * Math.PI)) / 2 * Math.PI;
        });
    },
    halcyon(c) {
        // the clouds part, great wings of light spread over the town and pillars of light come down all round it
        c.skyH = 30;
        const sky = c.add(new THREE.Group(), 0, 0, 0, c.sky);
        const clouds = [-1, 1].map((s) => { const g = new THREE.Group(); for (let i = 0; i < 4; i++) { const p = c.sprite(paintTexture('smoke'), new THREE.Color(1.2, 1.2, 1.3), 30 + i * 4, 0.6); p.position.set(s * (10 + i * 8), (i % 2) * 6 - 3, 1); g.add(p); } sky.add(g); return g; });
        const wmat = c.basic(c.c1.clone().lerp(c.c2, 0.3), 0.85, wingTexture());
        const wings = [-1, 1].map((s) => { const piv = new THREE.Group(); const w = new THREE.Mesh(new THREE.PlaneGeometry(64, 32), wmat); w.position.x = s * 32; if (s < 0) w.scale.x = -1; piv.add(w); piv.userData.s = s; sky.add(piv); return piv; });
        sky.add(c.sprite(glowTexture(), c.c2, 60, 0.5));
        const fs = `${HEAD()} varying vec2 vUv; void main(){ float y = clamp(vUv.y, 0.0, 1.0); gl_FragColor = vec4(mix(uCol2, vec3(uBright), 0.5), spow(y, 0.7) * 0.4 * uAlpha * uK * (0.7 + 0.3 * sin(vUv.x * 30.0 + uT * 2.0))); }`;
        const pillars = Array.from({ length: 10 }, () => { const m = c.add(new THREE.Mesh(new THREE.CylinderGeometry(2.4, 3.2, 120, 20, 1, true), c.shader(fs, UV_VS, 1)), 0, 60, 0); m.visible = false; const p = around(45); m.position.x = p.x; m.position.z = p.z; return m; });
        const tp = c.at('pillars');
        let shown = 0;
        c.tick((el) => {
            c.veil('#cfe6ff', 0.3);
            const part = Math.min(1, Math.max(0, (el - c.at('part')) / 3));
            clouds.forEach((g, i) => { g.position.x = (i ? 1 : -1) * part * 40; });
            const sp = Math.min(1, Math.max(0, (el - c.at('wings')) / 2.5));
            wings.forEach((w) => { w.rotation.y = (w.userData.s as number) * (1 - sp) * 1.4 + (w.userData.s as number) * Math.sin(el * 0.9) * 0.08; w.scale.setScalar(Math.max(0.01, sp)); });
            const n = Math.min(pillars.length, Math.floor(Math.max(0, el - tp) / 0.9) + (el > tp ? 1 : 0));
            while (shown < n) { const m = pillars[shown++]!; m.visible = true; c.hit('chime', m.position.clone().setY(0), 0.5); }
            pillars.forEach((m, i) => { if (m.visible) m.scale.y = Math.min(1, (el - tp - i * 0.9) * 3); });
        });
        c.add(c.pts(400, `float ph = fract(uT * 0.06 + seed.x); p = vec3((seed.z - 0.5) * 90.0 + sin(ph * 10.0 + seed.w * 6.0) * 3.0, 45.0 - ph * 45.0, (seed.w - 0.5) * 90.0); vA = sin(ph * 3.14159); sz = 1.6; vC = mix(vec3(uBright), uCol, 0.3);`, sparkTexture('petal'), 1.4));
    },
    everything(c) {
        // every event at once: meteors, lightning, petals and a rainbow sky, ending in a white flash
        const m = meteors(c, c.c1, 14, 1);
        const bs = bolts(c, 4, 0.4), hits = [burst(c, 80, paintTexture('glitter'), 10, 0.6, 2), burst(c, 80, sparkTexture('spark'), 14, 0.8)];
        let nm = 0, nb = 0, bi = 0;
        const sky = c.add(new THREE.Group(), 0, 0, 0, c.sky);
        sky.add(c.sprite(glowTexture(), c.c1, 70, 0.6, 0), c.sprite(emblemTexture('rays'), c.c2, 90, 0.5, 0.3), c.sprite(emblemTexture('eye'), c.c1, 30, 0.6, 0.6));
        c.on('flash', () => { c.flash(1); c.shake(1); c.hit('shock', V(), 1); });
        c.tick((el, dt) => {
            c.veil(new THREE.Color().setHSL((el * 0.15) % 1, 0.9, 0.25), el > c.at('rainbow') ? 0.6 : 0.45);
            if (el > c.at('meteors') && el < c.at('flash') && (nm -= dt) <= 0) { nm = 0.3 + Math.random() * 0.4; m.drop(around(55)); }
            if (el > c.at('lightning') && el < c.at('flash') && (nb -= dt) <= 0) {
                nb = 0.2 + Math.random() * 0.4; const to = around(45), b = bs[bi++ % bs.length]!;
                b.strike(V(to.x * 0.7, 90, to.z * 0.7), to, 0.18, 1.6); hits[bi % 2]!.fire(to); c.hit('thunder', to, 0.7); c.flash(0.15);
            }
            for (const b of bs) b.update(dt);
            (sky.children[1] as THREE.Sprite).material.rotation = el * 0.2;
        });
        for (const [tex, n] of [[paintTexture('blossom'), 300], [sparkTexture('heart'), 200], [sparkTexture('star'), 200]] as const) {
            c.add(c.pts(n, `float ph = fract(uT * 0.15 + seed.x); p = vec3(-50.0 + ph * 100.0, 2.0 + seed.y * 30.0 + sin(ph * 9.0 + seed.z * 9.0) * 3.0, (seed.z - 0.5) * 100.0); vA = sin(ph * 3.14159) * step(${c.at('petals').toFixed(1)}, uT); sz = 1.0 + seed.w;`, tex, 1.3));
        }
    },
    zeropoint(c) {
        // a black hole opens over the plaza and drags the light out of the town, collapses to a point, then bangs
        c.skyH = 30; c.skyD = 30;
        const hole = c.add(new THREE.Group(), 0, 0, 0, c.sky);
        const core = new THREE.Mesh(new THREE.SphereGeometry(7, 40, 24), c.fade(new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, fog: false })));
        core.renderOrder = 5; hole.add(core);
        const tilt = new THREE.Group(); tilt.rotation.x = 1.25; hole.add(tilt);
        const disc = new THREE.Mesh(new THREE.RingGeometry(8, 30, 128, 1), c.shader(`${HEAD()} varying vec2 vUv;
void main(){ vec2 p = vUv * 2.0 - 1.0; float r = length(p); float a = atan(p.y, p.x); float sw = sin(a * 6.0 + r * 22.0 - uT * 5.0) * 0.5 + 0.5;
float v = smoothstep(1.0, 0.3, r) * smoothstep(0.24, 0.3, r) * (0.4 + 0.6 * sw); vec3 c = mix(uCol2, uCol, r) * (1.8 - r);
gl_FragColor = vec4(c, v * uAlpha * uK); }`, UV_VS, 0.9));
        tilt.add(disc);
        const lens = new THREE.Mesh(new THREE.TorusGeometry(7.4, 0.3, 8, 96), c.basic(c.c2.clone().multiplyScalar(1.4), 1)); hole.add(lens);
        hole.add(c.sprite(glowTexture(), c.c1, 70, 0.5));
        // the town's light pouring into it
        const pull = { value: 0 };
        const flow = c.add(c.pts(1400, `vec3 o = vec3((seed.x - 0.5) * 120.0, 0.5 + seed.y * 8.0, (seed.z - 0.5) * 120.0); float ph = fract(uT * 0.18 + seed.w);
float k = uPull * smoothstep(0.0, 1.0, ph); float a = ph * 9.0 * uPull; vec3 d = uHole - o; vec3 sw = vec3(-d.z, 0.0, d.x) * sin(a) * 0.25;
p = mix(o, uHole, spow(k, 1.6)) + sw * (1.0 - k); vA = (0.3 + 0.7 * k) * (1.0 - smoothstep(0.92, 1.0, ph * uPull)); sz = 0.6 + (1.0 - k) * 0.8; vC = mix(uCol2, uCol, k) * 1.3;`, sparkTexture('spark'), 1.1, { uPull: pull, uHole: { value: new THREE.Vector3() } }));
        const holeU = flow.material as THREE.ShaderMaterial;
        const w = waves(c, new THREE.Color(2.5, 2.5, 2.5), 3), w2 = waves(c, c.c1, 3), bang = [burst(c, 300, sparkTexture('spark'), 60, 2.4, 2.4, 2), burst(c, 300, paintTexture('glitter'), 40, 2.6, 3, 1)];
        const tOpen = c.at('open'), tCol = c.at('collapse'), tBang = c.at('bang'), wp = new THREE.Vector3();
        c.on('bang', () => { c.flash(1); c.shake(1); hole.getWorldPosition(wp); c.g.worldToLocal(wp); bang[0]!.fire(wp); bang[1]!.fire(V(0, 2, 0)); w.fire(V(), 120, 3); w2.fire(V(), 80, 2.4); c.hit('shock', V(), 1); });
        c.tick((el) => {
            hole.getWorldPosition(wp); c.g.worldToLocal(wp); (holeU.uniforms.uHole!.value as THREE.Vector3).copy(wp);
            pull.value = Math.min(1, Math.max(0, (el - c.at('pull')) / 3)) * (el < tCol ? 1 : 0);
            const grow = Math.min(1, Math.max(0, (el - tOpen) / 2.5)) * (1 + 0.4 * Math.min(1, Math.max(0, (el - tOpen - 3) / 10)));
            const col = el < tCol ? 1 : Math.max(0, 1 - (el - tCol) / (tBang - tCol));
            hole.scale.setScalar(Math.max(0.001, grow * Math.pow(col, 2)));
            hole.visible = el < tBang;
            disc.rotation.z = el * (0.4 + (el > tCol ? (el - tCol) * 4 : 0));
            c.veil(el < tBang ? '#0a0012' : '#ffffff', el < tBang ? 0.72 : 0.25 * Math.max(0, 1 - (el - tBang) / 2));
            if (el > c.at('pull') && el < tCol) c.shake(0.12);
        });
    },
    wobbleverse(c) {
        // the sky turns into deep space, a galaxy turns overhead, stars warp past, then it all falls into the roller
        c.skyH = 42;
        const fall = { value: 0 };
        const gal = c.add(new THREE.Group(), 0, 0, 0, c.sky);
        gal.rotation.x = 0.9;
        gal.add(c.pts(2600, `float arm = floor(seed.x * 4.0); float r = 2.0 + spow(seed.y, 0.6) * 46.0; float a = arm * TAU / 4.0 + r * 0.12 + uT * (0.25 - r * 0.003) + (seed.z - 0.5) * 0.5;
p = vec3(cos(a) * r, sin(a) * r, (seed.w - 0.5) * (6.0 - r * 0.1)) * (1.0 - uFall * 0.98); vA = (0.35 + 0.65 * (1.0 - seed.y)) * smoothstep(${c.at('galaxy').toFixed(1)}, ${c.at('galaxy').toFixed(1)} + 2.0, uT);
sz = 0.8 + (1.0 - seed.y) * 2.0; vC = mix(uCol2, uCol, seed.y) * (1.6 - seed.y); if (uRain > 0.5) vC = hue(fract(seed.y * 0.8 + uT * 0.05 + arm * 0.25)) * uBright;`, sparkTexture('dot'), 1.4, { uFall: fall }));
        gal.add(c.sprite(glowTexture(), c.c2, 40, 0.8, 0.1));
        stars(c, 900, 180);
        // warp: streaks rushing past the camera towards the roller
        c.add(c.pts(600, `float ph = fract(uT * 0.8 + seed.x); vec3 o = vec3((seed.z - 0.5) * 140.0, 2.0 + seed.y * 50.0, (seed.w - 0.5) * 140.0); p = o * (1.0 - ph); vA = ph * step(${c.at('warp').toFixed(1)}, uT) * step(uT, ${c.at('fall').toFixed(1)} + 1.0); sz = 0.6 + ph * 2.0; vC = vec3(uBright);`, paintTexture('streak'), 1.6));
        const w = waves(c, c.c1, 3), b = burst(c, 400, sparkTexture('star'), 50, 2.4, 2.6, 2);
        c.on('fall', () => { w.fire(V(), 90, 2.6); b.fire(V(0, 3, 0)); c.flash(0.8); c.shake(0.8); c.hit('chime', V(), 1); });
        c.tick((el) => {
            c.veil('#05001a', 0.75);
            fall.value = Math.min(1, Math.max(0, (el - c.at('fall') + 1.4) / 1.4));
            gal.visible = fall.value < 1;
            gal.rotation.z = el * 0.05;
        });
    },
    tear(c) {
        // the sky tears open in a jagged rainbow crack, the town glitches and shakes, then it seals
        c.skyH = 30;
        const s = new THREE.Shape(), H = 60, pts: [number, number][] = [];
        for (let i = 0; i <= 14; i++) pts.push([Math.sin(i / 14 * Math.PI) * (6 + (i % 2) * 4), i / 14 * H - H / 2]);
        s.moveTo(0, -H / 2); for (const [x, y] of pts) s.lineTo(x, y);
        for (let i = 13; i >= 1; i--) s.lineTo(-pts[i]![0] * (0.8 + (i % 3) * 0.15), pts[i]![1]);
        s.closePath();
        const rip = c.add(new THREE.Group(), 0, 0, 0, c.sky);
        rip.add(new THREE.Mesh(new THREE.ShapeGeometry(s), c.shader(`uniform float uT; uniform float uAlpha; uniform float uBright; uniform float uK; varying vec2 vUv; varying vec3 vP; ${HUE_GLSL}
void main(){ float n = sin(vP.y * 0.8 + uT * 4.0) * sin(vP.x * 2.0 - uT * 6.0) + sin((vP.x + vP.y) * 1.2 + uT * 3.0);
vec3 c = hue(fract(n * 0.15 + vP.y * 0.01 - uT * 0.2)) * uBright; gl_FragColor = vec4(c, clamp(0.6 + 0.4 * n, 0.0, 1.0) * uAlpha * uK); }`, 'varying vec2 vUv; varying vec3 vP; void main(){ vUv = uv; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', 0.7)));
        rip.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(s.getPoints().map((p) => V(p.x * 1.05, p.y, 0.1))), c.line(new THREE.Color(4, 4, 4), 1)));
        rip.add(c.sprite(glowTexture(), c.c1, 80, 0.4, 0));
        const w = waves(c, c.c1, 3);
        const pour = c.add(c.pts(900, `float ph = fract(uT * 0.3 + seed.x); vec3 o = uRip + vec3((seed.z - 0.5) * 12.0, (seed.w - 0.5) * 50.0, 0.0); vec3 d = normalize(vec3(seed.z - 0.5, -0.4, seed.w - 0.5));
p = o + d * ph * 70.0 - vec3(0.0, ph * ph * 30.0, 0.0); p.y = max(p.y, 0.3); vA = (1.0 - ph) * step(${c.at('pour').toFixed(1)}, uT) * step(uT, ${c.at('seal').toFixed(1)} + 1.5) * (uCalm > 0.5 ? 0.7 : step(0.25, fract(uT * 3.0 + seed.y * 7.0))); sz = 1.2 + seed.w * 1.5;`, sparkTexture('square'), 1.4, { uRip: { value: new THREE.Vector3() } }));
        const ru = pour.material as THREE.ShaderMaterial, wp = new THREE.Vector3();
        let next = 0;
        c.on('rip', () => { c.flash(0.6); c.shake(0.9); w.fire(V(), 70, 2.4); c.hit('shock', V(), 0.9); });
        c.on('seal', () => { c.flash(0.4); c.shake(0.5); c.hit('shock', V(), 0.6); });
        c.tick((el, dt) => {
            rip.getWorldPosition(wp); c.g.worldToLocal(wp); (ru.uniforms.uRip!.value as THREE.Vector3).copy(wp);
            const open = Math.min(1, Math.max(0, (el - c.at('rip')) * 2)) * Math.min(1, Math.max(0, (c.at('seal') + 1 - el)));
            rip.scale.set(Math.max(0.001, open * (1 + (c.calm ? 0 : 0.08 * Math.sin(el * 20)))), Math.max(0.001, 0.3 + open * 0.7), 1);
            rip.position.x = !c.calm && Math.sin(el * 17) > 0.9 ? 1.5 : 0;
            if (el > c.at('pour') && el < c.at('seal') && (next -= dt) <= 0) { next = 0.25 + Math.random() * 0.5; c.hit('glitch', around(40), 0.5); c.shake(0.3); }
            c.veil(Math.sin(el * 13) > 0.85 && !c.calm ? '#ff00e5' : '#06001a', 0.55);
        });
    },
};
const tmpS = new THREE.Vector3();

interface Live { c: Ctx; t0: number; next: number; sfx: EventSfx | null; origin: THREE.Vector3 }

/** the lobby events running in the town */
export class LobbyEvents {
    private live: Live[] = [];
    private veil: THREE.Mesh;
    private flashM: THREE.Mesh;
    private detail = 1;
    private eye = new THREE.Vector3();
    private camR = new THREE.Vector3();
    readonly calm: boolean;

    constructor(private root: THREE.Object3D, private host: EventHost = {}, calm?: boolean) {
        this.calm = calm ?? prefersCalm();
        // the sky tint: a sphere round the camera, drawn behind the world (so only the sky and the distance change)
        this.veil = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false }));
        this.veil.renderOrder = -10; this.veil.frustumCulled = false; this.veil.visible = false;
        // the flash: a sphere right round the camera, over everything
        this.flashM = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, side: THREE.BackSide, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
        this.flashM.renderOrder = 999; this.flashM.frustumCulled = false; this.flashM.visible = false;
        root.add(this.veil, this.flashM);
    }

    setDetail(k: number): void { this.detail = k; }

    get running(): number { return this.live.length; }

    /** start the event for aura `id` round world point `at` (mine: my own roll). False if the aura has none. */
    start(id: string, at: THREE.Vector3, mine = false, now = performance.now() / 1000): boolean {
        const plan = eventPlan(id), build = BUILD[id];
        if (!plan || !build || tierRank(AURA.get(id)!.tier) < tierRank('legendary')) return false;
        while (this.live.length >= MAX_LIVE) this.end(this.live[0]!);
        const origin = at.clone().setY(at.y - 0.05);
        const c = new Ctx(id, plan, this.detail, this.calm, (kind, p, size) => { const w = this.where(origin, p); if (w) live.sfx?.hit(kind, w, size); });
        c.g.position.copy(origin);
        beacon(c, 1);
        build(c);
        this.root.add(c.g);
        const live: Live = { c, t0: now, next: 0, sfx: null, origin };
        live.sfx = this.host.sfx?.(id, this.where(origin, tmpS.set(0, 0, 0)) ?? { dist: 0, pan: 0 }, mine) ?? null;
        this.live.push(live);
        return true;
    }

    /** where a point of an event is from the listener (the camera): distance and pan */
    private where(origin: THREE.Vector3, local: THREE.Vector3): Where | null {
        const p = tmpW.copy(local).add(origin);
        const d = p.distanceTo(this.eye);
        const dir = p.sub(this.eye).normalize();
        return { dist: d, pan: Math.max(-1, Math.min(1, dir.dot(this.camR))) };
    }

    frame(camera: THREE.PerspectiveCamera, px: number, now = performance.now() / 1000): void {
        camera.updateMatrixWorld();
        this.eye.setFromMatrixPosition(camera.matrixWorld);
        this.camR.set(1, 0, 0).applyQuaternion(camera.quaternion);
        let veilA = 0, flash = 0, shake = 0;
        const veilC = new THREE.Color(0, 0, 0);
        for (const l of [...this.live]) {
            const c = l.c, el = (now - l.t0) * (this.calm ? 0.85 : 1), ms = c.ms;
            if (el * 1000 >= ms + 300) { this.end(l); continue; }
            const dt = Math.min(0.1, Math.max(0, el - c.u.uT.value));
            c.u.uT.value = el; c.u.uPx.value = px;
            c.u.uAlpha.value = envOf(el, ms);
            c.u.uBeat.value = 0.5 + 0.5 * Math.sin(el * 4);
            // where the camera is in the event's frame, and the sky anchor on the far side of the roller from it
            c.eye.copy(this.eye).sub(c.g.position);
            const fx = -c.eye.x, fz = -c.eye.z, fd = Math.hypot(fx, fz) || 1;
            c.sky.position.set(fx / fd * c.skyD, c.skyH, fz / fd * c.skyD);
            c.sky.rotation.y = Math.atan2(c.eye.x - c.sky.position.x, c.eye.z - c.sky.position.z);
            // cues as their time comes
            while (l.next < c.plan.cues.length && c.plan.cues[l.next]![0] <= el * 1000) {
                const [, name] = c.plan.cues[l.next++]!;
                for (const f of c.cues.get(name) ?? []) f();
                const w = this.where(l.origin, tmpS.set(0, 0, 0));
                if (w) l.sfx?.cue(name, w);
            }
            c.veilA = 0; c.flashA = 0; c.shakeA = 0;
            for (const f of c.ticks) f(el, dt);
            c.shade(el);
            const a = c.u.uAlpha.value;
            if (c.veilA * a > veilA) { veilA = c.veilA * a; veilC.copy(c.veilCol); }
            flash = Math.max(flash, c.flashA);
            shake = Math.max(shake, c.shakeA * a);
            const w = this.where(l.origin, tmpS.set(0, 0, 0));
            if (w) l.sfx?.move(w);
        }
        // the flash falls away fast after each hit
        const fm = this.flashM.material as THREE.MeshBasicMaterial;
        fm.opacity = Math.max(flash * 0.7, fm.opacity * 0.86);
        this.flashM.visible = fm.opacity > 0.005;
        this.flashM.position.copy(this.eye); this.flashM.scale.setScalar(Math.max(0.6, camera.near * 4));
        const vm = this.veil.material as THREE.MeshBasicMaterial;
        vm.color.copy(veilC); vm.opacity += (veilA - vm.opacity) * 0.08;
        this.veil.visible = vm.opacity > 0.005;
        this.veil.position.copy(this.eye); this.veil.scale.setScalar(Math.min(camera.far * 0.9, 900));
        if (shake > 0.01) this.host.shake?.(shake);
    }

    private end(l: Live): void {
        l.sfx?.stop();
        l.c.g.removeFromParent();
        l.c.g.traverse((o) => {
            const m = o as THREE.Mesh;
            if (m.geometry && !(o as THREE.Sprite).isSprite) m.geometry.dispose();
            const mats = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
            for (const mat of mats) mat.dispose();
        });
        this.live = this.live.filter((x) => x !== l);
    }

    dispose(): void {
        for (const l of [...this.live]) this.end(l);
        this.veil.removeFromParent(); this.flashM.removeFromParent();
        this.veil.geometry.dispose(); (this.veil.material as THREE.Material).dispose();
        this.flashM.geometry.dispose(); (this.flashM.material as THREE.Material).dispose();
    }
}
const tmpW = new THREE.Vector3();

/** every aura with a lobby event built here (tests check it covers eventplan.ts) */
export const BUILT_EVENTS: readonly string[] = Object.keys(BUILD);
