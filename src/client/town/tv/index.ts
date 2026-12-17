// Wobble TV: a big TV at the Jelly Bar at the back of the Bluff Café showing CPU vs CPU matches, as the old game had
// it. CH 1 is a real Wobbly Soccer match playing itself, CH 2 is a little broadcast studio (Wobble Kart racers on a
// circuit; the Wobble Brawl studio is off the air while Brawl is shelved), CH 3 is the live board of matches people
// are playing. E at the TV watches it up close (A / D change the channel there); on the sofa E changes the channel and F
// (or the TV button on touch) watches up close. The channel you watched last is remembered.
//
// This file is in the main bundle and stays small: the furniture (built with the town), the gate that decides
// whether anyone can see the screen, the prompts and the channel memory. Everything that draws (./runtime) is
// fetched the first time you come near, and each channel is its own chunk after that. Nothing runs unless you're
// near the TV and it's on screen; after a while away everything is freed. Nothing here goes over the network.

import * as THREE from 'three';
import type { TouchButton } from '../../engine/touch';
import { gameStore } from '../../state/game';
import { toast } from '../../state/hud';
import type { Seat, TownBuildContext } from '../build';
import type { Prompt, TownScene } from '../town';
import { CHANNELS, Idle, SOFA_SEATS, SOFA_Z, TV, loadChannel, saveChannel, stepChannel, watched, type GateInput } from './logic';
import type { TvRuntime } from './runtime';
import { svgIcon } from '../../icons/svg';
import tvIcon from '@phosphor-icons/core/fill/television-simple-fill.svg?raw';
import { keyLabel } from '../../engine/keys';

const store = (): Storage | null => { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } };

/** what the browser tests (and the cost numbers) read */
export interface TvStats {
    /** the screen is being watched this frame */
    on: boolean;
    /** simulation steps (soccer: 60 a second; studios: their own small steps), pictures drawn, graphics drawn */
    steps: number; draws: number; overlays: number;
    /** milliseconds spent on the TV (all frames) and frames it ran */
    ms: number; frames: number;
    /** the channels whose code has been loaded, and the channel set up right now ('' = none) */
    loaded: string[]; live: string;
}

export class WobbleTv {
    /** the channel on (0..3) */
    ch = loadChannel(store());
    readonly stats: TvStats = { on: false, steps: 0, draws: 0, overlays: 0, ms: 0, frames: 0, loaded: [], live: '' };
    /** the three places on the sofa */
    readonly sofa: Seat[] = [];
    /** the drawing side, once fetched */
    rt: TvRuntime | null = null;
    private loading: Promise<TvRuntime> | null = null;
    private idle = new Idle();
    private gate: GateInput = { busy: false, dx: 0, dz: 0, y: 0, camZ: 0, inView: false };
    private frustum = new THREE.Frustum();
    private m4 = new THREE.Matrix4();
    private box = new THREE.Box3(new THREE.Vector3(TV.x - TV.w / 2, TV.y - TV.h / 2, TV.z - 0.1), new THREE.Vector3(TV.x + TV.w / 2, TV.y + TV.h / 2, TV.z + 0.1));
    private seatP: Prompt;
    private seated: Seat | null = null;
    private upBtn: TouchButton | null = null;
    private offUp: (() => void) | null = null;

    constructor(readonly town: TownScene) {
        this.seatP = { text: 'Next channel', obj: '', act: () => this.next(1), x: TV.x, y: TV.y + TV.h / 2 + 1, z: TV.z };
        this.nameSeatPrompt();
    }

    // ---------- the furniture (a town builder) ----------
    buildTown(c: TownBuildContext): void {
        const W = c.world, cx = TV.x, z = TV.z, dark = c.cmat('#16181d'), wood = c.cmat('#6b4426'), cush = c.cmat('#ff5f7e');
        // stand and bezel
        W.solid(cx - 4.2, 0.5, z - 1.4, cx + 4.2, 3.2, z + 0.6, wood);
        W.deco(cx - 0.5, 3.2, z - 0.9, cx + 0.5, TV.y - TV.h / 2, z - 0.5, dark);
        W.deco(cx - TV.w / 2 - 0.45, TV.y - TV.h / 2 - 0.45, z - 0.55, cx + TV.w / 2 + 0.45, TV.y + TV.h / 2 + 0.45, z - 0.04, dark);
        W.deco(cx - 1.2, TV.y - TV.h / 2 - 0.42, z - 0.02, cx + 1.2, TV.y - TV.h / 2 - 0.12, z + 0.02, c.cmat('#3a3d45'));
        // a sofa facing it
        const sz = SOFA_Z;
        W.solid(cx - 6.5, 0.5, sz - 1.6, cx + 6.5, 2.2, sz + 1.6, cush);
        W.deco(cx - 6.5, 2.2, sz + 0.9, cx + 6.5, 5.2, sz + 1.6, cush);
        W.solid(cx - 7.3, 0.5, sz - 1.6, cx - 6.5, 3.4, sz + 1.6, wood); W.solid(cx + 6.5, 0.5, sz - 1.6, cx + 7.3, 3.4, sz + 1.6, wood);
        for (const dx of SOFA_SEATS) this.sofa.push(c.addSeat(cx + dx, 2.2, sz - 0.2, Math.PI, 'Sofa'));
        c.addInteractable({ x: cx, y: 0.5, z: z + 4, r: 7.5, h: 4, text: 'Watch up close', obj: 'Wobble TV', act: () => this.openZoom(), enabled: () => !this.rt?.zoomed });
    }

    // ---------- channels ----------
    /** change the channel (remembered for next time) */
    next(dir: number): void {
        this.ch = stepChannel(this.ch, dir);
        saveChannel(store(), this.ch);
        this.nameSeatPrompt();
        this.rt?.switched();
    }

    private nameSeatPrompt(): void { this.seatP.obj = `Wobble TV · CH ${this.ch + 1} ${CHANNELS[this.ch]!.name}`; }

    /** the prompt while sitting (the town asks; null = not on the sofa) */
    seatPrompt(s: Seat): Prompt | null { return this.sofa.includes(s) ? this.seatP : null; }

    // ---------- up close ----------
    openZoom(): void {
        if (gameStore.getState().phase !== 'town') return;
        void this.load().then((rt) => rt.openZoom()).catch(() => toast('Wobble TV is off the air · check your connection'));
    }

    private load(): Promise<TvRuntime> {
        this.loading ??= import('./runtime').then((m) => (this.rt = new m.TvRuntime(this)));
        this.loading.catch(() => { this.loading = null; });
        return this.loading;
    }

    // ---------- every frame (the town calls it once the camera is placed) ----------
    frame(dt: number): void {
        const town = this.town, eng = town.engine;
        if (!eng) return;
        this.sofaFrame();
        const zoomed = !!this.rt?.zoomed, me = town.me, cam = town.camera, g = this.gate;
        g.busy = !zoomed && gameStore.getState().phase !== 'town';
        g.dx = me.x - TV.x; g.dz = me.z - TV.z; g.y = me.y; g.camZ = cam.position.z;
        g.inView = false;
        if (!g.busy && g.dx * g.dx + g.dz * g.dz < 95 * 95 && g.camZ > TV.z) {
            cam.updateMatrixWorld();
            this.frustum.setFromProjectionMatrix(this.m4.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
            g.inView = this.frustum.intersectsBox(this.box);
        }
        const seen = zoomed || watched(g);
        this.stats.on = seen;
        const st = this.idle.tick(seen, dt);
        if (st === 'off') this.rt?.sleep();
        if (!seen) { this.rt?.idleFrame(dt); return; }
        if (!this.rt) { void this.load().catch(() => { /* try again next frame */ }); return; }
        const t0 = performance.now();
        this.rt.frame(dt);
        this.stats.ms += performance.now() - t0; this.stats.frames++;
    }

    /** sitting down on the sofa turns you to the TV; F (or the TV button) watches it up close from there */
    private sofaFrame(): void {
        const town = this.town, me = town.me, input = town.engine!.input;
        const s = me.seat && this.sofa.includes(me.seat) ? me.seat : null;
        if (s === this.seated) return;
        this.seated = s;
        // your own name tag would float right across the screen from here
        if (me.tag) me.tag.visible = !s;
        if (s) {
            town.rig.yaw = 0; town.rig.pitch = 0.08; town.rig.distT = 8;
            input.bind('tvUp', ['KeyF']);
            this.offUp ??= input.onPress('tvUp', () => { if (this.seated) this.openZoom(); });
            this.upBtn ??= input.touch.addButton({ action: 'tvUp', svg: svgIcon(tvIcon) });
            this.upBtn.show(true);
            toast(input.touch.visible ? 'Wobble TV · tap for the next channel · the TV button watches up close' : `Wobble TV · ${keyLabel(input.keysOf('use')[0] ?? '') || 'Interact'} next channel · F watch up close`, 2600);
        } else {
            input.unbind('tvUp');
            this.upBtn?.show(false);
        }
    }

    dispose(): void {
        this.rt?.dispose(); this.rt = null;
        this.upBtn?.remove(); this.upBtn = null;
        this.offUp?.(); this.offUp = null;
    }
}
