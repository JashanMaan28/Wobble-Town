// Sitting at a casino table: takes over the town (town.takeOver), sits you in your chair, places the camera over your
// shoulder looking at the felt (mouse wheel / pinch zooms out), binds the game's keys, hides the jump and sprint
// buttons, and puts you back on your feet behind the chair when you leave. Before the sim has given you a seat (you
// just dropped in) the camera looks at the table from above and you stand beside it.
//
//   const seat = new SeatControl(ctx, GEO, { bindings: { bjHit: ['KeyH'] }, capture: ['Enter'] });
//   seat.start();              // in Match.start()
//   seat.sitAt(i)              // the sim seated me in chair i (again, if it moved me)
//   seat.onStand = () => ...   // Space (or the HUD's Stand up) was pressed
//   seat.look = someVector     // look at this for a while (the roulette wheel); null = the felt
//   seat.dispose()             // in Match.dispose()

import * as THREE from 'three';
import { clamp, lerp } from '../../engine/math';
import type { Engine } from '../../engine';
import type { Input } from '../../engine/input';
import type { TownScene } from '../../town/town';
import type { MatchContext } from '../types';
import { seatLikes, standSpot, type TableGeo } from './table';

export interface SeatOptions {
    /** the game's keys: action -> key codes (the HUD has buttons for all of them too) */
    bindings?: Record<string, string[]>;
    /** keys the UI mustn't take while seated (Enter) */
    capture?: string[];
    /** how far back and up the seated camera sits: [near, far] for each (defaults suit a table about 4 across) */
    back?: [number, number];
    up?: [number, number];
    /** step the game's rules (sim) each fixed step: called from the takeover's step */
    step?(dt: number, input: Input): void;
}

export class SeatControl {
    readonly engine: Engine;
    readonly town: TownScene;
    /** the chair I'm in (-1 = none yet) */
    seat = -1;
    /** Space / Stand up */
    onStand: () => void = () => {};
    /** look at this instead of the felt for now (null = the felt) */
    look: THREE.Vector3 | null = null;
    /** 0 = close over the shoulder, 1 = zoomed out */
    zoom = 0.25;
    private release: (() => void) | null = null;
    private restoreKeys: (() => void) | null = null;
    private camEye = new THREE.Vector3();
    private camLook = new THREE.Vector3();
    private orbit = Math.PI;
    private hideMe = false;
    private touchHidden = false;
    private reduced: boolean;
    private disposed = false;

    constructor(readonly ctx: MatchContext, readonly geo: TableGeo, private o: SeatOptions = {}) {
        this.engine = ctx.engine;
        this.town = ctx.town;
        this.reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    }

    start(): void {
        const town = this.town, input = this.engine.input, self = this;
        this.release = town.takeOver({
            step: (dt, inp) => this.step(dt, inp),
            camera: (dt, _a, cam) => this.camera(dt, cam),
            prompt: () => null,
            get hideMe() { return self.hideMe; },
            wantLock: false,
        });
        const restore = input.pushBindings({ ...this.o.bindings, czStand: ['Space'] });
        const free = this.o.capture?.length ? input.capture(this.o.capture) : () => {};
        this.restoreKeys = () => { restore(); free(); };
        input.touch.showBuiltIn('jump', false); input.touch.showBuiltIn('sprint', false);
        this.touchHidden = true;
        // start the camera where the town's was, so it glides to the table
        const cam = town.camera;
        cam.updateMatrixWorld();
        this.camEye.copy(cam.position);
        this.camLook.copy(cam.position).add(new THREE.Vector3(0, 0, -10).applyQuaternion(cam.quaternion));
        // which side of the table I'm on, for the camera before I have a seat
        const me = town.me;
        this.orbit = Math.atan2(me.x - this.geo.cx, me.z - this.geo.cz);
    }

    /** the sim gave me chair i */
    sitAt(i: number): void {
        if (this.disposed || i < 0 || i >= this.geo.seats.length) return;
        const me = this.town.me, s = seatLikes(this.geo)[i]!;
        if (this.seat === i && me.seat === s) return;
        if (me.seat) { me.seat.by = null; me.seat = null; }
        if (s.by && s.by !== me) s.by = null;   // a bot of an older picture is still there: the sim says it's mine
        this.seat = i;
        me.sit(s);
        me.snap();
        this.town.remotes.resend();
    }

    /** I lost my seat (the table is full, or the sim stood me up): stand beside it and watch */
    unseat(): void {
        if (this.seat < 0) return;
        this.standMe();
        this.seat = -1;
    }

    private standMe(): void {
        const me = this.town.me, i = this.seat;
        if (i < 0 || !me) return;
        const s = seatLikes(this.geo)[i]!;
        if (me.seat === s) { me.seat = null; s.by = null; }
        const p = standSpot(this.geo, i);
        me.place(p.x, p.y, p.z, p.yaw);
        me.av.body.rotation.x = 0;
        this.town.rig.yaw = p.yaw; this.town.rig.snap();
        this.town.remotes.resend();
    }

    private step(dt: number, input: Input): void {
        if (this.disposed) return;
        const me = this.town.me;
        if (this.seat >= 0) {
            const s = seatLikes(this.geo)[this.seat]!;
            if (me.seat !== s && (me.dead || !me.sit(s))) { this.onStand(); return; }   // something got me out of the chair
        }
        if (input.pressed('czStand')) this.onStand();
        this.o.step?.(dt, input);
    }

    private camera(dt: number, cam: THREE.PerspectiveCamera): void {
        const input = this.engine.input, G = this.geo;
        if (input.zoom) { this.zoom = clamp(this.zoom + (input.zoom > 0 ? 0.25 : -0.25), 0, 1); input.zoom = 0; }
        const z = this.zoom, eye = new THREE.Vector3(), look = new THREE.Vector3();
        if (this.seat >= 0) {
            const S = G.seats[this.seat]!, ox = S.x - G.cx, oz = S.z - G.cz, d = Math.hypot(ox, oz) || 1, ux = ox / d, uz = oz / d;
            // a phone held upright sees less sideways: sit back a little so the seats either side stay in view
            const tall = Math.min(6, Math.max(0, (this.engine.height / Math.max(1, this.engine.width) - 1) * 5));
            const [b0, b1] = this.o.back ?? [2.2, 7], [u0, u1] = this.o.up ?? [7.6, 12.5];
            const back = lerp(b0, b1, z) + tall;
            eye.set(S.x + ux * back, G.top + lerp(u0, u1, z) + tall * 0.45, S.z + uz * back);
            look.set(G.cx + ux * lerp(1.2, 0.6, z), G.top + 0.2, G.cz + uz * lerp(1.2, 0.6, z));
            this.hideMe = z < 0.5;
        } else {
            // not seated yet: look over the table; drag or the arrow keys go round it
            this.orbit -= input.look.x;
            if (input.held('turnLeft')) this.orbit += dt * 1.6;
            if (input.held('turnRight')) this.orbit -= dt * 1.6;
            const d = lerp(13, 20, z);
            eye.set(G.cx + Math.sin(this.orbit) * d, G.top + lerp(11, 16, z), G.cz + Math.cos(this.orbit) * d);
            look.set(G.cx, G.top + 0.5, G.cz);
            this.hideMe = false;
        }
        if (this.look) look.lerp(this.look, 0.85);
        const k = this.reduced ? 1 - Math.pow(0.0001, dt) : 1 - Math.pow(0.004, dt);
        this.camEye.lerp(eye, k); this.camLook.lerp(look, k);
        cam.position.copy(this.camEye);
        cam.lookAt(this.camLook);
    }

    dispose(): void {
        if (this.disposed) return;
        this.standMe();
        this.disposed = true;
        this.release?.(); this.release = null;
        this.restoreKeys?.(); this.restoreKeys = null;
        if (this.touchHidden) { this.engine.input.touch.showBuiltIn('jump', true); this.engine.input.touch.showBuiltIn('sprint', true); }
        this.seat = -1;
    }
}
