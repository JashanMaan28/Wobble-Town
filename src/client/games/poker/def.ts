// Wobble Hold'em's definition: in the main bundle, so it stays small (no three.js). The game is ./index (its own
// chunk); the table, its chairs and the dealer are ./table, fetched after the town is up.
import { GAMES } from '../../../shared/games';
import type { MinigameDef } from '../types';
import icon from '@phosphor-icons/core/fill/club-fill.svg?raw';
import { seatTaken } from '../casinokit/table';
import { sitOrOpen } from '../casinokit/town';
import { fmtW } from '../../state/wobux';
import { BLINDS, GEO } from './geo';

export const def: MinigameDef = {
    info: GAMES.poker,
    icon,
    tone: 'sky',
    art: '/art/poker.webp',
    blurb: 'No-Limit Texas Hold\'em at the casino: bluff, raise, take the pot',
    controls: [
        ['Sit at the Hold\'em table in the Wobble Casino. Two cards each, five shared on the board: make the best five-card hand, or make everyone else fold. Your chips are your Wobux: the buy-in is the most you can lose at once.', '', ''],
        ['Fold', 'F', 'FOLD'],
        ['Check or call', 'C', 'CHECK / CALL'],
        ['Bet or raise (the amount in the bet box)', 'R', 'BET / RAISE'],
        ['All in', 'A twice', 'ALL IN, then RAISE'],
        ['Zoom out over the table', 'Mouse wheel', 'pinch'],
        ['Stand up (mid-hand: press twice, your bets stay in the pot)', 'Space', 'STAND UP'],
    ],
    settings: [
        {
            key: 'blinds', label: 'Blinds', type: 'select', default: 10, hint: 'Small blind / big blind',
            choices: BLINDS.map((bb) => ({ value: bb, label: `${fmtW(bb / 2)} / ${fmtW(bb)}` })),
        },
        {
            key: 'bots', label: 'Bots', type: 'select', default: 3,
            hint: 'They take the empty chairs (alone: at least one)',
            choices: [0, 1, 2, 3, 4, 5].map((n) => ({ value: n, label: n ? String(n) : 'None' })),
        },
    ],
    picks: [
        {
            key: 'buy', label: 'Buy-in', type: 'select', default: 100, hint: 'Your stack: never more than your Wobux',
            choices: [{ value: 20, label: '20 big blinds' }, { value: 50, label: '50 big blinds' }, { value: 100, label: '100 big blinds' }, { value: 0, label: 'All my Wobux' }],
        },
    ],
    inTown: true,
    addToTown(town, open) {
        // E on a free chair: that's your seat (and the table's lobby opens, or you drop straight in)
        town.addBuilder((c) => {
            for (const S of GEO.seats) {
                c.addInteractable({ x: S.x, y: S.y, z: S.z, r: 3.5, h: 3.2, text: 'Sit & play', obj: "Wobble Hold'em", enabled: () => !seatTaken(town, GEO, S.i), act: () => sitOrOpen(town, 'poker', S.i, open) });
            }
        });
        void import('./table').then((k) => k.addTable(town)).catch(() => { /* the table is built when the game loads */ });
    },
    load: () => import('./index'),
};
