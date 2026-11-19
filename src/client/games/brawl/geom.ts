// Small vector helpers the simulation and the champions share.

import * as THREE from 'three';
import type { Aim, V3 } from './model';

const V = THREE.Vector3;

/** the way a yaw faces */
export const fwdOf = (yaw: number): V3 => new V(Math.sin(yaw), 0, Math.cos(yaw));
/** a point `y` above a fighter's feet (3 = the chest) */
export const chest = (f: { pos: V3 }, y = 3): V3 => f.pos.clone().add(new V(0, y, 0));
/** the horizontal part of a direction, as a unit vector */
export const flat = (v: V3): V3 => { const o = new V(v.x, 0, v.z); return o.lengthSq() < 1e-6 ? new V(0, 0, 1) : o.normalize(); };
export const faceAim = (f: { yaw: number }, A: Pick<Aim, 'flat'>): void => { if (A.flat) f.yaw = Math.atan2(A.flat.x, A.flat.z); };
export const rnd = (): number => Math.random() - 0.5;
