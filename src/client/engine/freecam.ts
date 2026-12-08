// The free camera (an admin power): fly the view anywhere while the game carries on underneath. It works in every
// scene, the town and every minigame: the engine draws the frame from here instead of the scene's own camera,
// then puts the scene's camera back. It reads the keyboard and mouse itself, because the game's input is off
// while it flies (so your character stays put).
//
//   W A S D   move           E / Space  up        Q / C  down
//   Shift     faster         drag       look      wheel  change speed

import * as THREE from 'three';

export class FreeCam {
    readonly camera = new THREE.PerspectiveCamera(70, 1, 0.1, 2000);
    active = false;
    /** studs a second */
    speed = 40;
    private yaw = 0;
    private pitch = 0;
    private keys = new Set<string>();
    private drag = false;
    private lx = 0;
    private ly = 0;
    private offs: (() => void)[] = [];
    private saved = { p: new THREE.Vector3(), q: new THREE.Quaternion(), fov: 70 };
    private v = new THREE.Vector3();
    private e = new THREE.Euler(0, 0, 0, 'YXZ');

    constructor(private canvas: HTMLCanvasElement) {}

    /** start flying from where `from` is looking */
    enable(from: THREE.PerspectiveCamera | null): void {
        if (this.active) return;
        this.active = true;
        if (from) {
            from.updateMatrixWorld();
            this.camera.position.setFromMatrixPosition(from.matrixWorld);
            this.e.setFromQuaternion(from.getWorldQuaternion(this.saved.q), 'YXZ');
            this.yaw = this.e.y; this.pitch = this.e.x;
            this.camera.fov = from.fov;
        }
        const field = (t: EventTarget | null): boolean => t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
        const down = (e: KeyboardEvent) => { if (!field(e.target)) this.keys.add(e.code); };
        const up = (e: KeyboardEvent) => { this.keys.delete(e.code); };
        const pd = (e: PointerEvent) => { if (e.target === this.canvas) { this.drag = true; this.lx = e.clientX; this.ly = e.clientY; } };
        const pm = (e: PointerEvent) => {
            if (!this.drag) return;
            this.yaw -= (e.clientX - this.lx) * 0.004; this.pitch -= (e.clientY - this.ly) * 0.004;
            this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch));
            this.lx = e.clientX; this.ly = e.clientY;
        };
        const pu = () => { this.drag = false; };
        const wheel = (e: WheelEvent) => { if (e.target === this.canvas) this.speed = Math.max(5, Math.min(400, this.speed * (e.deltaY > 0 ? 0.85 : 1.18))); };
        const blur = () => { this.keys.clear(); this.drag = false; };
        addEventListener('keydown', down); addEventListener('keyup', up); addEventListener('blur', blur);
        addEventListener('pointerdown', pd); addEventListener('pointermove', pm); addEventListener('pointerup', pu);
        addEventListener('wheel', wheel, { passive: true });
        this.offs.push(() => {
            removeEventListener('keydown', down); removeEventListener('keyup', up); removeEventListener('blur', blur);
            removeEventListener('pointerdown', pd); removeEventListener('pointermove', pm); removeEventListener('pointerup', pu);
            removeEventListener('wheel', wheel);
        });
    }

    disable(): void {
        if (!this.active) return;
        this.active = false;
        for (const f of this.offs) f();
        this.offs = [];
        this.keys.clear(); this.drag = false;
    }

    /** move with the keys held (real seconds, so slow motion doesn't slow the camera) */
    update(dt: number): void {
        if (!this.active) return;
        const k = this.keys, c = this.camera;
        this.e.set(this.pitch, this.yaw, 0, 'YXZ');
        c.quaternion.setFromEuler(this.e);
        const f = (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0);
        const r = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
        const u = (k.has('KeyE') || k.has('Space') ? 1 : 0) - (k.has('KeyQ') || k.has('KeyC') ? 1 : 0);
        const fast = k.has('ShiftLeft') || k.has('ShiftRight') ? 3 : 1;
        const v = this.v.set(r, 0, -f).applyQuaternion(c.quaternion);
        v.y += u;
        if (v.lengthSq() > 0) c.position.addScaledVector(v.normalize(), this.speed * fast * dt);
        c.updateMatrixWorld();
    }

    /** draw from here: put the free camera's view into the scene's camera (call restore() after drawing) */
    apply(cam: THREE.PerspectiveCamera, aspect: number): void {
        const s = this.saved;
        s.p.copy(cam.position); s.q.copy(cam.quaternion); s.fov = cam.fov;
        cam.position.copy(this.camera.position); cam.quaternion.copy(this.camera.quaternion);
        if (cam.fov !== this.camera.fov || cam.aspect !== aspect) { cam.fov = this.camera.fov; cam.aspect = aspect; cam.updateProjectionMatrix(); }
        cam.updateMatrixWorld();
    }

    restore(cam: THREE.PerspectiveCamera): void {
        const s = this.saved;
        cam.position.copy(s.p); cam.quaternion.copy(s.q);
        if (cam.fov !== s.fov) { cam.fov = s.fov; cam.updateProjectionMatrix(); }
        cam.updateMatrixWorld();
    }

    dispose(): void { this.disable(); }
}
