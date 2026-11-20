// CAG's models (public/chess/**, copied from the Godot project's assets/), loaded once and cloned per use, plus the
// bits of Godot's renderer the models were tuned under: colour space, light energy, the spot light's cone falloff.

import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

export const ASSET_ROOT = `${import.meta.env.BASE_URL}chess/`;

/** A colour as Godot wrote it (sRGB components, may be HDR > 1), converted to three's linear working space. */
export function srgb(r: number, g: number, b: number): THREE.Color {
    return new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
}

/** Godot light energy → three intensity: Godot multiplies light energy by π (so 1 lights an albedo fully); three doesn't. */
export const energy = (godot: number): number => godot * Math.PI;

// Godot's spot cone: 1 - ((1 - cos θ) / (1 - cos edge)) ^ attenuation (CAG's stage lights use attenuation 1.6).
// three's is a smoothstep. Swapped in per material (godotify), so other games' spot lights keep three's curve.
const SPOT_GODOT = /* glsl */ `
float getSpotAttenuation( const in float coneCosine, const in float penumbraCosine, const in float angleCosine ) {
    float scos = max( angleCosine, coneCosine );
    float rim = max( 0.0001, ( 1.0 - scos ) / ( 1.0 - coneCosine ) );
    return max( 0.0, 1.0 - pow( rim, 1.6 ) );
}`;

let litChunk: string | null = null;
function godotLightsChunk(): string {
    if (litChunk) return litChunk;
    const chunk = THREE.ShaderChunk.lights_pars_begin;
    const start = chunk.indexOf('float getSpotAttenuation');
    const end = start < 0 ? -1 : chunk.indexOf('}', start) + 1;
    litChunk = start < 0 ? chunk : chunk.slice(0, start) + SPOT_GODOT + chunk.slice(end);
    return litChunk;
}

// Godot's default diffuse is Burley (Disney), not Lambert, and it doesn't take the specular's Fresnel out of the
// diffuse: low, warm key light reads brighter and warmer on rough ground than three's Lambert * (1 - F).
const BURLEY = /* glsl */ `
	float burleyNL = saturate( dot( geometryNormal, directLight.direction ) );
	float burleyNV = saturate( dot( geometryNormal, geometryViewDir ) );
	float burleyLH = saturate( dot( directLight.direction, normalize( directLight.direction + geometryViewDir ) ) );
	float burleyFd90 = 2.0 * burleyLH * burleyLH * material.roughness - 0.5;
	float burley = ( 1.0 + burleyFd90 * pow( 1.0 - burleyNV, 5.0 ) ) * ( 1.0 + burleyFd90 * pow( 1.0 - burleyNL, 5.0 ) );
	vec3 diffuseBRDF = BRDF_Lambert( material.diffuseContribution ) * burley;`;
let physChunk: string | null = null;
function godotPhysicalChunk(): string {
    if (physChunk) return physChunk;
    const lambert = '\t\tvec3 diffuseBRDF = BRDF_Lambert( material.diffuseContribution );';
    const add = 'reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );';
    let c = THREE.ShaderChunk.lights_physical_pars_fragment;
    if (c.includes(lambert) && c.includes(add)) c = c.replace(lambert, BURLEY).replace(add, 'reflectedLight.directDiffuse += irradiance * diffuseBRDF;');
    physChunk = c;
    return c;
}

/** Lit materials in this game light like Godot's (spot cone falloff, Burley diffuse). Safe to call twice. */
export function godotify<M extends THREE.Material>(m: M): M {
    if (m.userData.godot) return m;
    m.userData.godot = true;
    const prev = m.onBeforeCompile.bind(m);
    m.onBeforeCompile = (shader, renderer) => {
        prev(shader, renderer);
        shader.fragmentShader = shader.fragmentShader.replace('#include <lights_pars_begin>', godotLightsChunk())
            .replace('#include <lights_physical_pars_fragment>', godotPhysicalChunk());
    };
    const key = m.customProgramCacheKey.bind(m);
    m.customProgramCacheKey = () => key() + '|godot';
    return m;
}

/** a Godot SpotLight3D: range cutoff with Godot's distance falloff, cone falloff from godotify */
export function godotSpot(color: THREE.Color, godotEnergy: number, range: number, angleDeg: number): THREE.SpotLight {
    return new THREE.SpotLight(color, energy(godotEnergy), range, THREE.MathUtils.degToRad(angleDeg), 0, 1);
}

/** a Godot OmniLight3D (attenuation = Godot's omni_attenuation; three's decay is the same curve) */
export function godotOmni(color: THREE.Color, godotEnergy: number, range: number, attenuation = 1): THREE.PointLight {
    return new THREE.PointLight(color, energy(godotEnergy), range, attenuation);
}

const loader = new GLTFLoader();
const cache = new Map<string, Promise<GLTF>>();

/** load a model once (path relative to public/chess, e.g. 'pieces/pawn/pawn.glb'); null if it doesn't exist */
export function loadModel(path: string): Promise<GLTF | null> {
    let p = cache.get(path);
    if (!p) {
        p = loader.loadAsync(ASSET_ROOT + path).then((g) => { prepare(g); return g; });
        cache.set(path, p);
    }
    return p.catch(() => null);
}

const textures = new Map<string, Promise<THREE.Texture>>();
/** a texture (sRGB, nearest + mipmaps like Godot's NearestWithMipmaps), repeat-wrapped */
export function loadTexture(path: string): Promise<THREE.Texture> {
    let p = textures.get(path);
    if (!p) {
        p = new THREE.TextureLoader().loadAsync(ASSET_ROOT + path).then((t) => {
            t.colorSpace = THREE.SRGBColorSpace;
            t.magFilter = THREE.NearestFilter;
            t.minFilter = THREE.NearestMipmapLinearFilter;
            t.wrapS = t.wrapT = THREE.RepeatWrapping;
            t.anisotropy = 4;
            return t;
        });
        textures.set(path, p);
    }
    return p;
}

/** every object remembers which glTF node it belongs to (a multi-material mesh is a group of meshes in three) */
function prepare(g: GLTF): void {
    const assoc = g.parser.associations;
    g.scene.traverse((o) => {
        const a = assoc.get(o as THREE.Object3D) as { nodes?: number } | undefined;
        o.userData.node = a && a.nodes !== undefined ? o.name : (o.parent?.userData.node as string | undefined) ?? o.name;
        const m = o as THREE.Mesh;
        if (m.isMesh) {
            m.castShadow = true;
            m.receiveShadow = true;
            m.geometry.userData.cached = true; // shared by every copy: a match's teardown leaves it alone
            for (const x of Array.isArray(m.material) ? m.material : [m.material]) godotify(x);
        }
    });
}

/** A copy of a loaded model (materials shared with the cached original unless the caller swaps them). */
export function cloneModel(g: GLTF): THREE.Object3D {
    return SkeletonUtils.clone(g.scene);
}

/** first descendant whose glTF node name ends with `suffix` (Godot's FindChildren("*suffix")) */
export function findNode(root: THREE.Object3D, suffix: string): THREE.Object3D | null {
    let found: THREE.Object3D | null = null;
    root.traverse((o) => {
        if (!found && o !== root && o.name.endsWith(suffix) && (o.userData.node === o.name)) found = o;
    });
    return found;
}

/** each mesh with the name of its material: Godot's surfaces */
export function surfaces(root: THREE.Object3D): { mesh: THREE.Mesh; name: string }[] {
    const out: { mesh: THREE.Mesh; name: string }[] = [];
    root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh && !Array.isArray(m.material)) out.push({ mesh: m, name: m.material.name });
    });
    return out;
}

// ---------- animation: Godot's AnimationPlayer, enough of it ----------

export class AnimPlayer {
    readonly mixer: THREE.AnimationMixer;
    private clips = new Map<string, THREE.AnimationClip>();
    private actions = new Map<string, THREE.AnimationAction>();
    private loops = new Set<string>();
    private queued: string | null = null;
    current: string | null = null;
    paused = false;

    constructor(root: THREE.Object3D, clips: THREE.AnimationClip[]) {
        this.mixer = new THREE.AnimationMixer(root);
        for (const c of clips) this.clips.set(c.name, c);
        this.mixer.addEventListener('finished', (e) => {
            const done = (e as unknown as { action: THREE.AnimationAction }).action;
            if (this.current && this.actions.get(this.current) === done && this.queued) {
                const next = this.queued;
                this.queued = null;
                this.play(next);
            }
        });
    }

    has(name: string): boolean { return this.clips.has(name); }
    names(): string[] { return [...this.clips.keys()]; }
    length(name: string): number { return this.clips.get(name)?.duration ?? 0; }
    setLoop(name: string, on = true): void { if (on) this.loops.add(name); else this.loops.delete(name); }

    private action(name: string): THREE.AnimationAction | null {
        let a = this.actions.get(name);
        if (!a) {
            const c = this.clips.get(name);
            if (!c) return null;
            a = this.mixer.clipAction(c);
            this.actions.set(name, a);
        }
        a.setLoop(this.loops.has(name) ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
        a.clampWhenFinished = true;
        return a;
    }

    /** play `name` from its start (a running one keeps going), cross-fading over `blend` seconds */
    play(name: string, blend = 0): void {
        const a = this.action(name);
        if (!a) return;
        this.paused = false;
        const prev = this.current ? this.actions.get(this.current) : undefined;
        if (prev === a && a.isRunning()) return;
        a.reset();
        a.enabled = true;
        a.setEffectiveWeight(1);
        a.play();
        if (prev && prev !== a) {
            if (blend > 0) prev.crossFadeTo(a, blend, false);
            else prev.stop();
        }
        this.current = name;
        this.queued = null;
    }

    queue(name: string): void { this.queued = name; }

    seek(seconds: number): void {
        const a = this.current ? this.actions.get(this.current) : undefined;
        if (a) { a.time = seconds; this.mixer.update(0); }
    }

    pause(): void { this.paused = true; }
    resume(): void { this.paused = false; }
    isPlaying(): boolean { return !this.paused && this.current !== null; }

    update(dt: number): void { if (!this.paused) this.mixer.update(dt); }
}

/** Every animated model in a scene; the scene calls update(dt) once a frame. */
export class Animations {
    private players = new Set<AnimPlayer>();
    add(p: AnimPlayer): AnimPlayer { this.players.add(p); return p; }
    remove(p: AnimPlayer | undefined): void { if (p) { p.mixer.stopAllAction(); this.players.delete(p); } }
    update(dt: number): void { for (const p of this.players) p.update(dt); }
    clear(): void { for (const p of this.players) p.mixer.stopAllAction(); this.players.clear(); }
}

/** the model's player, if it has animations (made once per instance and kept on userData.anim) */
export function playerOf(root: THREE.Object3D): AnimPlayer | null {
    let o: THREE.Object3D | null = root;
    // the player lives on the model root, which may be a child of a wrapper (pieces turn a wrapper node)
    const found: AnimPlayer[] = [];
    o?.traverse((x) => { if (x.userData.anim) found.push(x.userData.anim as AnimPlayer); });
    o = null;
    return found[0] ?? null;
}

/** Placeholders.PlayIdle: loop the model's `idle`, starting at a fraction of the loop so copies don't move in step. */
export function playIdle(model: THREE.Object3D, anims: Animations, startFraction = 0): void {
    const p = playerOf(model);
    if (!p || !p.has('idle')) return;
    p.setLoop('idle');
    p.play('idle');
    if (startFraction > 0) p.seek(p.length('idle') * startFraction);
    void anims;
}

/** a clone of a loaded model with its AnimationPlayer (registered with `anims`) */
export function instance(g: GLTF, anims: Animations): THREE.Object3D {
    const model = cloneModel(g);
    if (g.animations.length) model.userData.anim = anims.add(new AnimPlayer(model, g.animations));
    return model;
}

/** free a model's animation player (its geometry and materials stay cached for the next match) */
export function releaseModel(root: THREE.Object3D, anims: Animations): void {
    root.traverse((o) => { if (o.userData.anim) anims.remove(o.userData.anim as AnimPlayer); });
}
