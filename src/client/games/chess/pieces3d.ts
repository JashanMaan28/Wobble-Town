// The 3D chess pieces: chunky, low-poly toy shapes built from a few boxes, cylinders and balls merged into one
// geometry per kind, so the whole set is six shared geometries and two shared materials. A square is 1 unit wide;
// each piece stands on y = 0 and the knight looks towards -z (Black's side).

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BISHOP, KING, KNIGHT, PAWN, QUEEN, ROOK } from './rules';

const SEG = 8;

type Part = THREE.BufferGeometry;

/** a cylinder (a cone when rTop is tiny) whose bottom is at y */
function cyl(rTop: number, rBot: number, h: number, y: number, seg = SEG): Part {
    const g = new THREE.CylinderGeometry(rTop, rBot, h, seg, 1);
    g.rotateY(Math.PI / seg);
    g.translate(0, y + h / 2, 0);
    return g;
}

function box(w: number, h: number, d: number, x: number, y: number, z: number, rotY = 0, rotX = 0): Part {
    const g = new THREE.BoxGeometry(w, h, d);
    if (rotX) g.rotateX(rotX);
    if (rotY) g.rotateY(rotY);
    g.translate(x, y, z);
    return g;
}

function ball(r: number, x: number, y: number, z: number): Part {
    const g = new THREE.IcosahedronGeometry(r, 0);
    g.translate(x, y, z);
    return g;
}

/** the round foot every piece stands on */
const foot = (): Part[] => [cyl(0.33, 0.37, 0.12, 0), cyl(0.27, 0.31, 0.08, 0.12)];

function merge(parts: Part[]): THREE.BufferGeometry {
    // every part loses its index and uv, so they all merge (the icosahedron has no index of its own)
    const flat = parts.map((p) => {
        const g = p.index ? p.toNonIndexed() : p;
        g.deleteAttribute('uv');
        if (g !== p) p.dispose();
        return g;
    });
    const out = mergeGeometries(flat, false)!;
    for (const g of flat) g.dispose();
    out.computeVertexNormals();
    out.computeBoundingSphere();
    return out;
}

function build(kind: number): THREE.BufferGeometry {
    switch (kind) {
        case PAWN:
            return merge([...foot(), cyl(0.13, 0.23, 0.36, 0.2), cyl(0.21, 0.21, 0.06, 0.52), ball(0.19, 0, 0.74, 0)]);
        case ROOK: {
            const merlons: Part[] = [];
            for (let i = 0; i < 4; i++) {
                const a = i * Math.PI / 2 + Math.PI / 4;
                merlons.push(box(0.16, 0.16, 0.16, Math.sin(a) * 0.21, 1.0, Math.cos(a) * 0.21, a));
            }
            return merge([...foot(), cyl(0.23, 0.27, 0.56, 0.2), cyl(0.32, 0.29, 0.16, 0.76), ...merlons]);
        }
        case KNIGHT:
            return merge([
                ...foot(), cyl(0.2, 0.27, 0.26, 0.2),
                box(0.3, 0.52, 0.34, 0, 0.66, 0.05, 0, -0.18),     // neck, leaning forward
                box(0.28, 0.25, 0.5, 0, 0.9, -0.12),               // head
                box(0.24, 0.15, 0.22, 0, 0.78, -0.3),              // muzzle
                box(0.08, 0.14, 0.08, 0.09, 1.08, 0.04), box(0.08, 0.14, 0.08, -0.09, 1.08, 0.04),   // ears
                box(0.1, 0.5, 0.12, 0, 0.78, 0.23, 0, -0.18),      // mane
            ]);
        case BISHOP:
            return merge([...foot(), cyl(0.12, 0.24, 0.5, 0.2), cyl(0.2, 0.2, 0.06, 0.7), cyl(0.19, 0.14, 0.18, 0.76), cyl(0.02, 0.19, 0.34, 0.94), ball(0.075, 0, 1.31, 0)]);
        case QUEEN: {
            const points: Part[] = [];
            for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; points.push(ball(0.065, Math.sin(a) * 0.23, 1.1, Math.cos(a) * 0.23)); }
            return merge([...foot(), cyl(0.15, 0.27, 0.62, 0.2), cyl(0.22, 0.22, 0.06, 0.82), cyl(0.26, 0.16, 0.22, 0.88), ...points, ball(0.11, 0, 1.2, 0)]);
        }
        case KING:
        default:
            return merge([
                ...foot(), cyl(0.16, 0.28, 0.66, 0.2), cyl(0.23, 0.23, 0.06, 0.86), cyl(0.25, 0.17, 0.22, 0.92),
                box(0.09, 0.32, 0.09, 0, 1.3, 0), box(0.26, 0.09, 0.09, 0, 1.33, 0),
            ]);
    }
}

export interface PieceSet {
    geo: Record<number, THREE.BufferGeometry>;
    white: THREE.MeshStandardMaterial;
    black: THREE.MeshStandardMaterial;
    dispose(): void;
}

export function makePieceSet(): PieceSet {
    const geo: Record<number, THREE.BufferGeometry> = {};
    for (const k of [PAWN, KNIGHT, BISHOP, ROOK, QUEEN, KING]) geo[k] = build(k);
    const white = new THREE.MeshStandardMaterial({ color: '#f2d9ae', roughness: 0.55, flatShading: true });
    const black = new THREE.MeshStandardMaterial({ color: '#4a4475', roughness: 0.45, flatShading: true });
    return {
        geo, white, black,
        dispose() { for (const g of Object.values(geo)) g.dispose(); white.dispose(); black.dispose(); },
    };
}
