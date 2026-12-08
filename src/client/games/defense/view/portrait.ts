// Unit portraits for the HUD: the unit's own model (its file, or its boxes) at level 0, framed on its head and
// chest, rendered once offscreen and kept as an image URL. A unit needs nothing to get one.

import * as THREE from 'three';
import { MaterialLib } from '../../../engine';
import type { UnitDef } from '../core/defs';
import { loadUnitArt, setLevelParts, unitModel } from './models';

const SIZE = 160;
const urls = new Map<string, string>();
const pending = new Map<string, Promise<string | null>>();
let kit: { r: THREE.WebGLRenderer; scene: THREE.Scene; cam: THREE.PerspectiveCamera; lib: MaterialLib } | null = null;

function setup(): NonNullable<typeof kit> {
    if (kit) return kit;
    const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    r.setSize(SIZE, SIZE);
    r.setClearColor(0x000000, 0);
    r.outputColorSpace = THREE.SRGBColorSpace;
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight('#ffffff', '#8a7a6a', 2.2));
    const key = new THREE.DirectionalLight('#ffffff', 2.4);
    key.position.set(3, 5, 6);
    scene.add(key);
    kit = { r, scene, cam: new THREE.PerspectiveCamera(24, 1, 0.1, 100), lib: new MaterialLib() };
    return kit;
}

/** the cached portrait, if it has been drawn */
export const portraitNow = (id: string): string | null => urls.get(id) ?? null;

/** draw (once) and return a unit's portrait as an image URL; null where WebGL isn't there */
export function portrait(def: UnitDef): Promise<string | null> {
    const have = urls.get(def.id);
    if (have) return Promise.resolve(have);
    let p = pending.get(def.id);
    if (!p) {
        p = loadUnitArt(def).then(() => {
            try {
                const url = draw(def);
                urls.set(def.id, url);
                return url;
            } catch (err) {
                console.warn(`defense: no portrait for ${def.id}`, err);
                return null;
            }
        });
        pending.set(def.id, p);
    }
    return p;
}

function draw(def: UnitDef): string {
    const { r, scene, cam, lib } = setup();
    const m = unitModel(lib, def);
    setLevelParts(m, 0);
    // only the character: no disc, range ring, pips, tree or companion
    for (const c of m.root.children) c.visible = c === m.body;
    m.root.updateMatrixWorld(true);
    scene.add(m.root);
    const box = new THREE.Box3();
    const ws = new THREE.Vector3();
    // props hidden at rest are scaled to nothing: leave them out, or they pull the frame towards them
    m.body.traverse((o) => { if ((o as THREE.Mesh).isMesh && visibleUp(o) && o.getWorldScale(ws).length() > 0.05) box.expandByObject(o); });
    const size = box.getSize(new THREE.Vector3());
    // head and chest: the top ~55% of the figure
    const top = box.max.y, h = Math.max(0.5, size.y * 0.55);
    const cy = top - h / 2;
    const dist = (h * 0.62) / Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    const cx = (box.min.x + box.max.x) / 2;
    cam.position.set(cx + dist * 0.22, cy + h * 0.06, box.max.z + dist);
    cam.lookAt(cx, cy, (box.min.z + box.max.z) / 2);
    r.render(scene, cam);
    const url = r.domElement.toDataURL('image/png');
    scene.remove(m.root);
    for (const a of m.anims.values()) a.dispose();
    return url;
}

function visibleUp(o: THREE.Object3D): boolean {
    for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false;
    return true;
}
