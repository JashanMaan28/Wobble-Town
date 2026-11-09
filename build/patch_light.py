import sys, shutil
P = 'town_template.html'
shutil.copy(P, 'town_template.before-light.html')
s = open(P).read()
def sub(a, b, n=1):
    global s
    c = s.count(a)
    if c != n: sys.exit(f'anchor count {c} != {n}: {a[:90]!r}')
    s = s.replace(a, b)

# ---- A. higher chase camera ----
sub("const back = lerp(12.5, 10, sk) + (P.boostT > 0 ? 2.5 : 0), up = lerp(5.2, 3.9, sk);",
    "const back = lerp(13.5, 11.5, sk) + (P.boostT > 0 ? 2.5 : 0), up = lerp(7.0, 5.8, sk);")
sub("look = P.pos.clone().addScaledVector(dir, lerp(8, 14, sk)).add(new V3(0, 2.2, 0));",
    "look = P.pos.clone().addScaledVector(dir, lerp(10, 16, sk)).add(new V3(0, 2.9, 0));")
sub("lerp(22, 12, e), lerp(9, 4.8, e), -Math.cos(ang) * lerp(22, 12, e)",
    "lerp(22, 13.5, e), lerp(10, 7, e), -Math.cos(ang) * lerp(22, 13.5, e)")
sub("look = P.pos.clone().add(new V3(0, 2.4, 0));\n        kart.cam.pos.copy(want);",
    "look = P.pos.clone().add(new V3(0, 2.9, 0));\n        kart.cam.pos.copy(want);")
sub("want = P.pos.clone().add(new V3(Math.sin(a) * 16, 7, Math.cos(a) * 16));",
    "want = P.pos.clone().add(new V3(Math.sin(a) * 16, 8.5, Math.cos(a) * 16));")

# ---- B. sky outputs linear light, then the usual tone mapping + sRGB (works for screen and HDR targets) ----
sub("gl_FragColor = vec4(pow(mix(bottom, top, pow(h, 0.75)), vec3(1.0/2.2)), 1.0); }'",
    "gl_FragColor = vec4(mix(bottom, top, pow(h, 0.75)), 1.0);\\n#include <tonemapping_fragment>\\n#include <colorspace_fragment>\\n}'")

# ---- C. lighting module ----
light = open('light_js.txt').read()
sub("// =====================================================================\n//  EFFECTS\n", light + "\n// =====================================================================\n//  EFFECTS\n")

# ---- D. updateDay: race tracks use their own preset; the town restores its own fog/exposure ----
sub("""    const lightMin = kart.active ? TRACKS[KT.id || kart.cfg.track].time : arena.active ? 14 * 60 : clockMin;""",
    """    if (kart.active && KT.id) { applyTrackLight(); updateClockText(); return; }
    scene.fog.near = 180; scene.fog.far = 700; renderer.toneMappingExposure = 1.0;
    sunDisc.material.color.set('#fff4d6').multiplyScalar(2.2);
    const lightMin = arena.active ? 14 * 60 : clockMin;""")
sub("""    const h = Math.floor(clockMin / 60), m = Math.floor(clockMin % 60);
    $('clockTime').textContent""", """    updateClockText();
}
function updateClockText() {
    const h = Math.floor(clockMin / 60), m = Math.floor(clockMin % 60);
    $('clockTime').textContent""")

# ---- E. frame: bloom when it is on, then the arena viewmodel on top ----
sub("""    renderer.clear();
    renderer.render(scene, camera);
    if (arena.active && !me.dead)""", """    const bp = bloomParams();
    if (bp) renderBloom(bp[0], bp[1]);
    else { renderer.setRenderTarget(null); renderer.clear(); renderer.render(scene, camera); }
    if (arena.active && !me.dead)""")

# ---- F. environment map per track + player headlight on night tracks ----
sub("    buildKartTrack(kart.cfg.track); kfxInit();",
    "    buildKartTrack(kart.cfg.track); kfxInit(); setTrackEnv(TRACKS[kart.cfg.track].theme);")
sub("""    const pk = kart.player; kart.cam.pos.copy(pk.pos)""", """    if (TRACKS[kart.cfg.track].theme === 'neon') {
        // real headlights so the road ahead lights up as you drive
        const hl = new THREE.SpotLight("#dfe8ff", 420, 110, 0.55, 0.6, 1.6); hl.position.set(0, 2.2, 3.5); hl.target.position.set(0, 0, 40);
        kart.player.m.root.add(hl); kart.player.m.root.add(hl.target);
    }
    const pk = kart.player; kart.cam.pos.copy(pk.pos)""")
sub("""    townHills.forEach(h => { h.visible = true; });
    me.pos.set(130, 0, 104);""", """    townHills.forEach(h => { h.visible = true; });
    clearTrackEnv();
    me.pos.set(130, 0, 104);""")

# ---- G. kart head + tail lights (glow at night, subtle by day) ----
sub("""    const wheels = [];
    for (const [x, z, rr, front] of""", """    const headM = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 3.8, 3.2) }), tailM = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.15, 0.2) }); mats.push(headM, tailM);
    for (const sx of [-1.55, 1.55]) {
        const hl = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.32, 0.12), headM); hl.position.set(sx, 0.95, 4.42); body.add(hl);
        const tl = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.28, 0.12), tailM); tl.position.set(sx * 0.62, 1.25, -3.38); body.add(tl);
    }
    const wheels = [];
    for (const [x, z, rr, front] of""")

# ---- H. Neon Night: wet glossy road, street lamps with light pools, neon signs, a hazy skyline ----
sub("kStrip(-ROAD, ROAD, 0, kMat({ map: asphalt, roughness: TH.glow ? 0.35 : 0.85, metalness: TH.glow ? 0.3 : 0 }), 26);",
    "kStrip(-ROAD, ROAD, 0, kMat({ map: asphalt, roughness: TH.glow ? 0.16 : 0.85, metalness: TH.glow ? 0.55 : 0 }), 26);")
sub("""        for (let i = Math.round(60 / KT.seg); i < KN - 40; i += step) { const p = KT.p[i]; const a = KG(new THREE.Mesh(new THREE.TorusGeometry(WALL + 1, 0.55, 8, 40, Math.PI), (i / step) % 2 < 1 ? am : am2)); a.position.set(p.x, p.y - 0.4, p.z); a.rotation.y = kHeading(i) + Math.PI / 2; a.scale.set(1, 0.62, 1); KT.neon.push(a); }
""", """        for (let i = Math.round(60 / KT.seg); i < KN - 40; i += step) { const p = KT.p[i]; const a = KG(new THREE.Mesh(new THREE.TorusGeometry(WALL + 1, 0.55, 8, 40, Math.PI), (i / step) % 2 < 1 ? am : am2)); a.position.set(p.x, p.y - 0.4, p.z); a.rotation.y = kHeading(i) + Math.PI / 2; a.scale.set(1, 0.62, 1); KT.neon.push(a); }
        neonCity(blocks, bm);
""")
sub("const kMat = (o) => new THREE.MeshStandardMaterial({ roughness: 0.8, ...o });", """const kMat = (o) => new THREE.MeshStandardMaterial({ roughness: 0.8, ...o });
const NEON_COLS = ['#ff2bd6', '#00e5ff', '#ffb347', '#8a5cff', '#ff4b6b', '#3bffb0', '#4d7cff'];
function neonCity(blocks, winMat) {
    const dm = new THREE.Object3D(), c = new THREE.Color();
    // street lamps on both sides, each throwing a coloured pool of light onto the road
    const lampStep = Math.max(1, Math.round(46 / KT.seg)), lamps = [];
    for (let i = 0, n = 0; i < KN; i += lampStep, n++) for (const side of [-1, 1]) if ((n + (side > 0 ? 1 : 0)) % 2 === 0 || n % 3 === 0) lamps.push([i, side, NEON_COLS[(n * 3 + (side > 0 ? 2 : 0)) % NEON_COLS.length]]);
    const metal = kMat({ color: '#1a1a26', roughness: 0.35, metalness: 0.8 });
    const poles = KG(new THREE.InstancedMesh(new THREE.CylinderGeometry(0.28, 0.38, 12, 8), metal, lamps.length));
    const arms = KG(new THREE.InstancedMesh(new THREE.BoxGeometry(5, 0.35, 0.35), metal, lamps.length));
    const heads = KG(new THREE.InstancedMesh(new THREE.BoxGeometry(2.6, 0.45, 1.3), new THREE.MeshBasicMaterial({ color: '#ffffff' }), lamps.length));
    const poolTex = canvasTex(128, 128, (g, w, h) => { const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); }, false);
    const pools = KG(new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }), lamps.length));
    pools.renderOrder = 1;
    lamps.forEach(([i, side, col], n) => {
        const p = KT.p[i], r = KT.r[i], h = kHeading(i);
        const at = (lat, y) => dm.position.set(p.x + r.x * lat * side, p.y + y, p.z + r.z * lat * side);
        at(WALL + 2.2, 6); dm.rotation.set(0, 0, 0); dm.scale.set(1, 1, 1); dm.updateMatrix(); poles.setMatrixAt(n, dm.matrix);
        at(WALL - 0.2, 11.9); dm.rotation.set(0, h, 0); dm.updateMatrix(); arms.setMatrixAt(n, dm.matrix);
        at(WALL - 2.4, 11.6); dm.updateMatrix(); heads.setMatrixAt(n, dm.matrix);
        c.set(col).multiplyScalar(6); heads.setColorAt(n, c);
        at(WALL - 11, 0.06); dm.rotation.set(-Math.PI / 2, 0, -h); dm.scale.set(30, 30, 1); dm.updateMatrix(); pools.setMatrixAt(n, dm.matrix);
        c.set(col).multiplyScalar(0.55); pools.setColorAt(n, c);
    });
    poles.castShadow = true;
    // neon signs and glowing bands on the buildings
    const signs = [], bands = [], mtx = new THREE.Matrix4(), pos = new V3(), q = new THREE.Quaternion(), sc = new V3();
    for (let n = 0; n < blocks.count; n++) {
        blocks.getMatrixAt(n, mtx); mtx.decompose(pos, q, sc);
        const ry = new THREE.Euler().setFromQuaternion(q, 'YXZ').y, w = sc.x, h = sc.y, base = pos.y - h / 2;
        const col = NEON_COLS[(n * 5) % NEON_COLS.length];
        if (n % 4 !== 3) { const face = (n % 2 ? 1 : -1), sh = Math.min(h * 0.45, 26); signs.push({ x: pos.x + Math.cos(ry) * (w / 2 + 0.35) * face, y: base + h * 0.35 + sh / 2, z: pos.z - Math.sin(ry) * (w / 2 + 0.35) * face, ry, sx: 0.5, sy: sh, sz: Math.min(3.2, w * 0.3), col }); }
        if (n % 3 === 0) bands.push({ x: pos.x, y: base + h * (0.55 + (n % 5) * 0.08), z: pos.z, ry, sx: w + 0.7, sy: 0.7, sz: w + 0.7, col: NEON_COLS[(n * 7 + 3) % NEON_COLS.length] });
        if (h > 70) bands.push({ x: pos.x, y: base + h + 0.2, z: pos.z, ry, sx: w + 0.5, sy: 0.5, sz: w + 0.5, col });
    }
    const all = signs.concat(bands), neonM = KG(new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: '#ffffff' }), all.length));
    all.forEach((o, n) => { dm.position.set(o.x, o.y, o.z); dm.rotation.set(0, o.ry, 0); dm.scale.set(o.sx, o.sy, o.sz); dm.updateMatrix(); neonM.setMatrixAt(n, dm.matrix); c.set(o.col).multiplyScalar(3.2 + (n % 3)); neonM.setColorAt(n, c); });
    // far skyline that fades into the purple haze
    let cx = 0, cz = 0; for (let i = 0; i < KN; i += 20) { cx += KT.p[i].x; cz += KT.p[i].z; } cx /= KN / 20; cz /= KN / 20;
    const SK = 150, sky = KG(new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), kMat({ color: '#0c0b18', map: winMat.map, emissive: '#ffffff', emissiveMap: winMat.map, emissiveIntensity: 0.8, roughness: 0.7 }), SK));
    for (let n = 0; n < SK; n++) { const a = n / SK * Math.PI * 2 + Math.random() * 0.03, R = 820 + Math.random() * 260, h = 60 + Math.random() * Math.random() * 280, w = 30 + Math.random() * 40; dm.position.set(cx + Math.cos(a) * R, h / 2 - 2, cz + Math.sin(a) * R); dm.rotation.set(0, Math.random() * 3, 0); dm.scale.set(w, h, w); dm.updateMatrix(); sky.setMatrixAt(n, dm.matrix); }
}""")

open(P, 'w').write(s)
print('patched', len(s))
