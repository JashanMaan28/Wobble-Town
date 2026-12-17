// Draco compression for Wobble Gum's GLBs (public/gum/*.glb). build.mjs compresses each file after merging it; the game
// decodes it with three.js's DRACOLoader (the decoder is served from public/draco/, as for the avatar and Defense models).
//
//   node art/sculta/gum/draco.mjs public/gum/isles.glb ...   # compress files in place (already compressed ones are skipped)
//
// Positions keep 16 bits (a 100-stud island is off by under 0.002 of a stud), so pads and colliders stay where they were
// modelled. readPlain gives back a file without compression, for check_cols.mjs, which reads the vertices itself.

import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRDracoMeshCompression } from '@gltf-transform/extensions';
import { draco, weld } from '@gltf-transform/functions';
import draco3d from 'draco3dgltf';
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

let io = null;
async function getIO() {
    io ??= new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
        'draco3d.decoder': await draco3d.createDecoderModule(),
        'draco3d.encoder': await draco3d.createEncoderModule(),
    });
    return io;
}

const compressed = (path) => {
    const b = readFileSync(path), len = b.readUInt32LE(12);
    return (JSON.parse(b.subarray(20, 20 + len).toString('utf8')).extensionsUsed ?? []).includes('KHR_draco_mesh_compression');
};

/** compress a GLB in place; returns [bytes before, bytes after] (the same twice if it was already compressed) */
export async function compress(path) {
    const before = statSync(path).size;
    if (compressed(path)) return [before, before];
    const io = await getIO(), doc = await io.read(path);
    // shared corners first (flat faces keep their own normals, so the look doesn't change), then Draco
    await doc.transform(weld(), draco({ method: 'edgebreaker', quantizePosition: 16, quantizeNormal: 10, quantizeColor: 8, quantizeTexcoord: 12 }));
    await io.write(path, doc);
    return [before, statSync(path).size];
}

/** a GLB's bytes with any Draco compression undone (the file itself is left alone) */
export async function readPlain(path) {
    if (!compressed(path)) return readFileSync(path);
    const io = await getIO(), doc = await io.read(path);
    for (const e of doc.getRoot().listExtensionsUsed()) if (e.extensionName === KHRDracoMeshCompression.EXTENSION_NAME) e.dispose();
    return Buffer.from(await io.writeBinary(doc));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    for (const f of process.argv.slice(2)) {
        const [a, b] = await compress(f);
        console.log(a === b ? `${f}: already compressed (${Math.round(a / 1024)} KB)` : `${f}: ${Math.round(a / 1024)} KB -> ${Math.round(b / 1024)} KB`);
    }
}
