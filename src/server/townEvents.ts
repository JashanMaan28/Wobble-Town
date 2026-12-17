// The admins' town events on D1 (shared/townEvents.ts says what they are), and the Wobux the admins hand out: paying
// everyone online, and the coins of a Wobux rain (the World runs the rain itself, in memory: world.ts).

import { MAX_TOWN_EVENTS, cleanEvent, eventsShown, type TownEvent } from '../shared/townEvents';

export const TOWN_EVENTS_SCHEMA = [
    `CREATE TABLE IF NOT EXISTS town_event (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, descr TEXT NOT NULL, start_at INTEGER NOT NULL, end_at INTEGER NOT NULL)`,
];

interface Row { id: number; title: string; descr: string; start_at: number; end_at: number }
const view = (r: Row): TownEvent => ({ id: r.id, title: r.title, desc: r.descr, start: r.start_at, end: r.end_at });

/** the events still to come or on now (ones over a day ago are cleared on the way) */
export async function townEventsOf(db: D1Database, now = Date.now()): Promise<TownEvent[]> {
    await db.prepare('DELETE FROM town_event WHERE end_at < ?').bind(now - 86_400_000).run();
    const { results } = await db.prepare('SELECT id, title, descr, start_at, end_at FROM town_event ORDER BY end_at, id').all<Row>();
    return eventsShown(results.map(view), now);
}

/** an admin adds an event, or changes one (id): a note for the admin, and the list afterwards */
export async function saveTownEvent(db: D1Database, m: Record<string, unknown>, now = Date.now()): Promise<{ note: string; list: TownEvent[] }> {
    const c = cleanEvent(m, now);
    if ('e' in c) return { note: c.e, list: await townEventsOf(db, now) };
    const id = Math.trunc(Number(m.id)) || 0;
    if (id > 0) {
        const r = await db.prepare('UPDATE town_event SET title = ?2, descr = ?3, start_at = ?4, end_at = ?5 WHERE id = ?1').bind(id, c.ev.title, c.ev.desc, c.ev.start, c.ev.end).run();
        return { note: r.meta.changes ? `Saved “${c.ev.title}”` : 'That event is gone', list: await townEventsOf(db, now) };
    }
    if ((await townEventsOf(db, now)).length >= MAX_TOWN_EVENTS) return { note: `At most ${MAX_TOWN_EVENTS} events at once · delete one first`, list: await townEventsOf(db, now) };
    await db.prepare('INSERT INTO town_event (title, descr, start_at, end_at) VALUES (?, ?, ?, ?)').bind(c.ev.title, c.ev.desc, c.ev.start, c.ev.end).run();
    return { note: `Added “${c.ev.title}”`, list: await townEventsOf(db, now) };
}

export async function deleteTownEvent(db: D1Database, id: number, now = Date.now()): Promise<{ note: string; list: TownEvent[] }> {
    const r = await db.prepare('DELETE FROM town_event WHERE id = ?').bind(Math.trunc(id) || 0).run();
    return { note: r.meta.changes ? 'Event deleted' : 'That event is gone', list: await townEventsOf(db, now) };
}

/** add Wobux to accounts (lower-case usernames), each in one statement: their balances afterwards */
export async function payWobux(db: D1Database, gifts: readonly { lu: string; n: number }[]): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    const list = gifts.filter((g) => g.lu && g.n > 0);
    if (!list.length) return out;
    const rs = await db.batch(list.map((g) => db.prepare(`INSERT INTO wallet (lu, wobux) VALUES (?1, MIN(1000000000, ?2))
        ON CONFLICT (lu) DO UPDATE SET wobux = MIN(1000000000, wallet.wobux + excluded.wobux) RETURNING wobux`).bind(g.lu, Math.floor(g.n))));
    list.forEach((g, i) => { const w = (rs[i]!.results[0] as { wobux?: number } | undefined)?.wobux; if (typeof w === 'number') out.set(g.lu, w); });
    return out;
}
