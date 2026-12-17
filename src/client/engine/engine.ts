// The engine: one per page. It owns the renderer, the loop, input, sound and graphics quality, and runs one
// Scene at a time. Nothing here is global: everything hangs off the object createEngine() returns.

import * as THREE from 'three';
import { Bloom } from './bloom';
import { MAX_STEPS, STEP_DT } from './constants';
import { FreeCam } from './freecam';
import { Input, type Off } from './input';
import { FixedStep } from './loop';
import { PerfGovernor, QUALITY, guessDevice, isTouchDevice, pixelRatioFor, readDeviceInfo, type DeviceGuess, type QualitySpec, type QualityTier } from './quality';
import { installInstancedShadowDepth } from './shadowdepth';
import { Sound } from './sound';
import { Thumbnails } from './avatar/thumbnails';
import { settingsStore, updateSettings, type CameraMode, type Settings } from '../state/settings';
import { KEY_ACTIONS, keysFor, type KeyMap } from './keys';
import { setHud, toast } from '../state/hud';

/** one screen of the game: the town, or a minigame's own map */
export interface Scene {
    readonly scene: THREE.Scene;
    readonly camera: THREE.PerspectiveCamera;
    /** made active (build things the first time) */
    enter(engine: Engine): void;
    /** another scene takes over (keep or free what you made; dispose() frees it for good) */
    exit(): void;
    /** one 1/60 s simulation step */
    fixedUpdate(dt: number): void;
    /** once per drawn frame: animation, camera, HUD. alpha = how far between the last two steps to draw */
    update(dt: number, alpha: number): void;
    /** the glow to draw with now: [strength, threshold], or null for none */
    bloom?(): readonly [number, number] | null;
    /** how bright to draw this scene (tone-mapping exposure). Leave it out for 1.0. Read every frame, so it can change (day and night). */
    exposure?(): number;
    /**
     * draw the frame yourself (your own post-processing). Called instead of the engine's render and bloom; draw to
     * the screen (render target null). `width`/`height` are the canvas size in CSS pixels.
     */
    render?(renderer: THREE.WebGLRenderer, width: number, height: number): void;
    /** the graphics quality changed (shadow map size, fog) */
    onQuality?(q: QualityTier, spec: QualitySpec): void;
    /** the "Reset Character" button */
    resetCharacter?(): void;
    /** the camera mode or shift lock setting changed */
    onSettings?(s: Settings): void;
}

export interface EngineCommands {
    resetCharacter(): void;
    setCameraMode(m: CameraMode): void;
    /** change and save settings (sensitivity, volume, day cycle...) */
    applySettings(patch: Partial<Settings>): void;
    /** a quality the player picked, or 'auto' to let the game choose and adapt */
    setQuality(q: QualityTier | 'auto'): void;
}

export interface Engine {
    readonly canvas: HTMLCanvasElement;
    readonly renderer: THREE.WebGLRenderer;
    readonly input: Input;
    readonly sound: Sound;
    readonly thumbnails: Thumbnails;
    /** what the first-run detection found (tier goes in the network hello) */
    readonly device: DeviceGuess;
    readonly quality: QualityTier;
    readonly spec: QualitySpec;
    readonly scene: Scene | null;
    /** simulation time in seconds */
    readonly time: number;
    /** the canvas size in CSS pixels */
    readonly width: number;
    readonly height: number;
    readonly commands: EngineCommands;
    setScene(s: Scene | null): void;
    /** run fn(dt) every frame after the scene updated (previews, debug overlays) */
    onFrame(fn: (dt: number) => void): Off;
    /** run the loop (it starts by itself; stop() halts it) */
    start(): void;
    stop(): void;
    /** frames drawn so far */
    readonly frames: number;
    /** how fast the game runs (admin slow motion / fast forward): 1 = normal, kept between 0.05 and 4 */
    timeScale: number;
    /** the admin free camera: while it's active, every frame is drawn from it */
    readonly freecam: FreeCam;
    dispose(): void;
}

export interface EngineOptions {
    /** where the touch controls go (default: document.body) */
    touchRoot?: HTMLElement;
}

export function createEngine(canvas: HTMLCanvasElement, opts: EngineOptions = {}): Engine {
    const device = guessDevice(readDeviceInfo());
    // first run: pick a quality that suits the device (never over one the player chose)
    {
        const s = settingsStore.getState();
        if (s.qualityMode === 'auto' && !s.qualityAuto) updateSettings({ quality: device.quality, qualityAuto: true });
    }
    const settings = () => settingsStore.getState();
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: QUALITY[settings().quality].antialias, powerPreference: 'high-performance' });
    renderer.shadowMap.type = THREE.PCFShadowMap;
    installInstancedShadowDepth();
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.autoClear = false;
    const bloom = new Bloom(renderer);
    const input = new Input(canvas, { sens: () => settings().sens, leftDrag: () => settings().leftDrag }, opts.touchRoot);
    // the player's own keys (Settings → Keys)
    const applyKeys = (k: KeyMap) => { for (const a of KEY_ACTIONS) input.setBase(a.id, keysFor(k, a.id)); };
    let keysNow = JSON.stringify(settings().keys);
    applyKeys(settings().keys);
    input.touch.sens = () => settings().sens;
    input.touch.onShow = (on) => setHud({ touch: on });
    if (isTouchDevice()) input.touch.show(true);
    const sound = new Sound(settings().volume);
    sound.ambienceVolume = settings().ambienceVolume;
    const thumbnails = new Thumbnails(renderer);
    const loop = new FixedStep(STEP_DT, MAX_STEPS);
    const governor = new PerfGovernor(settings().autoRes ? settings().perfPR : 99);
    const frameFns = new Set<(dt: number) => void>();
    const freecam = new FreeCam(canvas);
    let timeScale = 1;
    let active: Scene | null = null;
    let raf = 0, running = false, last = 0, simTime = 0, frames = 0, fpsN = 0, fpsT = 0, w = 1, h = 1;
    let quality: QualityTier = settings().quality;
    let perfTold = false;
    const gov = { quality: settings().quality, manual: false, autoRes: true, dpr: 1, pr: 1 };

    const applyPixelRatio = () => {
        const pr = pixelRatioFor(quality, window.devicePixelRatio || 1, governor.prMax);
        if (Math.abs(renderer.getPixelRatio() - pr) > 0.001) { renderer.setPixelRatio(pr); renderer.setSize(w, h, false); }
        const full = Math.min(QUALITY[quality].pixelRatio, window.devicePixelRatio || 1);
        setHud({ res: Math.min(1, Math.round(pr / full * 100) / 100) });
    };
    const resize = () => {
        w = Math.max(1, canvas.clientWidth || window.innerWidth);
        h = Math.max(1, canvas.clientHeight || window.innerHeight);
        renderer.setSize(w, h, false);
        applyPixelRatio();
        if (active) { active.camera.aspect = w / h; active.camera.updateProjectionMatrix(); }
    };
    /** a tier's settings, with the shadow map no bigger than this GPU's textures can be */
    const specOf = (q: QualityTier): QualitySpec => {
        const spec = QUALITY[q], max = renderer.capabilities.maxTextureSize || 4096;
        return spec.shadowSize <= max ? spec : { ...spec, shadowSize: max };
    };
    const applyQuality = (q: QualityTier) => {
        const spec = specOf(q), changedShadows = renderer.shadowMap.enabled !== spec.shadows;
        quality = q;
        renderer.shadowMap.enabled = spec.shadows;
        bloom.setSamples(spec.bloomSamples);
        applyPixelRatio();
        if (changedShadows && active) active.scene.traverse((o) => {
            const m = (o as THREE.Mesh).material;
            if (m) for (const x of Array.isArray(m) ? m : [m]) x.needsUpdate = true;
        });
        active?.onQuality?.(q, spec);
    };

    const frame = (now: number) => {
        if (!running) return;
        raf = requestAnimationFrame(frame);
        const raw = now - last;
        const realDt = Math.min(0.1, Math.max(0, raw / 1000));
        const dt = realDt * timeScale;
        last = now;
        input.beginFrame(realDt);
        const n = loop.advance(dt);
        const sc = active;
        if (sc) {
            for (let i = 0; i < n; i++) { sc.fixedUpdate(STEP_DT); simTime += STEP_DT; input.endStep(); }
            sc.update(dt, loop.alpha);
        }
        freecam.update(realDt);
        for (const fn of frameFns) fn(dt);
        // performance: the far plane stops at the fog's end, and the resolution or quality steps down on slow frames
        const s = settings();
        sound.music.update(s.musicVolume);
        gov.quality = quality; gov.manual = s.qualityMode === 'manual'; gov.autoRes = s.autoRes; gov.dpr = window.devicePixelRatio || 1; gov.pr = renderer.getPixelRatio();
        const act = governor.frame(raw, now, gov);
        if (act) {
            if (act.kind === 'quality') updateSettings({ quality: act.quality, perfPR: act.prMax });
            else { updateSettings({ perfPR: act.prMax }); applyPixelRatio(); }
            if (!perfTold) { perfTold = true; toast('Lowered the graphics a little so the game runs smoother · change it in Settings', 4500); }
        }
        if (sc) {
            const fog = sc.scene.fog;
            if (fog && (fog as THREE.Fog).isFog) {
                const f = Math.min(2000, (fog as THREE.Fog).far + 10);
                if (Math.abs(sc.camera.far - f) > 0.5) { sc.camera.far = f; sc.camera.updateProjectionMatrix(); }
            }
            if (sc.exposure) renderer.toneMappingExposure = sc.exposure();
            const fly = freecam.active;
            if (fly) freecam.apply(sc.camera, w / h);
            const bp = !sc.render && QUALITY[quality].bloom && bloom.supported && sc.bloom ? sc.bloom() : null;
            if (sc.render) sc.render(renderer, w, h);
            else if (bp) bloom.render(sc.scene, sc.camera, bp[0], bp[1]);
            else { renderer.setRenderTarget(null); renderer.clear(); renderer.render(sc.scene, sc.camera); }
            if (fly) freecam.restore(sc.camera);
        } else { renderer.setRenderTarget(null); renderer.clear(); }
        input.endFrame();
        frames++; fpsN++; fpsT += dt;
        if (fpsT > 0.5) { setHud({ fps: s.fps ? Math.round(fpsN / fpsT) : 0 }); fpsN = 0; fpsT = 0; }
    };
    const start = () => {
        if (running || document.hidden) return;
        running = true; last = performance.now(); loop.reset();
        raf = requestAnimationFrame(frame);
    };
    const stop = () => { running = false; cancelAnimationFrame(raf); };
    let wanted = true;
    const onVisibility = () => {
        if (document.hidden) { stop(); sound.suspend(true); }
        else { sound.suspend(false); if (wanted) start(); }
    };
    const unlock = () => { sound.unlock(); };
    const onLock = () => setHud({ pointerLocked: document.pointerLockElement === canvas });
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('keydown', unlock, true);
    window.addEventListener('resize', resize);
    document.addEventListener('pointerlockchange', onLock);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(canvas);

    let prev = settings();
    const unsub = settingsStore.subscribe((s) => {
        if (s.quality !== quality) applyQuality(s.quality);
        if (s.volume !== prev.volume) sound.setVolume(s.volume);
        sound.ambienceVolume = s.ambienceVolume;
        if (s.autoRes !== prev.autoRes) { governor.resetRes(); applyPixelRatio(); }
        const k = JSON.stringify(s.keys);
        if (k !== keysNow) { keysNow = k; applyKeys(s.keys); }
        if (s.camMode !== prev.camMode || s.shiftLock !== prev.shiftLock || s.dayCycle !== prev.dayCycle) active?.onSettings?.(s);
        prev = s;
    });

    const commands: EngineCommands = {
        resetCharacter: () => active?.resetCharacter?.(),
        setCameraMode: (m) => updateSettings({ camMode: m }),
        applySettings: (p) => updateSettings(p),
        setQuality: (q) => {
            governor.resetRes();
            if (q === 'auto') updateSettings({ qualityMode: 'auto', quality: device.quality, qualityAuto: true, perfPR: 99 });
            else updateSettings({ qualityMode: 'manual', quality: q, perfPR: 99 });
            applyPixelRatio();
        },
    };

    const engine: Engine = {
        canvas, renderer, input, sound, thumbnails, device, commands,
        get quality() { return quality; },
        get spec() { return QUALITY[quality]; },
        get scene() { return active; },
        get time() { return simTime; },
        get width() { return w; },
        get height() { return h; },
        get frames() { return frames; },
        get timeScale() { return timeScale; },
        set timeScale(v: number) { timeScale = Number.isFinite(v) ? Math.max(0.05, Math.min(4, v)) : 1; },
        freecam,
        setScene(s) {
            if (s === active) return;
            active?.exit();
            input.clear();
            active = s;
            // every scene starts at normal brightness: the last scene's exposure doesn't leak into this one
            renderer.toneMappingExposure = 1.0;
            if (s) {
                s.enter(engine);
                s.camera.aspect = w / h; s.camera.updateProjectionMatrix();
                s.onQuality?.(quality, specOf(quality));
            }
            loop.reset();
        },
        onFrame(fn) { frameFns.add(fn); return () => { frameFns.delete(fn); }; },
        start() { wanted = true; start(); },
        stop() { wanted = false; stop(); },
        dispose() {
            stop(); wanted = false;
            active?.exit(); active = null;
            unsub(); ro?.disconnect();
            document.removeEventListener('visibilitychange', onVisibility);
            window.removeEventListener('pointerdown', unlock, true);
            window.removeEventListener('keydown', unlock, true);
            window.removeEventListener('resize', resize);
            document.removeEventListener('pointerlockchange', onLock);
            freecam.dispose(); input.dispose(); sound.dispose(); thumbnails.dispose(); bloom.dispose();
            renderer.dispose();
        },
    };
    resize();
    applyQuality(quality);
    setHud({ touch: input.touch.visible, pointerLocked: false });
    start();
    return engine;
}
