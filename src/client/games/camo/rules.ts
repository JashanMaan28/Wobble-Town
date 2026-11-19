// The rules of Paint & Seek with no three.js and no network: who's in, who seeks when, the phases and their
// timers, finds, misses and the score, and who wins. The sim runs them (Rules.tick with sim = true); everyone
// else follows the sim's phase messages, but keeps the same state so they can take over if the sim leaves.

import type { Json } from '../../../shared/protocol';
import { randomAvatar } from '../../engine/avatar/items';
import { seededRng } from '../../engine/math';
import { BOT_NAMES } from '../../town/bots';
import type { LobbyPlayer, RosterEntry } from '../types';
import { DIFF, INTRO_T, MAX_ENTS, REVEAL_T, SCORE, isBody, type BodyId, type Diff } from './constants';

export type Phase = 'pre' | 'intro' | 'hide' | 'hunt' | 'reveal' | 'over';
export const PHASES: readonly Phase[] = ['pre', 'intro', 'hide', 'hunt', 'reveal', 'over'];
export type Role = 'hider' | 'seeker';

export interface CamoCfg {
    /** people in the match, bots fill the rest */
    players: number;
    /** 0 = everyone seeks once */
    rounds: number;
    hide: number;
    hunt: number;
    /** seekers a round, 0 = auto (2 with 7 or more players) */
    seekers: number;
    /** what a found hider does: join the seekers, or watch */
    found: 'seek' | 'spec';
    diff: Diff;
}

const oneOf = <T>(v: unknown, list: readonly T[], d: T): T => (list as readonly unknown[]).includes(v) ? v as T : d;
/** the host's settings, with anything odd replaced by the defaults */
export function readCfg(c: Record<string, Json>): CamoCfg {
    return {
        players: oneOf(Number(c.players), [4, 6, 8, 10], 6),
        rounds: oneOf(Number(c.rounds), [0, 2, 3, 4], 3),
        hide: oneOf(Number(c.hide), [45, 75, 100], 75),
        hunt: oneOf(Number(c.hunt), [120, 150, 210], 150),
        seekers: oneOf(Number(c.seekers), [0, 1, 2], 0),
        found: oneOf(c.found, ['seek', 'spec'] as const, 'seek'),
        diff: oneOf(c.diff, ['easy', 'normal', 'hard'] as const, 'normal'),
    };
}

// ---------- the roster ----------
export interface CamoEntry extends RosterEntry {
    user: string;
    /** how quickly a bot notices hiders (from the difficulty) */
    skill: number;
}

function shuffle<T>(a: T[], rnd: () => number): T[] {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!]; }
    return a;
}

/** the people in the lobby first, then bots up to the number of players the host picked */
export function buildRoster(a: { cfg: Record<string, Json>; players: LobbyPlayer[]; seed: number }): CamoEntry[] {
    const cfg = readCfg(a.cfg), rnd = seededRng(a.seed >>> 0 || 1), D = DIFF[cfg.diff];
    const humans = a.players.slice(0, MAX_ENTS);
    const n = Math.min(MAX_ENTS, Math.max(cfg.players, humans.length));
    const names = shuffle(BOT_NAMES.filter(([nm]) => !humans.some((h) => h.name === nm)).map(([nm, u]) => [nm, u] as [string, string]), rnd);
    const out: CamoEntry[] = humans.map((h) => ({ id: h.id, name: h.name, bot: false, pick: h.pick, user: h.name, skill: 1 }));
    for (let b = 1; out.length < n; b++) {
        const [name, user] = names.pop() ?? ['Bot', 'bot'];
        out.push({ id: 'bot' + b, name, user, bot: true, pick: {}, av: randomAvatar(name, rnd) as unknown as Json, skill: D.notice });
    }
    return out;
}

/** a roster entry read back (it came over the network) */
export function readEntry(e: RosterEntry): CamoEntry {
    return { ...e, name: String(e.name || 'Player').slice(0, 24), user: typeof e.user === 'string' ? e.user.slice(0, 24) : String(e.name || ''), skill: typeof e.skill === 'number' && Number.isFinite(e.skill) ? e.skill : 1 };
}

/** the body type a player picked in the lobby */
export const pickedBody = (e: RosterEntry): BodyId => { const b = (e.pick as Record<string, Json> | undefined)?.body; return isBody(b) ? b : 'small'; };

// ---------- who seeks when ----------
/** seekers a round: the setting, or 2 with 7 or more players; always at least 1 and fewer than everyone */
export function seekersPer(n: number, setting: number): number {
    const s = setting || (n >= 7 ? 2 : 1);
    return Math.max(1, Math.min(s, Math.max(1, n - 1)));
}

/** the seeking order: one bot first, then the people, then the other bots */
export function seekOrder(bots: readonly boolean[]): number[] {
    const hum: number[] = [], bts: number[] = [];
    bots.forEach((b, i) => (b ? bts : hum).push(i));
    return bts.length ? [bts[0]!, ...hum, ...bts.slice(1)] : hum;
}

export const roundsOf = (rounds: number, n: number, per: number): number => rounds ? rounds : Math.ceil(n / per);

/** round r's seekers */
export function seekersFor(r: number, order: readonly number[], per: number): number[] {
    const out: number[] = [];
    for (let k = 0; k < per; k++) { const e = order[(r * per + k) % order.length]!; if (!out.includes(e)) out.push(e); }
    return out;
}

export function phaseTime(ph: Phase, cfg: CamoCfg): number {
    switch (ph) {
        case 'intro': return INTRO_T;
        case 'hide': return cfg.hide;
        case 'hunt': return cfg.hunt;
        case 'reveal': return REVEAL_T;
        default: return 0;
    }
}

// ---------- the match ----------
export interface Player {
    i: number;
    /** connection id ('' for bots) */
    id: string;
    bot: boolean;
    name: string;
    role: Role;
    found: boolean;
    /** left the match */
    gone: boolean;
    /** found, and watching the rest of the round */
    spect: boolean;
    /** was a hider this round (found, now seeking) */
    wasHider: boolean;
    score: number;
    finds: number;
    misses: number;
    /** seconds spent hidden during hunts */
    hidT: number;
    /** rounds spent seeking */
    rounds: number;
}

export const newPlayer = (i: number, e: { id: string; name: string; bot: boolean }): Player => ({
    i, id: e.bot ? '' : e.id, bot: e.bot, name: e.name, role: 'hider', found: false, gone: false, spect: false, wasHider: false, score: 0, finds: 0, misses: 0, hidT: 0, rounds: 0,
});

export interface RulesHooks {
    /** a new round: roles are set; place everyone and reset their looks */
    round?(r: number): void;
    /** the phase changed (for everyone) */
    phase?(ph: Phase, was: Phase): void;
    /** a hider was found (by = -1 when we only learnt it from a phase message) */
    found?(h: number, by: number): void;
    /** sim: tell everyone the phase, the clock and the scores */
    sync?(): void;
    /** sim: the hunt ended and a find message should go out */
    sendFound?(h: number, by: number): void;
}

/** what the sim sends about the match: the round, the phase, its clock, the seekers and everyone's numbers */
export interface PhaseMsg { k: 'ph'; r: number; ph: Phase; t: number; sk: number[]; sc: number[]; fo: number[]; st: [number, number, number][] }

export class Rules {
    readonly players: Player[];
    readonly cfg: CamoCfg;
    readonly order: number[];
    readonly per: number;
    readonly rounds: number;
    phase: Phase = 'pre';
    t = 0;
    round = -1;
    sk: number[] = [];
    private syncT = 0;

    constructor(players: Player[], cfg: CamoCfg, public hooks: RulesHooks = {}) {
        this.players = players;
        this.cfg = cfg;
        this.per = seekersPer(players.length, cfg.seekers);
        this.order = seekOrder(players.map((p) => p.bot));
        this.rounds = roundsOf(cfg.rounds, players.length, this.per);
    }

    /** sim: the first round */
    start(): void { this.nextRound(); }

    hiders(): Player[] { return this.players.filter((p) => p.role === 'hider' && !p.found && !p.gone); }
    seekers(): Player[] { return this.players.filter((p) => p.role === 'seeker' && !p.gone); }

    /** every step. Only the sim scores and moves the phases on; everyone else just runs the clock down. */
    tick(dt: number, sim: boolean): void {
        if (this.phase === 'over' || this.phase === 'pre') return;
        this.t -= dt;
        if (!sim) { this.t = Math.max(0, this.t); return; }
        if (this.phase === 'hunt') {
            for (const p of this.hiders()) { p.score += dt; p.hidT += dt; }
            if (!this.hiders().length || !this.seekers().length) this.t = Math.min(this.t, 0);
        }
        if (this.t <= 0) {
            if (this.phase === 'intro') this.hostPhase('hide');
            else if (this.phase === 'hide') this.hostPhase('hunt');
            else if (this.phase === 'hunt') this.hostPhase('reveal');
            else if (this.phase === 'reveal') this.nextRound();
        }
        this.syncT -= dt;
        if (this.syncT <= 0) { this.syncT = 1; this.hooks.sync?.(); }
    }

    /** sim: change phase and tell everyone */
    hostPhase(ph: Phase): void {
        if (ph === 'reveal') for (const p of this.hiders()) p.score += SCORE.survive;
        // the final numbers are whole, as the phase message carries them, so every game ranks them the same
        if (ph === 'over') for (const p of this.players) { p.score = Math.round(p.score); p.hidT = Math.round(p.hidT); }
        this.enterPhase(ph, this.round, this.sk, phaseTime(ph, this.cfg));
        this.hooks.sync?.();
    }

    /** sim: the next round, or the end */
    nextRound(): void {
        const r = this.round + 1;
        if (r >= this.rounds) { this.round = r - 1; this.hostPhase('over'); return; }
        this.enterPhase('intro', r, seekersFor(r, this.order, this.per), INTRO_T);
        this.hooks.sync?.();
    }

    /** everyone: the phase changes (a new round sets up the roles first) */
    enterPhase(ph: Phase, r: number, sk: number[], t: number): void {
        if (r !== this.round) { this.round = r; this.sk = sk.slice(); if (ph !== 'over') this.setupRound(); }
        const was = this.phase;
        this.phase = ph; this.t = t;
        if (was !== ph) this.hooks.phase?.(ph, was);
    }

    private setupRound(): void {
        for (const p of this.players) {
            p.role = this.sk.includes(p.i) ? 'seeker' : 'hider';
            p.found = false; p.spect = false; p.wasHider = false;
            if (p.role === 'seeker') p.rounds++;
        }
        this.hooks.round?.(this.round);
    }

    /** sim: seeker `by` tagged hider `h`; true when it counts */
    find(h: number, by: number): boolean {
        const H = this.players[h], S = this.players[by];
        if (!H || !S || H.found || H.gone || H.role !== 'hider' || S.role !== 'seeker' || S.gone || this.phase !== 'hunt') return false;
        S.score += S.wasHider ? SCORE.findFound : SCORE.find; S.finds++;
        this.hooks.sendFound?.(h, by);
        this.onFound(h, by);
        this.hooks.sync?.();
        return true;
    }

    /** everyone: a hider was found. They join the seekers, or watch (the host's setting). */
    onFound(h: number, by: number): void {
        const H = this.players[h]; if (!H || H.found) return;
        H.found = true;
        if (this.cfg.found === 'seek') { H.role = 'seeker'; H.wasHider = true; }
        else H.spect = true;
        this.hooks.found?.(h, by);
    }

    /** sim: seeker `by` clicked scenery */
    miss(by: number): void {
        const S = this.players[by]; if (!S) return;
        S.score = Math.max(0, S.score - SCORE.miss); S.misses++;
    }

    /** someone left: they're out of the round (a seeker gone with no other seekers ends the hunt) */
    left(i: number): void { const p = this.players[i]; if (p) p.gone = true; }

    ranked(): Player[] { return [...this.players].sort((a, b) => b.score - a.score || b.finds - a.finds || a.i - b.i); }
    winner(): Player | null { return this.ranked()[0] ?? null; }

    // ---------- over the network ----------
    phaseMsg(): PhaseMsg {
        return {
            k: 'ph', r: this.round, ph: this.phase, t: Math.round(this.t * 10) / 10, sk: this.sk.slice(),
            sc: this.players.map((p) => Math.round(p.score)), fo: this.players.map((p) => p.found ? 1 : 0),
            st: this.players.map((p) => [p.finds, p.misses, Math.round(p.hidT)]),
        };
    }

    /** a phase message from the sim (already checked to come from the sim) */
    applyPhase(m: PhaseMsg): void {
        // the numbers first, so a new phase (the results) already sees them
        m.sc.forEach((v, i) => { const p = this.players[i]; if (p) p.score = v; });
        m.st.forEach((v, i) => { const p = this.players[i]; if (p) { p.finds = v[0]; p.misses = v[1]; p.hidT = v[2]; } });
        if (m.ph !== this.phase || m.r !== this.round) this.enterPhase(m.ph, m.r, m.sk, m.t);
        else this.t = m.t;
        m.fo.forEach((v, i) => { const p = this.players[i]; if (v && p && !p.found && p.role === 'hider') this.onFound(i, -1); });
    }
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** a phase message off the wire, or null */
export function readPhaseMsg(d: Record<string, Json>, n: number): PhaseMsg | null {
    if (d.k !== 'ph' || !isNum(d.r) || !isNum(d.t) || !PHASES.includes(d.ph as Phase)) return null;
    const ints = (v: Json | undefined, len: number) => Array.isArray(v) && v.length <= len && v.every(isNum) ? v as number[] : null;
    const sk = ints(d.sk, n), sc = ints(d.sc, n), fo = ints(d.fo, n);
    if (!sk || !sc || !fo || sk.some((i) => i < 0 || i >= n)) return null;
    const st = Array.isArray(d.st) && d.st.length <= n && d.st.every((x) => Array.isArray(x) && x.length === 3 && x.every(isNum)) ? d.st as [number, number, number][] : null;
    if (!st) return null;
    return { k: 'ph', r: d.r | 0, ph: d.ph as Phase, t: d.t, sk, sc, fo, st };
}

/** 1:05 */
export const fmt = (s: number): string => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
