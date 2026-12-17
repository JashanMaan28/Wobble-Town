// Wobble Blackjack's definition: in the main bundle, so it stays small. The game is ./index (its own chunk); the
// table, its chairs and the dealer are ./table, fetched after the town is up.
import { GAMES } from '../../../shared/games';
import type { MinigameDef } from '../types';
import icon from '@phosphor-icons/core/fill/spade-fill.svg?raw';
import { seatTaken } from '../casinokit/table';
import { sitOrOpen } from '../casinokit/town';
import { GEO } from './geo';

export const def: MinigameDef = {
    info: GAMES.blackjack,
    icon,
    tone: 'leaf',
    art: '/art/blackjack.webp',
    blurb: 'Beat the dealer to 21 at the Wobble Casino. Blackjack pays 3 to 2',
    controls: [
        ['Sit at the blackjack table in the Wobble Casino. Bet, then get closer to 21 than the dealer without going over. Picture cards count 10, aces 1 or 11. Blackjack pays 3 to 2; the dealer stands on all 17s. You bet Gold Chips, which you earn working jobs around town. New to it? Press Teach me at the table and Rosa the dealer shows you how to play.', '', ''],
        ['Bet and deal (again: repeats your last bet)', 'Enter', 'BET'],
        ['Hit: one more card', 'H', 'HIT'],
        ['Stand: no more cards', 'S', 'STAND'],
        ['Double down: twice the bet, one card', 'D', 'DOUBLE'],
        ['Split a pair into two hands', 'P', 'SPLIT'],
        ['Ask the dealer for a tutorial (more than half the table must want it; it starts before the next deal)', 'T', 'TEACH ME'],
        ['Next step of the tutorial', 'N', 'NEXT'],
        ['Zoom out over the table', 'Mouse wheel', 'pinch'],
        ['Stand up (with a bet out: press twice, the bet is lost)', 'Space', 'STAND UP'],
    ],
    settings: [
        {
            key: 'bots', label: 'Bots', type: 'select', default: 1,
            hint: 'Bot players with pretend chips, for company',
            choices: [{ value: 0, label: 'None' }, { value: 1, label: '1' }, { value: 2, label: '2' }],
        },
        {
            key: 'max', label: 'Table limit', type: 'select', default: 1_000_000,
            hint: 'The biggest bet allowed (the smallest is GC 0.01)',
            choices: [
                { value: 10_000, label: 'GC 100' }, { value: 100_000, label: 'GC 1,000' },
                { value: 1_000_000, label: 'GC 10,000' }, { value: 10_000_000, label: 'GC 100,000' },
            ],
        },
    ],
    picks: [],
    inTown: true,
    addToTown(town, open) {
        // E on a free chair: you sit down (the table's on) or its lobby opens
        town.addBuilder((c) => {
            for (const S of GEO.seats) {
                c.addInteractable({
                    x: S.x, y: S.y, z: S.z, r: 3.5, h: 3.2, text: 'Sit & play', obj: 'Wobble Blackjack',
                    enabled: () => !seatTaken(town, GEO, S.i), act: () => sitOrOpen(town, 'blackjack', S.i, open),
                });
            }
        });
        void import('./table').then((k) => k.addTable(town)).catch(() => { /* the table is built when the game loads */ });
    },
    load: () => import('./index'),
};
