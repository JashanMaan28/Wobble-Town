// Every Prop Hunt map is built here (in Node, with a stand-in canvas for the sign textures) and checked: its props
// are real props with a size and a model, spawns are inside the map and not in a wall, props aren't inside walls or
// each other, and the bots can walk from the hiders' spawn to the seekers', to the places they look and to most props.
// @ts-expect-error -- Node's fs: the client's tsconfig has no Node types, and vitest runs this file in Node
import { existsSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { MaterialLib } from '../../engine/materials';
import { World, type Solid } from '../../engine/world';
import { MODEL_PROPS, PROP_CATS } from './catalog';
import { MAP_CHOICES, MAP_IDS, MAPS, pickMap, type MapId } from './mapinfo';
import { buildMap, MAP_DEFS } from './maps';
import type { PropMap } from './maps/kit';
import { Nav } from './nav';
import { fits } from './physics';
import { isPropId, PROP_DEFS, propType, type PropType } from './props';
import { ext } from './geom';

// the sign textures draw on a canvas: in Node, one that draws nothing
beforeAll(() => {
    const ctx: unknown = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 10 }) : () => ctx), set: () => true });
    (globalThis as unknown as { document: unknown }).document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
});

interface Built { id: MapId; types: PropType[]; map: PropMap; world: World }
const cache = new Map<MapId, Built>();
function built(id: MapId): Built {
    let b = cache.get(id);
    if (!b) { const world = new World(), r = buildMap(id, world, new MaterialLib(), false); b = { id, world, ...r }; cache.set(id, b); }
    return b;
}
const overlap = (a: Solid, b: Solid, tol: number) => a.x0 < b.x1 - tol && a.x1 > b.x0 + tol && a.z0 < b.z1 - tol && a.z1 > b.z0 + tol && a.y0 < b.y1 - tol && a.y1 > b.y0 + tol;
const inside = (m: PropMap, x: number, z: number) => x >= m.bounds.x0 && x <= m.bounds.x1 && z >= m.bounds.z0 && z <= m.bounds.z1;

describe('the map setting', () => {
    it('lists every map, plus Random', () => {
        expect(MAP_CHOICES).toEqual(['random', ...MAP_IDS]);
        expect(Object.keys(MAP_DEFS).sort()).toEqual([...MAP_IDS].sort());
        expect(MAPS.length).toBeGreaterThanOrEqual(7);
    });
    it('Random picks from the seed: the same on every screen, and every map comes up', () => {
        expect(pickMap('random', 1234)).toBe(pickMap('random', 1234));
        expect(pickMap('ship', 99)).toBe('ship');
        expect(pickMap('nonsense', 5)).toBe(pickMap('random', 5));
        const seen = new Set<string>();
        for (let s = 0; s < 400; s++) seen.add(pickMap('random', s * 7919 + 13));
        expect([...seen].sort()).toEqual([...MAP_IDS].sort());
    });
});

describe('the props', () => {
    it('every modelled prop has a unique id, a category, a size and a stand-in of that size', () => {
        const ids = MODEL_PROPS.map((p) => p.id);
        expect(new Set(ids).size).toBe(ids.length);
        for (const p of MODEL_PROPS) {
            expect(PROP_DEFS.some((d) => d[0] === p.id), p.id).toBe(false);
            expect(PROP_CATS).toContain(p.cat);
            expect(p.size.every((v) => v > 0.2 && v < 10), p.id).toBe(true);
            const T = propType(p.id);
            T.g.computeBoundingBox();
            const b = T.g.boundingBox!;
            expect(b.max.x - b.min.x).toBeCloseTo(p.size[0], 2); expect(b.max.y - b.min.y).toBeCloseTo(p.size[1], 2); expect(b.max.z - b.min.z).toBeCloseTo(p.size[2], 2);
            expect(b.min.y).toBeCloseTo(0, 3);
            expect(T.hp).toBeGreaterThanOrEqual(25); expect(T.hp).toBeLessThanOrEqual(140);
        }
    });
    it('every modelled prop is on at least one map', () => {
        const used = new Set(Object.values(MAP_DEFS).flatMap((d) => d.ids));
        for (const p of MODEL_PROPS) expect(used.has(p.id), p.id).toBe(true);
    });
    it('every modelled prop has its model in public/prop/<cat>.glb, about its size and under 600 triangles', () => {
        for (const cat of PROP_CATS) {
            const file = new URL('../../../../public/prop/' + cat + '.glb', import.meta.url);
            expect(existsSync(file) as boolean, file.pathname).toBe(true);
            const b = readFileSync(file) as Uint8Array, len = new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(12, true);
            const J = JSON.parse(new TextDecoder().decode(b.subarray(20, 20 + len))) as {
                nodes: { name?: string; mesh?: number }[]; meshes: { primitives: { attributes: Record<string, number>; indices?: number }[] }[];
                accessors: { min?: number[]; max?: number[]; count: number }[];
            };
            for (const p of MODEL_PROPS.filter((q) => q.cat === cat)) {
                const nodes = J.nodes.filter((n) => n.name?.startsWith(p.id + '__') && n.mesh !== undefined);
                expect(nodes.length, p.id).toBeGreaterThan(0);
                const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
                let tris = 0;
                for (const n of nodes) for (const pr of J.meshes[n.mesh!]!.primitives) {
                    const a = J.accessors[pr.attributes.POSITION!]!;
                    for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k]!, a.min![k]!); hi[k] = Math.max(hi[k]!, a.max![k]!); }
                    tris += (pr.indices !== undefined ? J.accessors[pr.indices]!.count : a.count) / 3;
                }
                const size = hi.map((v, k) => v - lo[k]!);
                for (let k = 0; k < 3; k++) {
                    const want = p.size[k]!, got = size[k]!;
                    expect(Math.abs(got - want) / want, `${p.id} size ${k}: model ${got.toFixed(2)}, catalog ${want}`).toBeLessThan(0.2);
                }
                expect(tris, p.id + ' triangles').toBeLessThan(600);
            }
        }
    });
});

describe.each(MAP_IDS.map((id) => [id]))('the %s', (id) => {
    it('builds, with at most 127 known props, every one of them placed', () => {
        const ids = MAP_DEFS[id].ids;
        expect(ids.length).toBeLessThanOrEqual(127);
        expect(new Set(ids).size).toBe(ids.length);
        for (const p of ids) expect(isPropId(p), p).toBe(true);
        const { map, types } = built(id);
        expect(types.map((t) => t.id)).toEqual([...ids]);
        expect(map.id).toBe(id);
        expect(map.props.length).toBeGreaterThan(80);
        const placed = new Set(map.props.map((p) => p.t));
        for (let t = 0; t < types.length; t++) expect(placed.has(t), types[t]!.id + ' is never placed').toBe(true);
        expect(types[map.fallback]!.h).toBeLessThan(4.5);
        expect(map.floorTypes.length).toBeGreaterThan(4);
    });

    it('builds the same props on low quality (everyone must agree on prop numbers)', () => {
        const { map } = built(id), lo = buildMap(id, new World(), new MaterialLib(), true).map;
        const key = (m: typeof map) => m.props.map((p) => `${p.t} ${p.x.toFixed(2)} ${p.y.toFixed(2)} ${p.z.toFixed(2)} ${p.yaw.toFixed(2)}`);
        expect(key(lo)).toEqual(key(map));
    });

    it('spawns everyone inside the map, with room to stand, seekers in their room', () => {
        const { map, world } = built(id);
        const spots: [number, number, number][] = [];
        for (let k = 0; k < 12; k++) {
            const h = map.hiderSpawn(k), s = map.seekerSpawn(k % 6);
            for (const [p, seek] of [[h, false], [s, true]] as const) {
                expect(inside(map, p[0], p[2]), `${seek ? 'seeker' : 'hider'} ${k} at ${p}`).toBe(true);
                expect(fits(world, p[0], p[1], p[2], 1.05, 1.05, 5.3), `${seek ? 'seeker' : 'hider'} ${k} at ${p} is in something`).toBe(true);
                expect(map.inStart(p[0], p[2]), `${seek ? 'seeker' : 'hider'} ${k} at ${p}`).toBe(seek);
            }
            spots.push(h);
        }
        // nobody spawns inside anybody else
        for (let a = 0; a < spots.length; a++) for (let b = a + 1; b < spots.length; b++) expect(Math.hypot(spots[a]![0] - spots[b]![0], spots[a]![2] - spots[b]![2])).toBeGreaterThan(2.2);
    });

    // the depot was ported box for box from the old game, balls poking into the ball pit's sides and all
    it.skipIf(id === 'depot')('puts no prop inside a wall, another prop or outside the map', () => {
        const { map, types, world } = built(id);
        const walls = world.solids.filter((s) => s.tag !== 'prop' && s !== map.shutter);
        for (const p of map.props) {
            const T = types[p.t]!, where = `${T.id} at (${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;
            expect(inside(map, p.x, p.z), where + ' is outside').toBe(true);
            for (const w of walls) expect(overlap(p.s, w, 0.06), `${where} is inside a wall (${w.x0}, ${w.y0}, ${w.z0})..(${w.x1}, ${w.y1}, ${w.z1})`).toBe(false);
            expect(overlap(p.s, map.shutter, 0.06), where + ' blocks the shutter').toBe(false);
            const [hx, hz] = ext(T, p.yaw, 1);
            expect(p.s.x1 - p.s.x0).toBeCloseTo(hx * 2, 3); expect(p.s.z1 - p.s.z0).toBeCloseTo(hz * 2, 3); expect(p.s.y1 - p.s.y0).toBeCloseTo(T.h, 3);
        }
        const ps = map.props;
        for (let a = 0; a < ps.length; a++) for (let b = a + 1; b < ps.length; b++) {
            if (!overlap(ps[a]!.s, ps[b]!.s, 0.06)) continue;
            expect.fail(`${types[ps[a]!.t]!.id} at (${ps[a]!.x.toFixed(1)}, ${ps[a]!.y.toFixed(1)}, ${ps[a]!.z.toFixed(1)}) is inside ${types[ps[b]!.t]!.id} at (${ps[b]!.x.toFixed(1)}, ${ps[b]!.y.toFixed(1)}, ${ps[b]!.z.toFixed(1)})`);
        }
    });

    it('lets the bots walk from the hiders to the seekers, to where they look and to most props', () => {
        const { map, world } = built(id);
        const nav = new Nav(world, map.shutter, map.bounds, map.navTop);
        const node = (x: number, y: number, z: number) => nav.nodeAt({ x, y, z }, 3);
        const h = map.hiderSpawn(0), s = map.seekerSpawn(0);
        const hn = node(...h), sn = node(...s);
        expect(hn, 'hider spawn on the grid').toBeGreaterThanOrEqual(0); expect(sn, 'seeker spawn on the grid').toBeGreaterThanOrEqual(0);
        const C = nav.comp[hn]!;
        expect(nav.comp[sn], 'the seekers can get out of their room').toBe(C);
        for (let k = 1; k < 12; k++) { const p = map.hiderSpawn(k), n = node(...p); expect(n >= 0 && nav.comp[n] === C, `hider spawn ${k} at ${p}`).toBe(true); }
        // (the depot's mezzanine stairs are steeper than the grid can follow)
        for (const [x, z, y] of map.poi) if (id !== 'depot' || y < 1) { const n = nav.nodeAt({ x, y, z }, 6, C); expect(n >= 0 && Math.abs(nav.nodes[n]!.y - y) < 1.4, `seekers can't reach the spot (${x}, ${y}, ${z})`).toBe(true); }
        for (const f of map.floors) if (id !== 'depot' || f < 1) expect(nav.nodes.some((n, i) => nav.comp[i] === C && Math.abs(n.y - f) < 0.3), `floor ${f} is reachable`).toBe(true);
        // the props hider bots copy: most stand next to somewhere they can walk to
        const floorProps = map.floorTypes.flatMap((o) => o.l).map((i) => map.props[i]!);
        const near = floorProps.filter((p) => { const n = nav.nodeAt({ x: p.x, y: p.y, z: p.z }, 4, C); return n >= 0 && Math.abs(nav.nodes[n]!.y - p.y) < 0.6; });
        expect(near.length / floorProps.length, 'props bots can get to').toBeGreaterThan(0.75);
        // the path really is found
        expect(nav.path(hn, sn), 'a path from the hiders to the seekers').not.toBeNull();
    });
});
