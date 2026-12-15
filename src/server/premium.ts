// Timed events and Wobble Gum's premium eggs, on D1.
//
// Events (shared/events.ts): an event without a fixed start begins the first time anyone asks after it ships. That
// moment goes in `events`, so every isolate agrees on it, and it never moves after.
//
// A premium egg is bought and rolled here, in one transaction: the Wobux come out only if every pet went in, and the
// pets go in only if there were enough Wobux. The game's own save is written by the browser, so each pet waits in
// `gum_hatch` until the game says it has saved it (`gumgot`): a page closed mid-hatch hands its pets over next visit.

import { EVENTS, eventById, eventLive, eventWindow, type EventView } from '../shared/events';
import { GUM_SAVE_KEY, premiumEgg, premiumLocked, readGumProgress, rollPremium, rollVariantOf, type PremiumHatch } from '../shared/premium';

export const PREMIUM_SCHEMA = [
    `CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, start INTEGER NOT NULL) WITHOUT ROWID`,
    // got: the game has the pet in its save (0 while it waits); nonce: the purchase it came in
    `CREATE TABLE IF NOT EXISTS gum_hatch (id INTEGER PRIMARY KEY AUTOINCREMENT, lu TEXT NOT NULL, egg TEXT NOT NULL, k TEXT NOT NULL,
        s INTEGER NOT NULL, at INTEGER NOT NULL, nonce TEXT NOT NULL, got INTEGER NOT NULL DEFAULT 0)`,
    `CREATE INDEX IF NOT EXISTS gum_hatch_wait ON gum_hatch (lu, got)`,
];

/** every event's window (starting the ones that haven't yet) */
export async function eventViews(db: D1Database, now = Date.now()): Promise<EventView[]> {
    const loose = EVENTS.filter((e) => e.start === undefined);
    if (loose.length) {
        await db.batch(loose.map((e) => db.prepare('INSERT OR IGNORE INTO events (id, start) VALUES (?, ?)').bind(e.id, now)));
        const { results } = await db.prepare(`SELECT id, start FROM events WHERE id IN (${loose.map(() => '?').join(',')})`).bind(...loose.map((e) => e.id)).all<{ id: string; start: number }>();
        const at = new Map(results.map((r) => [r.id, r.start]));
        return EVENTS.map((e) => eventWindow(e, e.start ?? at.get(e.id) ?? now));
    }
    return EVENTS.map((e) => eventWindow(e, e.start!));
}

const nonceOf = (): string => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');

/** the hatches waiting for the game to save them */
export async function waitingHatches(db: D1Database, lu: string): Promise<PremiumHatch[]> {
    const { results } = await db.prepare('SELECT id, egg, k, s FROM gum_hatch WHERE lu = ? AND got = 0 ORDER BY id LIMIT 100').bind(lu).all<PremiumHatch>();
    return results.map((r) => ({ id: r.id, egg: r.egg, k: r.k, s: (r.s >= 0 && r.s <= 3 ? r.s : 0) as PremiumHatch['s'] }));
}

/** the game has saved these hatches */
export async function hatchesGot(db: D1Database, lu: string, idsIn: unknown): Promise<void> {
    if (!Array.isArray(idsIn)) return;
    const ids = idsIn.filter((n): n is number => Number.isSafeInteger(n) && n > 0).slice(0, 100);
    if (!ids.length) return;
    await db.prepare(`UPDATE gum_hatch SET got = 1 WHERE lu = ? AND id IN (${ids.map(() => '?').join(',')})`).bind(lu, ...ids).run();
}

/**
 * buy `nIn` of premium egg `eggIn`: the pets it hatched, and the Wobux left. `save` is the account's saved progress
 * (the egg's lock is checked against it). `rand` is for the tests.
 */
export async function buyPremium(db: D1Database, lu: string, eggIn: unknown, nIn: unknown, save: Record<string, string>, now = Date.now(), rand: () => number = Math.random):
    Promise<{ e: string } | { pets: PremiumHatch[]; wobux: number }> {
    const egg = premiumEgg(eggIn), ev = egg && eventById(egg.event);
    if (!egg || !ev) return { e: 'That egg isn\'t for sale' };
    const n = typeof nIn === 'number' ? nIn : NaN;
    if (!egg.counts.includes(n)) return { e: 'That egg isn\'t sold in that many' };
    const win = (await eventViews(db, now)).find((v) => v.id === ev.id);
    if (!eventLive(win, now)) return { e: win && now < win.start ? `${egg.name} isn't out yet` : `${egg.name} has gone` };
    const lock = premiumLocked(egg, readGumProgress(save[GUM_SAVE_KEY]));
    if (lock) return { e: lock };

    const cost = egg.price * n, nonce = nonceOf();
    const rolls = Array.from({ length: n }, () => { const p = rollPremium(egg, rand()); return { k: p.id, s: rollVariantOf(rand()) }; });
    // Both statements test the same thing: enough Wobux. The pets go in first; the Wobux come out only if all n of them did.
    const rs = await db.batch([
        db.prepare(`INSERT INTO gum_hatch (lu, egg, k, s, at, nonce) SELECT ?1, ?2, v.k, v.s, ?3, ?4 FROM (${rolls.map((_, i) => `SELECT ?${6 + i * 2} AS k, ?${7 + i * 2} AS s`).join(' UNION ALL ')}) v
            WHERE (SELECT wobux FROM wallet WHERE lu = ?1) >= ?5`).bind(lu, egg.id, now, nonce, cost, ...rolls.flatMap((r) => [r.k, r.s])),
        db.prepare(`UPDATE wallet SET wobux = wobux - ?2 WHERE lu = ?1 AND wobux >= ?2
            AND (SELECT COUNT(*) FROM gum_hatch WHERE lu = ?1 AND nonce = ?3) = ?4`).bind(lu, cost, nonce, n),
    ]);
    const added = rs[0]!.meta.changes, paid = rs[1]!.meta.changes;
    if (!added || !paid) {
        // never give pets away: anything that went in without being paid for comes out again
        if (added) await db.prepare('DELETE FROM gum_hatch WHERE lu = ? AND nonce = ?').bind(lu, nonce).run();
        return { e: 'Not enough Wobux' };
    }
    const { results } = await db.prepare('SELECT id, egg, k, s FROM gum_hatch WHERE lu = ? AND nonce = ? ORDER BY id').bind(lu, nonce).all<PremiumHatch>();
    const w = await db.prepare('SELECT wobux FROM wallet WHERE lu = ?').bind(lu).first<{ wobux: number }>();
    return { pets: results, wobux: w?.wobux ?? 0 };
}
