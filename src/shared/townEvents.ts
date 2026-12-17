// Town events and Wobux rain: what admins put on for everyone.
//
// A town event is a title, a few lines about it and a window of time (an admin writes them in the panel's Events tab).
// Until it ends, the hologram over the Community Center takes turns between the New Server Fund and each event, with
// a countdown to its start (if it hasn't begun) or its end. These are not the game events in events.ts (those are
// fixed in code and sell things); these are the admins' own announcements.
//
// Wobux rain: an admin picks how many Wobux and for how long; the World drops coins around the players in town over
// that time, each worth a share, and whoever walks into one first keeps it (the server checks they're close). The
// coins add up to exactly the total, so the rain never pays out more than the admin chose.

/** an admin's event, as everyone sees it */
export interface TownEvent {
    id: number;
    title: string;
    desc: string;
    /** when it begins and ends (ms since 1970) */
    start: number;
    end: number;
}

export const EVENT_TITLE_MAX = 60;
export const EVENT_DESC_MAX = 240;
/** the most events waiting or on at once */
export const MAX_TOWN_EVENTS = 8;
/** how far ahead an event may end */
export const EVENT_MAX_AHEAD = 120 * 86_400_000;

/** the events still to come or on now, soonest end first */
export const eventsShown = (list: readonly TownEvent[], now: number): TownEvent[] =>
    list.filter((e) => e.end > now).sort((a, b) => a.end - b.end || a.id - b.id);

/** "2 days, 3 hours, 1 minute" (never under a minute; the seconds are left off) */
export function countdownText(ms: number): string {
    const m = Math.max(1, Math.ceil(ms / 60_000)), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
    const part = (n: number, w: string): string => `${n} ${w}${n === 1 ? '' : 's'}`;
    const out: string[] = [];
    if (d) out.push(part(d, 'day'));
    if (h) out.push(part(h, 'hour'));
    if (mm || !out.length) out.push(part(mm, 'minute'));
    return out.join(', ');
}

/** what an event's countdown says now: "Starts in …" before it begins, "Ends in …" while it's on, '' once it's over */
export function eventClock(e: TownEvent, now: number): string {
    if (now < e.start) return `Starts in ${countdownText(e.start - now)}`;
    if (now < e.end) return `Ends in ${countdownText(e.end - now)}`;
    return '';
}

/** a clean event from an admin's message (null: something's missing or out of range, with why in `e`) */
export function cleanEvent(m: { title?: unknown; desc?: unknown; start?: unknown; end?: unknown }, now: number): { ev: Omit<TownEvent, 'id'> } | { e: string } {
    const title = typeof m.title === 'string' ? m.title.replace(/\s+/g, ' ').trim().slice(0, EVENT_TITLE_MAX) : '';
    const desc = typeof m.desc === 'string' ? m.desc.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, EVENT_DESC_MAX) : '';
    const end = Math.round(Number(m.end));
    const start = m.start === undefined || m.start === null || m.start === 0 ? now : Math.round(Number(m.start));
    if (!title) return { e: 'Give the event a title' };
    if (!Number.isFinite(end) || end <= now) return { e: 'Pick when it ends, after now' };
    if (end > now + EVENT_MAX_AHEAD) return { e: 'An event can end at most 120 days from now' };
    if (!Number.isFinite(start) || start >= end) return { e: 'It has to start before it ends' };
    return { ev: { title, desc, start: Math.max(0, start), end } };
}

// ---------- Wobux rain ----------

/** a rain going on: its id, when it stops dropping coins (ms), and what it drops in all */
export interface RainView { id: string; end: number; total: number }

/** a coin on its way down (or lying on the ground): where it lands (the client finds the ground under x, z, starting
 *  from y, a player's height nearby), what it's worth, and when it was dropped (server ms) */
export interface RainCoin { id: number; x: number; y: number; z: number; v: number; at: number }

export const RAIN_MIN_TOTAL = 10;
export const RAIN_MAX_TOTAL = 100_000;
export const RAIN_MIN_SECS = 15;
export const RAIN_MAX_SECS = 15 * 60;
/** how long a coin takes to fall, and lies on the ground after that before it fades */
export const COIN_FALL_MS = 2500;
export const COIN_LIE_MS = 40_000;   // long enough to run across town for one
/** how close (m, across the ground) you must be to pick a coin up: the server allows a little more (it sees you late) */
export const COIN_REACH = 2.2;
export const COIN_SERVER_REACH = 7;
/** the share of a rain's coins dropped around the players in town; the rest land all over town (shared/jobs.ts townSpot) */
export const RAIN_NEAR_SHARE = 0.3;
/** the most Wobux "pay everyone online" can give each */
export const PAY_ALL_MAX = 10_000;

/** how the total splits into coins: about two a second at most, never more coins than Wobux, never over 1500 coins.
 *  The values add up to exactly `total` (the first ones get the leftover Wobux). */
export function rainCoins(total: number, secs: number): number[] {
    const t = Math.max(1, Math.floor(total)), n = Math.max(1, Math.min(t, Math.floor(secs * 2), 1500));
    const each = Math.floor(t / n), extra = t - each * n;
    return Array.from({ length: n }, (_, i) => each + (i < extra ? 1 : 0));
}
