// The Wobble Arena: the casino's betting room. One big screen everyone in the room watches together, showing CPU
// against CPU Wobbly Soccer (1v1, both on hard, first to 3), run by the server (server/arena.ts, in the World).
//
//   bet    BET_SECS before each match: two named fighters are announced and anyone in the room can back one of them
//          with casino credits. Bets are live only: there's no betting on a match you can't watch, and they lock at
//          kickoff.
//   play   the server flips a coin for which fighter plays blue (so a side's edge in the simulation can't be
//          bet on), runs the match and streams it to the room in Wobbly Soccer's own spectator frames.
//   res    RES_SECS of the result. A winning bet pays 2:1 less a 5% rake on the winnings (stake + 95% of it).
//
// Pure: the server and the client both read it.

/** seconds of betting before each match */
export const BET_SECS = 20;
/** seconds the result stays up before the next match's betting opens */
export const RES_SECS = 8;
/** a match longer than this (soccer steps, 60 a second) is called off and every bet comes back */
export const MAX_MATCH_STEPS = 60 * 60 * 5;
/** the house's cut of a winning bet's winnings, in percent */
export const RAKE_PCT = 5;
/** the smallest bet and the most one account may have on one match (cents), as at the roulette table */
export const MIN_BET = 1;
export const MAX_BET = 1_000_000;

/** what a winning bet pays back in all (cents): the stake, plus the stake again less the rake. Losers get nothing. */
export const arenaPayout = (stake: number): number => stake + arenaProfit(stake);
/** the winnings of a winning bet, before the daily table cap */
export const arenaProfit = (stake: number): number => Math.floor((Math.max(0, Math.floor(stake)) * (100 - RAKE_PCT)) / 100);

/** a whole number of cents a bet may be */
export const isBetAmount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= MIN_BET && v <= MAX_BET;
/** which fighter: 0 or 1 */
export type Fighter = 0 | 1;
export const isFighter = (v: unknown): v is Fighter => v === 0 || v === 1;

/** the soccer settings every arena match uses */
export const ARENA_SOCCER = { mode: 'classic', target: 3, size: 1, diff: 'hard', field: 'standard', ball: 'classic' } as const;
/** the stadiums a match may be played in (Wobbly Soccer's arena cosmetics) */
export const ARENA_STADIUMS = ['night', 'sunset', 'neon', 'beach'] as const;
/** hats a fighter may wear */
export const ARENA_HATS = ['none', 'crown', 'cap', 'party', 'viking', 'tophat'] as const;

/** fighter names: a first part and a second part, picked at random for every match */
const FIRST = ['Sir', 'Big', 'Lil', 'Captain', 'Doctor', 'Madame', 'Sergeant', 'Professor', 'Baron', 'Lady', 'King', 'Turbo', 'Mega', 'Count', 'Duchess', 'Grand'] as const;
const SECOND = ['Bounce', 'Jiggles', 'Wobblesworth', 'Splat', 'Gloop', 'Boing', 'Squish', 'Jelly', 'Flop', 'Noodle', 'Puddle', 'Thud', 'Sprocket', 'Blubber', 'Kicks', 'Dumpling', 'Marmalade', 'Tremor', 'Pudding', 'Whomp'] as const;

/** one fighter as the screen shows them */
export interface ArenaFighter { nm: string; hat: string }

/** two different fighters, from `rnd` (crypto on the server) */
export function pickFighters(rnd: () => number): [ArenaFighter, ArenaFighter] {
    const one = (): ArenaFighter => ({
        nm: `${FIRST[Math.floor(rnd() * FIRST.length)]} ${SECOND[Math.floor(rnd() * SECOND.length)]}`,
        hat: ARENA_HATS[Math.floor(rnd() * ARENA_HATS.length)]!,
    });
    const a = one();
    let b = one();
    for (let i = 0; i < 20 && b.nm === a.nm; i++) b = one();
    if (b.nm === a.nm) b = { ...b, nm: b.nm + ' II' };
    return [a, b];
}

export type ArenaPhase = 'bet' | 'play' | 'res';

/** what everyone in the room sees (S2C arena 'pub') */
export interface ArenaPub {
    /** this match's id (unique within the server's run) */
    m: number;
    ph: ArenaPhase;
    /** ms until the phase ends (bet: until kickoff; res: until the next betting opens); 0 while playing */
    left: number;
    f: [ArenaFighter, ArenaFighter];
    /** the stadium */
    st: string;
    /** credits (cents) on each fighter, and how many people backed each */
    pot: [number, number];
    n: [number, number];
    /** once the match is on: which fighter plays blue (the coin flip at kickoff) */
    blue: Fighter | null;
    /** the result: the winning fighter (null while undecided, or when the match was called off), the score [blue, red] */
    win: Fighter | null;
    sc: [number, number] | null;
    /** the match was called off (too long, or the server lost it): every bet came back */
    off: boolean;
}

/** my own bet (S2C arena 'me'): what I have on this match, or why a bet didn't go on, or what it paid */
export interface ArenaMine {
    m: number;
    /** the fighter I backed and my stake (cents); null side = no bet */
    f: Fighter | null;
    amt: number;
    /** a bet that didn't go on */
    err?: string;
    /** the match is over: what came back to my credits (0 for a lost bet; the stake for a called-off match) */
    paid?: number;
}

/** the fighter playing on `team` (1 blue, 2 red), given the coin flip */
export const fighterOnTeam = (blue: Fighter, team: 1 | 2): Fighter => (team === 1 ? blue : (1 - blue) as Fighter);
