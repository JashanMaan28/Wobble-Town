// Flat silhouette cards behind each realm on the main page and medal road (CAG's Skyline.cs): a jagged top edge
// (hills and oaks, burial mounds and standing stones, peaks and forge chimneys, spires and domes, a black forest, a
// village with gibbets, a flat bog with drowned trees) over a fill that runs far below the view, so the card reads as
// distant land. A few tiny glowing points (embers, windows, wisps) carry the realm's accent colour. Built as a height
// field sampled along x, so every shape is a vertical-edged profile.

import * as THREE from 'three';
import { SeededRandom } from '../core/seededRandom';
import type { SkylineKind } from './realmTheme';
import { flat, linear, mix, type Rgb } from './style';

const STEP = 0.12;  // sample spacing along the card (world units)
const BELOW = 40;   // the fill reaches this far down, so its bottom edge never shows
const NONE = -1000;

const rect = (x: number, c: number, halfWidth: number, top: number): number => (Math.abs(x - c) <= halfWidth ? top : NONE);

function circle(x: number, c: number, r: number, centreY: number): number {
    const d = x - c;
    return Math.abs(d) <= r ? centreY + Math.sqrt(r * r - d * d) : NONE;
}

function ellipse(x: number, c: number, halfWidth: number, height: number, baseY: number): number {
    const d = (x - c) / halfWidth;
    return Math.abs(d) <= 1 ? baseY + height * Math.sqrt(1 - d * d) : NONE;
}

function peak(x: number, c: number, halfWidth: number, height: number, skew: number): number {
    let d = (x - c) / halfWidth;
    d = d < 0 ? d / (1 + skew) : d / (1 - skew);
    return Math.abs(d) <= 1 ? height * (1 - Math.abs(d)) : NONE;
}

/** battlements on top of a tower: merlons above `top`; a broken crown loses one side */
function notched(x: number, c: number, halfWidth: number, top: number, merlon: number, broken: boolean): number {
    const d = x - c;
    if (Math.abs(d) > halfWidth) return NONE;
    const slot = Math.floor((d + halfWidth) / (halfWidth * 2 / 5)); // 5 slots: merlon, gap, merlon, gap, merlon
    if (slot % 2 === 1) return NONE;
    if (broken && slot === 4) return top + merlon * 0.3;
    return top + merlon;
}

/** a card in its local XY plane, facing +Z, spanning x0..x1, its ground line at y = 0 */
export function card(kind: SkylineKind, x0: number, x1: number, scale: number, color: Rgb, accent: Rgb, seed: number, lights: boolean): THREE.Group {
    const rng = new SeededRandom(seed);
    const R = (): number => rng.next(0, 10000) / 10000;
    const shapes: ((x: number) => number)[] = [];
    const glows: [number, number][] = []; // light points (x, y)
    const p1 = R() * 6.28, p2 = R() * 6.28;

    const sin = Math.sin;
    const ground: (x: number) => number =
        kind === 'Hills' ? (x) => scale * (0.9 + 0.45 * sin(x * 0.21 + p1) + 0.25 * sin(x * 0.57 + p2))
            : kind === 'Mounds' ? (x) => scale * (0.55 + 0.15 * sin(x * 0.33 + p1))
                : kind === 'Peaks' ? (x) => scale * (0.8 + 0.3 * sin(x * 0.4 + p1) + 0.18 * sin(x * 1.7 + p2))
                    : kind === 'Forest' ? (x) => scale * (1.1 + 0.25 * sin(x * 0.18 + p1))
                        : kind === 'Village' ? (x) => scale * (0.6 + 0.3 * sin(x * 0.15 + p1) + 0.12 * sin(x * 0.5 + p2))
                            : kind === 'Marsh' ? (x) => scale * (0.3 + 0.04 * sin(x * 0.6 + p1))
                                : (x) => scale * (0.7 + 0.08 * sin(x * 0.5 + p1));

    const width = x1 - x0;
    switch (kind) {
        case 'Hills': {
            for (let x = x0 + R() * 2; x < x1; x += 1.4 + R() * 3.2) { // oak crowns on short trunks
                const c = x;
                const r = scale * (0.55 + R() * 0.55);
                const trunk = ground(c) + scale * (0.35 + R() * 0.5);
                shapes.push((px) => circle(px, c, r, trunk));
                shapes.push((px) => rect(px, c, scale * 0.09, trunk));
            }
            const tower = x0 + width * (0.2 + R() * 0.6); // one ruined watchtower per card, crown broken
            const towerTop = ground(tower) + scale * 2.6;
            shapes.push((px) => rect(px, tower, scale * 0.45, towerTop));
            shapes.push((px) => notched(px, tower, scale * 0.45, towerTop, scale * 0.25, true));
            glows.push([tower + scale * 0.1, towerTop - scale * 0.9]);
            break;
        }
        case 'Mounds': {
            for (let x = x0 + R() * 3; x < x1; x += 4.5 + R() * 4) { // barrows: long low domes
                const c = x;
                const w = scale * (1.6 + R() * 1.4);
                const h = scale * (1.0 + R() * 0.7);
                shapes.push((px) => ellipse(px, c, w, h, 0));
            }
            for (let x = x0 + R() * 2; x < x1; x += 1.2 + R() * 3.5) { // standing stones, a few leaning
                const c = x;
                const h = ground(c) + scale * (0.9 + R() * 1.4);
                const w = scale * (0.14 + R() * 0.12);
                const lean = (R() - 0.5) * 0.25;
                shapes.push((px) => rect(px - lean * (h - ground(c)), c, w, h));
            }
            break;
        }
        case 'Peaks': {
            for (let x = x0 - 2; x < x1 + 2; x += 2.2 + R() * 3) { // jagged peaks
                const c = x;
                const w = scale * (1.6 + R() * 2.2);
                const h = scale * (2.2 + R() * 2.6);
                const skew = (R() - 0.5) * 0.6;
                shapes.push((px) => peak(px, c, w, h, skew));
            }
            for (let x = x0 + R() * 3; x < x1; x += 3.5 + R() * 4) { // forge chimneys, embers at the mouth
                const c = x;
                const top = ground(c) + scale * (2.6 + R() * 1.6);
                shapes.push((px) => rect(px, c, scale * 0.22, top));
                shapes.push((px) => rect(px, c, scale * 0.32, top - scale * 1.8));
                glows.push([c, top + scale * 0.12]);
                glows.push([c + scale * 0.05, top + scale * 0.35]);
            }
            break;
        }
        case 'Forest': {
            for (let x = x0 - 1; x < x1 + 1; x += 0.45 + R() * 0.7) { // a wall of crowns: tall ragged spikes and round clumps
                const c = x;
                if (R() < 0.6) {
                    const w = scale * (0.4 + R() * 0.45);
                    const h = ground(c) + scale * (1.8 + R() * 2.2);
                    const skew = (R() - 0.5) * 0.5;
                    shapes.push((px) => peak(px, c, w, h, skew));
                } else {
                    const r = scale * (0.5 + R() * 0.5);
                    const top = ground(c) + scale * (1.2 + R() * 1.2);
                    shapes.push((px) => circle(px, c, r, top));
                }
            }
            for (let x = x0 + R() * 2; x < x1; x += 2.5 + R() * 3) glows.push([x, ground(x) - scale * 0.1]); // fungal glows among the roots
            break;
        }
        case 'Village': {
            for (let x = x0 + R() * 2; x < x1; x += 1.0 + R() * 1.6) { // huddled houses: walls under steep roofs
                const c = x;
                const w = scale * (0.35 + R() * 0.3);
                const wall = ground(c) + scale * (0.5 + R() * 0.5);
                const roof = wall + scale * (0.5 + R() * 0.4);
                const skew = (R() - 0.5) * 0.3;
                shapes.push((px) => rect(px, c, w, wall));
                shapes.push((px) => peak(px, c, w * 1.25, roof, skew));
                if (R() < 0.4) glows.push([c + w * 0.3, wall - scale * 0.25]); // a lit window
            }
            const bell = x0 + width * (0.25 + R() * 0.5); // one bell tower, its crown broken
            const bellTop = ground(bell) + scale * 2.4;
            shapes.push((px) => rect(px, bell, scale * 0.3, bellTop));
            shapes.push((px) => notched(px, bell, scale * 0.3, bellTop, scale * 0.2, true));
            for (let x = x0 + R() * 4; x < x1; x += 4 + R() * 5) { // gibbet posts on the rises, a brazier at the foot
                const c = x;
                const top = ground(c) + scale * (1.6 + R() * 0.5);
                shapes.push((px) => rect(px, c, scale * 0.06, top));
                shapes.push((px) => circle(px, c + scale * 0.22, scale * 0.13, top - scale * 0.45)); // the hanging cage
                glows.push([c - scale * 0.3, ground(c) + scale * 0.1]);
            }
            break;
        }
        case 'Marsh': {
            // drowned trees: bare spiky snags with a shorter broken limb beside each (a height field fills everything
            // under a crown, so leafy crowns on tall trunks would read as pillars)
            for (let x = x0 + R() * 2; x < x1; x += 1.4 + R() * 2.4) {
                const c = x;
                const h = ground(c) + scale * (1.1 + R() * 1.1);
                const w = scale * (0.1 + R() * 0.08);
                const skew = (R() - 0.5) * 0.6;
                shapes.push((px) => peak(px, c, w, h, skew));
                const side = c + (R() < 0.5 ? -1 : 1) * scale * (0.2 + R() * 0.15);
                const limb = ground(c) + (h - ground(c)) * (0.45 + R() * 0.2);
                shapes.push((px) => peak(px, side, w * 0.7, limb, 0));
            }
            for (let x = x0; x < x1; x += 0.25 + R() * 0.35) { // reeds along the waterline
                const c = x;
                const h = ground(c) + scale * (0.15 + R() * 0.25);
                shapes.push((px) => peak(px, c, scale * 0.06, h, 0));
            }
            const hut = x0 + width * (0.3 + R() * 0.4); // the hag's hut, raised above the reeds
            const eave = ground(hut) + scale * 1.0;
            shapes.push((px) => rect(px, hut, scale * 0.4, eave));
            shapes.push((px) => peak(px, hut, scale * 0.55, eave + scale * 0.45, 0.1));
            glows.push([hut + scale * 0.15, eave - scale * 0.25]);
            for (let x = x0 + R() * 3; x < x1; x += 2.2 + R() * 3) glows.push([x, ground(x) + scale * (0.3 + R() * 0.6)]); // wisps drifting over the water
            break;
        }
        default: { // spires and domes, lit windows
            for (let x = x0 + R() * 2; x < x1; x += 2.2 + R() * 3) {
                const c = x;
                const w = scale * (0.35 + R() * 0.35);
                const body = ground(c) + scale * (1.4 + R() * 1.8);
                if (R() < 0.35) {
                    const r = w * 1.6;
                    shapes.push((px) => rect(px, c, r * 0.95, body - r * 0.4));
                    shapes.push((px) => circle(px, c, r, body - r * 0.4));
                } else {
                    shapes.push((px) => rect(px, c, w, body));
                    const spire = scale * (1.2 + R() * 1.6);
                    shapes.push((px) => peak(px, c, w * 1.15, body + spire, 0));
                }
                glows.push([c, body - scale * 0.6]);
            }
        }
    }

    const height = (x: number): number => {
        let h = ground(x);
        for (const s of shapes) h = Math.max(h, s(x));
        return h;
    };

    const pos: number[] = [];
    let prevX = x0, prevH = height(x0);
    for (let x = x0 + STEP; x <= x1 + STEP * 0.5; x += STEP) {
        const h = height(x);
        // two triangles per column, wound counter-clockwise seen from +Z
        pos.push(prevX, -BELOW, 0, x, h, 0, prevX, prevH, 0);
        pos.push(prevX, -BELOW, 0, x, -BELOW, 0, x, h, 0);
        prevX = x;
        prevH = h;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.computeVertexNormals();

    const group = new THREE.Group();
    group.name = 'Skyline';
    const mesh = new THREE.Mesh(geo, flat(color));
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    group.add(mesh);

    if (lights && glows.length > 0) {
        const dot = new THREE.PlaneGeometry(0.14 * scale, 0.14 * scale);
        // Godot's unshaded material ignores emission: the dots show their plain accent colour
        const material = new THREE.MeshBasicMaterial({ color: linear(accent) });
        for (const [gx, gy] of glows) {
            if (!(gx > x0 && gx < x1)) continue;
            const m = new THREE.Mesh(dot, material);
            m.position.set(gx, gy, 0.05);
            m.castShadow = false;
            group.add(m);
        }
    }
    return group;
}

/**
 * The dusk glow behind every skyline: one long strip in its local XY plane (facing +Z), light at the horizon (y = 0)
 * and fading up into the sky. Columns along x carry each position's colours, so one realm's glow blends into the next
 * instead of meeting it at a seam. `colourAt` gives (horizon, sky) for an x.
 */
export function horizon(x0: number, x1: number, colourAt: (x: number) => [Rgb, Rgb]): THREE.Mesh {
    const rows: [number, number][] = [[-BELOW, 0], [0, 0], [3.5, 0.45], [8, 0.8], [15, 1], [BELOW, 1]];
    const pos: number[] = [];
    const col: number[] = [];
    const COLUMN = 2;
    const put = (x: number, y: number, c: Rgb): void => {
        const l = linear(c);
        pos.push(x, y, 0);
        col.push(l.r, l.g, l.b);
    };
    for (let x = x0; x < x1; x += COLUMN) {
        const [ha, sa] = colourAt(x);
        const [hb, sb] = colourAt(x + COLUMN);
        for (let r = 0; r < rows.length - 1; r++) {
            const [y0, m0] = rows[r];
            const [y1, m1] = rows[r + 1];
            const a0 = mix(ha, sa, m0), a1 = mix(ha, sa, m1), b0 = mix(hb, sb, m0), b1 = mix(hb, sb, m1);
            put(x, y0, a0); put(x + COLUMN, y0, b0); put(x + COLUMN, y1, b1);
            put(x, y0, a0); put(x + COLUMN, y1, b1); put(x, y1, a1);
        }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, material);
    mesh.name = 'Horizon';
    mesh.castShadow = false;
    return mesh;
}
