// Wobble RNG on the server: every roll, potion, charm and drop is decided here, inside the World, with crypto
// randomness. The rules are in shared/rng/; this file keeps the state, the clock and the money.
//
//   rolls      earned by time on the server's clock: one per roll time (faster with Zoom Fizz or the Tide Charm), banked
//              up to ROLL_BANK. Banked per account, not per connection, so a second tab doesn't roll any faster.
//              Auto-roll asks for several at once, so it sends one message every few rolls. Only in the town, and
//              only for AWAY_ROLL_MS after the World marks a player away (so nobody rolls all day unattended).
//   state      one JSON row per account in D1 (`rng`). While a player rolls, their state lives here in memory and is
//              written back at most every FLUSH_MS, and at once for anything that matters (an epic roll or rarer, a
//              drop, a potion drunk, a charm made) and when they leave. Putting an aura on only marks it changed (and
//              does nothing for the aura already on, and at most twice a second), so clicking round the storage costs
//              no writes. A pending write keeps a
//              timer running, and the World can't hibernate with a timer pending, so nothing is lost to that.
//   guests     roll for fun: their state rides on their connection (the World keeps it in the socket's attachment)
//              and is gone when they leave. No potions (no Wobux), no drops.
//   drops      go into the shop's `owned` table in the same D1 transaction as the state that rolled them, before
//              anyone hears of them. The World already strips shop items from the look of anyone who doesn't own
//              them, so a drop is worn anywhere and can't be faked.
//   potions    bought with Wobux in one transaction: the bag is written only if the Wobux are there, and the Wobux
//              are taken only if they're there (both test the same balance), so it's both or neither.
//   biome      picked for each slot of the clock when it's first needed, with the next slot's (the forecast), kept in
//              the World's storage.
//
// The World calls msg() for a player's 'rng' message, auraOf() when an account connects, left() when one goes,
// gone() when a connection goes, renaming() around an admin rename, and setBiome() for the admin power.

import { ANNOUNCE_TIER, AURA, isAura, tierRank, type BiomeId } from '../shared/rng/auras';
import { BIOMES, isBiome, pickBiome, slotEnd, biomeSlot, BIOME_MS } from '../shared/rng/biomes';
import { AWAY_ROLL_MS, MAX_BUY, MAX_POTIONS, POTIONS, boostsOf, isPotion, rollMs, type PotionId } from '../shared/rng/boosts';
import { rollDrop } from '../shared/rng/drops';
import { craft, drink, equip, fixState, newState, rollOnce, tidy, type RngState, type RollResult } from '../shared/rng/roll';
import { ROLL_BANK, type RngView } from '../shared/rng/view';
import type { PlayerId, S2C } from '../shared/protocol';
import { wobuxOf } from './community';
import { ownedOf } from './shop';

export const RNG_SCHEMA = [
    // one row per account that has rolled: rolls (also in st, kept as a column for a leaderboard), st the whole
    // state as JSON (shared/rng/roll.ts RngState), t when it was last written
    `CREATE TABLE IF NOT EXISTS rng (lu TEXT PRIMARY KEY, rolls INTEGER NOT NULL DEFAULT 0, st TEXT NOT NULL DEFAULT '{}', t INTEGER NOT NULL DEFAULT 0) WITHOUT ROWID`,
];

/** a changed state is written back to D1 at most this often: the free plan allows 100,000 row writes a day (at
 * five minutes that's 12 an hour for each player rolling) */
export const FLUSH_MS = 5 * 60_000;
/** an account can put an aura on at most this often */
const EQ_MS = 500;
/** a state nobody has used for this long is let go (it's on D1) */
const IDLE_MS = 10 * 60_000;
/** what a drop check thinks I own is read again this often (the shop can sell me something meanwhile) */
const OWNED_MS = 10 * 60_000;
/** a request a little early still gets its roll (network jitter): the bank can go this far below zero */
const SLACK = 0.15;

/**
 * crypto randomness for rolls, drops and biomes, with all 53 bits a double holds: 32 bits would make every chance
 * rarer than one in 4.3 billion come out as one in 4.3 billion or never. Drawn 256 numbers at a time.
 */
const pool = new Uint32Array(512);
let poolAt = pool.length;
export function cryptoRng(): number {
    if (poolAt >= pool.length) { crypto.getRandomValues(pool); poolAt = 0; }
    const hi = pool[poolAt++]! >>> 5, lo = pool[poolAt++]! >>> 6;
    return (hi * 67108864 + lo) / 9007199254740992;
}

/** who's asking */
export interface RngWho {
    id: PlayerId;
    /** the account, lower case; '' for a guest */
    lu: string;
    name: string;
    /** a guest's state, kept on their connection (null for an account) */
    gs: RngState | null;
    /** in the town (not in a match or a lobby) */
    town: boolean;
    /** marked away by the World */
    afk: boolean;
    /** an admin who vanished: nobody hears about their rolls */
    hid: boolean;
}

/** what the World does for Wobble RNG */
export interface RngWorld {
    db: D1Database;
    storage: DurableObjectStorage;
    send(id: PlayerId, m: S2C): void;
    /** to everyone online but one */
    broadcast(m: S2C, except: PlayerId | null): void;
    /** this account (or guest connection) now wears aura `a` ('' none): every connection of it, for everyone to see */
    wear(who: RngWho, a: string): void;
    /** a guest's state changed: keep it on their connection */
    keepGuest(id: PlayerId): void;
}

interface Entry {
    s: RngState;
    dirty: boolean;
    used: number;
    /** writes to D1 happen one after another, each with the state as it is then */
    chain: Promise<void>;
    /** what the account owns, for the drop check */
    owned: Set<string>;
    ownedAt: number;
    /** cosmetics that dropped and aren't written to `owned` yet: they go with the next write of the state */
    pd: string[];
    /** what happened to each drop once written: true it's mine now, false I had it already */
    fate: Map<string, boolean>;
}

interface Bank { tok: number; t: number }
type Biome = { id: BiomeId; until: number; nx: BiomeId };
/** a potion purchase, written with the state */
interface Buy { id: PotionId; n: number; price: number }

const int = (v: unknown, lo: number, hi: number): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi ? v : null);
const UPSERT = 'INSERT INTO rng (lu, rolls, st, t) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (lu) DO UPDATE SET rolls = ?2, st = ?3, t = ?4';
// written only if the wallet holds ?5 Wobux (the WHERE also lets SQLite read ON CONFLICT as the upsert it is)
const UPSERT_IF_PAID = `INSERT INTO rng (lu, rolls, st, t) SELECT ?1, ?2, ?3, ?4 WHERE (SELECT wobux FROM wallet WHERE lu = ?1) >= ?5
    ON CONFLICT (lu) DO UPDATE SET rolls = ?2, st = ?3, t = ?4`;

export class RngServer {
    private cache = new Map<string, Entry>();
    private loading = new Map<string, Promise<Entry>>();
    private banks = new Map<string, Bank>();
    /** when each connection was first seen rolling while away */
    private awaySince = new Map<PlayerId, number>();
    /** accounts an admin is renaming: their rolling waits */
    private blocked = new Set<string>();
    private biome: Biome | null = null;
    private biomeLoad: Promise<void> | null = null;
    private timer: ReturnType<typeof setTimeout> | null = null;
    /** when each account (or guest) last put an aura on */
    private eqAt = new Map<string, number>();
    /** where the randomness comes from (the tests swap it) */
    rand: () => number = cryptoRng;

    constructor(private w: RngWorld) {}

    // ---------- the biome ----------
    /** the biome now: the one kept, the forecast one for this slot of the clock, or a new one */
    async biomeNow(now: number): Promise<Biome> {
        this.biomeLoad ??= this.w.storage.get<Record<string, unknown>>('rngbiome').then((k) => {
            if (k && isBiome(k.id) && typeof k.until === 'number' && (!this.biome || k.until > this.biome.until)) {
                this.biome = { id: k.id, until: k.until, nx: isBiome(k.nx) ? k.nx : pickBiome(this.rand) };
            }
        }).catch(() => undefined);
        await this.biomeLoad;
        const b = this.biome;
        if (b && now < b.until) return b;
        // the slot right after the kept one gets the forecast; after a longer gap, a new one
        const id = b && now < b.until + BIOME_MS ? b.nx : pickBiome(this.rand);
        this.biome = { id, until: slotEnd(biomeSlot(now)), nx: pickBiome(this.rand) };
        this.keepBiome();
        return this.biome;
    }

    /** an admin sets the biome for everyone, for one slot's length */
    setBiome(id: BiomeId, now: number): void {
        this.biomeLoad ??= Promise.resolve();
        this.biome = { id, until: now + BIOME_MS, nx: this.biome?.nx ?? pickBiome(this.rand) };
        this.keepBiome();
    }

    private keepBiome(): void {
        const b = this.biome!;
        void this.w.storage.put('rngbiome', b).catch(() => undefined);
        this.w.broadcast({ t: 'biome', b: b.id, until: b.until, nx: b.nx }, null);
    }

    /** the biome as kept, if it's still on (for someone who just connected) */
    biomeIfOn(now: number): Biome | null { return this.biome && now < this.biome.until ? this.biome : null; }

    // ---------- state ----------
    private async entry(lu: string, now: number): Promise<Entry> {
        const have = this.cache.get(lu);
        if (have) { have.used = now; return have; }
        // let go of states nobody has used for a while (written already: only clean ones go)
        if (this.cache.size > 200) for (const [k, e] of this.cache) if (!e.dirty && !e.pd.length && now - e.used > IDLE_MS) this.cache.delete(k);
        let p = this.loading.get(lu);
        if (!p) {
            p = (async () => {
                const [row, owned] = await Promise.all([
                    this.w.db.prepare('SELECT st FROM rng WHERE lu = ?').bind(lu).first<{ st: string }>(),
                    ownedOf(this.w.db, lu),
                ]);
                let raw: unknown = null;
                try { raw = row ? JSON.parse(row.st) : null; } catch { /* a broken row starts again */ }
                const e: Entry = { s: raw ? fixState(raw) : newState(), dirty: false, used: Date.now(), chain: Promise.resolve(), owned: new Set(owned), ownedAt: Date.now(), pd: [], fate: new Map() };
                if (!this.blocked.has(lu)) this.cache.set(lu, e);
                return e;
            })().finally(() => this.loading.delete(lu));
            this.loading.set(lu, p);
        }
        return p;
    }

    /** the state a request works on (a guest's comes from their connection) */
    private async stateOf(who: RngWho, now: number): Promise<{ s: RngState; e: Entry | null }> {
        if (!who.lu) return { s: who.gs ?? newState(), e: null };
        const e = await this.entry(who.lu, now);
        return { s: e.s, e };
    }

    /** the aura an account wears (when it connects): from memory if it's rolling, else straight from D1 (not kept) */
    async auraOf(lu: string): Promise<string> {
        if (!lu || this.blocked.has(lu)) return '';
        const have = this.cache.get(lu);
        if (have) return have.s.eq;
        try {
            const row = await this.w.db.prepare('SELECT st FROM rng WHERE lu = ?').bind(lu).first<{ st: string }>();
            return row ? fixState(JSON.parse(row.st)).eq : '';
        } catch { return ''; }
    }

    /**
     * Write one account's state, with the drops it's waiting on and maybe a potion purchase, in one D1 transaction.
     * Writes run one after another, each with the state as it is when it runs. Resolves to whether the purchase was
     * paid for; rejects if D1 failed (the state stays changed, and is written again later).
     */
    private save(lu: string, e: Entry, buyIn?: Buy): Promise<boolean> {
        const job = e.chain.then(async (): Promise<boolean> => {
            // let go meanwhile (an admin renamed the account): never write it under the old name
            if (this.cache.get(lu) !== e) return false;
            // a purchase that no longer fits the bag (another one filled it while this waited its turn) isn't made
            const buy = buyIn && (e.s.p[buyIn.id] ?? 0) + buyIn.n <= MAX_POTIONS ? buyIn : undefined;
            // nothing to write any more (an earlier write in the chain took it)
            if (!e.dirty && !e.pd.length && !buy) return false;
            e.dirty = false;
            const now = Date.now();
            tidy(e.s, now);
            const pd = [...e.pd];
            const s = buy ? { ...e.s, p: { ...e.s.p, [buy.id]: Math.min(MAX_POTIONS, (e.s.p[buy.id] ?? 0) + buy.n) } } : e.s;
            const db = this.w.db, json = JSON.stringify(s);
            const stmts = pd.map((id) => db.prepare('INSERT OR IGNORE INTO owned (lu, item, at) VALUES (?, ?, ?)').bind(lu, id, now));
            stmts.push(buy ? db.prepare(UPSERT_IF_PAID).bind(lu, s.rolls, json, now, buy.price) : db.prepare(UPSERT).bind(lu, s.rolls, json, now));
            if (buy) stmts.push(db.prepare('UPDATE wallet SET wobux = wobux - ?2 WHERE lu = ?1 AND wobux >= ?2').bind(lu, buy.price));
            let rs: D1Result[];
            try { rs = await db.batch(stmts); } catch (err) {
                // the state is written again later; the drops in it are not: a drop nobody could write is no drop
                // (it's never been announced), rather than one that turns up in the Locker later or never
                e.dirty = true;
                e.pd = e.pd.filter((id) => !pd.includes(id));
                for (const id of pd) { e.owned.delete(id); e.fate.set(id, false); }
                this.later();
                throw err;
            }
            pd.forEach((id, i) => e.fate.set(id, !!rs[i]!.meta.changes));
            e.pd = e.pd.filter((id) => !pd.includes(id));
            if (!buy) return false;
            const wrote = !!rs[pd.length]!.meta.changes, paid = !!rs[pd.length + 1]!.meta.changes;
            if (wrote !== paid) console.warn('rng: potion purchase half-done', lu, buy.id, buy.n, wrote, paid);
            if (wrote && paid) e.s.p[buy.id] = Math.min(MAX_POTIONS, (e.s.p[buy.id] ?? 0) + buy.n);
            else { e.dirty = true; this.later(); }   // the state itself wasn't written
            return wrote && paid;
        });
        e.chain = job.then(() => undefined, () => undefined);
        return job;
    }

    /** write one account's state now, if anything changed (never rejects: a failed write is tried again later) */
    flush(lu: string): Promise<void> {
        const e = this.cache.get(lu);
        if (!e) return Promise.resolve();
        if (!e.dirty && !e.pd.length) return e.chain;
        return this.save(lu, e).then(() => undefined, (err: unknown) => console.warn('rng: write failed', lu, err));
    }

    private touch(e: Entry | null, lu: string, now: boolean): void {
        if (!e) return;
        e.dirty = true;
        if (now) void this.flush(lu);
        else this.later();
    }

    /** write everything that changed within FLUSH_MS, and let go of states nobody uses */
    private later(): void {
        this.timer ??= setTimeout(() => {
            this.timer = null;
            const now = Date.now();
            for (const [lu, e] of this.cache) {
                if (e.dirty || e.pd.length) void this.flush(lu);
                else if (now - e.used > IDLE_MS) this.cache.delete(lu);
            }
            this.prune(now);
            // (a failed write sets the timer again; anything changed meanwhile already has)
        }, FLUSH_MS);
    }

    private prune(now: number): void {
        for (const [k, b] of this.banks) if (now - b.t > IDLE_MS) this.banks.delete(k);
    }

    /** an account's last connection went: write its state now */
    left(lu: string): void { if (lu) void this.flush(lu); }

    /** a connection went: forget what was kept for it alone */
    gone(id: PlayerId): void {
        this.banks.delete('g:' + id);
        this.awaySince.delete(id);
    }

    /**
     * An admin is renaming an account: its rolling stops and is written under the old name (the rename moves the
     * row), then forgotten. Call the function this gives back once the rename is done.
     */
    async renaming(lu: string): Promise<() => void> {
        this.blocked.add(lu);
        await this.loading.get(lu)?.catch(() => undefined);
        await this.flush(lu);
        this.cache.delete(lu);
        this.banks.delete(lu);
        return () => { this.blocked.delete(lu); };
    }

    private view(who: RngWho, s: RngState, b: Biome, now: number): RngView {
        return { s, guest: !who.lu, biome: b.id, until: b.until, nx: b.nx, now };
    }

    // ---------- messages ----------
    async msg(who: RngWho, m: Record<string, unknown>, now: number): Promise<void> {
        if (who.lu && this.blocked.has(who.lu)) { this.w.send(who.id, { t: 'rng', e: 'One moment · try again' }); return; }
        try {
            switch (m.k) {
                case 'hi': return await this.hi(who, now);
                case 'roll': return await this.roll(who, m.n, now);
                case 'eq': return await this.wearAura(who, m.id, now);
                case 'buy': return await this.buy(who, m.id, m.n, now);
                case 'drink': return await this.drinkOne(who, m.id, now);
                case 'craft': return await this.craftOne(who, m.id, now);
            }
        } catch (err) {
            console.warn('rng: request failed', m.k, err);
            this.w.send(who.id, { t: 'rng', e: 'Something went wrong · try again' });
        }
    }

    private async hi(who: RngWho, now: number): Promise<void> {
        const [{ s }, b] = await Promise.all([this.stateOf(who, now), this.biomeNow(now)]);
        this.w.send(who.id, { t: 'rng', v: this.view(who, s, b, now) });
    }

    /** may this connection roll now? '' yes, else why not */
    private mayRoll(who: RngWho, now: number): string {
        if (!who.town) return 'Rolling is for the town';
        if (!who.afk) { this.awaySince.delete(who.id); return ''; }
        const since = this.awaySince.get(who.id) ?? now;
        this.awaySince.set(who.id, since);
        return now - since > AWAY_ROLL_MS ? 'You\'ve been away a while · auto-roll stopped' : '';
    }

    /** up to n rolls: as many as the bank holds */
    private async roll(who: RngWho, nIn: unknown, now: number): Promise<void> {
        const why = this.mayRoll(who, now);
        if (why) { this.w.send(who.id, { t: 'rng', r: [], e: why }); return; }
        const n = int(nIn, 1, ROLL_BANK) ?? 1;
        const [{ s, e }, b] = await Promise.all([this.stateOf(who, now), this.biomeNow(now)]);
        // the bank: filled by time at the speed my potions and charms give me now
        const key = who.lu || 'g:' + who.id;
        if (this.banks.size > 1000) this.prune(now);
        const bank = this.banks.get(key) ?? { tok: 1, t: now };
        bank.tok = Math.min(ROLL_BANK, bank.tok + Math.max(0, now - bank.t) / rollMs(boostsOf(s.fx, s.ch, now).speed));
        bank.t = now;
        const k = Math.min(n, Math.floor(bank.tok + SLACK));
        this.banks.set(key, bank);
        if (k < 1) { this.w.send(who.id, { t: 'rng', r: [] }); return; }
        bank.tok -= k;
        if (e && now - e.ownedAt > OWNED_MS) { e.ownedAt = Date.now(); e.owned = new Set(await ownedOf(this.w.db, who.lu)); }
        const owned = e?.owned, rand = this.rand;
        const drop = owned ? (luck: number) => rollDrop(luck, (id) => owned.has(id), rand, b.id) : null;
        const out: RollResult[] = [];
        let big = false;
        for (let i = 0; i < k; i++) {
            const r = rollOnce(s, b.id, now, rand, drop);
            if (r.drop) { owned!.add(r.drop); e!.pd.push(r.drop); }
            if (tierRank(AURA.get(r.a)!.tier) >= tierRank(ANNOUNCE_TIER) || r.gift) big = true;
            out.push(r);
        }
        const drops = out.filter((r) => r.drop);
        if (e && drops.length) {
            // drops are written to my owned items (with the state) before anyone hears of them; one I had already
            // (the shop sold it to me meanwhile) is no drop. If D1 fails it's written later: it's still mine.
            await this.save(who.lu, e).catch((err: unknown) => console.warn('rng: drop write failed', who.lu, err));
            for (const r of drops) {
                const mine = e.fate.get(r.drop!);
                e.fate.delete(r.drop!);
                if (mine !== true) delete r.drop;
            }
        } else if (e) this.touch(e, who.lu, big);
        else this.w.keepGuest(who.id);
        if (!who.hid) for (const r of out) {
            if (tierRank(AURA.get(r.a)!.tier) < tierRank(ANNOUNCE_TIER) && !r.drop) continue;
            this.w.broadcast({ t: 'rngfx', id: who.id, name: who.name, a: r.a, luck: Math.round(r.luck * 100) / 100, ...(r.star ? { star: true as const } : {}), ...(r.drop ? { drop: r.drop } : {}) }, who.id);
        }
        this.w.send(who.id, { t: 'rng', r: out, v: this.view(who, s, b, Date.now()) });
    }

    private async wearAura(who: RngWho, idIn: unknown, now: number): Promise<void> {
        const [{ s, e }, b] = await Promise.all([this.stateOf(who, now), this.biomeNow(now)]);
        const id = typeof idIn === 'string' && (idIn === '' || isAura(idIn)) ? idIn : null;
        // the one already on: nothing to do (and nothing to write or tell the town)
        if (id !== null && id === s.eq) { this.w.send(who.id, { t: 'rng', v: this.view(who, s, b, now) }); return; }
        const key = who.lu || 'g:' + who.id, last = this.eqAt.get(key) ?? 0;
        if (now - last < EQ_MS) { this.w.send(who.id, { t: 'rng', e: 'One at a time!', v: this.view(who, s, b, now) }); return; }
        const err = id === null ? 'There\'s no such aura' : equip(s, id);
        if (err) { this.w.send(who.id, { t: 'rng', e: err }); return; }
        this.eqAt.set(key, now);
        if (this.eqAt.size > 1000) for (const [k, t] of this.eqAt) if (now - t > EQ_MS) this.eqAt.delete(k);
        if (e) this.touch(e, who.lu, false); else this.w.keepGuest(who.id);
        this.w.wear(who, s.eq);
        this.w.send(who.id, { t: 'rng', v: this.view(who, s, b, now) });
    }

    private async buy(who: RngWho, idIn: unknown, nIn: unknown, now: number): Promise<void> {
        if (!who.lu) { this.w.send(who.id, { t: 'rng', e: 'Log in to buy potions with Wobux' }); return; }
        const n = int(nIn, 1, MAX_BUY);
        if (!isPotion(idIn) || n === null) { this.w.send(who.id, { t: 'rng', e: 'Bad request' }); return; }
        const id = idIn;
        const [{ e }, b] = await Promise.all([this.stateOf(who, now), this.biomeNow(now)]);
        const full = () => (e!.s.p[id] ?? 0) + n > MAX_POTIONS;
        if (full()) { this.w.send(who.id, { t: 'rng', e: `You can keep ${MAX_POTIONS} of a potion at most` }); return; }
        const paid = await this.save(who.lu, e!, { id, n, price: POTIONS[id].price * n });
        if (!paid) { this.w.send(who.id, { t: 'rng', e: full() ? `You can keep ${MAX_POTIONS} of a potion at most` : 'Not enough Wobux' }); return; }
        this.w.send(who.id, { t: 'rng', v: this.view(who, e!.s, b, Date.now()), w: await wobuxOf(this.w.db, who.lu) });
    }

    private async drinkOne(who: RngWho, idIn: unknown, now: number): Promise<void> {
        if (!isPotion(idIn)) { this.w.send(who.id, { t: 'rng', e: 'Bad request' }); return; }
        const [{ s, e }, b] = await Promise.all([this.stateOf(who, now), this.biomeNow(now)]);
        const err = drink(s, idIn, now);
        if (err) { this.w.send(who.id, { t: 'rng', e: err }); return; }
        if (e) this.touch(e, who.lu, true); else this.w.keepGuest(who.id);
        this.w.send(who.id, { t: 'rng', v: this.view(who, s, b, now) });
    }

    private async craftOne(who: RngWho, idIn: unknown, now: number): Promise<void> {
        const [{ s, e }, b] = await Promise.all([this.stateOf(who, now), this.biomeNow(now)]);
        const err = craft(s, typeof idIn === 'string' ? idIn : '');
        if (err) { this.w.send(who.id, { t: 'rng', e: err }); return; }
        if (e) this.touch(e, who.lu, true); else this.w.keepGuest(who.id);
        this.w.send(who.id, { t: 'rng', v: this.view(who, s, b, now) });
    }

    /** for the tests and the admin panel: the biome as kept */
    get biomeKept(): Biome | null { return this.biome; }
}

/** a biome's name, for the admin panel's reply */
export const biomeName = (id: BiomeId): string => BIOMES[id].name;
