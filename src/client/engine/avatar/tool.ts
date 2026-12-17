// A job's tool in an avatar's hands while they work a shift (shared/jobs.ts): the Street Sweeper's broom, the Plaza
// Gardener's watering can or the Wobble Post Courier's parcel. The meshes are the town's (Sculta's jobtools.glb, handed
// over with setToolMaker, so the engine needn't know the town). Each pose bends the arms to hold it, and each stop plays
// a little action: the broom sweeps side to side and kicks up dust, the can tips and pours, the parcel is handed over
// and a new one comes out. When the shift ends the tool shrinks away with a puff.

import * as THREE from 'three';
import { ease, lerp } from '../math';
import type { AvatarMesh } from './build';

export type ToolKind = 'broom' | 'can' | 'parcel';

/** what's in someone's hands: kept on their Character (`tool`) */
export interface ToolState {
    kind: ToolKind;
    g: THREE.Object3D;
    /** seconds left of the stop's action (0: just holding it) */
    act: number;
    /** 0..1 grown in; counts down to 0 when put away */
    grow: number;
    away: boolean;
    /** the can's spout, the broom's bristles: where water and dust come from */
    tip: THREE.Object3D;
    bits: Bit[];
    spawn: number;
}
interface Bit { m: THREE.Mesh; v: THREE.Vector3; life: number; max: number }

let make: ((k: ToolKind) => THREE.Object3D | null) | null = null;
/** the town hands over its meshes for each tool (a fresh group each call) */
export function setToolMaker(f: (k: ToolKind) => THREE.Object3D | null): void { make = f; }

/** how long each stop's action lasts (seconds) */
export const TOOL_ACT: Record<ToolKind, number> = { broom: 1.6, can: 1.8, parcel: 1.2 };

let bitGeo: THREE.BufferGeometry | null = null;
const bitMats: Partial<Record<'water' | 'dust' | 'spark', THREE.Material>> = {};
function bitMat(k: 'water' | 'dust' | 'spark'): THREE.Material {
    return bitMats[k] ??= new THREE.MeshBasicMaterial({
        color: k === 'water' ? '#5fd0ff' : k === 'dust' ? '#e9dcc0' : '#ffe27a', transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false,
    });
}

/** pick up a tool (or put it away: null). Safe to call every frame with the same kind. */
export function setTool(h: { tool: ToolState | null }, kind: ToolKind | null): void {
    const t = h.tool;
    if (!kind) { if (t) t.away = true; return; }
    if (t && t.kind === kind) { t.away = false; return; }
    if (t) drop(t);
    const g = make?.(kind);
    if (!g) { h.tool = null; return; }
    // where the bristles and the spout are, in the tool's own space (Sculta's Z-up turned Y-up: its -y front is +z here)
    const tip = new THREE.Object3D();
    tip.position.set(...(kind === 'broom' ? [0, -5.2, 0] : kind === 'can' ? [0, -0.68, 1.9] : [0, 0, 0]) as [number, number, number]);
    g.add(tip);
    g.scale.setScalar(0.001);
    h.tool = { kind, g, act: 0, grow: 0, away: false, tip, bits: [], spawn: 0 };
}

/** a stop counted: sweep, water or hand over the parcel */
export function useTool(h: { tool: ToolState | null }): void {
    if (h.tool && !h.tool.away) h.tool.act = TOOL_ACT[h.tool.kind];
}

/** take it away now, bits and all (the character is going) */
export function clearTool(h: { tool: ToolState | null }): void { if (h.tool) { drop(h.tool); h.tool = null; } }

function drop(t: ToolState): void {
    t.g.parent?.remove(t.g);
    for (const b of t.bits) b.m.parent?.remove(b.m);
    t.bits.length = 0;
}

/** states the tool is drawn in (sitting, swimming, driving: it's tucked away) */
const SHOWN = new Set(['idle', 'walk', 'jump', 'fall', 'run', 'land']);

/** after animateAvatar and poseHeld: hold the tool, animate the action, and tidy away a finished one */
export function poseTool(h: { tool: ToolState | null; av: AvatarMesh }, st: string, dt: number, phoneOut: boolean): void {
    const t = h.tool;
    if (!t) return;
    const av = h.av;
    stepBits(t, dt, av.root.position.y);
    // put away (the shift ended): let the last action finish, then shrink it to nothing with a little puff
    if (t.away && t.act <= 0) {
        t.grow -= dt * 3.2;
        if (t.grow <= 0) {
            puff(t, av, 10, 'spark');
            drop(t); h.tool = null; return;
        }
    } else t.grow = Math.min(1, t.grow + dt * 3);
    const shown = SHOWN.has(st) && !phoneOut;
    t.g.visible = shown;
    if (!shown) return;
    // the broom and the can go in the right hand; the parcel is carried in front, in both arms
    const host = t.kind === 'parcel' ? av.body : av.armR;
    if (t.g.parent !== host) { t.g.parent?.remove(t.g); host.add(t.g); }
    const s = t.grow < 1 ? 1 - Math.pow(1 - Math.max(0.001, t.grow), 3) : 1;
    const f = ease(0.3, dt);
    const time = performance.now() / 1000;
    if (t.act > 0) t.act = Math.max(0, t.act - dt);
    const a = t.act > 0 ? 1 - t.act / TOOL_ACT[t.kind] : -1;   // 0..1 through the action, -1 when just holding
    const walking = st === 'walk' || st === 'run';

    if (t.kind === 'broom') {
        // held out in front, angled down so the bristles reach the ground ahead; the left hand joins lower on the handle
        const sweep = a >= 0 ? Math.sin(a * Math.PI * 5) * Math.sin(a * Math.PI) : 0;
        av.armR.rotation.x = lerp(av.armR.rotation.x, walking ? -0.45 : -0.62, f);
        av.armR.rotation.z = lerp(av.armR.rotation.z, 0.42 + sweep * 0.2, f * 1.6);
        av.armL.rotation.x = lerp(av.armL.rotation.x, -0.95, f);
        av.armL.rotation.z = lerp(av.armL.rotation.z, -0.55 + sweep * 0.16, f * 1.6);
        t.g.position.set(0.15, -1.85, 0.25);
        t.g.rotation.set(-0.62 + (walking ? Math.sin(time * 9) * 0.05 : 0) - Math.abs(sweep) * 0.12, 0, -0.3 + sweep * 0.28);
        t.g.scale.setScalar(0.62 * s);
        if (a >= 0) { t.spawn -= dt; if (t.spawn <= 0) { t.spawn = 0.06; puff(t, av, 2, 'dust'); } }
    } else if (t.kind === 'can') {
        // swinging at the side by its handle; at a stop it comes up in front and tips, pouring from the rose
        const pour = a >= 0 ? Math.min(1, a * 4, (1 - a) * 4) : 0;
        av.armR.rotation.x = lerp(av.armR.rotation.x, -0.2 - pour * 1.15 + (walking ? 0 : Math.sin(time * 2) * 0.04), f);
        av.armR.rotation.z = lerp(av.armR.rotation.z, 0.12 - pour * 0.15, f);
        t.g.position.set(0, -2.05, 0);
        // level with the ground whatever the arm does, then tipped forward to pour
        t.g.rotation.set(-av.armR.rotation.x + pour * 0.95, 0, 0);
        t.g.scale.setScalar(0.9 * s);
        if (pour > 0.6) { t.spawn -= dt; if (t.spawn <= 0) { t.spawn = 0.025; drip(t, av); } }
    } else {
        // carried in both arms at the chest; at a stop it's held out, handed over (it shrinks away) and a new one appears
        const give = a >= 0 ? Math.min(1, a * 3) : 0;
        const gone = a >= 0 ? Math.max(0, Math.min(1, (a - 0.35) * 4)) : 0;
        const back = a >= 0 ? Math.max(0, Math.min(1, (a - 0.7) * 3.4)) : 1;
        const reach = give * (1 - back);
        for (const [arm, side] of [[av.armR, 1], [av.armL, -1]] as const) {
            arm.rotation.x = lerp(arm.rotation.x, -1.15 - reach * 0.35, f * 1.5);
            arm.rotation.z = lerp(arm.rotation.z, side * -0.28, f);
        }
        t.g.position.set(0, 2.6 + (walking ? Math.abs(Math.sin(time * 9)) * 0.08 : 0), 1.55 + reach * 0.9);
        t.g.rotation.set(0, Math.sin(time * 1.3) * 0.04, 0);
        const handed = a >= 0 ? (gone < 1 ? 1 - gone : back) : 1;
        t.g.scale.setScalar(1.05 * s * Math.max(0.001, handed));
        if (a >= 0 && gone > 0.95 && t.spawn >= 0) { puff(t, av, 8, 'spark'); t.spawn = -1; }
        if (a < 0) t.spawn = 0;
    }
}

const tmp = new THREE.Vector3();

/** a few bits flung from the tool's tip (dust for the broom, sparkles when something's done) */
function puff(t: ToolState, av: AvatarMesh, n: number, k: 'dust' | 'spark'): void {
    const scene = av.root.parent;
    if (!scene) return;
    (k === 'spark' ? t.g : t.tip).getWorldPosition(tmp);
    for (let i = 0; i < n; i++) {
        const m = new THREE.Mesh(bitGeo ??= new THREE.IcosahedronGeometry(0.16, 0), bitMat(k));
        m.position.copy(tmp);
        const sp = k === 'spark' ? 5 : 2.2;
        t.bits.push({ m, v: new THREE.Vector3((Math.random() - 0.5) * sp, Math.random() * sp * 0.8 + 0.6, (Math.random() - 0.5) * sp), life: 0, max: k === 'spark' ? 0.55 : 0.7 });
        scene.add(m);
    }
}

/** a drop of water from the can's rose */
function drip(t: ToolState, av: AvatarMesh): void {
    const scene = av.root.parent;
    if (!scene) return;
    t.tip.getWorldPosition(tmp);
    const m = new THREE.Mesh(bitGeo ??= new THREE.IcosahedronGeometry(0.16, 0), bitMat('water'));
    m.position.copy(tmp).add(new THREE.Vector3((Math.random() - 0.5) * 0.35, 0, (Math.random() - 0.5) * 0.35));
    m.scale.setScalar(0.7);
    const yaw = av.root.rotation.y;
    t.bits.push({ m, v: new THREE.Vector3(Math.sin(yaw) * 1.6, -1, Math.cos(yaw) * 1.6), life: 0, max: 0.9 });
    scene.add(m);
}

function stepBits(t: ToolState, dt: number, floor: number): void {
    for (let i = t.bits.length - 1; i >= 0; i--) {
        const b = t.bits[i]!;
        b.life += dt;
        b.v.y -= 14 * dt;
        b.m.position.addScaledVector(b.v, dt);
        const k = 1 - b.life / b.max;
        b.m.scale.setScalar(Math.max(0.05, k) * (b.m.material === bitMats.water ? 0.7 : 1));
        if (b.life >= b.max || b.m.position.y < floor) { b.m.parent?.remove(b.m); t.bits.splice(i, 1); }
    }
}
