// A match from start to end: `createState` sets it up, `step` moves it on by one fixed tick.
// Order in a tick: waves and spawns → enemies (effects, healing, phases, walking) → units attack → the dead.

import type { EnemyDef } from './defs';
import { dotDamage, hitDamage, hurt } from './damage';
import { applySupports, give, payKill, payWave, waveCash, SKIP_BONUS } from './economy';
import { applyEffect, held, newStatus, speedShare, tickStatus } from './effects';
import { Path } from './path';
import { Rng, hashSeed } from './rng';
import { BASE_HP, BREATHER, PER_PLAYER_HP, PREP_TIME, WAVE_TIMEOUT, type Enemy, type MatchOpts, type Placed, type State } from './state';
import { candidates, nearest, reached } from './targeting';
import { actWave, bossHp, infiniteHp, infiniteWave, toSpawns, waveHp } from './waves';

/** how far a detonation arcs to other enemies */
export const ARC_RADIUS = 10;
export const DETONATE_CD = 2;

export function createState(o: MatchOpts): State {
    const map = o.world.map;
    const keep = o.rules.hillsKept;
    // a rule may close some hill pads: keep every k-th one
    const hills = keep >= 1 ? map.hills : map.hills.filter((_h, i) => i % Math.max(1, Math.round(1 / Math.max(0.01, keep))) === 0);
    const report: State['report'] = { won: false, waves: 0, leaks: 0, kills: 0, bossKills: 0, skips: 0, seconds: 0, players: {}, effects: {} };
    for (const p of o.players) report.players[p.id] = { units: [], maxPlaced: 0, farms: 0, kills: 0, takedowns: {} };
    const baseMax = Math.max(1, Math.round(BASE_HP * o.rules.baseHp));
    return {
        o, rules: o.rules, map, hills,
        paths: map.paths.map((p) => new Path(p)),
        rng: new Rng(o.seed),
        t: 0, tick: 0, phase: 'prep', wave: 0, waves: o.act ? o.act.waves : 0, nextAt: PREP_TIME, spawned: true,
        spawns: [], enemies: [], units: [], byUid: new Map(),
        players: o.players.map((p) => ({ id: p.id, name: p.name, cash: o.world.cash.start, team: p.team.slice(0, o.rules.slots), skip: false })),
        base: baseMax, baseMax, nextId: 1, events: [], report, dirty: false,
    };
}

/** start wave `w`: pay for the one before, queue its enemies */
function startWave(s: State, w: number): void {
    if (w > 1) payWave(s, w - 1);
    const o = s.o, cat = o.catalog;
    const wave = o.act ? actWave(o.world, o.act, w, cat) : infiniteWave(o.world, w, cat);
    const hp = o.act ? waveHp(o.act, w, o.hard) : infiniteHp(o.world, w);
    const boss = o.act ? bossHp(o.act, o.hard) : hp;
    s.spawns.push(...toSpawns(wave, s.t, hp, w, cat, s.paths.length, boss));
    s.spawns.sort((a, b) => a.at - b.at);
    s.wave = w; s.spawned = false; s.phase = 'run'; s.nextAt = Infinity;
    for (const p of s.players) p.skip = false;
    const hasBoss = wave.groups.some((g) => cat.enemy(g.enemy)?.traits.includes('boss'));
    s.events.push({ k: 'wave', wave: w, boss: hasBoss, intro: o.act && w === 1 ? o.act.intro ?? null : null });
}

/** put an enemy on a path, `dist` along it (the sim's spawns, and tools like the unit lab) */
export function spawnEnemy(s: State, def: EnemyDef, path: number, dist: number, scale: number, wave: number): Enemy {
    const boss = def.traits.includes('boss');
    const n = s.players.length;
    const max = def.hp * scale * s.rules.enemyHp * (boss ? s.rules.bossHp : 1) * (1 + PER_PLAYER_HP * (n - 1));
    const e: Enemy = {
        id: s.nextId++, def, path, dist, hp: max, max, shield: def.shield ?? 0,
        flying: s.rules.allFlying || def.traits.includes('flying'), regen: def.regen ?? 0,
        speed: def.speed * s.rules.enemySpeed, traits: new Set(def.traits), boss, phase: -1, summonT: 0,
        st: newStatus(), x: 0, z: 0, hitBy: [], lastBy: -1, scale, wave, dead: false,
    };
    const pt = s.paths[path]!.pos(dist, [0, 0]);
    e.x = pt[0]; e.z = pt[1];
    s.enemies.push(e);
    return e;
}

const everyN = (u: Placed, every: number | undefined): boolean => !every || every <= 1 || u.attacks % every === 0;

function attack(s: State, u: Placed, cands: Enemy[]): void {
    const st = u.stats;
    u.attacks++;
    const bolts = st.shape.kind === 'full' && st.targets > 0;
    const primaries = bolts ? cands.slice(0, st.targets) : [cands[0]!];
    const det = st.payoffs.find((p) => p.kind === 'detonate');
    for (const t of primaries) {
        const hitList = bolts ? [t] : reached(s, u, t, st.shape);
        for (const e of hitList) {
            let last = 0;
            for (let h = 0; h < st.hits && !e.dead && e.hp > 0; h++) {
                if (e.shield > 0) {
                    e.shield--;
                    if (e.shield === 0) s.events.push({ k: 'fx', what: 'shield', eid: e.id, x: e.x, z: e.z });
                    continue;
                }
                last = hitDamage(u, e, st.shape);
                hurt(e, last, u);
                if (det && e.st.shockT > 0 && e.st.detCd <= 0) {
                    const extra = last * det.bonus;
                    hurt(e, extra, u);
                    for (const o of nearest(s, e.x, e.z, ARC_RADIUS, det.arcs, e)) hurt(o, extra, u);
                    e.st.shockT = 0; e.st.detCd = DETONATE_CD;
                    s.report.effects.detonate = (s.report.effects.detonate ?? 0) + 1;
                    s.events.push({ k: 'fx', what: 'detonate', eid: e.id, x: e.x, z: e.z });
                }
            }
            if (last <= 0) last = st.damage * st.own;
            for (const fx of st.applies) {
                if (!everyN(u, fx.every)) continue;
                const what = applyEffect(s, e, fx, u.uid, u.def.id, last);
                if (what) s.events.push({ k: 'fx', what, eid: e.id, x: e.x, z: e.z });
            }
        }
        u.face = Math.atan2(t.x - u.x, t.z - u.z);
        s.events.push({ k: 'hit', uid: u.uid, eid: t.id, x: u.x, z: u.z, tx: t.x, tz: t.z, shape: st.shape.kind });
    }
    u.cd = st.cooldown;
    const z = st.sleep;
    if (z && z.chance > 0 && sleepRoll(s, u) < z.chance) {
        u.sleep = z.dur;
        s.events.push({ k: 'sleep', uid: u.uid, owner: u.owner });
    }
}

/** a dozer's roll after an attack, in [0, 1): from the match seed, the unit and its attack count, so it is the same
 *  on every client and doesn't move the match's own Rng (waves stay the same whoever is on the team) */
export const sleepRoll = (s: State, u: Placed): number => hashSeed(s.o.seed, 'zz', u.uid, u.attacks) / 4294967296;

/** burn amplifiers (Akari) in play: where they stand and how far they reach */
function burnAmps(s: State): { x: number; z: number; r2: number; a: number }[] {
    const out: { x: number; z: number; r2: number; a: number }[] = [];
    for (const u of s.units) for (const a of u.stats.auras) if (a.kind === 'burnAmp') out.push({ x: u.x, z: u.z, r2: u.stats.range ** 2, a: a.amount });
    return out;
}

function stepEnemies(s: State, dt: number): void {
    const amps = burnAmps(s);
    const pos: [number, number] = [0, 0];
    for (const e of s.enemies) {
        if (e.dead) continue;
        const st = e.st;
        tickStatus(st, dt);
        // damage over time
        if (st.burns.length) {
            let amp = 0;
            for (const a of amps) if ((a.x - e.x) ** 2 + (a.z - e.z) ** 2 <= a.r2) amp = Math.max(amp, a.a);
            for (const d of st.burns) hurt(e, dotDamage(e, d, 'burn', amp, dt), s.byUid.get(d.uid));
        }
        for (const d of st.bleeds) hurt(e, dotDamage(e, d, 'bleed', 0, dt), s.byUid.get(d.uid));
        // healing (bleeding stops it)
        if (e.regen > 0 && !st.bleeds.length) e.hp = Math.min(e.max, e.hp + e.regen * e.max * dt);
        const heals = e.def.heals;
        if (heals) {
            for (const o of s.enemies) {
                if (o === e || o.dead || o.st.bleeds.length) continue;
                if ((o.x - e.x) ** 2 + (o.z - e.z) ** 2 <= heals.radius ** 2) o.hp = Math.min(o.max, o.hp + heals.rate * o.max * dt);
            }
        }
        // boss phases
        const phases = e.def.phases;
        if (phases) {
            while (e.phase + 1 < phases.length && e.hp <= e.max * phases[e.phase + 1]!.at) {
                const ph = phases[++e.phase]!;
                if (ph.regen !== undefined) e.regen = ph.regen;
                if (ph.shield !== undefined) e.shield = ph.shield;
                if (ph.flying !== undefined) e.flying = ph.flying || s.rules.allFlying;
                if (ph.speed !== undefined) e.speed = e.def.speed * ph.speed * s.rules.enemySpeed;
                e.summonT = 1;
                s.events.push({ k: 'fx', what: 'phase', eid: e.id, x: e.x, z: e.z });
            }
            const sum = e.phase >= 0 ? phases[e.phase]!.summon : undefined;
            if (sum && !held(e)) {
                e.summonT -= dt;
                if (e.summonT <= 0) {
                    e.summonT = sum.every;
                    const d = s.o.catalog.enemy(sum.enemy);
                    if (d) for (let i = 0; i < sum.count; i++) spawnEnemy(s, d, e.path, Math.max(0, e.dist - 2 - i * 1.5), e.scale * 0.5, e.wave);
                }
            }
        }
        // walking
        const path = s.paths[e.path]!;
        e.dist += e.speed * speedShare(e) * dt;
        if (e.dist >= path.length) {
            e.dead = true;
            const dmg = e.boss ? s.base : e.def.leak;
            s.base = Math.max(0, s.base - dmg);
            s.report.leaks++;
            s.events.push({ k: 'leak', eid: e.id, dmg });
            continue;
        }
        path.pos(e.dist, pos);
        e.x = pos[0]; e.z = pos[1];
    }
}

function stepUnits(s: State, dt: number): void {
    for (const u of s.units) {
        if (u.stats.ability) {
            u.abil = Math.max(0, u.abil - dt);
            u.active = Math.max(0, u.active - dt);
            if (u.active <= 0) continue;
        }
        if (u.stats.damage <= 0) continue;
        if (u.sleep > 0) {
            u.sleep = Math.max(0, u.sleep - dt);
            if (u.sleep > 0) continue;
            s.events.push({ k: 'wake', uid: u.uid, owner: u.owner });
        }
        u.cd -= dt * (1 + Math.min(0.6, u.buff.speed));
        if (u.cd > 0) continue;
        const c = candidates(s, u);
        if (!c.length) { u.cd = 0; continue; }
        attack(s, u, c);
    }
}

function collectDead(s: State): void {
    let any = false;
    for (const e of s.enemies) {
        if (e.dead) { any = true; continue; }
        if (e.hp > 0) continue;
        e.dead = true; any = true;
        const killer = s.byUid.get(e.lastBy);
        payKill(s, e, killer);
        s.report.kills++;
        if (e.boss) s.report.bossKills++;
        if (killer) { killer.kills++; const rp = s.report.players[killer.owner]; if (rp) rp.kills++; }
        for (const uid of e.hitBy) {
            const u = s.byUid.get(uid);
            if (!u) continue;
            u.takedowns++;
            const rp = s.report.players[u.owner];
            if (rp) rp.takedowns[u.def.id] = (rp.takedowns[u.def.id] ?? 0) + 1;
        }
        const split = e.def.split, d = split && s.o.catalog.enemy(split.enemy);
        if (split && d) for (let i = 0; i < split.count; i++) spawnEnemy(s, d, e.path, Math.max(0, e.dist - i * 1.2), e.scale, e.wave);
        s.events.push({ k: 'die', eid: e.id, x: e.x, z: e.z, boss: e.boss, by: killer?.owner ?? null });
    }
    if (any) s.enemies = s.enemies.filter((e) => !e.dead);
}

function end(s: State, won: boolean): void {
    s.phase = won ? 'won' : 'lost';
    s.report.won = won;
    s.report.waves = won ? s.waves : Math.max(0, s.wave - 1);
    s.report.seconds = Math.round(s.t);
    s.events.push({ k: 'end', won });
}

/** move the match on by `dt` seconds (the game uses 1/30) */
export function step(s: State, dt: number): void {
    if (s.phase === 'won' || s.phase === 'lost') return;
    s.t += dt; s.tick++;
    if (s.dirty) applySupports(s);

    const allSkip = s.players.length > 0 && s.players.every((p) => p.skip);
    if (s.phase === 'prep') {
        if (s.t >= s.nextAt || allSkip) startWave(s, 1);
    } else {
        while (s.spawns.length && s.spawns[0]!.at <= s.t) {
            const sp = s.spawns.shift()!, d = s.o.catalog.enemy(sp.enemy);
            if (d) spawnEnemy(s, d, sp.path, 0, sp.hp, sp.wave);
        }
        if (!s.spawned && !s.spawns.some((x) => x.wave === s.wave)) { s.spawned = true; s.nextAt = s.t + WAVE_TIMEOUT; }
        const last = s.waves > 0 && s.wave >= s.waves;
        if (s.spawned && !s.enemies.length && !s.spawns.length) {
            if (last) { end(s, true); return; }
            s.nextAt = Math.min(s.nextAt, s.t + BREATHER);
        }
        if (!last && s.spawned && allSkip) {
            s.report.skips++;
            for (const p of s.players) give(s, p.id, Math.round(waveCash(s, s.wave) * SKIP_BONUS), 'skip');
            startWave(s, s.wave + 1);
        } else if (!last && s.t >= s.nextAt) startWave(s, s.wave + 1);
    }

    stepEnemies(s, dt);
    stepUnits(s, dt);
    collectDead(s);
    if (s.base <= 0) end(s, false);
}

/** take the events that happened since the last call */
export function drainEvents(s: State): State['events'] {
    const ev = s.events;
    s.events = [];
    return ev;
}
