// Unit portraits for the HUD: a snapshot of a unit's own model (its boxes, or its modelled art once loaded), framed
// on its face and upper body. Drawn with the engine's thumbnail renderer and queued like avatar headshots.

import { useEffect, useState } from 'react';
import * as THREE from 'three';
import { MaterialLib } from '../../../engine';
import { theApp } from '../../../ui/app';
import { useThumb } from '../../../ui/common/thumbs';
import type { UnitDef } from '../core/defs';
import { loadUnitArt, setLevelParts, unitArtLoaded, unitModel } from './models';

/** pixels on a side: big enough for the largest face on a sharp screen */
const SIZE = 160;
const FOV = 30;
let lib: MaterialLib | null = null;

/** grow `box` by the meshes under `o` that would be drawn */
function visibleBox(o: THREE.Object3D, box: THREE.Box3): void {
    if (!o.visible) return;
    if ((o as THREE.Mesh).isMesh) {
        const m = o as THREE.Mesh;
        m.geometry.computeBoundingBox();
        box.union(m.geometry.boundingBox!.clone().applyMatrix4(m.matrixWorld));
    }
    for (const c of o.children) visibleBox(c, box);
}

/** draw a unit's portrait as a PNG data URL */
function drawPortrait(def: UnitDef): string {
    lib ??= new MaterialLib();
    const m = unitModel(lib, def);
    setLevelParts(m, 0);   // a modelled unit in its first outfit
    // only the figure: no disc, range ring, pips, aura, tree or companion
    const body = m.body;
    body.removeFromParent();
    body.rotation.y = -0.3;
    body.updateMatrixWorld(true);
    // the head (and a box unit's hair on top of it), counting only what shows: a modelled head holds every level's
    // beard or hat, most of them hidden
    const hb = new THREE.Box3();
    for (const n of [`${def.id}_head`, 'head', 'head_hair']) {
        const o = body.getObjectByName(n);
        if (o) visibleBox(o, hb);
    }
    const head = !hb.isEmpty();
    if (!head) visibleBox(body, hb);
    const h = hb.max.y - hb.min.y;
    // the head near the top, the chest and shoulders below it
    const view = h * (head ? 2.3 : 0.6);
    const at = new THREE.Vector3((hb.min.x + hb.max.x) / 2, head ? hb.max.y + h * 0.2 - view / 2 : hb.max.y - view / 2, (hb.min.z + hb.max.z) / 2);
    const dist = view / 2 / Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const eye = at.clone().add(new THREE.Vector3(0, h * 0.15, dist));
    return theApp().engine.thumbnails.object(body, eye, at, SIZE, FOV).toDataURL();
}

/** units whose modelled art has loaded or failed (a failed one is drawn from boxes) */
const settled = new Set<string>();

/** a unit's portrait, or null while it's being drawn (a modelled unit is drawn once its art is in) */
export function useUnitPortrait(def: UnitDef): string | null {
    const [, bump] = useState(0);
    const ready = !def.look.model || unitArtLoaded(def.id) || settled.has(def.id);
    useEffect(() => {
        if (ready) return;
        let alive = true;
        void loadUnitArt(def).then(() => { settled.add(def.id); if (alive) bump((n) => n + 1); });
        return () => { alive = false; };
    }, [def, ready]);
    return useThumb(ready ? `dfu:${def.id}` : 'dfu:none', () => (ready ? drawPortrait(def) : ''));
}
