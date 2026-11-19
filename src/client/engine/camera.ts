// The third-person camera from the old game: orbits the player, pops in front of walls, zooms from first
// person (closer than 1.2) out to 90 studs, shift lock (over-the-shoulder, you face where it looks), and the
// follow mode that swings in behind you as you walk.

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
    /** the smoothed point it looks at */
    readonly target = new THREE.Vector3();
    private off = new THREE.Vector3();
    private tgt = new THREE.Vector3();
    private dir = new THREE.Vector3();
    private snapNext = true;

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
    snap(): void { this.snapNext = true; }

    /** follow mode: swing behind the player (call each fixed step while walking) */
    follow(dt: number, playerYaw: number, groundSpeed: number, forward: number): void {
        if (this.mode !== 'follow' || this.shiftLock || this.first || this.user > 0) return;
        if (groundSpeed > 1 && forward > -0.2) this.yaw = angLerp(this.yaw, playerYaw + Math.PI, Math.min(1, dt * 2.4 * Math.min(1, groundSpeed / WALK) * (Math.abs(forward) > 0.3 ? 1 : 0.45)));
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
        if (this.snapNext) { this.target.copy(focus); this.dist = this.distT; this.snapNext = false; }
        else if (tight) this.target.copy(focus);   // a vehicle: stay right on it
        else this.target.lerp(focus, 1 - Math.pow(0.000001, dt));
        if (this.first) {
            this.eye = lerp(this.eye, 4.7, 0.25);
            camera.position.set(feet.x, feet.y + this.eye, feet.z);
            this.dir.set(-Math.sin(this.yaw) * Math.cos(this.pitch), -Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch)).add(camera.position);
            camera.lookAt(this.dir);
        } else {
            const o = this.off.set(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch));
            const t = this.tgt.copy(this.target);
            if (this.shiftLock) t.x += Math.cos(this.yaw) * 1.75, t.z += -Math.sin(this.yaw) * 1.75;
            let d = Math.max(this.dist, minDist);
            if (world) {
                const hit = world.rayCast(t.x, t.y, t.z, o.x, o.y, o.z, d + 0.6);
                if (hit < d + 0.6) d = Math.max(0.5, hit - 0.6);
            }
            camera.position.copy(t).addScaledVector(o, d);
            camera.lookAt(t);
        }
        if (this.shake > 0) {
            camera.position.x += (Math.random() - 0.5) * this.shake;
            camera.position.y += (Math.random() - 0.5) * this.shake;
            this.shake = Math.max(0, this.shake - dt * 2);
        }
    }

    /** the mouse should stay locked (first person or shift lock) */
    get wantsLock(): boolean { return this.first || this.shiftLock; }
}
