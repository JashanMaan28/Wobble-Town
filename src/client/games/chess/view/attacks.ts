// How a piece visibly attacks (CAG's AttackAnimations.cs). The style comes from the model, so new pieces get one by
// naming a sub-object: *_orb (projectile, Bishop), *_drop (the orb's grim twin, Acolyte), *_saber (blade, Queen),
// *_arrow (Archer), *_hook (Warden's chain pull), *_mouth (Dragon's breath), else a plain lunge. A model's own
// `attack` action plays alongside. Visual only: the rules have already decided the outcome.

import * as THREE from 'three';
import { findNode, godotify, playerOf, srgb } from './assets';
import { matte } from './materials';
import type { Tweens, Trans, Ease } from './tween';
import { angleDifference } from './tween';
import type { Vfx } from './vfx';

/** speed of every attack: all timings here are multiplied by it */
export const PACE = 2.5;
const S = (seconds: number) => seconds * PACE;

const UP = new THREE.Vector3(0, 1, 0);

export class Attacks {
    constructor(private tw: Tweens, private vfx: () => Vfx | null, private board: THREE.Object3D) {}

    static hasCustomAttack(piece: THREE.Object3D): boolean {
        return !!(findNode(piece, '_orb') || findNode(piece, '_drop') || findNode(piece, '_saber') || playerOf(piece)?.has('attack'));
    }

    async strike(piece: THREE.Object3D, target: THREE.Vector3, kill: boolean, onHit: () => Promise<void>): Promise<void> {
        playAttackAction(piece);
        const orb = findNode(piece, '_orb'), drop = findNode(piece, '_drop'), blade = findNode(piece, '_saber');
        if (orb) await this.orbStrike(piece, orb, target, onHit);
        else if (drop) await this.dropStrike(piece, drop, target, onHit);
        else if (blade) await this.bladeStrike(piece, blade, target, kill, onHit);
        else await this.lunge(piece, target, onHit);
    }

    /** ranged shot: the shooter turns, a bolt (or the model's own arrow) flies; the shooter never leaves its tile */
    async shoot(piece: THREE.Object3D, target: THREE.Vector3, onHit: () => Promise<void>): Promise<void> {
        const modelArrow = findNode(piece, '_arrow');
        if (modelArrow) { await this.shootModelArrow(piece, modelArrow, target, onHit); return; }
        const baseYaw = piece.rotation.y;
        await this.turn(piece, facingYaw(piece.position, target));
        const arrow = buildArrow();
        this.board.add(arrow);
        const from = piece.position.clone().add(new THREE.Vector3(0, 0.6, 0));
        const to = target.clone().add(new THREE.Vector3(0, 0.45, 0));
        arrow.position.copy(from);
        arrow.lookAt(to);
        arrow.rotateY(Math.PI); // the bolt's tip is its -Z (three's lookAt points +Z)
        await this.fly(arrow, () => from, () => to, 0.2, 0.05, 'in');
        arrow.removeFromParent();
        const hit = onHit();
        await this.turn(piece, baseYaw);
        await hit;
    }

    private async shootModelArrow(piece: THREE.Object3D, arrow: THREE.Object3D, target: THREE.Vector3, onHit: () => Promise<void>): Promise<void> {
        const baseYaw = piece.rotation.y;
        const home = { p: arrow.position.clone(), q: arrow.quaternion.clone(), s: arrow.scale.clone() };
        playAttackAction(piece);
        await this.turn(piece, facingYaw(piece.position, target));
        await this.tw.wait(S(0.24));
        const from = arrow.getWorldPosition(new THREE.Vector3());
        const to = target.clone().add(new THREE.Vector3(0, 0.45, 0));
        arrow.lookAt(to); // the model's arrow points along +Z, which three's lookAt aims
        await this.fly(arrow, () => from, () => to, 0.2, 0.05, 'in');
        arrow.visible = false;
        const hit = onHit();
        await this.turn(piece, baseYaw);
        await this.tw.wait(S(0.12));
        arrow.position.copy(home.p); arrow.quaternion.copy(home.q); arrow.scale.copy(home.s);
        arrow.visible = true;
        await hit;
    }

    /** chain pull (Warden): throw the hook at the victim, drag it to `landing`, reel the hook back */
    async pull(puller: THREE.Object3D, victim: THREE.Object3D, landing: THREE.Vector3): Promise<void> {
        const baseYaw = puller.rotation.y;
        playAttackAction(puller);
        await this.turn(puller, facingYaw(puller.position, victim.position));
        const modelHook = findNode(puller, '_hook');
        const hook = modelHook ?? buildHook();
        const home = modelHook ? { p: modelHook.position.clone(), q: modelHook.quaternion.clone(), s: modelHook.scale.clone() } : null;
        const hand = modelHook ? modelHook.getWorldPosition(new THREE.Vector3()) : puller.position.clone().add(new THREE.Vector3(0, 0.6, 0));
        if (!modelHook) this.board.add(hook);
        const chain = new Chain();
        this.board.add(chain.mesh);
        const grip = () => victim.position.clone().add(new THREE.Vector3(0, 0.45, 0));
        const place = (at: THREE.Vector3) => { setWorld(hook, at); chain.set(hand, at); };

        await this.sweep((t) => place(hand.clone().lerp(grip(), t).add(new THREE.Vector3(0, Math.sin(t * Math.PI) * 0.15, 0))), 0.16, 'in');
        const start = victim.position.clone();
        await this.sweep((t) => { victim.position.copy(start).lerp(landing, t); place(grip()); }, 0.28, 'inOut');
        const held = grip();
        await this.sweep((t) => place(held.clone().lerp(hand, t)), 0.12, 'out');

        chain.dispose();
        if (!modelHook) hook.removeFromParent();
        else if (home) { modelHook.position.copy(home.p); modelHook.quaternion.copy(home.q); modelHook.scale.copy(home.s); }
        await this.turn(puller, baseYaw);
    }

    /** fire breath (Dragon): face along the breath, a stream of ink flames rolls over `tiles` (nearest first) */
    async breathe(piece: THREE.Object3D, tiles: THREE.Vector3[], onBurn: () => Promise<void>): Promise<void> {
        const baseYaw = piece.rotation.y;
        playAttackAction(piece);
        await this.turn(piece, facingYaw(piece.position, tiles[0]));
        await this.tw.wait(S(0.12));
        const mouthNode = findNode(piece, '_mouth');
        const mouth = mouthNode ? mouthNode.getWorldPosition(new THREE.Vector3()) : piece.position.clone().add(new THREE.Vector3(0, 0.7, 0));
        this.vfx()?.breathe(mouth, tiles[tiles.length - 1].clone().add(new THREE.Vector3(0, 0.3, 0)));
        await this.tw.wait(S(0.2));
        const burn = onBurn();
        await this.tw.wait(S(0.32));
        await burn;
        await this.turn(piece, baseYaw);
    }

    /** melee hit that doesn't finish the target: dart most of the way in, then back */
    async lunge(piece: THREE.Object3D, target: THREE.Vector3, onHit?: () => Promise<void>): Promise<void> {
        const start = piece.position.clone();
        const anticip = start.clone().lerp(target, -0.1), inPos = start.clone().lerp(target, 0.6);
        await this.tw.run(S(0.08), (t) => piece.position.copy(start).lerp(anticip, t));
        await this.tw.run(S(0.12), (t) => piece.position.copy(anticip).lerp(inPos, t), 'quad', 'in');
        const hit = onHit?.();
        await this.tw.run(S(0.25), (t) => piece.position.copy(inPos).lerp(start, t), 'sine', 'out');
        if (hit) await hit;
    }

    private async orbStrike(piece: THREE.Object3D, orb: THREE.Object3D, target: THREE.Vector3, onHit: () => Promise<void>): Promise<void> {
        const baseYaw = piece.rotation.y;
        await this.turn(piece, facingYaw(piece.position, target));
        const home = orb.position.clone();
        const parent = orb.parent!;
        const from = orb.getWorldPosition(new THREE.Vector3());
        const hitPoint = target.clone().add(new THREE.Vector3(0, 0.45, 0));
        const inFlight = 2.2;
        void this.scaleTo(orb, inFlight, S(0.12));
        await this.fly(orb, () => from, () => hitPoint, 0.3, 0.35, 'in');
        void this.tw.seq([() => this.scaleTo(orb, inFlight * 2, S(0.06)), () => this.scaleTo(orb, inFlight, S(0.18))]);
        const hit = onHit();
        await this.fly(orb, () => hitPoint, () => parent.localToWorld(home.clone()), 0.32, 0.25, 'out');
        const settle = this.scaleTo(orb, 1, S(0.12));
        orb.position.copy(home);
        await settle;
        await hit;
        await this.turn(piece, baseYaw);
    }

    private async dropStrike(piece: THREE.Object3D, drop: THREE.Object3D, target: THREE.Vector3, onHit: () => Promise<void>): Promise<void> {
        const anim = playerOf(piece);
        const idle = anim && !anim.has('attack') && anim.isPlaying() ? anim.current : null;
        if (idle) anim!.pause();
        const baseYaw = piece.rotation.y;
        await this.turn(piece, facingYaw(piece.position, target));
        const home = { p: drop.position.clone(), q: drop.quaternion.clone(), s: drop.scale.clone() };
        const size = drop.scale.clone();
        const scaleTo = (k: THREE.Vector3 | number, sec: number, trans: Trans = 'sine') => {
            const from = drop.scale.clone();
            const to = typeof k === 'number' ? size.clone().multiplyScalar(k) : k;
            return this.tw.run(S(sec), (t) => drop.scale.copy(from).lerp(to, t), trans);
        };
        for (const beat of [1.6, 2.2]) {
            await scaleTo(beat, 0.07, 'back');
            await scaleTo(beat * 0.75, 0.1);
        }
        const from = drop.getWorldPosition(new THREE.Vector3());
        const above = target.clone().add(new THREE.Vector3(0, 1.7, 0));
        const hitPoint = target.clone().add(new THREE.Vector3(0, 0.45, 0));
        void scaleTo(2.8, 0.4);
        await this.fly(drop, () => from, () => above, 0.4, 0.3, 'inOut');
        await scaleTo(4.2, 0.09, 'back');
        await scaleTo(3.2, 0.1);
        await scaleTo(4.6, 0.08, 'back');

        const p0 = drop.getWorldPosition(new THREE.Vector3()), s0 = drop.scale.clone();
        const sEnd = size.clone().multiply(new THREE.Vector3(2.5, 5.5, 2.5));
        await this.tw.run(S(0.07), (t) => {
            setWorld(drop, p0.clone().lerp(hitPoint, t * t));
            drop.scale.copy(s0).lerp(sEnd, t);
        });
        const hit = onHit();
        this.vfx()?.play('smoke', target);
        await scaleTo(size.clone().multiply(new THREE.Vector3(7, 0.4, 7)), 0.05);
        await scaleTo(size.clone().multiply(new THREE.Vector3(5, 0.05, 5)).multiplyScalar(0.01), 0.12);

        drop.position.copy(home.p); drop.quaternion.copy(home.q); drop.scale.copy(size).multiplyScalar(0.01);
        await scaleTo(1.4, 0.22);
        await scaleTo(1, 0.1);
        drop.scale.copy(home.s);
        await hit;
        await this.turn(piece, baseYaw);
        if (idle) { anim!.resume(); anim!.play(idle); }
    }

    private async bladeStrike(piece: THREE.Object3D, blade: THREE.Object3D, target: THREE.Vector3, kill: boolean, onHit: () => Promise<void>): Promise<void> {
        const baseYaw = piece.rotation.y;
        const start = piece.position.clone();
        const sheathed = pose(blade);
        const yaw0 = piece.rotation.y;
        const yaw = yaw0 + angleDifference(yaw0, facingYaw(start, target));
        const close = start.clone().lerp(target, 0.55);
        await Promise.all([
            this.tw.run(S(0.12), (t) => piece.position.copy(start).lerp(close, t), 'quad', 'out'),
            this.tw.run(S(0.12), (t) => { piece.rotation.y = yaw0 + (yaw - yaw0) * t; }, 'sine'),
        ]);
        const drawn = { p: sheathed.p.clone().add(new THREE.Vector3(0, 0.47, 0)), q: sheathed.q.clone(), s: sheathed.s.clone() };
        const windUp = bladePose(new THREE.Vector3(0.2, 1.05, 0.05), new THREE.Vector3(0.35, 0.9, -0.3), sheathed.s);
        const slashed = bladePose(new THREE.Vector3(-0.15, 0.8, 0.4), new THREE.Vector3(-0.6, -0.45, 0.65), sheathed.s);

        await this.blend(blade, sheathed, drawn, 0.1);
        await this.blend(blade, drawn, windUp, 0.14);
        await this.blend(blade, windUp, slashed, 0.07);
        const hit = onHit();
        await Promise.all([hit, this.blend(blade, slashed, slashed, 0.15)]);

        const sheathe = this.blend(blade, slashed, sheathed, 0.3);
        const turn = this.turn(piece, baseYaw);
        if (kill) return;
        const at = piece.position.clone();
        await this.tw.run(S(0.25), (t) => piece.position.copy(at).lerp(start, t), 'sine', 'out');
        await Promise.all([sheathe, turn]);
    }

    private blend(node: THREE.Object3D, a: Pose, b: Pose, seconds: number): Promise<void> {
        return this.tw.run(S(seconds), (t) => {
            node.position.copy(a.p).lerp(b.p, t);
            node.quaternion.copy(a.q).slerp(b.q, t);
            node.scale.copy(a.s).lerp(b.s, t);
        }, 'sine', 'inOut');
    }

    private fly(node: THREE.Object3D, from: () => THREE.Vector3, to: () => THREE.Vector3, seconds: number, arc: number, e: Ease): Promise<void> {
        return this.tw.run(S(seconds), (t) => setWorld(node, from().lerp(to(), t).add(new THREE.Vector3(0, Math.sin(t * Math.PI) * arc, 0))), 'sine', e);
    }

    private sweep(step: (t: number) => void, seconds: number, e: Ease): Promise<void> {
        return this.tw.run(S(seconds), step, 'sine', e);
    }

    private scaleTo(node: THREE.Object3D, k: number, seconds: number): Promise<void> {
        const from = node.scale.clone(), to = new THREE.Vector3(k, k, k);
        return this.tw.run(seconds, (t) => node.scale.copy(from).lerp(to, t));
    }

    turn(piece: THREE.Object3D, yaw: number): Promise<void> {
        const current = piece.rotation.y;
        const target = current + angleDifference(current, yaw);
        return this.tw.run(S(0.12), (t) => { piece.rotation.y = current + (target - current) * t; }, 'sine');
    }
}

interface Pose { p: THREE.Vector3; q: THREE.Quaternion; s: THREE.Vector3 }
const pose = (o: THREE.Object3D): Pose => ({ p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone() });

/** a blade with its guard at `guard` and the blade (local -Y) along `dir` */
function bladePose(guard: THREE.Vector3, dir: THREE.Vector3, s: THREE.Vector3): Pose {
    return { p: guard, q: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir.normalize()), s: s.clone() };
}

/** yaw that points the model's front (+Z) from `from` toward `to` */
export function facingYaw(from: THREE.Vector3, to: THREE.Vector3): number {
    return Math.atan2(to.x - from.x, to.z - from.z);
}

function setWorld(o: THREE.Object3D, world: THREE.Vector3): void {
    const p = world.clone();
    if (o.parent) { o.parent.updateMatrixWorld(true); o.parent.worldToLocal(p); }
    o.position.copy(p);
}

function playAttackAction(piece: THREE.Object3D): void {
    const anim = playerOf(piece);
    if (!anim || !anim.has('attack')) return;
    anim.resume();
    anim.play('attack');
    if (anim.has('idle')) anim.queue('idle');
}

const ARROW_MAT = new THREE.MeshBasicMaterial({ color: srgb(1, 0.85, 0.5) });
function buildArrow(): THREE.Object3D {
    const arrow = new THREE.Group();
    arrow.scale.setScalar(1.6);
    const part = (g: THREE.BufferGeometry, p: [number, number, number], r: [number, number, number]) => {
        const m = new THREE.Mesh(g, ARROW_MAT);
        m.position.set(...p);
        m.rotation.set(...r.map((d) => THREE.MathUtils.degToRad(d)) as [number, number, number]);
        arrow.add(m);
    };
    part(new THREE.CylinderGeometry(0.014, 0.014, 0.42, 4), [0, 0, 0], [90, 0, 0]);
    part(new THREE.CylinderGeometry(0, 0.045, 0.1, 4), [0, 0, -0.26], [-90, 0, 0]);
    part(new THREE.BoxGeometry(0.1, 0.012, 0.08), [0, 0, 0.17], [0, 0, 0]);
    part(new THREE.BoxGeometry(0.012, 0.1, 0.08), [0, 0, 0.17], [0, 0, 0]);
    return arrow;
}

const CHAIN_IRON = () => matte(0.85, 0.82, 0.74, 0.85);
function buildHook(): THREE.Object3D {
    return new THREE.Mesh(new THREE.CylinderGeometry(0, 0.12, 0.24, 4), CHAIN_IRON());
}

const LINK_SPACING = 0.13;
const MAX_LINKS = 48;

/** a chain of separate iron links, every other one turned 90° about the chain so they interlock */
class Chain {
    readonly mesh: THREE.InstancedMesh;
    constructor() {
        const r = (0.026 + 0.062) / 2, tube = (0.062 - 0.026) / 2;
        const geo = new THREE.TorusGeometry(r, tube, 4, 8).rotateX(Math.PI / 2); // Godot's torus lies in local XZ
        this.mesh = new THREE.InstancedMesh(geo, godotify(CHAIN_IRON()), MAX_LINKS);
        this.mesh.count = 0;
        this.mesh.frustumCulled = false;
    }

    set(from: THREE.Vector3, to: THREE.Vector3): void {
        const span = to.clone().sub(from);
        const length = span.length();
        const count = Math.min(MAX_LINKS, Math.max(0, Math.ceil(length / LINK_SPACING)));
        this.mesh.count = length > 0.02 ? count : 0;
        if (count === 0 || length <= 0.02) return;
        const dir = span.clone().divideScalar(length);
        const c = dir.clone().cross(UP);
        const side = c.lengthSq() < 1e-4 ? new THREE.Vector3(1, 0, 0) : c.normalize();
        const up = side.clone().cross(dir).normalize();
        const sag = Math.min(1, Math.max(0, 1.2 - length)) * 0.1;
        const m = new THREE.Matrix4();
        for (let i = 0; i < count; i++) {
            const t = (i + 0.5) / count;
            const pos = from.clone().addScaledVector(span, t).add(new THREE.Vector3(0, -Math.sin(t * Math.PI) * sag, 0));
            const u = i % 2 === 0 ? side : up;
            const normal = dir.clone().cross(u).normalize();
            m.makeBasis(dir.clone().multiplyScalar(1.35), normal, u).setPosition(pos);
            this.mesh.setMatrixAt(i, m);
        }
        this.mesh.instanceMatrix.needsUpdate = true;
    }

    dispose(): void {
        this.mesh.removeFromParent();
        this.mesh.geometry.dispose();
    }
}
