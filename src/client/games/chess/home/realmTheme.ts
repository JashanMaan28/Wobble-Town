// A realm's mood on the main page and medal road (CAG's RealmTheme.cs): sky, light colours, skyline silhouettes and
// (for realms without art) the flat colours of their placeholder board. The light values come straight from the
// realm's match look (realms.ts: sky, ambient, key light as the sun, rim light as the moon, stage light), so the main
// page and the match look like one place; this table only adds what the main page needs on top.

import { Gallows, Hollowroot, Meadow, Mirefen, type RealmStyle } from '../view/realms';
import { hex, lerp, mix, type Rgb } from './style';

export type SkylineKind = 'Hills' | 'Mounds' | 'Peaks' | 'Spires' | 'Forest' | 'Village' | 'Marsh';

export interface RealmTheme {
    id: string;
    sky: Rgb;
    ambient: Rgb;
    ambientEnergy: number;
    sun: Rgb;
    sunEnergy: number;
    moon: Rgb;
    moonEnergy: number;
    stageLight: Rgb;
    horizon: Rgb;
    skylineNear: Rgb;
    skylineFar: Rgb;
    skyline: SkylineKind;
    accent: Rgb;
    tileLight: Rgb;
    tileDark: Rgb;
    ground: Rgb;
}

function from(s: RealmStyle, horizon: Rgb, near: Rgb, far: Rgb, skyline: SkylineKind, accent: Rgb, tileLight: Rgb, tileDark: Rgb, ground: Rgb): RealmTheme {
    return {
        id: s.id, sky: s.sky, ambient: s.ambient, ambientEnergy: s.ambientEnergy, sun: s.key, sunEnergy: s.keyEnergy,
        moon: s.rim, moonEnergy: s.rimEnergy, stageLight: s.stage,
        horizon, skylineNear: near, skylineFar: far, skyline, accent, tileLight, tileDark, ground,
    };
}

export const MEADOW = from(Meadow, [0.2, 0.14, 0.11], [0.045, 0.05, 0.05], [0.1, 0.085, 0.085], 'Hills',
    hex('#ffd24a'), hex('#4d5446'), hex('#3b4448'), hex('#2f2d2d'));

/** black wood: a wall of crowns, fungal glows low down */
export const HOLLOWROOT = from(Hollowroot, [0.14, 0.21, 0.1], [0.02, 0.035, 0.025], [0.07, 0.11, 0.075], 'Forest',
    hex('#9be060'), hex('#4b553b'), hex('#30382a'), hex('#211f16'));

/** overcast dusk: roofs, a broken bell tower, gibbet posts, braziers */
export const GALLOWS = from(Gallows, [0.22, 0.19, 0.14], [0.07, 0.065, 0.07], [0.13, 0.12, 0.13], 'Village',
    hex('#ff7a1a'), hex('#67615b'), hex('#40362e'), hex('#29221c'));

/** flat bog: drowned trees, a hut on stilts, wisps */
export const MIREFEN = from(Mirefen, [0.07, 0.16, 0.16], [0.015, 0.03, 0.035], [0.05, 0.09, 0.1], 'Marsh',
    hex('#5ad0ff'), hex('#5c6455'), hex('#2f3429'), hex('#1b1a12'));

const ALL = [MEADOW, HOLLOWROOT, GALLOWS, MIREFEN];

/** the theme for a realm id; realms without one (a road step added before its art) borrow the marsh's look */
export function themeFor(realm: string): RealmTheme {
    return ALL.find((t) => t.id === realm) ?? { ...MIREFEN, id: realm };
}

/** blend for the medal road: sky and light colours slide from one realm to the next as you scroll */
export function lerpTheme(a: RealmTheme, b: RealmTheme, t: number): RealmTheme {
    if (t <= 0) return a;
    if (t >= 1) return b;
    return {
        ...a,
        sky: mix(a.sky, b.sky, t),
        horizon: mix(a.horizon, b.horizon, t),
        ambient: mix(a.ambient, b.ambient, t),
        ambientEnergy: lerp(a.ambientEnergy, b.ambientEnergy, t),
        sun: mix(a.sun, b.sun, t),
        sunEnergy: lerp(a.sunEnergy, b.sunEnergy, t),
        moon: mix(a.moon, b.moon, t),
        moonEnergy: lerp(a.moonEnergy, b.moonEnergy, t),
    };
}
