// The casino's tables, dealt by the server. Each table game's dealer (a TableHost: client/games/casinokit/host.ts,
// one per game) runs here, inside the World, instead of in a player's browser: chips are real credits, so no
// browser may shuffle, deal, see another player's cards or say what anyone's stack is.
//
//   sitting down   czsit (HTTP) moves all my credits onto the table. My hello here seats me with exactly the credits
//                  the casino row holds for that sitting (never what my browser says), read from D1.
//   playing        my actions go to the host; it publishes a public state to everyone in the room and tells each
//                  player their own cards. Every public state moves my credits by what it did to my stack.
//   keeping        the credits it holds for me are written back to D1 at most every 15 s (keepStack), so a restart
//                  of the World loses at most that; the next page load pays them back.
//   leaving        leaving the room (or czstand, or a dropped connection) pays out what it holds (payOut: once per
//                  sitting, capped by the day's table winnings).
//
// The World calls: msg() for a player's 'tbl' message, left() when someone leaves the room, tick() on a timer while
// any table is open, held()/release() for the accounts API.

import { BlackjackHost } from '../client/games/blackjack/host';
import { PokerHost } from '../client/games/poker/host';
import { RouletteHost } from '../client/games/roulette/host';
import type { HostEnv, Msg, PubBase, TableHost } from '../client/games/casinokit/host';
import { isTableGame, type TableGame } from '../shared/casino/bank';
import type { Json, PlayerId, S2C } from '../shared/protocol';
import { keepStack, payOut, seatedAt } from './casino';

/** how often the dealers' clocks run (ms) */
export const TABLE_TICK_MS = 250;
/** how often a changed stack is written back to D1 (ms): D1's free plan allows 100,000 row writes a day */
const KEEP_MS = 15_000;

/** crypto randomness for the deal */
export const cryptoRng = (): number => crypto.getRandomValues(new Uint32Array(1))[0]! / 4294967296;

/** what the tables need from the World */
export interface TableWorld {
    db: D1Database;
    send(id: PlayerId, m: S2C): void;
    /** everyone who sees table g (players and watchers), or null when there's no room for it */
    peersOf(g: TableGame): PlayerId[] | null;
    /** the room's settings and roster (for the host's blinds, limit and bots) */
    roomOf(g: TableGame): { cfg: Json; roster: Json[] | null } | null;
    /** the account (lower case) a player is logged in as, '' for a guest */
    acctOf(id: PlayerId): string;
    nameOf(id: PlayerId): string;
}

/** one seated player's money */
interface Seat {
    lu: string;
    /** which sitting (casino.tat), so a payout can't land on a later one */
    tat: number;
    /** the credits held for them at this table (cents) */
    bal: number;
    /** the host's sitting number and stack, as last published */
    sit: number;
    stack: number;
    /** bal as last written to D1, and when */
    kept: number;
    keptAt: number;
}

interface Hosted {
    g: TableGame;
    host: TableHost;
    /** this run of the table (a new one when the World restarts it): clients follow versions within it */
    epoch: number;
    v: number;
    last: PubBase | null;
    seats: Map<PlayerId, Seat>;
    /** hellos waiting for their D1 read */
    loading: Set<PlayerId>;
}

const isObj = (d: unknown): d is Record<string, unknown> => !!d && typeof d === 'object' && !Array.isArray(d);

/** the host for a table game, from its room's settings */
export function makeHost(g: TableGame, cfg: Json, roster: Json[] | null, env: HostEnv): TableHost {
    const c = isObj(cfg) ? cfg : {};
    if (g === 'blackjack') return new BlackjackHost({ bots: c.bots, max: c.max }, env);
    if (g === 'roulette') return new RouletteHost(c.max, env);
    const bots = (roster ?? []).flatMap((e) => (isObj(e) && e.bot === true && typeof e.id === 'string' ? [{ id: e.id, nm: typeof e.name === 'string' ? e.name.slice(0, 24) : 'Bot' }] : []));
    return new PokerHost({ bb: Number(c.blinds), bots: bots.slice(0, 6) }, env);
}

export class Tables {
    private tables = new Map<TableGame, Hosted>();
    /** D1 writes in flight, so release() can wait for them */
    private writes = new Set<Promise<unknown>>();

    constructor(private w: TableWorld) {}

    get open(): number { return this.tables.size; }
    /** someone is seated (or sitting down) at a table: its clock must run. With nobody, the World can sleep. */
    get busy(): boolean { for (const T of this.tables.values()) if (T.seats.size || T.loading.size) return true; return false; }

    /** a player's 'tbl' message, from a member of table g's room */
    msg(id: PlayerId, g: TableGame, k: unknown, d: unknown, now: number): void {
        const T = this.table(g); if (!T) return;
        const body: Msg = isObj(d) ? d as Msg : {};
        if (k === 'hi') {
            if (T.last) this.w.send(id, { t: 'tbl', g, e: T.epoch, k: 'pub', s: T.last as unknown as Json });
            const S = T.seats.get(id);
            if (S) { T.host.hello(id, { ...body, w: S.bal }, now); this.flush(T); return; }
            void this.seat(T, id, body);
        } else if (k === 'act') {
            const S = T.seats.get(id); if (!S) return;
            // a rebuy spends from the credits held here, never what the browser says it has
            const a: Msg = body.k === 'rebuy' ? { ...body, w: S.bal } : body;
            T.host.act(id, a, now);
            this.flush(T);
        }
    }

    /** a watcher: just the table as it stands */
    show(id: PlayerId, g: TableGame): void {
        const T = this.tables.get(g);
        if (T?.last) this.w.send(id, { t: 'tbl', g, e: T.epoch, k: 'pub', s: T.last as unknown as Json });
    }

    /** an admin decides table g's next round (the host's rig()). Returns the line for the admin panel */
    rig(g: TableGame, r: Msg): string {
        const T = this.tables.get(g);
        if (!T || !T.seats.size) return 'Nobody is playing at that table right now';
        if (!T.host.rig) return 'That table can\'t be rigged';
        return T.host.rig(r).note;
    }

    /** someone left table g's room (or the World): they leave the table and are paid out */
    left(id: PlayerId, g: TableGame, now = Date.now()): Promise<number> {
        const T = this.tables.get(g); if (!T) return Promise.resolve(0);
        T.loading.delete(id);
        const S = T.seats.get(id);
        T.host.gone(id, now);
        this.flush(T);
        let paid = Promise.resolve(0);
        if (S) { T.seats.delete(id); paid = payOut(this.w.db, S.lu, g, S.tat, S.bal); this.track(paid); }
        if (!this.w.peersOf(g)?.length) this.tables.delete(g);
        return paid.catch(() => 0);
    }

    /** run every open table's clock; write back stacks that changed */
    tick(now: number): void {
        for (const T of this.tables.values()) {
            if (!this.w.peersOf(T.g)?.length) {   // the room is gone: pay everyone out
                for (const id of [...T.seats.keys()]) void this.left(id, T.g, now);
                this.tables.delete(T.g);
                continue;
            }
            if (!T.seats.size) continue;   // nobody playing: nothing to run (and the World may sleep)
            T.host.step(now);
            this.flush(T);
            for (const [id, S] of T.seats) if (S.bal !== S.kept && now - S.keptAt >= KEEP_MS) {
                S.kept = S.bal; S.keptAt = now;
                this.track(keepStack(this.w.db, S.lu, T.g, S.tat, S.bal).then((ok) => { if (!ok) this.lost(T, id, S); }));
            }
        }
    }

    /** the accounts API: is this account seated at a table right now? */
    held(lu: string): boolean {
        for (const T of this.tables.values()) {
            for (const S of T.seats.values()) if (S.lu === lu) return true;
            for (const id of T.loading) if (this.w.acctOf(id) === lu) return true;   // sitting down right now
        }
        return false;
    }

    /** the accounts API (standing up, sitting elsewhere): take this account off every table, pay it out, and wait */
    async release(lu: string): Promise<number> {
        const paid: Promise<number>[] = [];
        for (const T of [...this.tables.values()]) for (const [id, S] of [...T.seats]) if (S.lu === lu) paid.push(this.left(id, T.g));
        const n = (await Promise.all(paid)).reduce((a, b) => a + b, 0);
        await Promise.all([...this.writes]);
        return n;
    }

    /** the casino no longer holds this sitting (it was paid back some other way): off the table, with nothing to pay */
    private lost(T: Hosted, id: PlayerId, S: Seat): void {
        if (T.seats.get(id) !== S) return;
        console.warn('table sitting gone from under a seat', S.lu, T.g);
        T.seats.delete(id);
        T.host.gone(id, Date.now());
        this.flush(T);
        this.w.send(id, { t: 'tbl', g: T.g, e: T.epoch, k: 'priv', d: { err: 'not-seated' } });
    }

    private table(g: TableGame): Hosted | null {
        let T = this.tables.get(g);
        if (T) return T;
        const room = this.w.roomOf(g); if (!room) return null;
        const host = makeHost(g, room.cfg, room.roster, { rng: cryptoRng, nameOf: (id) => this.w.nameOf(id) });
        T = { g, host, epoch: Date.now(), v: 0, last: null, seats: new Map(), loading: new Set() };
        this.tables.set(g, T);
        return T;
    }

    /** a first hello: read the credits the casino holds for this account's sitting at this table, then seat them */
    private async seat(T: Hosted, id: PlayerId, d: Msg): Promise<void> {
        const lu = this.w.acctOf(id);
        if (!lu || T.loading.has(id)) return;
        // one seat per account (two tabs can't both play the same credits)
        for (const [other, S] of T.seats) if (S.lu === lu && other !== id) return;
        T.loading.add(id);
        let row: Awaited<ReturnType<typeof seatedAt>> = null;
        try { row = await seatedAt(this.w.db, lu); } catch (e) { console.warn('table seat read failed', e); }
        if (!T.loading.delete(id) || this.tables.get(T.g) !== T || T.seats.has(id)) return;   // left meanwhile
        if (!row || row.tbl !== T.g) { this.w.send(id, { t: 'tbl', g: T.g, e: T.epoch, k: 'priv', d: { err: 'not-seated' } }); return; }
        for (const S of T.seats.values()) if (S.lu === lu) return;
        const now = Date.now();
        T.seats.set(id, { lu, tat: row.tat, bal: Math.max(0, row.last), sit: -1, stack: 0, kept: row.last, keptAt: now });
        T.host.hello(id, { ...d, w: Math.max(0, row.last) }, now);
        this.flush(T);
        this.w.send(id, { t: 'tbl', g: T.g, e: T.epoch, k: 'bal', c: Math.max(0, row.last) });
    }

    /** publish what changed, move each player's credits with their stack, and send the private messages */
    private flush(T: Hosted): void {
        const pub = T.host.takePub();
        if (pub) {
            pub.v = ++T.v;
            T.last = pub;
            const msg: S2C = { t: 'tbl', g: T.g, e: T.epoch, k: 'pub', s: pub as unknown as Json };
            for (const id of this.w.peersOf(T.g) ?? []) this.w.send(id, msg);
            const money = T.host.money(pub);
            for (const [id, S] of T.seats) {
                const m = money.find((x) => x.id === id);
                if (!m) continue;
                const before = S.bal;
                if (m.sit === S.sit) S.bal = Math.max(0, S.bal + (m.stack - S.stack));
                S.sit = m.sit; S.stack = m.stack;
                if (S.bal !== before) this.w.send(id, { t: 'tbl', g: T.g, e: T.epoch, k: 'bal', c: S.bal });
            }
        }
        for (const t of T.host.takeTells()) this.w.send(t.id, { t: 'tbl', g: T.g, e: T.epoch, k: 'priv', d: t.d as Json });
    }

    private track(p: Promise<unknown>): void {
        const q = p.catch((e: unknown) => console.warn('table money write failed', e));
        this.writes.add(q);
        void q.finally(() => this.writes.delete(q));
    }
}

export const tableGameOf = (g: unknown): TableGame | null => (isTableGame(g) ? g : null);
