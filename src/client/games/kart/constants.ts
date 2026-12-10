// Wobble Kart's hand-tuned numbers and content tables, carried over unchanged from the old game.
// Pure data: def.ts (main bundle) reads the names and colours from here, so nothing heavy may be imported.

/** how many evenly spaced points a track is sampled into */
export const KN = 2000;
/** half widths across the track: the asphalt, the kerb, the wall */
export const ROAD = 18, CURB = 20.5, WALL = 31;
/** where the tracks are built (the old game's kart area, far west of town; kept so the numbers match) */
export const KX = -1000, KZ = 0;

import { KART_COLORS, TRACK_NAME, TRACK_ORDER, type TrackId } from './info';
import i_turbo from '@phosphor-icons/core/fill/rocket-launch-fill.svg?raw';
import i_oil from '@phosphor-icons/core/fill/drop-fill.svg?raw';
import i_orb from '@phosphor-icons/core/fill/sphere-fill.svg?raw';
import i_shield from '@phosphor-icons/core/fill/shield-fill.svg?raw';
export { KART_COLORS, TRACK_ORDER, type TrackId };

export type ThemeId = 'sunset' | 'coast' | 'canyon' | 'neon' | 'farm' | 'woods' | 'city' | 'beach' | 'alpine';

/** what the ground is made of: how much it slows you (top speed) and makes you slide (grip), before a car's off-road stat */
export type SurfaceId = 'asphalt' | 'dirt' | 'gravel' | 'sand' | 'mud' | 'grass' | 'snow' | 'pavement';
export interface SurfaceLook { slow: number; slip: number; color: string; dust: string }
export const SURFACE: Record<SurfaceId, SurfaceLook> = {
    asphalt: { slow: 0, slip: 0, color: '#3d4047', dust: '#9a9a9a' },
    pavement: { slow: 0.2, slip: 0.1, color: '#b9b4aa', dust: '#c9c4ba' },
    dirt: { slow: 0.08, slip: 0.12, color: '#9a6b40', dust: '#b48a5c' },
    gravel: { slow: 0.18, slip: 0.22, color: '#8f877a', dust: '#b9b0a0' },
    snow: { slow: 0.15, slip: 0.42, color: '#eef3f8', dust: '#ffffff' },
    sand: { slow: 0.32, slip: 0.25, color: '#e3c98c', dust: '#ead7a6' },
    mud: { slow: 0.42, slip: 0.3, color: '#5e4127', dust: '#6e5032' },
    /** the verge beside a classic track: the old game's off-road (half speed, 6 grip instead of 9.5) */
    grass: { slow: 0.5, slip: 0.37, color: '#5aa845', dust: '#8a7a55' },
};

/** a rough patch on the road: lap fractions from..to, across from l0 to l1 (fractions of the half width, -1 left .. 1 right) */
export interface Patch { from: number; to: number; l0: number; l1: number; kind: SurfaceId }
/** a kicker: at a lap fraction, h metres high, climbing over len metres, then a sharp lip */
export interface JumpSpec { at: number; h: number; len: number }

export interface StarSpec {
    Rx: number; Rz: number;
    /** radius waves: [k, amplitude, phase] */
    a: [number, number, number][];
    /** height waves: [k, amplitude, phase] */
    b: [number, number, number][];
    /** a sharp crest you launch off */
    jump?: { th: number; h: number; w: number };
}

export interface TrackDef {
    name: string;
    theme: ThemeId;
    /** the old game's clock time for the track (minutes); kept for reference, the light comes from TRACK_LIGHT */
    time: number;
    cps?: [number, number, number][];
    scale?: number;
    yScale?: number;
    star?: StarSpec;
    /** hand-drawn tracks: the control point the start line sits on (without it, the old Sunset rule) */
    start?: number;
    /** the road's half width round the lap: [lap fraction, half width] keys, eased between (default ROAD all round) */
    width?: [number, number][];
    /** how far the wall stands beyond the kerb (default WALL - CURB) */
    verge?: number;
    /** the road's own surface (default asphalt) and the ground between the kerb and the wall (default grass) */
    surface?: SurfaceId;
    vergeKind?: SurfaceId;
    patches?: Patch[];
    jumps?: JumpSpec[];
    /** item box rows (lap fractions; default four) */
    boxes?: number[];
    /** boost pads: [lap fraction, across as a fraction of the half width] (default five) */
    pads?: [number, number][];
    /** stretches over water (lap fractions): drawn as bridges, with the water under them */
    bridges?: [number, number][];
}

const KCP: [number, number, number][] = [[-120, 0, 140], [60, 0, 140], [160, 2, 120], [200, 6, 40], [170, 12, -40], [100, 16, -80], [40, 14, -60], [0, 8, -110], [-60, 4, -150], [-150, 2, -130], [-190, 2, -60], [-140, 6, -10], [-180, 4, 50], [-200, 0, 110]];
export { KCP };

// Sunset is hand-drawn; the others are "star" loops (radius = sum of waves around a circle), so they can never cross themselves
const CLASSIC: Record<'sunset' | 'coast' | 'canyon' | 'neon', TrackDef> = {
    sunset: { name: TRACK_NAME.sunset, theme: 'sunset', time: 17 * 60 + 10, cps: KCP, scale: 2.3, yScale: 1.6 },
    coast: { name: TRACK_NAME.coast, theme: 'coast', time: 12 * 60 + 40, star: { Rx: 600, Rz: 410, a: [[2, 0.12, 0.4], [3, 0.11, 1.9], [5, 0.05, 0.7], [7, 0.018, 2.2]], b: [[1, 7, 0.3], [2, 5, 2.1], [4, 2, 1]] } },
    canyon: { name: TRACK_NAME.canyon, theme: 'canyon', time: 15 * 60 + 50, star: { Rx: 540, Rz: 500, a: [[2, 0.1, 1.1], [3, 0.13, 0.2], [4, 0.07, 2.4], [6, 0.035, 0.9]], b: [[1, 16, 0.9], [2, 10, 0.2], [3, 5, 1.7]], jump: { th: 2.3, h: 7.5, w: 0.03 } } },
    neon: { name: TRACK_NAME.neon, theme: 'neon', time: 22 * 60 + 30, star: { Rx: 500, Rz: 380, a: [[2, 0.1, 0.6], [4, 0.1, 1.3], [6, 0.05, 0.2], [7, 0.03, 2]], b: [[2, 3, 0.5], [3, 2, 1.4]] } },
};

/**
 * a city loop: a polygon of streets [x, z] (metres) with every corner rounded to radius r, and points along the long
 * streets so they stay straight. `y` gives the height at each corner.
 */
export function streets(poly: [number, number][], r: number, y: (i: number) => number = () => 0): [number, number, number][] {
    const out: [number, number, number][] = [], n = poly.length;
    for (let i = 0; i < n; i++) {
        const [ax, az] = poly[i], [bx, bz] = poly[(i + 1) % n], len = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / len, uz = (bz - az) / len;
        const ya = y(i), yb = y((i + 1) % n);
        // leave the corner, then a point every ~110 m, then arrive at the next corner
        const pts = Math.max(0, Math.floor((len - 2 * r) / 110));
        out.push([ax + ux * r, ya + (yb - ya) * (r / len), az + uz * r]);
        for (let k = 1; k <= pts; k++) { const f = (r + (len - 2 * r) * k / (pts + 1)) / len; out.push([ax + ux * len * f, ya + (yb - ya) * f, az + uz * len * f]); }
        out.push([bx - ux * r, yb - (yb - ya) * (r / len), bz - uz * r]);
    }
    return out;
}

const DOWNTOWN: [number, number][] = [[0, 300], [500, 300], [500, 100], [700, 100], [700, -250], [400, -250], [400, -100], [150, -100], [150, -350], [-250, -350], [-250, -50], [-450, -50], [-450, 300]];
const DOWNTOWN_Y = [0, 0, 0, 2, 6, 10, 10, 8, 6, 4, 2, 0, 0];

// The newer tracks, from short and easy to long and hard. Hand-drawn in metres; the start line is on the first point.
const NEWER: Record<'hayfield' | 'pinewood' | 'downtown' | 'shores' | 'summit', TrackDef> = {
    hayfield: {
        name: TRACK_NAME.hayfield, theme: 'farm', time: 10 * 60, start: 0, scale: 1.25, surface: 'dirt', vergeKind: 'grass', verge: 9,
        cps: [[-100, 0, 200], [100, 0, 200], [260, 1, 170], [340, 3, 80], [330, 5, -30], [250, 6, -110], [130, 5, -120], [60, 3, -50], [-30, 2, -40], [-110, 3, -120], [-230, 4, -150], [-330, 3, -80], [-350, 1, 40], [-280, 0, 150]],
        width: [[0, 15]],
        patches: [{ from: 0.2, to: 0.24, l0: -1, l1: -0.1, kind: 'mud' }, { from: 0.52, to: 0.56, l0: 0.1, l1: 1, kind: 'mud' }, { from: 0.78, to: 0.81, l0: -0.5, l1: 0.5, kind: 'mud' }],
        jumps: [{ at: 0.66, h: 3.5, len: 30 }],
        boxes: [0.16, 0.42, 0.62, 0.86],
    },
    pinewood: {
        name: TRACK_NAME.pinewood, theme: 'woods', time: 14 * 60, start: 0, scale: 1.35, surface: 'dirt', vergeKind: 'grass', verge: 7,
        cps: [[0, 0, 300], [180, 2, 310], [330, 6, 250], [420, 10, 130], [380, 14, 0], [460, 16, -120], [400, 14, -260], [250, 12, -300], [120, 8, -220], [40, 6, -300], [-100, 8, -330], [-250, 12, -280], [-330, 16, -170], [-260, 18, -60], [-360, 16, 40], [-420, 10, 170], [-320, 4, 280], [-160, 1, 310]],
        width: [[0, 13], [0.2, 13], [0.26, 9.5], [0.36, 9.5], [0.42, 12], [0.65, 12], [0.7, 9], [0.8, 9], [0.86, 13]],
        patches: [{ from: 0.15, to: 0.19, l0: 0, l1: 1, kind: 'mud' }, { from: 0.3, to: 0.35, l0: -1, l1: 1, kind: 'gravel' }, { from: 0.5, to: 0.54, l0: -1, l1: 0, kind: 'mud' }, { from: 0.72, to: 0.78, l0: -1, l1: 1, kind: 'gravel' }, { from: 0.9, to: 0.93, l0: -0.2, l1: 1, kind: 'mud' }],
        jumps: [{ at: 0.45, h: 4, len: 32 }],
        bridges: [[0.6, 0.63]],
        boxes: [0.14, 0.4, 0.58, 0.84],
    },
    downtown: {
        name: TRACK_NAME.downtown, theme: 'city', time: 13 * 60, start: 0, surface: 'asphalt', vergeKind: 'pavement', verge: 4,
        scale: 1.2, cps: streets(DOWNTOWN, 32, (i) => DOWNTOWN_Y[i]),
        width: [[0, 14], [0.3, 14], [0.33, 9], [0.45, 9], [0.48, 13], [0.7, 13], [0.73, 8.5], [0.8, 8.5], [0.84, 14]],
        patches: [],
        boxes: [0.12, 0.27, 0.52, 0.67, 0.88],
        pads: [[0.06, 0], [0.24, -0.4], [0.5, 0.4], [0.62, -0.3], [0.9, 0.3]],
    },
    shores: {
        name: TRACK_NAME.shores, theme: 'beach', time: 11 * 60, start: 0, scale: 1.4, surface: 'asphalt', vergeKind: 'sand', verge: 8,
        cps: [[0, 0, 400], [300, 0, 420], [600, 2, 380], [850, 4, 300], [950, 10, 120], [880, 20, -80], [700, 28, -180], [520, 24, -120], [380, 30, -220], [200, 34, -320], [0, 30, -260], [-180, 26, -330], [-380, 20, -260], [-520, 14, -120], [-600, 8, 60], [-560, 3, 240], [-380, 1, 360], [-200, 0, 400]],
        width: [[0, 15], [0.4, 14], [0.5, 11], [0.6, 11], [0.68, 14]],
        patches: [{ from: 0.06, to: 0.16, l0: -1, l1: -0.25, kind: 'sand' }, { from: 0.18, to: 0.24, l0: 0.2, l1: 1, kind: 'sand' }, { from: 0.84, to: 0.95, l0: -1, l1: 1, kind: 'sand' }, { from: 0.45, to: 0.5, l0: -1, l1: -0.3, kind: 'gravel' }],
        jumps: [{ at: 0.12, h: 4.5, len: 30 }, { at: 0.36, h: 7, len: 45 }, { at: 0.58, h: 6, len: 38 }, { at: 0.9, h: 4.5, len: 30 }],
        boxes: [0.1, 0.27, 0.44, 0.62, 0.8],
        pads: [[0.04, 0], [0.22, -0.4], [0.33, 0], [0.55, 0.3], [0.75, -0.3], [0.88, 0]],
    },
    summit: {
        name: TRACK_NAME.summit, theme: 'alpine', time: 9 * 60, start: 0, surface: 'asphalt', vergeKind: 'snow', verge: 6,
        scale: 1.15,
        cps: [[0, 0, 430], [250, 0, 430], [380, 3, 400], [450, 6, 345], [520, 8, 330], [700, 14, 330], [880, 20, 330], [960, 22, 330], [1005, 23, 305], [1005, 24, 280], [960, 25, 255],
            [880, 27, 255], [700, 34, 255], [520, 40, 255], [450, 42, 255], [410, 43, 230], [410, 44, 205], [450, 45, 180], [520, 47, 180], [700, 54, 180], [880, 60, 180],
            [960, 62, 180], [1005, 63, 155], [1005, 64, 130], [960, 65, 105], [880, 67, 105], [700, 74, 105], [520, 80, 105], [450, 82, 105], [410, 83, 80], [410, 84, 55], [450, 85, 30],
            [520, 87, 30], [700, 94, 30], [880, 100, 30], [980, 104, 10], [1040, 110, -80], [1020, 118, -220], [900, 124, -330], [700, 120, -380], [520, 112, -300], [350, 104, -380],
            [150, 96, -450], [-50, 88, -380], [-220, 78, -450], [-400, 66, -380], [-520, 54, -240], [-470, 44, -90], [-580, 32, 40], [-520, 20, 200], [-420, 10, 330], [-250, 3, 420]],
        width: [[0, 13], [0.1, 11], [0.14, 10], [0.45, 10], [0.5, 8.5], [0.56, 8.5], [0.62, 11], [0.85, 11], [0.92, 13]],
        patches: [{ from: 0.2, to: 0.24, l0: -1, l1: 1, kind: 'gravel' }, { from: 0.4, to: 0.43, l0: 0, l1: 1, kind: 'snow' }, { from: 0.58, to: 0.62, l0: -1, l1: 1, kind: 'snow' }, { from: 0.7, to: 0.74, l0: -1, l1: 0, kind: 'gravel' }, { from: 0.8, to: 0.84, l0: -1, l1: 1, kind: 'snow' }],
        jumps: [{ at: 0.66, h: 5, len: 36 }, { at: 0.77, h: 6, len: 40 }],
        boxes: [0.08, 0.2, 0.34, 0.48, 0.6, 0.72, 0.86],
        pads: [[0.04, 0], [0.18, 0], [0.32, 0], [0.5, 0], [0.64, 0], [0.76, -0.3], [0.9, 0.3]],
    },
};
export const TRACKS: Record<TrackId, TrackDef> = { ...CLASSIC, ...NEWER };

export const isTrack = (v: unknown): v is TrackId => typeof v === 'string' && v in TRACKS;

export type SpeedId = 'normal' | 'fast' | 'insane';
export const SPEEDS: Record<SpeedId, number> = { normal: 1, fast: 1.25, insane: 1.55 };
export const SPEED_NAME: Record<SpeedId, string> = { normal: 'Normal', fast: 'Fast', insane: 'INSANE' };


export type DiffId = 'easy' | 'normal' | 'hard';
export const KDIFF: Record<DiffId, { skill: [number, number]; charge: number; items: number }> = {
    easy: { skill: [0.82, 0.9], charge: 0.9, items: 0.5 },
    normal: { skill: [0.9, 0.97], charge: 1.8, items: 0.8 },
    hard: { skill: [0.96, 1.02], charge: 2.8, items: 1 },
};

export type ItemId = 'turbo' | 'oil' | 'orb' | 'shield';
export const ITEMS: ItemId[] = ['turbo', 'oil', 'orb', 'shield'];
/** each item's icon (raw SVG, drawn with the kit's .wk-ico) and its colour in the item box */
export const ITEM_ICON: Record<ItemId, string> = { turbo: i_turbo, oil: i_oil, orb: i_orb, shield: i_shield };
export const ITEM_TONE: Record<ItemId, 'tang' | 'grape' | 'sky' | 'leaf'> = { turbo: 'tang', oil: 'grape', orb: 'sky', shield: 'leaf' };

/** drift spark colours by charge tier */
export const TIER_COL = ['#ffffff', '#4fc3ff', '#ff9f1c', '#c45cff'];

/** the countdown before GO (seconds) */
export const COUNTDOWN = 3.6;
/** after you finish, the results card comes up this much later */
export const RESULTS_DELAY = 3.6;
/** online: the sim closes the race this long after the first human finished, even if others are still driving */
export const LAST_CALL = 45;
/** online: the results stay up this long before everyone goes back (the old watch screen's countdown) */
export const RESULTS_HOLD = 20;
/** online: everyone's countdown starts this long after the match starts, so slow loaders still see the lights */
export const LOAD_GRACE = 1.5;

export interface ThemeLook { dust: string; asphalt: string; curbA: string; curbB: string; wallA: string; wallB: string; wallTop: string; verge: string; glow: boolean }
export const KTHEME: Record<ThemeId, ThemeLook> = {
    sunset: { dust: '#8a7a55', asphalt: '#3d4047', curbA: '#e53935', curbB: '#ffffff', wallA: '#e53935', wallB: '#ffffff', wallTop: '#1e88e5', verge: '#5aa845', glow: false },
    coast: { dust: '#d8c690', asphalt: '#44474e', curbA: '#1e88e5', curbB: '#ffffff', wallA: '#ffffff', wallB: '#1e88e5', wallTop: '#fdd835', verge: '#e8d39a', glow: false },
    canyon: { dust: '#b06a3a', asphalt: '#4a3f3a', curbA: '#ff7a00', curbB: '#ffffff', wallA: '#a0522d', wallB: '#c46a3a', wallTop: '#ffd23f', verge: '#c9814a', glow: false },
    neon: { dust: '#6a5aa8', asphalt: '#15161c', curbA: '#00e5ff', curbB: '#ff2bd6', wallA: '#141428', wallB: '#1d1d3a', wallTop: '#00e5ff', verge: '#101018', glow: true },
    farm: { dust: '#b48a5c', asphalt: '#9a6b40', curbA: '#e53935', curbB: '#fff3d6', wallA: '#c98b4e', wallB: '#b07440', wallTop: '#fff3d6', verge: '#6cbf4a', glow: false },
    woods: { dust: '#9b7a52', asphalt: '#8a6a45', curbA: '#ffb300', curbB: '#3e2a1a', wallA: '#7a5232', wallB: '#6a4428', wallTop: '#a7d36b', verge: '#4f9a3a', glow: false },
    city: { dust: '#9a9a9a', asphalt: '#45484f', curbA: '#e53935', curbB: '#f5f5f5', wallA: '#e53935', wallB: '#f5f5f5', wallTop: '#9e9e9e', verge: '#b9b4aa', glow: false },
    beach: { dust: '#ead7a6', asphalt: '#4a4a50', curbA: '#ff7043', curbB: '#ffffff', wallA: '#ffffff', wallB: '#29b6f6', wallTop: '#ffca28', verge: '#e3c98c', glow: false },
    alpine: { dust: '#ffffff', asphalt: '#3f434b', curbA: '#e53935', curbB: '#ffffff', wallA: '#b0bec5', wallB: '#90a4ae', wallTop: '#e53935', verge: '#eef3f8', glow: false },
};

export interface TrackLight {
    top: string; bot: string; gnd: string; fog: string; near: number; far: number;
    sun: string; sunInt: number; elev: number; az: number; hemiSky: string; hemiGnd: string; hemi: number;
    env: number; exposure: number; bloom: [number, number]; stars: number; disc: 'sun' | 'moon';
}
export const TRACK_LIGHT: Record<ThemeId, TrackLight> = {
    sunset: { top: '#4f68b8', bot: '#ff9a55', gnd: '#5a4232', fog: '#f2a877', near: 260, far: 1700, sun: '#ffcf9a', sunInt: 2.8, elev: 0.3, az: 0.9, hemiSky: '#ffd9b8', hemiGnd: '#6b5040', hemi: 0.5, env: 0.8, exposure: 1.05, bloom: [0.4, 1.0], stars: 0, disc: 'sun' },
    coast: { top: '#2a86e2', bot: '#d4efff', gnd: '#6a6048', fog: '#cde7f7', near: 320, far: 2000, sun: '#fff6e6', sunInt: 3.0, elev: 0.85, az: 2.2, hemiSky: '#e3f3ff', hemiGnd: '#8a7a5a', hemi: 0.55, env: 0.85, exposure: 1.0, bloom: [0.3, 1.15], stars: 0, disc: 'sun' },
    canyon: { top: '#3a78cf', bot: '#ffd7a4', gnd: '#6a3420', fog: '#efc392', near: 260, far: 1600, sun: '#ffd6a0', sunInt: 2.9, elev: 0.5, az: -0.6, hemiSky: '#ffe3c4', hemiGnd: '#7a3b22', hemi: 0.5, env: 0.8, exposure: 1.05, bloom: [0.35, 1.1], stars: 0, disc: 'sun' },
    neon: { top: '#05030f', bot: '#43126b', gnd: '#12081f', fog: '#22103f', near: 180, far: 1400, sun: '#a9b8ff', sunInt: 1.3, elev: 0.9, az: 1.4, hemiSky: '#6a5cff', hemiGnd: '#ff3fc8', hemi: 0.95, env: 1.1, exposure: 1.25, bloom: [0.8, 0.85], stars: 0.9, disc: 'moon' },
    farm: { top: '#3d8be0', bot: '#cfe8ff', gnd: '#5d7a3a', fog: '#d6ebf7', near: 300, far: 1800, sun: '#fff1d6', sunInt: 3.0, elev: 0.75, az: 1.2, hemiSky: '#e6f4ff', hemiGnd: '#6d8a45', hemi: 0.55, env: 0.85, exposure: 1.0, bloom: [0.3, 1.15], stars: 0, disc: 'sun' },
    woods: { top: '#4a86c8', bot: '#e3f1d8', gnd: '#3f5a2a', fog: '#cfe2c8', near: 200, far: 1300, sun: '#ffe9c2', sunInt: 2.7, elev: 0.6, az: 2.6, hemiSky: '#e8f5e0', hemiGnd: '#4a6232', hemi: 0.6, env: 0.8, exposure: 1.05, bloom: [0.3, 1.15], stars: 0, disc: 'sun' },
    city: { top: '#5b8fd6', bot: '#f6e2c8', gnd: '#5a5a60', fog: '#e9e0d4', near: 260, far: 1600, sun: '#ffe2b8', sunInt: 2.8, elev: 0.45, az: -1.1, hemiSky: '#fbeee0', hemiGnd: '#6a6a70', hemi: 0.55, env: 0.9, exposure: 1.05, bloom: [0.35, 1.05], stars: 0, disc: 'sun' },
    beach: { top: '#1f8fe8', bot: '#c8f0ff', gnd: '#c9a66a', fog: '#d7f1fb', near: 340, far: 2200, sun: '#fff8e8', sunInt: 3.1, elev: 0.9, az: 0.4, hemiSky: '#e6f8ff', hemiGnd: '#c9a66a', hemi: 0.55, env: 0.85, exposure: 1.0, bloom: [0.3, 1.15], stars: 0, disc: 'sun' },
    alpine: { top: '#2f6fd0', bot: '#dceeff', gnd: '#8a96a6', fog: '#e4eef8', near: 300, far: 2400, sun: '#fff6ea', sunInt: 3.0, elev: 0.6, az: 2.0, hemiSky: '#eef6ff', hemiGnd: '#9aa6b4', hemi: 0.65, env: 0.9, exposure: 0.98, bloom: [0.3, 1.2], stars: 0, disc: 'sun' },
};

/** the bots' names: the town's bots and the old arena's */
export const ARENA_NAMES: [string, string][] = [['Laser Larry', 'LaserLarry'], ['ZapZilla', 'zapzilla99'], ['Neon Ninja', 'NeonNinja_'], ['Captain Pew', 'CaptainPew'], ['Sandy', 'sandy_shoots'], ['Volt', 'VoltRunner'],
    ['Pixel Sniper', 'PxlSniper'], ['Blaze', 'blaze_ttv'], ['Dusty', 'DustyDunes'], ['Glitch', 'gl1tch'], ['Rico', 'RicoRail'], ['Kiwi', 'kiwi_kills']];

export const ordinal = (n: number): string => (n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th');
export const kTime = (t: number): string => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}.${String(Math.floor((t % 1) * 1000)).padStart(3, '0')}`;
