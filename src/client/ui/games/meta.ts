// What the menus show for each game: its card picture, its colour and its icon. A game's def.ts sets these; until
// it does (or for a game that isn't in this version yet) these fallbacks fill in.

import { GAME_IDS, type GameId } from '../../../shared/games';
import { gameDef } from '../../games/registry';
import { ICONS } from '../../icons/core';
import { isSvg } from '../../icons/svg';
import type { Hue } from '../kit';

const TONE: Record<GameId, Hue> = {
    kart: 'sun', brawl: 'grape', strike: 'berry', soccer: 'leaf', prop: 'sky', beds: 'tang', smash: 'leaf', camo: 'berry', cards: 'grape', wings: 'sky', chess: 'tang', gum: 'berry', defense: 'tang',
    blackjack: 'leaf', poker: 'sky', roulette: 'berry', tower: 'grape', wilds: 'leaf',
};
const SHORT: Partial<Record<GameId, string>> = { prop: 'Prop Hunt', camo: 'Paint & Seek' };

/** the picture on the game's card */
export const gameArt = (g: GameId): string => gameDef(g)?.art ?? `/art/${g}.webp`;
/** the game's colour (its card's name band, its lobby's sash) */
export const gameTone = (g: GameId): Hue => gameDef(g)?.tone ?? TONE[g] ?? (['sky', 'grape', 'tang', 'leaf', 'berry', 'sun'] as const)[GAME_IDS.indexOf(g) % 6]!;
/** the raw SVG of the game's icon (a game controller until its def has one) */
export const gameIcon = (g: GameId): string => { const i = gameDef(g)?.icon; return i && isSvg(i) ? i : ICONS.games; };
/** the short name on its card: "Wobble Kart" is KART */
export const gameShort = (g: GameId, name: string): string => SHORT[g] ?? name.replace(/^(Wobble|Wobbly)\s+/, '');
/** who can play: "1-8", or "2-4" for a game that needs other people */
export const gameCount = (g: GameId, max: number): string => `${gameDef(g)?.solo === false ? 2 : 1}-${max}`;
