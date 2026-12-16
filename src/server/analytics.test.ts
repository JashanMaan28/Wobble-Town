import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:workers';
import { Analytics, ingestProxy } from './analytics';
import { handleApi } from './accounts';
import { freshIp, freshUser } from './testkit';

interface Sent { url: string; body: { api_key: string; batch: { event: string; distinct_id: string; properties: Record<string, unknown> }[] } }

/** stands in for PostHog: keeps what was sent */
function fakePostHog(): Sent[] {
    const sent: Sent[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => { sent.push({ url, body: JSON.parse(init.body as string) as Sent['body'] }); return new Response('{}'); });
    return sent;
}

afterEach(() => vi.unstubAllGlobals());

describe('server analytics', () => {
    it('sends nothing without a key', async () => {
        const sent = fakePostHog(), an = new Analytics({});
        an.capture('p1', 'x');
        await an.flush();
        expect(sent).toEqual([]);
    });

    it('batches events per player, and marks guests as anonymous', async () => {
        const sent = fakePostHog(), an = new Analytics({ POSTHOG_KEY: 'phc_test' });
        an.capture('acct1', 'casino_played', { game: 'slots', bet: 5, skip: undefined });
        an.capture('dev1', 'session_started', {}, true);
        an.capture(null, 'ignored');
        await an.flush();
        expect(sent).toHaveLength(1);
        expect(sent[0].url).toBe('https://us.i.posthog.com/batch/');
        expect(sent[0].body.api_key).toBe('phc_test');
        const [a, g] = sent[0].body.batch;
        expect(a).toMatchObject({ event: 'casino_played', distinct_id: 'acct1', properties: { game: 'slots', bet: 5, source: 'server', $geoip_disable: true } });
        expect('skip' in a.properties).toBe(false);
        expect(a.properties.$process_person_profile).toBeUndefined();
        expect(g).toMatchObject({ distinct_id: 'dev1', properties: { $process_person_profile: false } });
        await an.flush();
        expect(sent).toHaveLength(1);   // nothing left to send
    });

    it('sends on its own after a delay, and at once when the batch is full', async () => {
        const sent = fakePostHog(), kept: Promise<unknown>[] = [];
        const an = new Analytics({ POSTHOG_KEY: 'k', POSTHOG_HOST: 'https://eu.i.posthog.com/' }, (p) => kept.push(p), 20);
        an.capture('p', 'one');
        await new Promise((r) => setTimeout(r, 60));
        await Promise.all(kept);
        expect(sent.map((s) => s.body.batch.length)).toEqual([1]);
        expect(sent[0].url).toBe('https://eu.i.posthog.com/batch/');
        for (let i = 0; i < 50; i++) an.capture('p', 'many');
        await Promise.all(kept);
        expect(sent.map((s) => s.body.batch.length)).toEqual([1, 50]);
    });

    it('never throws when PostHog is down', async () => {
        vi.stubGlobal('fetch', async () => { throw new Error('offline'); });
        const an = new Analytics({ POSTHOG_KEY: 'k' });
        an.capture('p', 'x');
        await expect(an.flush()).resolves.toBeUndefined();
    });

    it('proxies /ingest to PostHog, assets to the assets host, and is off without a key', async () => {
        const urls: string[] = [];
        vi.stubGlobal('fetch', async (url: string) => { urls.push(url); return new Response('ok'); });
        const req = (p: string) => new Request('http://wt/ingest' + p + '?ver=1', { headers: { 'CF-Connecting-IP': '1.2.3.4', cookie: 'secret' } });
        expect((await ingestProxy(req('/e/'), {}, '/e/')).status).toBe(404);
        await ingestProxy(req('/e/'), { POSTHOG_KEY: 'k' }, '/e/');
        await ingestProxy(req('/static/array.js'), { POSTHOG_KEY: 'k' }, '/static/array.js');
        expect(urls).toEqual(['https://us.i.posthog.com/e/?ver=1', 'https://us-assets.i.posthog.com/static/array.js?ver=1']);
    });

    it('captures a signup from the API with the account pid', async () => {
        const sent = fakePostHog(), an = new Analytics({ POSTHOG_KEY: 'k' });
        const u = freshUser('Ana');
        const res = await handleApi(new Request('http://wt/api/signup', { method: 'POST', body: JSON.stringify({ u, p: 'secret123', agree: true }), headers: { 'CF-Connecting-IP': freshIp() } }), env, 'signup', an);
        const body = await res.json<{ ok: boolean; acct: { pid: string } }>();
        expect(body.ok).toBe(true);
        await an.flush();
        expect(sent[0].body.batch).toEqual([expect.objectContaining({ event: 'account_created', distinct_id: body.acct.pid, properties: expect.objectContaining({ recovery_email: false }) })]);
    });
});
