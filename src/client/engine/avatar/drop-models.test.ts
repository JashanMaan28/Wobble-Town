import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { dropRig } from './drop-motion';
import { SHOP_ITEMS } from '../../../shared/shop';
import { GROUP_LOOK, PKG_PARTS } from './models';

interface Bundle {
    nodes: { name: string; mesh: number }[];
    meshes: { primitives: { attributes: { POSITION: number }; material: number }[] }[];
    materials: { name: string }[];
    accessors: { count: number; min: number[]; max: number[] }[];
}

const files = await import('node:' + 'fs') as { readFileSync(path: URL): Uint8Array; existsSync(path: URL): boolean };
const project = new URL('../../../../', import.meta.url);
function bundle(category: string): Bundle {
    const bytes = files.readFileSync(new URL(`public/avatar/plus/${category}.glb`, project));
    const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(header.getUint32(8, true)).toBe(bytes.length);
    return JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + header.getUint32(12, true))));
}

describe('Sculta avatar bundles', () => {
    it('hinges both wing sets and the wheel separately from their fixed mounts', () => {
        const data = bundle('back');
        for (const [id, moving, fixed] of [['rng_wings', 'wingL_', 'wings_clasp'], ['rng_cardwings', 'cardR_', 'cards_bar'], ['rng_prizewheel', 'wheel_', 'prize_stand']] as const) {
            const root = new THREE.Group();
            const rig = dropRig(id, root, 0, (parent, mesh) => { parent.add(mesh); return mesh; }, (_, make) => make());
            const parts = data.nodes.filter(node => node.name.startsWith(id + '__')).map(node => {
                const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
                mesh.material.name = data.materials[data.meshes[node.mesh]!.primitives[0]!.material]!.name;
                rig({ group: 'fixed', geo: mesh.geometry, map: null, src: mesh.material }, mesh);
                return mesh;
            });
            root.updateMatrixWorld(true);
            const mount = parts.find(part => part.material.name === fixed)!;
            const movingParts = parts.filter(part => part.material.name.startsWith(moving));
            expect(movingParts.length).toBeGreaterThan(1);
            expect(mount.parent).toBe(root.children[0]);
            for (const part of movingParts) {
                expect(part.parent).not.toBe(mount.parent);
                expect(part.parent).toBe(movingParts[0]!.parent);
                expect(part.matrixWorld.elements.every(Number.isFinite)).toBe(true);
            }
        }
    });

    for (const category of ['hat', 'face', 'neck', 'shoulder', 'back', 'pkg']) {
        it(`ships every ${category} including the exclusive drops`, () => {
            const data = bundle(category);
            for (const item of SHOP_ITEMS.filter(entry => entry.slot === (category === 'face' ? 'faceAcc' : category))) {
                const nodes = data.nodes.filter(node => node.name.startsWith(item.id + '__'));
                expect(nodes.length, item.id).toBeGreaterThan(0);
                if (!item.drop) continue;
                expect(files.existsSync(new URL(`art/sculta/avatar/${category}/${item.id}.sculta`, project)), item.id).toBe(true);
                if (category === 'pkg') {
                    const joints = nodes.map(node => node.name.split('__')[1]);
                    for (const joint of PKG_PARTS) if (joint !== 'hat' || item.id === 'rng_starchild') expect(joints, item.id).toContain(joint);
                }
                for (const node of nodes) {
                    const bits = node.name.split('__');
                    expect(bits.length).toBe(category === 'pkg' ? 3 : 2);
                    expect(Object.keys(GROUP_LOOK), node.name).toContain(bits.at(-1)!.replace(/\d+$/, ''));
                    for (const primitive of data.meshes[node.mesh]!.primitives) {
                        const positions = data.accessors[primitive.attributes.POSITION]!;
                        expect(positions.count, node.name).toBeGreaterThan(2);
                        expect([...positions.min, ...positions.max].every(Number.isFinite), node.name).toBe(true);
                        expect(data.materials[primitive.material], node.name).toBeDefined();
                    }
                }
            }
        });
    }
});
