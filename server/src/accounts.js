// Accounts: usernames + passwords, sessions, saved progress, stats and leaderboards, Gmail recovery.
//
// Everything lives in the World Durable Object's storage:
//   acct:<username lowercased>  -> the account (password hash + salt, player key, Gmail, saved progress, stats)
//   tok:<sha256 of a token>     -> { u, exp }: a login session (the browser keeps the token)
//   em:<normalised gmail>       -> username: only for Gmails that were verified with Google (recovery looks it up)
//   lb                          -> leaderboards: the top 50 for each stat
//
// Passwords are never stored: only a salted PBKDF2-SHA256 hash. A forgotten password is reset by signing
// in with Google to the verified Gmail on the account (needs GOOGLE_CLIENT_ID), or by an admin.
// Guests have no account: they can play, but they can't chat, pick a name, add friends or get on the boards.
import { nameIsBad } from './filter.js';

export const USER_RE = /^[A-Za-z0-9_]{3,16}$/;
const GMAIL_RE = /^[a-z0-9][a-z0-9.+_-]{0,63}@(gmail|googlemail)\.com$/;
const PW_IT = 30000;                           // PBKDF2 rounds (kept per account so it can be raised later)
const TOKEN_MS = 120 * 24 * 3600 * 1000;       // a login lasts 120 days from the last visit
const MAX_SAVE = 64 * 1024;                    // saved progress per account (JSON characters)
const SAVE_KEY_RE = /^(wobbleTown\.[A-Za-z0-9_.]{1,40}|wt_brawl_cfg)$/;
const LB_N = 50;
const FAILS = 6, LOCK_MS = 10 * 60 * 1000;     // wrong passwords before an account is locked for 10 minutes
export const STAT_GAMES = ['brawl', 'kart', 'arena', 'soccer', 'prop', 'camo', 'cards', 'smash', 'wings', 'beds'];
// the most one report may add (a match can't give more than this)
const STAT_CAP = { wins: 1, kills: 60, beds: 4, mins: 15, ...Object.fromEntries(STAT_GAMES.map(g => ['w_' + g, 1])) };
export const LB_KEYS = Object.keys(STAT_CAP);

const enc = new TextEncoder();
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const hex = (buf) => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const sha = async (s) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
async function pwHash(pw, salt, it) {
    const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
    return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: it }, key, 256));
}
async function pwCheck(a, pw) {
    const got = unb64(await pwHash(pw, unb64(a.s), a.it || PW_IT)), want = unb64(a.h);
    return got.length === want.length && crypto.subtle.timingSafeEqual(got, want);
}
async function pwSet(a, pw) { const salt = crypto.getRandomValues(new Uint8Array(16)); a.s = b64(salt); a.it = PW_IT; a.h = await pwHash(pw, salt, PW_IT); }
// Gmail ignores dots and anything after + in the name part, and googlemail.com is the same as gmail.com
export function normGmail(em) {
    em = String(em || '').trim().toLowerCase();
    if (!GMAIL_RE.test(em)) return '';
    const [local] = em.split('@');
    return local.split('+')[0].replace(/\./g, '') + '@gmail.com';
}
const pwBad = (p) => typeof p !== 'string' || p.length < 6 ? 'Passwords need at least 6 characters' : p.length > 72 ? 'That password is too long' : '';
const userBad = (u) => !USER_RE.test(u || '') ? 'Usernames are 3-16 letters, numbers or _' : nameIsBad(u) || /^wobbler\d*$/i.test(u) ? 'That username isn\'t allowed' : '';

// the Google sign-in token says which Gmail signed in (Google checks the password, we check the token)
async function googleEmail(env, cred) {
    if (typeof cred !== 'string' || !cred || cred.length > 4096) return '';
    if (env.GOOGLE_TEST === '1' && cred.startsWith('test:')) return normGmail(cred.slice(5));   // local testing only
    if (!env.GOOGLE_CLIENT_ID) return '';
    try {
        const r = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(cred));
        if (!r.ok) return '';
        const j = await r.json();
        if (j.aud !== env.GOOGLE_CLIENT_ID || !(j.email_verified === true || j.email_verified === 'true') || Number(j.exp) * 1000 < Date.now()) return '';
        return normGmail(j.email);
    } catch (e) { return ''; }
}

// ---------- storage ----------
const S = (w) => w.ctx.storage;
const getAcct = (w, u) => typeof u === 'string' && USER_RE.test(u) ? S(w).get('acct:' + u.toLowerCase()) : Promise.resolve(null);
const putAcct = (w, a) => S(w).put('acct:' + a.u.toLowerCase(), a);
async function newToken(w, a) {
    const tok = hex(crypto.getRandomValues(new Uint8Array(24)));
    await S(w).put('tok:' + await sha(tok), { u: a.u.toLowerCase(), exp: Date.now() + TOKEN_MS });
    return tok;
}
export async function acctFromToken(w, tok) {
    if (typeof tok !== 'string' || !/^[0-9a-f]{48}$/.test(tok)) return null;
    const key = 'tok:' + await sha(tok), t = await S(w).get(key);
    if (!t) return null;
    if (t.exp < Date.now()) { await S(w).delete(key); return null; }
    const a = await S(w).get('acct:' + t.u);
    if (!a) { await S(w).delete(key); return null; }
    if (t.exp - Date.now() < TOKEN_MS - 24 * 3600 * 1000) { t.exp = Date.now() + TOKEN_MS; S(w).put(key, t); }   // keep it fresh (once a day)
    return a;
}
const view = (w, a) => ({ u: a.u, pid: a.pid, em: a.em || '', emv: !!a.emv, rev: a.rev || 0, save: a.save || {}, stats: a.stats || {}, created: a.created, google: !!w.env.GOOGLE_CLIENT_ID });
async function lbGet(w) { if (!w.lb) w.lb = (await S(w).get('lb')) || {}; return w.lb; }
async function lbUpdate(w, a, keys) {
    const lb = await lbGet(w), lu = a.u.toLowerCase();
    for (const k of keys) {
        const v = a.stats[k] || 0, L = lb[k] = (lb[k] || []).filter(e => e[0].toLowerCase() !== lu);
        if (v > 0 && (L.length < LB_N || v > L[L.length - 1][1])) { L.push([a.u, v]); L.sort((x, y) => y[1] - x[1]); L.length = Math.min(L.length, LB_N); }
    }
    S(w).put('lb', lb);
}
function cleanSave(save) {
    if (!save || typeof save !== 'object' || Array.isArray(save)) return {};
    const out = {};
    for (const [k, v] of Object.entries(save)) if (SAVE_KEY_RE.test(k) && typeof v === 'string') out[k] = v;
    return JSON.stringify(out).length <= MAX_SAVE ? out : null;
}
// a few requests per address per window
function limited(w, ip, kind, max, ms) {
    w.apiRates = w.apiRates || new Map();
    const key = kind + ':' + ip, now = Date.now(); let r = w.apiRates.get(key);
    if (!r || now - r.t > ms) { r = { t: now, n: 0 }; w.apiRates.set(key, r); }
    if (w.apiRates.size > 5000) for (const [k, v] of w.apiRates) if (now - v.t > 3600000) w.apiRates.delete(k);
    return ++r.n > max;
}

// ---------- the API (POST /api/<what> with a JSON body; GET /api/config and /api/lb also work) ----------
export async function handleApi(w, req, url, json) {
    const ip = req.headers.get('CF-Connecting-IP') || 'local', what = url.pathname.slice(5);
    if (limited(w, ip, 'all', 80, 10000)) return json({ ok: false, e: 'Slow down a little' });
    let b = {};
    if (req.method === 'POST') { const txt = await req.text(); if (txt.length > MAX_SAVE + 4096) return json({ ok: false, e: 'Too big' }); try { b = JSON.parse(txt || '{}') || {}; } catch (e) { return json({ ok: false, e: 'Bad request' }); } }
    else b = Object.fromEntries(url.searchParams);
    const err = (e) => json({ ok: false, e });
    const auth = async () => acctFromToken(w, b.tok);

    switch (what) {
        case 'config': return json({ ok: true, google: w.env.GOOGLE_CLIENT_ID || '' });
        case 'signup': {
            const u = String(b.u || '').trim(), p = b.p;
            const bad = userBad(u) || pwBad(p); if (bad) return err(bad);
            if (limited(w, ip, 'signup', 8, 3600000)) return err('Too many new accounts from here · try again later');
            if (await getAcct(w, u)) return err('That username is taken');
            let em = '';
            if (b.em) { em = String(b.em).trim().toLowerCase(); if (!normGmail(em)) return err('Only Gmail addresses (@gmail.com) work for recovery'); }
            const save = cleanSave(b.save); if (save === null) return err('Your saved data is too big');
            const a = { u, pid: hex(crypto.getRandomValues(new Uint8Array(10))), em, emv: false, rev: 1, save, stats: {}, statT: {}, created: Date.now(), last: Date.now(), fails: 0, lockT: 0 };
            await pwSet(a, p);
            await putAcct(w, a);
            return json({ ok: true, tok: await newToken(w, a), acct: view(w, a) });
        }
        case 'login': {
            const u = String(b.u || '').trim();
            const fl = w.apiRates && w.apiRates.get('fail:' + ip);
            if (fl && Date.now() - fl.t < LOCK_MS && fl.n >= 15) return err('Too many wrong passwords from here · wait 10 minutes');
            const a = await getAcct(w, u);
            if (!a || typeof b.p !== 'string') { limited(w, ip, 'fail', 1e9, LOCK_MS); return err('Wrong username or password'); }
            if (a.lockT > Date.now()) return err(`This account is locked for ${Math.ceil((a.lockT - Date.now()) / 60000)} minutes after too many wrong passwords`);
            if (!(await pwCheck(a, b.p))) {
                limited(w, ip, 'fail', 1e9, LOCK_MS);
                a.fails = (a.fails || 0) + 1; if (a.fails >= FAILS) { a.lockT = Date.now() + LOCK_MS; a.fails = 0; }
                await putAcct(w, a);
                return err(a.lockT > Date.now() ? 'Too many wrong passwords · this account is locked for 10 minutes' : 'Wrong username or password');
            }
            a.fails = 0; a.lockT = 0; a.last = Date.now(); await putAcct(w, a);
            return json({ ok: true, tok: await newToken(w, a), acct: view(w, a) });
        }
        case 'me': { const a = await auth(); if (!a) return err('Logged out'); a.last = Date.now(); putAcct(w, a); return json({ ok: true, acct: view(w, a) }); }
        case 'logout': { if (typeof b.tok === 'string' && /^[0-9a-f]{48}$/.test(b.tok)) await S(w).delete('tok:' + await sha(b.tok)); return json({ ok: true }); }
        case 'save': {
            const a = await auth(); if (!a) return err('Logged out');
            const save = cleanSave(b.save); if (save === null) return err('Your saved data is too big');
            a.save = save; a.rev = (a.rev || 0) + 1; await putAcct(w, a);
            return json({ ok: true, rev: a.rev });
        }
        case 'stat': {
            const a = await auth(); if (!a) return err('Logged out');
            const add = b.add && typeof b.add === 'object' ? b.add : {}, now = Date.now(), changed = [];
            a.stats = a.stats || {}; a.statT = a.statT || {};
            for (const [k, v0] of Object.entries(add)) {
                const cap = STAT_CAP[k]; if (!cap) continue;
                const v = Math.floor(Number(v0)); if (!(v > 0)) continue;
                // wins: one per game every 20 seconds at most; minutes: one report every 4 minutes
                const gap = k === 'wins' || k.startsWith('w_') ? 20000 : k === 'mins' ? 230000 : 3000;
                if (now - (a.statT[k] || 0) < gap) continue;
                a.statT[k] = now; a.stats[k] = (a.stats[k] || 0) + Math.min(v, cap); changed.push(k);
            }
            if (changed.length) { await putAcct(w, a); await lbUpdate(w, a, changed); }
            return json({ ok: true, stats: a.stats });
        }
        case 'lb': {
            const k = LB_KEYS.includes(b.k) ? b.k : 'wins', lb = await lbGet(w), list = lb[k] || [];
            let mine = null;
            const a = b.tok ? await auth() : null;
            if (a) { const n = list.findIndex(e => e[0].toLowerCase() === a.u.toLowerCase()); mine = { u: a.u, v: (a.stats || {})[k] || 0, rank: n >= 0 ? n + 1 : 0 }; }
            return json({ ok: true, k, list, mine });
        }
        case 'password': {
            const a = await auth(); if (!a) return err('Logged out');
            if (!(await pwCheck(a, String(b.old || '')))) return err('Your current password is wrong');
            const bad = pwBad(b.p); if (bad) return err(bad);
            await pwSet(a, b.p); await putAcct(w, a);
            return json({ ok: true });
        }
        case 'email': {
            const a = await auth(); if (!a) return err('Logged out');
            const old = a.emv ? normGmail(a.em) : '';
            if (!b.em && !b.cred) {   // remove it
                if (old && (await S(w).get('em:' + old)) === a.u.toLowerCase()) await S(w).delete('em:' + old);
                a.em = ''; a.emv = false; await putAcct(w, a); return json({ ok: true, acct: view(w, a) });
            }
            let em = '', verified = false;
            if (b.cred) { em = await googleEmail(w.env, b.cred); if (!em) return err('Google sign-in didn\'t work, or that isn\'t a Gmail account'); verified = true; }
            else { em = String(b.em).trim().toLowerCase(); if (!normGmail(em)) return err('Only Gmail addresses (@gmail.com) work'); if (w.env.GOOGLE_CLIENT_ID) return err('Verify it with Google instead'); }
            const n = normGmail(em);
            if (verified) {
                const owner = await S(w).get('em:' + n);
                if (owner && owner !== a.u.toLowerCase()) return err('That Gmail already protects another account');
                if (old && old !== n && (await S(w).get('em:' + old)) === a.u.toLowerCase()) await S(w).delete('em:' + old);
                await S(w).put('em:' + n, a.u.toLowerCase());
            }
            a.em = em; a.emv = verified; await putAcct(w, a);
            return json({ ok: true, acct: view(w, a) });
        }
        case 'recover': {
            if (limited(w, ip, 'recover', 12, 3600000)) return err('Too many tries · try again later');
            const n = await googleEmail(w.env, b.cred);
            if (!n) return err(w.env.GOOGLE_CLIENT_ID ? 'Google sign-in didn\'t work, or that isn\'t a Gmail account' : 'Password recovery isn\'t set up on this server yet · ask an admin');
            const lu = await S(w).get('em:' + n), a = lu ? await S(w).get('acct:' + lu) : null;
            if (!a || !a.emv || normGmail(a.em) !== n) return err('No account is protected by that Gmail');
            if (!b.p) return json({ ok: true, u: a.u });   // first step: tells you which account it is
            const bad = pwBad(b.p); if (bad) return err(bad);
            await pwSet(a, b.p); a.fails = 0; a.lockT = 0; a.last = Date.now(); await putAcct(w, a);
            return json({ ok: true, tok: await newToken(w, a), acct: view(w, a) });
        }
    }
    return json({ ok: false, e: 'Unknown request' }, 404);
}

// ---------- for the admin panel ----------
export async function adminAccount(w, u) {
    const a = await getAcct(w, u); if (!a) return null;
    return { u: a.u, em: a.em || '', emv: !!a.emv, created: a.created, last: a.last, stats: a.stats || {}, locked: a.lockT > Date.now() };
}
export async function adminResetPassword(w, u, p) {
    const a = await getAcct(w, u); if (!a) return 'No account called that';
    const bad = pwBad(p); if (bad) return bad;
    await pwSet(a, p); a.fails = 0; a.lockT = 0; await putAcct(w, a);
    return '';
}
