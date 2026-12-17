// Supporter ranks and the New Server Fund: what each rank costs, what it gives, and how the town shows it. Shared by
// the server (src/server/support.ts keeps who gave what; the World puts the tags on players) and the client (the
// name tags, chat, the Supporters screen and the fund's banner in town).
//
// Ranks are worked out from the total an account has ever given (one-time gifts and monthly payments alike), so
// everything given counts toward the next rank and a rank is never lost. MVP+ is the monthly one: while it's
// paid up it gives everything MVP does and more on top, and each month also adds to the permanent total.
//
// Nothing a supporter gets is ever casino Gold Chips or luck. Chips are only earned (jobs, the free pass track) and
// Wobux can never become chips (shared/casino/bank.ts), so Wobux from the supporter pass track, the double daily
// reward or the lounge present can't be bet. Every other perk is something you show or somewhere you can go (a game
// locked to a rank, the Wobble Premium lounge), never something that helps you win.
//
// Payment is cash, in person (at school): a player makes a support ticket for a rank and picks one of the times an
// admin said they're free. When the admin has the cash they mark the ticket paid, and that records it like any other
// gift (recordSupport() in server/support.ts, with `ticket:<id>` as its `ref`). There is no online payment.

import { GAMES, GAME_IDS, isLive, type GameId } from './games';

/** the permanent ranks, lowest first */
export type SupRank = 'sparkler' | 'lantern' | 'beacon';
export const SUP_RANKS: readonly SupRank[] = ['sparkler', 'lantern', 'beacon'];

/** how strong a supporter's perks are: 0 none, 1 VIP, 2 VIP+, 3 MVP, 4 MVP+ */
export type SupLevel = 0 | 1 | 2 | 3 | 4;

/** what a player shows (on PublicPlayer as `sup`): their rank, MVP+, and the glow they picked */
export interface SupTag {
    r?: SupRank;
    /** MVP+ is paid up */
    s?: 1;
    /** a glow colour from GLOWS ('' or missing = the rank's own) */
    g?: string;
}

export interface RankDef {
    id: SupRank | 'star';
    name: string;
    /** what it costs in US cents: a total given for the permanent ranks, a month for MVP+ */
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
    sparkler: { id: 'sparkler', name: 'VIP', cents: 300, level: 1, tag: 'VIP', bg: '#ff9a3c', bg2: '#ff6b5a', ink: '#ffffff', glow: '#ffb35c', blurb: 'Your first step into the ranks' },
    lantern: { id: 'lantern', name: 'VIP+', cents: 500, level: 2, tag: 'VIP+', bg: '#38c6ff', bg2: '#5b7bff', ink: '#ffffff', glow: '#7fdcff', blurb: 'Shine in a colour of your own' },
    beacon: { id: 'beacon', name: 'MVP', cents: 1000, level: 3, tag: 'MVP', bg: '#c45bff', bg2: '#ff4fa8', ink: '#ffffff', glow: '#e08bff', blurb: 'The top rank, yours for good' },
    star: { id: 'star', name: 'MVP+', cents: 500, level: 4, tag: 'MVP+', bg: '#ffe066', bg2: '#ffae00', ink: '#4a2a00', glow: '#ffd23f', blurb: 'Every MVP perk, plus the gold' },
};

/** "a VIP", "an MVP", "a supporter": the name with the word in front that goes with it (letters said one by one,
 *  like MVP, sound like "em") */
export function aRank(name: string): string {
    const spelled = /^[A-Z+]+$/.test(name);
    const an = spelled ? /^[AEFHILMNORSX]/.test(name) : /^[aeiou]/i.test(name);
    return `${an ? 'an' : 'a'} ${name}`;
}

/** how long one MVP+ payment lasts */
export const STAR_DAYS = 30;
export const STAR_MS = STAR_DAYS * 24 * 3600 * 1000;

/** the permanent rank a total (in cents) reaches, or null */
export function rankFor(cents: number): SupRank | null {
    if (cents >= RANK_DEFS.beacon.cents) return 'beacon';
    if (cents >= RANK_DEFS.lantern.cents) return 'lantern';
    if (cents >= RANK_DEFS.sparkler.cents) return 'sparkler';
    return null;
}

/** the next permanent rank after a total, and how many cents are still to go (null at MVP) */
export function nextRank(cents: number): { r: SupRank; left: number } | null {
    for (const r of SUP_RANKS) if (cents < RANK_DEFS[r].cents) return { r, left: RANK_DEFS[r].cents - cents };
    return null;
}

export function levelOf(t: SupTag | null | undefined): SupLevel {
    if (!t) return 0;
    if (t.s) return 4;
    return t.r ? RANK_DEFS[t.r].level : 0;
}

/** the rank a tag shows: MVP+ over the permanent one */
export function shownRank(t: SupTag | null | undefined): RankDef | null {
    if (!t) return null;
    if (t.s) return RANK_DEFS.star;
    return t.r ? RANK_DEFS[t.r] : null;
}

/** a glow a supporter can pick for their tag, their fireworks and their name in chat */
export interface GlowDef { id: string; name: string; col: string; col2: string; min: SupLevel }

/** VIP+ picks from the first eight; MVP adds four more; MVP+ adds Gold Leaf */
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

/** fireworks (/fw) wait this long between launches, by level (none below VIP) */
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
        { icon: 'tag', text: 'A VIP badge on your name tag, seen by everyone in town' },
        { icon: 'chat', text: 'Your rank next to your name in chat' },
        { icon: 'firework', text: 'Launch fireworks wherever you stand with /fw (every minute)' },
        { icon: 'wall', text: 'Your name on the Wall of Thanks, for good' },
        { icon: 'shout', text: 'A shout-out to the whole town the moment you join the ranks' },
        { icon: 'crown', text: 'The Wobble Pass supporter track: 50 levels of bigger Wobux rewards and 10 exclusive avatar items' },
        { icon: 'calendar', text: 'Double daily login rewards, every day' },
        { icon: 'stack', text: '+25% Wobble Pass XP from everything you do' },
    ],
    lantern: [
        { icon: 'glow', text: 'A glowing VIP+ badge' },
        { icon: 'palette', text: 'Pick your glow from 8 colours: badge, chat name and fireworks' },
        { icon: 'arrive', text: 'A join message that tells the town you\'ve arrived' },
        { icon: 'firework', text: 'Fireworks twice as often (every 30 seconds), in your colour' },
        { icon: 'chat', text: 'Your name in chat shines in your glow colour' },
    ],
    beacon: [
        { icon: 'crown', text: 'The MVP badge, with a bright outline' },
        { icon: 'firework', text: 'Triple-burst fireworks, every 15 seconds' },
        { icon: 'arrive', text: 'A grand arrival: fireworks burst where you appear' },
        { icon: 'palette', text: '4 more glows: Aurora, Sunset, Frost and Ember' },
        { icon: 'wall', text: 'A place in the top row of the Wall of Thanks' },
    ],
    star: [
        { icon: 'stack', text: 'Every MVP perk while you\'re MVP+' },
        { icon: 'crown', text: 'A gold MVP+ badge with a star, outshining every other' },
        { icon: 'firework', text: 'Five-burst golden finales, every 10 seconds' },
        { icon: 'palette', text: 'The Gold Leaf glow, only for MVP+ members' },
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

// ---------- support tickets: paid in cash, in person ----------
/** what a ticket is for: a permanent rank, or months of MVP+ */
export type TicketTier = SupRank | 'star';
export const TICKET_TIERS: readonly TicketTier[] = ['sparkler', 'lantern', 'beacon', 'star'];
export type TicketStatus = 'open' | 'done' | 'cancelled';
/** tickets one account may have waiting at once */
export const MAX_OPEN_TICKETS = 3;
/** the most months of MVP+ one ticket may be for */
export const MAX_TICKET_MONTHS = 3;
export const MAX_TICKET_NOTE = 200;
/** the smallest a ticket can be (a top-up to the next rank costs the difference, but never less than this) */
export const MIN_TICKET_CENTS = 100;

/**
 * What a ticket asks for, in cents. A permanent rank costs what's still to go from the total the person it's for has
 * given already (so a VIP moving up to VIP+ brings $2, not $5); MVP+ is its price per month.
 * Null when they already have that rank.
 */
export function ticketCents(tier: TicketTier, months: number, total: number): number | null {
    if (tier === 'star') return RANK_DEFS.star.cents * Math.max(1, Math.min(MAX_TICKET_MONTHS, Math.trunc(months) || 1));
    const left = RANK_DEFS[tier].cents - Math.max(0, total);
    return left > 0 ? Math.max(MIN_TICKET_CENTS, left) : null;
}

/** a time an admin is free to take cash: a day, a time range and a place (all as they typed them, in school time) */
export interface MeetSlot {
    id: number;
    /** YYYY-MM-DD */
    day: string;
    /** HH:MM, 24-hour */
    from: string; to: string;
    place: string;
    note: string;
    /** when it ends (ms): past this, nobody can pick it */
    end: number;
}

const two = (n: number) => String(n).padStart(2, '0');
/** "12:10" → "12:10 pm" */
export function clock12(hm: string): string {
    const [h = 0, m = 0] = hm.split(':').map(Number);
    return `${((h + 11) % 12) + 1}:${two(m)} ${h < 12 ? 'am' : 'pm'}`;
}
/** "2026-12-18" → "Fri, Dec 18" */
export function dayLabel(day: string): string {
    const d = new Date(`${day}T12:00:00`);
    return Number.isNaN(d.getTime()) ? day : d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}
/** "Fri, Dec 18 · 12:10 pm to 12:40 pm" */
export const slotWhen = (s: MeetSlot): string => `${dayLabel(s.day)} · ${clock12(s.from)} to ${clock12(s.to)}`;

export const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
export const isClock = (v: unknown): v is string => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

/** a ticket as its maker sees it */
export interface TicketView {
    id: number;
    tier: TicketTier;
    /** months of MVP+ (0 for a permanent rank) */
    months: number;
    /** the cash to bring */
    cents: number;
    /** who it's for ('' = me) and whether I'm shown as a kind stranger */
    for: string; anon: boolean;
    /** the time I picked (null: none, or the admin took that time away: pick another) */
    slot: MeetSlot | null;
    note: string;
    status: TicketStatus;
    at: number;
    /** when it was paid or cancelled */
    closed: number;
    /** why it was cancelled */
    why: string;
}

/** a ticket in the admin panel: who made it, too */
export interface AdminTicket extends TicketView { u: string }

/** what I see of my own support (accounts only) */
export interface SupMe {
    /** everything I've given, in cents (monthly payments too) */
    cents: number;
    /** MVP+ is paid up until this time (0 = never was) */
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
    /** the times to meet that are still to come */
    slots: MeetSlot[];
    /** my tickets, newest first (with a token) */
    tickets: TicketView[];
}

/** a public moment the whole town sees (S2C 'supev') */
export interface SupEvent {
    /** 'rank': someone joined the ranks or moved up; 'star': became MVP+ (or renewed); 'gift': someone was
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
    /** every ticket still waiting, then the latest closed ones */
    tickets: AdminTicket[];
    /** the times I said I'm free, still to come */
    slots: MeetSlot[];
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

// ---------- games locked to a rank ----------
/** the rank a game needs (missing = open to everyone): the admin sets these in the panel's Supporters tab */
export type GameLocks = Partial<Record<GameId, SupLevel>>;
/** what's locked until an admin says otherwise: nothing (every game is open to everyone to start with) */
export const DEFAULT_LOCKS: GameLocks = {};
/** the rank each level stands for, to say what a game needs */
export const LEVEL_NAMES: Record<SupLevel, string> = { 0: 'Everyone', 1: 'VIP', 2: 'VIP+', 3: 'MVP', 4: 'MVP+' };
/** the rank card a level stands for (for its pill) */
export const rankOfLevel = (lv: SupLevel): SupRank | 'star' => (lv >= 4 ? 'star' : lv === 3 ? 'beacon' : lv === 2 ? 'lantern' : 'sparkler');
/** the games a rank can be asked for: every live one */
export const LOCKABLE: readonly GameId[] = GAME_IDS.filter(isLive);

/** the level a game needs (0 = everyone) */
export function needFor(locks: GameLocks | null | undefined, g: GameId): SupLevel {
    const lv = locks?.[g] ?? 0;
    return lv >= 1 && lv <= 4 ? lv : 0;
}

/** "Wobble Wilds is for VIP and up" */
export function lockedText(g: GameId, need: SupLevel): string {
    return `${GAMES[g].name} is for ${LEVEL_NAMES[need]}${need < 4 ? ' and up' : ''}`;
}

/** a clean set of locks from anything (a stored row set, an admin's message) */
export function cleanLocks(v: unknown): GameLocks {
    const out: GameLocks = {};
    if (!v || typeof v !== 'object') return out;
    for (const g of LOCKABLE) {
        const lv = Math.trunc(Number((v as Record<string, unknown>)[g]));
        if (lv >= 1 && lv <= 4) out[g] = lv as SupLevel;
    }
    return out;
}

// ---------- Wobble Premium: the supporters' sky lounge, and its daily present ----------
/** the level the lounge and its present need: every supporter rank */
export const PREMIUM_LEVEL: SupLevel = 1;
/** where my daily present stands: ready to open, my streak of days in a row, how many I've opened, and ms until the next */
export interface PresentView { ready: boolean; streak: number; total: number; next: number }
/** what a present held: an avatar item (a shop id) I didn't have, or nothing when I own every one it could be */
export interface PresentGot { item: string | null }
