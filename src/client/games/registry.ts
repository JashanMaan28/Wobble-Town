// Every minigame's definition. Definitions are small and live in the main bundle; each game's
// code is its own chunk, fetched by def.load() the first time it's played.
//
// To add a game: make games/<id>/def.ts (exporting `def`) and games/<id>/index.ts (see types.ts).
// Every games/*/def.ts is picked up by itself; nothing to register by hand.

import { GAME_IDS, type GameId } from '../../shared/games';
import type { MinigameDef } from './types';

const found = import.meta.glob<{ def: MinigameDef }>('./*/def.ts', { eager: true });

export const GAME_DEFS: Partial<Record<GameId, MinigameDef>> = {};
// in the order of GAME_IDS, so menus don't depend on file names
for (const id of GAME_IDS) {
    const def = Object.values(found).find((m) => m.def?.info.id === id)?.def;
    if (def) GAME_DEFS[id] = def;
}

/** the games people can play, in menu order (shelved games keep their code but aren't listed, built in town or opened) */
export const gameList = (): MinigameDef[] => GAME_IDS.map((id) => GAME_DEFS[id]).filter((d): d is MinigameDef => !!d && !d.info.shelved);
export const gameDef = (g: GameId): MinigameDef | null => { const d = GAME_DEFS[g]; return d && !d.info.shelved ? d : null; };

/** a setting's or pick's starting values */
export function defaults(options: MinigameDef['settings']): Record<string, string | number | boolean> {
    return Object.fromEntries(options.map((o) => [o.key, o.default]));
}
