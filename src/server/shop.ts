// The avatar shop on D1: which shop items each account owns, and buying one with Wobux.
//
// A purchase is one transaction: the item goes in only if the Wobux come out, and the Wobux come out only if the
// item wasn't owned yet. The World strips unowned items from every look it is sent (see stripUnowned), so a
// player can't wear something by editing their saved avatar.

import { SHOP } from '../shared/shop';

export const SHOP_SCHEMA = [
    `CREATE TABLE IF NOT EXISTS owned (lu TEXT NOT NULL, item TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (lu, item)) WITHOUT ROWID`,
];

/** the shop items an account owns */
export async function ownedOf(db: D1Database, lu: string): Promise<string[]> {
    const { results } = await db.prepare('SELECT item FROM owned WHERE lu = ?').bind(lu).all<{ item: string }>();
    return results.map((r) => r.item).filter((id) => SHOP.has(id));
}

/** buy shop item `itemIn` for its price in Wobux */
export async function buy(db: D1Database, lu: string, itemIn: unknown): Promise<{ e: string } | { owned: string[] }> {
    const item = typeof itemIn === 'string' ? SHOP.get(itemIn) : undefined;
    // Wobble RNG drops are never sold: they only come from a roll (server/rng.ts grantDrop)
    if (!item || item.drop) return { e: 'That item isn\'t for sale' };
    const now = Date.now();
    // Both statements test the same thing: enough Wobux, and not owned yet. The insert runs first, so the wallet
    // update's "not owned yet" must look past the row it just added: it checks that row's time is this purchase's.
    const rs = await db.batch([
        db.prepare(`INSERT INTO owned (lu, item, at) SELECT ?1, ?2, ?3 WHERE (SELECT wobux FROM wallet WHERE lu = ?1) >= ?4
            AND NOT EXISTS (SELECT 1 FROM owned WHERE lu = ?1 AND item = ?2)`).bind(lu, item.id, now, item.price),
        db.prepare(`UPDATE wallet SET wobux = wobux - ?3 WHERE lu = ?1 AND wobux >= ?3
            AND (SELECT at FROM owned WHERE lu = ?1 AND item = ?2) = ?4`).bind(lu, item.id, item.price, now),
    ]);
    const added = rs[0]!.meta.changes, paid = rs[1]!.meta.changes;
    if (added && !paid) {   // can't happen (both read the same balance in one transaction), but never give it away
        await db.prepare('DELETE FROM owned WHERE lu = ? AND item = ? AND at = ?').bind(lu, item.id, now).run();
        return { e: 'Not enough Wobux' };
    }
    if (!added) {
        const has = await db.prepare('SELECT 1 FROM owned WHERE lu = ? AND item = ?').bind(lu, item.id).first();
        return { e: has ? 'You already own that' : 'Not enough Wobux' };
    }
    return { owned: await ownedOf(db, lu) };
}

/** give an item for nothing (a Wobble RNG drop). true if it was added, false if the account already had it */
export async function grantItem(db: D1Database, lu: string, item: string): Promise<boolean> {
    if (!SHOP.has(item)) return false;
    const r = await db.prepare('INSERT OR IGNORE INTO owned (lu, item, at) VALUES (?, ?, ?)').bind(lu, item, Date.now()).run();
    return r.meta.changes > 0;
}
