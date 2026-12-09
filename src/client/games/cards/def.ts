// Wobble Bluff's definition: in the main bundle, so it stays small. The game is ./index (its own chunk); the table
// in the Wobble Casino (the table, its chairs, the Jelly Dials) is ./cafe, fetched after the town is up.
import { GAMES } from '../../../shared/games';
import type { MinigameDef } from '../types';
import icon from '@phosphor-icons/core/fill/cards-fill.svg?raw';
import { SEATS } from './consts';
import { CAFE, chairFree } from './spot';

export const def: MinigameDef = {
    info: GAMES.cards,
    icon,
    art: '/art/cards.webp',
    tone: 'berry',
    blurb: 'Bluff your cards at the casino table, or get jellied',
    controls: [
        ['Sit at the Wobble Bluff table in the Wobble Casino (back right corner). Play 1–3 cards face down and say they\'re the table rank. The next player plays on or calls BLUFF! Whoever was wrong spins their Jelly Dial (1 in 6, then 2 in 6…): jellied = out. Wobble cards are wild. Last one standing wins. New to it? Press Teach me and Coco the host shows you how to play.', '', ''],
        ['Pick cards (up to 3)', '1–5 / Click', 'tap a card'],
        ['Play them as the table rank', 'Enter', 'PLAY'],
        ['Call bluff on the last play', 'B', 'BLUFF!'],
        ['Ask for a tutorial (more than half the table must want it; it starts when the next round is dealt)', 'T', 'TEACH ME'],
        ['Next step of the tutorial', 'N', 'NEXT'],
        ['Zoom out over the table', 'Mouse wheel', 'pinch'],
        ['Stand up (mid-game: press twice, you forfeit)', 'Space', 'STAND UP'],
    ],
    settings: [
        {
            key: 'bots', label: 'Bots', type: 'select', default: 3,
            hint: 'They take the empty chairs (alone: at least one)',
            choices: [{ value: 0, label: 'None' }, { value: 1, label: '1' }, { value: 2, label: '2' }, { value: 3, label: '3' }],
        },
    ],
    picks: [],
    inTown: true,
    addToTown(town, open) {
        // E on a free chair: that's your seat, and the game's lobby opens
        town.addBuilder((c) => {
            for (const S of SEATS) {
                c.addInteractable({ x: S.x, y: S.y, z: S.z, r: 4.2, h: 3.2, text: 'Sit & play', obj: 'Wobble Bluff', act: () => { CAFE.want = S.i; open(); }, enabled: () => chairFree(town, S.i) });
            }
        });
        void import('./cafe').then((k) => k.addCafe(town)).catch(() => { /* the table is built when the game loads */ });
        // people walking by see a game that's on (the sim tells the town what's on the table)
        void import('./passby').then((k) => k.watchFromStreet(town)).catch(() => { /* they just see the players sitting there */ });
    },
    load: () => import('./index'),
};
