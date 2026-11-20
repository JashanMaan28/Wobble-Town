// The chrome hand that stands in for the mouse cursor over the board (CAG's HandCursor.cs). The match says where the
// hotspot should be (follow) and which pose to hold; the hand springs there, leans into its motion and swings whatever
// it pinches like a pendulum with air drag. The hotspot is the index fingertip (idle, point) or the pinch between thumb
// and index (reach, pinch), read from the animated skeleton every frame. The CPU's hand is onyx and reaches in from
// across the table.

import * as THREE from 'three';
import { AnimPlayer, Animations, cloneModel, godotify, loadModel } from './assets';
import { topOf } from './pieces';

export type HandPose = 'idle' | 'point' | 'reach' | 'pinch';

const SIZE = 2.0;
const POSE_BLEND = 0.18;
const SWING_K = 45, SWING_DAMP = 3.4, SWING_ACCEL = 0.03, SWING_DRAG = 0.05, SWING_MAX = 0.7;

function chrome(tint: THREE.Vector3, envStrength: number, glint: THREE.Vector3): THREE.MeshStandardMaterial {
    const m = new THREE.MeshStandardMaterial({ color: new THREE.Color(tint.x * 0.22, tint.y * 0.22, tint.z * 0.22), metalness: 0.85, roughness: 0.18 });
    m.onBeforeCompile = (shader) => {
        shader.uniforms.tint = { value: tint };
        shader.uniforms.envStrength = { value: envStrength };
        shader.uniforms.glint = { value: glint };
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nuniform vec3 tint; uniform float envStrength; uniform vec3 glint;')
            .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
                {
                    // a fake dusk sky mirrored by the facets: warm horizon glint, cool sky, dark ground, cool rim
                    vec3 nW = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
                    vec3 vW = normalize((vec4(normalize(vViewPosition), 0.0) * viewMatrix).xyz);
                    vec3 r = reflect(-vW, nW);
                    float y = r.y;
                    vec3 ground = mix(vec3(0.20, 0.15, 0.13), vec3(0.015, 0.012, 0.02), smoothstep(0.0, -0.3, y));
                    vec3 sky = mix(vec3(1.15, 0.80, 0.50), vec3(0.32, 0.44, 0.78), smoothstep(0.02, 0.45, y));
                    vec3 env = y < 0.0 ? ground : sky;
                    float band = 1.0 - smoothstep(0.0, 0.045, abs(y - 0.06));
                    env += vec3(0.55, 0.65, 0.9) * pow(1.0 - clamp(dot(nW, vW), 0.0, 1.0), 3.0) * 0.6;
                    totalEmissiveRadiance += env * tint * envStrength + glint * band;
                }`);
    };
    m.customProgramCacheKey = () => `chess-chrome-${envStrength}`;
    return godotify(m);
}

export class Hand {
    readonly root = new THREE.Group();
    private model!: THREE.Object3D;
    private anim!: AnimPlayer;
    private indexTip!: THREE.Object3D;
    private thumbTip!: THREE.Object3D;
    private poseValue: HandPose = 'idle';
    private goal = new THREE.Vector3();
    private pos = new THREE.Vector3();
    private vel = new THREE.Vector3();
    private lock: THREE.Vector3 | null = null;
    private lockPoseValue: HandPose = 'idle';
    private rot = new THREE.Quaternion();
    private tapTime = -1;
    private wasVisible = false;
    private heldView: THREE.Object3D | null = null;
    private heldTop = 0;
    private holdTime = 0;
    private heldFrom = new THREE.Vector3();
    private heldFromBoard = false;
    private heldQuat = new THREE.Quaternion();
    private gripVel = new THREE.Vector3();
    private tilt = new THREE.Vector2();
    private tiltVel = new THREE.Vector2();
    private lastGrip = new THREE.Vector3();
    visible = false;

    constructor(readonly opponent: boolean, readonly followRate: number, private anims: Animations) {}

    async load(): Promise<void> {
        const g = await loadModel('props/hand/hand.glb');
        if (!g) return;
        this.model = cloneModel(g);
        this.model.scale.setScalar(SIZE);
        this.root.add(this.model);
        this.anim = this.anims.add(new AnimPlayer(this.model, g.animations));
        for (const n of this.anim.names()) this.anim.setLoop(n);
        this.anim.play('idle');
        this.indexTip = this.model.getObjectByName('index_tip')!;
        this.thumbTip = this.model.getObjectByName('thumb_tip')!;
        const mat = this.opponent
            ? chrome(new THREE.Vector3(0.035, 0.032, 0.05), 1.1, new THREE.Vector3(0.5, 0.45, 0.6))
            : chrome(new THREE.Vector3(0.93, 0.95, 1.0), 0.85, new THREE.Vector3(0.99, 0.93, 0.85));
        this.model.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh) return;
            m.castShadow = true;
            m.frustumCulled = false;
            if ((m.material as THREE.Material).name === 'chrome') m.material = mat;
        });
        this.root.visible = false;
    }

    get held(): THREE.Object3D | null { return this.heldView; }

    get pose(): HandPose { return this.poseValue; }
    set pose(v: HandPose) {
        if (v === this.poseValue) return;
        this.poseValue = v;
        this.anim?.play(v, POSE_BLEND);
    }

    follow(goal: THREE.Vector3): void { this.goal.copy(goal); }

    lockAt(point: THREE.Vector3, pose: HandPose, tap: boolean): void {
        this.lock = point.clone();
        this.lockPoseValue = pose;
        if (tap) this.tap();
    }

    unlock(): void { this.lock = null; }
    get locked(): boolean { return this.lock !== null; }
    get lockPose(): HandPose | null { return this.lock ? this.lockPoseValue : null; }

    tap(): void { this.tapTime = 0; }

    /** pinch a piece view: it lifts from `fromBoard` (picked up off its tile) or pops into the fingers (from the palette) */
    hold(view: THREE.Object3D, parent: THREE.Object3D, fromBoard: THREE.Vector3 | null): void {
        this.release()?.removeFromParent();
        this.heldView = view;
        parent.add(view);
        this.heldTop = topOf(view);
        this.heldQuat.copy(view.quaternion);
        this.heldFromBoard = fromBoard !== null;
        this.heldFrom.copy(fromBoard ?? new THREE.Vector3());
        this.holdTime = 0;
        this.tilt.set(0, 0);
        this.tiltVel.set(0, 0);
        this.lastGrip.copy(this.gripWorld());
        this.gripVel.set(0, 0, 0);
        this.updateHeld(0);
    }

    /** let go: the piece view (where it hangs, still in the board) or null */
    release(): THREE.Object3D | null {
        const v = this.heldView;
        if (!v) return null;
        this.heldView = null;
        v.scale.setScalar(1);
        v.visible = true;
        return v;
    }

    private boneLocal(b: THREE.Object3D, out: THREE.Vector3): THREE.Vector3 {
        b.getWorldPosition(out);
        return this.root.worldToLocal(out);
    }

    private hotspot(out: THREE.Vector3): THREE.Vector3 {
        if (!this.indexTip) return out.set(0, 0, 0);
        this.boneLocal(this.indexTip, out);
        if (this.poseValue === 'reach' || this.poseValue === 'pinch') {
            const t = this.boneLocal(this.thumbTip, new THREE.Vector3());
            out.add(t).multiplyScalar(0.5);
        }
        return out;
    }

    private gripWorld(): THREE.Vector3 {
        if (!this.indexTip) return this.root.position.clone();
        const a = this.indexTip.getWorldPosition(new THREE.Vector3());
        const b = this.thumbTip.getWorldPosition(new THREE.Vector3());
        return a.add(b).multiplyScalar(0.5);
    }

    update(delta: number, camera: THREE.Camera): void {
        this.root.visible = this.visible && !!this.model;
        if (this.heldView) this.heldView.visible = this.root.visible;
        if (!this.model) return;
        const dt = Math.min(delta, 1 / 30);
        if (this.visible && !this.wasVisible) { this.pos.copy(this.lock ?? this.goal); this.vel.set(0, 0, 0); }
        this.wasVisible = this.visible;

        const goal = this.lock ?? this.goal;
        const k = this.followRate;
        // the spring in steps of at most 1/60 s, so a slow frame doesn't slow the hand down (or blow it up)
        const span = Math.min(delta, 0.25), n = Math.max(1, Math.ceil(span * 60)), h = span / n;
        for (let i = 0; i < n; i++) {
            this.vel.addScaledVector(goal.clone().sub(this.pos).multiplyScalar(k * k).addScaledVector(this.vel, -2 * k), h);
            this.pos.addScaledVector(this.vel, h);
        }

        let dip = 0;
        if (this.tapTime >= 0) {
            this.tapTime += dt;
            dip = Math.sin(Math.PI * Math.min(this.tapTime / 0.3, 1)) * 0.16;
            if (this.tapTime > 0.3) this.tapTime = -1;
        }

        this.rot.slerp(this.goalRotation(camera), 1 - Math.exp(-dt * 10)).normalize();
        const flat = new THREE.Vector3(this.vel.x, 0, this.vel.z);
        const lean = flat.length() > 0.05
            ? new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0).cross(flat).normalize(), Math.min(flat.length() * 0.035, 0.35))
            : new THREE.Quaternion();
        const q = lean.multiply(this.rot);
        this.root.quaternion.copy(q);
        this.root.position.set(0, 0, 0);
        this.root.updateMatrixWorld(true);
        // the hotspot in the hand's own frame (model scale included, the hand's rotation not)
        const hs = this.hotspot(new THREE.Vector3());
        this.root.position.copy(this.pos).add(new THREE.Vector3(0, -dip, 0)).sub(hs.applyQuaternion(q));
        this.root.updateMatrixWorld(true);
        if (this.heldView) this.updateHeld(dt);
    }

    /** per pose, built from the camera's yaw so the hand always reaches in from the lower right (the CPU's toward the viewer) */
    private goalRotation(camera: THREE.Camera): THREE.Quaternion {
        const e = camera.matrixWorld.elements;
        let right = new THREE.Vector3(e[0], 0, e[2]).normalize();
        let fwd = new THREE.Vector3(-e[8], 0, -e[10]).normalize();
        if (this.opponent) { right = right.negate(); fwd = fwd.negate(); }
        const P = this.poseValue;
        const [f, u] = this.opponent
            ? (P === 'point' ? [[-0.15, -0.5, 0.85], [0, 0.9, 0.3]] : P === 'idle' ? [[-0.15, -0.3, 0.9], [0, 0.95, 0.3]] : [[-0.1, -0.65, 0.7], [0, 0.85, 0.4]])
            : (P === 'point' ? [[-0.85, -0.32, 0.1], [0.1, 0.82, -0.38]] : P === 'idle' ? [[-0.85, -0.2, 0.15], [0.1, 0.86, -0.33]] : [[-0.8, -0.45, 0.05], [0.1, 0.78, -0.42]]);
        const up = new THREE.Vector3(0, 1, 0);
        const z = right.clone().multiplyScalar(f[0]).addScaledVector(up, f[1]).addScaledVector(fwd, f[2]).normalize();
        let y = right.clone().multiplyScalar(u[0]).addScaledVector(up, u[1]).addScaledVector(fwd, u[2]);
        y = y.sub(z.clone().multiplyScalar(y.dot(z))).normalize();
        const x = y.clone().cross(z);
        return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
    }

    /** the pinched piece hangs from the grip by its top and swings: it lags when the hand accelerates and trails fast moves */
    private updateHeld(dt: number): void {
        const grip = this.gripWorld();
        if (dt > 0) {
            const raw = grip.clone().sub(this.lastGrip).divideScalar(dt);
            const accel = raw.clone().sub(this.gripVel).divideScalar(dt);
            this.gripVel.copy(raw);
            const v = new THREE.Vector2(raw.x, raw.z);
            const a = new THREE.Vector2(accel.x, accel.z);
            if (a.length() > 200) a.setLength(200);
            const f = this.tilt.clone().add(v.multiplyScalar(SWING_DRAG)).multiplyScalar(-SWING_K)
                .addScaledVector(this.tiltVel, -SWING_DAMP).addScaledVector(a, -SWING_ACCEL);
            this.tiltVel.addScaledVector(f, dt);
            this.tilt.addScaledVector(this.tiltVel, dt);
            if (this.tilt.length() > SWING_MAX) this.tilt.setLength(SWING_MAX);
            this.holdTime += dt;
        }
        this.lastGrip.copy(grip);
        const swing = new THREE.Quaternion();
        if (this.tilt.length() > 1e-4) swing.setFromAxisAngle(new THREE.Vector3(-this.tilt.y, 0, this.tilt.x).normalize(), this.tilt.length());
        const hang = grip.clone().add(new THREE.Vector3(0, -(this.heldTop - 0.05), 0).applyQuaternion(swing));
        const t = Math.min(this.holdTime / 0.22, 1);
        const eased = 1 - (1 - t) * (1 - t);
        const v = this.heldView!;
        v.quaternion.copy(swing).multiply(this.heldQuat);
        const parent = v.parent;
        const at = this.heldFromBoard ? this.heldFrom.clone().lerp(hang, eased) : hang;
        if (parent) parent.worldToLocal(at);
        v.position.copy(at);
        if (!this.heldFromBoard) v.scale.setScalar(Math.max(eased, 0.01));
    }

    dispose(): void {
        this.release()?.removeFromParent();
        this.root.removeFromParent();
    }
}
