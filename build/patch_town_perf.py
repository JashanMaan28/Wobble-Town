"""Wobble Town performance (perf_js.txt): a sensible quality on first run for weak devices, a cheaper Low
(no anti-aliasing, shorter fog), a lower pixel-ratio cap and 2x MSAA bloom on Medium, an automatic step-down
(resolution, then quality unless the player picked one) when frames stay slow, a far plane at the fog's end, the
static batches split per region so the far-away minigame maps get culled, avatars drawn with ~15 fewer draw calls each,
and no DOM writes for an unchanged clock. Runs after patch_town_extras.py."""
import os
here = os.path.dirname(os.path.abspath(__file__))
p = os.path.join(here, 'town_template.html')
s = open(p, encoding='utf-8').read()
rd = lambda n: open(os.path.join(here, n), encoding='utf-8').read()

def sub(a, b, n=1):
    global s
    c = s.count(a)
    assert c == n, (c, a[:120])
    s = s.replace(a, b)

# ---------- first run: pick a quality that suits the device (never over one the player chose) ----------
sub("""const saveSettings = () => { try { localStorage.setItem(SKEY, JSON.stringify(settings)); } catch (e) { /* ignore */ } };
""", """const saveSettings = () => { try { localStorage.setItem(SKEY, JSON.stringify(settings)); } catch (e) { /* ignore */ } };
// performance state (perf_js.txt has the rest)
const PERF = { prMax: 99, ceil: 99, last: 0, hold: 4000, wT: 0, wN: 0, bad: 0, good: 0, upAt: -1e9, upFrom: 99, told: false, pending: null, avg: 0, tier: '', gpu: '', clk: '', day: '' };
(() => {
    let saved = {}; try { saved = JSON.parse(localStorage.getItem(SKEY) || '{}') || {}; } catch (e) { /* ignore */ }
    if (settings.autoRes === undefined) settings.autoRes = true;
    // older saves wrote every setting, so only a quality other than the default 'high' was surely the player's own pick
    if (settings.qualityUser === undefined) settings.qualityUser = !!saved.quality && saved.quality !== 'high';
    if (settings.autoRes !== false && settings.perfPR > 0) PERF.prMax = settings.perfPR;
    if (settings.qualityUser || settings.qualityAuto) return;   // decided before (by the player, or by this on an earlier visit)
    let gpu = '';
    try {
        const c = document.createElement('canvas'), gl = c.getContext('webgl');
        if (gl) { const e = gl.getExtension('WEBGL_debug_renderer_info'); gpu = String(gl.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || ''); const l = gl.getExtension('WEBGL_lose_context'); if (l) l.loseContext(); }
    } catch (e) { /* ignore */ }
    const cores = navigator.hardwareConcurrency || 4, mem = navigator.deviceMemory || 8, cros = /CrOS/.test(navigator.userAgent || '');
    const soft = /swiftshader|llvmpipe|softpipe|software/i.test(gpu);
    const weakGpu = /mali|powervr|adreno|videocore|intel.*\\b(hd|uhd) graphics\\b/i.test(gpu) && !/iris/i.test(gpu);
    const small = Math.min(screen.width || 9999, screen.height || 9999) < 500;
    const tier = soft || cores <= 2 || mem <= 2 || (cros && (cores <= 4 || weakGpu)) || (isTouch && small) ? 'low'
        : weakGpu || cores <= 4 || mem <= 4 || cros || isTouch ? 'medium' : 'high';
    PERF.tier = tier; PERF.gpu = gpu;
    settings.qualityAuto = true; if (tier !== 'high') settings.quality = tier; saveSettings();
})();
""")

# ---------- renderer: no multisampling on Low (it costs a lot of fill on integrated GPUs; takes effect at load) ----------
sub("const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });",
    "const renderer = new THREE.WebGLRenderer({ canvas, antialias: settings.quality !== 'low', powerPreference: 'high-performance' });")

# ---------- quality levels ----------
sub("""function applyQuality() {
    const q = settings.quality;
    renderer.setPixelRatio(Math.min(q === 'low' ? 1 : q === 'medium' ? 1.5 : 2, window.devicePixelRatio || 1));
    renderer.shadowMap.enabled = q !== 'low';
    sun.shadow.mapSize.set(q === 'high' ? 2048 : 1024, q === 'high' ? 2048 : 1024);
    if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    scene.traverse(o => { if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach(m => { m.needsUpdate = true; }); } });
    resize();
}""", """function applyQuality() {
    // Low: 1 px per CSS px at most, no shadows, no bloom, shorter fog (so less is drawn). Medium: 1.25, 1024 shadows, 2x MSAA bloom. High: 2, 2048, 4x.
    const q = settings.quality, sh = q !== 'low', sz = q === 'high' ? 2048 : 1024;
    renderer.setPixelRatio(perfPR());
    const recompile = renderer.shadowMap.enabled !== sh;
    renderer.shadowMap.enabled = sh;
    if (sun.shadow.mapSize.x !== sz) { sun.shadow.mapSize.set(sz, sz); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
    if (Bloom.rt) { const ns = q === 'high' ? 4 : 2; if (Bloom.rt.samples !== ns) { Bloom.rt.dispose(); Bloom.rt.samples = ns; } }
    if (recompile) scene.traverse(o => { if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach(m => { m.needsUpdate = true; }); } });
    resize();
}""")
sub("Bloom.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });",
    "Bloom.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: settings.quality === 'high' ? 4 : 2 });")
sub("    scene.fog.near = 180; scene.fog.far = 700;\n",
    "    if (settings.quality === 'low') { scene.fog.near = 140; scene.fog.far = 480; } else { scene.fog.near = 180; scene.fog.far = 700; }\n")

# ---------- static batches: one mesh per material per region (the town, each far-away minigame map) instead of one per
# material for the whole world. One batch used to span the town and maps 3000 studs away, so it could never be culled;
# now a map outside the far plane is skipped, and the town isn't drawn while you're in a map. (Smaller 128/256-stud
# chunks were measured too: more draw calls than they saved.)
sub("""function flushBatches() {
    for (const [m, b] of batches) {
        if (!b.pos.length) continue;
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
        g.computeBoundingSphere();
        const mesh = new THREE.Mesh(g, m);
        mesh.castShadow = !m.userData.noShadow && !m.transparent; mesh.receiveShadow = true;
        scene.add(mesh);
    }
    batches.clear();
}""", """const PERF_CELL = 700;   // centred on the town (which spans about -300..300)
function flushBatches() {
    for (const [m, b] of batches) {
        if (!b.pos.length) continue;
        const P = new Float32Array(b.pos), N = new Float32Array(b.nor), U = new Float32Array(b.uv), nv = P.length / 3;
        const cells = new Map();
        if (nv % 36 === 0) for (let v = 0; v < nv; v += 36) {   // pushBox writes 36 vertices per box: bucket boxes by their centre
            let cx = 0, cz = 0; for (let i = v; i < v + 36; i++) { cx += P[i * 3]; cz += P[i * 3 + 2]; }
            const k = Math.floor((cx / 36 + PERF_CELL / 2) / PERF_CELL) * 65536 + Math.floor((cz / 36 + PERF_CELL / 2) / PERF_CELL);
            let c = cells.get(k); if (!c) cells.set(k, c = []); c.push(v);
        } else cells.set(0, null);
        for (const list of cells.values()) {
            const g = new THREE.BufferGeometry();
            if (!list) { g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.BufferAttribute(U, 2)); }
            else {
                const n = list.length * 36, pp = new Float32Array(n * 3), nn = new Float32Array(n * 3), uu = new Float32Array(n * 2);
                list.forEach((v, j) => { pp.set(P.subarray(v * 3, (v + 36) * 3), j * 108); nn.set(N.subarray(v * 3, (v + 36) * 3), j * 108); uu.set(U.subarray(v * 2, (v + 36) * 2), j * 72); });
                g.setAttribute('position', new THREE.BufferAttribute(pp, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nn, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uu, 2));
            }
            g.computeBoundingSphere();
            const mesh = new THREE.Mesh(g, m);
            mesh.castShadow = !m.userData.noShadow && !m.transparent; mesh.receiveShadow = true;
            mesh.matrixAutoUpdate = false;
            scene.add(mesh);
        }
    }
    batches.clear();
}""")

# ---------- avatars: torso and limbs drawn with 3 draw calls instead of 6 ----------
# The box geometry has one group per face, and three.js issues a draw call per group (in the shadow pass too), so every
# character cost ~30 calls for its body alone. The same boxes with their faces regrouped by material: torso = sides,
# front, back; limb = sides, shoulder/hip, hand/shoe. The paint game gives every face its own material, so it switches
# back to the original 6-group geometry.
sub("""    sphere: new THREE.SphereGeometry(1, 16, 12), cone: new THREE.ConeGeometry(1, 1, 8), cyl: new THREE.CylinderGeometry(1, 1, 1, 18)
};
""", """    sphere: new THREE.SphereGeometry(1, 16, 12), cone: new THREE.ConeGeometry(1, 1, 8), cyl: new THREE.CylinderGeometry(1, 1, 1, 18)
};
function perfRegroup(src, key) {   // key[i] = which material face group i uses; faces with the same one become one group
    const g = src.clone(), idx = src.index.array, out = [], ks = [...new Set(key)];
    g.clearGroups();
    for (const k of ks) { const st = out.length; src.groups.forEach((gr, i) => { if (key[i] === k) for (let j = gr.start; j < gr.start + gr.count; j++) out.push(idx[j]); }); g.addGroup(st, out.length - st, k); }
    g.setIndex(out); g.userData.full = src;
    return g;
}
const GEO_M = { torso: perfRegroup(GEO.torso, [0, 0, 0, 0, 4, 5]), limb: perfRegroup(GEO.limb, [0, 0, 2, 3, 0, 0]) };
""")
sub("const torso = add(body, new THREE.Mesh(GEO.torso, [shirtSide, shirtSide, shirtSide, shirtSide, front, backM]));",
    "const torso = add(body, new THREE.Mesh(GEO_M.torso, [shirtSide, shirtSide, shirtSide, shirtSide, front, backM]));")
sub("const m = add(piv, new THREE.Mesh(GEO.limb, matsArr));", "const m = add(piv, new THREE.Mesh(GEO_M.limb, matsArr));")
sub("        M.main[p].material = arr; M.main[p].receiveShadow = true;\n",
    "        M.main[p].material = arr; M.main[p].receiveShadow = true;\n        if (M.main[p].geometry.userData.full) M.main[p].geometry = M.main[p].geometry.userData.full;\n")
sub("const SHARED_GEOS = () => [GEO.torso, GEO.limb, GEO.head, GEO.face, GEO.hairCap, GEO.hairBack, GEO.sphere, GEO.cone, GEO.cyl];",
    "const SHARED_GEOS = () => [GEO.torso, GEO.limb, GEO.head, GEO.face, GEO.hairCap, GEO.hairBack, GEO.sphere, GEO.cone, GEO.cyl, GEO_M.torso, GEO_M.limb];")

# ---------- the clock: only touch the DOM when the text changes (it was rewritten on every sim step) ----------
sub("""    $('clockTime').textContent = `${String(h % 12 || 12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
    $('clockDay').textContent = DAYS[dayIndex];""", """    const ct = `${String(h % 12 || 12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
    if (ct !== PERF.clk) { PERF.clk = ct; $('clockTime').textContent = ct; }
    if (DAYS[dayIndex] !== PERF.day) { PERF.day = DAYS[dayIndex]; $('clockDay').textContent = PERF.day; }""")

# ---------- settings ----------
sub("""        <div class="setrow"><div>Graphics Quality<small>Lower it if things feel slow</small></div>${seg('quality', [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']])}</div>""",
    """        <div class="setrow"><div>Graphics Quality<small>${settings.qualityUser ? 'Lower it if things feel slow' : 'Picked for this device · lower it if things feel slow'}</small></div>${seg('quality', [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']])}</div>
        <div class="setrow"><div>Auto Resolution<small>Draws fewer pixels when the game runs slowly${renderer.getPixelRatio() < Math.min(PERF_PR[settings.quality] || 1, window.devicePixelRatio || 1) - 0.01 ? ` · now ${Math.round(renderer.getPixelRatio() / Math.min(PERF_PR[settings.quality] || 1, window.devicePixelRatio || 1) * 100)}%` : ''}</small></div>${seg('autoRes', [[true, 'On'], [false, 'Off']])}</div>""")
sub("        if (k === 'quality') applyQuality();\n",
    "        if (k === 'quality') { perfUserQuality(); applyQuality(); }\n        if (k === 'autoRes') perfAutoRes();\n")

# ---------- the module, and the per-frame hook ----------
banner = "// =====================================================================\n//  MAIN LOOP"
sub(banner, rd('perf_js.txt') + "\n" + banner)
sub("    const bp = soc.active ? null : bloomParams();\n", "    perfFrame();\n    const bp = soc.active ? null : bloomParams();\n")
sub("if (fpsT > 0.5) { $('fps').textContent = Math.round(fpsN / fpsT) + ' FPS'; fpsN = 0; fpsT = 0; }",
    "if (fpsT > 0.5) { if (settings.fps) { const full = Math.min(PERF_PR[settings.quality] || 1, window.devicePixelRatio || 1), pr = renderer.getPixelRatio(); $('fps').textContent = Math.round(fpsN / fpsT) + ' FPS' + (pr < full - 0.01 ? ` · ${Math.round(pr / full * 100)}% res` : ''); } fpsN = 0; fpsT = 0; }")

open(p, 'w', encoding='utf-8').write(s)
print('patched perf', len(s))
