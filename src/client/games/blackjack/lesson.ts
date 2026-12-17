// Rosa's blackjack lesson: what the dealer says and shows, step by step, when the table votes for a tutorial
// (casinokit/tutorial.ts). Every rule and number here is the game's own (rules.ts); keep them in step.

import type { Lesson } from '../casinokit/tutorial';

export const LESSON: Lesson = [
    {
        t: 'The goal',
        say: 'Welcome! Let me show you how blackjack works.',
        p: 'You play against me, the dealer, not the other players. Get a hand closer to 21 than mine. Go over 21 and you bust, which means you lose.',
        hi: 'dealer',
    },
    {
        t: 'What the cards are worth',
        say: 'Number cards count their number. Pictures count 10.',
        p: 'Cards 2 to 10 count their number. Jack, Queen and King count 10. An ace counts 1 or 11, whatever helps you more. A total like 7/17 means an ace can count either way.',
    },
    {
        t: 'Place your bet',
        say: 'First, everyone bets.',
        p: 'Type an amount in the bet box or click the chips, then press Bet. Repeat bets your last amount again. The smallest bet is GC 0.01 and the biggest is the table limit. When someone bets, the rest have 12 seconds.',
        keys: [['Enter', 'Bet (again: your last bet)']],
        hi: 'limit',
    },
    {
        t: 'The deal',
        say: 'Two cards each. One of mine stays face down.',
        p: 'Everyone gets two cards face up. I get two too, but one is face down. If my face-up card is an ace or a ten, I peek. If I have blackjack, the round ends right away.',
        hi: 'dealer',
    },
    {
        t: 'Hit or stand',
        say: 'Hit for a card, stand to stop.',
        p: 'On your turn, Hit takes one more card. Stand keeps the cards you have. You can hit as many times as you like, but over 21 is a bust. You have 20 seconds; if time runs out, you stand.',
        keys: [['H', 'Hit'], ['S', 'Stand']],
    },
    {
        t: 'Double and split',
        say: 'Feeling brave? Double or split!',
        p: 'Double doubles your bet on your first two cards and gives you exactly one more card. Two cards worth the same? Split them into two hands with a bet each, once a round. Split aces get one card each.',
        keys: [['D', 'Double'], ['P', 'Split']],
    },
    {
        t: 'My turn',
        say: 'Then I flip my card and play by the rules.',
        p: 'When everyone is done, I turn over my hidden card. I must take cards while I have 16 or less, and I stop on every 17 or more. If I bust, everyone still in wins.',
        hi: 'dealer',
    },
    {
        t: 'What you win',
        say: 'Blackjack pays 3 to 2!',
        p: 'Beat me and you win as much as you bet. Blackjack (an ace and a 10, J, Q or K as your first two cards) pays 3 to 2: bet GC 10.00, win GC 15.00. A tie is a push: you get your bet back.',
    },
    {
        t: 'Ready to play',
        say: 'That\'s it! Good luck, everyone.',
        p: 'Your bets are your Gold Chips. Stand up leaves the table (with a bet out, press it twice and the bet is lost). Scroll to zoom out. Press Teach me between rounds to see this again.',
        keys: [['Space', 'Stand up'], ['T', 'Teach me']],
        hi: 'stand',
    },
];
