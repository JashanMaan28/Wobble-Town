// Wobble Wings' hand-tuned numbers, carried over unchanged from the old game (wings_js.txt).

import type { DiffId, MapId } from './info';

/** the battle area: a circle of this radius round the middle, and a ceiling */
export const WG_R = 2000, WG_CEIL = 1500;
/** cruise, slowest and fastest throttle speed, and boost */
export const WG_SPEED = 125, WG_MIN = 85, WG_MAX = 160, WG_BOOST = 240;
export const WG_HP = 100, WG_GUN_DMG = 6, WG_MIS_DMG = 48, WG_FIRE = 0.075, WG_BUL_V = 1150, WG_BUL_LIFE = 1.25, WG_HIT_R = 10;
export const WG_LOCK_T = 0.9, WG_LOCK_ANG = 0.27, WG_LOCK_RANGE = 1300, WG_MIS_CD = 5, WG_FLARE_CD = 9, WG_RESPAWN = 4;
/** spawn protection (s) */
export const WG_INV = 2.5;
/** flares burn this long (s) */
export const WG_FLARE_T = 2;
/** a missile: lives this long, homes this hard, speeds up to this, blows up this close */
export const MIS_LIFE = 7, MIS_TURN = 2.4, MIS_ACC = 120, MIS_MAX = 520, MIS_HIT_R = 13;
/** rings: how close counts as through, how long until one is back, what a repair gives */
export const RING_R = 26, RING_OFF = 8, RING_FIX = 40;
/** the countdown before the fight (s) and the match's time limit (s) */
export const INTRO = 3, LIMIT = 360;
/** online: seconds after the server's start time before the countdown begins (everyone loading) */
export const LOAD_GRACE = 1.5;
/** online: how long the results stay up before everyone goes back to the lobby (s) */
export const RESULTS_HOLD = 20;
/** team paint on the planes (the old game's) */
export const TEAM_COL = ['#4cc9ff', '#ff5a5a'] as const;
export const TEAM_NAME = ['BLUE', 'RED'] as const;

export interface Diff { turn: number; aim: number; fire: number; flare: number; react: number }
export const WG_DIFF: Record<DiffId, Diff> = {
    easy: { turn: 0.55, aim: 0.12, fire: 0.5, flare: 0.25, react: 0.5 },
    normal: { turn: 0.78, aim: 0.06, fire: 0.75, flare: 0.5, react: 0.3 },
    hard: { turn: 0.95, aim: 0.025, fire: 0.95, flare: 0.8, react: 0.15 },
};

export const WG_NAMES: readonly (readonly [string, string])[] = [['Ace Wobbles', 'acewobbles'], ['Captain Loop', 'capnloop'], ['Barrel Roll Bob', 'barrelbob'], ['Sky Noodle', 'skynoodle'], ['Red Baron Bean', 'baronbean'],
    ['Wing Ding', 'wingding'], ['Turbo Toast', 'turbotoast'], ['Cloud Hopper', 'cloudhop'], ['Maverick Muffin', 'mavmuffin'], ['Zoom Zoom', 'zoomzoom'], ['Propeller Pete', 'proppete']];

export interface MapLight {
    top: string; bot: string; gnd: string; fog: string; near: number; far: number;
    sun: string; sunInt: number; elev: number; az: number; hemiSky: string; hemiGnd: string; hemi: number;
    env: number; exposure: number; bloom: readonly [number, number]; stars: number; disc: 'sun' | 'moon';
}
export interface MapDef { n: string; light: MapLight; ground: string }

export const WG_MAPS: Record<MapId, MapDef> = {
    isles: { n: 'Archipelago', light: { top: '#3f8ee6', bot: '#cfeaff', gnd: '#1f6fbf', fog: '#bfe1fb', near: 900, far: 5200, sun: '#fff4dc', sunInt: 2.4, elev: 1.0, az: 0.8, hemiSky: '#e6f4ff', hemiGnd: '#2f7fc0', hemi: 1.05, env: 0.8, exposure: 1.0, bloom: [0.25, 1.0], stars: 0, disc: 'sun' }, ground: '#2a86d6' },
    canyon: { n: 'Red Canyon', light: { top: '#5a86d8', bot: '#ffd9a8', gnd: '#b5652f', fog: '#f2c99a', near: 800, far: 4800, sun: '#ffd8a0', sunInt: 2.7, elev: 0.55, az: -0.7, hemiSky: '#ffe6c8', hemiGnd: '#8a4a26', hemi: 0.85, env: 0.8, exposure: 1.05, bloom: [0.3, 1.0], stars: 0, disc: 'sun' }, ground: '#d79a5c' },
    peaks: { n: 'Frost Peaks', light: { top: '#3b6fc4', bot: '#e8f3ff', gnd: '#c8d6e5', fog: '#dcebf8', near: 900, far: 5000, sun: '#ffffff', sunInt: 2.2, elev: 0.75, az: 2.1, hemiSky: '#f2f8ff', hemiGnd: '#9fb3c8', hemi: 1.0, env: 0.85, exposure: 1.0, bloom: [0.25, 1.0], stars: 0, disc: 'sun' }, ground: '#eef4fa' },
};

/** "m:ss" */
export const fmtClock = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
