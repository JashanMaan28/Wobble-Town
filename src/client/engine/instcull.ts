// Culling for big instanced meshes. Three.js culls an InstancedMesh as a whole: if one tree of the town's hundred is in
// view, all hundred are drawn (and drawn again into the shadow map). This keeps each mesh's full list of instances and,
// a few times a second (or when the camera has moved enough), packs only the ones worth drawing to the front and sets
// `count`: those inside the view and not too far away, plus everything near the player (whose shadows can fall into
// view from behind the camera). Draw calls stay the same; triangles drop to what you can see.

import * as THREE from 'three';

interface Entry {
    im: THREE.InstancedMesh;
    /** every instance's matrix and colour, as built */
    mats: Float32Array;
    cols: Float32Array | null;
    /** every instance's bounding sphere in the world: x, y, z, r */
    spheres: Float32Array;
    total: number;
    /** farther than this from the camera and it isn't drawn */
    maxDist: number;
}

const _m = new THREE.Matrix4(), _s = new THREE.Sphere(), _pv = new THREE.Matrix4();

export class InstanceCuller {
    private list: Entry[] = [];
    private frustum = new THREE.Frustum();
    private lastPos = new THREE.Vector3(1e9, 0, 0);
    private lastDir = new THREE.Vector3();
    private dir = new THREE.Vector3();
    private wait = 0;
    /** instances drawn and kept after the last update (for the admin's numbers and the tests) */
    readonly stats = { drawn: 0, total: 0 };

    /** cull this mesh from now on (call once its matrices and colours are set) */
    add(im: THREE.InstancedMesh, maxDist = Infinity): void {
        const total = im.count;
        if (total < 8) return;   // not worth it
        const geo = im.geometry;
        if (!geo.boundingSphere) geo.computeBoundingSphere();
        const bs = geo.boundingSphere!, spheres = new Float32Array(total * 4);
        im.updateWorldMatrix(true, false);
        for (let i = 0; i < total; i++) {
            im.getMatrixAt(i, _m);
            _m.premultiply(im.matrixWorld);
            _s.copy(bs).applyMatrix4(_m);
            spheres[i * 4] = _s.center.x; spheres[i * 4 + 1] = _s.center.y; spheres[i * 4 + 2] = _s.center.z; spheres[i * 4 + 3] = _s.radius;
        }
        const cols = im.instanceColor ? (im.instanceColor.array as Float32Array).slice(0, total * 3) : null;
        this.list.push({ im, mats: (im.instanceMatrix.array as Float32Array).slice(0, total * 16), cols, spheres, total, maxDist });
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.wait = 0;
    }

    /** forget a mesh (it was taken out of the scene) */
    remove(im: THREE.InstancedMesh): void { this.list = this.list.filter((e) => e.im !== im); }

    /** every frame: re-pack what's worth drawing when the camera has moved or turned enough, or now and then */
    update(camera: THREE.Camera, focus: THREE.Vector3, dt: number, near = 45): void {
        if (!this.list.length) return;
        camera.getWorldDirection(this.dir);
        this.wait -= dt;
        const moved = camera.position.distanceToSquared(this.lastPos) > 2.25 || this.dir.dot(this.lastDir) < 0.9985;
        if (!moved && this.wait > 0) return;
        if (!moved && this.wait > -0.5) return;   // still: once every half second is plenty (things around may change)
        this.wait = 0.12;
        this.lastPos.copy(camera.position); this.lastDir.copy(this.dir);
        camera.updateMatrixWorld();
        _pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        this.frustum.setFromProjectionMatrix(_pv);
        const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z, fx = focus.x, fz = focus.z, near2 = near * near;
        let drawn = 0, total = 0;
        for (const e of this.list) {
            const { im, mats, cols, spheres } = e, dst = im.instanceMatrix.array as Float32Array, cdst = im.instanceColor?.array as Float32Array | undefined;
            const max2 = e.maxDist * e.maxDist;
            let n = 0;
            for (let i = 0; i < e.total; i++) {
                const x = spheres[i * 4]!, y = spheres[i * 4 + 1]!, z = spheres[i * 4 + 2]!, r = spheres[i * 4 + 3]!;
                const dfx = x - fx, dfz = z - fz;
                let keep = dfx * dfx + dfz * dfz < near2 + r * r;
                if (!keep) {
                    const dx = x - cx, dy = y - cy, dz = z - cz;
                    if (dx * dx + dy * dy + dz * dz > max2) continue;
                    _s.center.set(x, y, z); _s.radius = r;
                    keep = this.frustum.intersectsSphere(_s);
                }
                if (!keep) continue;
                dst.set(mats.subarray(i * 16, i * 16 + 16), n * 16);
                if (cols && cdst) cdst.set(cols.subarray(i * 3, i * 3 + 3), n * 3);
                n++;
            }
            im.count = n;
            im.instanceMatrix.clearUpdateRanges(); im.instanceMatrix.addUpdateRange(0, n * 16); im.instanceMatrix.needsUpdate = true;
            if (im.instanceColor && cols) { im.instanceColor.clearUpdateRanges(); im.instanceColor.addUpdateRange(0, n * 3); im.instanceColor.needsUpdate = true; }
            drawn += n; total += e.total;
        }
        this.stats.drawn = drawn; this.stats.total = total;
    }
}
