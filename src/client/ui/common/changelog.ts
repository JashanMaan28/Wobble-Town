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
    /** a big update: more sections under their own headings, and a gold badge */
    parts?: readonly { head: string; items: readonly string[] }[];
    big?: boolean;
}

export const CHANGELOG: readonly ChangeEntry[] = [
    {
        date: '2026-12-17', title: 'The Big Update: the Wobble Pass, Wobble Gum World 3, supporters and Gold Chips', big: true,
        items: [
            "Our biggest update yet: a battle pass, a third world in Wobble Gum, jobs around town, a new casino currency, supporter ranks, weekly prizes, custom keybinds, town events and Wobux rain",
        ],
        parts: [
            {
                head: 'The Wobble Pass', items: [
                    '50 levels a season, packed with Wobux, Gold Chips and avatar items. Open it from the gold pass button on the left, or the Pass app on your phone',
                    'Earn XP by playing (30 a match, 40 a win), daily challenges (100), logging in (100) and working jobs (60 to 90)',
                    'Free items at levels 10, 20, 30, 40 and 50, ending with Butterfly Wings',
                    'The supporter track pays much bigger Wobux rewards and 10 exclusive items, from the Fox Mask to the Gilded Cowl',
                    'Season 1, Wobble Rush, runs four weeks. Claim rewards one by one, or all at once',
                ],
            },
            {
                head: 'Wobble Gum: World 3', items: [
                    'Fifteen new islands, from Taffy Shores up to The Bubble Throne, with new flavors, gum and five new eggs',
                    'Two new ways up: drifting stepping stones and platforms that orbit in rings',
                    'A portal on The Gum Core opens at rebirth 12. World 3 is the long one: it takes days of play to reach its top',
                    'Prices in Worlds 1 and 2 were rebalanced for the new boosts below',
                ],
            },
            {
                head: 'Wobble Gum: gems, enchants and pet levels', items: [
                    'Gems lie about on every island (and now and then a big one). Pick them up and spend them on enchants',
                    'An enchant is a random roll for a pet: Golden Touch (coins), Big Lungs (bubble), Gem Sense (more gems) or Fast Learner (more XP), tiers I to V',
                    'Every puff gives the pets walking with you XP. They level from 0 to 100, and a level 100 pet is worth three times as much',
                    'Past cosmic come void, celestial and divine. They only come from fusing: five of a kind fuse up a step, keeping the best level and enchant',
                ],
            },
            {
                head: 'Gold Chips and jobs', items: [
                    "The casino now plays for Gold Chips. You can't buy them with anything: you earn them",
                    'Grab a shift at the Job Board east of the spawn pad: Street Sweeper, Plaza Gardener or Wobble Post Courier. Follow the glowing beams to each stop',
                    'You get the tools for the job: a broom to sweep with, a watering can that really pours, or a parcel to hand over. Everyone in town can see you working, and the tool goes back when the shift is done',
                    'Every shift pays Gold Chips and pass XP, up to 12 paid shifts a day',
                    'Penny cashes chips out at 10 GC for 1 Wobux, up to 50 Wobux a day',
                    'Your old casino credits went back to you as Wobux',
                ],
            },
            {
                head: 'Supporters and the New Server Fund', items: [
                    "We're saving up for a real server with room for more of us. The New Server Fund floats as a hologram over the Community Center",
                    'Want to chip in? Make a support ticket, pick one of the posted times, and hand over the cash at school. It comes with supporter perks',
                    'Ranks: VIP ($3), VIP+ ($5) or MVP ($10) for good, or MVP+ ($5 a month)',
                    'Perks: a badge on your name tag, in chat and in the player list (with a glow), glow colours, fireworks with /fw, a join message and the Wall of Thanks',
                    'Any rank unlocks the supporter pass track, double daily login rewards and +25% pass XP',
                    'Wobble Premium: step through the gold portal left of the Community Center into a sky lounge, with a huge present to open every day for a new avatar item',
                    'Some games are for supporters: Wobble Wilds for VIP and up, Wobble Defense for VIP+ and up',
                    "Supporting never gives casino chips or luck, so the game stays fair. Open Supporters from the pause menu, or type /support",
                ],
            },
            {
                head: 'Weekly showdown', items: [
                    'Every week three games are worth Wobux. The top 5 on each board win 500, 300, 200, 100 and 50, and everyone else who played wins 5',
                    'The boards reset every Monday. Find them in Leaderboards under This week',
                ],
            },
            {
                head: 'Events and Wobux rain', items: [
                    'The hologram over the Community Center now shows upcoming town events with a countdown, between fund updates',
                    'Wobux rain: when the admins start one, Wobux fall from the sky all over town. Grab them before they fade!',
                ],
            },
            {
                head: 'Fixes and settings', items: [
                    'Custom keybinds: rebind any key or mouse button in Settings → Keys (right click can become K). Every hint shows your keys',
                    "Daily challenges no longer ask for wins in games without winners, or for games that aren't around",
                    'Hidden games are gone from the leaderboards',
                    'Your Wobux are now the bold, coloured pill in the corner, with Gold Chips smaller beside them',
                ],
            },
        ],
    },
    {
        date: '2026-12-17', title: 'Fixes for the Big Update',
        items: [
            "Jobs now pay! Finished shifts weren't giving Gold Chips or Wobble Pass XP to anyone with a capital letter in their username. That's fixed, and every shift you already worked has been paid to you",
            'A glowing arrow at your feet now points the way to your next job stop',
            'Your Gold Chips now show next to your Wobux everywhere in town, with their own golden chip',
            'Wobux rain now falls all over town, not just around you: follow the beams of light to grab them',
            'Wobble Wilds and Wobble Defense are open to everyone, not just supporters',
            'The showdown leaderboards now run in 3-day seasons instead of a week, so prizes come round faster. Last week\'s leaders have been paid',
            'Admins now wear a red ADMIN badge in the player list and chat, next to any supporter rank',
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
