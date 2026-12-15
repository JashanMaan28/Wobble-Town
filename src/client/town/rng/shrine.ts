// The Lucky Shrine, in the plaza's north-west garden: where Wobble RNG is rolled. A low round dais of pale stone with
// a gold rim, paper lanterns round it, an arch facing the fountain, and in the middle a great Luck Crystal floating
// over its pedestal, glowing in the colour of the weather. At the back, three of the impossible auras turn on
// statues of glass (nobody is meant to roll them; this is the only place to see them). A potion stall and the Aura
// Index stand either side of the arch.
//
// The weather over the shrine follows the biome the server picked (shared/rng/biomes.ts): rain, snow, a breeze,
// heat haze, falling stars, a red moon, the Rift's glitches, or calm fireflies.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BIOMES, type BiomeId } from '../../../shared/rng/biomes';
import { PLAZA, SPOTS } from '../layout';
import { townSet, townMaterial, whenTownModels } from '../models';
import type { TownBuildContext } from '../build';
import { AuraFx, hdr, HUE_GLSL } from './fx';
import { emblemTexture, glowTexture, sparkTexture } from './textures';

export const SHRINE = SPOTS.rng;
/** the shrine's grounds: every aura shows in here */
export const GROUNDS_R = 26;
/** the dais */
const R = 12;
/** the arch faces the fountain */
const FACE = Math.atan2(PLAZA.x - SHRINE.x, PLAZA.z - SHRINE.z);
const SHOWCASE = ['everything', 'zeropoint', 'wobbleverse'] as const;
/** the showcase's auras, on statues a bit under half a person's height */
const SHOW_SCALE = 0.42;

/** a point round the shrine: `a` radians from the arch's direction, `r` out */
const around = (a: number, r: number): [number, number] => [SHRINE.x + Math.sin(FACE + a) * r, SHRINE.z + Math.cos(FACE + a) * r];

const WEATHER_VS = /* glsl */ `
uniform float uT; uniform float uKind; uniform float uPx; uniform vec3 uCol;
attribute vec4 seed; varying float vA; varying vec3 vC;
const float TAU = 6.2831853;
${HUE_GLSL}
void main() {
    int k = int(uKind + 0.5);
    float a = seed.x * TAU, r = sqrt(seed.y) * 30.0;
    vec3 p = vec3(cos(a) * r, 0.0, sin(a) * r);
    float sz = 0.5; vA = 0.8; vC = uCol;
    if (k == 1) {            // rain: fast streaks
        float ph = fract(uT * (1.2 + seed.w * 0.4) + seed.z); p.y = 30.0 - ph * 30.0; p.x += ph * 2.0; sz = 0.45; vA = 0.55;
    } else if (k == 2) {     // snow: slow, drifting
        float ph = fract(uT * (0.06 + seed.w * 0.04) + seed.z); p.y = 28.0 - ph * 28.0; p.x += sin(ph * 12.0 + seed.w * 6.0) * 1.2; sz = 0.6 + seed.w * 0.5;
    } else if (k == 3) {     // breeze: leaves and streaks blown sideways
        float ph = fract(uT * (0.15 + seed.w * 0.1) + seed.z); p.x = -30.0 + ph * 60.0; p.z = (seed.y - 0.5) * 60.0; p.y = 1.0 + seed.w * 12.0 + sin(ph * 10.0) * 1.5; sz = 0.6; vA = sin(ph * 3.14159);
    } else if (k == 4) {     // heat: motes rising and wavering
        float ph = fract(uT * (0.08 + seed.w * 0.05) + seed.z); p.y = ph * 14.0; p.x += sin(ph * 9.0 + seed.w * 6.0) * 0.8; sz = 0.5; vA = sin(ph * 3.14159) * 0.7;
    } else if (k == 5) {     // starfall: shooting stars
        float ph = fract(uT * (0.25 + seed.w * 0.2) + seed.z); p.y = 40.0 - ph * 40.0; p.x += ph * 18.0 - 9.0; sz = 0.7 + seed.w; vA = sin(ph * 3.14159);
        vC = mix(uCol, vec3(2.0), seed.w);
    } else if (k == 6) {     // crimson: embers drifting up
        float ph = fract(uT * (0.05 + seed.w * 0.04) + seed.z); p.y = ph * 20.0; sz = 0.45; vA = sin(ph * 3.14159);
    } else if (k == 7) {     // the Rift: squares blinking in and out
        p.y = 1.0 + seed.z * 16.0; sz = 0.8 + seed.w; vA = step(0.75, fract(uT * (0.8 + seed.w) + seed.z * 9.0));
        vC = hue(fract(seed.w + uT * 0.1)) * 2.0;
    } else {                 // calm: fireflies
        p.y = 0.8 + seed.z * 5.0 + sin(uT * 0.7 + seed.w * 9.0) * 0.6; p.x += sin(uT * 0.3 + seed.w * 7.0) * 1.5; sz = 0.35; vA = pow(0.5 + 0.5 * sin(uT * 2.0 + seed.w * 30.0), 4.0);
    }
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    // the camera stands in the weather: one right in front of it would fill the screen, so close ones fade and none grow huge
    float d = -mv.z;
    vA *= smoothstep(2.0, 9.0, d);
    gl_PointSize = min(sz * uPx / max(0.5, d), 0.04 * uPx);
}`;
const WEATHER_FS = 'uniform sampler2D uTex; uniform float uAlpha; varying float vA; varying vec3 vC; void main(){ vec4 t = texture2D(uTex, gl_PointCoord); float a = t.a * vA * uAlpha; if (a < 0.004) discard; gl_FragColor = vec4(vC * t.rgb, a); }';
const KIND: Record<BiomeId, { k: number; tex: Parameters<typeof sparkTexture>[0] }> = {
    calm: { k: 0, tex: 'dot' }, shower: { k: 1, tex: 'spark' }, snowfall: { k: 2, tex: 'flake' }, breezy: { k: 3, tex: 'petal' },
    heatwave: { k: 4, tex: 'dot' }, starfall: { k: 5, tex: 'star' }, crimson: { k: 6, tex: 'spark' }, rift: { k: 7, tex: 'square' },
};

/** sparks of weather over the grounds (on high quality; fewer on the others) */
const WEATHER_N = 900;

export class Shrine {
    private activeRoot?: THREE.Group;
    private gate = new THREE.Group();
    private crystal!: THREE.Mesh;
    private crystalMat!: THREE.MeshStandardMaterial;
    private crystalGlow!: THREE.Sprite;
    private inlay!: THREE.MeshBasicMaterial;
    private weather!: THREE.Points;
    private weatherU = { uT: { value: 0 }, uKind: { value: 0 }, uPx: { value: 600 }, uCol: { value: new THREE.Color() }, uAlpha: { value: 0 }, uTex: { value: sparkTexture('dot') as THREE.Texture } };
    private moon!: THREE.Sprite;
    private show: AuraFx[] = [];
    /** how much to draw (setDetail) */
    private detail = 1;
    private showRoot = new THREE.Group();
    private biome: BiomeId = 'calm';
    private col = new THREE.Color();

    /** build it into the town */
    build(c: TownBuildContext): void {
        const root = c.addMesh(new THREE.Group());
        root.name = 'lucky-shrine';
        this.activeRoot = root;
        const stone = c.cmat('#efe6d8'), gold = c.cmat('#e6b84a', { metal: 0.6, rough: 0.35 }), wood = c.cmat('#a0522d'), red = c.cmat('#d9363e');
        const mesh = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number): THREE.Mesh => {
            const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; root.add(o); return o;
        };
        const S = SHRINE;
        // the dais (low enough to walk onto without a step)
        mesh(new THREE.CylinderGeometry(R, R + 0.4, 0.22, 48), stone, S.x, 0.36, S.z).castShadow = false;
        for (let strip = -R; strip < R; strip++) {
            const half = Math.sqrt(R * R - (strip + 0.5) ** 2);
            c.world.solid(S.x - half, 0, S.z + strip, S.x + half, 0.47, S.z + strip + 1, null);
        }
        mesh(new THREE.TorusGeometry(R + 0.05, 0.12, 6, 64), gold, S.x, 0.47, S.z).rotation.x = Math.PI / 2;
        // a glowing ring inlaid in the top, in the weather's colour
        this.inlay = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.8, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending });
        for (const [r0, r1] of [[R - 1.6, R - 1.25], [5.2, 5.5]] as const) {
            const ring = new THREE.Mesh(new THREE.RingGeometry(r0, r1, 72), this.inlay);
            ring.rotation.x = -Math.PI / 2; ring.position.set(S.x, 0.48, S.z); root.add(ring);
        }
        // the pedestal, and the Luck Crystal floating over it
        const fallback = [mesh(new THREE.CylinderGeometry(1.7, 3, 2.2, 8), stone, S.x, 1.55, S.z)];
        c.world.solid(S.x - 2.2, 0, S.z - 2.2, S.x + 2.2, 2.65, S.z + 2.2, null);
        this.crystalMat = new THREE.MeshStandardMaterial({ emissiveIntensity: 0.22, roughness: 0.14, metalness: 0.28, flatShading: true, transparent: true, vertexColors: true });
        const profile = [[0, -2.75], [1.72, -0.68], [1.95, 0.77], [1.04, 1.84], [0, 2.75]] as const;
        const jewel = new THREE.LatheGeometry(profile.map(([radius, height]) => new THREE.Vector2(radius, height)), 8).toNonIndexed();
        const shades = ['#532dbf', '#a464ff', '#29e0fb', '#dcfffa'].map(hex => new THREE.Color(hex));
        const colors: number[] = [];
        for (let vertex = 0; vertex < jewel.attributes.position!.count; vertex += 3) {
            const face = Math.floor(vertex / 3);
            const shade = shades[Math.floor(face % 8 / 2)]!.clone().multiplyScalar(face % 2 ? 0.4 : 1.35);
            for (let corner = 0; corner < 3; corner++) colors.push(shade.r, shade.g, shade.b);
        }
        jewel.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
        this.crystal = mesh(jewel, this.crystalMat, S.x, 6.2, S.z);
        this.crystalGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: '#ffffff', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
        this.crystalGlow.scale.setScalar(11); this.crystalGlow.position.set(S.x, 6.2, S.z); root.add(this.crystalGlow);
        // paper lanterns on posts round the edge (none in front of the arch)
        // (all nine posts one mesh and all nine lanterns another: two draws, and two in the shadows, not thirty-six)
        const lantern = new THREE.MeshStandardMaterial({ color: '#ffb347', emissive: '#ff8a3d', emissiveIntensity: 1.6 });
        const posts: THREE.BufferGeometry[] = [], lamps: THREE.BufferGeometry[] = [];
        for (let i = 1; i < 10; i++) {
            const [x, z] = around(i / 10 * Math.PI * 2, R - 0.7);
            posts.push(new THREE.BoxGeometry(0.35, 5, 0.35).translate(x - S.x, 2.5, z - S.z));
            lamps.push(new THREE.SphereGeometry(0.75, 12, 10).scale(1, 1.25, 1).translate(x - S.x, 5.4, z - S.z));
            c.world.solid(x - 0.25, 0, z - 0.25, x + 0.25, 5, z + 0.25, null);
        }
        mesh(mergeGeometries(posts), wood, S.x, 0, S.z);
        mesh(mergeGeometries(lamps), lantern, S.x, 0, S.z);
        for (const g of [...posts, ...lamps]) g.dispose();
        // the arch, facing the fountain, with the sign
        const [ax, az] = around(0, R + 0.6);
        this.gate = new THREE.Group();
        root.add(this.gate);
        const archG = new THREE.Group(); archG.position.set(ax, 0, az); archG.rotation.y = FACE; this.gate.add(archG);
        const pillarG = new THREE.CylinderGeometry(0.45, 0.55, 8, 12);
        for (const sx of [-4.2, 4.2]) {
            const p = new THREE.Mesh(pillarG, red); p.position.set(sx, 4, 0); p.castShadow = true; archG.add(p);
            fallback.push(p);
            const w = new THREE.Vector3(sx, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), FACE).add(archG.position);
            c.world.solid(w.x - 0.5, 0, w.z - 0.5, w.x + 0.5, 8, w.z + 0.5, null);
        }
        const beam = new THREE.Mesh(new THREE.BoxGeometry(11, 0.7, 0.9), red); beam.position.y = 8.2; beam.castShadow = true; archG.add(beam);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(12.4, 0.35, 1.3), gold); cap.position.y = 8.75; archG.add(cap);
        fallback.push(beam, cap);
        whenTownModels(() => {
            if (this.activeRoot !== root) return;
            const pedestal = new Set(['base', 'bands', 'pool', 'petals', 'seeds', 'rays']);
            const entrance = townSet('shrine', name => !pedestal.has(name));
            if (!entrance.length) return;
            for (const piece of fallback) piece.visible = false;
            const dais = townSet('shrine', name => pedestal.has(name));
            for (const set of [entrance, dais]) for (const { mat, geo } of set) {
                const surface = townMaterial(mat, resource => c.lib.own(resource), c.M.lamp);
                const piece = mesh(c.lib.own(geo), surface, S.x, 0, S.z);
                piece.rotation.y = FACE;
                if (set === entrance) this.gate.add(piece);
            }
            this.freeze(root);
        });
        const sign = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 1.2), new THREE.MeshBasicMaterial({ map: c.signTex('LUCKY SHRINE', 'Wobble RNG', '#3b2a7a', '#ffe08a'), toneMapped: false }));
        sign.position.set(0, 7.1, 0.5); archG.add(sign);
        const back = sign.clone(); back.rotation.y = Math.PI; back.position.z = -0.5; archG.add(back);
        // the potion stall (left of the arch, seen from outside) and the Aura Index (right)
        this.stall(c, root, ...around(-0.62, R + 3.2));
        this.board(c, root, ...around(0.62, R + 3.2));
        c.addInteractable({ x: S.x, y: 0, z: S.z, r: 8.5, h: 8, text: 'Roll', obj: 'Lucky Shrine', act: () => this.onOpen('roll') });
        // the showcase: three impossible auras on glass statues at the back
        const glass = new THREE.MeshStandardMaterial({ color: '#dff4ff', roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.55, emissive: '#7fb8ff', emissiveIntensity: 0.25 });
        const statue = mergeGeometries([
            new THREE.BoxGeometry(0.56, 0.56, 0.56).translate(0, 1.98, 0),
            new THREE.BoxGeometry(0.84, 0.84, 0.42).translate(0, 1.26, 0),
            ...[-1, 1].flatMap(side => [new THREE.BoxGeometry(0.39, 0.84, 0.4).translate(side * 0.21, 0.42, 0),
                new THREE.BoxGeometry(0.38, 0.82, 0.4).rotateZ(side * 0.12).translate(side * 0.67, 1.26, 0)]),
        ]);
        SHOWCASE.forEach((id, i) => {
            const [x, z] = around(Math.PI + (i - 1) * 0.62, R - 3.6);
            mesh(new THREE.CylinderGeometry(1.1, 1.3, 1.2, 8), stone, x, 1.05, z);
            const st = mesh(statue, glass, x, 1.65, z);
            st.rotation.y = FACE + (i - 1) * 0.62;
            st.castShadow = false;
            c.world.solid(x - 1, 0, z - 1, x + 1, 1.65, z + 1, null);
            c.world.solid(x - 0.54, 1.65, z - 0.54, x + 0.54, 3.91, z + 0.54, null);
            const fx = new AuraFx(id, { detail: 0.35, tagY: 3.4, title: true });
            fx.group.position.set(x, 1.65, z);
            fx.group.scale.setScalar(SHOW_SCALE);
            fx.group.rotation.y = FACE + Math.PI;
            fx.target = 0.38;
            fx.setDetail(1, this.detail >= 1 ? 0 : this.detail >= 0.5 ? 1 : 2);
            this.showRoot.add(fx.group);
            this.show.push(fx);
        });
        root.add(this.showRoot);
        // the weather over the grounds
        const n = WEATHER_N, g = new THREE.BufferGeometry(), seed = new Float32Array(n * 4);
        for (let i = 0; i < seed.length; i++) seed[i] = c.rng();
        g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
        g.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
        g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 15, 0), 45);
        this.weather = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: this.weatherU, vertexShader: WEATHER_VS, fragmentShader: WEATHER_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
        this.weather.position.set(S.x, 0, S.z);
        this.weather.geometry.setDrawRange(0, Math.round(n * this.detail));
        root.add(this.weather);
        // the Crimson Moon hangs over the shrine while it's up
        this.moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: emblemTexture('moon'), color: hdr('#ff4d4d', 2), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false }));
        this.moon.scale.setScalar(26); this.moon.position.set(S.x - 30, 70, S.z - 30); root.add(this.moon);
        this.setBiome('calm');
        this.freeze(root);
    }

    /** nothing here moves but the crystal and the showcase's auras: work the rest's matrices out once, not every frame */
    private freeze(root: THREE.Object3D): void {
        const still = (o: THREE.Object3D): void => {
            if (o === this.crystal || o === this.showRoot) return;
            o.updateMatrix();
            o.matrixAutoUpdate = false;
            for (const k of o.children) still(k);
        };
        still(root);
    }

    private stall(c: TownBuildContext, root: THREE.Object3D, x: number, z: number): void {
        const g = new THREE.Group(); g.position.set(x, 0.25, z); g.rotation.y = FACE; root.add(g);
        const wood = c.cmat('#30245f'), cloth = c.cmat('#237b86');
        const counter = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.5, 1.8), wood); counter.position.y = 0.75; counter.castShadow = true; g.add(counter);
        for (const sx of [-2, 2]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.2, 4, 0.2), wood); p.position.set(sx, 2, -0.7); g.add(p); }
        const roof = new THREE.Mesh(new THREE.BoxGeometry(5, 0.25, 2.6), cloth); roof.position.set(0, 4, -0.2); roof.rotation.x = 0.2; roof.castShadow = true; g.add(roof);
        const cols = ['#69db7c', '#ffd43b', '#4dabf7', '#ff5fa2'];
        const flask = new THREE.LatheGeometry([[0, 0], [0.2, 0], [0.31, 0.16], [0.29, 0.38], [0.13, 0.53], [0.13, 0.66], [0.17, 0.66], [0.17, 0.73], [0, 0.73]].map(([radius, height]) => new THREE.Vector2(radius, height)), 10);
        const gilt = c.cmat('#ffbf58', { metal: 0.48 });
        const rim = new THREE.Mesh(new THREE.BoxGeometry(4.56, 0.12, 1.94), gilt);
        rim.position.y = 1.5; g.add(rim);
        const cork = new THREE.CylinderGeometry(0.14, 0.12, 0.15, 8);
        cols.forEach((col, i) => {
            const bottle = new THREE.Mesh(flask, new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.42, roughness: 0.18 }));
            bottle.position.set(-1.35 + i * 0.9, 1.56, 0.1); g.add(bottle);
            const cap = new THREE.Mesh(cork, gilt); cap.position.y = 0.79; bottle.add(cap);
        });
        const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 0.7), new THREE.MeshBasicMaterial({ map: c.signTex('POTIONS', 'luck · speed', '#5b2bbf', '#ffffff'), toneMapped: false }));
        sign.position.set(0, 3.3, 0.55); g.add(sign);
        const w = new THREE.Vector3(0, 0, 0).add(g.position);
        c.world.solid(w.x - 2, 0, w.z - 2, w.x + 2, 1.5, w.z + 2, null);
        c.addInteractable({ x, y: 0, z, r: 5.5, h: 4.6, text: 'Buy potions', obj: 'Potion Stall', act: () => this.onOpen('potions') });
    }

    private board(c: TownBuildContext, root: THREE.Object3D, x: number, z: number): void {
        const g = new THREE.Group(); g.position.set(x, 0.25, z); g.rotation.y = FACE; root.add(g);
        const wood = c.cmat('#7a4a2a');
        for (const sx of [-1.8, 1.8]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.3, 4.2, 0.3), wood); p.position.set(sx, 2.1, 0); p.castShadow = true; g.add(p); }
        const face = new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.6, 0.25), c.cmat('#2b2160')); face.position.y = 3; face.castShadow = true; g.add(face);
        const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 0.75), new THREE.MeshBasicMaterial({ map: c.signTex('AURA INDEX', 'every aura, and its odds', '#2b2160', '#ffe08a'), toneMapped: false }));
        sign.position.set(0, 3.6, 0.14); g.add(sign);
        for (let i = 0; i < 6; i++) {
            const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: sparkTexture('star'), color: hdr(['#4dabf7', '#b77cff', '#ffc233', '#ff5fa2', '#80ffdb', '#ffffff'][i]!, 1.6), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
            s.scale.setScalar(0.55); s.position.set(-1.5 + i * 0.6, 2.5, 0.2); g.add(s);
        }
        c.world.solid(x - 1, 0, z - 1, x + 1, 4, z + 1, null);
        c.addInteractable({ x, y: 0, z, r: 5, h: 4.6, text: 'Look', obj: 'Aura Index', act: () => this.onOpen('index') });
    }

    /** the shrine asks for a screen: the roll bar, potions or the index */
    onOpen: (what: 'roll' | 'potions' | 'index') => void = () => {};

    /** the weather changed */
    setBiome(b: BiomeId): void {
        this.biome = b;
        const B = BIOMES[b];
        this.col.copy(hdr(B.col, 1.6));
        this.weatherU.uKind.value = KIND[b].k;
        this.weatherU.uTex.value = sparkTexture(KIND[b].tex);
        this.weatherU.uCol.value.copy(b === 'calm' ? hdr('#d4ff5a', 1.8) : hdr(B.col, b === 'shower' ? 1.1 : 1.8));
        this.inlay.color.copy(this.col);
        this.crystalMat.emissive.set(B.col);
        this.crystalMat.color.set(B.col).lerp(new THREE.Color('#ffffff'), 0.42);
        this.crystalGlow.material.color.copy(hdr(B.col, 1.2));
    }

    /**
     * how much to draw, by the quality (1 high, 0.65 medium, 0.35 low): fewer weather sparks, and the showcase's auras
     * with all their layers only on high
     */
    setDetail(k: number): void {
        if (k === this.detail) return;
        this.detail = k;
        this.weather?.geometry.setDrawRange(0, Math.round(WEATHER_N * k));
    }

    /**
     * a showcase aura's layers: all of them on high, fewer on medium and low (setDetail), and fewer as the camera backs
     * off, as AuraLayer does for a wearer; the statues' auras are 0.42 the size, so they count as that much further off
     */
    private showLod(fx: AuraFx, cam: THREE.Vector3): 0 | 1 | 2 {
        const d = cam.distanceTo(fx.group.position) / SHOW_SCALE;
        const e = this.detail * (d < 40 ? 1 : d < 90 ? 0.5 : 0.25);
        return e >= 1 ? 0 : e >= 0.5 ? 1 : 2;
    }

    /** every frame (only does much near the shrine); `view`, the camera's: a showcase aura out of it isn't drawn */
    frame(t: number, dt: number, cam: THREE.Vector3, px: number, player: THREE.Vector3, view?: THREE.Frustum): void {
        const d = Math.hypot(cam.x - SHRINE.x, cam.z - SHRINE.z);
        const depth = (point: THREE.Vector3) => (point.x - SHRINE.x) * Math.sin(FACE) + (point.z - SHRINE.z) * Math.cos(FACE);
        const front = depth(cam), inside = depth(player);
        const crossing = (R + 0.6 - inside) / (front - inside);
        this.gate.visible = true;
        if (inside < R && front > R - 0.6 && crossing > 0 && crossing < 1.2) {
            const across = (player.x - SHRINE.x + (cam.x - player.x) * crossing) * Math.cos(FACE) - (player.z - SHRINE.z + (cam.z - player.z) * crossing) * Math.sin(FACE);
            this.gate.visible = Math.abs(across) > 6.8 || player.y + 3 + (cam.y - player.y - 3) * crossing > 12;
        }
        const near = d < 160;
        this.crystal.rotation.y = t * 0.35;
        this.crystal.position.y = 6.2 + Math.sin(t * 1.2) * 0.25;
        // a camera that swings over the crystal would sit inside its glow (a white sheet over the screen): fade both close up
        const dc = Math.hypot(d, cam.y - this.crystal.position.y);
        const smooth = (a: number, b: number, x: number) => { const k = Math.max(0, Math.min(1, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
        this.crystalGlow.material.opacity = (0.18 + 0.06 * Math.sin(t * 2)) * smooth(5, 10, dc);
        this.crystalMat.opacity = 0.92 * smooth(2.5, 5, dc);
        this.crystal.visible = this.crystalMat.opacity > 0.02;
        this.weather.visible = near;
        this.weatherU.uT.value = t;
        this.weatherU.uPx.value = px;
        this.weatherU.uAlpha.value = Math.max(0, Math.min(1, (160 - d) / 40));
        const moonOn = this.biome === 'crimson' ? 0.9 : 0;
        this.moon.material.opacity += (moonOn - this.moon.material.opacity) * Math.min(1, dt);
        this.moon.visible = this.moon.material.opacity > 0.01;
        this.showRoot.visible = d < 110;
        if (this.showRoot.visible) for (const fx of this.show) { fx.setDetail(1, this.showLod(fx, cam)); fx.setPx(px); fx.update(t, dt, !view || fx.seen(view)); }
    }

    /** is this point in the shrine's grounds? */
    static inGrounds(x: number, z: number): boolean { return Math.hypot(x - SHRINE.x, z - SHRINE.z) < GROUNDS_R; }

    dispose(): void { this.activeRoot = undefined; for (const fx of this.show) fx.dispose(); this.show = []; }
}
