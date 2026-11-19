// The three stages as you see them (stagedata.ts has what you stand on), their light, and the small sky scene
// baked into an environment map. Ported from the old game piece for piece; the stage centre is the origin.

import * as THREE from 'three';
import { canvasTex } from '../../engine/textures';
import { pick } from '../../engine/math';
import { brawlGeo } from './fx';
import type { Size, StageId } from './info';
import { BSIZE } from './rules';

const hdr = (hex: string, k: number): THREE.Color => new THREE.Color(hex).multiplyScalar(k);

export interface StageLight {
    top: string; bot: string; gnd: string; fog: string; near: number; far: number;
    sun: string; sunInt: number; elev: number; az: number;
    hemiSky: string; hemiGnd: string; hemi: number; env: number; exposure: number;
    bloom: readonly [number, number]; stars: number; disc: 'sun' | 'moon'; blobs?: boolean;
}

/** day for the temple, sunset over the isles, neon night on the roof */
export const LIGHTS: Record<StageId, StageLight> = {
    temple: { top: '#2a74d8', bot: '#a6d4f4', gnd: '#7a8ea6', fog: '#b8daf2', near: 300, far: 1300, sun: '#fff1d8', sunInt: 2.7, elev: 0.8, az: 0.8, hemiSky: '#d8ecff', hemiGnd: '#7d8a9c', hemi: 0.5, env: 0.8, exposure: 0.95, bloom: [0.35, 1.1], stars: 0, disc: 'sun' },
    twin: { top: '#4f68b8', bot: '#ff9a55', gnd: '#6a4a3a', fog: '#f2a877', near: 260, far: 1100, sun: '#ffcf9a', sunInt: 2.8, elev: 0.38, az: 2.6, hemiSky: '#ffd9b8', hemiGnd: '#6b5040', hemi: 0.55, env: 0.85, exposure: 1.05, bloom: [0.45, 1.0], stars: 0, disc: 'sun' },
    roof: { top: '#070417', bot: '#3a1260', gnd: '#12081f', fog: '#1c0d36', near: 220, far: 1100, sun: '#a9b8ff', sunInt: 1.4, elev: 0.95, az: 1.4, hemiSky: '#6a5cff', hemiGnd: '#ff3fc8', hemi: 1.0, env: 1.1, exposure: 1.25, bloom: [0.85, 0.85], stars: 0.9, disc: 'moon', blobs: true },
};

/** the direction the sun (or moon) shines from */
export const sunDir = (L: StageLight): THREE.Vector3 => new THREE.Vector3(Math.cos(L.az) * Math.cos(L.elev), Math.sin(L.elev), Math.sin(L.az) * Math.cos(L.elev)).normalize();

const SKY_VS = 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }';

/** a tiny scene (sky gradient + sun, or a ring of neon blobs) baked into an environment map */
export function makeEnv(renderer: THREE.WebGLRenderer, L: StageLight): THREE.WebGLRenderTarget {
    const es = new THREE.Scene();
    const skyM = new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false,
        uniforms: { top: { value: new THREE.Color(L.top).multiplyScalar(L.env) }, bot: { value: new THREE.Color(L.bot).multiplyScalar(L.env) }, gnd: { value: new THREE.Color(L.gnd).multiplyScalar(L.env) } },
        vertexShader: SKY_VS,
        fragmentShader: 'uniform vec3 top; uniform vec3 bot; uniform vec3 gnd; varying vec3 vP; void main(){ float h = clamp(vP.y * 1.5 + 0.12, 0.0, 1.0); vec3 c = mix(bot, top, pow(h, 0.75)); if (vP.y < -0.02) c = mix(bot * 0.6, gnd, clamp(-vP.y * 4.0, 0.0, 1.0)); gl_FragColor = vec4(c, 1.0); }',
    });
    const parts: THREE.Mesh[] = [new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), skyM)];
    if (L.blobs) {
        const cols = ['#ff2bd6', '#00e5ff', '#ffb347', '#8a5cff', '#ff4b6b', '#3bffb0'];
        for (let i = 0; i < 22; i++) { const a = i / 22 * Math.PI * 2, c = new THREE.Color(cols[i % cols.length]).multiplyScalar(5 * L.env); const m = new THREE.Mesh(new THREE.SphereGeometry(3 + (i % 3), 12, 8), new THREE.MeshBasicMaterial({ color: c })); m.position.set(Math.cos(a) * 38, 2 + (i % 4) * 4, Math.sin(a) * 38); parts.push(m); }
    } else {
        const s = new THREE.Mesh(new THREE.SphereGeometry(3.5, 16, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(L.sun).multiplyScalar(30 * L.env) })); s.position.copy(sunDir(L)).multiplyScalar(40); parts.push(s);
    }
    for (const p of parts) es.add(p);
    const pm = new THREE.PMREMGenerator(renderer), rt = pm.fromScene(es, 0.035); pm.dispose();
    for (const p of parts) { p.geometry.dispose(); (p.material as THREE.Material).dispose(); }
    return rt;
}

interface Built { anim?: (t: number) => void }

function stageMats() {
    return {
        grass: new THREE.MeshStandardMaterial({ map: canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#6fbf5a'; g.fillRect(0, 0, w, h); for (let i = 0; i < 1500; i++) { g.fillStyle = pick(['#79c964', '#65b350', '#83d06c', '#5ea84a']); g.fillRect(Math.random() * w, Math.random() * h, 4, 4); } }), roughness: 0.9 }),
        stone: new THREE.MeshStandardMaterial({ map: canvasTex(256, 128, (g, w, h) => { g.fillStyle = '#a39c90'; g.fillRect(0, 0, w, h); g.strokeStyle = 'rgba(0,0,0,0.2)'; g.lineWidth = 3; for (let y = 0; y < h; y += 32) { for (let x = (y / 32 % 2) * 32; x < w; x += 64) g.strokeRect(x, y, 64, 32); } }), roughness: 0.85 }),
        rock: new THREE.MeshStandardMaterial({ color: '#7a6e62', roughness: 0.95, flatShading: true }),
    };
}

function clouds(g: THREE.Object3D, n: number, col = '#f2f6ff', y = -70): void {
    const cl = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 8), new THREE.MeshStandardMaterial({ color: col, roughness: 1, emissive: col, emissiveIntensity: 0.04 }), n * 3), dm = new THREE.Object3D();
    for (let i = 0; i < n; i++) {
        const a = Math.random() * 7, r = 70 + Math.random() * 650, cx = Math.cos(a) * r, cz = Math.sin(a) * r, cy = y + (Math.random() - 0.5) * 30, s = 14 + Math.random() * 26;
        for (let k = 0; k < 3; k++) { dm.position.set(cx + (k - 1) * s * 0.9, cy + (k === 1 ? s * 0.25 : 0), cz + (Math.random() - 0.5) * s); dm.scale.set(s * (k === 1 ? 1.2 : 0.85), s * 0.55, s * 0.9); dm.updateMatrix(); cl.setMatrixAt(i * 3 + k, dm.matrix); }
    }
    g.add(cl);
}

function floatRocks(g: THREE.Object3D, mat: THREE.Material, n = 14): (t: number) => void {
    const ir = new THREE.InstancedMesh(brawlGeo().rock, mat, n), dm = new THREE.Object3D(), list: { x: number; y: number; z: number; s: number; ph: number }[] = [];
    for (let i = 0; i < n; i++) { const a = i / n * 7 + Math.random(), r = 70 + Math.random() * 120; list.push({ x: Math.cos(a) * r, y: -20 + Math.random() * 60, z: Math.sin(a) * r, s: 3 + Math.random() * 8, ph: Math.random() * 6 }); }
    ir.frustumCulled = false;
    g.add(ir);
    return (t) => { list.forEach((q, i) => { dm.position.set(q.x, q.y + Math.sin(t * 0.6 + q.ph) * 2, q.z); dm.rotation.set(q.ph, t * 0.1 + q.ph, 0); dm.scale.setScalar(q.s); dm.updateMatrix(); ir.setMatrixAt(i, dm.matrix); }); ir.instanceMatrix.needsUpdate = true; };
}

function topDisc(g: THREE.Object3D, r: number, y: number, tex: THREE.Texture): void {
    const m = new THREE.Mesh(new THREE.CircleGeometry(r, 64), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -2 }));
    m.rotation.x = -Math.PI / 2; m.position.set(0, y + 0.02, 0); m.receiveShadow = true; g.add(m);
}

function buildTemple(g: THREE.Object3D, low: boolean): Built {
    const M2 = stageMats();
    const top = new THREE.Mesh(new THREE.CylinderGeometry(36, 33, 8, 64), [M2.stone, M2.grass, M2.rock]); top.position.set(0, -4, 0); top.receiveShadow = true; top.castShadow = true; g.add(top);
    const under = new THREE.Mesh(new THREE.ConeGeometry(33, 46, 9), M2.rock); under.rotation.x = Math.PI; under.position.set(0, -31, 0); g.add(under);
    topDisc(g, 31, 0, canvasTex(512, 512, (c) => {
        c.fillStyle = '#ada597'; c.fillRect(0, 0, 512, 512); c.strokeStyle = 'rgba(0,0,0,0.18)'; c.lineWidth = 3;
        for (let r = 40; r < 256; r += 44) { c.beginPath(); c.arc(256, 256, r, 0, 7); c.stroke(); }
        for (let a = 0; a < 16; a++) { c.beginPath(); c.moveTo(256, 256); c.lineTo(256 + Math.cos(a / 16 * 6.283) * 256, 256 + Math.sin(a / 16 * 6.283) * 256); c.stroke(); }
        c.fillStyle = '#b56cff'; c.globalAlpha = 0.6; c.beginPath(); c.arc(256, 256, 34, 0, 7); c.fill();
    }, false));
    const gold = new THREE.MeshStandardMaterial({ color: '#f1c75b', metalness: 0.7, roughness: 0.3 }), crystal = new THREE.MeshBasicMaterial({ color: hdr('#b56cff', 2.4) });
    for (const [x, z, w, d, y] of [[-21, 0, 13, 10, 12], [21, 0, 13, 10, 12], [0, 0, 12, 8, 21]]) {
        const p = new THREE.Mesh(new THREE.BoxGeometry(w, 1.4, d), [M2.stone, M2.stone, M2.grass, M2.rock, M2.stone, M2.stone]); p.position.set(x, y - 0.7, z); p.castShadow = true; p.receiveShadow = true; g.add(p);
        const trim = new THREE.Mesh(new THREE.BoxGeometry(w + 0.3, 0.3, d + 0.3), gold); trim.position.set(x, y - 1.45, z); g.add(trim);
        const c = new THREE.Mesh(brawlGeo().ico, crystal); c.scale.set(1.2, 2.4, 1.2); c.position.set(x, y - 3.5, z); g.add(c);
    }
    // broken columns hanging off the rim
    for (let i = 0; i < 10; i++) { const a = i / 10 * 6.283 + 0.3, h = 5 + (i % 3) * 3; const col = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.8, h, 10), M2.stone); col.position.set(Math.cos(a) * 38.5, -6 + h / 2 - (i % 2) * 3, Math.sin(a) * 38.5); col.castShadow = true; g.add(col); }
    clouds(g, low ? 60 : 120);
    return { anim: floatRocks(g, M2.rock) };
}

function buildTwin(g: THREE.Object3D, low: boolean): Built {
    const M2 = stageMats();
    for (const sx of [-1, 1]) {
        const x0 = sx < 0 ? -46 : 10, x1 = sx < 0 ? -10 : 46;
        const b = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 8, 36), [M2.stone, M2.stone, M2.grass, M2.rock, M2.stone, M2.stone]); b.position.set((x0 + x1) / 2, -4, 0); b.castShadow = true; b.receiveShadow = true; g.add(b);
        const u = new THREE.Mesh(new THREE.ConeGeometry(22, 40, 4), M2.rock); u.rotation.set(Math.PI, Math.PI / 4, 0); u.position.set((x0 + x1) / 2, -28, 0); g.add(u);
        // a couple of trees in the back corners
        for (const z of [-13, 13]) {
            const tx = sx < 0 ? x0 + 4 : x1 - 4;
            const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.8, 7, 8), new THREE.MeshStandardMaterial({ color: '#7a5233' })); tr.position.set(tx, 3.5, z); g.add(tr);
            const lv = new THREE.Mesh(new THREE.IcosahedronGeometry(4, 0), new THREE.MeshStandardMaterial({ color: '#3f9a4a', flatShading: true })); lv.position.set(tx, 9, z); lv.castShadow = true; g.add(lv);
        }
    }
    const br = new THREE.Mesh(new THREE.BoxGeometry(20, 2, 8), new THREE.MeshStandardMaterial({ color: '#8a5a33', roughness: 0.9, map: canvasTex(128, 64, (c, w, h) => { c.fillStyle = '#8a5a33'; c.fillRect(0, 0, w, h); c.fillStyle = 'rgba(0,0,0,0.25)'; for (let x = 0; x < w; x += 16) c.fillRect(x, 0, 2, h); }) }));
    br.position.set(0, -1, 0); br.castShadow = true; br.receiveShadow = true; g.add(br);
    for (const sz of [-1, 1]) { const rail = new THREE.Mesh(new THREE.BoxGeometry(20, 0.3, 0.3), new THREE.MeshStandardMaterial({ color: '#5a3a20' })); rail.position.set(0, 2, sz * 3.9); g.add(rail); }
    const hp = new THREE.Mesh(new THREE.BoxGeometry(14, 1.4, 10), [M2.stone, M2.stone, M2.grass, M2.rock, M2.stone, M2.stone]); hp.position.set(0, 13.3, 0); hp.castShadow = true; g.add(hp);
    clouds(g, low ? 60 : 120, '#ffe2c8');
    return { anim: floatRocks(g, M2.rock, 10) };
}

function buildRoof(g: THREE.Object3D, low: boolean): Built {
    const winTex = canvasTex(64, 128, (c, w, h) => { c.fillStyle = '#0d0d18'; c.fillRect(0, 0, w, h); for (let y = 4; y < h; y += 10) for (let x = 4; x < w; x += 10) if (Math.random() < 0.55) { c.fillStyle = pick(['#ffd56b', '#7df9ff', '#ff6bd5', '#ffffff']); c.fillRect(x, y, 5, 6); } });
    winTex.repeat.set(4, 12);
    const bm = new THREE.MeshStandardMaterial({ map: winTex, emissive: '#ffffff', emissiveMap: winTex, emissiveIntensity: 0.9, roughness: 0.6 });
    const farTex = winTex.clone(); farTex.repeat.set(1, 3); farTex.needsUpdate = true;
    const bmFar = new THREE.MeshStandardMaterial({ map: farTex, emissive: '#ffffff', emissiveMap: farTex, emissiveIntensity: 0.8, roughness: 0.7 });
    const roofTex = canvasTex(256, 256, (c, w, h) => { c.fillStyle = '#4a4d5c'; c.fillRect(0, 0, w, h); c.strokeStyle = 'rgba(120,230,255,0.35)'; c.lineWidth = 2; for (let x = 0; x < w; x += 32) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, h); c.stroke(); c.beginPath(); c.moveTo(0, x); c.lineTo(w, x); c.stroke(); } }); roofTex.repeat.set(3, 3);
    const roofM = new THREE.MeshStandardMaterial({ color: '#ffffff', map: roofTex, roughness: 0.55, metalness: 0.2, emissive: '#ffffff', emissiveMap: roofTex, emissiveIntensity: 0.25 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(72, 220, 56), [bm, bm, roofM, bm, bm, bm]); body.position.set(0, -110, 0); body.receiveShadow = true; g.add(body);
    const edgeM = new THREE.MeshBasicMaterial({ color: hdr('#ff2bd6', 2.4) }), edgeC = new THREE.MeshBasicMaterial({ color: hdr('#00e5ff', 2.4) });
    for (const [x, z, w, d, m] of [[0, -28, 72.4, 0.5, edgeM], [0, 28, 72.4, 0.5, edgeM], [-36, 0, 0.5, 56.4, edgeC], [36, 0, 0.5, 56.4, edgeC]] as const) { const e = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), m); e.scale.set(w, 0.5, d); e.position.set(x, 0.25, z); g.add(e); }
    const acM = new THREE.MeshStandardMaterial({ color: '#9aa0ab', metalness: 0.6, roughness: 0.4 });
    for (const [x, z] of [[-20, -15], [22, 14]]) {
        const ac = new THREE.Mesh(new THREE.BoxGeometry(7, 4, 5), acM); ac.position.set(x, 2, z); ac.castShadow = true; ac.receiveShadow = true; g.add(ac);
        const fan = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 0.3, 16), new THREE.MeshStandardMaterial({ color: '#222' })); fan.position.set(x, 4.1, z); g.add(fan);
    }
    // helipad on stilts
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 0.8, 40), new THREE.MeshStandardMaterial({ color: '#2b2d36', roughness: 0.6, map: canvasTex(256, 256, (c, w, h) => { c.fillStyle = '#2b2d36'; c.fillRect(0, 0, w, h); c.strokeStyle = '#ffd23f'; c.lineWidth = 10; c.beginPath(); c.arc(128, 128, 100, 0, 7); c.stroke(); c.fillStyle = '#ffd23f'; c.font = '900 120px Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('H', 128, 136); }) }));
    pad.position.set(22, 9.6, -15); pad.castShadow = true; g.add(pad);
    for (let i = 0; i < 4; i++) { const a = i / 4 * 6.283 + 0.78; const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 9.5, 6), acM); leg.position.set(22 + Math.cos(a) * 7, 4.75, -15 + Math.sin(a) * 7); g.add(leg); }
    const padRing = new THREE.Mesh(new THREE.TorusGeometry(9, 0.25, 6, 48), new THREE.MeshBasicMaterial({ color: hdr('#ffd23f', 2.2) })); padRing.rotation.x = Math.PI / 2; padRing.position.set(22, 10, -15); g.add(padRing);
    // big neon sign behind the roof
    const sign = canvasTex(512, 128, (c, w, h) => { c.fillStyle = '#000'; c.fillRect(0, 0, w, h); c.font = '900 92px "Segoe UI", Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.shadowColor = '#ff2bd6'; c.shadowBlur = 18; c.fillStyle = '#ff7be6'; c.fillText('BRAWL', w / 2, h / 2 + 6); }, false);
    const sm = new THREE.Mesh(new THREE.PlaneGeometry(40, 10), new THREE.MeshBasicMaterial({ map: sign, color: hdr('#ffffff', 2.2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); sm.position.set(-8, 9, -33); g.add(sm);
    for (const x of [-22, 6]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 14, 6), acM); p.position.set(x, 3, -33.5); g.add(p); }
    // city all around and below
    const n = low ? 70 : 120, dm = new THREE.Object3D();
    const city = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), bmFar, n), bands = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: '#ffffff' }), n), cc = new THREE.Color();
    const cols = ['#ff2bd6', '#00e5ff', '#ffb347', '#8a5cff', '#3bffb0'];
    for (let i = 0; i < n; i++) {
        const a = Math.random() * 7, r = 75 + Math.random() * 520, h = 120 + Math.random() * 200 * (r < 200 ? 0.6 : 1), w = 20 + Math.random() * 30;
        const x = Math.cos(a) * r, z = Math.sin(a) * r, y0 = -230; const top = Math.min(y0 + h + (r > 250 ? 60 : 0), -8 + r * 0.25);
        dm.position.set(x, (y0 + top) / 2, z); dm.rotation.set(0, Math.random() * 3, 0); dm.scale.set(w, top - y0, w); dm.updateMatrix(); city.setMatrixAt(i, dm.matrix);
        dm.position.y = top - 6 - Math.random() * 30; dm.scale.set(w + 0.6, 0.8, w + 0.6); dm.updateMatrix(); bands.setMatrixAt(i, dm.matrix); bands.setColorAt(i, cc.set(cols[i % cols.length]).multiplyScalar(3));
    }
    g.add(city); g.add(bands);
    return {};
}

const BUILD: Record<StageId, (g: THREE.Object3D, low: boolean) => Built> = { temple: buildTemple, twin: buildTwin, roof: buildRoof };

export interface StageMeshes {
    group: THREE.Group;
    /** floating rocks bob (time in seconds) */
    anim(t: number): void;
    dispose(): void;
}

/** build a stage's meshes; Big maps stretch the stage sideways (the outer group sits on the centre and scales x and z) */
export function buildStage(id: StageId, size: Size, low: boolean): StageMeshes {
    const k = BSIZE[size] || 1, outer = new THREE.Group(), g = new THREE.Group();
    outer.scale.set(k, 1, k); outer.add(g);
    const S = BUILD[id](g, low);
    return {
        group: outer,
        anim: (t) => S.anim?.(t),
        dispose: () => {
            const keep = new Set<unknown>(Object.values(brawlGeo()));
            const geos = new Set<THREE.BufferGeometry>(), mats = new Set<THREE.Material>(), texs = new Set<THREE.Texture>();
            outer.traverse((o) => {
                const m = o as THREE.Mesh;
                if (m.geometry && !keep.has(m.geometry)) geos.add(m.geometry);
                const ms = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
                for (const x of ms) { mats.add(x); const t = x as THREE.MeshStandardMaterial; for (const tx of [t.map, t.emissiveMap]) if (tx) texs.add(tx); }
                if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
            });
            outer.removeFromParent();
            for (const x of geos) x.dispose();
            for (const x of mats) x.dispose();
            for (const x of texs) x.dispose();
        },
    };
}
