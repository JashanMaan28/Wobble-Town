// Supporter ranks and the New Server Fund: what each rank costs, what it gives, and how the town shows it. Shared by
// the server (src/server/support.ts keeps who gave what; the World puts the tags on players) and the client (the
// name tags, chat, the Supporters screen and the fund's banner in town).
//
// Ranks are worked out from the total an account has ever given (one-time gifts and monthly payments alike), so
// everything given counts toward the next rank and a rank is never lost. Festival Star is the monthly one: while it's
// paid up it gives everything Beacon does and more on top, and each month also adds to the permanent total.
//
// Nothing here can be bought with real money and turned into Wobux, casino credits or luck: the casino swaps Wobux
// for credits, so selling either would make it real-money gambling. Every perk is something you show, not something
// that helps you win.
//
// Ko-fi isn't connected yet: an admin records each gift from the admin panel's Supporters tab. When the webhook
// comes, it calls the same recordSupport() (server/support.ts) with the Ko-fi transaction id as `ref`.

/** the permanent ranks, lowest first */
export type SupRank = 'sparkler' | 'lantern' | 'beacon';
export const SUP_RANKS: readonly SupRank[] = ['sparkler', 'lantern', 'beacon'];

/** how strong a supporter's perks are: 0 none, 1 Sparkler, 2 Lantern, 3 Beacon, 4 Festival Star */
export type SupLevel = 0 | 1 | 2 | 3 | 4;

/** what a player shows (on PublicPlayer as `sup`): their rank, Festival Star, and the glow they picked */
export interface SupTag {
    r?: SupRank;
    /** Festival Star is paid up */
    s?: 1;
    /** a glow colour from GLOWS ('' or missing = the rank's own) */
    g?: string;
}

export interface RankDef {
    id: SupRank | 'star';
    name: string;
    /** what it costs in US cents: a total given for the permanent ranks, a month for Festival Star */
    cents: number;
    level: SupLevel;
    /** the short word on the name tag */
    tag: string;
    /** the tag's colours: its fill (two stops), its text, and the glow round it */
    bg: string; bg2: string; ink: string; glow: string;
    /** one line under its name */
    blurb: string;
}

export const RANK_DEFS: Record<SupRank | 'star', RankDef> = {
    sparkler: { id: 'sparkler', name: 'Sparkler', cents: 300, level: 1, tag: 'SPARKLER', bg: '#ff9a3c', bg2: '#ff6b5a', ink: '#ffffff', glow: '#ffb35c', blurb: 'Light up the festival' },
    lantern: { id: 'lantern', name: 'Lantern', cents: 500, level: 2, tag: 'LANTERN', bg: '#38c6ff', bg2: '#5b7bff', ink: '#ffffff', glow: '#7fdcff', blurb: 'A warm glow everyone sees' },
    beacon: { id: 'beacon', name: 'Beacon', cents: 1000, level: 3, tag: 'BEACON', bg: '#c45bff', bg2: '#ff4fa8', ink: '#ffffff', glow: '#e08bff', blurb: 'The brightest light in town' },
    star: { id: 'star', name: 'Festival Star', cents: 500, level: 4, tag: 'STAR', bg: '#ffe066', bg2: '#ffae00', ink: '#4a2a00', glow: '#ffd23f', blurb: 'Every Beacon perk, plus the gold' },
};

/** how long one Festival Star payment lasts */
export const STAR_DAYS = 30;
export const STAR_MS = STAR_DAYS * 24 * 3600 * 1000;

/** the permanent rank a total (in cents) reaches, or null */
export function rankFor(cents: number): SupRank | null {
    if (cents >= RANK_DEFS.beacon.cents) return 'beacon';
    if (cents >= RANK_DEFS.lantern.cents) return 'lantern';
    if (cents >= RANK_DEFS.sparkler.cents) return 'sparkler';
    return null;
}

/** the next permanent rank after a total, and how many cents are still to go (null at Beacon) */
export function nextRank(cents: number): { r: SupRank; left: number } | null {
    for (const r of SUP_RANKS) if (cents < RANK_DEFS[r].cents) return { r, left: RANK_DEFS[r].cents - cents };
    return null;
}

export function levelOf(t: SupTag | null | undefined): SupLevel {
    if (!t) return 0;
    if (t.s) return 4;
    return t.r ? RANK_DEFS[t.r].level : 0;
}

/** the rank a tag shows: Festival Star over the permanent one */
export function shownRank(t: SupTag | null | undefined): RankDef | null {
    if (!t) return null;
    if (t.s) return RANK_DEFS.star;
    return t.r ? RANK_DEFS[t.r] : null;
}

/** a glow a supporter can pick for their tag, their fireworks and their name in chat */
export interface GlowDef { id: string; name: string; col: string; col2: string; min: SupLevel }

/** Lantern picks from the first eight; Beacon adds four more; Festival Star adds Gold Leaf */
export const GLOWS: readonly GlowDef[] = [
    { id: 'coral', name: 'Coral', col: '#ff7a6b', col2: '#ff4f7b', min: 2 },
    { id: 'tang', name: 'Tangerine', col: '#ffa23c', col2: '#ff7a1a', min: 2 },
    { id: 'lemon', name: 'Lemonade', col: '#ffe14d', col2: '#ffc21a', min: 2 },
    { id: 'mint', name: 'Mint', col: '#4fe3a5', col2: '#1fbf7a', min: 2 },
    { id: 'sea', name: 'Seafoam', col: '#3ee0d0', col2: '#16a8b8', min: 2 },
    { id: 'sky', name: 'Sky', col: '#5cc8ff', col2: '#3a86ff', min: 2 },
    { id: 'grape', name: 'Grape', col: '#a77bff', col2: '#7a4dff', min: 2 },
    { id: 'bubble', name: 'Bubblegum', col: '#ff8ad8', col2: '#ff4fb0', min: 2 },
    { id: 'aurora', name: 'Aurora', col: '#5effc8', col2: '#8a5bff', min: 3 },
    { id: 'sunset', name: 'Sunset', col: '#ffb347', col2: '#ff3c8e', min: 3 },
    { id: 'frost', name: 'Frost', col: '#e8f6ff', col2: '#8fd3ff', min: 3 },
    { id: 'ember', name: 'Ember', col: '#ff5a36', col2: '#b3122e', min: 3 },
    { id: 'gold', name: 'Gold Leaf', col: '#ffe680', col2: '#f0a800', min: 4 },
];
export const glowById = (id: string | undefined): GlowDef | null => (id && GLOWS.find(g => g.id === id)) || null;

/** the colours a tag is drawn in: the glow they picked if their level allows it, else their rank's own */
export function tagColors(t: SupTag | null | undefined): { bg: string; bg2: string; ink: string; glow: string; name: string } | null {
    const r = shownRank(t);
    if (!r) return null;
    const g = glowById(t!.g);
    if (g && levelOf(t) >= g.min) return { bg: g.col, bg2: g.col2, ink: g.id === 'frost' || g.id === 'lemon' || g.id === 'gold' ? '#2a2140' : '#ffffff', glow: g.col, name: g.col };
    return { bg: r.bg, bg2: r.bg2, ink: r.ink, glow: r.glow, name: r.glow };
}

/** fireworks (/fw) wait this long between launches, by level (none below Sparkler) */
export const FW_GAP_MS: Record<SupLevel, number> = { 0: Infinity, 1: 60_000, 2: 30_000, 3: 15_000, 4: 10_000 };
/** how many bursts one launch makes, by level */
export const FW_BURSTS: Record<SupLevel, number> = { 0: 0, 1: 1, 2: 1, 3: 3, 4: 5 };
/** a join message is said at most this often per account (reconnects don't repeat it) */
export const JOIN_MSG_GAP_MS = 10 * 60_000;
/** the level a join message needs, and the one that adds fireworks where you appear */
export const JOIN_MSG_LEVEL: SupLevel = 2, JOIN_FW_LEVEL: SupLevel = 3;

// ---------- the perks, as the Supporters screen lists them (each one is real: keep it that way) ----------
export interface Perk { icon: PerkIcon; text: string }
export type PerkIcon = 'tag' | 'chat' | 'firework' | 'wall' | 'shout' | 'glow' | 'arrive' | 'palette' | 'stack' | 'crown' | 'gift' | 'heart' | 'calendar';

/** what each rank adds on top of the one below it */
export const PERKS: Record<SupRank | 'star', readonly Perk[]> = {
    sparkler: [
        { icon: 'tag', text: 'A Sparkler badge on your name tag, seen by everyone in town' },
        { icon: 'chat', text: 'Your rank next to your name in chat' },
        { icon: 'firework', text: 'Launch fireworks wherever you stand with /fw (every minute)' },
        { icon: 'wall', text: 'Your name on the Wall of Thanks, for good' },
        { icon: 'shout', text: 'A shout-out to the whole town the moment you join the ranks' },
    ],
    lantern: [
        { icon: 'glow', text: 'A glowing Lantern badge' },
        { icon: 'palette', text: 'Pick your glow from 8 colours: badge, chat name and fireworks' },
        { icon: 'arrive', text: 'A join message that tells the town you\'ve arrived' },
        { icon: 'firework', text: 'Fireworks twice as often (every 30 seconds), in your colour' },
        { icon: 'chat', text: 'Your name in chat shines in your glow colour' },
    ],
    beacon: [
        { icon: 'crown', text: 'The Beacon badge, with a bright outline' },
        { icon: 'firework', text: 'Triple-burst fireworks, every 15 seconds' },
        { icon: 'arrive', text: 'A grand arrival: fireworks burst where you appear' },
        { icon: 'palette', text: '4 more glows: Aurora, Sunset, Frost and Ember' },
        { icon: 'wall', text: 'A place in the top row of the Wall of Thanks' },
    ],
    star: [
        { icon: 'stack', text: 'Every Beacon perk while you\'re a Festival Star' },
        { icon: 'crown', text: 'A gold STAR badge that outshines every other' },
        { icon: 'firework', text: 'Five-burst golden finales, every 10 seconds' },
        { icon: 'palette', text: 'The Gold Leaf glow, only for Festival Stars' },
        { icon: 'calendar', text: 'Every month also counts toward your permanent rank' },
    ],
};

// ---------- the New Server Fund ----------
/** what the town is saving for, and the goal (an admin can change the goal; this is where it starts) */
export const FUND_TITLE = 'New Server Fund';
export const FUND_GOAL_CENTS = 10_000;
export const FUND_WHY = 'Wobble Town runs on a small free server. We\'re saving up for a real one with room for more of us at once. Every bit you give goes into the fund.';
/** the shares of the goal that set off fireworks for everyone */
export const FUND_MILESTONES: readonly number[] = [0.25, 0.5, 0.75, 1];
/** the highest milestone a total has reached (0 = none) */
export function milestoneOf(raised: number, goal: number): number {
    let m = 0;
    for (const x of FUND_MILESTONES) if (goal > 0 && raised >= goal * x) m = x;
    return m;
}

export interface FundView {
    raised: number;
    goal: number;
    /** different people (and anonymous gifts) who gave since the fund started */
    backers: number;
}

/** the Ko-fi page (blank until it's connected: the screen then says it's coming soon) */
export const KOFI_URL = '';

/** what I see of my own support (accounts only) */
export interface SupMe {
    /** everything I've given, in cents (monthly payments too) */
    cents: number;
    /** Festival Star is paid up until this time (0 = never was) */
    star: number;
    /** what I've given to other people as gifts, and how many gifts */
    gifted: number; gifts: number;
    /** my glow (GLOWS id, '' = the rank's own) and whether I want a join message */
    glow: string; join: boolean;
    /** when I first gave (0 = never) */
    since: number;
}

/** one name on the Wall of Thanks */
export interface WallEntry { u: string; r: SupRank | null; s?: 1; g?: string; gifts?: number }

/** the Supporters screen (anyone can read it; `me` is only there with a token) */
export interface SupportView {
    fund: FundView;
    /** every supporter, highest rank first, then who gave first */
    wall: WallEntry[];
    /** the people who gave the most gifts */
    gifters: { u: string; gifts: number }[];
    me: SupMe | null;
}

/** a public moment the whole town sees (S2C 'supev') */
export interface SupEvent {
    /** 'rank': someone joined the ranks or moved up; 'star': became a Festival Star (or renewed); 'gift': someone was
     *  gifted support; 'fund': a gift to the fund with nobody to rank up */
    k: 'rank' | 'star' | 'gift' | 'fund';
    /** who it's for ('' for a fund-only gift) */
    name: string;
    sup?: SupTag;
    /** a gift's giver ('' = a kind stranger) */
    from?: string;
}

/** a thank-you just for me, when my support was recorded */
export interface SupThanks {
    k: 'rank' | 'star' | 'gift';
    /** my tag now, and what it was before */
    sup: SupTag | null; was: SupTag | null;
    /** who gifted it ('' = a kind stranger; missing = I gave it myself) */
    from?: string;
    fund: FundView;
}

/** what an admin sees in the Supporters tab */
export interface AdminSupport {
    fund: FundView;
    /** the newest records first */
    log: { id: number; u: string; from: string; cents: number; kind: 'once' | 'month'; months: number; anon: boolean; src: string; note: string; at: number }[];
    supporters: number;
}

/** "$5", "$4.50" */
export function fmtCents(c: number): string {
    const d = Math.round(c) / 100;
    return '$' + (Number.isInteger(d) ? d.toString() : d.toFixed(2));
}

/** a tag from what's kept for an account (the server and the screen both use this) */
export function tagFor(cents: number, star: number, glow: string, now: number): SupTag | null {
    const r = rankFor(cents), s = star > now;
    if (!r && !s) return null;
    const t: SupTag = {};
    if (r) t.r = r;
    if (s) t.s = 1;
    const g = glowById(glow);
    if (g && levelOf(t) >= g.min) t.g = g.id;
    return t;
}

export const sameTag = (a: SupTag | null | undefined, b: SupTag | null | undefined): boolean =>
    (a?.r ?? '') === (b?.r ?? '') && !!a?.s === !!b?.s && (a?.g ?? '') === (b?.g ?? '');

export function isSupTag(v: unknown): v is SupTag {
    if (!v || typeof v !== 'object') return false;
    const t = v as Record<string, unknown>;
    return (t.r === undefined || (SUP_RANKS as readonly unknown[]).includes(t.r)) && (t.s === undefined || t.s === 1) && (t.g === undefined || typeof t.g === 'string');
}
