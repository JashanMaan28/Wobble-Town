// What the lobby and the menus need to know about Wobble Brawl without loading the game: the champions'
// names and looks, the stages and the modes. Small on purpose (def.ts imports it, so it's in the main bundle).

import i_fire from '@phosphor-icons/core/fill/fire-fill.svg?raw';
import i_ice from '@phosphor-icons/core/fill/snowflake-fill.svg?raw';
import i_volt from '@phosphor-icons/core/fill/lightning-fill.svg?raw';
import i_wind from '@phosphor-icons/core/fill/wind-fill.svg?raw';
import i_shadow from '@phosphor-icons/core/fill/moon-stars-fill.svg?raw';
import i_earth from '@phosphor-icons/core/fill/mountains-fill.svg?raw';
import i_temple from '@phosphor-icons/core/fill/bank-fill.svg?raw';
import i_twin from '@phosphor-icons/core/fill/island-fill.svg?raw';
import i_roof from '@phosphor-icons/core/fill/city-fill.svg?raw';

export type ChampId = 'blaze' | 'frost' | 'volt' | 'gale' | 'shade' | 'titan';
export type Element = 'fire' | 'ice' | 'volt' | 'wind' | 'shadow' | 'earth';
export type StageId = 'temple' | 'twin' | 'roof';
export type Mode = 'solo' | '2v2' | '3v3';
export type Size = 'small' | 'big';
export type Diff = 'easy' | 'normal' | 'hard';

export const CHAMP_ORDER: readonly ChampId[] = ['blaze', 'frost', 'volt', 'gale', 'shade', 'titan'];

/** each element's colour (fists, effects, the ability bar) */
export const EL_COL: Record<Element, string> = { fire: '#ff6a2b', ice: '#6fd8ff', volt: '#ffe24a', wind: '#7dffb5', shadow: '#b56cff', earth: '#d9a066' };

/** `icon` is the raw SVG of the champion's icon (from the icon set; never an emoji) */
export interface ChampInfo { name: string; el: Element; icon: string; role: string; speed: number; weight: number }

export const CHAMP_INFO: Record<ChampId, ChampInfo> = {
    blaze: { name: 'Blaze', el: 'fire', icon: i_fire, role: 'Fire · all-rounder', speed: 23, weight: 1 },
    frost: { name: 'Frost', el: 'ice', icon: i_ice, role: 'Ice · control', speed: 22, weight: 0.95 },
    volt: { name: 'Volt', el: 'volt', icon: i_volt, role: 'Lightning · speedster', speed: 27, weight: 0.88 },
    gale: { name: 'Gale', el: 'wind', icon: i_wind, role: 'Wind · edge guarder', speed: 24, weight: 0.9 },
    shade: { name: 'Shade', el: 'shadow', icon: i_shadow, role: 'Shadow · assassin', speed: 25, weight: 0.92 },
    titan: { name: 'Titan', el: 'earth', icon: i_earth, role: 'Earth · heavyweight', speed: 19, weight: 1.32 },
};

/** the line the old lobby showed under a champion: weight and speed in words */
export function champHint(id: ChampId): string {
    const C = CHAMP_INFO[id];
    return `${C.role} · ${C.weight >= 1.2 ? 'heavy' : C.weight < 0.95 ? 'light' : 'medium'} · ${C.speed >= 25 ? 'fast' : C.speed <= 20 ? 'slow' : 'medium speed'}`;
}

export const STAGE_INFO: Record<StageId, { name: string; icon: string }> = {
    temple: { name: 'Sky Temple', icon: i_temple },
    twin: { name: 'Twin Isles', icon: i_twin },
    roof: { name: 'Neon Rooftop', icon: i_roof },
};

export const isChamp = (v: unknown): v is ChampId => typeof v === 'string' && (CHAMP_ORDER as readonly string[]).includes(v);
export const isStage = (v: unknown): v is StageId => v === 'temple' || v === 'twin' || v === 'roof';
