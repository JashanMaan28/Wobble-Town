// The Wobble RNG drops (shared/shop.ts, `drop: true`), drawn in code instead of modelled: a clover pendant, a halo, a
// visor, a wisp on the shoulder, starlight wings, a crown and a rift ring on the back. Nobody can buy them; they only
// drop from a roll (shared/rng/drops.ts), and the server strips them from anyone who doesn't own one.
//
// Each comes as meshes in the space of the joint it's worn on (the head pivot for head items, the body for the rest:
// the torso is 2 wide, 2 tall and 1 deep with its middle at y 3, the head a 1.3 cube with its middle at y 0.68 of the
// head pivot, facing +z). The meshes hang off a wrapper group that moves them (a bob, a flap, a spin), so when a
// character falls to pieces and its parts are flung as debris the pieces stop moving with the wrapper on their own.
// Geometries are made once and kept; materials go through buildAvatar's shared, counted cache.

import * as THREE from 'three';

/** buildAvatar's material cache: the same key gives the same material, freed with the avatar */
export type DropMat = (key: string, make: () => THREE.Material) => THREE.Material;
/** buildAvatar's add: puts a mesh on a parent and counts it as one of the avatar's parts */
export type DropAdd = (parent: THREE.Object3D, mesh: THREE.Mesh) => THREE.Mesh;

const GEO = new Map<string, THREE.BufferGeometry>();
const geo = (k: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry => {
    let g = GEO.get(k);
    if (!g) { g = make(); GEO.set(k, g); }
    return g;
};

const now = (): number => performance.now() / 1000;
const std = (color: string, o: { emissive?: string; ei?: number; metal?: number; rough?: number; opacity?: number; double?: boolean } = {}) => () => new THREE.MeshStandardMaterial({
    color, emissive: o.emissive ?? '#000000', emissiveIntensity: o.ei ?? 1, metalness: o.metal ?? 0, roughness: o.rough ?? 0.5,
    transparent: o.opacity !== undefined, opacity: o.opacity ?? 1, depthWrite: o.opacity === undefined, side: o.double ? THREE.DoubleSide : THREE.FrontSide,
});
const GOLD = std('#ffcf4a', { emissive: '#ff9d00', ei: 0.35, metal: 0.85, rough: 0.28 });

/** the rift's swirl: a shader with its own clock */
const RIFT_FS = /* glsl */ `
uniform float uT; varying vec2 vUv;
void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p); if (r > 1.0) discard;
    float a = atan(p.y, p.x);
    float sw = sin(a * 3.0 + r * 9.0 - uT * 2.4) * 0.5 + 0.5;
    vec3 c = mix(vec3(0.35, 0.05, 0.75), vec3(0.1, 0.95, 1.0), sw * smoothstep(1.0, 0.2, r));
    c = mix(c, vec3(1.6, 1.3, 2.0), smoothstep(0.25, 0.0, r));
    gl_FragColor = vec4(c, 0.92 * smoothstep(1.0, 0.85, r));
}`;
const UV_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';

/** a wrapper whose motion is driven by its first mesh being drawn (only while the mesh is still on the wrapper) */
function wrapper(parent: THREE.Object3D, move?: (g: THREE.Group, t: number) => void): THREE.Group {
    const g = new THREE.Group();
    parent.add(g);
    if (move) g.userData.move = move;
    return g;
}
function drive(m: THREE.Mesh, g: THREE.Group): void {
    const move = g.userData.move as ((g: THREE.Group, t: number) => void) | undefined;
    if (!move) return;
    m.onBeforeRender = () => {
        if (m.parent !== g) return;
        move(g, now());
        g.updateMatrixWorld(true);
    };
}

/**
 * Put a Wobble RNG drop on `parent` (the head pivot for hats and face items, the body for the rest). `lift` raises a
 * hat over a big hairdo. false if `id` isn't one of them.
 */
export function buildDrop(id: string, parent: THREE.Object3D, add: DropAdd, mat: DropMat, lift = 0): boolean {
    const part = (g: THREE.Group, gk: string, makeGeo: () => THREE.BufferGeometry, mk: string, makeMat: () => THREE.Material, shadow = true): THREE.Mesh => {
        const m = add(g, new THREE.Mesh(geo(gk, makeGeo), mat('drop|' + mk, makeMat)));
        m.castShadow = shadow;
        return m;
    };
    switch (id) {
        case 'rng_pendant': {
            // a thin gold chain round the neck and a four-leaf clover on the chest
            const g = wrapper(parent);
            // (tipped forward: low on the chest in front, hidden under the head at the back)
            const chain = part(g, 'pend-chain', () => new THREE.TorusGeometry(0.62, 0.035, 6, 48), 'gold', GOLD, false);
            chain.position.set(0, 3.98, 0.02); chain.rotation.x = Math.PI / 2 + 0.45;
            const leaf = std('#1fae5b', { emissive: '#0f8a43', ei: 0.45, rough: 0.35 });
            for (let i = 0; i < 4; i++) {
                const a = i * Math.PI / 2 + Math.PI / 4;
                const l = part(g, 'pend-leaf', () => new THREE.CylinderGeometry(0.13, 0.13, 0.06, 18).rotateX(Math.PI / 2), 'leaf', leaf);
                l.position.set(Math.cos(a) * 0.12, 3.35 + Math.sin(a) * 0.12, 0.55);
            }
            const mid = part(g, 'pend-mid', () => new THREE.SphereGeometry(0.06, 10, 8), 'gold', GOLD);
            mid.position.set(0, 3.35, 0.59);
            const ring = part(g, 'pend-ring', () => new THREE.TorusGeometry(0.29, 0.025, 6, 30), 'gold', GOLD);
            ring.position.set(0, 3.35, 0.55);
            return true;
        }
        case 'rng_halo': {
            // a gold ring floating over the head, slowly turning, with four sparks on it
            const g = wrapper(parent, (w, t) => { w.position.y = lift + Math.sin(t * 1.6) * 0.06; w.rotation.y = t * 0.6; });
            const ring = part(g, 'halo-ring', () => new THREE.TorusGeometry(0.62, 0.075, 10, 48).rotateX(Math.PI / 2), 'halo', std('#ffd76a', { emissive: '#ffae00', ei: 1.1, metal: 0.6, rough: 0.3 }), false);
            ring.position.y = 1.78;
            drive(ring, g);
            for (let i = 0; i < 4; i++) {
                const a = i * Math.PI / 2;
                const s = part(g, 'halo-spark', () => new THREE.OctahedronGeometry(0.1, 0), 'spark', std('#ffffff', { emissive: '#fff6c8', ei: 3 }), false);
                s.position.set(Math.cos(a) * 0.62, 1.78, Math.sin(a) * 0.62); s.scale.y = 1.8;
            }
            g.position.y = lift;
            return true;
        }
        case 'rng_visor': {
            // a curved glass band across the eyes, glowing teal into pink, in a silver frame
            const g = wrapper(parent);
            const glass = part(g, 'visor-glass', () => {
                // (round the front of the head, clear of its rounded corners)
                const c = new THREE.CylinderGeometry(0.81, 0.81, 0.32, 32, 1, true, -1.05, 2.1);
                // teal at one end to pink at the other
                const pos = c.attributes.position!, col = new Float32Array(pos.count * 3), A = new THREE.Color('#3cf2e0'), B = new THREE.Color('#ff4fd8'), k = new THREE.Color();
                for (let i = 0; i < pos.count; i++) { k.copy(A).lerp(B, THREE.MathUtils.clamp(pos.getX(i) / 1.4 + 0.5, 0, 1)); col.set([k.r, k.g, k.b], i * 3); }
                c.setAttribute('color', new THREE.BufferAttribute(col, 3));
                return c;
            }, 'visor', () => new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false }), false);
            glass.position.y = 0.74;
            for (const y of [0.9, 0.58]) {
                // (a torus arc starts at +x and turns toward +z once laid flat: turned to span the glass)
                const rim = part(g, 'visor-rim', () => new THREE.TorusGeometry(0.81, 0.022, 5, 32, 2.1).rotateX(Math.PI / 2).rotateY(1.05 - Math.PI / 2), 'silver', std('#dfe6f2', { metal: 0.9, rough: 0.25 }), false);
                rim.position.y = y;
            }
            return true;
        }
        case 'rng_wisp': {
            // a little ball of luck bobbing over the left shoulder, two sparks circling it
            const g = wrapper(parent, (w, t) => { w.position.y = 4.95 + Math.sin(t * 2.1) * 0.12; w.rotation.y = t * 1.8; });
            g.position.set(1.5, 4.95, 0);
            const core = part(g, 'wisp-core', () => new THREE.IcosahedronGeometry(0.2, 2), 'wisp-core', std('#fff1b8', { emissive: '#ffbf1f', ei: 1.8 }), false);
            drive(core, g);
            part(g, 'wisp-shell', () => new THREE.IcosahedronGeometry(0.36, 2), 'wisp-shell', () => new THREE.MeshBasicMaterial({ color: '#ffd166', transparent: true, opacity: 0.3, depthWrite: false }), false);
            for (let i = 0; i < 2; i++) {
                const s = part(g, 'wisp-spark', () => new THREE.OctahedronGeometry(0.07, 0), 'spark', std('#ffffff', { emissive: '#fff6c8', ei: 3 }), false);
                s.position.set(i ? -0.55 : 0.55, i ? 0.12 : -0.1, 0);
            }
            return true;
        }
        case 'rng_wings': {
            // each wing a fan of three long feathers of night sky, indigo at the root to cyan at the tip, a star on each
            // tip; they open and close slowly. Unlit, so the colours stay what they are by day and glow a little at night.
            const FEATHERS = [{ len: 2.7, up: 0.95 }, { len: 2.3, up: 0.5 }, { len: 1.8, up: 0.08 }];
            const featherGeo = (len: number, side: number) => () => {
                const sh = new THREE.Shape(), w = 0.42;
                sh.moveTo(0, 0);
                sh.quadraticCurveTo(len * 0.45, w * 1.6, len, w * 0.25);
                sh.quadraticCurveTo(len * 0.6, -w * 0.7, 0, 0);
                const g = new THREE.ShapeGeometry(sh, 10);
                const pos = g.attributes.position!, col = new Float32Array(pos.count * 3), A = new THREE.Color('#2c1580'), B = new THREE.Color('#62f4ff'), C = new THREE.Color('#ffffff'), k = new THREE.Color();
                for (let i = 0; i < pos.count; i++) {
                    const f = THREE.MathUtils.clamp(pos.getX(i) / len, 0, 1);
                    k.copy(A).lerp(B, Math.min(1, f * 1.15)).lerp(C, Math.max(0, f - 0.85) * 2.5);
                    col.set([k.r, k.g, k.b], i * 3);
                }
                g.setAttribute('color', new THREE.BufferAttribute(col, 3));
                if (side < 0) g.scale(-1, 1, 1);
                return g;
            };
            const wingMat = () => new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.88, side: THREE.DoubleSide, depthWrite: false });
            const g = wrapper(parent);
            g.position.set(0, 3.45, -0.58); g.scale.setScalar(1.25);
            for (const side of [1, -1]) {
                const flap = wrapper(g, (w, t) => { w.rotation.y = side * (0.32 + Math.sin(t * 1.7) * 0.16); });
                flap.position.x = side * 0.2;
                FEATHERS.forEach((f, i) => {
                    const fe = part(flap, `wing-${side > 0 ? 'r' : 'l'}${i}`, featherGeo(f.len, side), 'wing', wingMat, false);
                    fe.rotation.z = side * f.up;
                    fe.position.z = -0.02 * i;
                    if (i === 0) drive(fe, flap);
                    const st = part(flap, 'wing-star', () => new THREE.OctahedronGeometry(0.1, 0), 'spark', std('#ffffff', { emissive: '#fff6c8', ei: 3 }), false);
                    st.position.set(side * Math.cos(f.up) * f.len * 0.97, Math.sin(f.up) * f.len * 0.97, 0.03);
                });
            }
            return true;
        }
        case 'rng_crown': {
            // a gold band with five points, a gem in each colour of luck, and a tiny die floating over it
            const g = wrapper(parent);
            g.position.y = lift;
            const band = part(g, 'crown-band', () => new THREE.CylinderGeometry(0.67, 0.63, 0.3, 30, 1, true), 'gold2', std('#ffcf4a', { emissive: '#ff9d00', ei: 0.35, metal: 0.85, rough: 0.28, double: true }));
            band.position.y = 1.42;
            const gems = ['#ff4d6d', '#3ddc84', '#4dabf7', '#b77cff', '#ffd60a'];
            for (let i = 0; i < 5; i++) {
                const a = i * Math.PI * 2 / 5;
                const spike = part(g, 'crown-spike', () => new THREE.ConeGeometry(0.13, 0.42, 4), 'gold', GOLD);
                spike.position.set(Math.sin(a) * 0.65, 1.76, Math.cos(a) * 0.65);
                const gem = part(g, 'crown-gem', () => new THREE.OctahedronGeometry(0.09, 0), 'gem' + i, std(gems[i]!, { emissive: gems[i]!, ei: 1.6, rough: 0.15 }), false);
                gem.position.set(Math.sin(a) * 0.69, 1.42, Math.cos(a) * 0.69);
            }
            const dieG = wrapper(g, (w, t) => { w.position.y = 2.35 + Math.sin(t * 1.4) * 0.08; w.rotation.set(t * 0.7, t * 1.1, 0); });
            dieG.position.y = 2.35;
            const die = part(dieG, 'crown-die', () => new THREE.BoxGeometry(0.26, 0.26, 0.26), 'die', std('#ffffff', { emissive: '#ffffff', ei: 0.5, rough: 0.3 }));
            drive(die, dieG);
            return true;
        }
        case 'rng_rift': {
            // a ring standing behind the back with a swirl of another place inside it
            const g = wrapper(parent, (w, t) => { w.rotation.z = Math.sin(t * 0.8) * 0.08; });
            g.position.set(0, 3.5, -1.0);
            const ring = part(g, 'rift-ring', () => new THREE.TorusGeometry(1.3, 0.11, 10, 56), 'rift-ring', std('#c9a8ff', { emissive: '#9d4edd', ei: 2.2, metal: 0.5, rough: 0.3 }), false);
            drive(ring, g);
            const swirl = part(g, 'rift-swirl', () => new THREE.CircleGeometry(1.24, 48), 'rift-swirl', () => new THREE.ShaderMaterial({
                uniforms: { uT: { value: 0 } }, vertexShader: UV_VS, fragmentShader: RIFT_FS, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
            }), false);
            swirl.onBeforeRender = (_r, _s, _c, _g, m) => { (m as THREE.ShaderMaterial).uniforms.uT!.value = now(); };
            for (let i = 0; i < 6; i++) {
                const a = i * Math.PI / 3;
                const s = part(g, 'rift-shard', () => new THREE.TetrahedronGeometry(0.12, 0), 'rift-shard', std('#7afcff', { emissive: '#3cf2e0', ei: 2.4 }), false);
                s.position.set(Math.cos(a) * 1.6, Math.sin(a) * 1.6, 0);
            }
            return true;
        }
        default:
            return false;
    }
}
