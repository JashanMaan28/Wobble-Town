// Every enemy whose look names a model has that file, and the file has what view/models.ts reads from it: the
// character node named after the enemy and its `walk` clip, plus `roar` for bosses and `fly` for those that take
// flight. Only the GLB's JSON chunk is read, which stays plain in a Draco-compressed file.
// @ts-expect-error -- Node's fs: the client's tsconfig has no Node types, and vitest runs this file in Node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ENEMIES } from '../content/index';

interface Gltf { nodes?: { name?: string }[]; animations?: { name?: string }[] }

function gltfJson(path: string): Gltf {
    const b = readFileSync(path);
    expect(b.toString('ascii', 0, 4)).toBe('glTF');
    const len = b.readUInt32LE(12);
    expect(b.toString('ascii', 16, 20)).toBe('JSON');
    return JSON.parse(b.toString('utf8', 20, 20 + len)) as Gltf;
}

describe('modelled enemies', () => {
    for (const def of ENEMIES.values()) {
        it(`${def.id} has a model with its character and clips`, () => {
            expect(def.look.model, 'every launch enemy is modelled').toBeTruthy();
            const g = gltfJson(`public/defense/enemies/${def.look.model}`);
            expect(g.nodes?.some((n) => n.name === def.id)).toBe(true);
            const clips = new Set(g.animations?.map((a) => a.name));
            expect(clips.has(`${def.id}.walk`)).toBe(true);
            if (def.traits.includes('boss')) expect(clips.has(`${def.id}.roar`)).toBe(true);
            if (def.phases?.some((p) => p.flying)) expect(clips.has(`${def.id}.fly`)).toBe(true);
        });
    }
});
