// What a co-op guest checks before it trusts the sim. The sim runs the match, so a guest can't re-run it, but it
// can refuse what it has itself seen to be false: a selection that names things that don't exist, a win in a
// match it saw end early, more waves than it watched, more kills than there were enemies, no leaks when it saw
// the gate get hit. Rewards are paid from the smaller of the sim's claim and what this guest saw.

import { CATALOG, WORLDS, actOf } from '../content/index';
import { MODIFIERS } from '../content/modifiers';
import { isFarm } from '../core/placement';
import type { MatchReport, State } from '../core/state';
import type { Selection, Snapshot } from './protocol';

const MAX_ID = 1_000_000;
const MAX_BOSSES = 200;
/** effects can land many times on one enemy (burn ticks, re-freezes): a generous bound per enemy */
const EFFECTS_PER_ENEMY = 40;

const isMod = (id: unknown): id is string => typeof id === 'string' && Object.prototype.hasOwnProperty.call(MODIFIERS, id);
const int = (v: unknown, lo: number, hi: number): number => (typeof v === 'number' && isFinite(v) ? Math.max(lo, Math.min(hi, Math.floor(v))) : lo);

/** a selection from the network: known world, act of that world, known curses, a short challenge key; else null */
export function cleanSel(v: unknown): Selection | null {
    if (!v || typeof v !== 'object') return null;
    const o = v as Record<string, unknown>;
    if (o.mode !== 'story' && o.mode !== 'infinite' && o.mode !== 'challenge') return null;
    if (typeof o.world !== 'string' || !WORLDS.some((w) => w.id === o.world)) return null;
    let act: string | null = null;
    if (o.mode !== 'infinite') {
        if (typeof o.act !== 'string') return null;
        const a = actOf(o.act);
        if (!a || a.world.id !== o.world) return null;
        act = o.act;
    }
    const curses: string[] = [];
    if (Array.isArray(o.curses)) for (const c of o.curses.slice(0, 16)) if (isMod(c) && !curses.includes(c)) curses.push(c);
    let challenge: string | null = null, mod: string | null = null;
    if (o.mode === 'challenge') {
        if (typeof o.challenge !== 'string' || o.challenge.length > 24 || !/^\d+:\d+$/.test(o.challenge)) return null;
        challenge = o.challenge;
        if (isMod(o.mod)) mod = o.mod;
    }
    return { mode: o.mode, world: o.world, act, hard: o.hard === true, curses, challenge, mod };
}

/** what a guest has seen of the match, from the sim's snapshots */
export interface EndView {
    /** the act's wave count, from the act itself (0 = Infinite) */
    total: number;
    /** the last wave a snapshot showed */
    wave: number;
    /** highest enemy id seen: enemies are numbered as they spawn, so this bounds the kills */
    maxId: number;
    bosses: Set<number>;
    leaks: number;
    /** my placed units: most at once, farms (by uid), unit ids */
    myMax: number;
    myFarms: Set<number>;
    myUnits: Set<string>;
}

export function newEndView(total: number): EndView {
    return { total, wave: 0, maxId: -1, bosses: new Set(), leaks: 0, myMax: 0, myFarms: new Set(), myUnits: new Set() };
}

/** note a snapshot, after it went into the mirror `s` */
export function observeSnap(v: EndView, n: Snapshot, s: State, me: string): void {
    v.wave = int(s.wave, 0, 100_000);
    if (Array.isArray(n.e)) for (const e of n.e) {
        if (!Array.isArray(e)) continue;
        const id = e[0];
        if (typeof id !== 'number' || !isFinite(id) || id < 0 || id > MAX_ID) continue;
        if (id > v.maxId) v.maxId = Math.floor(id);
        if (v.bosses.size < MAX_BOSSES && typeof e[1] === 'string' && CATALOG.enemy(e[1])?.traits.includes('boss')) v.bosses.add(id);
    }
    if (Array.isArray(n.ev)) for (const e of n.ev) if (e && (e as { k?: unknown }).k === 'leak') v.leaks++;
    let mine = 0;
    for (const u of s.units) {
        if (u.owner !== me) continue;
        mine++;
        v.myUnits.add(u.def.id);
        if (isFarm(u.def)) v.myFarms.add(u.uid);
    }
    v.myMax = Math.max(v.myMax, mine);
}

/** the sim says the match is over: the result this guest will pay itself from */
export function settleEnd(report: unknown, waves: unknown, v: EndView, me: string, team: string[]): { report: MatchReport; waves: number } {
    const r = (report && typeof report === 'object' ? report : {}) as Record<string, unknown>;
    const won = r.won === true && v.total > 0 && v.wave >= v.total;
    const w = won ? v.total : Math.min(int(waves, 0, 100_000), v.wave);
    const enemies = v.maxId + 1;
    const players = (r.players && typeof r.players === 'object' ? r.players : {}) as Record<string, unknown>;
    const p = (players[me] && typeof players[me] === 'object' ? players[me] : {}) as Record<string, unknown>;
    const units = new Set<string>(v.myUnits);
    if (Array.isArray(p.units)) for (const u of p.units.slice(0, 12)) if (typeof u === 'string' && team.includes(u)) units.add(u);
    const takedowns: Record<string, number> = {};
    const td = (p.takedowns && typeof p.takedowns === 'object' ? p.takedowns : {}) as Record<string, unknown>;
    for (const id of team) if (td[id] !== undefined) takedowns[id] = int(td[id], 0, enemies);
    const effects: Record<string, number> = {};
    const ef = (r.effects && typeof r.effects === 'object' ? r.effects : {}) as Record<string, unknown>;
    for (const k of Object.keys(ef).slice(0, 16)) if (k.length <= 16) effects[k] = int(ef[k], 0, enemies * EFFECTS_PER_ENEMY);
    return {
        waves: w,
        report: {
            won, waves: w,
            leaks: Math.max(int(r.leaks, 0, 100_000), v.leaks),
            kills: int(r.kills, 0, enemies),
            bossKills: int(r.bossKills, 0, v.bosses.size),
            skips: int(r.skips, 0, w),
            seconds: int(r.seconds, 0, 86_400),
            players: {
                [me]: {
                    units: [...units], maxPlaced: Math.max(int(p.maxPlaced, 0, 1000), v.myMax),
                    farms: Math.max(int(p.farms, 0, 1000), v.myFarms.size), kills: int(p.kills, 0, enemies), takedowns,
                },
            },
            effects,
        },
    };
}

/** at most one message per peer every `gap` ms (the map keeps the last time each peer got through) */
export function rateOk(last: Map<string, number>, from: string, now: number, gap: number): boolean {
    const t = last.get(from);
    if (t !== undefined && now - t < gap) return false;
    if (last.size > 64 && t === undefined) last.clear();
    last.set(from, now);
    return true;
}

/** the sim's "say" is a reply to a command I sent (why it was refused): one reply per command, soon after it */
export class ReplyGate {
    private due: number[] = [];
    constructor(private within = 5000, private max = 4) {}
    /** I sent a command at `now` */
    sent(now: number): void { this.due.push(now + this.within); if (this.due.length > this.max) this.due.shift(); }
    /** a reply came in at `now`: may it be shown? */
    take(now: number): boolean {
        while (this.due.length && this.due[0]! < now) this.due.shift();
        if (!this.due.length) return false;
        this.due.shift();
        return true;
    }
}

/** text the sim may show me: short, one line, no control characters */
export const cleanSay = (text: unknown): string | null => {
    if (typeof text !== 'string') return null;
    const t = text.replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g, '').trim().slice(0, 80);
    return t || null;
};
