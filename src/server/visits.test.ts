import { describe, expect, it } from 'vitest';
import { env } from 'cloudflare:workers';
import { ensureSchema } from './accounts';
import { VISIT_GAP, visitEnd, visitStart, visitorStats } from './visits';

const key = (): string => 'vt-' + Math.random().toString(36).slice(2, 10);

describe('visits', () => {
    it('counts a new visit only after a gap, and the first one as a new player', async () => {
        await ensureSchema(env.DB);
        const pid = key(), t = Date.UTC(2026, 11, 1, 10);
        expect(await visitStart(env.DB, pid, t)).toEqual({ visit: true, fresh: true });
        // a reload a minute later is the same visit
        expect(await visitStart(env.DB, pid, t + 60_000)).toEqual({ visit: false, fresh: false });
        // they leave after 50 minutes: coming back 20 minutes later is still the same visit
        await visitEnd(env.DB, pid, t + 50 * 60_000, 50 * 60);
        expect(await visitStart(env.DB, pid, t + 70 * 60_000)).toEqual({ visit: false, fresh: false });
        // the next day is a new visit on a new day
        expect(await visitStart(env.DB, pid, t + 86_400_000)).toEqual({ visit: true, fresh: false });
        const row = await env.DB.prepare('SELECT visits, days, secs FROM visitors WHERE pid = ?').bind(pid).first<{ visits: number; days: number; secs: number }>();
        expect(row).toEqual({ visits: 2, days: 2, secs: 3000 });
        expect(VISIT_GAP).toBe(30 * 60_000);
    });

    it('adds up players, visits, hours, returning players and the ones who came back', async () => {
        await ensureSchema(env.DB);
        const now = Date.now(), DAY = 86_400_000;
        const before = await visitorStats(env.DB, now);
        const once = key(), back = key(), today = key();
        await visitStart(env.DB, once, now - 3 * DAY);
        await visitStart(env.DB, back, now - 3 * DAY); await visitStart(env.DB, back, now - 2 * DAY);
        await visitEnd(env.DB, back, now - 2 * DAY + 3600_000, 3600);
        await visitStart(env.DB, today, now);
        const s = await visitorStats(env.DB, now);
        expect(s.total - before.total).toBe(3);
        expect(s.visits - before.visits).toBe(4);
        expect(s.returning - before.returning).toBe(1);
        expect(s.secs - before.secs).toBe(3600);
        expect(s.active1d - before.active1d).toBe(1);
        expect(s.active7d - before.active7d).toBe(3);
        // first seen 1-30 days ago: once and back; back came back
        expect(s.newRecent - before.newRecent).toBe(2);
        expect(s.cameBack - before.cameBack).toBe(1);
        expect(s.since).toBeGreaterThan(0);
    });
});
