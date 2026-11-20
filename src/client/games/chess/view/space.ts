// Coord ↔ world (CAG's BoardSpace): 1 tile = 1 unit, tile tops at y = 0, White's side toward +Z (rank Y maps to -Z).
// The view only needs a stadium's shape and a seeded random source, so these are small interfaces the rules'
// own classes satisfy.

import * as THREE from 'three';

export interface XY { readonly x: number; readonly y: number }

/** what the view reads from a stadium */
export interface BoardShape {
    readonly width: number;
    readonly height: number;
    /** a stadium tile (not a void) */
    contains(c: XY): boolean;
    /** an obstacle stands on it */
    isObstacle(c: XY): boolean;
    /** void and obstacle counts (the realm's random layout is seeded from them) */
    readonly voidCount: number;
    readonly obstacleCount: number;
}

/** CAG's SeededRandom as the view uses it */
export interface Rng {
    next(min: number, maxExclusive: number): number;
    pick<T>(items: readonly T[]): T;
}

export function toWorld(c: XY, out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(c.x + 0.5, 0, -(c.y + 0.5));
}

export function toCoord(p: THREE.Vector3): { x: number; y: number } {
    return { x: Math.floor(p.x), y: Math.floor(-p.z) };
}

export function center(s: { width: number; height: number }, out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(s.width / 2, 0, -s.height / 2);
}

/** Godot's rotation_degrees (Euler YXZ) */
export function rotDeg(o: THREE.Object3D, x: number, y: number, z: number): void {
    o.rotation.set(THREE.MathUtils.degToRad(x), THREE.MathUtils.degToRad(y), THREE.MathUtils.degToRad(z), 'YXZ');
}
