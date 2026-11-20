// Orthographic isometric-style camera orbiting the stadium centre (CAG's CameraRig.cs): right-drag rotates, left/right
// arrows glide to the next side or corner view (45° steps), the wheel zooms. Godot's orthographic `size` is the
// view's height.

import * as THREE from 'three';
import { center, toCoord } from './space';

const PITCH = 35;
const ROTATE_DEG_PER_PX = 0.3;
const SNAP_STEP = 45;
const SNAP_RATE = 4;

export class CameraRig {
    readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
    readonly rig = new THREE.Object3D();
    private yaw = 45;
    private snapTo: number | null = null;
    size = 11.2;
    private maxSize = 60;
    private aspect = 16 / 9;

    constructor() {
        this.rig.add(this.camera);
        this.camera.position.set(0, 0, 40);
        this.apply();
    }

    frame(s: { width: number; height: number }): void {
        center(s, this.rig.position);
        const size = Math.max(s.width, s.height);
        this.size = size * 1.4;
        this.maxSize = Math.max(this.size, (size / 2 + 9) / 0.9);
        this.resize(this.aspect);
    }

    resize(aspect: number): void {
        this.aspect = aspect;
        const h = this.size / 2, w = h * aspect;
        this.camera.left = -w; this.camera.right = w; this.camera.top = h; this.camera.bottom = -h;
        this.camera.updateProjectionMatrix();
    }

    zoom(steps: number): void {
        // wheel up (negative deltaY) zooms in by 10% a notch
        this.size = steps < 0 ? Math.max(4, this.size * 0.9) : Math.min(this.maxSize, this.size * 1.1);
        this.resize(this.aspect);
    }

    drag(dxPixels: number): void {
        this.snapTo = null;
        this.yaw -= dxPixels * ROTATE_DEG_PER_PX;
        this.apply();
    }

    /** arrow keys: glide to the next 45° step (repeat presses chain from where the glide is heading) */
    snap(right: boolean): void {
        this.snapTo = this.snapTo !== null ? this.snapTo + (right ? SNAP_STEP : -SNAP_STEP)
            : right ? (Math.floor(this.yaw / SNAP_STEP + 1e-3) + 1) * SNAP_STEP
                : (Math.ceil(this.yaw / SNAP_STEP - 1e-3) - 1) * SNAP_STEP;
    }

    /** the default view from that side's end of the board */
    faceSide(side: 'White' | 'Black'): void {
        this.snapTo = null;
        this.yaw = side === 'White' ? 45 : 225;
        this.apply();
    }

    update(dt: number): void {
        if (this.snapTo === null) return;
        this.yaw += (this.snapTo - this.yaw) * (1 - Math.exp(-SNAP_RATE * dt));
        if (Math.abs(this.snapTo - this.yaw) < 0.05) { this.yaw = this.snapTo; this.snapTo = null; }
        this.apply();
    }

    private apply(): void {
        this.rig.rotation.set(THREE.MathUtils.degToRad(-PITCH), THREE.MathUtils.degToRad(this.yaw), 0, 'YXZ');
        this.rig.updateMatrixWorld(true);
    }

    /** ray through a point given in normalised device coordinates (-1..1) */
    ray(ndc: THREE.Vector2): THREE.Ray {
        const rc = new THREE.Raycaster();
        this.rig.updateMatrixWorld(true);
        rc.setFromCamera(ndc, this.camera);
        return rc.ray;
    }

    /** the point on the ground plane (y = 0) under a screen point, or null if the ray misses it */
    groundAt(ndc: THREE.Vector2): THREE.Vector3 | null {
        const r = this.ray(ndc);
        if (r.direction.y > -1e-4) return null;
        return r.origin.clone().addScaledVector(r.direction, -r.origin.y / r.direction.y);
    }

    tileAt(ndc: THREE.Vector2): { x: number; y: number } | null {
        const g = this.groundAt(ndc);
        return g ? toCoord(g) : null;
    }

    /** a world point on screen, in normalised device coordinates */
    screenOf(world: THREE.Vector3): THREE.Vector2 {
        const v = world.clone().project(this.camera);
        return new THREE.Vector2(v.x, v.y);
    }
}
