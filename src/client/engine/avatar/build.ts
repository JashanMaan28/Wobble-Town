// The blocky six-part avatar: torso, head with a face, two arms, two legs, plus the accessories modelled in Blender
// (models.ts): hair, a hat, a face item, a neck item, a shoulder pet and a back item. The Wobble RNG drops are drawn in
// code instead (procedural.ts).
// Geometries are shared by every avatar; materials and textures are shared by look (two bots in white shoes use
// one material) and freed when the last avatar using them goes.

import * as THREE from 'three';
import { canvasTex } from '../textures';
import { clamp } from '../math';
import { HAIR_LIFT, HAT_LIFT, HOOD_HATS, type AvatarConfig, type Face } from './items';
import { GROUP_LOOK, PKG_PARTS, modelParts, modelsLoaded, packageParts, tinted, whenModelsLoaded, type ModelCat, type ModelPart } from './models';
import { buildDrop } from './procedural';
import { isDrop } from '../../../shared/shop';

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
        face: new THREE.PlaneGeometry(1.15, 1.15),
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
    /** the material for one part of a modelled item (Blender's are textured; Sculta's bring their own material) */
    const partMat = (cat: string, id: string, i: number, p: ModelPart, color: string): THREE.MeshStandardMaterial => {
        const look = GROUP_LOOK[p.group], tint = tinted(p.group), glow = p.group === 'glow';
        if (p.src) {
            const src = p.src;
            const k = `${own}sc|${cat}|${id}|${i}|${tint ? color : ''}`;
            keys.push(k);
            return use(k, () => {
                const m = src.clone();
                if (tint) m.color.set(color);
                if (glow) m.emissiveIntensity = Math.max(m.emissiveIntensity, 1.4);
                return m;
            });
        }
        const k = `${own}glb|${cat}|${id}|${p.group}|${tint ? color : ''}`;
        keys.push(k);
        return use(k, () => new THREE.MeshStandardMaterial({
            map: p.map, color: tint ? color : '#ffffff', roughness: look.roughness, metalness: look.metalness,
            emissive: glow ? '#ffffff' : '#000000', emissiveMap: glow ? p.map : null, emissiveIntensity: glow ? 0.7 : 1,
        }));
    };
    /** an item modelled in Blender or Sculta (models.ts): its meshes are in the parent's space already; tint parts take `color` */
    const model = (cat: ModelCat, id: string, parent: THREE.Object3D, color: string, lift = 0) => {
        const attach = () => {
            const list = modelParts(cat, id);
            if (!list || state.disposed) return;
            list.forEach((p, i) => { add(parent, new THREE.Mesh(p.geo, partMat(cat, id, i, p, color))).position.y = lift; });
        };
        if (modelsLoaded()) attach(); else whenModelsLoaded(attach);
    };
    /**
     * an accessory. A Wobble RNG drop modelled in Sculta (`<id>__<group>` in public/avatar/plus) is worn like any
     * model; one that isn't modelled yet is drawn in code (procedural.ts), so modelling one replaces it with no other change.
     */
    const dropMat = (key: string, make: () => THREE.Material): THREE.Material => { const k = own + key; keys.push(k); return use(k, make); };
    const item = (cat: ModelCat, id: string, parent: THREE.Object3D, color: string, lift = 0) => {
        if (!isDrop(id)) { model(cat, id, parent, color, lift); return; }
        const wear = () => {
            if (state.disposed) return;
            if (modelParts(cat, id)) model(cat, id, parent, color, lift); else buildDrop(id, parent, add, dropMat, lift);
        };
        if (modelsLoaded()) wear(); else whenModelsLoaded(wear);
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

    // ---- a package: a whole character worn over the body (Sculta models). Until it loads the blocky body shows. ----
    const pkg = cfg.pkg && cfg.pkg !== 'none' ? cfg.pkg : '';
    if (pkg) {
        const joints = { head: headPivot, torso: body, arml: armL, armr: armR, legl: legL, legr: legR, hat: headPivot };
        const limbMesh = (j: THREE.Group) => j.children[0] as THREE.Mesh;
        const plainOf = { head: [head, face], torso: [torso], arml: [limbMesh(armL)], armr: [limbMesh(armR)], legl: [limbMesh(legL)], legr: [limbMesh(legR)], hat: [] as THREE.Mesh[] };
        const swap = () => {
            if (state.disposed || !PKG_PARTS.some((pt) => packageParts(pkg, pt))) return;
            // each part the package has hides that piece of the blocky body
            for (const pt of PKG_PARTS) {
                if (!packageParts(pkg, pt)) continue;
                for (const m of plainOf[pt]) { m.visible = false; const i = parts.indexOf(m); if (i >= 0) parts.splice(i, 1); }
            }
            for (const pt of PKG_PARTS) (packageParts(pkg, pt) ?? []).forEach((p, i) => add(joints[pt], new THREE.Mesh(p.geo, partMat('pkg', `${pkg}/${pt}`, i, p, sh.color))));
        };
        if (modelsLoaded()) swap(); else whenModelsLoaded(swap);
    }

    // ---- accessories (Blender and Sculta models); a package has its own head, so it takes no hair, hat, face or neck item ----
    // a hood or full helmet hides the hair instead of sitting on top of it
    const hood = HOOD_HATS.has(cfg.hat);
    if (cfg.hair !== 'none' && !pkg && !hood) model('hair', cfg.hair, headPivot, cfg.hairColor);
    if (cfg.hat !== 'none' && !pkg) item('hat', cfg.hat, headPivot, cfg.hatColor, hood ? 0 : (HAIR_LIFT[cfg.hair] ?? 0) * (HAT_LIFT[cfg.hat] ?? 1));
    if (cfg.faceAcc !== 'none' && !pkg) item('face', cfg.faceAcc, headPivot, cfg.accColor);
    if (cfg.neck !== 'none' && !pkg) item('neck', cfg.neck, body, cfg.accColor);
    if (cfg.shoulder !== 'none') item('shoulder', cfg.shoulder, body, cfg.accColor);
    if (cfg.back !== 'none') item('back', cfg.back, body, cfg.backColor);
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
