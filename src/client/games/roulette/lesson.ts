// Marco's roulette lesson: what the croupier says and shows, step by step, when the table votes for a tutorial
// (casinokit/tutorial.ts). Every bet and payout here is the game's own (rules.ts, sim.ts); keep them in step.

import type { Lesson } from '../casinokit/tutorial';

export const LESSON: Lesson = [
    {
        t: 'The wheel',
        say: 'Welcome! Let me show you how roulette works.',
        p: 'The wheel has 37 pockets, numbered 0 to 36. Zero is green, the others are red or black. You bet on where the ball will stop.',
        hi: 'status',
    },
    {
        t: 'Your chip',
        say: 'First pick how much each chip is worth.',
        p: 'Set your chip in the Chip box: type an amount or click the chips. Every click on the board puts down one chip of that amount. The smallest chip is GC 0.01.',
    },
    {
        t: 'Bet on numbers',
        say: 'One number pays 35 to 1!',
        p: 'Click a number to bet on it alone: it pays 35 to 1. Click the line between two numbers (a split): 17 to 1. Click where four numbers meet (a corner): 8 to 1.',
        hi: 'board',
    },
    {
        t: 'Rows of numbers',
        say: 'You can bet on a whole row too.',
        p: 'Click the bottom edge of a row of three (a street): 11 to 1. Click the edge between two rows (a six line): 5 to 1. Point at any spot to see its name and what it pays.',
        hi: 'board',
    },
    {
        t: 'Outside bets',
        say: 'Red or black? Odd or even?',
        p: 'A column or a dozen covers 12 numbers and pays 2 to 1. Red or black, odd or even, 1-18 or 19-36 pay 1 to 1. All of these lose when the ball lands on zero.',
        hi: 'board',
    },
    {
        t: 'Change your bets',
        say: 'Changed your mind? Take your chips back.',
        p: 'Right-click a bet, or press Remove and tap it, to take it off. Undo takes back your last chip and Clear takes back all of them. Rebet and Double repeat last round\'s bets.',
        keys: [['Z', 'Undo'], ['C', 'Clear'], ['R', 'Rebet'], ['X', 'Double']],
    },
    {
        t: 'Spin!',
        say: 'When time is up, no more bets!',
        p: 'The first chip on the table starts a 20 second countdown. When it ends, or everyone sitting here presses Spin, the bets close and I spin the wheel.',
        keys: [['Enter', 'Spin']],
        hi: 'status',
    },
    {
        t: 'Winning',
        say: 'A winning bet gets its chip back too.',
        p: 'If you win, you get your chip back plus the payout: GC 1.00 on 17 pays GC 35.00 when 17 comes up. Losing chips stay with the house. There\'s a table maximum for each spin.',
    },
    {
        t: 'Ready to play',
        say: 'That\'s all! Place your bets!',
        p: 'Your chips are your Gold Chips. Board hides or shows the betting board. Stand up leaves the table (chips on the board are lost, so press it twice). Press Teach me between spins to see this again.',
        keys: [['B', 'Board'], ['Space', 'Stand up'], ['T', 'Teach me']],
        hi: 'seats',
    },
];
