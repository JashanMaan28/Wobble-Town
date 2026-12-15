// Timed events (shared/events.ts) as the server sees them: when each began and ends. The town's banners, the cards
// in Game Select and the games' shops read this; app.ts binds it to the server and it asks again now and then.

import { createStore } from 'zustand/vanilla';
import { EVENTS, eventLive, type EventView, type GameEvent } from '../../shared/events';
import type { GameId } from '../../shared/games';
import type { ApiResult } from '../../shared/api';

export interface EventState {
    list: EventView[];
    /** the server's clock minus this one's (ms), so a wrong clock here can't open or shut an event */
    skew: number;
    ready: boolean;
}

export const eventStore = createStore<EventState>(() => ({ list: [], skew: 0, ready: false }));

/** now, by the server's clock */
export const serverNow = (): number => Date.now() + eventStore.getState().skew;

/** the event on for a game right now, if any */
export function liveEvent(game: GameId, s: EventState = eventStore.getState(), now = Date.now() + s.skew): { ev: GameEvent; v: EventView } | null {
    for (const v of s.list) {
        const ev = EVENTS.find((e) => e.id === v.id);
        if (ev && ev.game === game && eventLive(v, now)) return { ev, v };
    }
    return null;
}
/** an event's window by id (null until the server has said) */
export const eventView = (id: string, s: EventState = eventStore.getState()): EventView | null => s.list.find((v) => v.id === id) ?? null;

type Ask = () => Promise<ApiResult<{ list: EventView[]; now: number }>>;
let ask: Ask | null = null;
let timer: ReturnType<typeof setInterval> | null = null;

/** ask the server for the events' windows */
export async function reloadEvents(): Promise<void> {
    if (!ask) return;
    try {
        const r = await ask();
        if (r.ok) eventStore.setState({ list: r.list, skew: r.now - Date.now(), ready: true });
    } catch { /* offline: keep what we had */ }
}

/** app.ts: how to ask the server, then ask now and every ten minutes (an event can start or end while you play) */
export function bindEvents(a: Ask): void {
    ask = a;
    void reloadEvents();
    if (timer === null && typeof setInterval !== 'undefined') timer = setInterval(() => void reloadEvents(), 10 * 60_000);
}
