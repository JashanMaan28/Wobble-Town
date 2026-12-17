// Vivienne's Hold'em lesson: what the dealer says and shows, step by step, when the table votes for a tutorial
// (casinokit/tutorial.ts). Every rule and number here is the game's own (rules.ts, eval.ts, sim.ts); keep them in step.

import type { Lesson } from '../casinokit/tutorial';

export const LESSON: Lesson = [
    {
        t: 'The goal',
        say: 'Welcome to Hold\'em! Let me show you how it works.',
        p: 'Win the chips in the middle, called the pot. You win it by having the best hand at the end, or by betting so that everyone else gives up.',
        hi: 'board',
    },
    {
        t: 'Your cards and the board',
        say: 'Two secret cards for you, five shared ones for all.',
        p: 'You get two cards only you can see. Then five cards come face up in the middle for everyone: three (the flop), one (the turn), one (the river). Your hand is the best five of those seven cards.',
        hi: 'board',
    },
    {
        t: 'The button and the blinds',
        say: 'The blinds make sure there\'s always a pot.',
        p: 'The D button moves one seat each hand. The next two players put in the small blind and the big blind before any cards come. The blinds for this table are shown under the pot.',
        hi: 'seats',
    },
    {
        t: 'Fold, check or call',
        say: 'On your turn: fold, check or call.',
        p: 'Fold gives up the hand. Check passes when nobody has bet. Call puts in enough to match the bet. You have 25 seconds; if time runs out, you check if you can, or fold.',
        keys: [['F', 'Fold'], ['C', 'Check or call']],
    },
    {
        t: 'Bet and raise',
        say: 'No-Limit means you can bet as much as you have!',
        p: 'Bet or Raise puts in the amount in the bet box. The ½ pot, ¾ pot and Pot buttons fill it in for you. A raise must be at least as big as the last bet or raise.',
        keys: [['R', 'Bet or raise']],
    },
    {
        t: 'All in and side pots',
        say: 'All in means every chip you have goes in.',
        p: 'All in puts all your chips in. If you can\'t match a bet, you can still go all in, but you can only win what you matched. Bigger bets go into a side pot for the others.',
        keys: [['A', 'All in (press twice)']],
    },
    {
        t: 'The best hands',
        say: 'The best hand of all is a Royal Flush!',
        p: 'From the best: Royal Flush (A K Q J 10 of one suit), Straight Flush (five in a row, one suit), Four of a Kind, Full House (three of a kind and a pair), Flush (five of one suit).',
    },
    {
        t: 'More hands',
        say: 'And then the rest, down to High Card.',
        p: 'Then: Straight (five in a row, A 2 3 4 5 counts too), Three of a Kind, Two Pair, Pair, and last of all High Card. The name of your best hand shows under your cards.',
        hi: 'mine',
    },
    {
        t: 'The showdown',
        say: 'At the end, the cards are turned over.',
        p: 'After the last bets, the players still in show their cards. The best hand wins the pot, and a tie splits it. If everyone else folds, you win without showing.',
        hi: 'board',
    },
    {
        t: 'Your chips',
        say: 'That\'s it! Good luck at the table.',
        p: 'Your chips are your Gold Chips; your buy-in is the most you can lose at once. Out of chips? Press Rebuy. Stand up leaves (in a hand, press twice: your bets stay in the pot).',
        keys: [['Space', 'Stand up'], ['T', 'Teach me']],
        hi: 'stand',
    },
];
