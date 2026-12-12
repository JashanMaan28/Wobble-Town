import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { STRIDE_RATE, animateAvatar, gaitShape, legAngle } from './animate';
import type { AvatarMesh } from './build';

/** the avatar's joints laid out as buildAvatar lays them out (no materials or models needed) */
function rig(): AvatarMesh {
    const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
    const torso = new THREE.Mesh(); torso.position.y = 3; body.add(torso);
    const headPivot = new THREE.Group(); headPivot.position.y = 4; body.add(headPivot);
    const limb = (x: number, y: number) => { const p = new THREE.Group(); p.position.set(x, y, 0); body.add(p); const m = new THREE.Mesh(); m.position.y = -1; p.add(m); return p; };
    return { root, body, torso, headPivot, armL: limb(1.5, 4), armR: limb(-1.5, 4), legL: limb(0.5, 2), legR: limb(-0.5, 2), parts: [], cfg: {} as AvatarMesh['cfg'], keys: [] };
}

/** where the middle of a leg's sole is in the world */
const sole = (leg: THREE.Group, out = new THREE.Vector3()) => { out.set(0, -1, 0); return leg.children[0]!.localToWorld(out); };

const JOINTS = (av: AvatarMesh) => [av.armL.rotation.x, av.armR.rotation.x, av.armL.rotation.z, av.armR.rotation.z, av.legL.rotation.x, av.legR.rotation.x,
    av.body.position.y, av.body.rotation.x, av.body.rotation.y, av.body.rotation.z, av.headPivot.rotation.x, av.headPivot.rotation.y, av.headPivot.rotation.z];

describe('the run', () => {
    it('keeps a planted foot where it landed at any speed', () => {
        for (const speed of [5, 10, 16, 25.6]) {
            const av = rig(), dt = 1 / 120, { s } = gaitShape(speed);
            let ph = 0, prev: number | null = null, slid = 0, planted = 0;
            for (let i = 0; i < 720; i++) {
                av.root.position.z += speed * dt; ph += speed * dt * STRIDE_RATE;
                animateAvatar(av, 'walk', dt, ph, speed, 0);
                av.root.updateMatrixWorld(true);
                const u = (ph / (Math.PI * 2)) % 1;
                // the middle of the left foot's time on the ground (once the run has blended in)
                if (i > 240 && u > s * 0.1 && u < s * 0.9) {
                    const z = sole(av.legL).z;
                    if (prev !== null) { slid += Math.abs(z - prev); planted += dt; }
                    prev = z;
                } else prev = null;
            }
            // it used to skate along at about the running speed; now it creeps no more than a few percent of it
            expect(planted).toBeGreaterThan(0);
            expect(slid / planted).toBeLessThan(speed * 0.04);
        }
    });

    it('swings the legs smoothly from the planted stretch into the stride', () => {
        for (const speed of [4, 16, 25.6]) {
            const { A, s } = gaitShape(speed), e = 1e-4;
            expect(s).toBeGreaterThan(0.05); expect(s).toBeLessThan(0.5);
            // no jump in angle where the foot lifts or lands
            expect(Math.abs(legAngle(s - e, A, s, 1) - legAngle(s + e, A, s, 1))).toBeLessThan(0.01);
            expect(Math.abs(legAngle(1 - e, A, s, 1) - legAngle(e, A, s, 1))).toBeLessThan(0.01);
            // and the stride stays a stride, not a split
            for (let u = 0; u < 1; u += 0.01) expect(Math.abs(legAngle(u, A, s, 1))).toBeLessThan(1.2);
        }
    });

    it('steps in time with the footstep sounds: a foot lands as each half turn of the phase starts', () => {
        const { A } = gaitShape(16);
        // the left foot touches down (reaching furthest forward on the ground) as the phase passes 0, the right at π
        for (const [ph, down, up] of [[0, 'legL', 'legR'], [Math.PI, 'legR', 'legL']] as const) {
            const av = rig();
            for (let i = 0; i < 30; i++) animateAvatar(av, 'walk', 0.1, ph, 16, 0);
            expect(av[down].rotation.x).toBeLessThan(-A + 1e-3);
            expect(av[up].rotation.x).toBeGreaterThan(0);
        }
    });
});

describe('changing what it does', () => {
    const seq: [string, number][] = [['idle', 1], ['walk', 0.8], ['jump', 0.4], ['fall', 0.5], ['walk', 0.6], ['idle', 0.6], ['wave', 1], ['idle', 0.5], ['dance', 0.5], ['sit', 0.5], ['idle', 0.5]];

    it('never snaps a joint from one frame to the next', () => {
        const av = rig(), dt = 1 / 60;
        let ph = 0, prev = JOINTS(av), worst = 0;
        for (const [st, secs] of seq) {
            for (let t = 0; t < secs; t += dt) {
                const spd = st === 'walk' ? 16 : 0;
                ph += spd * dt * STRIDE_RATE;
                animateAvatar(av, st, dt, ph, spd, 0);
                const now = JOINTS(av);
                // the body drops 2 when sitting: still more than one frame's worth, so measure joints in radians only
                now.forEach((v, j) => { if (j !== 6) worst = Math.max(worst, Math.abs(v - prev[j]!)); });
                prev = now;
            }
        }
        // the run itself moves a leg about 0.3 rad a frame at full speed, and the arms flung up for a jump not much
        // more (the old easing moved them 1.2 rad in the jump's first frame)
        expect(worst).toBeLessThan(0.4);
    });

    it('settles exactly on a held pose (the kart and fight pictures pose a model this way)', () => {
        const av = rig();
        for (let i = 0; i < 12; i++) animateAvatar(av, 'drive', 0.1, 0, 0, 0);
        expect(av.legL.rotation.x).toBeCloseTo(-1.57, 2);
        expect(av.armR.rotation.x).toBeCloseTo(-1.25, 2);
        expect(av.body.position.y).toBeCloseTo(-2, 2);
    });

    it('leaves a character in pieces alone', () => {
        const av = rig();
        av.armL.rotation.x = 0.7;
        animateAvatar(av, 'dead', 1 / 60, 0, 0, 0);
        expect(av.armL.rotation.x).toBe(0.7);
    });
});

describe('sharing the joints', () => {
    it("adds to a minigame's own body tumble instead of fighting it", () => {
        const av = rig(), dt = 1 / 60;
        let spun = 0;
        for (let i = 0; i < 120; i++) {
            animateAvatar(av, 'fall', dt, 0, 0, 0);
            av.body.rotation.x += dt * 13; spun += dt * 13;   // what the brawl's tumble does after the animation
        }
        // whatever lean the animation has is small; the tumble is all there
        expect(Math.abs(av.body.rotation.x - spun)).toBeLessThan(0.2);
    });

    it('lets something held raise the arm as far as before (it eases back at the old rate)', () => {
        const av = rig(), dt = 1 / 60, held = (x: number) => x + (-1.15 - x) * (1 - Math.pow(0.65, dt * 60));   // the phone (held.ts)
        let old = 0;
        for (let i = 0; i < 300; i++) {
            animateAvatar(av, 'idle', dt, 0, 0, 0);
            av.armR.rotation.x = held(av.armR.rotation.x);
            // the old idle: ease toward hanging straight down at 0.15 a frame, then the phone
            old = held(old + (0 - old) * (1 - Math.pow(0.85, dt * 60)));
        }
        // the idle sways the arm a few hundredths; otherwise it's where it was
        expect(Math.abs(av.armR.rotation.x - old)).toBeLessThan(0.06);
    });
});
