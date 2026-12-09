// A standard deck: 52 cards numbered 0..51. rank = card % 13 (0 = 2 ... 8 = 10, 9 = J, 10 = Q, 11 = K, 12 = A),
// suit = floor(card / 13) (0 spades, 1 hearts, 2 diamonds, 3 clubs). Pure: no DOM, no three.js.

import type { Rng } from '../../engine/math';

export type Card = number;
export const DECK = 52;
export const RANK_CH = '23456789TJQKA';
export const SUIT_CH = 'shdc';
export const SUIT_SYM = ['♠', '♥', '♦', '♣'] as const;
export const SUIT_NAMES = ['Spades', 'Hearts', 'Diamonds', 'Clubs'] as const;

export const rankOf = (c: Card): number => c % 13;
export const suitOf = (c: Card): number => Math.floor(c / 13);
export const isRed = (c: Card): boolean => suitOf(c) === 1 || suitOf(c) === 2;
export const isCard = (c: unknown): c is Card => Number.isInteger(c) && (c as number) >= 0 && (c as number) < DECK;
/** what's printed in the corner: 2..10, J, Q, K, A */
export const rankText = (c: Card): string => { const r = rankOf(c); return r === 8 ? '10' : RANK_CH[r]!.replace('T', '10'); };
/** "A♠", "10♥" */
export const cardText = (c: Card): string => rankText(c) + SUIT_SYM[suitOf(c)]!;
/** "Ace of Spades" */
export const cardName = (c: Card): string => `${['Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Jack', 'Queen', 'King', 'Ace'][rankOf(c)]} of ${SUIT_NAMES[suitOf(c)]}`;

/** `decks` decks shuffled together (Fisher-Yates with the given random numbers) */
export function shoe(decks: number, rng: Rng): Card[] {
    const out: Card[] = [];
    for (let d = 0; d < decks; d++) for (let c = 0; c < DECK; c++) out.push(c);
    for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [out[i], out[j]] = [out[j]!, out[i]!]; }
    return out;
}
