// Server-side analytics (PostHog): what the server decides is captured here, so ad blockers can't drop it
// and players can't fake it. Casino plays, Wobble RNG rolls and purchases, rewards, challenges, shop buys,
// sessions, parties. The browser's half is src/client/analytics.ts.
//
// Off unless POSTHOG_KEY is set (deploy.yml passes it with `wrangler deploy --var`), so dev servers, tests
// and forks send nothing. distinct_id is the player key (pid): the account's pid when logged in, else the
// device key. The browser uses the same ids, so one person in PostHog has both halves. Guests' events are
// sent without a person profile, so logging in later can still merge them into the account.
//
// Never put a username, an email, chat text or a token in an event.
//
// Sending costs no Worker requests (they're subrequests). The Worker sends once per API request, after the
// response (waitUntil); the World batches for a few seconds.
//
// /ingest/* is a proxy to PostHog for browsers whose ad blocker stops PostHog's own address. The browser
// only uses it after a direct request failed, so it only costs Worker requests for those players.

import { ipOf } from './util';

/** event properties: undefined ones are left out */
export type Props = Record<string, unknown>;
interface Item { event: string; distinct_id: string; timestamp: string; properties: Record<string, unknown> }

const DEFAULT_HOST = 'https://us.i.posthog.com';
const MAX_BATCH = 50;

type Keys = { POSTHOG_KEY?: string; POSTHOG_HOST?: string };
export const posthogHost = (env: Keys): string => (env.POSTHOG_HOST || DEFAULT_HOST).replace(/\/+$/, '');

export class Analytics {
    private buf: Item[] = [];
    private timer: ReturnType<typeof setTimeout> | null = null;

    /**
     * @param keep  keeps a send alive after the request or message that made it (ctx.waitUntil)
     * @param delayMs  batch for this long before sending (0: only when flush() is called, or the batch is full)
     */
    constructor(private readonly env: Keys, private readonly keep?: (p: Promise<unknown>) => void, private readonly delayMs = 0) {}

    get on(): boolean { return !!this.env.POSTHOG_KEY; }

    /** one event for one player. `guest`: no person profile (it may be merged into an account later). */
    capture(pid: string | null | undefined, event: string, props: Props = {}, guest = false): void {
        if (!this.on || !pid) return;
        const properties: Record<string, unknown> = { source: 'server', $lib: 'wobble-server', $geoip_disable: true };
        for (const [k, v] of Object.entries(props)) if (v !== undefined) properties[k] = v;
        if (guest) properties.$process_person_profile = false;
        this.buf.push({ event, distinct_id: pid, timestamp: new Date().toISOString(), properties });
        if (this.buf.length >= MAX_BATCH) this.keep?.(this.flush());
        else if (this.delayMs && this.keep && !this.timer) {
            this.timer = setTimeout(() => { this.timer = null; this.keep?.(this.flush()); }, this.delayMs);
        }
    }

    /** an error the server didn't handle, for PostHog's error tracking */
    exception(err: unknown, where: string, pid?: string | null): void {
        const e = err instanceof Error ? err : new Error(String(err));
        const value = e.message.slice(0, 500);
        this.capture(pid || 'server', '$exception', {
            $exception_list: [{ type: e.name, value, mechanism: { handled: false, synthetic: false } }],
            $exception_stack_trace_raw: (e.stack ?? '').slice(0, 4000),
            where,
        }, !pid);
    }

    /** send what's waiting (never throws) */
    async flush(): Promise<void> {
        if (this.timer) { clearTimeout(this.timer); this.timer = null; }
        if (!this.buf.length || !this.on) { this.buf = []; return; }
        const batch = this.buf;
        this.buf = [];
        try {
            const r = await fetch(`${posthogHost(this.env)}/batch/`, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ api_key: this.env.POSTHOG_KEY, batch }),
                signal: AbortSignal.timeout(5000),
            });
            if (!r.ok) console.warn('analytics: PostHog said', r.status);
        } catch (e) { console.warn('analytics: send failed', e); }
    }
}

/** an Analytics that sends nothing (tests, and callers that don't pass one) */
export const noAnalytics = new Analytics({});

/** /ingest/* → PostHog, for browsers that can't reach PostHog directly. Off (404) without a key. */
export async function ingestProxy(req: Request, env: Keys, path: string): Promise<Response> {
    if (!env.POSTHOG_KEY) return new Response('Not found', { status: 404 });
    const host = posthogHost(env);
    // posthog-js loads its extensions and remote config from the assets host
    const assets = host.replace(/^https:\/\/(us|eu)\.i\.posthog\.com$/, 'https://$1-assets.i.posthog.com');
    const base = path.startsWith('/static/') || path.startsWith('/array/') ? assets : host;
    const h = new Headers(req.headers);
    h.delete('cookie'); h.delete('host');
    // PostHog works out the country from this
    h.set('X-Forwarded-For', ipOf(req));
    const r = await fetch(base + path + new URL(req.url).search, {
        method: req.method,
        headers: h,
        body: req.method === 'GET' || req.method === 'HEAD' ? undefined : req.body,
        redirect: 'manual',
    });
    return new Response(r.body, r);
}
