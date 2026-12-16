// The Worker. The static client never reaches this script (Workers Static Assets serves it);
// only /ws and /api/* do (see run_worker_first in wrangler.jsonc).
//
//   /ws          WebSocket into the one World Durable Object
//   /api/status  who's online and what's being played (asks the World)
//   /api/<name>  accounts, straight to D1 (src/shared/api.ts)
//   /ingest/*    PostHog, for browsers whose ad blocker stops it (analytics.ts)

import { handleApi } from './accounts';
import { CORS, json } from './util';
import { Analytics, ingestProxy } from './analytics';

export { World } from './world';

export default {
    async fetch(req, env, ctx): Promise<Response> {
        const url = new URL(req.url);
        if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
        if (url.pathname === '/ws') {
            if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket upgrade', { status: 426, headers: CORS });
            // the World only sees what's forwarded: pass on the visitor's country (for the analytics), overwriting any sent
            const h = new Headers(req.headers);
            const cc = (req as Request & { cf?: { country?: unknown } }).cf?.country;
            h.set('X-WT-Country', typeof cc === 'string' ? cc : '');
            return env.WORLD.get(env.WORLD.idFromName('world')).fetch(new Request(req, { headers: h }));
        }
        if (url.pathname === '/api/status') {
            if (req.method !== 'GET') return json({ ok: false, e: 'Use GET' }, 405);
            const s = await env.WORLD.get(env.WORLD.idFromName('world')).status();
            return json({ ok: true, online: s.online, games: s.games, turn: s.turn });
        }
        if (url.pathname.startsWith('/api/')) {
            // the events this request decides go to PostHog after the response
            const an = new Analytics(env);
            try { return await handleApi(req, env, url.pathname.slice(5), an); } catch (e) { an.exception(e, 'api:' + url.pathname.slice(5)); throw e; } finally { ctx.waitUntil(an.flush()); }
        }
        if (url.pathname.startsWith('/ingest/')) return ingestProxy(req, env, url.pathname.slice(7));
        return new Response('Not found', { status: 404, headers: CORS });
    },
} satisfies ExportedHandler<Env>;
