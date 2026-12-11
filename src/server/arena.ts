// The Wobble Arena's server side (shared/arena.ts says how the room works). It lives inside the World, like the
// casino's tables: the World tells it who walks into the room (enter / exit), passes on bets, and runs tick() on a
// timer while a match is on.
//
//   the match   Wobbly Soccer's own sim (client/games/soccer/sim.ts, pure), two hard CPUs, first to 3. Nobody's
//               browser runs it, so nobody can steer it. The seed and the coin flip for sides come from crypto, after
//               the bets lock. Everyone in the room gets the match in Wobbly Soccer's spectator frames (net.ts:
//               encodeFrame, 20 a second) and its reliable events (goals, banners, the end), so the client draws it
//               with the same code a soccer watcher uses.
//   the money   a bet is one D1 batch (casino credits down, the bet written), like the cashier's swaps. A match's bets
//               are settled in one batch when it ends. A World restart loses the match: its bets come back (the next
//               time the arena starts, and on the player's next casino read, see refundStale).
//   the cost    the timer keeps the World awake, so it only runs while someone (not away) is in the room, or while a
//               match with bets on it is still being played out.

import { ARENA_SOCCER, ARENA_STADIUMS, BET_SECS, MAX_BET, MAX_MATCH_STEPS, RES_SECS, arenaProfit, fighterOnTeam, isBetAmount, isFighter, pickFighters, type ArenaFighter, type ArenaMine, type ArenaPhase, type ArenaPub, type Fighter } from '../shared/arena';
import { MAX_CREDITS, TABLE_DAY_CAP, casinoDay } from '../shared/casino/bank';
import type { Json, PlayerId, S2C } from '../shared/protocol';
import { encodeFrame, isSmall, type TimedEvent } from '../client/games/soccer/net';
import { normCfg, type SoccerCfg } from '../client/games/soccer/rules';
import { createSim, stepSim, type SimPlayer, type SoccerState } from '../client/games/soccer/sim';

export const ARENA_SCHEMA = [
    // one row per bet: match m (its id: the server's clock when its betting opened), account lu, fighter f, stake amt
    // (cents). st: 0 = open, 1 = settled (won or lost), 2 = given back (the match was called off or lost)
    `CREATE TABLE IF NOT EXISTS arena_bet (
        m INTEGER NOT NULL, lu TEXT NOT NULL, f INTEGER NOT NULL, amt INTEGER NOT NULL, st INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (m, lu)
    ) WITHOUT ROWID`,
    'CREATE INDEX IF NOT EXISTS arena_bet_lu ON arena_bet (lu, st)',
];

/** how often the arena's clock runs while a match is on (ms): the frames go out at this rate */
export const ARENA_TICK_MS = 50;
/** one soccer step (ms) */
const STEP_MS = 1000 / 60;
/** a bet left open this long (ms) belongs to a match the World lost: the casino read gives it back */
export const STALE_BET_MS = 15 * 60 * 1000;
/** bets still being written when the betting closes hold kickoff up this long at most (ms) */
const BET_GRACE_MS = 3000;

/** a random number in [0, 1), from the platform's crypto */
export const cryptoRng = (): number => crypto.getRandomValues(new Uint32Array(1))[0]! / 4294967296;

// ---------- the money (D1) ----------
type Out<T> = { e: string } | T;

/** put a bet on (or more on the same fighter). The World has checked the fighter, the limit and the phase. */
export async function placeBet(db: D1Database, lu: string, m: number, f: Fighter, amt: number): Promise<Out<{ ok: true }>> {
    // Both statements check the same balance (the casino row, which the first one doesn't touch), in one
    // transaction, so the bet is written exactly when the credits are taken.
    const rs = await db.batch([
        db.prepare(`INSERT INTO arena_bet (m, lu, f, amt, st) SELECT ?1, ?2, ?3, ?4, 0
            WHERE (SELECT credits FROM casino WHERE lu = ?2 AND tbl IS NULL) >= ?4
            ON CONFLICT (m, lu) DO UPDATE SET amt = amt + excluded.amt WHERE f = excluded.f AND st = 0`).bind(m, lu, f, amt),
        db.prepare('UPDATE casino SET credits = credits - ?2 WHERE lu = ?1 AND credits >= ?2 AND tbl IS NULL').bind(lu, amt),
    ]);
    const a = rs[0]!.meta.changes, b = rs[1]!.meta.changes;
    if (a && b) return { ok: true };
    if (a || b) console.warn('arena bet: half-done', lu, m, f, amt);
    return { e: 'Not enough credits' };
}

/** a match is over: winners get their stake plus the winnings less the rake (the winnings count towards the day's
 *  table cap, as at the tables), losers nothing. Returns what came back to each account. */
export async function settleBets(db: D1Database, m: number, win: Fighter, bets: ReadonlyMap<string, { f: Fighter; amt: number }>, now = Date.now()): Promise<Map<string, number>> {
    const day = casinoDay(now), out = new Map<string, number>();
    const winners = [...bets].filter(([, b]) => b.f === win);
    // what each winner may still win today, for the message (the batch below applies the same cap itself)
    const caps = new Map<string, number>();
    if (winners.length) {
        const rows = await db.prepare(`SELECT lu, day, won FROM casino WHERE lu IN (${winners.map(() => '?').join(',')})`).bind(...winners.map(([lu]) => lu)).all<{ lu: string; day: string; won: number }>();
        for (const r of rows.results) caps.set(r.lu, Math.max(0, TABLE_DAY_CAP - (r.day === day ? r.won : 0)));
    }
    const st: D1PreparedStatement[] = [];
    for (const [lu, b] of winners) {
        const profit = arenaProfit(b.amt);
        // today's winnings so far, the cap's room, and the winnings it lets through: all from the row as it is
        const sofar = 'CASE WHEN day = ?3 THEN won ELSE 0 END', got = `MIN(?5, MAX(0, ?6 - (${sofar})))`;
        st.push(db.prepare(`UPDATE casino SET credits = MIN(?7, credits + ?4 + ${got}), won = (${sofar}) + ${got}, day = ?3
            WHERE lu = ?1 AND EXISTS (SELECT 1 FROM arena_bet WHERE m = ?2 AND lu = ?1 AND st = 0)`).bind(lu, m, day, b.amt, profit, TABLE_DAY_CAP, MAX_CREDITS));
        st.push(db.prepare('UPDATE arena_bet SET st = 1 WHERE m = ?1 AND lu = ?2 AND st = 0').bind(m, lu));
        out.set(lu, b.amt + Math.min(profit, caps.get(lu) ?? TABLE_DAY_CAP));
    }
    st.push(db.prepare('UPDATE arena_bet SET st = 1 WHERE m = ?1 AND st = 0 AND f <> ?2').bind(m, win));
    await db.batch(st);
    for (const [lu, b] of bets) if (b.f !== win) out.set(lu, 0);
    return out;
}

/** give back every open bet matching `where` (an SQL condition on arena_bet, with its values) */
async function giveBack(db: D1Database, where: string, args: (string | number)[]): Promise<void> {
    await db.batch([
        db.prepare(`UPDATE casino SET credits = MIN(${MAX_CREDITS}, credits + (SELECT COALESCE(SUM(b.amt), 0) FROM arena_bet b WHERE b.lu = casino.lu AND b.st = 0 AND ${where.replaceAll('$', 'b.')}))
            WHERE lu IN (SELECT lu FROM arena_bet WHERE st = 0 AND ${where.replaceAll('$', '')})`).bind(...args, ...args),
        db.prepare(`UPDATE arena_bet SET st = 2 WHERE st = 0 AND ${where.replaceAll('$', '')}`).bind(...args),
    ]);
}

/** a match called off: every bet on it comes back */
export const refundMatch = (db: D1Database, m: number): Promise<void> => giveBack(db, '$m = ?', [m]);

/** the arena starts (a new run of the World): every bet still open belongs to a match it lost, and comes back */
export const refundAll = (db: D1Database): Promise<void> => giveBack(db, '$m >= ?', [0]);

/** my bets on matches long gone (the World lost them and hasn't started the arena since) come back. Cheap when
 *  there are none: one read. */
export async function refundStale(db: D1Database, lu: string, now = Date.now()): Promise<void> {
    const cut = now - STALE_BET_MS;
    const r = await db.prepare('SELECT 1 AS x FROM arena_bet WHERE lu = ? AND st = 0 AND m < ? LIMIT 1').bind(lu, cut).first();
    if (r) await giveBack(db, '$lu = ? AND $m < ?', [lu, cut]);
}

// ---------- the room and the match ----------

/** what the arena needs from the World */
export interface ArenaWorld {
    db: D1Database;
    send(id: PlayerId, m: S2C): void;
    /** the account (lower case) a player is logged in as, '' for a guest */
    acctOf(id: PlayerId): string;
    /** away from the keyboard: they don't keep the arena running */
    away(id: PlayerId): boolean;
    /** the tables exist (schema): run once before the first bet */
    prepare(): Promise<void>;
}

interface Bet { f: Fighter; amt: number; ids: Set<PlayerId> }

interface Match {
    m: number;
    ph: ArenaPhase;
    /** when this phase ends (ms; play: when it began) */
    t: number;
    f: [ArenaFighter, ArenaFighter];
    st: string;
    bets: Map<string, Bet>;
    /** accounts whose bet is being written now */
    pending: Set<string>;
    blue: Fighter | null;
    sim: SoccerState | null;
    /** the small events of the last steps, repeated in every frame */
    recent: TimedEvent[];
    win: Fighter | null;
    sc: [number, number] | null;
    off: boolean;
    /** the settling (or giving back) is still being written */
    paying: Promise<void> | null;
}

export class Arena {
    /** who's in the room (they see the screen and may bet) */
    readonly viewers = new Set<PlayerId>();
    private M: Match | null = null;
    private lastM = 0;
    private ready: Promise<void> | null = null;
    private cfg: SoccerCfg | null = null;

    constructor(private w: ArenaWorld, private rnd: () => number = cryptoRng) {}

    /** a match is on (its clock must run). With nobody in the room and nothing bet, it stops and the World may sleep. */
    get busy(): boolean { return !!this.M; }
    /** the match now, for tests */
    get match(): Readonly<Match> | null { return this.M; }

    /** someone walked into the room: they get the screen as it is (and a match starts if none is on) */
    enter(id: PlayerId, now = Date.now()): void {
        this.viewers.add(id);
        if (!this.M) { this.open(now); return; }
        this.w.send(id, { t: 'arena', k: 'pub', s: this.pub(now) });
        const S = this.M.sim;
        if (S) this.w.send(id, { t: 'arena', k: 'f', b: b64(encodeFrame(S, this.M.recent)) });
        const lu = this.w.acctOf(id), B = lu ? this.M.bets.get(lu) : undefined;
        if (B) { B.ids.add(id); this.w.send(id, { t: 'arena', k: 'me', d: { m: this.M.m, f: B.f, amt: B.amt } }); }
    }

    /** someone left the room (walked out, went into a game, or left the World). Their bet stays on. */
    exit(id: PlayerId): void { this.viewers.delete(id); }

    /** a bet from someone in the room: `amt` more cents on fighter `f` */
    async bet(id: PlayerId, f: unknown, amt: unknown, now = Date.now()): Promise<void> {
        const M = this.M, lu = this.w.acctOf(id);
        const no = (err: string) => this.w.send(id, { t: 'arena', k: 'me', d: { ...this.mine(lu), err } });
        if (!this.viewers.has(id)) return;
        if (!lu) { no('Make an account to bet'); return; }
        if (!M || M.ph !== 'bet' || now >= M.t) { no('Betting is closed: the next match opens soon'); return; }
        if (!isFighter(f) || !isBetAmount(amt)) { no('Bad bet'); return; }
        const had = M.bets.get(lu);
        if (had && had.f !== f) { no('You can only back one fighter a match'); return; }
        if ((had?.amt ?? 0) + amt > MAX_BET) { no(`The most you can bet on one match is CR ${(MAX_BET / 100).toLocaleString('en-US')}`); return; }
        if (M.pending.has(lu)) { no('One bet at a time'); return; }
        M.pending.add(lu);
        let r: Awaited<ReturnType<typeof placeBet>>;
        try {
            await this.prep();
            r = await placeBet(this.w.db, lu, M.m, f, amt);
        } catch (e) {
            console.warn('arena bet failed', e);
            r = { e: 'The bet didn\'t go through. Try again' };
        } finally { M.pending.delete(lu); }
        if ('e' in r) { no(r.e); return; }
        // (written while the betting was open: it stands even if kickoff came meanwhile, since kickoff waits for it)
        const B = M.bets.get(lu) ?? { f, amt: 0, ids: new Set<PlayerId>() };
        B.amt += amt; B.ids.add(id);
        M.bets.set(lu, B);
        for (const v of this.viewers) if (this.w.acctOf(v) === lu) { B.ids.add(v); this.w.send(v, { t: 'arena', k: 'me', d: { m: M.m, f: B.f, amt: B.amt } }); }
        this.broadcast({ t: 'arena', k: 'pub', s: this.pub(Date.now()) });
    }

    /** the clock: betting closes, the match plays, the result shows, the next one opens (or the arena stops) */
    tick(now = Date.now()): void {
        const M = this.M; if (!M) return;
        if (M.ph === 'bet') {
            if (now < M.t) return;
            if (M.pending.size && now < M.t + BET_GRACE_MS) return;   // bets being written: kickoff waits for them
            if (!this.watched() && !M.bets.size) { this.M = null; return; }
            this.kickoff(M, now);
            return;
        }
        if (M.ph === 'play') { this.play(M, now); return; }
        // the result
        if (now < M.t || M.paying) return;
        if (this.watched()) this.open(now); else this.M = null;
    }

    // ---------- inside ----------
    private prep(): Promise<void> {
        // the first time: the tables, then every bet a lost match left open comes back
        this.ready ??= this.w.prepare().then(() => refundAll(this.w.db)).catch((e: unknown) => { this.ready = null; throw e; });
        return this.ready;
    }

    /** someone not away is in the room */
    private watched(): boolean { for (const id of this.viewers) if (!this.w.away(id)) return true; return false; }

    /** betting opens on a new match */
    private open(now: number): void {
        const m = Math.max(now, this.lastM + 1); this.lastM = m;
        this.M = {
            m, ph: 'bet', t: now + BET_SECS * 1000, f: pickFighters(this.rnd), st: ARENA_STADIUMS[Math.floor(this.rnd() * ARENA_STADIUMS.length)]!,
            bets: new Map(), pending: new Set(), blue: null, sim: null, recent: [], win: null, sc: null, off: false, paying: null,
        };
        void this.prep().catch((e: unknown) => console.warn('arena prepare failed', e));
        this.broadcast({ t: 'arena', k: 'pub', s: this.pub(now) });
    }

    private kickoff(M: Match, now: number): void {
        M.blue = this.rnd() < 0.5 ? 0 : 1;
        this.cfg ??= normCfg({ ...ARENA_SOCCER } as Record<string, Json>);
        const cfg: SoccerCfg = { ...this.cfg, arena: M.st };
        const roster: SimPlayer[] = ([1, 2] as const).map((team) => {
            const F = M.f[fighterOnTeam(M.blue!, team)];
            return { team, bot: true, lvl: 'hard', name: F.nm, look: { skin: 'classic', hat: F.hat, boots: 'none', acc: 'none' } };
        });
        M.sim = createSim(cfg, roster, (this.rnd() * 4294967296) | 0);
        M.ph = 'play'; M.t = now;
        this.broadcast({ t: 'arena', k: 'pub', s: this.pub(now) });
    }

    private play(M: Match, now: number): void {
        const S = M.sim!;
        // catch up to the wall clock (a late timer runs a few steps at once, never more than a fifth of a second)
        const want = Math.min(Math.floor((now - M.t) / STEP_MS), S.tick + 12);
        let over: { w: 1 | 2; sc: [number, number] } | null = null;
        while (S.tick < want && !over) {
            stepSim(S);
            for (const e of S.ev.splice(0)) {
                if (isSmall(e)) { M.recent.push({ at: S.tick, e }); continue; }
                this.broadcast({ t: 'arena', k: 'ev', at: S.tick, e: e as unknown as Json });
                if (e.k === 'over') over = { w: e.w, sc: [e.sc[0], e.sc[1]] };
            }
        }
        while (M.recent.length && S.tick - M.recent[0]!.at >= 12) M.recent.shift();
        if (this.viewers.size) this.broadcast({ t: 'arena', k: 'f', b: b64(encodeFrame(S, M.recent)) });
        if (over) { this.finish(M, fighterOnTeam(M.blue!, over.w), over.sc, now); return; }
        if (S.tick >= MAX_MATCH_STEPS) { this.callOff(M, now); return; }
        // nobody watching and nothing riding on it: no need to play it out
        if (!M.bets.size && !this.watched()) this.M = null;
    }

    /** the match is over: settle every bet, show the result */
    private finish(M: Match, win: Fighter, sc: [number, number], now: number): void {
        M.ph = 'res'; M.t = now + RES_SECS * 1000; M.win = win; M.sc = sc;
        this.broadcast({ t: 'arena', k: 'pub', s: this.pub(now) });
        if (!M.bets.size) return;
        const bets = new Map([...M.bets].map(([lu, b]) => [lu, { f: b.f, amt: b.amt }] as const));
        M.paying = this.prep().then(() => settleBets(this.w.db, M.m, win, bets)).then((paid) => {
            for (const [lu, b] of M.bets) this.tell(b, { m: M.m, f: b.f, amt: b.amt, paid: paid.get(lu) ?? 0 });
        }).catch((e: unknown) => {
            // left open: the next start of the arena (or the player's next casino read) gives the stakes back
            console.warn('arena settle failed', M.m, e);
        }).finally(() => { M.paying = null; });
    }

    /** a match that went on too long: no result, every bet back */
    private callOff(M: Match, now: number): void {
        M.ph = 'res'; M.t = now + RES_SECS * 1000; M.off = true;
        this.broadcast({ t: 'arena', k: 'ev', at: M.sim?.tick ?? 0, e: { k: 'banner', text: 'CALLED OFF', sub: 'Every bet comes back', color: '#ffffff', dur: 240, small: false } });
        this.broadcast({ t: 'arena', k: 'pub', s: this.pub(now) });
        if (!M.bets.size) return;
        M.paying = this.prep().then(() => refundMatch(this.w.db, M.m)).then(() => {
            for (const b of M.bets.values()) this.tell(b, { m: M.m, f: b.f, amt: b.amt, paid: b.amt });
        }).catch((e: unknown) => console.warn('arena refund failed', M.m, e)).finally(() => { M.paying = null; });
    }

    /** tell a bettor (every connection they bet from, and any of theirs in the room) */
    private tell(b: Bet, d: ArenaMine): void {
        const lu = [...b.ids].map((id) => this.w.acctOf(id)).find(Boolean) ?? '';
        const to = new Set(b.ids);
        if (lu) for (const v of this.viewers) if (this.w.acctOf(v) === lu) to.add(v);
        for (const id of to) this.w.send(id, { t: 'arena', k: 'me', d });
    }

    private mine(lu: string): ArenaMine {
        const M = this.M, B = lu && M ? M.bets.get(lu) : undefined;
        return { m: M?.m ?? 0, f: B?.f ?? null, amt: B?.amt ?? 0 };
    }

    private pub(now: number): ArenaPub {
        const M = this.M!;
        const pot: [number, number] = [0, 0], n: [number, number] = [0, 0];
        for (const b of M.bets.values()) { pot[b.f] += b.amt; n[b.f]++; }
        return {
            m: M.m, ph: M.ph, left: M.ph === 'play' ? 0 : Math.max(0, M.t - now), f: M.f, st: M.st, pot, n,
            blue: M.blue, win: M.win, sc: M.sc, off: M.off,
        };
    }

    private broadcast(m: S2C): void { for (const id of this.viewers) this.w.send(id, m); }
}

/** bytes to base64 (frames ride in the JSON messages: binary frames on the socket are town movement) */
export function b64(u: Uint8Array): string {
    let s = '';
    for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]!);
    return btoa(s);
}
