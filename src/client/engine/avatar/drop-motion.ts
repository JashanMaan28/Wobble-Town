import * as THREE from 'three';
import type { ModelPart } from './models';
import { addRiftSwirl, type DropAdd, type DropMat } from './procedural';

type Pivot = [number, number, number];
type Pose = (group: THREE.Group, seconds: number) => void;
const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)');

class Joint extends THREE.Group {
    constructor(private anchor: Pivot, private pose: Pose) { super(); }
    override updateMatrix(): void {
        this.position.set(...this.anchor);
        this.pose(this, reduced && reduced.matches ? 0 : performance.now() * 0.001);
        super.updateMatrix();
    }
}

export function dropRig(id: string, parent: THREE.Object3D, lift: number, add: DropAdd, mat: DropMat) {
    const root = new THREE.Group();
    root.position.y = lift;
    parent.add(root);
    const joints = new Map<string, Joint>();
    const joint = (key: string, pivot: Pivot, pose: Pose, host: THREE.Group = root) => {
        let group = joints.get(key);
        if (!group) {
            group = new Joint(pivot, pose);
            host.add(group);
            joints.set(key, group);
        }
        return group;
    };
    if (id === 'rng_rift') {
        const ring = joint('ring', [0, 3.5, -1], (group, time) => { group.rotation.z = Math.sin(time * 0.8) * 0.09; });
        addRiftSwirl(ring, add, mat);
    }
    return (part: ModelPart, mesh: THREE.Mesh) => {
        const tag = part.tag, material = part.src?.name ?? '';
        const attach = (key: string, pivot: Pivot, pose: Pose, host = root) => {
            mesh.position.set(...pivot).negate();
            return add(joint(key, pivot, pose, host), mesh);
        };
        if (id === 'rng_rift') {
            mesh.position.set(0, -3.5, 1);
            return add(joints.get('ring')!, mesh);
        }
        if (id === 'rng_halo' || id === 'rng_dicehalo' || id === 'rng_starchild') {
            return attach('orbit', [0, 0, 0], (group, time) => {
                group.position.y = Math.sin(time * 1.9) * 0.05;
                group.rotation.y = time * (id === 'rng_halo' ? 0.24 : id === 'rng_dicehalo' ? 0.58 : 1.3);
            });
        }
        if (id === 'rng_crown' && tag?.endsWith('9')) return attach('die', [0, 1.84, 0.68], (group, time) => { group.rotation.z = 0.17 * Math.sin(time * 2); });
        if (id === 'rng_oddsmaker' && tag?.endsWith('9')) return attach('cord', [0.62, 2.445, -0.12], (group, time) => { group.rotation.x = 0.26 * Math.sin(time * 3); });
        if (id === 'rng_fortunekitty' && (tag === 'fixed2' || tag === 'fixed3')) return attach('paw', [1.72, 4.43, 0.09], (group, time) => { group.rotation.x = 0.18 + 0.34 * Math.sin(time * 4); });
        if (['rng_dicedrone', 'rng_pocketmoon', 'rng_raincloud', 'rng_wisp'].includes(id)) {
            const float = joint('float', [0, 0, 0], (group, time) => { group.position.y = 0.085 * Math.sin(time * 2.4); });
            if (id === 'rng_dicedrone' && (tag === 'fixed3' || tag === 'fixed4')) {
                const side = tag === 'fixed3' ? -1 : 1;
                return attach(tag, [1.5 + side * 0.28, 5.66, -0.056], (group, time) => { group.rotation.y = side * time * 14; }, float);
            }
            if (id === 'rng_pocketmoon') return attach('moon', [1.58, 4.98, 0], (group, time) => { group.rotation.z = 0.1 * Math.sin(time * 1.7); }, float);
            if (id === 'rng_wisp' && tag === 'glow2') return attach('sparks', [1.5, 4.95, 0], (group, time) => { group.rotation.y = time * 1.5; }, float);
            if (id === 'rng_raincloud' && tag === 'glow') return attach('rain', [0, 0, 0], (group, time) => { group.position.y = 0.055 * Math.cos(time * 5); }, float);
            return add(float, mesh);
        }
        if (id === 'rng_auroracape' && !material.startsWith('cape_clasp')) return attach('cape', [0, 4, -0.55], (group, time) => { group.rotation.x = 0.07 * (1 + Math.sin(time * 1.6)); });
        if (id === 'rng_prizewheel') {
            if (material.startsWith('wheel_')) return attach('wheel', [0, 3.25, -1.1], (group, time) => { group.rotation.z = time * 0.52; });
            if (material.startsWith('pointer_')) return attach('pointer', [0, 4.78, -1.1], (group, time) => { group.rotation.z = 0.12 * Math.max(0, Math.cos(time * 0.52 * 12)) ** 8; });
        }
        if (id === 'rng_wings' || id === 'rng_cardwings') {
            const side = /^(wing|card)L_/.test(material) ? 1 : /^(wing|card)R_/.test(material) ? -1 : 0;
            const cards = id === 'rng_cardwings';
            if (side) return attach(String(side), [side * (cards ? 0.5 : 0.32), cards ? 3.5 : 3.6, -0.8], (group, time) => {
                group.rotation.y = side * (0.09 + (cards ? 0.08 : 0.16) * Math.sin(time * 2.25));
            });
        }
        return add(root, mesh);
    };
}
