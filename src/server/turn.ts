// ICE servers for the match mesh (WebRTC). Cloudflare's STUN is always there. With a Cloudflare
// Realtime TURN key (secrets TURN_KEY_ID and TURN_KEY_API_TOKEN) we also hand out short-lived TURN
// credentials, so two players whose networks block direct links can still connect.
//
// TURN is free up to 1,000 GB a month and billed after that, and Cloudflare has no switch to stop
// at the free amount. So this file can keep count itself: with CF_ACCOUNT_ID and CF_ANALYTICS_TOKEN
// set, it reads this month's TURN usage from Cloudflare's analytics and stops handing out TURN
// credentials once it reaches the limit (players then fall back to relaying through this server).
//
// Credentials API: https://developers.cloudflare.com/realtime/turn/generate-credentials/
// Usage API:       https://developers.cloudflare.com/realtime/turn/analytics/

import type { IceServer } from '../shared/protocol';

export const STUN: IceServer = { urls: 'stun:stun.cloudflare.com:3478' };
/** how long a set of credentials works. Short, so that once the limit is reached the ones already out stop soon. */
const TTL_S = 6 * 3600;
/** stop handing out credentials this long before they run out (a match must fit in what's left) */
const MARGIN_MS = 2 * 3600 * 1000;
/** after a failed fetch, wait this long before trying again (STUN only meanwhile) */
const RETRY_MS = 60 * 1000;
/** the monthly limit when TURN_MONTHLY_GB_LIMIT isn't set: a little under the free 1,000 GB */
export const DEFAULT_LIMIT_GB = 950;
/** read the usage again this often */
const USAGE_EVERY_MS = 10 * 60 * 1000;
/** a reading older than this can't be trusted: with no newer one, TURN goes off */
const USAGE_STALE_MS = 6 * 3600 * 1000;

let cache: { list: IceServer[]; until: number } | null = null;
let failedAt = 0;
let pending: Promise<IceServer[]> | null = null;
let usage: { gb: number; at: number; month: string } | null = null;
let usageTriedAt = 0;
let usagePending: Promise<number | null> | null = null;
/** why the last usage reading or credentials request failed ('' when it worked), for the admin panel */
let usageErr = '';
let turnErr = '';

/** what a client should use. Never throws: on any problem it's STUN only. */
export async function iceServers(env: Env, now = Date.now()): Promise<IceServer[]> {
    if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) return [STUN];
    if (await overLimit(env, now)) { cache = null; return [STUN]; }
    if (cache && cache.until > now) return cache.list;
    if (now - failedAt < RETRY_MS) return [STUN];
    // pasted secrets often carry a stray space or line break
    pending ??= fetchTurn(env.TURN_KEY_ID.trim(), env.TURN_KEY_API_TOKEN.trim(), now).finally(() => { pending = null; });
    return pending;
}

/** how much TURN this account has used this month and the limit, as last read (null = no limit set up, or nothing read yet) */
export function turnUsage(env: Env): { gb: number; limit: number; at: number } | null {
    return usage && limitOf(env) !== null ? { gb: usage.gb, limit: limitOf(env)!, at: usage.at } : null;
}

export interface TurnReport {
    /** TURN_KEY_ID and TURN_KEY_API_TOKEN are both set */
    key: boolean;
    /** CF_ACCOUNT_ID and CF_ANALYTICS_TOKEN are both set */
    counting: boolean;
    /** the names of the secrets that aren't set (never their values) */
    missing: string[];
    /** handing out TURN credentials right now */
    on: boolean;
    gb: number | null; limit: number | null; at: number;
    /** why the usage couldn't be read, or why credentials failed */
    error: string;
}

/** everything the admin panel shows about TURN. Reads the usage first if the last reading is old. */
export async function turnReport(env: Env, now = Date.now()): Promise<TurnReport> {
    const names = ['TURN_KEY_ID', 'TURN_KEY_API_TOKEN', 'CF_ACCOUNT_ID', 'CF_ANALYTICS_TOKEN'] as const;
    const missing = names.filter(n => !env[n]?.trim());
    const key = !missing.includes('TURN_KEY_ID') && !missing.includes('TURN_KEY_API_TOKEN');
    const counting = !missing.includes('CF_ACCOUNT_ID') && !missing.includes('CF_ANALYTICS_TOKEN');
    const over = counting ? await overLimit(env, now) : false;
    return {
        key, counting, missing: [...missing], on: key && !over && now - failedAt >= RETRY_MS,
        gb: usage?.gb ?? null, limit: limitOf(env), at: usage?.at ?? 0,
        error: (counting ? usageErr : '') || (key ? turnErr : ''),
    };
}

/** the monthly limit in GB, or null when counting isn't set up */
function limitOf(env: Env): number | null {
    if (!env.CF_ACCOUNT_ID || !env.CF_ANALYTICS_TOKEN) return null;
    const n = Number(env.TURN_MONTHLY_GB_LIMIT);
    return Number.isFinite(n) && n > 0 ? n : DEFAULT_LIMIT_GB;
}

/** has this month's TURN usage reached the limit? Also true when the usage can't be read, so a bill can't creep in unseen. */
async function overLimit(env: Env, now: number): Promise<boolean> {
    const limit = limitOf(env);
    if (limit === null) return false;
    const month = new Date(now).toISOString().slice(0, 7);
    if (usage && usage.month !== month) usage = null;   // a new month starts from nothing
    if (!usage || now - usage.at > USAGE_EVERY_MS) {
        if (!usagePending && now - usageTriedAt > RETRY_MS) {
            usageTriedAt = now;
            usagePending = readUsage(env.CF_ACCOUNT_ID!.trim(), env.CF_ANALYTICS_TOKEN!.trim(), month, now).then((gb) => {
                if (gb === null) return null;
                usageErr = '';
                const was = usage ? usage.gb >= limit : null;
                usage = { gb, at: now, month };
                if (was !== (gb >= limit)) console.log(`TURN usage this month: ${gb.toFixed(1)} GB of ${limit} GB · TURN is ${gb >= limit ? 'off until next month' : 'on'}`);
                return gb;
            }).finally(() => { usagePending = null; });
        }
        // everyone who connects while the reading is on its way waits for it
        if (usagePending) await usagePending;
    }
    if (!usage || now - usage.at > USAGE_STALE_MS) return true;
    return usage.gb >= limit;
}

/** this month's TURN traffic sent to clients (what is billed), in GB; null when it can't be read */
async function readUsage(account: string, token: string, month: string, now: number): Promise<number | null> {
    try {
        if (!/^[0-9a-f]{32}$/i.test(account)) throw new Error('CF_ACCOUNT_ID should be the 32-character account ID');
        const from = month + '-01', to = new Date(now).toISOString().slice(0, 10);
        const query = `{ viewer { accounts(filter: { accountTag: "${account}" }) { callsTurnUsageAdaptiveGroups(filter: { date_geq: "${from}", date_leq: "${to}" }, limit: 1) { sum { egressBytes } } } } }`;
        const r = await fetch('https://api.cloudflare.com/client/v4/graphql', {
            method: 'POST',
            headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
            body: JSON.stringify({ query }),
        });
        const j = await r.json<{ data?: { viewer?: { accounts?: { callsTurnUsageAdaptiveGroups?: { sum?: { egressBytes?: number } }[] }[] } }; errors?: { message?: string }[] | null }>();
        if (!r.ok || j.errors?.length) throw new Error(`HTTP ${r.status} ${j.errors?.[0]?.message ?? ''}`.trim());
        const acct = j.data?.viewer?.accounts?.[0];
        if (!acct) throw new Error('the token cannot see this account');
        // no rows = nothing used yet
        return (acct.callsTurnUsageAdaptiveGroups?.[0]?.sum?.egressBytes ?? 0) / 1e9;
    } catch (e) {
        usageErr = e instanceof Error ? e.message.slice(0, 200) : String(e);
        console.warn('TURN usage could not be read, so TURN stays off to keep inside the free allowance:', usageErr);
        return null;
    }
}

async function fetchTurn(keyId: string, token: string, now: number): Promise<IceServer[]> {
    try {
        const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`, {
            method: 'POST',
            headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
            body: JSON.stringify({ ttl: TTL_S }),
        });
        // say why in the Worker's log (the answer never contains our token), then fall back to STUN
        if (!r.ok) throw new Error(`HTTP ${r.status} ${(await r.text().catch(() => '')).slice(0, 200)}`);
        const j = await r.json<{ iceServers?: unknown }>();
        const raw = Array.isArray(j.iceServers) ? j.iceServers : j.iceServers ? [j.iceServers] : [];
        const list: IceServer[] = [STUN];
        for (const s of raw as { urls?: unknown; username?: unknown; credential?: unknown }[]) {
            const urls = (Array.isArray(s.urls) ? s.urls : [s.urls]).filter((u): u is string => typeof u === 'string')
                // port 53 is blocked by browsers: without trickle ICE it only adds a timeout
                .filter(u => !/:53(\?|$)/.test(u));
            if (!urls.length) continue;
            if (typeof s.username !== 'string' || typeof s.credential !== 'string') {
                // Cloudflare's own STUN entry: we always send one already
                if (urls.every(u => u.startsWith('stun:'))) continue;
                list.push({ urls });
            } else list.push({ urls, username: s.username, credential: s.credential });
        }
        cache = { list, until: now + TTL_S * 1000 - MARGIN_MS };
        turnErr = '';
        return list;
    } catch (e) {
        // the shape of what was pasted, never the values: a key ID is 32 hex characters, its API token 64
        const shape = (s: string) => `${s.length} chars, ${/^[0-9a-f]+$/i.test(s) ? 'hex' : 'not hex'}`;
        console.warn('TURN credentials failed, using STUN only:', e instanceof Error ? e.message : String(e), `· TURN_KEY_ID is ${shape(keyId)} · TURN_KEY_API_TOKEN is ${shape(token)}`);
        failedAt = now;
        turnErr = 'TURN credentials failed: ' + (e instanceof Error ? e.message : String(e)).slice(0, 160);
        return [STUN];
    }
}

/** for tests */
export function resetIceCache(): void { cache = null; failedAt = 0; pending = null; usage = null; usageTriedAt = 0; usagePending = null; usageErr = ''; turnErr = ''; }
