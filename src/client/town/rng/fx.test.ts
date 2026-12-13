// Wobble RNG's aura effects, built in Node (a canvas that draws nothing stands in for the browser's): every aura
// builds, runs and lets go; no shader can make a NaN (the bloom pass turns one into black boxes); a rarer tier
// always has more layers; nothing gets too heavy to draw; the rhythm, reduced motion and the things kept behind
// the player do what they say.

import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { AURAS, TIER_ORDER, tierRank, type Tier } from '../../../shared/rng/auras';
import { AuraFx, Backs, beatAt, vivid, wingSee } from './fx';

beforeAll(() => {
    const store: Record<string | symbol, unknown> = {};
    const ctx = new Proxy(store, {
        get: (t, k) => (k in t ? t[k] : k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : () => undefined),
        set: (t, k, v) => { t[k] = v; return true; },
    });
    (globalThis as { document?: unknown }).document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
});

const make = (id: string, detail = 1, calm = false): AuraFx => new AuraFx(id, { detail, tagY: 7.2, title: true, calm });

/** a scene with the aura in it, the camera at `cam`, run for a few frames */
function run(fx: AuraFx, cam = new THREE.Vector3(0, 9, 20), frames = 4): THREE.Scene {
    const scene = new THREE.Scene();
    scene.add(fx.group);
    const camera = new THREE.PerspectiveCamera();
    camera.position.copy(cam); camera.updateMatrixWorld();
    for (let i = 0; i < frames; i++) {
        fx.update(i * 0.37, 0.4);
        scene.updateMatrixWorld(true);
        // (what the renderer does before it draws the sparks: it tells the aura where the camera is)
        const pts = fx.group.children.find((o) => (o as THREE.Points).isPoints)!;
        pts.onBeforeRender(null as never, scene, camera, null as never, null as never, null as never);
    }
    return scene;
}

const drawn = (o: THREE.Object3D): o is THREE.Mesh => (o as THREE.Mesh).isMesh || (o as THREE.Points).isPoints || (o as THREE.Sprite).isSprite || (o as THREE.Line).isLine;

/** the things an aura draws, without (or only) its centrepiece */
function layers(fx: AuraFx, sig: boolean): THREE.Object3D[] {
    const out: THREE.Object3D[] = [];
    const walk = (o: THREE.Object3D, inSig: boolean) => {
        const s = inSig || o.name.startsWith('sig:');
        if (drawn(o) && s === sig) out.push(o);
        for (const c of o.children) walk(c, s);
    };
    walk(fx.group, false);
    return out;
}

const shaders = (fx: AuraFx): THREE.ShaderMaterial[] => {
    const out = new Set<THREE.ShaderMaterial>();
    fx.group.traverse((o) => { const m = (o as THREE.Mesh).material; for (const x of Array.isArray(m) ? m : m ? [m] : []) if ((x as THREE.ShaderMaterial).isShaderMaterial) out.add(x as THREE.ShaderMaterial); });
    return [...out];
};

describe('every aura', () => {
    it.each(AURAS.map((a) => a.id))('%s builds, runs and lets go, at full and low detail and calm', (id) => {
        for (const [detail, calm] of [[1, false], [0.4, false], [0.4, true]] as const) {
            const fx = make(id, detail, calm);
            run(fx);
            expect(fx.group.visible).toBe(true);
            fx.setDetail(0.25); fx.setTitle(false); fx.setTagY(8.1); fx.setPx(900);
            fx.target = 0;
            for (let i = 0; i < 10; i++) fx.update(2 + i, 0.2);
            expect(fx.gone).toBe(true);
            expect(() => fx.dispose()).not.toThrow();
        }
    });

    it('never calls a bare pow in a shader (a NaN there is a black box after bloom)', () => {
        for (const a of AURAS) {
            const fx = make(a.id);
            for (const m of shaders(fx)) {
                for (const src of [m.vertexShader, m.fragmentShader]) {
                    const body = src.replace(/float spow\(float x, float e\)\{[^}]*\}/g, '');
                    expect(body, `${a.id}: ${body.match(/.{0,40}\bpow\s*\(.{0,30}/)?.[0]}`).not.toMatch(/(?<![s.\w])pow\s*\(/);
                }
            }
            fx.dispose();
        }
    });

    it('draws its two-sided light in one pass (three draws a transparent two-sided material twice, and looks its program up again each time)', () => {
        for (const a of AURAS) {
            const fx = make(a.id);
            fx.group.traverse((o) => {
                const m = (o as THREE.Mesh).material;
                for (const x of Array.isArray(m) ? m : m ? [m] : []) {
                    if (x.transparent && x.side === THREE.DoubleSide) expect(x.forceSinglePass, `${a.id}: ${o.name || o.type} ${x.type}`).toBe(true);
                }
            });
            fx.dispose();
        }
    });

    it('stays light enough to draw: a bounded number of draws, the rarest included', () => {
        for (const a of AURAS) {
            const fx = make(a.id);
            const n = layers(fx, false).length + layers(fx, true).length;
            // (the serpent is a chain of up to 32 small spheres; everything else is far under)
            expect(n, a.id).toBeLessThanOrEqual(a.sig === 'serpent' ? 60 : 40);
            fx.dispose();
        }
    });
});

describe('tiers', () => {
    it('a rarer tier always draws more layers of its own', () => {
        const counts = TIER_ORDER.map((t: Tier) => {
            const fx = make(AURAS.find((a) => a.tier === t)!.id);
            const n = layers(fx, false).filter((o) => o.renderOrder !== 10).length;   // (not the title)
            fx.dispose();
            return n;
        });
        for (let i = 1; i < counts.length; i++) expect(counts[i], `${TIER_ORDER[i]} over ${TIER_ORDER[i - 1]}`).toBeGreaterThan(counts[i - 1]!);
    });

    it('Everything At Once throws every kind of spark; the others throw their own', () => {
        for (const a of AURAS) {
            const fx = make(a.id);
            const pts = fx.group.children.find((o) => (o as THREE.Points).isPoints) as THREE.Points;
            expect((pts.material as THREE.ShaderMaterial).uniforms.uAtlas!.value, a.id).toBe(a.id === 'everything' ? 1 : 0);
            fx.dispose();
        }
    });
});

describe('rhythm', () => {
    const peaks = (rank: number) => {
        const tempo = [0.2, 0.24, 0.5, 0.55, 0.6, 0.62, 0.66, 0.7, 0.75][rank]!, n = 400, v: number[] = [];
        for (let i = 0; i < n; i++) v.push(beatAt(rank, (i / n) / tempo + 0.0001));
        let p = 0;
        for (let i = 0; i < n; i++) if (v[i]! > 0.3 && v[i]! >= v[(i + n - 1) % n]! && v[i]! > v[(i + 1) % n]!) p++;
        return p;
    };
    it('stays between 0 and 1 for every tier', () => {
        for (let r = 0; r < TIER_ORDER.length; r++) for (let t = 0; t < 20; t += 0.013) { const b = beatAt(r, t); expect(b).toBeGreaterThanOrEqual(0); expect(b).toBeLessThanOrEqual(1); }
    });
    it('a breath for common, one pulse for rare, a pulse and an off-beat from mythic, a heartbeat for impossible', () => {
        expect(peaks(tierRank('common'))).toBe(1);
        expect(peaks(tierRank('rare'))).toBe(1);
        expect(peaks(tierRank('mythic'))).toBe(2);
        expect(peaks(tierRank('impossible'))).toBe(2);
    });
    it('has no beat at all when calm', () => {
        for (let t = 0; t < 10; t += 0.1) expect(beatAt(tierRank('impossible'), t, true)).toBe(0.5);
    });
});

describe('reduced motion', () => {
    it('runs a calm aura at well under half speed, without its beat or twinkle', () => {
        const calm = make('everything', 1, true), lively = make('everything', 1, false);
        calm.target = lively.target = 1;
        calm.update(10, 0.5); lively.update(10, 0.5);
        expect(calm.u.uT.value).toBeLessThan(lively.u.uT.value * 0.5);
        expect(calm.u.uBeat.value).toBe(0.5);
        const tw = (fx: AuraFx) => ((fx.group.children[0] as THREE.Points).material as THREE.ShaderMaterial).uniforms.uTwinkle!.value;
        expect(tw(calm)).toBe(0);
        expect(tw(lively)).toBe(1);
        calm.dispose(); lively.dispose();
    });
});

describe('keeping the player visible', () => {
    it('Backs keeps a thing on the far side of where it was put, wherever the camera is', () => {
        const b = new Backs(), o = new THREE.Object3D();
        o.position.set(0, 4, 0);
        b.add(o, 2, true);
        for (const eye of [new THREE.Vector3(0, 8, 20), new THREE.Vector3(0, 8, -20), new THREE.Vector3(15, 3, 0), new THREE.Vector3(-9, 12, 9)]) {
            b.place(eye);
            const away = new THREE.Vector3(o.position.x, 0, o.position.z), toEye = new THREE.Vector3(eye.x, 0, eye.z);
            expect(away.length()).toBeCloseTo(2);
            expect(away.dot(toEye)).toBeLessThan(0);
            expect(o.position.y).toBe(4);
            // and turned to face the camera
            expect(Math.atan2(eye.x, eye.z)).toBeCloseTo(o.rotation.y);
        }
    });

    it('the backlight goes behind the player from the front and from the back', () => {
        for (const z of [20, -20]) {
            const fx = make('monarch');
            run(fx, new THREE.Vector3(0, 9, z));
            const glow = fx.group.children.find((o) => (o as THREE.Sprite).isSprite && o.renderOrder !== 10)!;
            expect(Math.sign(glow.position.z)).toBe(-Math.sign(z));
            fx.dispose();
        }
    });

    it('wings fade with the camera close behind them, not from the front or far away', () => {
        expect(wingSee(new THREE.Vector3(0, 8, 16))).toBe(1);
        expect(wingSee(new THREE.Vector3(0, 6, -9))).toBeLessThan(0.55);
        expect(wingSee(new THREE.Vector3(0, 20, -80))).toBe(1);
    });

    it('builds wings from the vivid colour, not from white', () => {
        expect(vivid('#ffffff')).toBe(0);
        expect(vivid('#9d4edd')).toBeGreaterThan(0.5);
    });
});
