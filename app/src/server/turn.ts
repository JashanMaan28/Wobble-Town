// ICE servers for the match mesh (WebRTC). Cloudflare's STUN is always there. With a Cloudflare
// Realtime TURN key (secrets TURN_KEY_ID and TURN_KEY_API_TOKEN) we also hand out short-lived TURN
// credentials, so two players whose networks block direct links can still connect.
//
// API: https://developers.cloudflare.com/realtime/turn/generate-credentials/

import type { IceServer } from '../shared/protocol';

export const STUN: IceServer = { urls: 'stun:stun.cloudflare.com:3478' };
const TTL_S = 24 * 3600;
/** stop handing out credentials this long before they run out (a match must fit in what's left) */
const MARGIN_MS = 3 * 3600 * 1000;
/** after a failed fetch, wait this long before trying again (STUN only meanwhile) */
const RETRY_MS = 60 * 1000;

let cache: { list: IceServer[]; until: number } | null = null;
let failedAt = 0;
let pending: Promise<IceServer[]> | null = null;

/** what a client should use. Never throws: on any problem it's STUN only. */
export async function iceServers(env: Env, now = Date.now()): Promise<IceServer[]> {
    if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) return [STUN];
    if (cache && cache.until > now) return cache.list;
    if (now - failedAt < RETRY_MS) return [STUN];
    // pasted secrets often carry a stray space or line break
    pending ??= fetchTurn(env.TURN_KEY_ID.trim(), env.TURN_KEY_API_TOKEN.trim(), now).finally(() => { pending = null; });
    return pending;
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
                if (urls.every(u => u.startsWith('stun:')) && urls.join() === STUN.urls) continue;   // the same STUN we always send
                list.push({ urls });
            } else list.push({ urls, username: s.username, credential: s.credential });
        }
        cache = { list, until: now + TTL_S * 1000 - MARGIN_MS };
        return list;
    } catch (e) {
        // the shape of what was pasted, never the values: a key ID is 32 hex characters, its API token 64
        const shape = (s: string) => `${s.length} chars, ${/^[0-9a-f]+$/i.test(s) ? 'hex' : 'not hex'}`;
        console.warn('TURN credentials failed, using STUN only:', e instanceof Error ? e.message : String(e), `· TURN_KEY_ID is ${shape(keyId)} · TURN_KEY_API_TOKEN is ${shape(token)}`);
        failedAt = now;
        return [STUN];
    }
}

/** for tests */
export function resetIceCache(): void { cache = null; failedAt = 0; pending = null; }
