// The blocky six-part avatar: torso, head with a face, two arms, two legs, plus hair, a hat and a back item.
// Geometries are shared by every avatar; materials and textures are shared by look (two bots in white shoes use
// one material) and freed when the last avatar using them goes.

import * as THREE from 'three';
import { canvasTex } from '../textures';
import { clamp } from '../math';
import { HAIR_LIFT, type AvatarConfig, type Face } from './items';
import { GROUP_LOOK, modelParts, modelsLoaded, whenModelsLoaded, type ModelCat } from './models';

// ---------- shared geometry ----------
/** a box with rounded edges: the shape everything in Wobble Town is made of */
export function roundedBox(w: number, h: number, d: number, r: number, seg = 4): THREE.BufferGeometry {
    const g = new THREE.BoxGeometry(w, h, d, seg, seg, seg);
    const p = g.attributes.position as THREE.BufferAttribute, v = new THREE.Vector3(), inner = new THREE.Vector3(), hx = w / 2 - r, hy = h / 2 - r, hz = d / 2 - r;
    for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i);
        inner.set(clamp(v.x, -hx, hx), clamp(v.y, -hy, hy), clamp(v.z, -hz, hz));
        v.sub(inner); if (v.lengthSq() > 1e-10) v.setLength(r); v.add(inner);
        p.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
    return g;
}
/**
 * The same box with its six face groups merged by material: three.js draws one call per group (shadows too),
 * so a torso is 3 calls (sides, front, back) instead of 6, and a limb 3 (sides, top, bottom).
 */
function regroup(src: THREE.BufferGeometry, key: number[]): THREE.BufferGeometry {
    const g = src.clone(), idx = src.index!.array, out: number[] = [], ks = [...new Set(key)];
    g.clearGroups();
    for (const k of ks) {
        const st = out.length;
        src.groups.forEach((gr, i) => { if (key[i] === k) for (let j = gr.start; j < gr.start + gr.count; j++) out.push(idx[j]!); });
        g.addGroup(st, out.length - st, k);
    }
    g.setIndex(out);
    return g;
}

type Geo = ReturnType<typeof makeGeo>;
function makeGeo() {
    const torso = roundedBox(2, 2, 1, 0.1, 3), limb = roundedBox(1, 2, 1, 0.1, 3);
    return {
        torso: regroup(torso, [0, 0, 0, 0, 4, 5]), limb: regroup(limb, [0, 0, 2, 3, 0, 0]), torsoFull: torso, limbFull: limb,
        head: roundedBox(1.3, 1.3, 1.3, 0.3, 5),
        face: new THREE.PlaneGeometry(1.15, 1.15), hairCap: roundedBox(1.44, 0.5, 1.44, 0.2, 3), hairBack: roundedBox(1.44, 1.0, 0.42, 0.18, 3),
        sphere: new THREE.SphereGeometry(1, 16, 12), cone: new THREE.ConeGeometry(1, 1, 8), cyl: new THREE.CylinderGeometry(1, 1, 1, 18),
        capDome: new THREE.SphereGeometry(0.78, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2),
        beanieDome: new THREE.SphereGeometry(0.8, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2),
        crownRing: new THREE.CylinderGeometry(0.62, 0.62, 0.4, 16, 1, true),
        band: new THREE.TorusGeometry(0.78, 0.08, 8, 20, Math.PI),
        halo: new THREE.TorusGeometry(0.55, 0.07, 8, 28),
        backpack: roundedBox(1.6, 1.8, 0.7, 0.2, 3), cape: roundedBox(1.9, 3.3, 0.1, 0.04, 2), neck: roundedBox(0.25, 2.2, 0.15, 0.05, 2),
    };
}
let GEO: Geo | null = null;
/** the avatar's shared geometries (made on first use, kept for the page's life) */
export function avatarGeo(): Geo { return GEO ??= makeGeo(); }

// ---------- shared materials and textures, counted ----------
interface Entry { v: THREE.Material | THREE.Texture; n: number; deps: string[] }
const shared = new Map<string, Entry>();
function use<T extends THREE.Material | THREE.Texture>(key: string, make: () => T, deps: string[] = []): T {
    let e = shared.get(key);
    if (!e) { e = { v: make(), n: 0, deps }; shared.set(key, e); }
    e.n++;
    return e.v as T;
}
function release(key: string): void {
    const e = shared.get(key);
    if (!e || --e.n > 0) return;
    shared.delete(key);
    e.v.dispose();
    for (const d of e.deps) release(d);
}
/** how many shared avatar materials and textures are alive (for tests and leak checks) */
export const avatarCacheSize = (): number => shared.size;

function shade(hex: string, k: number): string { const c = new THREE.Color(hex); c.multiplyScalar(k); return '#' + c.getHexString(); }

function drawFace(g: CanvasRenderingContext2D, id: Face): void {
    g.strokeStyle = g.fillStyle = '#111'; g.lineWidth = 6; g.lineCap = 'round';
    const eye = (x: number, y: number, rx = 7, ry = 11) => { g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, 7); g.fill(); };
    const smile = (r = 24, a = 0.18) => { g.beginPath(); g.arc(64, 64, r, Math.PI * a, Math.PI * (1 - a)); g.stroke(); };
    const closed = (x: number, y: number) => { g.beginPath(); g.arc(x, y + 4, 8, Math.PI * 1.15, Math.PI * 1.85); g.stroke(); };
    const rr = (x: number, y: number, w: number, h: number, r: number) => { g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h); g.fill(); };
    switch (id) {
        case 'smile': eye(46, 52); eye(82, 52); smile(); break;
        case 'grin': eye(46, 50); eye(82, 50); g.beginPath(); g.moveTo(40, 72); g.quadraticCurveTo(64, 104, 88, 72); g.closePath(); g.fill(); g.fillStyle = '#fff'; g.fillRect(48, 73, 32, 6); break;
        case 'happy': closed(46, 52); closed(82, 52); smile(22, 0.12); break;
        case 'cool': g.fillRect(30, 42, 68, 8); rr(32, 44, 28, 18, 6); rr(68, 44, 28, 18, 6); g.beginPath(); g.arc(70, 72, 16, Math.PI * 0.25, Math.PI * 0.75); g.stroke(); break;
        case 'wink': eye(46, 52); g.beginPath(); g.moveTo(74, 52); g.lineTo(90, 52); g.stroke(); smile(); break;
        case 'shock': g.lineWidth = 5; g.beginPath(); g.arc(46, 50, 9, 0, 7); g.stroke(); g.beginPath(); g.arc(82, 50, 9, 0, 7); g.stroke(); eye(46, 50, 3, 3); eye(82, 50, 3, 3); g.beginPath(); g.ellipse(64, 84, 9, 12, 0, 0, 7); g.fill(); break;
        case 'angry': g.beginPath(); g.moveTo(34, 38); g.lineTo(54, 46); g.moveTo(94, 38); g.lineTo(74, 46); g.stroke(); eye(46, 56, 6, 8); eye(82, 56, 6, 8); g.beginPath(); g.arc(64, 96, 18, Math.PI * 1.2, Math.PI * 1.8); g.stroke(); break;
        case 'sleepy': g.beginPath(); g.moveTo(36, 54); g.lineTo(56, 54); g.moveTo(72, 54); g.lineTo(92, 54); g.stroke(); g.beginPath(); g.ellipse(64, 82, 6, 5, 0, 0, 7); g.fill(); g.font = '700 18px sans-serif'; g.fillText('z', 96, 30); g.font = '700 13px sans-serif'; g.fillText('z', 106, 18); break;
        case 'tongue': eye(46, 52); eye(82, 52); smile(); g.fillStyle = '#ff6b8b'; g.beginPath(); g.ellipse(70, 92, 8, 10, 0, 0, Math.PI); g.fill(); break;
        case 'blush': eye(46, 52); eye(82, 52); smile(20, 0.2); g.fillStyle = 'rgba(255,105,140,0.6)'; g.beginPath(); g.ellipse(32, 72, 10, 6, 0, 0, 7); g.fill(); g.beginPath(); g.ellipse(96, 72, 10, 6, 0, 0, 7); g.fill(); break;
    }
}

type Shirt = AvatarConfig['shirt'];
function drawShirt(g: CanvasRenderingContext2D, w: number, h: number, sh: Shirt, back: boolean): void {
    const c = sh.color, c2 = sh.color2, dk = shade(c, 0.7);
    g.fillStyle = c; g.fillRect(0, 0, w, h);
    switch (sh.style) {
        case 'tee': if (!back) { g.strokeStyle = dk; g.lineWidth = 6; g.beginPath(); g.arc(64, 0, 22, 0, Math.PI); g.stroke(); } break;
        case 'stripes': g.fillStyle = c2; for (let y = 8; y < h; y += 26) g.fillRect(0, y, w, 12); break;
        case 'hoodie': g.strokeStyle = dk; g.lineWidth = 6; g.beginPath(); g.arc(64, 0, 34, 0, Math.PI); g.stroke(); if (!back) { g.fillStyle = dk; g.fillRect(30, 76, 68, 34); g.strokeStyle = '#f2f2f2'; g.lineWidth = 3; g.beginPath(); g.moveTo(54, 30); g.lineTo(54, 58); g.moveTo(74, 30); g.lineTo(74, 58); g.stroke(); } break;
        case 'jacket': if (!back) { g.fillStyle = c2; g.fillRect(40, 0, 48, h); g.fillStyle = shade(c2, 0.6); g.beginPath(); g.moveTo(52, 50); g.lineTo(76, 50); g.lineTo(64, 74); g.fill(); g.fillStyle = dk; g.fillRect(36, 0, 6, h); g.fillRect(86, 0, 6, h); g.fillRect(0, h - 14, 40, 14); g.fillRect(88, h - 14, 40, 14); } break;
        case 'star': if (!back) { g.fillStyle = c2; g.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 15 : 34; g.lineTo(64 + Math.cos(a) * r, 66 + Math.sin(a) * r); } g.fill(); } break;
        case 'suit': if (!back) { g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(44, 0); g.lineTo(84, 0); g.lineTo(64, 64); g.fill(); g.fillStyle = c2; g.beginPath(); g.moveTo(60, 6); g.lineTo(68, 6); g.lineTo(72, 50); g.lineTo(64, 62); g.lineTo(56, 50); g.fill(); g.fillStyle = shade(c, 1.3); g.beginPath(); g.arc(50, 88, 3, 0, 7); g.arc(50, 106, 3, 0, 7); g.fill(); } break;
        case 'sport': g.fillStyle = c2; g.fillRect(0, 0, w, 14); g.font = '900 64px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('7', 64, 72); break;
        case 'tank': g.fillStyle = dk; g.fillRect(0, 0, w, 6); break;
    }
}

function drawLimb(g: CanvasRenderingContext2D, w: number, h: number, top: string, topFrac: number, mid: string, bottom: string | null, bottomFrac: number, seams: string): void {
    g.fillStyle = mid; g.fillRect(0, 0, w, h);
    g.fillStyle = top; g.fillRect(0, 0, w, h * topFrac);
    if (bottomFrac && bottom) { g.fillStyle = bottom; g.fillRect(0, h * (1 - bottomFrac), w, h * bottomFrac); g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(0, h - 3, w, 3); }
    if (seams === 'jeans') { g.strokeStyle = 'rgba(255,255,255,0.22)'; g.lineWidth = 1; g.beginPath(); g.moveTo(w / 2, 0); g.lineTo(w / 2, h * (1 - bottomFrac)); g.stroke(); }
    if (seams === 'cargo') { g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(6, 20, 20, 12); }
    if (seams === 'track') { g.fillStyle = '#ffffff'; g.fillRect(0, 0, 4, h * (1 - bottomFrac)); g.fillRect(w - 4, 0, 4, h * (1 - bottomFrac)); }
}

export interface AvatarMesh {
    root: THREE.Group;
    body: THREE.Group;
    torso: THREE.Mesh;
    headPivot: THREE.Group;
    armL: THREE.Group;
    armR: THREE.Group;
    legL: THREE.Group;
    legR: THREE.Group;
    /** every mesh (they fly apart when a character falls to pieces) */
    parts: THREE.Mesh[];
    cfg: AvatarConfig;
    /** the shared materials it uses (released by disposeAvatar) */
    keys: string[];
    /** set by disposeAvatar (a Blender model that arrives later is then not added) */
    disposed?: boolean;
}

export interface StdOpts { roughness?: number; metalness?: number; emissive?: string; emissiveIntensity?: number; double?: boolean }

let ownSeq = 0;

export interface BuildAvatarOptions {
    /**
     * Give this avatar materials of its own. Normally everyone dressed alike shares materials, so fading or
     * tinting one would change them all. Textures are still shared.
     */
    ownMaterials?: boolean;
}

/** build the meshes for a look. Free them with disposeAvatar(). */
export function buildAvatar(cfg: AvatarConfig, opts: BuildAvatarOptions = {}): AvatarMesh {
    const G = avatarGeo(), keys: string[] = [];
    const own = opts.ownMaterials ? `own${++ownSeq}|` : '';
    const std = (color: string, o: StdOpts = {}): THREE.MeshStandardMaterial => {
        const k = `${own}std|${color}|${o.roughness ?? 0.55}|${o.metalness ?? 0}|${o.emissive ?? ''}|${o.emissiveIntensity ?? 1}|${o.double ? 1 : 0}`;
        keys.push(k);
        return use(k, () => new THREE.MeshStandardMaterial({ color, roughness: o.roughness ?? 0.55, metalness: o.metalness ?? 0, emissive: o.emissive ?? '#000000', emissiveIntensity: o.emissiveIntensity ?? 1, side: o.double ? THREE.DoubleSide : THREE.FrontSide }));
    };
    const texMat = (tk: string, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void, w: number, h: number, color = '#ffffff'): THREE.MeshStandardMaterial => {
        const mk = `${own}tm|${tk}|${color}`;
        keys.push(mk);
        return use(mk, () => {
            const tex = use('tex|' + tk, () => canvasTex(w, h, draw, false));
            return new THREE.MeshStandardMaterial({ map: tex, color, roughness: 0.6 });
        }, ['tex|' + tk]);
    };
    const skin = std(cfg.skin);
    const sh = cfg.shirt, shKey = `${sh.style}|${sh.color}|${sh.color2}`;
    const shirtSide = std(sh.color);
    const front = texMat('shirtF|' + shKey, (g, w, h) => drawShirt(g, w, h, sh, false), 128, 128);
    const backM = texMat('shirtB|' + shKey, (g, w, h) => drawShirt(g, w, h, sh, true), 128, 128);
    const sleeveFrac = sh.style === 'tank' ? 0.06 : sh.sleeves === 'long' ? 0.86 : 0.4;
    const armSide = texMat(`arm|${sh.color}|${sleeveFrac}|${cfg.skin}`, (g, w, h) => drawLimb(g, w, h, sh.color, sleeveFrac, cfg.skin, null, 0, ''), 32, 64);
    const armTop = std(sh.style === 'tank' ? cfg.skin : sh.color);
    const ps = cfg.pants.style, pc = cfg.pants.color;
    const legSide = texMat(`leg|${ps}|${pc}|${cfg.skin}|${cfg.shoes}`, (g, w, h) => drawLimb(g, w, h, pc, ps === 'shorts' ? 0.42 : 1, ps === 'shorts' ? cfg.skin : pc, cfg.shoes, 0.18, ps), 32, 64);
    const legTop = std(pc), legBottom = std(cfg.shoes);

    const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
    const parts: THREE.Mesh[] = [];
    const add = <M extends THREE.Mesh>(parent: THREE.Object3D, mesh: M): M => { mesh.castShadow = true; parent.add(mesh); parts.push(mesh); return mesh; };
    const state = { disposed: false as boolean | undefined };
    /** an item modelled in Blender (models.ts): its meshes are in the parent's space already; tint parts take `color` */
    const model = (cat: ModelCat, id: string, parent: THREE.Object3D, color: string, lift = 0) => {
        const attach = () => {
            const list = modelParts(cat, id);
            if (!list || state.disposed) return;
            for (const p of list) {
                const look = GROUP_LOOK[p.group], tint = p.group === 'tint', glow = p.group === 'glow';
                const k = `${own}glb|${cat}|${id}|${p.group}|${tint ? color : ''}`;
                keys.push(k);
                const m = use(k, () => new THREE.MeshStandardMaterial({
                    map: p.map, color: tint ? color : '#ffffff', roughness: look.roughness, metalness: look.metalness,
                    emissive: glow ? '#ffffff' : '#000000', emissiveMap: glow ? p.map : null, emissiveIntensity: glow ? 0.7 : 1,
                }));
                add(parent, new THREE.Mesh(p.geo, m)).position.y = lift;
            }
        };
        if (modelsLoaded()) attach(); else whenModelsLoaded(attach);
    };
    // the merged torso geometry has groups 0 (sides), 4 (front), 5 (back)
    const torso = add(body, new THREE.Mesh(G.torso, [shirtSide, shirtSide, shirtSide, shirtSide, front, backM])); torso.position.y = 3;
    const headPivot = new THREE.Group(); headPivot.position.y = 4; body.add(headPivot);
    const head = add(headPivot, new THREE.Mesh(G.head, skin)); head.position.y = 0.68;
    keys.push('face|' + cfg.face);
    const faceM = use('face|' + cfg.face, () => {
        const tex = use('facetex|' + cfg.face, () => canvasTex(128, 128, (g) => drawFace(g, cfg.face), false));
        return new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    }, ['facetex|' + cfg.face]);
    const face = new THREE.Mesh(G.face, faceM); face.position.set(0, 0.66, 0.652); headPivot.add(face); parts.push(face);
    const limb = (x: number, y: number, mats: THREE.Material[]) => { const piv = new THREE.Group(); piv.position.set(x, y, 0); body.add(piv); const m = add(piv, new THREE.Mesh(G.limb, mats)); m.position.y = -1; return piv; };
    const armMats = [armSide, armSide, armTop, skin, armSide, armSide];
    const armL = limb(1.5, 4, armMats), armR = limb(-1.5, 4, armMats);
    const legMats = [legSide, legSide, legTop, legBottom, legSide, legSide];
    const legL = limb(0.5, 2, legMats), legR = limb(-0.5, 2, legMats);

    // ---- hair ----
    const hm = std(cfg.hairColor, { roughness: 0.8 });
    const H = (geo: THREE.BufferGeometry, x: number, y: number, z: number, sx: number, sy: number, sz: number, rx = 0, ry = 0, rz = 0) => { const m = add(headPivot, new THREE.Mesh(geo, hm)); m.position.set(x, 0.68 + y, z); m.scale.set(sx, sy, sz); m.rotation.set(rx, ry, rz); return m; };
    const cap = () => H(G.hairCap, 0, 0.5, -0.02, 1, 1, 1);
    switch (cfg.hair) {
        case 'short': cap(); H(G.hairBack, 0, 0.12, -0.55, 1, 1, 1); break;
        case 'swoop': cap(); H(G.hairBack, 0, 0.1, -0.55, 1, 1, 1); H(G.hairCap, 0.18, 0.36, 0.5, 0.75, 0.9, 0.42, 0.2, 0, -0.32); H(G.hairCap, -0.62, 0.15, 0.1, 0.18, 1.4, 0.8); H(G.hairCap, 0.62, 0.15, 0.1, 0.18, 1.4, 0.8); break;
        case 'spiky': H(G.hairCap, 0, 0.42, -0.02, 0.98, 0.9, 0.98); for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2; H(G.cone, Math.cos(a) * 0.38, 0.85, Math.sin(a) * 0.38 - 0.05, 0.22, 0.75, 0.22, Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5); } H(G.cone, 0, 0.95, 0, 0.25, 0.8, 0.25); break;
        case 'long': cap(); H(G.hairBack, 0, -0.35, -0.58, 1, 1.9, 1); H(G.hairCap, -0.68, -0.2, -0.05, 0.16, 2.6, 0.85); H(G.hairCap, 0.68, -0.2, -0.05, 0.16, 2.6, 0.85); break;
        case 'bun': cap(); H(G.sphere, 0, 0.85, -0.42, 0.38, 0.38, 0.38); break;
        case 'curly': for (let i = 0; i < 11; i++) { const a = i / 11 * Math.PI * 2; H(G.sphere, Math.cos(a) * 0.55, 0.45 + (i % 2) * 0.12, Math.sin(a) * 0.55 - 0.08, 0.36, 0.36, 0.36); } H(G.sphere, 0, 0.62, 0, 0.55, 0.42, 0.55); break;
        case 'mohawk': H(G.hairCap, 0, 0.72, -0.05, 0.22, 1.9, 1.05); break;
        case 'pigtails': cap(); H(G.hairBack, 0, 0.12, -0.55, 1, 1, 1); H(G.sphere, 0.85, 0.1, -0.25, 0.3, 0.42, 0.3); H(G.sphere, -0.85, 0.1, -0.25, 0.3, 0.42, 0.3); break;
        case 'buzz': H(G.hairCap, 0, 0.5, -0.04, 0.97, 0.55, 0.97); break;
        case 'none': break;
        default: model('hair', cfg.hair, headPivot, cfg.hairColor); break;
    }

    // ---- hat ----
    const T = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number, rx = 0, ry = 0, rz = 0) => { const o = add(headPivot, new THREE.Mesh(geo, m)); o.position.set(x, 0.68 + y, z); o.scale.set(sx, sy, sz); o.rotation.set(rx, ry, rz); return o; };
    const hairUp = HAIR_LIFT[cfg.hair] ?? 0;
    if (cfg.hat !== 'none') {
        const hc = std(cfg.hatColor, { roughness: 0.6 });
        switch (cfg.hat) {
            case 'cap': T(G.capDome, hc, 0, 0.42 + hairUp, -0.02, 1, 0.8, 1); T(G.hairCap, hc, 0, 0.45 + hairUp, 0.72, 0.8, 0.16, 0.6); break;
            case 'beanie': T(G.beanieDome, hc, 0, 0.36 + hairUp, -0.02, 1, 0.95, 1); T(G.cyl, std(shade(cfg.hatColor, 0.75)), 0, 0.42 + hairUp, -0.02, 0.82, 0.24, 0.82); T(G.sphere, std('#ffffff'), 0, 1.2 + hairUp, 0, 0.2, 0.2, 0.2); break;
            case 'tophat': T(G.cyl, hc, 0, 1.2 + hairUp, 0, 0.55, 1.1, 0.55); T(G.cyl, hc, 0, 0.66 + hairUp, 0, 0.92, 0.08, 0.92); T(G.cyl, std('#111111'), 0, 0.82 + hairUp, 0, 0.56, 0.2, 0.56); break;
            case 'crown': { const gold = std('#ffcc33', { metalness: 0.7, roughness: 0.3, emissive: '#5a3c00', emissiveIntensity: 0.4, double: true }); T(G.crownRing, gold, 0, 0.75 + hairUp, 0, 1, 1, 1); for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; T(G.cone, gold, Math.cos(a) * 0.58, 1.07 + hairUp, Math.sin(a) * 0.58, 0.15, 0.32, 0.15); } break; }
            case 'headphones': T(G.band, hc, 0, 0.02, 0, 1, 1, 1); for (const sx of [-1, 1]) T(G.cyl, std('#222222'), sx * 0.74, 0, 0, 0.32, 0.22, 0.32, 0, 0, Math.PI / 2); break;
            case 'catears': for (const sx of [-1, 1]) { T(G.cone, hc, sx * 0.4, 0.95 + hairUp * 0.5, 0, 0.26, 0.55, 0.16, 0, 0, -sx * 0.25); T(G.cone, std('#ffb6c1'), sx * 0.4, 0.92 + hairUp * 0.5, 0.06, 0.15, 0.4, 0.08, 0, 0, -sx * 0.25); } break;
            case 'halo': T(G.halo, std('#ffe066', { emissive: '#ffd000', emissiveIntensity: 0.9 }), 0, 1.25 + hairUp, 0, 1, 1, 1, Math.PI / 2); break;
            case 'wizard': T(G.cone, hc, -0.05, 1.4 + hairUp, -0.05, 0.75, 1.6, 0.75, -0.12, 0, 0.08); T(G.cyl, hc, 0, 0.62 + hairUp, 0, 1.05, 0.06, 1.05); T(G.sphere, std('#ffe066', { emissive: '#ffd000', emissiveIntensity: 0.6 }), 0.25, 1.2 + hairUp, 0.55, 0.12, 0.12, 0.12); break;
            case 'bandana': T(G.hairCap, hc, 0, 0.32, -0.02, 1.02, 0.55, 1.02); T(G.sphere, hc, 0, 0.3, -0.78, 0.18, 0.14, 0.14); break;
            default: model('hat', cfg.hat, headPivot, cfg.hatColor, hairUp); break;
        }
    }

    // ---- back item ----
    const B = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number, rx = 0, ry = 0, rz = 0) => { const o = add(body, new THREE.Mesh(geo, m)); o.position.set(x, y, z); o.scale.set(sx, sy, sz); o.rotation.set(rx, ry, rz); return o; };
    if (cfg.back !== 'none') {
        const bc = std(cfg.backColor);
        switch (cfg.back) {
            case 'backpack': B(G.backpack, bc, 0, 3.05, -0.85, 1, 1, 1); B(G.limbFull, std(shade(cfg.backColor, 0.7)), 0, 2.6, -1.22, 1.1, 0.35, 0.12); break;
            case 'cape': B(G.cape, bc, 0, 2.5, -0.62, 1, 1, 1, 0.12); break;
            case 'wings': for (const sx of [-1, 1]) B(G.sphere, std('#ffffff', { emissive: '#dfe8ff', emissiveIntensity: 0.3 }), sx * 1.05, 3.5, -0.75, 1.1, 0.55, 0.12, 0, sx * 0.4, sx * -0.5); break;
            case 'guitar': B(G.sphere, bc, 0.3, 2.4, -0.7, 0.75, 0.9, 0.22, 0, 0, 0.5); B(G.neck, std('#5d4037'), -0.45, 3.6, -0.7, 1, 1, 1, 0, 0, 0.5); break;
            default: model('back', cfg.back, body, cfg.backColor); break;
        }
    }
    const av: AvatarMesh = { root, body, torso, headPivot, armL, armR, legL, legR, parts, cfg, keys };
    Object.defineProperty(av, 'disposed', { get: () => state.disposed, set: (v: boolean) => { state.disposed = v; }, enumerable: true });
    return av;
}

/** free what buildAvatar() made (shared geometry stays; shared materials go when nobody uses them) */
export function disposeAvatar(av: AvatarMesh): void {
    av.disposed = true;
    av.root.removeFromParent();
    for (const p of av.parts) p.removeFromParent();
    for (const k of av.keys) release(k);
    av.keys.length = 0;
}
