import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Actor, clipsByActor, restPose } from './anim';

const clip = (name: string, tracks: THREE.KeyframeTrack[]): THREE.AnimationClip => new THREE.AnimationClip(name, -1, tracks);
const pos = (node: string, ...v: number[]): THREE.VectorKeyframeTrack => new THREE.VectorKeyframeTrack(`${node}.position`, v.map((_, i) => i).filter((i) => i % 3 === 0).map((i) => i / 3), v);

describe('unit animation', () => {
    it('sorts clips by actor and makes the actor\'s own moves relative to where it stands', () => {
        const rest = new THREE.Vector3(2, 0, -3);
        const byActor = clipsByActor([
            clip('aj.summon', [pos('aj', 2, 3, -3, 2, 0, -3), pos('aj_torso', 0, 1, 0, 0, 1, 0)]),
            clip('harry.idle', [pos('harry_torso', 0, 1, 0, 0, 1.1, 0)]),
            clip('stray', []),
        ], (a) => (a === 'aj' ? rest : new THREE.Vector3()));
        expect([...byActor.keys()].sort()).toEqual(['aj', 'harry']);
        const summon = byActor.get('aj')!.get('summon')!;
        expect(Array.from(summon.tracks[0]!.values)).toEqual([0, 3, 0, 0, 0, 0]);   // relative to its spot
        expect(Array.from(summon.tracks[1]!.values)).toEqual([0, 1, 0, 0, 1, 0]);   // parts are left alone
        expect(byActor.get('harry')!.has('idle')).toBe(true);
    });

    it('plays a one-shot clip over the idle and goes back to it', () => {
        const root = new THREE.Group(); root.name = 'aj';
        const torso = new THREE.Object3D(); torso.name = 'aj_torso'; root.add(torso);
        const clips = clipsByActor([
            clip('aj.idle', [pos('aj_torso', 0, 0, 0, 0, 0, 0)]),
            clip('aj.attack', [pos('aj_torso', 0, 0, 0, 0, 0, -1, 0, 0, 0)]),
        ], () => null).get('aj')!;
        const a = new Actor(root, clips);
        expect(a.has('attack')).toBe(true);
        expect(a.has('summon')).toBe(false);
        a.play('attack', 0);
        a.update(1);
        expect(torso.position.z).toBeCloseTo(-1);
        a.update(1.5);   // past the end: back to idle
        a.update(0.5);
        expect(torso.position.z).toBeCloseTo(0);
        a.dispose();
    });

    it('loops the summoned state, plays its variants, and never lets a shot cut into a jump', () => {
        const root = new THREE.Group(); root.name = 'aj';
        const torso = new THREE.Object3D(); torso.name = 'aj_torso'; root.add(torso);
        const at = (z: number, len = 1): THREE.VectorKeyframeTrack => new THREE.VectorKeyframeTrack('aj_torso.position', [0, len], [0, 0, z, 0, 0, z]);
        const clips = clipsByActor([
            clip('aj.idle', [at(0)]),
            clip('aj.summon', [at(5)]),
            clip('aj.summoned', [at(5)]),
            clip('aj.attack', [at(1)]),
            clip('aj.summoned_attack', [at(6, 0.2)]),
        ], () => null).get('aj')!;
        const a = new Actor(root, clips);
        a.play('summon', 0);
        a.setState('summoned');
        a.update(0.5);
        a.play('attack', 0);        // mid-jump: skipped
        a.update(0.1);
        expect(torso.position.z).toBeCloseTo(5);
        a.update(1);                // the jump ends: the summoned loop holds him out front
        a.update(0.5);
        expect(torso.position.z).toBeCloseTo(5);
        a.play('attack', 0);        // out front, the summoned variant plays
        a.update(0.1);
        expect(torso.position.z).toBeCloseTo(6);
        a.setState('idle', 0);      // waits for the shot, then fades to idle
        a.update(1);
        a.update(0.5);
        expect(torso.position.z).toBeCloseTo(0);
        a.dispose();
    });

    it('puts rigged nodes back at the rest location the file stores (Blender Z-up)', () => {
        const scene = new THREE.Group();
        const n = new THREE.Object3D(); n.position.set(0, 2.2, 0); n.rotation.x = 1; n.userData.rest = [1, 2, 3];
        const plain = new THREE.Object3D(); plain.position.set(5, 5, 5);
        scene.add(n, plain);
        restPose(scene);
        expect(n.position.toArray()).toEqual([1, 3, -2]);
        expect(n.quaternion.w).toBe(1);
        expect(plain.position.x).toBe(5);
    });
});
