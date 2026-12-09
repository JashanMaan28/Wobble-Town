// The Worker. The static client never reaches this script (Workers Static Assets serves it);
// only /ws and /api/* do (see run_worker_first in wrangler.jsonc).
//
//   /ws          WebSocket into the one World Durable Object
//   /api/status  who's online and what's being played (asks the World)
//   /api/<name>  accounts, straight to D1 (src/shared/api.ts)

import { handleApi } from './accounts';
import { CORS, json } from './util';

export { World } from './world';

export default {
    async fetch(req, env): Promise<Response> {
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
        if (url.pathname.startsWith('/api/')) return handleApi(req, env, url.pathname.slice(5));
        return new Response('Not found', { status: 404, headers: CORS });
    },
} satisfies ExportedHandler<Env>;
