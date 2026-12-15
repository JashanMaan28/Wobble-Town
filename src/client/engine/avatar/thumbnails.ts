// Pictures of avatars for the UI: headshots and item pictures (data URLs), drawn with the game's own renderer
// into an offscreen target (no extra WebGL context), and a live, rotating preview drawn into any canvas
// (the avatar editor, "inspect someone"), which gets its own small renderer while it's open.

import * as THREE from 'three';
import { animateAvatar, type AnimState } from './animate';
import { buildAvatar, disposeAvatar } from './build';
import { AVATAR_ITEMS, DEFAULT_AVATAR, avatarKey, type AvatarConfig } from './items';
import { modelsLoaded } from './models';

export type ThumbMode = 'head' | 'bust' | 'body' | 'back';

/**
 * The portrait lights, shared by the pictures and the live preview: a warm key from the front and above, a cool soft
 * fill from the other side so the shadow side of a face keeps its colour (dark skin tones go muddy under a single
 * light), and a rim from behind that outlines the head and shoulders against any background.
 */
export function addPortraitLights(scene: THREE.Scene, shadows = false): THREE.DirectionalLight {
    scene.add(new THREE.HemisphereLight('#fff6ec', '#8d8a86', 1.05));
    const key = new THREE.DirectionalLight('#fff0de', 2.0); key.position.set(5, 9, 10); scene.add(key);
    const fill = new THREE.DirectionalLight('#dde8ff', 0.75); fill.position.set(-8, 3, 6); scene.add(fill);
    const rim = new THREE.DirectionalLight('#fff4e6', 1.5); rim.position.set(-3, 8, -10); scene.add(rim);
    if (shadows) {
        key.castShadow = true;
        const c = key.shadow.camera; c.left = -7; c.right = 7; c.top = 7; c.bottom = -7; c.near = 1; c.far = 40;
        key.shadow.mapSize.set(1024, 1024); key.shadow.radius = 4; key.shadow.bias = -0.0005;
    }
    return key;
}

/** three.js's ACES filmic curve (what the game's screen uses), so a picture matches how the avatar looks in the world */
export function acesFilmic(r: number, g: number, b: number, exposure: number, out: number[]): number[] {
    const k = exposure / 0.6;
    r *= k; g *= k; b *= k;
    const ir = 0.59719 * r + 0.35458 * g + 0.04823 * b, ig = 0.076 * r + 0.90834 * g + 0.01566 * b, ib = 0.0284 * r + 0.13383 * g + 0.83777 * b;
    const fit = (v: number) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081);
    const fr = fit(ir), fg = fit(ig), fb = fit(ib);
    out[0] = Math.min(1, Math.max(0, 1.60475 * fr - 0.53108 * fg - 0.07367 * fb));
    out[1] = Math.min(1, Math.max(0, -0.10208 * fr + 1.10813 * fg - 0.00605 * fb));
    out[2] = Math.min(1, Math.max(0, -0.00327 * fr - 0.07276 * fg + 1.07602 * fb));
    return out;
}

/** linear 0..1 -> sRGB byte */
export const srgbByte = (c: number): number => Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055));

/** how bright the pictures are drawn (through acesFilmic) */
const THUMB_EXPOSURE = 1.18;

function aimCamera(cam: THREE.PerspectiveCamera, mode: ThumbMode): void {
    if (mode === 'head') { cam.position.set(0, 4.95, 4.8); cam.lookAt(0, 4.7, 0); }
    else if (mode === 'bust') { cam.position.set(0.75, 4.7, 6.4); cam.lookAt(0.65, 4.15, 0); }
    else if (mode === 'back') { cam.position.set(0, 3.6, 13); cam.lookAt(0, 3, 0); }
    else { cam.position.set(0, 3.2, 15); cam.lookAt(0, 2.9, 0); }
}

export class Thumbnails {
    private scene = new THREE.Scene();
    private cam = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    private cache = new Map<string, string>();
    private rt: THREE.WebGLRenderTarget | null = null;
    private buf: Float32Array | Uint8Array | null = null;
    private tmp = new THREE.Color();
    /**
     * Draw into a float target: in an 8-bit linear one the dark end has only a handful of steps, so deep skin tones
     * came out banded and grey. Without float targets (old devices) it falls back to 8 bits.
     */
    private float: boolean;

    constructor(private renderer: THREE.WebGLRenderer) {
        addPortraitLights(this.scene);
        this.float = !!renderer.extensions?.has?.('EXT_color_buffer_float');
    }

    /** a picture of an avatar as a PNG data URL: 'head' (a headshot), 'bust' (head and shoulders), 'body' (full length) or 'back' */
    avatar(cfg: AvatarConfig, mode: ThumbMode = 'head', size = 160): string {
        const key = mode + size + (modelsLoaded() ? 'm' : '') + avatarKey(cfg);   // pictures from before the Blender models arrived aren't reused
        const hit = this.cache.get(key);
        if (hit) return hit;
        const url = this.draw(cfg, mode, size).toDataURL();
        this.cache.set(key, url);
        if (this.cache.size > 400) this.cache.delete(this.cache.keys().next().value!);
        return url;
    }

    /**
     * A picture of one item for the editor: `base` wearing it (default: the default avatar). hair, hat and face items
     * are headshots; neck items and pets head and shoulders; shirt and pants full length; back from behind.
     */
    item(category: keyof typeof AVATAR_ITEMS, id: string, base: AvatarConfig = DEFAULT_AVATAR, size = 96): string {
        const c: AvatarConfig = JSON.parse(JSON.stringify(base));
        const r = c as unknown as Record<string, unknown>;
        if (category === 'shirt') c.shirt.style = id as AvatarConfig['shirt']['style'];
        else if (category === 'pants') c.pants.style = id as AvatarConfig['pants']['style'];
        else r[category] = id;
        const mode: ThumbMode = category === 'back' ? 'back' : category === 'shirt' || category === 'pants' || category === 'pkg' ? 'body' : category === 'neck' || category === 'shoulder' ? 'bust' : 'head';
        return this.avatar(c, mode, size);
    }

    /** draw an avatar picture into a new 2D canvas */
    draw(cfg: AvatarConfig, mode: ThumbMode = 'head', size = 160): HTMLCanvasElement {
        const av = buildAvatar(cfg);
        av.root.rotation.y = mode === 'back' ? Math.PI * 0.85 : -0.35;
        // relaxed rather than at attention: the arms a little off the sides (so a shirt's sides and a back item read),
        // the head turned a touch toward the camera and tipped, like a portrait
        av.armL.rotation.z = 0.09; av.armR.rotation.z = -0.09; av.armL.rotation.x = 0.04; av.armR.rotation.x = -0.04;
        if (mode !== 'back') { av.headPivot.rotation.y = 0.12; av.headPivot.rotation.z = -0.04; }
        aimCamera(this.cam, mode);
        if (mode === 'head' && cfg.hat.startsWith('rng_')) {
            this.cam.position.set(0, 5.4, 6.6);
            this.cam.lookAt(0, 5.2, 0);
        } else if (mode === 'back' && (cfg.back === 'rng_wings' || cfg.back === 'rng_cardwings')) {
            this.cam.position.z = 18;
            this.cam.lookAt(0, 3.4, 0);
        }
        this.cam.fov = 30; this.cam.updateProjectionMatrix();
        try { return this.shoot(av.root, size); } finally { disposeAvatar(av); }
    }

    /**
     * A picture of any object (a game's model) into a new 2D canvas, seen from `eye` looking at `at`, with a field
     * of view of `fov` degrees. The object is only borrowed: it's put back where it was, and the caller frees it.
     */
    object(obj: THREE.Object3D, eye: THREE.Vector3, at: THREE.Vector3, size = 160, fov = 30): HTMLCanvasElement {
        this.cam.position.copy(eye); this.cam.lookAt(at);
        this.cam.fov = fov; this.cam.updateProjectionMatrix();
        const parent = obj.parent;
        try { return this.shoot(obj, size); } finally { if (parent) parent.add(obj); }
    }

    /** render `obj` alone with the camera as aimed; drawn at twice the size and scaled down: smooth edges without MSAA */
    private shoot(obj: THREE.Object3D, size: number): HTMLCanvasElement {
        const r = this.renderer, S = size * 2;
        if (!this.rt || this.rt.width !== S) {
            this.rt?.dispose();
            this.rt = new THREE.WebGLRenderTarget(S, S, { depthBuffer: true, type: this.float ? THREE.FloatType : THREE.UnsignedByteType });
            this.buf = this.float ? new Float32Array(S * S * 4) : new Uint8Array(S * S * 4);
        }
        this.scene.add(obj);
        const prevRT = r.getRenderTarget(), prevAlpha = r.getClearAlpha();
        r.getClearColor(this.tmp);
        try {
            r.setRenderTarget(this.rt);
            r.setClearColor(0x000000, 0);
            r.clear();
            r.render(this.scene, this.cam);
            r.readRenderTargetPixels(this.rt, 0, 0, S, S, this.buf!);
        } finally {
            r.setRenderTarget(prevRT);
            r.setClearColor(this.tmp, prevAlpha);
            this.scene.remove(obj);
        }
        // flip, tone map and encode to sRGB as the screen would, scale down
        const big = document.createElement('canvas'); big.width = big.height = S;
        const g = big.getContext('2d')!, img = g.createImageData(S, S), src = this.buf!, dst = img.data;
        const sc = this.float ? 1 : 1 / 255, c = [0, 0, 0];
        for (let y = 0; y < S; y++) {
            const so = (S - 1 - y) * S * 4, d0 = y * S * 4;
            for (let x = 0; x < S * 4; x += 4) {
                const a = src[so + x + 3]!;
                if (!a) { dst[d0 + x + 3] = 0; continue; }
                acesFilmic(src[so + x]! * sc, src[so + x + 1]! * sc, src[so + x + 2]! * sc, THUMB_EXPOSURE, c);
                dst[d0 + x] = srgbByte(c[0]!); dst[d0 + x + 1] = srgbByte(c[1]!); dst[d0 + x + 2] = srgbByte(c[2]!);
                dst[d0 + x + 3] = Math.round(Math.min(1, a * sc) * 255);
            }
        }
        g.putImageData(img, 0, 0);
        const out = document.createElement('canvas'); out.width = out.height = size;
        const og = out.getContext('2d')!;
        og.imageSmoothingQuality = 'high';
        og.drawImage(big, 0, 0, size, size);
        return out;
    }

    dispose(): void { this.rt?.dispose(); this.rt = null; this.cache.clear(); }
}

export interface AvatarPreview {
    /** show a different look */
    set(cfg: AvatarConfig): void;
    /** play an emote (or null for idle) */
    emote(e: AnimState | null): void;
    /** draw one frame (the engine calls this every frame while the preview is open) */
    tick(dt: number): void;
    dispose(): void;
}

/** a big rotating avatar in `canvas` (drag to spin). Call tick(dt) every frame, or pass it to engine.onFrame. */
export function createAvatarPreview(canvas: HTMLCanvasElement, cfg: AvatarConfig): AvatarPreview {
    const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
    const scene = new THREE.Scene();
    addPortraitLights(scene, true);
    // the floor only catches the avatar's shadow, so it stands on whatever is behind the canvas (the town on the
    // title screen, the Locker's panel) instead of on a dark disc
    const floor = new THREE.Mesh(new THREE.CircleGeometry(4, 40), new THREE.ShadowMaterial({ color: '#1c2a33', opacity: 0.32 }));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
    const cam = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
    let av = buildAvatar(cfg); scene.add(av.root);
    let rot = -0.4, drag = false, lx = 0, t = 0, em: AnimState | null = null;
    /** the turn it shows while playing an emote: three-quarters on to the camera */
    const FACE = -0.22;
    const down = (e: PointerEvent) => { drag = true; lx = e.clientX; canvas.setPointerCapture(e.pointerId); };
    const move = (e: PointerEvent) => { if (!drag) return; rot += (e.clientX - lx) * 0.012; lx = e.clientX; };
    const up = () => { drag = false; };
    canvas.addEventListener('pointerdown', down); canvas.addEventListener('pointermove', move); canvas.addEventListener('pointerup', up);
    return {
        set(c) { disposeAvatar(av); av = buildAvatar(c); av.root.rotation.y = rot; scene.add(av.root); },
        emote(e) { em = e; },
        tick(dt) {
            const w = canvas.clientWidth, h = canvas.clientHeight;
            if (!w || !h) return;
            const pr = Math.min(2, devicePixelRatio || 1);
            if (canvas.width !== Math.round(w * pr) || canvas.height !== Math.round(h * pr)) { r.setPixelRatio(pr); r.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
            t += dt;
            // spin slowly; for an emote (the hello wave) turn round to the camera first, the short way
            if (!drag && em) { const to = FACE + Math.round((rot - FACE) / (Math.PI * 2)) * Math.PI * 2; rot += (to - rot) * (1 - Math.exp(-dt * 7)); }
            else if (!drag) rot += dt * 0.3;
            av.root.rotation.y = rot;
            animateAvatar(av, em ?? 'idle', dt, 0, 0, t);
            cam.position.set(0, 4.2, 17); cam.lookAt(0, 3.1, 0);
            r.render(scene, cam);
        },
        dispose() {
            canvas.removeEventListener('pointerdown', down); canvas.removeEventListener('pointermove', move); canvas.removeEventListener('pointerup', up);
            disposeAvatar(av);
            floor.geometry.dispose(); (floor.material as THREE.Material).dispose();
            r.dispose(); r.forceContextLoss();
        },
    };
}
