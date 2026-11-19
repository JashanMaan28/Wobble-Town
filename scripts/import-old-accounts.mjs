// Turns an export of the old game's accounts (the World Durable Object's storage, taken before the
// rewrite went live) into SQL for the D1 database:
//
//   node scripts/import-old-accounts.mjs <snapshot.json> <out.sql>
//   npx wrangler d1 execute wobble-town --remote --file <out.sql>
//
// The snapshot is { acct: { 'acct:<lu>': account }, tok: { 'tok:<sha256>': { u, exp } }, ... }.
// It is private (password hashes, Gmails, login tokens' hashes): keep it out of the repository.
//
// What comes across:
// - accounts: the same username, player key (so bans still match), password hash, salt and rounds
//   (the hashing is the same, so old passwords keep working), Gmail, created and last seen.
// - stats: every stat, so the leaderboards come back as they were.
// - logins that haven't run out: the game is on the same address, so a browser that was logged in
//   to the old game stays logged in (src/client/net/accounts.ts picks up the old token).
// - saved progress: the keys the new game accepts. The old friend list (wobbleTown.social.v1) becomes
//   wobbleTown.friends.v1; wt_brawl_cfg is dropped (the new game doesn't use it).
// Every row is INSERT OR REPLACE, so running it again with a newer snapshot brings it up to date.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const [snapPath, outPath] = process.argv.slice(2);
if (!snapPath || !outPath) { console.error('usage: node scripts/import-old-accounts.mjs <snapshot.json> <out.sql>'); process.exit(1); }

// the tables, straight from the server (src/server/accounts.ts), so this can run on an empty database
const src = readFileSync(fileURLToPath(new URL('../src/server/accounts.ts', import.meta.url)), 'utf8');
const block = src.slice(src.indexOf('const SCHEMA = ['), src.indexOf('];', src.indexOf('const SCHEMA = [')));
const schema = [...block.matchAll(/`([^`]+)`/g)].map(m => m[1].replace(/--[^\n]*/g, '').replace(/\s+/g, ' ').trim());
if (schema.length < 5) throw new Error('could not read the schema from src/server/accounts.ts');

// the same rules as the server (src/shared/api.ts and src/server/accounts.ts)
const USER_RE = /^[A-Za-z0-9_]{3,16}$/;
const SAVE_KEY_RE = /^wobbleTown\.[A-Za-z0-9_.]{1,40}$/;
const MAX_SAVE = 64 * 1024;
const GMAIL_RE = /^[a-z0-9][a-z0-9.+_-]{0,63}@(gmail|googlemail)\.com$/;
function normGmail(em) {
    const e = String(em || '').trim().toLowerCase();
    if (!GMAIL_RE.test(e)) return '';
    return e.split('@')[0].split('+')[0].replace(/\./g, '') + '@gmail.com';
}

const q = (v) => v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(Math.floor(v)) : `'${String(v).replace(/'/g, "''")}'`;
const int = (v, d = 0) => Number.isFinite(Number(v)) ? Math.floor(Number(v)) : d;

function convertSave(save) {
    const out = {};
    for (const [k, v] of Object.entries(save && typeof save === 'object' ? save : {})) {
        if (typeof v !== 'string') continue;
        if (k === 'wobbleTown.social.v1') {
            let friends = [];
            try { friends = JSON.parse(v).friends ?? []; } catch { /* no friends to bring */ }
            const list = (Array.isArray(friends) ? friends : [])
                .filter(f => f && typeof f.user === 'string' && USER_RE.test(f.user))
                .map(f => ({ user: f.user, name: typeof f.name === 'string' && f.name ? f.name.slice(0, 20) : f.user, t: int(f.t, Date.now()) }))
                .slice(0, 200);
            if (list.length) out['wobbleTown.friends.v1'] = JSON.stringify(list);
            continue;
        }
        if (SAVE_KEY_RE.test(k)) out[k] = v;
    }
    // too big: keep the look and the friends, which matter most
    if (JSON.stringify(out).length > MAX_SAVE) for (const k of Object.keys(out)) if (k !== 'wobbleTown.avatar.v1' && k !== 'wobbleTown.friends.v1') delete out[k];
    return out;
}

const snap = JSON.parse(readFileSync(snapPath, 'utf8'));
const now = Date.now();
const lines = [...schema.map(s => s + ';')];
const kept = new Set(), skipped = [];
let nStats = 0, nSessions = 0, nFriends = 0;

for (const a of Object.values(snap.acct ?? {})) {
    if (!a || typeof a.u !== 'string' || !USER_RE.test(a.u) || !a.h || !a.s || !a.pid) { skipped.push(a?.u ?? '?'); continue; }
    const lu = a.u.toLowerCase();
    const emv = a.emv ? 1 : 0, emn = emv ? normGmail(a.em) || null : null;
    const save = convertSave(a.save);
    if (save['wobbleTown.friends.v1']) nFriends++;
    const created = int(a.created, now), last = int(a.last, created);
    lines.push(`INSERT OR REPLACE INTO accounts (lu, u, pid, h, s, it, em, emv, emn, rev, save, created, last, fails, lock_t) VALUES (${[
        q(lu), q(a.u), q(a.pid), q(a.h), q(a.s), int(a.it, 30000), q(typeof a.em === 'string' ? a.em : ''), emv, q(emn),
        Math.max(1, int(a.rev, 1)), q(JSON.stringify(save)), created, last, 0, 0,
    ].join(', ')});`);
    for (const [k, v] of Object.entries(a.stats ?? {})) {
        const n = int(v);
        if (!(n > 0) || !/^[a-z_]{1,20}$/.test(k)) continue;
        lines.push(`INSERT OR REPLACE INTO stats (lu, k, v, t) VALUES (${q(lu)}, ${q(k)}, ${n}, ${int(a.statT?.[k], last)});`);
        nStats++;
    }
    kept.add(lu);
}

for (const [key, t] of Object.entries(snap.tok ?? {})) {
    const th = key.slice(4), lu = String(t?.u ?? '').toLowerCase();
    if (!key.startsWith('tok:') || !/^[0-9a-f]{64}$/.test(th) || !kept.has(lu) || !(int(t.exp) > now)) continue;
    lines.push(`INSERT OR REPLACE INTO sessions (th, lu, exp) VALUES (${q(th)}, ${q(lu)}, ${int(t.exp)});`);
    nSessions++;
}

writeFileSync(outPath, lines.join('\n') + '\n');
console.log(`accounts ${kept.size}, stats ${nStats}, logins ${nSessions}, friend lists ${nFriends}` + (skipped.length ? `, skipped ${skipped.length}: ${skipped.join(', ')}` : ''));
