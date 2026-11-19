// The few names the lobby needs (def.ts is in the main bundle, so this stays tiny; the rest is in constants.ts).

export type MapId = 'isles' | 'canyon' | 'peaks';
export type ModeId = 'ffa' | 'teams';
export type DiffId = 'easy' | 'normal' | 'hard';
export const MAP_ORDER: MapId[] = ['isles', 'canyon', 'peaks'];
export const MAP_NAME: Record<MapId, string> = { isles: 'Archipelago', canyon: 'Red Canyon', peaks: 'Frost Peaks' };
import isles from '@phosphor-icons/core/fill/island-fill.svg?raw';
import canyon from '@phosphor-icons/core/fill/cactus-fill.svg?raw';
import peaks from '@phosphor-icons/core/fill/mountains-fill.svg?raw';
/** each map's icon for the lobby (raw SVG, see src/client/icons) */
export const MAP_ICON: Record<MapId, string> = { isles, canyon, peaks };
export const isMap = (v: unknown): v is MapId => typeof v === 'string' && (MAP_ORDER as string[]).includes(v);
