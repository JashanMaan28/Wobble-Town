// Materials for world boxes. Each knows its texture tile size (studs per repeat) for world-space UVs.
// A MaterialLib is owned by a scene and frees everything it made in dispose().

import * as THREE from 'three';
import type { TiledMaterial } from './world';

export interface MatOpts {
    rough?: number;
    metal?: number;
    map?: THREE.Texture | null;
    /** studs per texture repeat */
    tile?: number;
    /** see-through (0..1) */
    opacity?: number;
    emissive?: string;
    /** emissive intensity */
    ei?: number;
    /** never casts a shadow (paint, glass, small things) */
    noShadow?: boolean;
}

export type StdMat = THREE.MeshStandardMaterial & TiledMaterial;

export function mat(color: string, o: MatOpts = {}): StdMat {
    const m = new THREE.MeshStandardMaterial({
        color, roughness: o.rough ?? 0.65, metalness: o.metal ?? 0, map: o.map || null,
        transparent: !!o.opacity, opacity: o.opacity ?? 1, emissive: o.emissive || '#000000', emissiveIntensity: o.ei ?? 1,
    }) as StdMat;
    m.userData.tile = o.tile || 8;
    if (o.noShadow) m.userData.noShadow = true;
    if (o.opacity) m.depthWrite = false;
    return m;
}

export class MaterialLib {
    private cache = new Map<string, StdMat>();
    private extra: { dispose(): void }[] = [];

    /** a shared material for this colour and options */
    get(color: string, o?: MatOpts): StdMat {
        const k = color + '|' + (o ? keyOf(o) : '');
        let m = this.cache.get(k);
        if (!m) { m = mat(color, o); this.cache.set(k, m); }
        return m;
    }

    /** keep something (a texture, a one-off material) to free with the library */
    own<T extends { dispose(): void }>(x: T): T { this.extra.push(x); return x; }

    dispose(): void {
        for (const m of this.cache.values()) m.dispose();
        for (const x of this.extra) x.dispose();
        this.cache.clear(); this.extra.length = 0;
    }
}

function keyOf(o: MatOpts): string {
    return [o.rough, o.metal, o.map ? o.map.uuid : '', o.tile, o.opacity, o.emissive, o.ei, o.noShadow ? 1 : 0].join(',');
}
