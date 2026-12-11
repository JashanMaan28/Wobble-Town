// Pictures of avatars for the UI: headshots and item pictures (data URLs), drawn with the game's own renderer
// into an offscreen target (no extra WebGL context), and a live, rotating preview drawn into any canvas
// (the avatar editor, "inspect someone"), which gets its own small renderer while it's open.

import * as THREE from 'three';
import { animateAvatar, type AnimState } from './animate';
import { buildAvatar, disposeAvatar } from './build';
import { AVATAR_ITEMS, DEFAULT_AVATAR, avatarKey, type AvatarConfig } from './items';
import { modelsLoaded } from './models';

export type ThumbMode = 'head' | 'bust' | 'body' | 'back';

const SRGB = (() => {   // linear byte -> sRGB byte
    const t = new Uint8Array(256);
    for (let i = 0; i < 256; i++) { const c = i / 255; t[i] = Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055)); }
    return t;
})();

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
    private buf: Uint8Array | null = null;
    private tmp = new THREE.Color();

    constructor(private renderer: THREE.WebGLRenderer) {
        this.scene.add(new THREE.HemisphereLight('#ffffff', '#667788', 1.1));
        const l = new THREE.DirectionalLight('#ffffff', 1.6); l.position.set(3, 5, 6); this.scene.add(l);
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
        aimCamera(this.cam, mode);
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
            this.rt = new THREE.WebGLRenderTarget(S, S, { depthBuffer: true });
            this.buf = new Uint8Array(S * S * 4);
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
        // flip, encode to sRGB, scale down
        const big = document.createElement('canvas'); big.width = big.height = S;
        const g = big.getContext('2d')!, img = g.createImageData(S, S), src = this.buf!, dst = img.data;
        for (let y = 0; y < S; y++) {
            const so = (S - 1 - y) * S * 4, d0 = y * S * 4;
            for (let x = 0; x < S * 4; x += 4) {
                const a = src[so + x + 3]!;
                dst[d0 + x] = SRGB[src[so + x]!]!; dst[d0 + x + 1] = SRGB[src[so + x + 1]!]!; dst[d0 + x + 2] = SRGB[src[so + x + 2]!]!; dst[d0 + x + 3] = a;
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
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.shadowMap.enabled = true;
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight('#ffffff', '#555566', 1.0));
    const pl = new THREE.DirectionalLight('#ffffff', 2.2); pl.position.set(4, 10, 8); pl.castShadow = true; scene.add(pl);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(4, 40), new THREE.MeshStandardMaterial({ color: '#2b2e33', roughness: 0.9 }));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
    const cam = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
    let av = buildAvatar(cfg); scene.add(av.root);
    let rot = -0.4, drag = false, lx = 0, t = 0, em: AnimState | null = null;
    const down = (e: PointerEvent) => { drag = true; lx = e.clientX; canvas.setPointerCapture(e.pointerId); };
    const move = (e: PointerEvent) => { if (!drag) return; rot += (e.clientX - lx) * 0.012; lx = e.clientX; };
    const up = () => { drag = false; };
    canvas.addEventListener('pointerdown', down); canvas.addEventListener('pointermove', move); canvas.addEventListener('pointerup', up);
    return {
        set(c) { disposeAvatar(av); av = buildAvatar(c); scene.add(av.root); },
        emote(e) { em = e; },
        tick(dt) {
            const w = canvas.clientWidth, h = canvas.clientHeight;
            if (!w || !h) return;
            const pr = Math.min(2, devicePixelRatio || 1);
            if (canvas.width !== Math.round(w * pr) || canvas.height !== Math.round(h * pr)) { r.setPixelRatio(pr); r.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
            t += dt;
            if (!drag) rot += dt * 0.3;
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
