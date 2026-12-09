// What changed in each update: the main menu's What's New panel, and the New Games wall at the Community Center
// (the games named in `games`, newest first). Newest entry first. Add one at the top with every update.

import type { GameId } from '../../../shared/games';

export interface ChangeEntry {
    /** the day it went live, YYYY-MM-DD (UTC) */
    date: string;
    title: string;
    items: readonly string[];
    /** games this update added, for the New Games wall */
    games?: readonly GameId[];
}

export const CHANGELOG: readonly ChangeEntry[] = [
    {
        date: '2026-12-09', title: 'Daily Challenges: earn Wobux!',
        items: [
            'Three new challenges every day: open Daily Challenges from the pause screen or the Wobux chip',
            'Every challenge pays 50 Wobux, the first way to earn Wobux by playing',
            'Each day in a row adds 10 Wobux to every challenge (up to 100 each), and every 7th day pays a 150 Wobux bonus',
            'Finish all three in a day for 50 Wobux more',
            'A different game is featured every day, and some days ask you to try several games',
        ],
    },
    {
        date: '2026-12-09', title: 'The Wobble Casino',
        items: [
            'A huge gold-and-velvet casino at the east end of town, with neon, chandeliers and searchlights at night',
            'Swap Wobux for casino credits with Penny at the cashier, and swap them back any time (1 Wobux = 1 credit)',
            '28 slot machines and 2 Plinko machines: bet any amount from CR 0.01',
            "Tables with lobbies: Blackjack, No-Limit Hold'em and Roulette, with bots for company",
            'Wobble Bluff moved in from the café, which is gone',
            'Not sure how a game works? Vote for the dealer to give the table a tutorial',
        ],
        games: ['blackjack', 'poker', 'roulette'],
    },
    {
        date: '2026-12-09', title: 'Wobble Defense: the Unit Manager',
        items: [
            'Press M (or tap UNITS) in a match to manage every unit you have placed from one list',
            'See ability cooldowns, trees filling up, naps, damage and takedowns at a glance',
            'Upgrade, max out, sell, change targets, call abilities and harvest for one unit or all of them',
            'An autopilot that upgrades by your plan, calls abilities, harvests full trees and votes to skip',
            'Auto-upgrade only touches the units you add to it, and a starred unit is upgraded first',
        ],
    },
    {
        date: '2026-12-08', title: 'Wobux leaderboard',
        items: ['A Wobux board in Leaderboards: see who holds the most Wobux in town, and where you stand'],
    },
    {
        date: '2026-12-08', title: 'The Community Center',
        items: [
            'A grand, domed Community Center in the middle of the shop row (the Corner Market and the Town Bank made way for it)',
            'Drop ideas in the suggestion box: once an admin approves them, everyone can vote',
            'An ads board for news and events, and a wall of the newest games',
            'Wobux: Wobble Town\'s new premium currency, one wallet for every game (no way to get any yet!)',
            'This What\'s New list, and a tidier main menu',
        ],
    },
    {
        date: '2026-12-08', title: 'New accessories',
        items: ['Hair, hats and back items, modelled in Blender', 'New face, neck and shoulder slots in the Locker'],
    },
    {
        date: '2026-12-07', title: 'Wobble Defense', games: ['defense'],
        items: [
            'A new tower defense game: walk through the torii gate in the plaza',
            'Summon 15 units, hold off 17 kinds of enemies across 3 worlds',
            'Play alone or with up to 3 friends',
        ],
    },
    {
        date: '2026-12-07', title: 'Wobble Gum', games: ['gum'],
        items: [
            'A new game at the giant gumball machine: blow bubbles, sell them, float up to new islands',
            'Pets from capsules, shinies, trading and rebirths',
            'Cloud parkour and egg stands',
        ],
    },
    {
        date: '2026-11-19', title: 'Wobble Chess and a brand-new town', games: ['chess'],
        items: [
            'Wobble Chess at the stone table in the plaza garden',
            'The whole town rebuilt: an island with a plaza, a ring road, the obby, the race track and the airfield',
            'Steadier roads and surfaces, and new engine sounds',
        ],
    },
    {
        date: '2026-11-11', title: 'Accounts and Wobble TV',
        items: [
            'Accounts that save your progress, leaderboards and a town tour',
            'Wobble TV at the Jelly Bar',
            'Rooms you can join, and watching matches up close',
        ],
    },
    {
        date: '2026-11-10', title: 'Smash, Wings and Beds', games: ['beds', 'wings', 'smash'],
        items: [
            'Wobbly Smash: arena badminton with charged smashes',
            'Wobble Wings: dogfights in the sky',
            'Wobble Beds: bridge to their island and break their bed',
            'A plane to fly from the airfield, and smoother play on slower computers',
        ],
    },
    {
        date: '2026-11-09', title: 'Grand opening', games: ['cards', 'camo', 'prop'],
        items: [
            'Wobble Bluff at the café, Paint & Seek and Prop Hunt',
            'Friends, parties and party chat',
            'The Games menu, sprinting, and ready-up in lobbies',
        ],
    },
];

/** "Dec 8" */
export function fmtDay(date: string): string {
    return new Date(date + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

/** the newest games, newest first, with the day each came out */
export function newGames(n: number): { g: GameId; date: string }[] {
    const out: { g: GameId; date: string }[] = [];
    for (const e of CHANGELOG) for (const g of e.games ?? []) if (out.length < n && !out.some((x) => x.g === g)) out.push({ g, date: e.date });
    return out;
}
