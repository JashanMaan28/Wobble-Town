// Joins the one-item GLBs Sculta exports into one file per category for the game.
//
//   node art/sculta/avatar/merge.mjs <out.glb> <in.glb> [<in.glb> ...]
//
// Keeps only the nodes named "<id>__<group>" (or "<id>__<part>__<group>" for packages), so a stand-in head or body
// left in a Sculta scene for previews never ships. Positions are baked by Sculta, so the nodes carry no transforms;
// if one does, the game applies it when it loads the file (models.ts).

import { readFileSync, writeFileSync } from 'node:fs';

const [out, ...ins] = process.argv.slice(2);
if (!out || !ins.length) { console.error('usage: merge.mjs <out.glb> <in.glb>...'); process.exit(1); }

function readGlb(path) {
    const b = readFileSync(path);
    if (b.readUInt32LE(0) !== 0x46546c67) throw new Error(path + ': not a GLB');
    let o = 12, json = null, bin = Buffer.alloc(0);
    while (o < b.length) {
        const len = b.readUInt32LE(o), type = b.readUInt32LE(o + 4), data = b.subarray(o + 8, o + 8 + len);
        if (type === 0x4e4f534a) json = JSON.parse(data.toString('utf8'));
        else if (type === 0x004e4942) bin = data;
        o += 8 + len;
    }
    return { json, bin };
}

const J = { asset: { version: '2.0', generator: 'Wobble Town merge.mjs (Sculta)' }, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [], buffers: [] };
const used = new Set();
const bins = [];
let binLen = 0;
const seen = new Set();

for (const path of ins) {
    const { json, bin } = readGlb(path);
    const pad = (4 - (binLen % 4)) % 4;
    if (pad) { bins.push(Buffer.alloc(pad)); binLen += pad; }
    const base = binLen;
    bins.push(bin); binLen += bin.length;
    const bvMap = new Map(), accMap = new Map(), matMap = new Map(), meshMap = new Map();
    const bv = (i) => {
        if (!bvMap.has(i)) { const v = { ...json.bufferViews[i], buffer: 0, byteOffset: (json.bufferViews[i].byteOffset ?? 0) + base }; bvMap.set(i, J.bufferViews.push(v) - 1); }
        return bvMap.get(i);
    };
    const acc = (i) => {
        if (!accMap.has(i)) { const a = { ...json.accessors[i] }; if (a.bufferView !== undefined) a.bufferView = bv(a.bufferView); accMap.set(i, J.accessors.push(a) - 1); }
        return accMap.get(i);
    };
    const mat = (i) => {
        if (!matMap.has(i)) matMap.set(i, J.materials.push(json.materials[i]) - 1);
        return matMap.get(i);
    };
    const mesh = (i) => {
        if (!meshMap.has(i)) {
            const m = json.meshes[i];
            const prims = m.primitives.map((p) => {
                const q = { ...p, attributes: Object.fromEntries(Object.entries(p.attributes).map(([k, v]) => [k, acc(v)])) };
                if (p.indices !== undefined) q.indices = acc(p.indices);
                if (p.material !== undefined) q.material = mat(p.material);
                return q;
            });
            meshMap.set(i, J.meshes.push({ ...m, primitives: prims }) - 1);
        }
        return meshMap.get(i);
    };
    for (const e of json.extensionsUsed ?? []) used.add(e);
    for (const n of json.nodes ?? []) {
        if (n.mesh === undefined || !n.name || !n.name.includes('__')) continue;
        if (seen.has(n.name)) throw new Error(`${path}: node ${n.name} is in two files`);
        seen.add(n.name);
        const node = { ...n, mesh: mesh(n.mesh) };
        delete node.children;
        J.scenes[0].nodes.push(J.nodes.push(node) - 1);
    }
}

const binAll = Buffer.concat(bins);
J.buffers.push({ byteLength: binAll.length });
if (used.size) J.extensionsUsed = [...used];
let js = Buffer.from(JSON.stringify(J), 'utf8');
js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 0x20)]);
const bp = Buffer.concat([binAll, Buffer.alloc((4 - (binAll.length % 4)) % 4)]);
const head = Buffer.alloc(12);
head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + js.length + 8 + bp.length, 8);
const ch = (len, type) => { const c = Buffer.alloc(8); c.writeUInt32LE(len, 0); c.writeUInt32LE(type, 4); return c; };
writeFileSync(out, Buffer.concat([head, ch(js.length, 0x4e4f534a), js, ch(bp.length, 0x004e4942), bp]));
console.log(`${out}: ${J.nodes.length} nodes from ${ins.length} files, ${(12 + 16 + js.length + bp.length) / 1024 | 0} KB`);
