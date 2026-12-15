// Timed events for a game: a name, a look, and a window of days. Shared by the server (which decides when an event
// starts and refuses what it sells outside its window) and the client (the banner on the game's spot in town, the
// ribbon on its card in Game Select, and the countdowns).
//
// To add an event: add it here, then point what it sells at its id (premium eggs: shared/premium.ts). An event with no
// `start` begins the first time the server is asked about it once it has shipped (the server keeps that moment in
// D1, so every isolate agrees); give it a `start` to fix the moment instead.

import type { GameId } from './games';

export interface EventTheme {
    /** the banner's background, top to bottom */
    bg: string; bg2: string;
    /** its writing, and the glow round it */
    ink: string; glow: string;
}

export interface GameEvent {
    id: string;
    /** the game it's for: its spot in town gets the banner, its card the ribbon */
    game: GameId;
    name: string;
    /** a line under the name */
    tagline: string;
    /** how long it runs from its start */
    days: number;
    /** a fixed start (ms since 1970, UTC). Without one it starts when it ships (see above). */
    start?: number;
    theme: EventTheme;
}

export const EVENT_DAY = 86_400_000;

export const EVENTS: readonly GameEvent[] = [
    {
        id: 'cyber', game: 'gum', name: 'Cyber Eggs', tagline: 'Two premium eggs, for one week only', days: 7,
        theme: { bg: '#0b1f3a', bg2: '#06281a', ink: '#b2f2bb', glow: '#40c057' },
    },
];

export const eventById = (id: string): GameEvent | undefined => EVENTS.find((e) => e.id === id);

/** an event as the server sees it now: when it began and when it ends (ms) */
export interface EventView { id: string; start: number; end: number }

/** the window of an event that began at `start` */
export const eventWindow = (e: GameEvent, start: number): EventView => ({ id: e.id, start, end: start + e.days * EVENT_DAY });

/** whether an event is on at `now` */
export const eventLive = (v: EventView | null | undefined, now: number): boolean => !!v && now >= v.start && now < v.end;

/** time left as "6d 4h", "3h 12m", "12m" (never less than a minute) */
export function leftText(ms: number): string {
    const m = Math.max(1, Math.ceil(ms / 60_000)), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
    return d ? `${d}d ${h}h` : h ? `${h}h ${mm}m` : `${mm}m`;
}
