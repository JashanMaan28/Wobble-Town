import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { InstanceCuller } from './instcull';

/** 40 boxes in a row along x, from -390 to 390, coloured by index */
function row(): THREE.InstancedMesh {
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), 40);
    const m = new THREE.Matrix4();
    for (let i = 0; i < 40; i++) { im.setMatrixAt(i, m.makeTranslation(-390 + i * 20, 0, -50)); im.setColorAt(i, new THREE.Color(i / 40, 0, 0)); }
    return im;
}

function cam(x: number, lookX: number): THREE.PerspectiveCamera {
    const c = new THREE.PerspectiveCamera(60, 1, 0.1, 2000);
    c.position.set(x, 0, 0); c.lookAt(lookX, 0, -50); c.updateMatrixWorld();
    return c;
}

const xs = (im: THREE.InstancedMesh) => { const m = new THREE.Matrix4(), p = new THREE.Vector3(); return Array.from({ length: im.count }, (_, i) => { im.getMatrixAt(i, m); return Math.round(p.setFromMatrixPosition(m).x); }); };

describe('InstanceCuller', () => {
    it('draws only the instances in view, plus the ones near the player', () => {
        const im = row(), cl = new InstanceCuller();
        cl.add(im);
        const far = new THREE.Vector3(5000, 0, 5000);
        cl.update(cam(0, 0), far, 0.016);
        const seen = xs(im);
        expect(im.count).toBeGreaterThan(0);
        expect(im.count).toBeLessThan(40);
        for (const x of seen) expect(Math.abs(x)).toBeLessThan(120);
        // a player standing at the far end keeps the boxes around them too
        cl.update(cam(0.01, 0), new THREE.Vector3(390, 0, -50), 1);
        expect(xs(im)).toContain(390);
        expect(cl.stats.total).toBe(40);
    });

    it('keeps each instance with its own colour when it packs them', () => {
        const im = row(), cl = new InstanceCuller();
        cl.add(im);
        cl.update(cam(200, 200), new THREE.Vector3(5000, 0, 5000), 0.016);
        const c = new THREE.Color();
        xs(im).forEach((x, i) => { im.getColorAt(i, c); expect(c.r).toBeCloseTo((x + 390) / 20 / 40, 5); });
    });

    it('stops drawing past maxDist and leaves small meshes alone', () => {
        const im = row(), cl = new InstanceCuller();
        cl.add(im, 60);
        cl.update(cam(0, 0), new THREE.Vector3(5000, 0, 5000), 0.016);
        for (const x of xs(im)) expect(Math.hypot(x, 50)).toBeLessThan(62);
        const few = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 3);
        cl.add(few);
        cl.update(cam(500, 1000), new THREE.Vector3(5000, 0, 5000), 1);
        expect(few.count).toBe(3);
    });

    it('works for a mesh inside a moved group', () => {
        const g = new THREE.Group(); g.position.set(1000, 0, 0);
        const im = row(); g.add(im);
        const cl = new InstanceCuller();
        cl.add(im);
        cl.update(cam(1000, 1000), new THREE.Vector3(5000, 0, 5000), 0.016);
        expect(im.count).toBeGreaterThan(0);
        for (const x of xs(im)) expect(Math.abs(x)).toBeLessThan(120);
    });
});
