import { describe, expect, it } from 'vitest';
import { env } from 'cloudflare:workers';
import { Client, account, api, freshUser, freshWorld } from './testkit';
import { JOB_SCHEMA, payShift } from './jobs';
import { PASS_MAX_XP, seasonOf } from '../shared/pass';
import { encodeMove } from '../shared/townMove';
import { JOBS, JOB_SHIFTS_DAY, JOB_SPOTS, JOB_STEP_MS, JOB_TOP_SPEED, pickStops, type JobSpot } from '../shared/jobs';
import { casinoDay } from '../shared/casino/bank';

/** stand at (x, z) in town */
function standAt(c: Client, x: number, z: number): void {
    c.move([...encodeMove({ samples: [{ dt: 0, x, y: 0.5, z, yaw: 0, st: 'idle' }], veh: 0, seat: 0, spd: 0 })], true);
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** how long the World makes you take to get to a stop from the one before (plus a little), as world.ts works it out */
const travel = (prev: JobSpot | undefined, stop: JobSpot) =>
    Math.max(JOB_STEP_MS, prev ? (Math.hypot(stop.x - prev.x, stop.z - prev.z) / JOB_TOP_SPEED) * 1000 : 0) + 300;
/** the whole suite runs at once and can keep the World busy: give its replies room */
const SLOW = 10_000;

describe('jobs around town', () => {
    it('a shift is its stops in order, each counted where you stand; the last pays chips and Pass XP', async () => {
        const world = freshWorld();
        const a = await account();
        const [c] = await Client.join(world, { tok: a.tok });
        c.send({ t: 'job', k: 'start', j: 'gardener' });
        const m = await c.next('job', (x) => !!x.s, SLOW);
        expect(m.left).toBe(JOB_SHIFTS_DAY);
        const stops = m.s!.stops;
        expect(stops).toHaveLength(JOBS.gardener.stops);

        // far from the first stop: it doesn't count (the World says where I'm up to again)
        standAt(c, stops[0]!.x + 40, stops[0]!.z);
        await wait(50);
        c.clear();
        c.send({ t: 'job', k: 'hit', i: 0 });
        expect((await c.next('job', () => true, SLOW)).s!.i).toBe(0);

        for (let i = 0; i < stops.length; i++) {
            await wait(travel(stops[i - 1], stops[i]!));   // planters can be across the plaza: a fixed wait was sometimes too short
            standAt(c, stops[i]!.x + 1, stops[i]!.z);
            await wait(50);
            c.send({ t: 'job', k: 'hit', i });
            if (i < stops.length - 1) expect((await c.next('job', (x) => x.s?.i === i + 1, SLOW)).s!.i).toBe(i + 1);
        }
        const pay = await c.next('jobpay', () => true, SLOW);
        expect(pay).toMatchObject({ j: 'gardener', chips: JOBS.gardener.chips, xp: JOBS.gardener.xp, left: JOB_SHIFTS_DAY - 1 });
        const cz = await api('cz', { tok: a.tok });
        expect(cz.ok && cz.v.credits).toBe(JOBS.gardener.chips);
        const p = await api('pass', { tok: a.tok });
        expect(p.ok && p.v.xp).toBe(JOBS.gardener.xp);
    }, 45_000);

    it('a username with capitals is paid into its own account (the World knows it as typed)', async () => {
        const world = freshWorld();
        const a = await account('Ab' + freshUser().slice(2));
        expect(a.u).not.toBe(a.u.toLowerCase());
        const [c] = await Client.join(world, { tok: a.tok });
        c.send({ t: 'job', k: 'start', j: 'courier' });
        const m = await c.next('job', (x) => !!x.s, SLOW);
        expect(m.left).toBe(JOB_SHIFTS_DAY);
        const stops = m.s!.stops;
        for (let i = 0; i < stops.length; i++) {
            await wait(travel(stops[i - 1], stops[i]!));
            standAt(c, stops[i]!.x, stops[i]!.z);
            await wait(50);
            c.send({ t: 'job', k: 'hit', i });
            if (i < stops.length - 1) await c.next('job', (x) => x.s?.i === i + 1, SLOW);
        }
        expect(await c.next('jobpay', () => true, SLOW)).toMatchObject({ chips: JOBS.courier.chips, left: JOB_SHIFTS_DAY - 1 });
        const cz = await api('cz', { tok: a.tok });
        expect(cz.ok && cz.v.credits).toBe(JOBS.courier.chips);
        const p = await api('pass', { tok: a.tok });
        expect(p.ok && p.v.xp).toBe(JOBS.courier.xp);
        // and the board counts the shift against the same account
        c.send({ t: 'job', k: 'start', j: 'courier' });
        expect((await c.next('job', (x) => !!x.s, SLOW)).left).toBe(JOB_SHIFTS_DAY - 1);
    }, 45_000);

    it('the one-time repair moves pay saved under a capitalised name onto the account', async () => {
        const db = env.DB;
        const a = await account(), lu = a.u.toLowerCase(), typed = lu[0]!.toUpperCase() + lu.slice(1);
        await payShift(db, lu, 'sweeper');   // already paid one shift the right way
        // what the first version saved: under the name as typed
        await db.batch([
            db.prepare('INSERT INTO casino (lu, credits) VALUES (?, ?)').bind(typed, 7500),
            db.prepare('INSERT INTO pass (lu, season, xp) VALUES (?, ?, ?)').bind(typed, seasonOf(), 90),
            db.prepare('DELETE FROM once_done WHERE k = ?').bind('jobcase'),
        ]);
        await db.batch(JOB_SCHEMA.map((q) => db.prepare(q)));
        const cz = await api('cz', { tok: a.tok });
        expect(cz.ok && cz.v.credits).toBe(JOBS.sweeper.chips + 7500);
        const p = await api('pass', { tok: a.tok });
        expect(p.ok && p.v.xp).toBe(Math.min(PASS_MAX_XP, JOBS.sweeper.xp + 90));
        expect(await db.prepare('SELECT COUNT(*) AS n FROM casino WHERE lu = ?').bind(typed).first('n')).toBe(0);
        // it only runs once: anything saved under a capital later stays put
        await db.prepare('INSERT INTO casino (lu, credits) VALUES (?, 1)').bind(typed).run();
        await db.batch(JOB_SCHEMA.map((q) => db.prepare(q)));
        expect(await db.prepare('SELECT COUNT(*) AS n FROM casino WHERE lu = ?').bind(typed).first('n')).toBe(1);
        await db.prepare('DELETE FROM casino WHERE lu = ?').bind(typed).run();
    });

    it('everyone sees the job\'s tool: picked up at the start, used at each stop, put away at the end', async () => {
        const world = freshWorld();
        const a = await account();
        const [c] = await Client.join(world, { tok: a.tok });
        const [watcher] = await Client.join(world);
        c.send({ t: 'job', k: 'start', j: 'courier' });
        const stops = (await c.next('job', (x) => !!x.s, SLOW)).s!.stops;
        expect(await watcher.next('jtool', (m) => m.id === c.id, SLOW)).toMatchObject({ j: 'courier' });
        // someone who joins now hears who's holding what
        const [late] = await Client.join(world);
        expect(await late.next('jtool', (m) => m.id === c.id, SLOW)).toMatchObject({ j: 'courier' });
        await wait(travel(undefined, stops[0]!));
        standAt(c, stops[0]!.x, stops[0]!.z);
        await wait(50);
        c.send({ t: 'job', k: 'hit', i: 0 });
        expect(await watcher.next('jact', (m) => m.id === c.id, SLOW)).toMatchObject({ j: 'courier' });
        watcher.clear();
        c.send({ t: 'job', k: 'quit' });
        expect(await watcher.next('jtool', (m) => m.id === c.id, SLOW)).toMatchObject({ j: null });
    }, 30_000);

    it('a stop reached too soon after the last one doesn\'t count', async () => {
        const world = freshWorld();
        const a = await account();
        const [c] = await Client.join(world, { tok: a.tok });
        c.send({ t: 'job', k: 'start', j: 'sweeper' });
        const stops = (await c.next('job', (x) => !!x.s, SLOW)).s!.stops;
        standAt(c, stops[0]!.x, stops[0]!.z);
        await wait(50);
        c.send({ t: 'job', k: 'hit', i: 0 });   // straight away: under a second since the start
        await c.none('job', 300);
    });

    it('guests can\'t work, and nobody is paid past the day\'s shifts', async () => {
        const world = freshWorld();
        const [g] = await Client.join(world);
        g.send({ t: 'job', k: 'start', j: 'courier' });
        expect((await g.next('job')).e).toMatch(/Make a free account/);

        const a = await account();
        await env.DB.prepare('INSERT INTO job_day (lu, day, n) VALUES (?, ?, ?)').bind(a.u.toLowerCase(), casinoDay(), JOB_SHIFTS_DAY).run();
        const [c] = await Client.join(world, { tok: a.tok });
        c.send({ t: 'job', k: 'start', j: 'courier' });
        const m = await c.next('job', () => true, SLOW);
        expect(m.s).toBeNull();
        expect(m.e).toMatch(/That's all/);
    });

    it('picks different stops, never two right next to each other', () => {
        let seed = 1;
        const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
        for (const j of ['sweeper', 'gardener', 'courier'] as const) for (let k = 0; k < 30; k++) {
            const s = pickStops(j, rnd);
            expect(s).toHaveLength(JOBS[j].stops);
            expect(new Set(s.map((x) => `${x.x},${x.z}`)).size).toBe(s.length);
            for (let i = 1; i < s.length; i++) expect(Math.hypot(s[i]!.x - s[i - 1]!.x, s[i]!.z - s[i - 1]!.z)).toBeGreaterThanOrEqual(12);
            expect(s.every((x) => JOB_SPOTS[j].includes(x))).toBe(true);
        }
    });
});
