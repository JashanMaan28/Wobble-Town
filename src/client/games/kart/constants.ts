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

export type ThemeId = 'sunset' | 'coast' | 'canyon' | 'neon';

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
}

const KCP: [number, number, number][] = [[-120, 0, 140], [60, 0, 140], [160, 2, 120], [200, 6, 40], [170, 12, -40], [100, 16, -80], [40, 14, -60], [0, 8, -110], [-60, 4, -150], [-150, 2, -130], [-190, 2, -60], [-140, 6, -10], [-180, 4, 50], [-200, 0, 110]];
export { KCP };

// Sunset is hand-drawn; the others are "star" loops (radius = sum of waves around a circle), so they can never cross themselves
export const TRACKS: Record<TrackId, TrackDef> = {
    sunset: { name: TRACK_NAME.sunset, theme: 'sunset', time: 17 * 60 + 10, cps: KCP, scale: 2.3, yScale: 1.6 },
    coast: { name: TRACK_NAME.coast, theme: 'coast', time: 12 * 60 + 40, star: { Rx: 600, Rz: 410, a: [[2, 0.12, 0.4], [3, 0.11, 1.9], [5, 0.05, 0.7], [7, 0.018, 2.2]], b: [[1, 7, 0.3], [2, 5, 2.1], [4, 2, 1]] } },
    canyon: { name: TRACK_NAME.canyon, theme: 'canyon', time: 15 * 60 + 50, star: { Rx: 540, Rz: 500, a: [[2, 0.1, 1.1], [3, 0.13, 0.2], [4, 0.07, 2.4], [6, 0.035, 0.9]], b: [[1, 16, 0.9], [2, 10, 0.2], [3, 5, 1.7]], jump: { th: 2.3, h: 7.5, w: 0.03 } } },
    neon: { name: TRACK_NAME.neon, theme: 'neon', time: 22 * 60 + 30, star: { Rx: 500, Rz: 380, a: [[2, 0.1, 0.6], [4, 0.1, 1.3], [6, 0.05, 0.2], [7, 0.03, 2]], b: [[2, 3, 0.5], [3, 2, 1.4]] } },
};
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
};

/** the bots' names: the town's bots and the old arena's */
export const ARENA_NAMES: [string, string][] = [['Laser Larry', 'LaserLarry'], ['ZapZilla', 'zapzilla99'], ['Neon Ninja', 'NeonNinja_'], ['Captain Pew', 'CaptainPew'], ['Sandy', 'sandy_shoots'], ['Volt', 'VoltRunner'],
    ['Pixel Sniper', 'PxlSniper'], ['Blaze', 'blaze_ttv'], ['Dusty', 'DustyDunes'], ['Glitch', 'gl1tch'], ['Rico', 'RicoRail'], ['Kiwi', 'kiwi_kills']];

export const ordinal = (n: number): string => (n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th');
export const kTime = (t: number): string => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}.${String(Math.floor((t % 1) * 1000)).padStart(3, '0')}`;
