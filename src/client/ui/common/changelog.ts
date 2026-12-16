// What changed in each update: the main menu's What's New panel, and the New Games wall at the Community Center
// (the games named in `games`, newest first). Newest entry first. Add one at the top with every update.

import { GAMES, type GameId } from '../../../shared/games';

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
        date: '2026-12-15', title: 'Supporters and the New Server Fund',
        items: [
            "We're saving up for a real server with room for more of us. The New Server Fund's banner is up by the spawn pad",
            'Back the game and get a supporter rank: Sparkler, Lantern or Beacon for good, or Festival Star each month',
            'Ranks are for show: a badge on your name tag and in chat, glow colours, fireworks with /fw, a join message and the Wall of Thanks',
            'You can gift a rank to a friend. Supporting never gives Wobux, credits or luck, so the game stays fair',
            'Open Supporters from the pause menu, or type /support',
        ],
    },
    {
        date: '2026-12-14', title: "The casino's Big Wins board",
        items: [
            "A new board hangs above Penny's cashier cage: the day's six biggest wins in the casino, from the slots, Plinko, Mines and the tables",
            'It also shows what players have won and lost today, all together, and whether the players or the house are up',
            'It starts fresh at midnight UTC',
        ],
    },
    {
        date: '2026-12-14', title: 'Wobble Mines at the casino',
        items: [
            'Two Mines machines by the casino doors: pick how many mines hide in a 5 by 5 grid (1 to 24) and bet from CR 0.01',
            'Every gem you turn over raises the multiplier. Cash out whenever you like, or hit a mine and lose the bet',
            'More mines, bigger multipliers. A round you leave open is still there when you come back',
        ],
    },
    {
        date: '2026-12-12', title: 'Wobble RNG at the Lucky Shrine',
        items: [
            'A new shrine in the plaza garden: roll for auras, from Fizz (1 in 2) to the Impossible ones (1 in a billion and up). 59 auras in all',
            'Wear your best one. Everyone sees it in the shrine\'s grounds, and Rare and rarer auras show all over town',
            'The weather at the shrine changes every five minutes. Some auras only come in their weather, and The Big Wobble lets anything through',
            'Every 7th roll has ×1.7 luck. Potions (bought with Wobux) add luck or speed, and charms made from your auras last for good',
            'Turn on Auto to keep rolling. Rare and rarer rolls get a cutscene of their own, bigger every tier: from Mythic up the camera swings round you, and Impossible ones break the screen',
            'Every roll comes with a line from the shrine. Some of them are even nice',
            'Very rarely a roll drops a cosmetic you can wear anywhere: seven exist nowhere else, and now and then it\'s a shop item for free',
            'Guests can roll for fun. Make an account to keep your auras, potions and finds',
        ],
    },
    {
        date: '2026-12-10', title: 'A quick check on new usernames',
        items: [
            "We're sorry for the extra step: some people have been picking hurtful or inappropriate usernames, so for now a real person checks every new one",
            'You can play straight away. Until your username is approved you show up as a Wobbler, and you\'re off the leaderboards for a little while',
            'Making an account now asks you to read and agree to the community rules',
            'Usernames that break the rules are removed, and the player may be banned from playing online',
            'The name filter is much stricter: it sees through missing letters, swapped letters, sound-alikes and words run together',
            'If an admin changes your name, it stays changed. We\'re sorry if that\'s you: please pick a kind name next time',
        ],
    },
    {
        date: '2026-12-10', title: 'Wobble Defense: every unit and enemy, remodelled',
        items: [
            '15 more units have real 3D models: Kenji, Aya, Mina, Taro, Bo, Gorou, Hana, Rei, Sora, Yuki, Daichi, Kaede, Ryuu, Akari and Zero. Every launch unit has one now',
            'Units change as they level: longer blades, bigger staffs, new hats, capes and armour, and a new look when awakened',
            'Every unit has its own attack: sword slashes, arrows, fireballs, frost bursts, lightning punches and more',
            'All 18 enemies are remodelled too, from grunts and imps to the Oni Warlord, the Chrome Shogun and the Eclipse Dragon',
            'Enemies walk, hover, spin their wheels and rotors, and stop when frozen or stunned. Bosses roar when they change phase, and the Eclipse Dragon takes flight',
            "Unit icons are pictures of each unit's own face",
            'Wobble Defense has a new picture in the Games list',
        ],
    },
    {
        date: '2026-12-10', title: 'Wobble Tower, the phone, and a lot more',
        items: [
            'Wobble Tower: a huge, menacing obby tower where the Brawl Dome stood. Race everyone to the top of a new tower every round',
            'Your phone: press P (or tap the hotbar) to take it out. Games, Locker, Cars, Emotes, Map, Rewards and more are apps now',
            'The Map app shows the whole town and everyone in it: tap a place and hop there',
            'Daily rewards: 10 Wobux a day for logging in, 50 on day 7 of your streak',
            'Wobble Kart: 5 new tracks, from a farm dirt road to woods, city streets, the beach and alpine switchbacks',
            'Wobble Kart: 7 new cars with better stats, bought with coins you win in races. Drive the ones you own around town too',
            'Wobble Chess is back, simpler: play a friend or the CPU, on a 3D board or a flat 2D one (press V to switch)',
            'Prop Hunt: 7 new maps (a diner, a haunted manor, a supermarket, a campsite, a pirate ship, a school and an office) and 91 new props',
            'Wobble Beds: 4 new maps (Ember Depths, Sky Citadel, Mushroom Jungle and Pharaoh\'s Oasis) and 13 new blocks',
            'Paint & Seek: paint a whole body part with one key (1 to 5), copy the wall next to you with E, undo with U, and the camera no longer squashes up against walls',
            'Wobble Gum: World 2 islands are solid now (no more falling through them), and two new pet tiers past shiny: Rainbow and Cosmic',
            'The casino is one card in the Games list, and Plinko no longer shows a balance that drops after a burst of balls',
            'Wobble Strike, Wobble Wings and Wobble Brawl are taking a break. The plane at the airfield still flies',
            'Smoother on Chromebooks: the town draws only the trees and props you can see',
        ],
        games: ['tower', 'chess'],
    },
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
    // (a shelved game isn't new to anyone: it can't be played)
    for (const e of CHANGELOG) for (const g of e.games ?? []) if (out.length < n && !GAMES[g]?.shelved && !out.some((x) => x.g === g)) out.push({ g, date: e.date });
    return out;
}
