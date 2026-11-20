// The main page's camera (CAG's HomeCamera.cs): orthographic at the match camera's own angle (35° down, 45° yaw) and
// drawn through the same "dusk ink" look. `ui` is a group fixed to the screen for the 3D buttons, laid out in units of
// a 20-unit-tall screen (REF_SIZE) and rescaled when the camera zooms, so the UI keeps its size on screen. It lives in
// its own scene (its lights touch only it), placed in front of the camera every frame.

import * as THREE from 'three';

export const PITCH = 35;
export const YAW = 45;
export const REF_SIZE = 20;
const DISTANCE = 40;
const UI_DEPTH = 6; // in front of the camera; the world sits ~40 away

const BASIS = new THREE.Euler(THREE.MathUtils.degToRad(-PITCH), THREE.MathUtils.degToRad(YAW), 0, 'YXZ');

/** the camera's up direction in the world: shift the focus along it to move things on screen */
export const CAMERA_UP = new THREE.Vector3(0, 1, 0).applyEuler(BASIS);

/** the focus that puts `world` at `screenY` world units above the screen centre */
export function focusFor(world: THREE.Vector3, screenY: number): THREE.Vector3 {
    return world.clone().addScaledVector(CAMERA_UP, -screenY);
}

export class HomeCamera {
    readonly rig = new THREE.Object3D();
    readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.05, 400);
    /** screen-fixed UI root (in the UI scene) */
    readonly ui = new THREE.Group();
    /** world point at the screen centre */
    readonly focus = new THREE.Vector3();
    /** visible height in world units */
    size = REF_SIZE;
    private aspect = 16 / 9;
    private ray = new THREE.Raycaster();

    constructor() {
        this.rig.name = 'HomeCamera';
        this.rig.rotation.copy(BASIS);
        this.camera.position.set(0, 0, DISTANCE);
        this.rig.add(this.camera);
        this.ui.name = 'Ui';
        this.ui.matrixAutoUpdate = false;
    }

    /** half the screen width, in UI units (depends on the window's shape) */
    get halfWidth(): number { return REF_SIZE / 2 * this.aspect; }

    /** place the camera (call after focus/size change and before rendering or hit-testing) */
    apply(cssW: number, cssH: number): void {
        this.aspect = cssW / Math.max(cssH, 1);
        this.rig.position.copy(this.focus);
        const h = this.size / 2, w = h * this.aspect;
        const c = this.camera;
        if (c.top !== h || c.right !== w) {
            c.left = -w; c.right = w; c.top = h; c.bottom = -h;
            c.updateProjectionMatrix();
        }
        this.rig.updateMatrixWorld(true);
        const s = this.size / REF_SIZE;
        this.ui.matrix.copy(this.camera.matrixWorld)
            .multiply(new THREE.Matrix4().makeTranslation(0, 0, -UI_DEPTH))
            .multiply(new THREE.Matrix4().makeScale(s, s, s));
        this.ui.matrixWorldNeedsUpdate = true;
        this.ui.updateMatrixWorld(true);
    }

    /** where a screen point (CSS pixels) lands on the horizontal plane at `height` */
    planeAt(x: number, y: number, cssW: number, cssH: number, height = 0): THREE.Vector3 {
        this.ray.setFromCamera(new THREE.Vector2(x / cssW * 2 - 1, 1 - y / cssH * 2), this.camera);
        const { origin, direction } = this.ray.ray;
        return origin.clone().addScaledVector(direction, (height - origin.y) / direction.y);
    }
}
