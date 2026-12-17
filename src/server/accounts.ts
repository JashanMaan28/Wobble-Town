// Accounts on D1: usernames and passwords, sessions, saved progress, stats and leaderboards, Gmail recovery.
//
// The Worker answers /api/<name> straight from here (the World Durable Object never sees it), and
// the World uses acctFromToken() to check who a connecting player is.
//
// Passwords are never stored: only a salted PBKDF2-SHA256 hash. Session tokens are stored as their
// SHA-256, so a copy of the database can't log anyone in. A forgotten password is reset by signing
// in with Google to the verified Gmail on the account (needs GOOGLE_CLIENT_ID), or by an admin.

import { nameIsBad } from '../shared/filter';
import type { AdminStats } from '../shared/protocol';
import { LB_KEYS, LB_SIZE, MAX_SAVE, SAVE_KEY_RE, STAT_CAP, USER_RE, type AccountView, type Api, type ApiName } from '../shared/api';
import { CASINO_SCHEMA, casinoBoard, casinoBusy, casinoState, exchange, minesCash, minesGet, minesPick, minesStart, plinkoDrop, slotSpin, tableSit, tableStand } from './casino';
import { CHALLENGE_SCHEMA, advance, dailyState } from './challenges';
import { COMMUNITY_SCHEMA, board, suggest, vote, wobuxBoard, wobuxOf } from './community';
import { SHOP_SCHEMA, buy, ownedOf } from './shop';
import { PREMIUM_SCHEMA, buyPremium, eventViews, hatchesGot, waitingHatches } from './premium';
import { REWARDS_SCHEMA, claimReward, rewardState } from './rewards';
import { VISIT_SCHEMA } from './visits';
import { RNG_SCHEMA } from './rng';
import { PASS_SCHEMA, addXp, claimPass, passView, xpForStats } from './pass';
import { XP } from '../shared/pass';
import { SUPPORTER_DAILY_X } from '../shared/reward';
import { levelOf } from '../shared/support';
import { JOB_SCHEMA } from './jobs';
import { supRowOf, supTagOf } from './support';
import { SUPPORT_SCHEMA, changeTicket, makeTicket, openPresent, presentState, supportView } from './support';
import { WEEKLY_SCHEMA, newPrizes, recordWeekly, weekView } from './weekly';
import { TOWN_EVENTS_SCHEMA } from './townEvents';
import { STATCAP_SCHEMA, budgetOf, takeBudget } from './statcaps';
import { LOCK_SCHEMA, NAME_SCHEMA, NAME_SHOWN, nameAdd, nameReserved, reviewOn } from './names';
import { NAME_MSG } from '../shared/rules';
import { hex, ipOf, isObj, json, randHex } from './util';
import { noAnalytics, type Analytics } from './analytics';
import { SHOP } from '../shared/shop';

const GMAIL_RE = /^[a-z0-9][a-z0-9.+_-]{0,63}@(gmail|googlemail)\.com$/;
/** PBKDF2 rounds, kept per account so it can be raised later. Workers allow at most 100,000, and every round costs CPU time on the free plan. */
const PW_IT = 30_000;
/** a login lasts this long from the last visit */
export const TOKEN_MS = 120 * 24 * 3600 * 1000;
const DAY = 24 * 3600 * 1000;
/** wrong passwords before an account is locked, and for how long */
const FAILS = 6, LOCK_MS = 10 * 60 * 1000;
/** wrong passwords from one address (any account) before that address waits LOCK_MS */
const IP_FAILS = 15;
const TOKEN_RE = /^[0-9a-f]{48}$/;

// ---------- schema ----------
// No migration step: every isolate runs this once before its first query. It only creates what's missing.
const SCHEMA = [
    `CREATE TABLE IF NOT EXISTS accounts (
        lu TEXT PRIMARY KEY,            -- the username lowercased
        u TEXT NOT NULL,                -- the username as typed
        pid TEXT NOT NULL UNIQUE,       -- stable player key (bans, mutes)
        h TEXT NOT NULL, s TEXT NOT NULL, it INTEGER NOT NULL,   -- password hash, salt, rounds
        em TEXT NOT NULL DEFAULT '', emv INTEGER NOT NULL DEFAULT 0,
        emn TEXT,                       -- the normalised Gmail, only once Google verified it (recovery looks it up)
        rev INTEGER NOT NULL DEFAULT 1, save TEXT NOT NULL DEFAULT '{}',
        created INTEGER NOT NULL, last INTEGER NOT NULL,
        fails INTEGER NOT NULL DEFAULT 0, lock_t INTEGER NOT NULL DEFAULT 0
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS accounts_emn ON accounts (emn) WHERE emn IS NOT NULL`,
    `CREATE TABLE IF NOT EXISTS sessions (th TEXT PRIMARY KEY, lu TEXT NOT NULL, exp INTEGER NOT NULL)`,
    `CREATE INDEX IF NOT EXISTS sessions_lu ON sessions (lu)`,
    // t: when the stat last went up (the gap between reports, and who got there first on a tie)
    `CREATE TABLE IF NOT EXISTS stats (lu TEXT NOT NULL, k TEXT NOT NULL, v INTEGER NOT NULL, t INTEGER NOT NULL, PRIMARY KEY (lu, k)) WITHOUT ROWID`,
    `CREATE INDEX IF NOT EXISTS stats_lb ON stats (k, v DESC, t)`,
    // rate limits that must hold across isolates: new accounts, wrong passwords and recovery per address
    `CREATE TABLE IF NOT EXISTS limits (k TEXT PRIMARY KEY, t INTEGER NOT NULL, n INTEGER NOT NULL)`,
    // the community center (suggestions, votes, ads) and Wobux: community.ts
    ...COMMUNITY_SCHEMA,
    // the casino's credits: casino.ts
    ...CASINO_SCHEMA,
    // the avatar shop: who owns which item, shop.ts
    ...SHOP_SCHEMA,
    // timed events, and Wobble Gum's premium eggs: premium.ts
    ...PREMIUM_SCHEMA,
    // daily challenges and streaks: challenges.ts
    ...CHALLENGE_SCHEMA,
    // daily login rewards: rewards.ts
    ...REWARDS_SCHEMA,
    // what each account's stats may still grow by, earned by playing: statcaps.ts
    ...STATCAP_SCHEMA,
    // every player key ever seen, for the analytics' all-time numbers: visits.ts
    ...VISIT_SCHEMA,
    // new usernames waiting for an admin: names.ts
    ...NAME_SCHEMA,
    // display names an admin locked: names.ts
    ...LOCK_SCHEMA,
    // Wobble RNG: each account's auras, potions and charms (rng.ts)
    ...RNG_SCHEMA,
    // supporter ranks and the New Server Fund: support.ts
    ...SUPPORT_SCHEMA,
    // weekly featured boards and their prizes: weekly.ts
    ...WEEKLY_SCHEMA,
    // the admins' town events (the hologram shows them): townEvents.ts
    ...TOWN_EVENTS_SCHEMA,
    // the Wobble Pass: XP per season and claimed rewards (pass.ts)
    ...PASS_SCHEMA,
    // jobs around town: shifts paid today (jobs.ts)
    ...JOB_SCHEMA,
];
let schemaReady: Promise<void> | null = null;
export function ensureSchema(db: D1Database): Promise<void> {
    if (!schemaReady) schemaReady = db.batch(SCHEMA.map(q => db.prepare(q))).then(() => undefined, (e: unknown) => { schemaReady = null; throw e; });
    return schemaReady;
}

// ---------- passwords and tokens ----------
const enc = new TextEncoder();
const b64 = (buf: ArrayBuffer | Uint8Array): string => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s: string): Uint8Array => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const sha = async (s: string): Promise<string> => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));

async function pwHash(pw: string, salt: Uint8Array, it: number): Promise<string> {
    const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
    return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: it }, key, 256));
}
async function pwCheck(a: Row, pw: string): Promise<boolean> {
    const got = unb64(await pwHash(pw, unb64(a.s), a.it || PW_IT)), want = unb64(a.h);
    return got.length === want.length && crypto.subtle.timingSafeEqual(got, want);
}
async function pwMake(pw: string): Promise<{ h: string; s: string; it: number }> {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    return { h: await pwHash(pw, salt, PW_IT), s: b64(salt), it: PW_IT };
}

/** Gmail ignores dots and anything after + in the name part, and googlemail.com is the same as gmail.com */
export function normGmail(em: unknown): string {
    const e = String(em || '').trim().toLowerCase();
    if (!GMAIL_RE.test(e)) return '';
    const local = e.split('@')[0]!;
    return local.split('+')[0]!.replace(/\./g, '') + '@gmail.com';
}
const pwBad = (p: unknown): string => typeof p !== 'string' || p.length < 6 ? 'Passwords need at least 6 characters' : p.length > 72 ? 'That password is too long' : '';
export const userBad = (u: string): string => !USER_RE.test(u) ? 'Usernames are 3-16 letters, numbers or _' : nameIsBad(u) || /^wobbler\d*$/i.test(u) ? 'That username isn\'t allowed' : '';

/** the Google sign-in token says which Gmail signed in (Google checks the password, we check the token) */
async function googleEmail(env: Env, cred: unknown): Promise<string> {
    if (typeof cred !== 'string' || !cred || cred.length > 4096) return '';
    if (env.GOOGLE_TEST === '1' && cred.startsWith('test:')) return normGmail(cred.slice(5));   // local testing only
    if (!env.GOOGLE_CLIENT_ID) return '';
    try {
        const r = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(cred));
        if (!r.ok) return '';
        const j = await r.json<{ aud?: string; email?: string; email_verified?: boolean | string; exp?: string | number }>();
        if (j.aud !== env.GOOGLE_CLIENT_ID || !(j.email_verified === true || j.email_verified === 'true') || Number(j.exp) * 1000 < Date.now()) return '';
        return normGmail(j.email);
    } catch { return ''; }
}

// ---------- rows ----------
interface Row {
    lu: string; u: string; pid: string; h: string; s: string; it: number;
    em: string; emv: number; emn: string | null; rev: number; save: string;
    created: number; last: number; fails: number; lock_t: number;
    /** username review (names.ts): null for an account from before review started, which counts as approved */
    nst: string | null;
    /** the display name an admin locked this account to (names.ts), or null */
    lockn: string | null;
}

const getAcct = (db: D1Database, u: unknown): Promise<Row | null> =>
    typeof u === 'string' && USER_RE.test(u) ? db.prepare('SELECT a.*, n.st AS nst, l.name AS lockn FROM accounts a LEFT JOIN name_review n ON n.lu = a.lu LEFT JOIN name_lock l ON l.lu = a.lu WHERE a.lu = ?').bind(u.toLowerCase()).first<Row>() : Promise.resolve(null);

async function newToken(db: D1Database, lu: string): Promise<string> {
    const tok = randHex(24);
    await db.prepare('INSERT INTO sessions (th, lu, exp) VALUES (?, ?, ?)').bind(await sha(tok), lu, Date.now() + TOKEN_MS).run();
    return tok;
}

/** who a session token belongs to (null: logged out). Keeps the session fresh, writing at most once a day. */
export async function acctFromToken(db: D1Database, tok: unknown): Promise<Row | null> {
    if (typeof tok !== 'string' || !TOKEN_RE.test(tok)) return null;
    await ensureSchema(db);
    const th = await sha(tok);
    const r = await db.prepare('SELECT a.*, n.st AS nst, l.name AS lockn, s.exp AS sexp FROM sessions s JOIN accounts a ON a.lu = s.lu LEFT JOIN name_review n ON n.lu = a.lu LEFT JOIN name_lock l ON l.lu = a.lu WHERE s.th = ?').bind(th).first<Row & { sexp: number }>();
    const now = Date.now();
    if (!r || r.nst === 'no') return null;   // a rejected username is logged out
    if (r.sexp < now) { await db.prepare('DELETE FROM sessions WHERE th = ?').bind(th).run(); return null; }
    if (r.sexp - now < TOKEN_MS - DAY) await db.prepare('UPDATE sessions SET exp = ? WHERE th = ?').bind(now + TOKEN_MS, th).run();
    return r;
}

async function statsOf(db: D1Database, lu: string): Promise<Record<string, number>> {
    const { results } = await db.prepare('SELECT k, v FROM stats WHERE lu = ?').bind(lu).all<{ k: string; v: number }>();
    return Object.fromEntries(results.map(r => [r.k, r.v]));
}
function parseSave(s: string): Record<string, string> { try { const v: unknown = JSON.parse(s); return isObj(v) ? v as Record<string, string> : {}; } catch { return {}; } }
async function view(db: D1Database, a: Row): Promise<AccountView> {
    const [stats, wobux, owned] = await Promise.all([statsOf(db, a.lu), wobuxOf(db, a.lu), ownedOf(db, a.lu)]);
    return { u: a.u, pid: a.pid, em: a.em || '', emv: !!a.emv, rev: a.rev || 0, save: parseSave(a.save), stats, created: a.created, wobux, owned, ...(a.nst === 'wait' ? { review: true } : {}), ...(a.lockn ? { lock: a.lockn } : {}) };
}

/** saved progress: only allowed keys with text values. null when it's too big. */
function cleanSave(save: unknown): Record<string, string> | null {
    if (!isObj(save)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(save)) if (SAVE_KEY_RE.test(k) && typeof v === 'string') out[k] = v;
    return JSON.stringify(out).length <= MAX_SAVE ? out : null;
}

// ---------- rate limits ----------
// Counted in D1 so every isolate sees the same numbers. Only signups, wrong passwords and recovery
// tries write here, never normal play.
async function bump(db: D1Database, k: string, ms: number): Promise<number> {
    const now = Date.now();
    const r = await db.prepare(`INSERT INTO limits (k, t, n) VALUES (?1, ?2, 1)
        ON CONFLICT (k) DO UPDATE SET n = CASE WHEN ?2 - limits.t > ?3 THEN 1 ELSE limits.n + 1 END, t = CASE WHEN ?2 - limits.t > ?3 THEN ?2 ELSE limits.t END
        RETURNING n`).bind(k, now, ms).first<{ n: number }>();
    if (Math.random() < 0.05) await db.prepare('DELETE FROM limits WHERE t < ?').bind(now - DAY).run();
    return r?.n ?? 1;
}
async function count(db: D1Database, k: string, ms: number): Promise<number> {
    const r = await db.prepare('SELECT t, n FROM limits WHERE k = ?').bind(k).first<{ t: number; n: number }>();
    return r && Date.now() - r.t <= ms ? r.n : 0;
}
// a cheap per-isolate limit on everything, so a flood doesn't reach D1 at all
const burst = new Map<string, { t: number; n: number }>();
function burstHit(ip: string): boolean {
    const now = Date.now(); let r = burst.get(ip);
    if (!r || now - r.t > 10_000) { r = { t: now, n: 0 }; burst.set(ip, r); }
    if (burst.size > 5000) for (const [k, v] of burst) if (now - v.t > 60_000) burst.delete(k);
    return ++r.n > 80;
}

/** what one report may add to each stat, and how often (wins: once per game every 20 s; minutes: every ~4 min) */
const statGap = (k: string): number => k === 'wins' || k.startsWith('w_') ? 20_000 : k.startsWith('p_') ? 45_000 : k === 'mins' ? 230_000 : 3_000;

/** ask the World something (RPC); `fail` when it can't be reached */
async function world<T>(env: Env, f: (w: DurableObjectStub<import('./world').World>) => Promise<T>, fail: T): Promise<T> {
    try { return await f(env.WORLD.get(env.WORLD.idFromName('world'))); } catch (e) { console.warn('world call failed', e); return fail; }
}
/** the World counts the play still going on for this account, so its stat budgets are up to date (statcaps.ts) */
const flushPlay = (env: Env, lu: string): Promise<void> => world(env, (w) => w.flushPlay(lu), undefined);

// ---------- the API ----------
type Body = Record<string, unknown>;
type Res<N extends ApiName> = { ok: true } & Api[N]['res'];

/** `an` gets the events this request decides (analytics.ts): the caller sends them after the response */
export async function handleApi(req: Request, env: Env, name: string, an: Analytics = noAnalytics): Promise<Response> {
    const ip = ipOf(req), db = env.DB;
    const err = (e: string): Response => json({ ok: false, e });
    const ok = <N extends ApiName>(_n: N, body: Api[N]['res']): Response => json({ ok: true, ...body } satisfies Res<N>);
    // (the casino has its own limit per account: a Plinko drop or a slot spin is one request)
    if (!name.startsWith('cz') && burstHit(ip)) return err('Slow down a little');
    let b: Body = {};
    if (req.method === 'POST') {
        const txt = await req.text();
        if (txt.length > MAX_SAVE + 4096) return err('Too big');
        try { const v: unknown = JSON.parse(txt || '{}'); b = isObj(v) ? v : {}; } catch { return err('Bad request'); }
    } else if (req.method === 'GET') b = Object.fromEntries(new URL(req.url).searchParams);
    else return json({ ok: false, e: 'Use GET or POST' }, 405);
    await ensureSchema(db);
    const auth = (): Promise<Row | null> => acctFromToken(db, b.tok);

    switch (name) {
        case 'config': return ok('config', { google: env.GOOGLE_CLIENT_ID || '' });
        case 'signup': {
            const u = String(b.u ?? '').trim(), p = b.p;
            const bad = userBad(u) || pwBad(p); if (bad) return err(bad);
            if (b.agree !== true) return err(NAME_MSG.mustAgree);
            if (await bump(db, 'signup:' + ip, 3600_000) > 8) return err('Too many new accounts from here · try again later');
            if (await getAcct(db, u) || await nameReserved(db, u.toLowerCase())) return err('That username is taken');
            let em = '';
            if (b.em) { em = String(b.em).trim().toLowerCase(); if (!normGmail(em)) return err('Only Gmail addresses (@gmail.com) work for recovery'); }
            const save = cleanSave(b.save); if (save === null) return err('Your saved data is too big');
            const pw = await pwMake(p as string), now = Date.now(), lu = u.toLowerCase();
            try {
                await db.batch([
                    db.prepare('INSERT INTO accounts (lu, u, pid, h, s, it, em, emv, rev, save, created, last) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?, ?)')
                        .bind(lu, u, randHex(10), pw.h, pw.s, pw.it, em, JSON.stringify(save), now, now),
                    nameAdd(db, lu, u, now, reviewOn(env)),   // waits for an admin, and remembers they agreed to the rules
                ]);
            } catch { return err('That username is taken'); }
            const a = (await getAcct(db, u))!;
            an.capture(a.pid, 'account_created', { recovery_email: !!em });
            return ok('signup', { tok: await newToken(db, lu), acct: await view(db, a) });
        }
        case 'login': {
            const u = String(b.u ?? '').trim();
            if (await count(db, 'fail:' + ip, LOCK_MS) >= IP_FAILS) return err('Too many wrong passwords from here · wait 10 minutes');
            const a = await getAcct(db, u);
            if (!a || typeof b.p !== 'string') { await bump(db, 'fail:' + ip, LOCK_MS); return err('Wrong username or password'); }
            const now = Date.now();
            if (a.lock_t > now) return err(`This account is locked for ${Math.ceil((a.lock_t - now) / 60000)} minutes after too many wrong passwords`);
            if (!(await pwCheck(a, b.p))) {
                await bump(db, 'fail:' + ip, LOCK_MS);
                let fails = (a.fails || 0) + 1, lock = 0;
                if (fails >= FAILS) { lock = now + LOCK_MS; fails = 0; }
                await db.prepare('UPDATE accounts SET fails = ?, lock_t = ? WHERE lu = ?').bind(fails, lock, a.lu).run();
                return err(lock ? 'Too many wrong passwords · this account is locked for 10 minutes' : 'Wrong username or password');
            }
            if (a.nst === 'no') return err(NAME_MSG.rejectedLogin);
            await db.prepare('UPDATE accounts SET fails = 0, lock_t = 0, last = ? WHERE lu = ?').bind(now, a.lu).run();
            an.capture(a.pid, 'account_login', { days_since_last: Math.floor((now - a.last) / 86_400_000) });
            return ok('login', { tok: await newToken(db, a.lu), acct: await view(db, a) });
        }
        case 'me': {
            const a = await auth(); if (!a) return err('Logged out');
            const now = Date.now();
            if (now - a.last > 3600_000) await db.prepare('UPDATE accounts SET last = ? WHERE lu = ?').bind(now, a.lu).run();
            return ok('me', { acct: await view(db, a) });
        }
        case 'logout': {
            if (typeof b.tok === 'string' && TOKEN_RE.test(b.tok)) await db.prepare('DELETE FROM sessions WHERE th = ?').bind(await sha(b.tok)).run();
            return ok('logout', {});
        }
        case 'save': {
            const a = await auth(); if (!a) return err('Logged out');
            const save = cleanSave(b.save); if (save === null) return err('Your saved data is too big');
            const r = await db.prepare('UPDATE accounts SET save = ?, rev = rev + 1 WHERE lu = ? RETURNING rev').bind(JSON.stringify(save), a.lu).first<{ rev: number }>();
            return ok('save', { rev: r?.rev ?? a.rev + 1 });
        }
        case 'stat': {
            const a = await auth(); if (!a) return err('Logged out');
            const add = isObj(b.add) ? b.add : {}, now = Date.now(), want: [string, number][] = [];
            for (const [k, v0] of Object.entries(add)) {
                const cap = STAT_CAP[k]; if (!cap) continue;
                const v = Math.floor(Number(v0)); if (!(v > 0)) continue;
                want.push([k, Math.min(v, cap)]);
            }
            if (!want.length) return ok('stat', { stats: await statsOf(db, a.lu) });
            // a stat only grows as fast as the time the World saw this account playing (statcaps.ts): count the
            // play still going on first, then take from the budget
            await flushPlay(env, a.lu);
            const left = await budgetOf(db, a.lu, want.map(([k]) => k));
            const fit = (list: [string, number][]): [string, number, number][] =>
                list.map(([k, v]): [string, number, number] => [k, Math.min(v, left[k] ?? 0), statGap(k)]).filter(([, v]) => v > 0);
            // a win counts toward `wins` only alongside a win of a game in the same report
            const accepted = await takeBudget(db, a.lu, fit(want.filter(([k]) => k !== 'wins')), now);
            if (Object.keys(accepted).some((k) => k.startsWith('w_'))) Object.assign(accepted, await takeBudget(db, a.lu, fit(want.filter(([k]) => k === 'wins')), now));
            const q = Object.entries(accepted).map(([k, v]) => db.prepare(`INSERT INTO stats (lu, k, v, t) VALUES (?1, ?2, ?3, ?4)
                ON CONFLICT (lu, k) DO UPDATE SET v = stats.v + excluded.v, t = excluded.t`).bind(a.lu, k, v, now));
            if (!q.length) return ok('stat', { stats: await statsOf(db, a.lu) });
            await db.batch(q);
            await recordWeekly(db, a.lu, accepted, now);   // this week's featured boards (weekly.ts)
            // daily challenges move with what was accepted
            const r = await advance(db, a.lu, accepted, now);
            if (r.got) an.capture(a.pid, 'challenges_paid', { wobux: r.got.n, why: r.got.lines.map((l) => l.why).join(', '), streak: r.d.streak });
            // Wobble Pass XP: matches and wins, and each daily challenge just done (pass.ts)
            const xp = xpForStats(accepted, XP.match, XP.win) + (r.got ? r.got.lines.length * XP.challenge : 0);
            const px = xp ? await addXp(db, a.lu, xp, now) : undefined;
            return ok('stat', { stats: await statsOf(db, a.lu), daily: r.d, ...(px !== undefined ? { px } : {}), ...(r.got ? { got: r.got, wobux: await wobuxOf(db, a.lu) } : {}) });
        }
        case 'lbweek': {
            const a = b.tok ? await auth() : null;
            return ok('lbweek', { v: await weekView(db, a ? a.lu : null) });
        }
        case 'lbprizes': {
            const a = await auth(); if (!a) return err('Logged out');
            const got = await newPrizes(db, a.lu);
            return ok('lbprizes', { got, wobux: got.length ? await wobuxOf(db, a.lu) : 0 });
        }
        case 'lb': {
            const k = typeof b.k === 'string' && LB_KEYS.includes(b.k) ? b.k : 'wins';
            if (k === 'wobux') return ok('lb', { k, ...(await wobuxBoard(db, b.tok ? await auth() : null)) });
            // usernames still waiting for an admin (or rejected) stay off the boards
            const { results } = await db.prepare(`SELECT a.u AS u, s.v AS v FROM stats s JOIN accounts a ON a.lu = s.lu LEFT JOIN name_review n ON n.lu = a.lu WHERE s.k = ? AND s.v > 0 AND ${NAME_SHOWN} ORDER BY s.v DESC, s.t ASC LIMIT ?`)
                .bind(k, LB_SIZE).all<{ u: string; v: number }>();
            let mine: Api['lb']['res']['mine'] = null;
            const a = b.tok ? await auth() : null;
            if (a) {
                const s = await db.prepare('SELECT v, t FROM stats WHERE lu = ? AND k = ?').bind(a.lu, k).first<{ v: number; t: number }>();
                let rank = 0;
                if (s && s.v > 0) {
                    const r = await db.prepare(`SELECT COUNT(*) AS n FROM stats s LEFT JOIN name_review n ON n.lu = s.lu WHERE s.k = ? AND (s.v > ? OR (s.v = ? AND s.t < ?)) AND ${NAME_SHOWN}`).bind(k, s.v, s.v, s.t).first<{ n: number }>();
                    rank = (r?.n ?? 0) + 1;
                }
                mine = { u: a.u, v: s?.v ?? 0, rank };
            }
            return ok('lb', { k, list: results.map(r => [r.u, r.v] as [string, number]), mine });
        }
        case 'password': {
            const a = await auth(); if (!a) return err('Logged out');
            if (!(await pwCheck(a, String(b.old ?? '')))) return err('Your current password is wrong');
            const bad = pwBad(b.p); if (bad) return err(bad);
            const pw = await pwMake(b.p as string);
            await db.prepare('UPDATE accounts SET h = ?, s = ?, it = ? WHERE lu = ?').bind(pw.h, pw.s, pw.it, a.lu).run();
            return ok('password', {});
        }
        case 'email': {
            const a = await auth(); if (!a) return err('Logged out');
            if (!b.em && !b.cred) {   // remove it
                await db.prepare('UPDATE accounts SET em = \'\', emv = 0, emn = NULL WHERE lu = ?').bind(a.lu).run();
                return ok('email', { acct: await view(db, (await getAcct(db, a.u))!) });
            }
            if (b.cred) {
                const n = await googleEmail(env, b.cred);
                if (!n) return err('Google sign-in didn\'t work, or that isn\'t a Gmail account');
                const owner = await db.prepare('SELECT lu FROM accounts WHERE emn = ?').bind(n).first<{ lu: string }>();
                if (owner && owner.lu !== a.lu) return err('That Gmail already protects another account');
                await db.prepare('UPDATE accounts SET em = ?, emv = 1, emn = ? WHERE lu = ?').bind(n, n, a.lu).run();
            } else {
                const em = String(b.em).trim().toLowerCase();
                if (!normGmail(em)) return err('Only Gmail addresses (@gmail.com) work');
                if (env.GOOGLE_CLIENT_ID) return err('Verify it with Google instead');
                await db.prepare('UPDATE accounts SET em = ?, emv = 0, emn = NULL WHERE lu = ?').bind(em, a.lu).run();
            }
            return ok('email', { acct: await view(db, (await getAcct(db, a.u))!) });
        }
        case 'recover': {
            if (await bump(db, 'recover:' + ip, 3600_000) > 12) return err('Too many tries · try again later');
            const n = await googleEmail(env, b.cred);
            if (!n) return err(env.GOOGLE_CLIENT_ID ? 'Google sign-in didn\'t work, or that isn\'t a Gmail account' : 'Password recovery isn\'t set up on this server yet · ask an admin');
            const a = await db.prepare('SELECT * FROM accounts WHERE emn = ? AND emv = 1').bind(n).first<Row>();
            if (!a) return err('No account is protected by that Gmail');
            if (!b.p) return ok('recover', { u: a.u });   // first step: tells you which account it is
            const bad = pwBad(b.p); if (bad) return err(bad);
            const pw = await pwMake(b.p as string);
            await db.prepare('UPDATE accounts SET h = ?, s = ?, it = ?, fails = 0, lock_t = 0, last = ? WHERE lu = ?').bind(pw.h, pw.s, pw.it, Date.now(), a.lu).run();
            return ok('recover', { tok: await newToken(db, a.lu), acct: await view(db, a) });
        }
        // the community center (community.ts)
        case 'board': {
            const a = b.tok ? await auth() : null;
            return ok('board', await board(db, a ? a.lu : null));
        }
        case 'suggest': {
            const a = await auth(); if (!a) return err('Make an account to use the suggestion box');
            if (a.nst === 'wait') return err(NAME_MSG.noSuggest);
            const r = await suggest(db, a, b.text, () => bump(db, 'suggest:' + a.lu, DAY));
            if (!r.e) an.capture(a.pid, 'suggestion_sent', { length: String(b.text ?? '').length });
            return r.e ? err(r.e) : ok('suggest', { pending: r.pending });
        }
        case 'vote': {
            const a = await auth(); if (!a) return err('Make an account to vote');
            const on = b.on !== false;
            const r = await vote(db, a.lu, b.id, on);
            if (!r.e) an.capture(a.pid, 'suggestion_voted', { suggestion: Number(b.id), on, votes: r.votes });
            return r.e ? err(r.e) : ok('vote', { id: Number(b.id), votes: r.votes, on });
        }
        // daily challenges (challenges.ts)
        case 'daily': {
            const a = await auth(); if (!a) return err('Make an account to do daily challenges');
            return ok('daily', { d: await dailyState(db, a.lu) });
        }
        // the avatar shop (shop.ts)
        case 'buy': {
            const a = await auth(); if (!a) return err('Make an account to buy items');
            const r = await buy(db, a.lu, b.item);
            if (!('e' in r)) { const it = SHOP.get(String(b.item)); an.capture(a.pid, 'shop_item_bought', { item: String(b.item), slot: it?.slot, tier: it?.tier, price: it?.price }); }
            return 'e' in r ? err(r.e) : ok('buy', { acct: await view(db, a) });
        }
        // timed events (shared/events.ts): anyone may ask
        case 'events': return ok('events', { list: await eventViews(db), now: Date.now() });
        // Wobble Gum's premium eggs (premium.ts): buy and hatch, what's still waiting for the game, and what it has saved
        case 'gegg': {
            const a = await auth(); if (!a) return err('Make a free account to buy premium eggs');
            const r = await buyPremium(db, a.lu, b.egg, b.n, parseSave(a.save));
            if (!('e' in r)) an.capture(a.pid, 'premium_egg_bought', { egg: String(b.egg), n: r.pets.length, wobux_left: r.wobux });
            return 'e' in r ? err(r.e) : ok('gegg', { pets: r.pets, wobux: r.wobux });
        }
        case 'gwait': {
            const a = await auth(); if (!a) return err('Logged out');
            return ok('gwait', { pets: await waitingHatches(db, a.lu) });
        }
        case 'ggot': {
            const a = await auth(); if (!a) return err('Logged out');
            await hatchesGot(db, a.lu, b.ids);
            return ok('ggot', {});
        }
        // daily login rewards (rewards.ts): without `claim` it only says where the streak stands
        case 'reward': {
            const a = await auth(); if (!a) return err('Make an account to collect daily rewards');
            // supporters' daily login rewards are worth double (shared/reward.ts SUPPORTER_DAILY_X)
            const x = levelOf(supTagOf(await supRowOf(db, a.lu), Date.now())) >= 1 ? SUPPORTER_DAILY_X : 1;
            if (b.claim !== true) return ok('reward', { v: await rewardState(db, a.lu, Date.now(), x), got: 0 });
            const r = await claimReward(db, a.lu, Date.now(), x);
            if (r.got) { an.capture(a.pid, 'daily_reward_claimed', { wobux: r.got, streak_day: r.v.day, x }); await addXp(db, a.lu, XP.login); }
            return ok('reward', { v: r.v, got: r.got, acct: r.got ? await view(db, a) : undefined });
        }
        // the Wobble Pass (pass.ts): where it stands, or (claim) claim a level's reward or everything ready
        case 'pass': {
            const a = await auth(); if (!a) return err('Make an account to level up the Wobble Pass');
            if (b.claim !== true) return ok('pass', { v: await passView(db, a.lu) });
            const r = await claimPass(db, a.lu, { lv: b.lv, track: b.track });
            if ('e' in r) return err(r.e);
            if (r.got.length) an.capture(a.pid, 'pass_claimed', { n: r.got.length, prem: r.got.filter((g) => g.track === 'prem').length, season: r.v.season });
            return ok('pass', { v: r.v, got: r.got, ...(r.got.length ? { acct: await view(db, a) } : {}) });
        }
        // ---------- the casino (casino.ts) ----------
        case 'casinoboard': return ok('casinoboard', { b: await casinoBoard(db) });
        case 'support': {   // the Supporters screen: the fund, the Wall of Thanks and (with a token) my own support
            const a = b.tok ? await auth() : null;
            return ok('support', { v: await supportView(db, a ? a.lu : null, Date.now()) });
        }
        case 'supTicket': {   // a support ticket: paid in cash, in person, at a time an admin is free
            const a = await auth(); if (!a) return err('Make a free account to become a supporter');
            if (a.nst === 'wait') return err('Your username is still waiting for a yes from an admin. You can make a ticket once it\'s approved');
            const r = await makeTicket(db, a.lu, { tier: b.tier, months: b.months, for: b.for, anon: b.anon, slot: b.slot, note: b.note }, Date.now());
            if ('e' in r) return err(r.e);
            an.capture(a.pid, 'support_ticket_made', { tier: r.tier, cents: r.cents, gift: !!r.for, slot: !!r.slot });
            return ok('supTicket', { t: r });
        }
        case 'supGift': {   // Wobble Premium's daily present: where it stands, or (open) open it
            const a = await auth(); if (!a) return err('Make a free account to become a supporter');
            if (b.open !== true) return ok('supGift', { v: await presentState(db, a.lu) });
            const r = await openPresent(db, a.lu);
            if ('e' in r) return err(r.e);
            an.capture(a.pid, 'premium_present_opened', { item: r.item ?? '', streak: r.v.streak });
            return ok('supGift', { v: r.v, item: r.item, acct: r.item ? await view(db, a) : undefined });
        }
        case 'supTicketSet': {
            const a = await auth(); if (!a) return err('Log in again');
            const r = await changeTicket(db, a.lu, Math.trunc(Number(b.id)), b, Date.now());
            return 'e' in r ? err(r.e) : ok('supTicketSet', { t: r });
        }
        case 'cz': case 'czx': case 'czslot': case 'czplinko': case 'czmines': case 'czsit': case 'czstand': {
            const a = await auth(); if (!a) return err('Make an account to play at the casino');
            if (casinoBusy(a.lu)) return err('Slow down a little');
            switch (name) {
                // a new page pays back a table left behind, but never one the World is still dealing me in at
                case 'cz': return ok('cz', { v: await casinoState(db, a.lu, b.settle === true && !(await world(env, (w) => w.tableHeld(a.lu), true))) });
                case 'czx': {
                    const r = await exchange(db, a.lu, b.dir, b.n); if ('e' in r) return err(r.e);
                    an.capture(a.pid, b.dir === 'in' ? 'casino_credits_bought' : 'casino_credits_cashed', { wobux: Number(b.n) });
                    return ok('czx', { v: r.v });
                }
                case 'czslot': {
                    const r = await slotSpin(db, a.lu, b.m, b.bet); if ('e' in r) return err(r.e);
                    const bet = Number(b.bet);
                    an.capture(a.pid, 'casino_played', { game: 'slots', machine: Number(b.m), bet, pay: r.pay, net: r.pay - bet, won: r.pay > bet });
                    return ok('czslot', { stops: r.stops, pay: r.pay, v: r.v });
                }
                case 'czplinko': {
                    const r = await plinkoDrop(db, a.lu, b.risk, b.bet, b.n); if ('e' in r) return err(r.e);
                    const bet = Number(b.bet) * r.drops.length, pay = r.drops.reduce((t, d) => t + d.pay, 0);
                    an.capture(a.pid, 'casino_played', { game: 'plinko', risk: String(b.risk), balls: r.drops.length, bet, pay, net: pay - bet, won: pay > bet });
                    return ok('czplinko', { drops: r.drops, v: r.v });
                }
                case 'czmines': {
                    const r = b.a === 'start' ? await minesStart(db, a.lu, b.bet, b.n) : b.a === 'pick' ? await minesPick(db, a.lu, b.i)
                        : b.a === 'cash' ? await minesCash(db, a.lu) : await minesGet(db, a.lu);
                    if ('e' in r) return err(r.e);
                    if (b.a === 'start' && r.r) an.capture(a.pid, 'casino_mines_started', { bet: r.r.bet, mines: r.r.mines });
                    if (r.end && b.a !== 'get') an.capture(a.pid, 'casino_played', { game: 'mines', pay: r.end.pay, gems: popcount(r.end.picks), hit_mine: r.end.hit >= 0, won: r.end.pay > 0 });
                    return ok('czmines', { r: r.r, end: r.end, v: r.v });
                }
                case 'czsit': {
                    await world(env, (w) => w.tableRelease(a.lu), 0); const r = await tableSit(db, a.lu, b.g); if ('e' in r) return err(r.e);
                    an.capture(a.pid, 'casino_table_sat', { game: String(b.g), buy_in: r.v.esc });
                    return ok('czsit', { v: r.v });
                }
                // the World pays out the stack it dealt me; then anything it no longer held pays back what it kept
                default: {
                    const paid = await world(env, (w) => w.tableRelease(a.lu), 0); const r = await tableStand(db, a.lu, b.g); if ('e' in r) return err(r.e);
                    an.capture(a.pid, 'casino_table_left', { game: String(b.g), back: paid + r.back });
                    return ok('czstand', { back: paid + r.back, v: r.v });
                }
            }
        }
    }
    return json({ ok: false, e: 'Unknown request' }, 404);
}

/** how many bits are set (gems found in a Mines round) */
function popcount(n: number): number { let c = 0; for (let v = n >>> 0; v; v &= v - 1) c++; return c; }

// ---------- for the admin panel ----------
/** the admin panel's account numbers. A handful of small queries, only when an admin opens the analytics. */
export async function adminAccountStats(db: D1Database, now: number): Promise<NonNullable<AdminStats['accounts']>> {
    await ensureSchema(db);
    const DAY_MS = 86_400_000, from = Math.floor(now / DAY_MS) * DAY_MS - 13 * DAY_MS;
    const [counts, byDay, wins, top] = await db.batch([
        db.prepare(`SELECT (SELECT COUNT(*) FROM accounts) AS total,
            (SELECT COUNT(*) FROM accounts WHERE last >= ?1) AS a1, (SELECT COUNT(*) FROM accounts WHERE last >= ?2) AS a7,
            (SELECT COUNT(*) FROM accounts WHERE last >= ?3) AS a30, (SELECT COUNT(*) FROM sessions WHERE exp > ?4) AS logins,
            (SELECT COALESCE(SUM(v), 0) FROM stats WHERE k = 'mins') AS mins`).bind(now - DAY_MS, now - 7 * DAY_MS, now - 30 * DAY_MS, now),
        db.prepare(`SELECT date(created / 1000, 'unixepoch') AS day, COUNT(*) AS n FROM accounts WHERE created >= ? GROUP BY day`).bind(from),
        db.prepare(`SELECT k, SUM(v) AS n FROM stats WHERE substr(k, 1, 2) = 'w_' GROUP BY k`),
        db.prepare(`SELECT a.u AS u, s.v AS v FROM stats s JOIN accounts a ON a.lu = s.lu WHERE s.k = 'mins' AND s.v > 0 ORDER BY s.v DESC LIMIT 5`),
    ]) as [D1Result<{ total: number; a1: number; a7: number; a30: number; logins: number; mins: number }>, D1Result<{ day: string; n: number }>, D1Result<{ k: string; n: number }>, D1Result<{ u: string; v: number }>];
    const c = counts.results[0]!;
    const made = new Map(byDay.results.map(r => [r.day, r.n]));
    const newByDay = Array.from({ length: 14 }, (_, i) => { const day = new Date(from + i * DAY_MS).toISOString().slice(0, 10); return { day, n: made.get(day) ?? 0 }; });
    return {
        total: c.total, newByDay, active1d: c.a1, active7d: c.a7, active30d: c.a30, logins: c.logins,
        hours: Math.round(c.mins / 6) / 10,
        winsByGame: Object.fromEntries(wins.results.map(r => [r.k.slice(2), r.n])),
        top: top.results.map(r => ({ u: r.u, hours: Math.round(r.v / 6) / 10 })),
    };
}
export async function adminAccount(db: D1Database, u: string): Promise<{ u: string; em: string; emv: boolean; created: number; last: number; locked: boolean } | null> {
    await ensureSchema(db);
    const a = await getAcct(db, u); if (!a) return null;
    return { u: a.u, em: a.em || '', emv: !!a.emv, created: a.created, last: a.last, locked: a.lock_t > Date.now() };
}
/** '' when it worked, else what went wrong */
export async function adminResetPassword(db: D1Database, u: string, p: string): Promise<string> {
    await ensureSchema(db);
    const a = await getAcct(db, u); if (!a) return 'No account called that';
    const bad = pwBad(p); if (bad) return bad;
    const pw = await pwMake(p);
    await db.prepare('UPDATE accounts SET h = ?, s = ?, it = ?, fails = 0, lock_t = 0 WHERE lu = ?').bind(pw.h, pw.s, pw.it, a.lu).run();
    return '';
}
