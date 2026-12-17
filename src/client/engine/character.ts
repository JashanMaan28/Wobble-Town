// A character: an avatar, its name tag and chat bubble, and the humanoid controller (see body.ts).
// The local player, the town bots, other players and minigame fighters are all Characters. Pass the
// parent object and the collision world in, so a minigame can use them in its own scene.

import * as THREE from 'three';
import { Body } from './body';
import { HGT, WALK } from './constants';
import { angLerp, lerp } from './math';
import { animateAvatar, STRIDE_RATE, type AnimState, type Emote } from './avatar/animate';
import { poseHeld } from './avatar/held';
import { clearTool, poseTool, type ToolState } from './avatar/tool';
import { buildAvatar, disposeAvatar, type AvatarMesh } from './avatar/build';
import { TALL_HATS, type AvatarConfig } from './avatar/items';
import { bubbleSprite, disposeSprite, nameTag, type TagBadge } from './sprites';
import type { Solid, World } from './world';

/** something to sit on */
export interface SeatLike { x: number; y: number; z: number; yaw: number; label: string; by: Character | null }

export interface CharacterHooks {
    jump?(ch: Character): void;
    land?(ch: Character, speed: number): void;
    step?(ch: Character): void;
    die?(ch: Character): void;
    respawn?(ch: Character): void;
    /** landed on a box (checkpoints, finish pads) */
    touch?(ch: Character, s: Solid): void;
}

export interface CharacterOptions {
    parent: THREE.Object3D;
    world: World;
    avatar: AvatarConfig;
    /** the name over the head (default: the avatar's name; '' = no tag) */
    name?: string;
    tagColor?: string;
    /** a supporter's rank pill in front of the name */
    badge?: TagBadge;
    hooks?: CharacterHooks;
    /** where to come back after falling apart (default: where it was made) */
    spawn?: (ch: Character, out: THREE.Vector3) => void;
    /** give it materials of its own, so fading or tinting it doesn't change everyone dressed the same */
    ownMaterials?: boolean;
}

interface Debris { m: THREE.Mesh; v: THREE.Vector3; w: THREE.Vector3 }

export class Character {
    readonly body: Body;
    readonly parent: THREE.Object3D;
    cfg: AvatarConfig;
    av: AvatarMesh;
    tag: THREE.Sprite | null = null;
    /** the tag's height over the feet when standing (higher under a tall hat); it drops with the body when sitting or driving */
    tagY = 7.2;
    bubble: THREE.Sprite | null = null;
    bubbleT = 0;
    name: string;
    tagColor: string;
    badge: TagBadge | undefined;
    hooks: CharacterHooks;
    spawnFn: ((ch: Character, out: THREE.Vector3) => void) | null;

    yaw = 0;
    /** the step before, for drawing in between (see render) */
    prevX = 0; prevY = 0; prevZ = 0; prevYaw = 0;
    phase = 0;
    private lastStep = 0;
    emote: Emote | null = null;
    seat: SeatLike | null = null;
    dead = false;
    deadT = 0;
    private debris: Debris[] = [];
    /** what it's doing (worked out in animate, or set from the network with netState) */
    state: AnimState = 'idle';
    /** another player's character: its state and speed come from their game, not from physics */
    netState: AnimState | null = null;
    netSpeed = 0;
    /** what's in the right hand: 0 nothing, 1 the phone (avatar/held.ts) */
    held = 0;
    /** a job's tool in their hands while they work a shift (avatar/tool.ts) */
    tool: ToolState | null = null;
    /** hide it (another zone, first person, a minigame took over) */
    hidden = false;
    /** seconds of spawn protection left (minigames) */
    ff = 0;
    /** admin god mode: kill bricks don't hurt, and falling out of the world puts it back at its spawn */
    god = false;
    /** admin fly: off the ground it strikes the flying pose instead of jumping or falling */
    flying = false;
    /** anything the owner wants to keep with it */
    data: Record<string, unknown> = {};

    private spawnAt = new THREE.Vector3();
    private ownMaterials: boolean;

    constructor(o: CharacterOptions) {
        this.parent = o.parent;
        this.body = new Body(o.world);
        this.cfg = o.avatar;
        this.name = o.name ?? o.avatar.name;
        this.tagColor = o.tagColor ?? '#ffffff';
        this.badge = o.badge;
        this.hooks = o.hooks ?? {};
        this.spawnFn = o.spawn ?? null;
        this.ownMaterials = !!o.ownMaterials;
        this.av = buildAvatar(this.cfg, { ownMaterials: this.ownMaterials });
        this.parent.add(this.av.root);
        this.makeTag();
    }

    get x(): number { return this.body.x; }
    get y(): number { return this.body.y; }
    get z(): number { return this.body.z; }
    get grounded(): boolean { return this.body.grounded; }
    /** ground speed */
    get speed(): number { return Math.hypot(this.body.vx, this.body.vz); }

    /** put it somewhere (no in-between drawing from where it was) */
    place(x: number, y: number, z: number, yaw = this.yaw): void {
        this.body.set(x, y, z); this.yaw = yaw;
        this.snap();
        this.spawnAt.set(x, y, z);
    }

    /** forget the previous step, so the next drawing is exactly at the current position */
    snap(): void { this.prevX = this.body.x; this.prevY = this.body.y; this.prevZ = this.body.z; this.prevYaw = this.yaw; }

    distanceTo(x: number, y: number, z: number): number { return Math.hypot(this.body.x - x, this.body.y - y, this.body.z - z); }

    // ---------- look ----------
    setAvatar(cfg: AvatarConfig, name = cfg.name): void {
        this.cfg = cfg; this.name = name;
        this.rebuild();
    }

    private rebuild(): void {
        disposeAvatar(this.av);
        this.av = buildAvatar(this.cfg, { ownMaterials: this.ownMaterials });
        this.parent.add(this.av.root);
        this.makeTag();
        if (this.bubble) this.av.root.add(this.bubble);
        this.render(1);
    }

    private makeTag(): void {
        if (this.tag) { disposeSprite(this.tag); this.tag = null; }
        if (!this.name) return;
        this.tag = nameTag(this.name, this.tagColor, this.badge);
        this.tagY = 7.2 + (TALL_HATS.includes(this.cfg.hat) ? 0.9 : 0);
        this.tag.position.y = this.tagY;
        this.av.root.add(this.tag);
    }

    setTag(name: string, color = this.tagColor, badge: TagBadge | undefined = this.badge): void { this.name = name; this.tagColor = color; this.badge = badge; this.makeTag(); }

    /** a speech bubble over the head for 7 seconds */
    say(text: string, secs = 7): void {
        if (this.bubble) disposeSprite(this.bubble);
        this.bubble = bubbleSprite(text);
        this.bubble.position.y = 9.4;
        this.bubbleT = secs;
        this.av.root.add(this.bubble);
    }

    // ---------- the fixed step ----------
    /** call at the start of every fixed step, before moving it */
    beginStep(): void { this.prevX = this.body.x; this.prevY = this.body.y; this.prevZ = this.body.z; this.prevYaw = this.yaw; }

    /** walk toward (wishX, wishZ) (length 0..1, world space) at `spd`; false when it can't (dead or seated) */
    walk(dt: number, wishX: number, wishZ: number, jump: boolean, spd = WALK, up = 0): boolean {
        if (this.dead || this.seat) return false;
        const ev = this.body.step(dt, wishX, wishZ, jump, spd, up);
        if (ev.jumped) this.hooks.jump?.(this);
        if (ev.landed > 40) this.hooks.land?.(this, ev.landed);
        if (ev.touched) this.hooks.touch?.(this, ev.touched);
        if (ev.killed) {
            if (!this.god) this.die();
            else if (this.body.y < this.body.killY) this.respawn();
        }
        return true;
    }

    /** turn to face the way it's walking (k per second) */
    faceMove(dt: number, wishX: number, wishZ: number, rate = 14): void {
        if (wishX * wishX + wishZ * wishZ > 0.01) this.yaw = angLerp(this.yaw, Math.atan2(wishX, wishZ), Math.min(1, dt * rate));
    }

    sit(s: SeatLike): boolean {
        if (s.by || this.dead) return false;
        this.seat = s; s.by = this;
        this.body.set(s.x, s.y, s.z); this.yaw = s.yaw; this.emote = null;
        return true;
    }

    standUp(): void {
        const s = this.seat; if (!s) return;
        s.by = null; this.seat = null;
        this.body.x += Math.sin(s.yaw) * 2.6; this.body.z += Math.cos(s.yaw) * 2.6;
        this.body.vy = 20; this.body.grounded = false;
    }

    /** fall apart into pieces; comes back at the spawn 3 s later (stepDead) */
    die(): void {
        if (this.dead) return;
        this.dead = true; this.deadT = 0; this.emote = null;
        if (this.seat) { this.seat.by = null; this.seat = null; }
        this.render(1);
        this.av.root.updateMatrixWorld(true);
        for (const m of this.av.parts) {
            this.parent.attach(m);
            const dir = new THREE.Vector3((Math.random() - 0.5) * 2, 0.6 + Math.random(), (Math.random() - 0.5) * 2).normalize();
            const v = dir.multiplyScalar(14 + Math.random() * 10).add(new THREE.Vector3(this.body.vx, this.body.vy, this.body.vz).multiplyScalar(0.5));
            this.debris.push({ m, v, w: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(10) });
        }
        this.av.root.visible = false;
        this.hooks.die?.(this);
    }

    /** while dead: move the pieces; true when it's time to come back (and it has) */
    stepDead(dt: number, autoRespawn = true): boolean {
        this.deadT += dt;
        for (const d of this.debris) {
            d.v.y -= 196.2 * 0.5 * dt; d.m.position.addScaledVector(d.v, dt);
            if (d.m.position.y < 0.5) { d.m.position.y = 0.5; d.v.y *= -0.3; d.v.x *= 0.7; d.v.z *= 0.7; d.w.multiplyScalar(0.7); }
            d.m.rotation.x += d.w.x * dt; d.m.rotation.y += d.w.y * dt; d.m.rotation.z += d.w.z * dt;
        }
        if (autoRespawn && this.deadT > 3) { this.respawn(); return true; }
        return false;
    }

    /** where the camera should look while it's in pieces */
    debrisFocus(out: THREE.Vector3): boolean {
        const d = this.debris[0];
        if (!d) return false;
        out.copy(d.m.position);
        return true;
    }

    respawn(): void {
        if (this.spawnFn) this.spawnFn(this, this.spawnAt);
        this.body.set(this.spawnAt.x, this.spawnAt.y, this.spawnAt.z);
        this.dead = false; this.emote = null; this.ff = 2.5;
        if (this.seat) { this.seat.by = null; this.seat = null; }
        if (this.debris.length) {
            for (const d of this.debris) d.m.removeFromParent();
            this.debris = [];
            this.rebuild();
        }
        this.av.root.visible = true;
        this.snap();
        this.hooks.respawn?.(this);
    }

    // ---------- every frame ----------
    /** pose the avatar and place it, `alpha` of the way from the last step to this one */
    animate(dt: number, t: number, alpha = 1): void {
        if (this.bubble) { this.bubbleT -= dt; if (this.bubbleT <= 0) { disposeSprite(this.bubble); this.bubble = null; } }
        if (this.dead) return;
        let st: AnimState, hs: number;
        if (this.netState) { st = this.netState; hs = this.netSpeed; }
        else {
            hs = this.speed;
            if (this.seat) st = 'sit';
            else if (!this.body.grounded) st = this.flying ? 'fly' : this.body.vy > 0 ? 'jump' : 'fall';
            else if (hs > 0.8) st = 'walk';
            else if (this.emote) st = this.emote;
            else st = 'idle';
            if (this.emote && st !== this.emote && st !== 'idle' && st !== 'sit') this.emote = null;
        }
        this.state = st;
        if (st === 'walk' || st === 'swim' || st === 'climb') {
            this.phase += hs * dt * STRIDE_RATE;
            const s = Math.floor(this.phase / Math.PI);
            if (s !== this.lastStep) { this.lastStep = s; this.hooks.step?.(this); }
        }
        animateAvatar(this.av, st, dt, this.phase, hs, t);
        poseHeld(this.av, this.held, st, dt);
        poseTool(this, st, dt, this.held === 1);
        if (this.tag) this.tag.position.y = this.tagY + Math.min(0, this.av.body.position.y);
        this.render(alpha);
    }

    /** move the meshes to the drawn position (between the last two steps) */
    render(alpha: number): void {
        const r = this.av.root;
        r.position.set(lerp(this.prevX, this.body.x, alpha), lerp(this.prevY, this.body.y, alpha), lerp(this.prevZ, this.body.z, alpha));
        r.rotation.y = angLerp(this.prevYaw, this.yaw, alpha);
        r.visible = !this.hidden && !this.dead;
    }

    /** the point the camera looks at (chest height) */
    focus(out: THREE.Vector3, height = 4.6): THREE.Vector3 {
        const r = this.av.root.position;
        return out.set(r.x, r.y + height, r.z);
    }

    get height(): number { return HGT; }

    dispose(): void {
        if (this.seat) { this.seat.by = null; this.seat = null; }
        for (const d of this.debris) d.m.removeFromParent();
        this.debris = [];
        if (this.bubble) { disposeSprite(this.bubble); this.bubble = null; }
        if (this.tag) { disposeSprite(this.tag); this.tag = null; }
        clearTool(this);
        disposeAvatar(this.av);
    }
}
