// The third-person camera from the old game: orbits the player, pops in front of walls, zooms from first
// person (closer than 1.2) out to 90 studs, shift lock (over-the-shoulder, you face where it looks), and the
// follow mode that swings in behind you as you walk.
//
// `soft` (the town turns it on; minigames keep the old camera): walls pull the camera in at once but let it out
// gently, so walking past a lamp post doesn't pop the view; the wall check is a bundle of rays rather than one,
// so the near plane doesn't graze a corner; the shift-lock shoulder stops at a wall instead of going through it;
// and land() gives the view a small dip on a hard landing.

import * as THREE from 'three';
import { WALK } from './constants';
import { angLerp, clamp, lerp } from './math';
import type { Input } from './input';
import type { World } from './world';

export type CameraMode = 'classic' | 'follow';

export class CameraRig {
    yaw = Math.PI;
    pitch = 0.35;
    dist = 16;
    distT = 16;
    shiftLock = false;
    first = false;
    /** seconds since the player last turned the camera themselves (follow mode waits for it) */
    user = 0;
    shake = 0;
    eye = 4.7;
    minDist = 0.5;
    maxDist = 90;
    pitchMin = -1.3;
    pitchMax = 1.4;
    mode: CameraMode = 'classic';
    /** the vertical field of view on a wide screen; a portrait phone gets a wider one so you can see around you */
    baseFov = 70;
    /** see the top of the file */
    soft = false;
    /** soft: the camera is squeezed right up against the head (a wall behind you): hide your avatar */
    tooClose = false;
    /** the smoothed point it looks at */
    readonly target = new THREE.Vector3();
    private off = new THREE.Vector3();
    private tgt = new THREE.Vector3();
    private dir = new THREE.Vector3();
    private snapNext = true;
    /** soft: how far out walls let the camera right now (eases back out after a wall clears) */
    private colD = 1e9;
    private squeezed = false;
    /** soft: the landing dip, its size and the time since it started */
    private dipA = 0;
    private dipT = 1;
    private side = new THREE.Vector3();
    private upv = new THREE.Vector3();

    /** read this frame's look and zoom */
    applyInput(input: Input): void {
        if (input.look.x || input.look.y) {
            this.yaw += input.look.x;
            this.pitch = clamp(this.pitch + input.look.y, this.pitchMin, this.pitchMax);
            this.user = 1.5;
        }
        if (input.zoom) this.distT = clamp(this.distT * Math.pow(1.15, input.zoom), this.minDist, this.maxDist);
    }

    /** the next update jumps straight to the target instead of gliding (after a respawn or a teleport) */
    snap(): void { this.snapNext = true; this.dipA = 0; }

    /** a landing, 0..1 hard: the view dips a little and comes back (soft only; small, so it never sways) */
    land(impact: number): void {
        if (!this.soft || impact <= 0) return;
        const a = Math.min(0.6, impact * 0.75);
        if (this.dipT > 0.25 || a > this.dipA) { this.dipA = a; this.dipT = 0; }
    }

    /** the dip right now: rises to dipA at 70 ms and settles by about 0.4 s (a function of time, so any frame rate) */
    private dip(dt: number): number {
        if (this.dipA <= 0) return 0;
        this.dipT += dt;
        const u = this.dipT / 0.07, v = this.dipA * u * Math.exp(1 - u);
        if (this.dipT > 0.6) this.dipA = 0;
        return v;
    }

    /** follow mode: swing behind the player (call every drawn frame while walking, with the drawn yaw, so it turns smoothly at any refresh rate) */
    follow(dt: number, playerYaw: number, groundSpeed: number, forward: number): void {
        if (this.mode !== 'follow' || this.shiftLock || this.first || this.user > 0) return;
        if (groundSpeed > 1 && forward > -0.2) this.yaw = angLerp(this.yaw, playerYaw + Math.PI, 1 - Math.exp(-dt * 2.4 * Math.min(1, groundSpeed / WALK) * (Math.abs(forward) > 0.3 ? 1 : 0.45)));
    }

    /** which way the player faces with shift lock or in first person */
    get facing(): number { return Math.atan2(-Math.sin(this.yaw), -Math.cos(this.yaw)); }

    /** the walking directions for this camera: forward = (-sin yaw, -cos yaw), right = (cos yaw, -sin yaw) */
    wish(mx: number, my: number, out: { x: number; z: number }): { x: number; z: number } {
        const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
        out.x = -s * my + c * mx;
        out.z = -c * my - s * mx;
        return out;
    }

    /**
     * Place the camera. `feet` is the drawn position of whoever it follows; `focus` the point to look at
     * (usually feet + 4.6 up). `world` stops it going through walls (null = no walls). `minDist` keeps it at least
     * that far out (and out of first person); `tight` follows the focus exactly instead of easing (a car).
     */
    update(dt: number, camera: THREE.PerspectiveCamera, feet: THREE.Vector3, focus: THREE.Vector3, world: World | null, minDist = 0, tight = false): void {
        const fov = camera.aspect < 1 ? this.baseFov + (1 - camera.aspect) * 40 : this.baseFov;
        if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
        this.dist = lerp(this.dist, this.distT, 1 - Math.pow(0.0001, dt));
        this.user -= dt;
        this.first = this.distT < 1.2 && minDist <= 0;
        const snapped = this.snapNext;
        if (this.snapNext) { this.target.copy(focus); this.dist = this.distT; this.snapNext = false; this.colD = 1e9; this.squeezed = false; }
        else if (tight) this.target.copy(focus);   // a vehicle: stay right on it
        else this.target.lerp(focus, 1 - Math.pow(0.000001, dt));
        const dip = this.soft ? this.dip(dt) : 0;
        if (this.first) {
            this.eye = lerp(this.eye, 4.7, 1 - Math.pow(0.75, dt * 60));
            camera.position.set(feet.x, feet.y + this.eye - dip * 0.5, feet.z);
            this.tooClose = false;
            this.dir.set(-Math.sin(this.yaw) * Math.cos(this.pitch), -Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch)).add(camera.position);
            camera.lookAt(this.dir);
        } else {
            const o = this.off.set(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch));
            const t = this.tgt.copy(this.target);
            t.y -= dip;
            if (this.shiftLock) {
                let sh = 1.75;
                // soft: the shoulder stops short of a wall (otherwise the rays below start inside it and miss it)
                if (this.soft && world) { const hit = world.rayCast(t.x, t.y, t.z, Math.cos(this.yaw), 0, -Math.sin(this.yaw), sh + 0.5); sh = Math.max(0, Math.min(sh, hit - 0.5)); }
                t.x += Math.cos(this.yaw) * sh; t.z += -Math.sin(this.yaw) * sh;
            }
            const want = Math.max(this.dist, minDist);
            let d = want;
            if (world) {
                const hit = this.soft ? this.probe(world, t, o, d + 0.6) : world.rayCast(t.x, t.y, t.z, o.x, o.y, o.z, d + 0.6);
                if (hit < d + 0.6) d = Math.max(0.5, hit - 0.6);
            }
            if (this.soft) {
                // in at once, out gently: a wall that clears lets the camera drift back instead of popping
                if (snapped || !this.squeezed || d < this.colD) this.colD = d;
                else this.colD += (d - this.colD) * (1 - Math.exp(-dt / 0.22));
                this.squeezed = this.colD < want - 0.02;
                d = Math.min(d, this.colD);
                this.tooClose = this.tooClose ? d < 1.9 : d < 1.4;
            } else this.tooClose = false;
            camera.position.copy(t).addScaledVector(o, d);
            camera.lookAt(t);
        }
        if (this.shake > 0) {
            camera.position.x += (Math.random() - 0.5) * this.shake;
            camera.position.y += (Math.random() - 0.5) * this.shake;
            this.shake = Math.max(0, this.shake - dt * 2);
        }
    }

    /** soft: the nearest wall along `o` from `t` for a camera of some size (a centre ray and four round it) */
    private probe(world: World, t: THREE.Vector3, o: THREE.Vector3, max: number): number {
        const R = 0.35;
        const side = this.side.set(o.z, 0, -o.x);
        if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
        side.normalize();
        const up = this.upv.crossVectors(side, o).normalize();
        let best = world.rayCast(t.x, t.y, t.z, o.x, o.y, o.z, max);
        for (let k = 0; k < 4; k++) {
            const a = k < 2 ? side : up, s = k % 2 ? -R : R;
            const hit = world.rayCast(t.x + a.x * s, t.y + a.y * s, t.z + a.z * s, o.x, o.y, o.z, max);
            if (hit < best) best = hit;
        }
        return best;
    }

    /** the mouse should stay locked (first person or shift lock) */
    get wantsLock(): boolean { return this.first || this.shiftLock; }
}
