// The shop row's storefronts, modelled in Sculta (art/sculta/storefronts.sculta -> public/town/storefronts.glb): a
// boardwalk of false fronts dressed over the builder's plain box buildings. Every shop shares the same trim (paired
// cream pilasters, a mid cornice, a top cornice, a frame round its name board, gooseneck lamps, a hanging blade sign)
// so the row reads as one street with a steady rhythm; each has its own crown, awning and roof sign so it reads as
// itself from the fountain:
//   SCOOPS        a frosted, scalloped front with sprinkles; a striped round canopy; a three-scoop cone
//   SNIP & STYLE  a stepped deco tower with a gold sunburst; a flat gold-edged canopy; open shears
//   BEAN THERE    a cream gable with cocoa barge boards and a lit oculus; a striped sloped awning; a steaming cup
//   PIXEL ARCADE  pixel towers stepping down to frame the gamepad; a bulb-lit neon marquee
//   SLICE         a stucco arch under terracotta tiles; a scalloped awning; a slice on a pole; Juliet balconies
//   BOOK NOOK     a stepped Dutch gable with a clock; an oriel bay window; a scalloped blind; an open book
//
// It is all looks: the builder keeps every box you bump into, walk through or stand on, so entrances, interiors and
// collision are as they were. The file holds each piece once (the shared trim, the window kit, each shop's own); the
// row places them and merges them into one mesh per glaze for each half of the row (west and east of the Community
// Center): about two dozen static draw calls for all six fronts, and the half out of view (or out of the sun's shadow
// box) is skipped whole. The `paint` and `neon` glazes are white in the file and take a colour per shop (its accent)
// or per piece, baked into the vertices. Windows use the town's window material and the glow pieces its lamp
// material, so both light up with the town's lamps at night. Until the file arrives (or if it fails) the shops keep
// their plain fronts.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { TownBuildContext } from './build';
import { townMaterial, townNodes, townPiece, whenTownModels } from './models';

export type ShopKind = 'icecream' | 'salon' | 'cafe' | 'arcade' | 'pizza' | 'books';

/** the window kit's parts (node win_<part>) */
type WinPart = 'frame' | 'hood' | 'fanlight' | 'fan' | 'shutter' | 'box' | 'bloom' | 'leaf' | 'rail' | 'neon';

interface Look {
    /** the upper windows' middles, across the shop (its frame: x -15..15) */
    windows: readonly number[];
    /** which window-kit parts each upper window gets */
    kit: readonly WinPart[];
    /** shutter colour; bloom and neon colours go round the windows in turn */
    shutter?: string;
    bloom?: readonly string[];
    neon?: readonly string[];
    /** paint or neon colours for this shop's own pieces (anything not listed takes the shop's accent) */
    tint?: Readonly<Record<string, string>>;
}

const LOOKS: Record<ShopKind, Look> = {
    icecream: { windows: [-9, 0, 9], kit: ['frame', 'hood', 'fanlight', 'box', 'bloom', 'leaf'], bloom: ['#ff6fa5', '#fff3d6', '#8de2c6'] },
    salon: { windows: [-9, 0, 9], kit: ['frame', 'fan'] },
    cafe: { windows: [-7, 7], kit: ['frame', 'shutter', 'box', 'bloom', 'leaf'], shutter: '#13586a', bloom: ['#ff8a2b', '#ffd23f'] },
    arcade: {
        windows: [-9, 0, 9], kit: ['neon'], neon: ['#33e1ff', '#ff4fd8', '#7cff6b'],
        tint: { arcade_neon_a: '#33e1ff', arcade_neon_b: '#ff4fd8', arcade_sign_btn_a: '#ff4fd8', arcade_sign_btn_b: '#33e1ff', arcade_sign_btn_c: '#7cff6b', arcade_sign_btn_d: '#ffd23f' },
    },
    pizza: { windows: [-9, 0, 9], kit: ['frame', 'hood', 'fanlight', 'rail'] },
    books: { windows: [-9, 9], kit: ['frame', 'box', 'bloom', 'leaf'], bloom: ['#ff5a6e', '#ffd23f'] },
};

/** where a shop's upper windows go (the builder puts the town's glowing panes there: 6 wide, 8 tall, from y 17) */
export function storefrontWindows(kind: ShopKind): readonly number[] { return LOOKS[kind].windows; }

/** the hanging blade sign: where its little copy of the roof sign hangs (shop frame, town axes) and how tall it is */
const BLADE = { x: 12.9, y: 11.25, z: 1.8, h: 2.7 };
/** the upper panes' foot */
const PANE_Y = 17;
/** glazes that are lights (they neither take nor cast shadows), and the ones too small to be worth a shadow */
const LIT = new Set(['glow', 'neon', 'window']);
const NO_SHADOW = new Set([...LIT, 'gold', 'cherry', 'sunflower', 'seafoam']);

interface Shop { kind: ShopKind; x: number; z: number; accent: THREE.Color }

export class Storefronts {
    private shops: Shop[] = [];
    private flushed = false;

    constructor(private c: TownBuildContext, private lamp: THREE.Material, private window: THREE.Material) {}

    /** a shop's front: its slot's middle x, the face of its front wall z (it faces +z) and its accent colour */
    add(kind: ShopKind, x: number, z: number, accent: string): void {
        this.shops.push({ kind, x, z, accent: new THREE.Color(accent) });
    }

    /** build when storefronts.glb is here (call once, after every shop is added) */
    flush(): void {
        if (this.flushed) return;
        this.flushed = true;
        whenTownModels(() => this.build());
    }

    private build(): void {
        if (!townPiece('storefronts', 'row_trim')) return;   // the file didn't load: the plain fronts stay
        // one batch per glaze for each half of the row (the shops west and east of the Community Center), so the
        // camera and the sun's shadow pass can each skip a half that's out of their view
        const batches = new Map<string, THREE.BufferGeometry[]>();
        const m = new THREE.Matrix4(), tmp = new THREE.Matrix4();
        const row = townNodes('storefronts', 'row_');
        for (const shop of this.shops) {
            const look = LOOKS[shop.kind], side = shop.x < 0 ? 'w' : 'e';
            const put = (node: string, color: string | THREE.Color) => {
                const p = townPiece('storefronts', node);
                if (!p) return;
                const key = side + '|' + p.mat, l = batches.get(key) ?? [];
                l.push(this.placed(p.geo, m, p.mat, color));
                batches.set(key, l);
            };
            m.makeTranslation(shop.x, 0, shop.z);
            const own = townNodes('storefronts', shop.kind + '_');
            for (const node of [...row, ...own]) put(node, look.tint?.[node] ?? shop.accent);
            // the upper windows' kit, round each of the builder's glowing panes
            look.windows.forEach((wx, i) => {
                m.makeTranslation(shop.x + wx, PANE_Y, shop.z);
                for (const part of look.kit) {
                    const col = part === 'shutter' ? look.shutter : part === 'bloom' ? look.bloom?.[i % look.bloom.length] : part === 'neon' ? look.neon?.[i % look.neon.length] : undefined;
                    put('win_' + part, col ?? shop.accent);
                }
            });
            // the blade sign: the roof sign again, small, turned to face along the promenade
            const sign = own.filter((n) => n.startsWith(shop.kind + '_sign_'));
            if (sign.length) {
                const box = new THREE.Box3();
                for (const n of sign) { const g = townPiece('storefronts', n)!.geo; g.computeBoundingBox(); box.union(g.boundingBox!); }
                const mid = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
                const s = BLADE.h / Math.max(size.y, size.x * 0.8);
                m.makeTranslation(shop.x + BLADE.x, BLADE.y, shop.z + BLADE.z)
                    .multiply(tmp.makeRotationY(Math.PI / 2)).multiply(tmp.makeScale(s, s, s)).multiply(tmp.makeTranslation(-mid.x, -mid.y, -mid.z));
                for (const n of sign) put(n, look.tint?.[n] ?? shop.accent);
            }
        }
        for (const [key, geos] of batches) {
            const name = key.slice(2), geo = mergeGeometries(geos, false);
            for (const g of geos) g.dispose();
            if (!geo) continue;
            geo.computeBoundingSphere();
            const mesh = this.c.addMesh(new THREE.Mesh(this.c.lib.own(geo), this.material(name)));
            // lights don't cast shadows, and the little trim and kit pieces aren't worth a shadow either
            mesh.castShadow = !NO_SHADOW.has(name); mesh.receiveShadow = !LIT.has(name);
            mesh.matrixAutoUpdate = false; mesh.updateMatrix();
        }
    }

    /** a node's geometry placed by m: position and normal only, plus a colour if its glaze takes one */
    private placed(src: THREE.BufferGeometry, m: THREE.Matrix4, mat: string, color: string | THREE.Color): THREE.BufferGeometry {
        const g = (src.index ? src.toNonIndexed() : src.clone()).applyMatrix4(m);
        for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
        if (mat === 'paint' || mat === 'neon') {
            const k = color instanceof THREE.Color ? color : new THREE.Color(color), n = g.getAttribute('position').count;
            const col = new Float32Array(n * 3);
            for (let i = 0; i < n; i++) { col[i * 3] = k.r; col[i * 3 + 1] = k.g; col[i * 3 + 2] = k.b; }
            g.setAttribute('color', new THREE.BufferAttribute(col, 3));
        }
        return g;
    }

    private mats = new Map<string, THREE.Material>();
    /** the look for a glaze in storefronts.glb */
    private material(name: string): THREE.Material {
        let m = this.mats.get(name);
        if (m) return m;
        const own = <T extends { dispose(): void }>(x: T) => this.c.lib.own(x);
        if (name === 'window') m = this.window;
        // the town's warm gold (the fountain's mirror gold goes dark on small trim with little sky to reflect)
        else if (name === 'gold') m = this.c.M.gold;
        else if (name === 'paint') m = own(new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.5 }));
        // neon: unlit, so it reads by day and blooms at night
        else if (name === 'neon') m = own(new THREE.MeshBasicMaterial({ color: '#ffffff', vertexColors: true }));
        else m = townMaterial(name, own, this.lamp);
        this.mats.set(name, m);
        return m;
    }
}
