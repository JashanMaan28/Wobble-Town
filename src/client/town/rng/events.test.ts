// The lobby events, built in Node (a canvas that draws nothing stands in for the browser's): every Legendary-or-rarer
// aura has one, each builds, runs its whole timeline (every cue reaching its sound, in order) and lets go; no shader
// calls a bare pow; and the town never runs more than a few at once.

import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { AURAS, tierRank } from '../../../shared/rng/auras';
import { EVENT_IDS, eventPlan, hasEvent, type EventSfx } from './eventplan';
import { BUILT_EVENTS, LobbyEvents } from './events';

beforeAll(() => {
    const store: Record<string | symbol, unknown> = {};
    const ctx = new Proxy(store, {
        get: (t, k) => (k in t ? t[k] : k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : () => undefined),
        set: (t, k, v) => { t[k] = v; return true; },
    });
    (globalThis as { document?: unknown }).document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
});

const legendary = AURAS.filter((a) => tierRank(a.tier) >= tierRank('legendary'));

function camera(): THREE.PerspectiveCamera {
    const c = new THREE.PerspectiveCamera(60, 1, 0.5, 600);
    c.position.set(10, 12, 30); c.lookAt(0, 4, 0); c.updateMatrixWorld();
    return c;
}

describe('lobby events', () => {
    it('every Legendary-or-rarer aura has an event, planned and built', () => {
        for (const a of legendary) {
            expect(hasEvent(a.id), a.id).toBe(true);
            expect(BUILT_EVENTS, a.id).toContain(a.id);
        }
        for (const id of EVENT_IDS) expect(BUILT_EVENTS).toContain(id);
        expect(hasEvent('fizz')).toBe(false);
        expect(hasEvent('voltage')).toBe(false);
    });

    it.each(legendary.map((a) => a.id))('%s runs its whole timeline, sounds every cue in order and lets go', (id) => {
        for (const calm of [false, true]) {
            const root = new THREE.Scene(), heard: string[] = [];
            let stopped = false;
            const sfx: EventSfx = { cue: (n) => heard.push(n), hit: () => {}, move: () => {}, stop: () => { stopped = true; } };
            const ev = new LobbyEvents(root, { sfx: () => sfx, shake: () => {} }, calm);
            const cam = camera(), plan = eventPlan(id)!;
            expect(ev.start(id, new THREE.Vector3(3, 0, -2), true, 0)).toBe(true);
            const end = plan.ms / 1000 / (calm ? 0.85 : 1) + 1;
            for (let t = 0; t <= end; t += 0.11) ev.frame(cam, 700, t);
            expect(heard).toEqual(plan.cues.map(([, n]) => n));
            expect(ev.running).toBe(0);
            expect(stopped).toBe(true);
            expect(root.children.filter((o) => o.name.startsWith('event:'))).toHaveLength(0);
            ev.dispose();
        }
    });

    it('never calls a bare pow in a shader (a NaN there is a black box after bloom)', () => {
        for (const a of legendary) {
            const root = new THREE.Scene(), ev = new LobbyEvents(root, {}, false);
            ev.start(a.id, new THREE.Vector3(), false, 0);
            ev.frame(camera(), 700, 2);
            root.traverse((o) => {
                const m = (o as THREE.Mesh).material;
                for (const x of Array.isArray(m) ? m : m ? [m] : []) {
                    const sm = x as THREE.ShaderMaterial;
                    if (!sm.isShaderMaterial) continue;
                    for (const src of [sm.vertexShader, sm.fragmentShader]) {
                        const body = src.replace(/float spow\(float x, float e\)\{[^}]*\}/g, '');
                        expect(body, a.id).not.toMatch(/(?<![s.\w])pow\s*\(/);
                    }
                }
            });
            ev.dispose();
        }
    });

    it('runs at most three at once, dropping the oldest', () => {
        const root = new THREE.Scene(), ev = new LobbyEvents(root, {}, false);
        for (const id of ['zeropoint', 'solarflare', 'genesis', 'tear']) ev.start(id, new THREE.Vector3(), false, 0);
        expect(ev.running).toBe(3);
        expect(root.children.some((o) => o.name === 'event:zeropoint')).toBe(false);
        expect(ev.start('fizz', new THREE.Vector3())).toBe(false);
        ev.dispose();
    });
});
