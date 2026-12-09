// The Bluff host's lesson: what Coco says and shows, step by step, when the table votes for a tutorial
// (casinokit/tutorial.ts). Every rule and number here is the game's own (rules.ts); keep them in step.

import type { Lesson } from '../casinokit/tutorial';

/** Bluff has no dealer, so a host comes over to the table for the lesson */
export const HOST_NAME = 'Coco';

export const LESSON: Lesson = [
    {
        t: 'The goal',
        say: 'Hi! I\'m Coco. Let me show you how Bluff works.',
        p: 'Be the last player who hasn\'t been jellied! You play cards face down and say what they are. You can tell the truth, or you can bluff.',
    },
    {
        t: 'The cards',
        say: 'Suns, Moons, Stars, and two wild Wobbles.',
        p: 'There are 20 cards: 6 Suns, 6 Moons, 6 Stars and 2 Wobbles. A Wobble is wild: it counts as any rank. Every round, each player still in gets 5 cards.',
        hi: 'hand',
    },
    {
        t: 'The table rank',
        say: 'Every round has a table rank.',
        p: 'At the start of a round the table shows a rank: Sun, Moon or Star. Every card anyone plays this round is said to be that rank, even when it isn\'t.',
        hi: 'rank',
    },
    {
        t: 'Your turn: play',
        say: 'Pick one to three cards and play them.',
        p: 'On your turn, pick 1 to 3 cards with the number keys or by clicking them, then press Play. They go face down on the pile, and you say they are all the table rank. You have 25 seconds.',
        keys: [['1-5', 'Pick a card'], ['Enter', 'Play']],
        hi: 'play',
    },
    {
        t: 'Call BLUFF!',
        say: 'Think they\'re lying? Call BLUFF!',
        p: 'On your turn, instead of playing you can call BLUFF on the last play. The cards flip over. If any of them is not the table rank or a Wobble, the player who played them loses. If they were all true, you lose.',
        keys: [['B', 'Call BLUFF']],
        hi: 'call',
    },
    {
        t: 'The Jelly Dial',
        say: 'Whoever loses spins their Jelly Dial!',
        p: 'The loser spins their Jelly Dial. The first time there\'s a 1 in 6 chance of a jelly dropping on them, then 2 in 6, and so on. Jellied means you\'re out. Then a new round starts.',
    },
    {
        t: 'Out of cards',
        say: 'No cards left? You\'re safe this round.',
        p: 'Play your last card and you are safe until the next round. If only one player still has cards, they must call BLUFF. If your time runs out, the game plays a card for you (or calls BLUFF if you must).',
    },
    {
        t: 'Ready to play',
        say: 'That\'s it! Have fun, and don\'t get jellied!',
        p: 'Stand up leaves the table (during a game, press it twice: you give up the game). Scroll to zoom out. Press Teach me at the start of a round to see this again.',
        keys: [['Space', 'Stand up'], ['T', 'Teach me']],
        hi: 'stand',
    },
];
