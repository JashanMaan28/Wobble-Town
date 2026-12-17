// The minigames, and the limits the server and the client both need to agree on.

export const GAME_IDS = ['brawl', 'kart', 'strike', 'soccer', 'prop', 'camo', 'cards', 'smash', 'wings', 'beds', 'chess', 'gum', 'defense', 'blackjack', 'poker', 'roulette', 'tower', 'wilds'] as const;
export type GameId = (typeof GAME_IDS)[number];

export interface GameInfo {
    id: GameId;
    name: string;
    /** humans in one match (bots fill the rest) */
    maxPlayers: number;
    /** one shared room that everyone sees, instead of several rooms (a casino table) */
    single?: boolean;
    /** people may join a match that's already running (they become members straight away) */
    dropIn?: boolean;
    /**
     * taken out of rotation: kept in the code (so it can come back by deleting this flag) but nowhere to be seen. No card
     * in the games menu, no spot in town, and the server won't open a room for it.
     */
    shelved?: boolean;
    /** never reports a win (no winner, or a casino table): no win challenges, no wins board */
    noWins?: boolean;
}

/** the casino's table games: the games menu shows them as one "Wobble Casino" card */
export const CASINO_TABLES = ['blackjack', 'poker', 'roulette'] as const;

export const GAMES: Record<GameId, GameInfo> = {
    brawl: { id: 'brawl', name: 'Wobble Brawl', maxPlayers: 6, shelved: true },
    kart: { id: 'kart', name: 'Wobble Kart', maxPlayers: 8 },
    strike: { id: 'strike', name: 'Wobble Strike', maxPlayers: 10, shelved: true },
    soccer: { id: 'soccer', name: 'Wobbly Soccer', maxPlayers: 4 },
    prop: { id: 'prop', name: 'Prop Hunt', maxPlayers: 10 },
    camo: { id: 'camo', name: 'Paint & Seek', maxPlayers: 10 },
    cards: { id: 'cards', name: 'Wobble Bluff', maxPlayers: 4, single: true },
    smash: { id: 'smash', name: 'Wobbly Smash', maxPlayers: 6 },
    wings: { id: 'wings', name: 'Wobble Wings', maxPlayers: 8, shelved: true },
    beds: { id: 'beds', name: 'Wobble Beds', maxPlayers: 12 },
    chess: { id: 'chess', name: 'Wobble Chess', maxPlayers: 2 },
    gum: { id: 'gum', name: 'Wobble Gum', maxPlayers: 12, dropIn: true, noWins: true },
    defense: { id: 'defense', name: 'Wobble Defense', maxPlayers: 4, dropIn: true },
    // the casino's tables: one table each that people sit down at and get up from whenever they like
    blackjack: { id: 'blackjack', name: 'Wobble Blackjack', maxPlayers: 5, single: true, dropIn: true, noWins: true },
    poker: { id: 'poker', name: "Wobble Hold'em", maxPlayers: 6, single: true, dropIn: true, noWins: true },
    roulette: { id: 'roulette', name: 'Wobble Roulette', maxPlayers: 6, single: true, dropIn: true, noWins: true },
    // the obby tower: climb to the top before everyone else; people can drop into a climb that's going
    tower: { id: 'tower', name: 'Wobble Tower', maxPlayers: 12, dropIn: true },
    // the block island sandbox: dig, craft, build and get through the night; people can drop into a world that's going
    wilds: { id: 'wilds', name: 'Wobble Wilds', maxPlayers: 8, dropIn: true, noWins: true },
};

/** a game people can play right now (not shelved) */
export const isLive = (g: GameId): boolean => !GAMES[g].shelved;
/** a game that's on and reports wins (`w_<game>`): win challenges and a wins board make sense for it */
export const hasWins = (g: GameId): boolean => isLive(g) && !GAMES[g].noWins;

export const isGameId = (v: unknown): v is GameId => typeof v === 'string' && (GAME_IDS as readonly string[]).includes(v);

// ---------- limits ----------
export const MAX_PLAYERS = 60;          // connections to the world at once
export const MAX_PARTY = 8;
export const MAX_ROOMS_PER_GAME = 8;
export const MAX_ROOM_PEERS = 16;       // members + waiting + watchers in one room (it's a full WebRTC mesh)
export const MAX_MSG_BYTES = 16 * 1024; // one WebSocket message from a client
export const MAX_RATE = 60;             // messages a second per player before the server drops them
export const MAX_AVATAR_JSON = 4000;
export const MAX_CHAT = 200;
export const MAX_NAME = 24;

// ---------- town movement timing ----------
// Every incoming WebSocket message costs free-plan budget, so the client batches: it samples its
// position every TOWN_SAMPLE_MS and sends the samples together every TOWN_SEND_MS. The server
// collects what arrives and sends each player ONE combined message every TOWN_FLUSH_MS.
export const TOWN_SAMPLE_MS = 83;
export const TOWN_SEND_MS = 250;
export const TOWN_FLUSH_MS = 100;
/** how far in the past remote players are drawn, so there are always two samples to blend between */
export const TOWN_RENDER_DELAY_MS = 420;
