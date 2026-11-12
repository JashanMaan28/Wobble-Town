// Colour helpers: '#rrggbb' strings in and out, as the old game used them (paint cells and boxes are hex strings).

import * as THREE from 'three';

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const cache = new Map<string, [number, number, number]>();

/** a hex colour as 0..1 channels (cached) */
export function rgb(h: string): [number, number, number] {
    let v = cache.get(h);
    if (!v) { const n = parseInt(String(h).slice(1, 7), 16) || 0; v = [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; if (cache.size < 4096) cache.set(h, v); }
    return v;
}

/** how different two colours are, 0 (same) .. 1 (black and white) */
export function dist(a: string, b: string): number {
    const A = rgb(a), B = rgb(b);
    return Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]) / 1.732;
}

const hx = (v: number) => Math.round(clamp01(v) * 255).toString(16).padStart(2, '0');

/** k of the way from a to b */
export function mix(a: string, b: string, k: number): string {
    const A = rgb(a), B = rgb(b);
    return '#' + hx(A[0] + (B[0] - A[0]) * k) + hx(A[1] + (B[1] - A[1]) * k) + hx(A[2] + (B[2] - A[2]) * k);
}

/** the old game's HSL colour (three.js colour management, so it matches the paint cans exactly) */
export function hsl(h: number, s: number, l: number): string {
    return '#' + new THREE.Color().setHSL(((h % 1) + 1) % 1, s, l).getHexString(THREE.SRGBColorSpace);
}

/** the picker's hue / saturation / value to hex */
export function hsvHex(h: number, s: number, v: number): string {
    const f = (n: number) => { const k = (n + h * 6) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
    return '#' + hx(f(5)) + hx(f(3)) + hx(f(1));
}

export function hexHsv(hex: string): [number, number, number] {
    const [r, g, b] = rgb(hex), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    let h = 0;
    if (d) { h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h /= 6; if (h < 0) h += 1; }
    return [h, mx ? d / mx : 0, mx];
}

export function shade(hex: string, k: number): string { const c = new THREE.Color(hex); c.multiplyScalar(k); return '#' + c.getHexString(); }

export const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/.test(v);
