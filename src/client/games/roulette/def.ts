// Wobble Roulette's definition: in the main bundle, so it stays small. The game is ./index (its own chunk); the table
// itself (the wheel, the felt, the chairs, the croupier) is ./table, fetched after the town is up.
import { GAMES } from '../../../shared/games';
import type { MinigameDef } from '../types';
import icon from '@phosphor-icons/core/fill/poker-chip-fill.svg?raw';
import { seatTaken } from '../casinokit/table';
import { sitOrOpen } from '../casinokit/town';
import { GEO } from './geo';

export const def: MinigameDef = {
    info: GAMES.roulette,
    icon,
    tone: 'berry',
    art: '/art/roulette.webp',
    blurb: 'Bet your Gold Chips on the wheel at the casino\'s grand roulette table',
    controls: [
        ['Sit at the roulette table in the middle of the Wobble Casino. Put chips on the layout: a number pays 35 to 1, a split 17, a street 11, a corner 8, a six line 5, a column or dozen 2, red/black, odd/even, 1-18/19-36 pay evens (they lose on zero). Bets close when the countdown ends or everyone presses Spin; the ball decides. New to roulette? Press Teach me at the table and Marco the croupier shows you how to play.', '', ''],
        ['Bet the chip amount on a number, a line between two (split), a crossing (corner) or the bottom edge (street, six line)', 'Click', 'tap'],
        ['Take a bet off', 'Right-click', 'Remove, then tap'],
        ['Undo the last chip / clear your bets', 'Z / C', 'Undo / Clear'],
        ['Last round\'s bets again / doubled', 'R / X', 'Rebet / Double'],
        ['Spin now (when everyone seated has pressed it)', 'Enter', 'Spin'],
        ['Hide or show the board', 'B', 'Board'],
        ['Ask the croupier for a tutorial (more than half the table must want it; it starts before the next spin)', 'T', 'Teach me'],
        ['Next step of the tutorial', 'N', 'Next'],
        ['Zoom out over the table', 'Mouse wheel', 'pinch'],
        ['Stand up (chips on the layout are lost: press twice)', 'Space', 'Stand up'],
    ],
    settings: [
        {
            key: 'max', label: 'Table maximum', type: 'select', default: 1_000_000,
            hint: 'The most each player can have on the layout in one spin',
            choices: [
                { value: 10_000, label: 'GC 100' }, { value: 100_000, label: 'GC 1,000' },
                { value: 1_000_000, label: 'GC 10,000' }, { value: 10_000_000, label: 'GC 100,000' },
            ],
        },
    ],
    picks: [],
    inTown: true,
    addToTown(town, open) {
        // E on a free chair: sit down (the game is on) or open the table's lobby
        town.addBuilder((c) => {
            for (const S of GEO.seats) {
                const i = S.i;
                c.addInteractable({ x: S.x, y: S.y, z: S.z, r: 3.5, h: 3.2, text: 'Sit & play', obj: 'Wobble Roulette', enabled: () => !seatTaken(town, GEO, i), act: () => sitOrOpen(town, 'roulette', i, open) });
            }
        });
        void import('./table').then((k) => k.addTable(town)).catch(() => { /* the table is built when the game loads */ });
    },
    load: () => import('./index'),
};
