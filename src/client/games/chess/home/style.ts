// Shared look for the main page (CAG's HomeStyle.cs): palette colours, the Cinzel fonts, materials and the small
// easing helpers the page animates with. Colours are kept as Godot wrote them (sRGB components) so themes can blend
// them the way Godot did, and are converted to three's linear space where a material or light takes them.

import * as THREE from 'three';
import { ASSET_ROOT, godotify, srgb } from '../view/assets';

/** a colour as Godot holds it: sRGB components, 0..1 */
export type Rgb = readonly [number, number, number];

export function hex(h: string): Rgb {
    const n = parseInt(h.replace('#', ''), 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export const BONE = hex('#d8d0bc');
export const BONE_DIM = hex('#a89f89');
export const ASH = hex('#6a6a6a');
export const GOLD = hex('#ffd24a');
export const GOLD_DIM = hex('#8a6e20');
export const EMBER = hex('#ff7a1a');
export const CLOTH_RED = hex('#a04646');
/** White's team colour on UI models (shield, banner) */
export const IVORY: Rgb = [0.86, 0.82, 0.72];

/** Godot's Color.Lerp (component-wise, in the space the colour is written in) */
export const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
/** Godot's Color.Darkened */
export const darkened = (c: Rgb, amount: number): Rgb => [c[0] * (1 - amount), c[1] * (1 - amount), c[2] * (1 - amount)];
/** Godot's Color.Lightened */
export const lightened = (c: Rgb, amount: number): Rgb => [c[0] + (1 - c[0]) * amount, c[1] + (1 - c[1]) * amount, c[2] + (1 - c[2]) * amount];

export const linear = (c: Rgb): THREE.Color => srgb(c[0], c[1], c[2]);

/** CSS colour for a Godot colour (2D isn't tonemapped, so it takes the sRGB values as they are) */
export function css(c: Rgb, alpha = 1): string {
    const b = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255);
    return alpha >= 1 ? `rgb(${b(c[0])}, ${b(c[1])}, ${b(c[2])})` : `rgba(${b(c[0])}, ${b(c[1])}, ${b(c[2])}, ${alpha})`;
}

/** the font family name the page registers for Cinzel (Regular 400, Bold 700, Black 900) */
export const CINZEL = 'ChessCinzel';

export const FONT_FACES = `
@font-face { font-family: '${CINZEL}'; font-weight: 400; src: url('${ASSET_ROOT}ui/fonts/cinzel/Cinzel-Regular.ttf') format('truetype'); }
@font-face { font-family: '${CINZEL}'; font-weight: 700; src: url('${ASSET_ROOT}ui/fonts/cinzel/Cinzel-Bold.ttf') format('truetype'); }
@font-face { font-family: '${CINZEL}'; font-weight: 900; src: url('${ASSET_ROOT}ui/fonts/cinzel/Cinzel-Black.ttf') format('truetype'); }`;

/** wait until the canvas can draw Cinzel (3D text is drawn into canvases) */
export async function loadFonts(): Promise<void> {
    if (typeof document === 'undefined' || !document.fonts) return;
    await Promise.all([400, 700].map((w) => document.fonts.load(`${w} 96px '${CINZEL}'`).catch(() => [])));
}

export function matte(c: Rgb): THREE.MeshStandardMaterial {
    return godotify(new THREE.MeshStandardMaterial({ color: linear(c), roughness: 0.95, metalness: 0 }));
}

/** a lit colour that also glows (Godot emission × energy) */
export function glow(c: Rgb, energyMultiplier: number): THREE.MeshStandardMaterial {
    return godotify(new THREE.MeshStandardMaterial({
        color: linear(c), emissive: linear(c), emissiveIntensity: energyMultiplier, roughness: 0.9, metalness: 0,
    }));
}

/** flat, unlit colour (skyline cards): reads as a silhouette whatever the lights do */
export function flat(c: Rgb): THREE.MeshBasicMaterial {
    return new THREE.MeshBasicMaterial({ color: linear(c), side: THREE.DoubleSide });
}

/** smooth 0..1 ease (for hand-driven animation values) */
export function ease(t: number): number {
    t = Math.min(1, Math.max(0, t));
    return t * t * (3 - 2 * t);
}

/** frame-rate independent approach: moves `value` toward `target` */
export function approach(value: number, target: number, rate: number, dt: number): number {
    return value + (target - value) * (1 - Math.exp(-rate * dt));
}

/** Godot's TRANS_CUBIC, EASE_IN_OUT */
export function cubicInOut(t: number): number {
    return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const clamp = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));

/** Godot's rotation_degrees (YXZ) for a node */
export function rot(o: THREE.Object3D, x: number, y: number, z = 0): void {
    o.rotation.set(THREE.MathUtils.degToRad(x), THREE.MathUtils.degToRad(y), THREE.MathUtils.degToRad(z), 'YXZ');
}
