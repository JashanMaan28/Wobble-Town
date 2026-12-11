// Prop Hunt's rules, with no three.js and no DOM: the settings, the roster, who seeks each round, the phases and
// their timers, health, the penalty for hitting real props, taunts, scoring, the end of a round and of the game,
// and the messages that carry all of it.
//
// Online, the sim decides (round starts, the hunt, found hiders, stuns, round ends, the score) and sends a message;
// every screen, the sim included, applies the same message with apply(). The sim also sends a sync twice a second
// with everyone's health, role and score, so any screen can take over as the sim at any moment.

import type { Json } from '../../../shared/protocol';
import { clamp, seededRng, type Rng } from '../../engine/math';
import type { LobbyPlayer, RosterEntry } from '../types';
import { MAP_CHOICES } from './mapinfo';

// ---------- the numbers (tuned by hand in the old game) ----------
/** a hit on a hider; a hit on a real prop costs the seeker; a hit on a hider heals the seeker */
export const DMG = 12, MISS = 6, HEAL = 3;
/** how far the blaster reaches, seconds between shots */
export const RANGE = 90, FIRE = 0.3;
/** seconds between taunts, between prop changes; how far a hider can reach a prop to copy it */
export const TAUNT_CD = 12, CHANGE_CD = 1.2, REACH = 22;
/** aim lock after a hit (seconds); a seeker out of health is dizzy this long; a found hider is stunned this long */
export const LOCK_T = 2.5, STUN_T = 5, FOUND_STUN = 2.5;
/** the pause after a round; every this many seconds of the hunt each hider still hiding gets a point */
export const POST_T = 6, SURV_EVERY = 5;
/** points: a hit, finding a hider, a taunt, surviving the round, a seeker in a round the seekers won */
export const PTS = { hit: 1, find: 20, taunt: 3, survive: 30, seekWin: 15, tick: 1 } as const;

export type Diff = 'easy' | 'normal' | 'hard';
export interface DiffDef { notice: number; err: number; turn: number; test: number; flee: number; react: number }
/** how sharp the bots are */
export const DIFF: Record<Diff, DiffDef> = {
    easy: { notice: 0.022, err: 0.075, turn: 4, test: 9, flee: 0.3, react: 0.9 },
    normal: { notice: 0.038, err: 0.045, turn: 6, test: 13, flee: 0.55, react: 0.6 },
    hard: { notice: 0.065, err: 0.025, turn: 9, test: 20, flee: 0.75, react: 0.38 },
};

/** bot names and their account names */
export const BOT_NAMES: readonly (readonly [string, string])[] = [['Sir Lampsalot', 'sirlampsalot'], ['Crate Expectations', 'crate_exp'], ['Barrel Roll', 'barrelroll'], ['Mug Shot', 'mugshot99'], ['Teddy Spaghetti', 'teddyspag'],
    ['Couch Potato', 'couchpotato'], ['Cone Ranger', 'cone_ranger'], ['Tyre Kicker', 'tyrekicker'], ['Bin There', 'binthere'], ['Plant Daddy', 'plantdaddy'], ['Quackers', 'quackers_'],
    ['Boxanne', 'boxanne'], ['Chairman Meow', 'chairmanmeow'], ['Tabletop Tom', 'tabletoptom']];

export const TAUNTS = ['Boing!', 'Quack!', 'Whistle', 'Honk!', 'Giggle'] as const;

// ---------- settings ----------
export interface PropCfg {
    rounds: number;
    /** players (bots fill the empty spots) */
    n: number;
    hide: number;
    hunt: number;
    diff: Diff;
    /** auto taunt after this many quiet seconds (0 = off) */
    auto: number;
    /** a hit locks the seeker's aim on */
    lock: boolean;
    /** a found hider joins the seekers, or spectates */
    found: 'seek' | 'spec';
    /** the map's id, or 'random' (picked from the match's seed, see mapinfo.ts) */
    map: string;
}

const oneOf = <T extends string | number>(v: unknown, list: readonly T[], d: T): T => (list as readonly unknown[]).includes(v) ? v as T : d;

/** the host's settings, checked (they may have come over the network) */
export function readCfg(c: Record<string, Json>): PropCfg {
    return {
        rounds: oneOf(Number(c.rounds), [1, 2, 3, 4] as const, 3),
        n: oneOf(Number(c.n), [2, 4, 6, 8, 10, 12] as const, 8),
        hide: oneOf(Number(c.hide), [5, 10, 20, 30, 45] as const, 30),
        hunt: oneOf(Number(c.hunt), [20, 30, 60, 120, 180, 240] as const, 180),
        diff: oneOf(c.diff as string, ['easy', 'normal', 'hard'] as const, 'normal'),
        auto: oneOf(Number(c.auto), [0, 20, 30, 45] as const, 30),
        lock: c.lock === undefined ? true : c.lock === true || c.lock === 1 || c.lock === 'on',
        found: c.found === 'spec' ? 'spec' : 'seek',
        map: oneOf(c.map as string, MAP_CHOICES, 'depot'),
    };
}

// ---------- the roster ----------
export interface PropEntry extends RosterEntry {
    user: string;
    party: string | null;
    /** a seeker in round 1 */
    seek: boolean;
}

export function shuffle<T>(a: T[], rnd: Rng): T[] {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = a[i]!; a[i] = a[j]!; a[j] = t; }
    return a;
}

/** who plays: the players, then bots up to the player count; round 1's seekers are picked the same way as later rounds' */
export function buildRoster(a: { cfg: Record<string, Json>; players: LobbyPlayer[]; seed: number }, avatar?: (name: string, rnd: Rng) => Json): PropEntry[] {
    const cfg = readCfg(a.cfg), rnd = seededRng((a.seed >>> 0) || 1);
    const humans = a.players.slice(0, 12), n = clamp(Math.max(cfg.n, humans.length), 2, 12);
    const out: PropEntry[] = humans.map((p) => ({ id: p.id, name: String(p.name || 'Player').slice(0, 24), bot: false, user: String(p.name || 'Player').slice(0, 24), party: p.party ?? null, seek: false }));
    const names = shuffle(BOT_NAMES.filter(([nm]) => !out.some((r) => r.name === nm)).map((x) => [...x] as [string, string]), rnd);
    for (let b = 1; out.length < n; b++) {
        const [name, user] = names.pop() ?? ['Bot', 'bot'];
        const e: PropEntry = { id: 'bot' + b, name, bot: true, user, party: null, seek: false };
        if (avatar) e.av = avatar(name, rnd);
        out.push(e);
    }
    const seekers = pickSeekers(out.map((e) => ({ seekN: 0, party: e.party, gone: false })), rnd);
    out.forEach((e, i) => { e.seek = seekers.has(i); });
    return out;
}

/** a roster entry read back (it came over the network) */
export function readEntry(e: RosterEntry): PropEntry {
    return {
        ...e,
        name: String(e.name || 'Player').slice(0, 24),
        user: typeof e.user === 'string' ? e.user.slice(0, 24) : String(e.name || 'Player'),
        party: typeof e.party === 'string' ? e.party : null,
        seek: e.seek === true,
    };
}

/**
 * Who seeks this round: about a third of everyone, whoever has sought least first; ties are random, except that a
 * party draws one shared number so it seeks (or hides) together, and the seats are filled party by party so a party
 * is never split (a party bigger than the seats seeks on its own).
 */
export function pickSeekers(list: readonly { seekN: number; party: string | null; gone: boolean }[], rnd: Rng): Set<number> {
    const live = list.map((_, i) => i).filter((i) => !list[i]!.gone);
    const S = Math.max(1, Math.round(live.length / 3));
    const rk: number[] = [], pk: Record<string, number> = {};
    for (const i of live) { rk[i] = rnd(); const p = list[i]!.party; if (p && pk[p] === undefined) pk[p] = rnd(); }
    const key = (i: number) => { const p = list[i]!.party; return p ? pk[p]! : rk[i]!; };
    const order = [...live].sort((a, b) => (list[a]!.seekN - list[b]!.seekN) || (key(a) - key(b)) || (rk[a]! - rk[b]!));
    const groups: { party: string | null; list: number[] }[] = [];
    for (const i of order) {
        const p = list[i]!.party, g = p ? groups.find((x) => x.party === p) : undefined;
        if (g) g.list.push(i); else groups.push({ party: p, list: [i] });
    }
    const seekers = new Set<number>();
    for (const g of groups) if (seekers.size + g.list.length <= S) g.list.forEach((i) => seekers.add(i));
    if (!seekers.size && groups.length) groups[0]!.list.forEach((i) => seekers.add(i));
    return seekers;
}

// ---------- the match state ----------
export type Role = 'hider' | 'seeker' | 'spec' | 'gone';
export type Phase = 'idle' | 'hide' | 'hunt' | 'post' | 'over';

/** one player or bot, as the rules see it */
export interface PEnt {
    i: number;
    /** the player's id, or 'bot3' */
    id: string;
    human: boolean;
    name: string;
    party: string | null;
    role: Role;
    /** found this round (a seeker who was a hider) */
    caught: boolean;
    /** the prop type, -1 = none */
    prop: number;
    hp: number;
    stunT: number;
    score: number; finds: number; surv: number; taunts: number;
    /** rounds sought so far */
    seekN: number;
    fireCd: number; tauntCd: number; changeCd: number;
    /** seconds until an auto taunt */
    autoT: number;
    gone: boolean;
}

export function makeEnt(i: number, e: PropEntry): PEnt {
    return {
        i, id: e.id, human: !e.bot, name: e.name, party: e.party, role: e.seek ? 'seeker' : 'hider', caught: false, prop: -1, hp: 100, stunT: 0,
        score: 0, finds: 0, surv: 0, taunts: 0, seekN: 0, fireCd: 0, tauntCd: 0, changeCd: 0, autoT: 0, gone: false,
    };
}

// ---------- the messages the sim sends (JSON, reliable) ----------
/** a round starts: roles (s seeker, h hider, x gone), the hide time, scores and how often each has sought */
export interface RoundMsg { k: 'rs'; n: number; ro: string; t: number; sc: number[]; sk: number[] }
/** the hunt starts */
export interface HuntMsg { k: 'hu'; t: number }
/** hider t was found by by (-1 = unknown); v = they spectate now */
export interface FoundMsg { k: 'fd'; t: number; by: number; v: 0 | 1 }
/** seeker i hit too many real props */
export interface StunMsg { k: 'stun'; i: number }
/** a found seeker spectates now */
export interface SpecMsg { k: 'vw'; i: number }
/** the round is over: w = who won it (h hiders, s seekers) */
export interface RoundEndMsg { k: 're'; w: 'h' | 's'; t: number; sc: number[]; sv: number[] }
/** everyone's state, twice a second. ro: h hider, s seeker, c found seeker, v spectating, x gone */
export interface SyncMsg { k: 'sy'; ph: Phase; t: number; n: number; ht: number; hp: number[]; st: number[]; ro: string; sc: number[]; fd: number[]; sv: number[]; ta: number[]; sk: number[] }
/** the game is over */
export interface OverMsg { k: 'over'; rows: ResultRow[]; rounds: number }
export type SimMsg = RoundMsg | HuntMsg | FoundMsg | StunMsg | SpecMsg | RoundEndMsg | SyncMsg | OverMsg;

// ---------- what anyone sends about their own player (or the sim about its bots) ----------
/** a shot: from, to, what it hit (0 nothing, 1 a real prop, 2 a hider) and which */
export interface ShotMsg { k: 'sh'; i: number; f: [number, number, number]; e: [number, number, number]; r: 0 | 1 | 2; x: number }
/** a taunt: which sound, auto or not */
export interface TauntMsg { k: 'ta'; i: number; s: number; a: 0 | 1 }
/** a found seeker asks the sim to spectate instead */
export interface AskSpecMsg { k: 'sp'; i: number }
export type PlayerMsg = ShotMsg | TauntMsg | AskSpecMsg;
/** what the sim sends a watcher who just arrived */
export interface SnapMsg { k: 'snap'; sy: SyncMsg; over: OverMsg | null }
export type PropMsg = SimMsg | PlayerMsg | SnapMsg;

export interface ResultRow { i: number; name: string; sc: number; fd: number; sv: number; ta: number; gone: 0 | 1 }

// ---------- the sim checks what players say they did ----------
type P3 = readonly [number, number, number];
const dist3 = (a: P3, b: P3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** how far (studs) what someone reports may be from where the sim sees them (interpolation lag, muzzle offset) */
export const POS_SLACK = 12;
/** a taunt this early (s) before its cooldown is up still counts (it was sent on time, the clocks drift a little) */
export const TAUNT_SLACK = 1;

/**
 * sim: a seeker's shot arrived. Shots may arrive bunched (two at once after a hiccup) but never faster than FIRE on
 * average: each one adds FIRE to the seeker's cooldown, and one that finds more than a shot's worth waiting is dropped.
 */
export function takeShot(e: PEnt): boolean {
    if (e.fireCd > FIRE) return false;
    e.fireCd = Math.max(0, e.fireCd) + FIRE;
    return true;
}

/**
 * sim: a shot that says it hit a hider must fit what the sim sees: fired from near the seeker, no longer than the
 * blaster reaches, ending on the hider (size = the hider's biggest extent), with the seeker within reach of them.
 * shooter/target are the feet positions the sim has.
 */
export function shotPlausible(a: { shooter: P3; target: P3; size: number; from: P3; end: P3 }): boolean {
    if (dist3(a.from, a.shooter) > POS_SLACK) return false;
    if (dist3(a.from, a.end) > RANGE + 1) return false;
    if (dist3(a.end, a.target) > a.size + POS_SLACK) return false;
    return dist3(a.shooter, a.target) <= RANGE + 2 * POS_SLACK;
}

/** sim: a hider's taunt arrived; it only scores once per TAUNT_CD (an early one is ignored) */
export function takeTaunt(e: PEnt, auto: boolean): boolean {
    if (auto) return true;
    if (e.tauntCd > TAUNT_SLACK) return false;
    e.tauntCd = TAUNT_CD;
    return true;
}

const ROLE_CODE: Record<string, Role> ={ h: 'hider', s: 'seeker', c: 'seeker', v: 'spec', x: 'gone' };

export class PropRules {
    phase: Phase = 'idle';
    t = 0;
    round = 0;
    hTotal = 0;
    /** sim: time toward the next survival point, time to the next sync, something changed */
    survT = 0;
    syncT = 0;
    dirty = false;
    over: OverMsg | null = null;

    /**
     * @param hp each prop type's health
     * @param emit sim only: send a message to everyone and apply it here at once
     */
    constructor(readonly cfg: PropCfg, readonly ents: PEnt[], readonly hp: readonly number[], public emit: (m: SimMsg) => void = (m) => this.apply(m)) {}

    maxHp(e: PEnt): number { return e.role === 'hider' && e.prop >= 0 ? this.hp[e.prop] ?? 100 : 100; }
    live(): PEnt[] { return this.ents.filter((e) => !e.gone); }
    hiding(): number { return this.ents.filter((e) => !e.gone && e.role === 'hider').length; }

    // ---------- every screen, every step ----------
    /** the clock and everyone's cooldowns (every screen runs this; the sim's sync corrects the clock) */
    tick(dt: number): void {
        if (this.phase === 'over') return;
        this.t = Math.max(-1, this.t - dt);
        for (const e of this.ents) { if (e.stunT > 0) e.stunT -= dt; e.fireCd -= dt; e.tauntCd -= dt; e.changeCd -= dt; }
    }

    // ---------- the sim decides ----------
    /** start round n; `seekers` = who seeks (round 1 from the roster, later ones from pickSeekers) */
    startRound(n: number, seekers: Set<number>): void {
        for (const i of seekers) { const e = this.ents[i]; if (e && !e.gone) e.seekN++; }
        this.emit({
            k: 'rs', n, ro: this.ents.map((e) => e.gone ? 'x' : seekers.has(e.i) ? 's' : 'h').join(''), t: this.cfg.hide,
            sc: this.ents.map((e) => e.score), sk: this.ents.map((e) => e.seekN),
        });
    }

    /** the next round's seekers */
    nextSeekers(rnd: Rng): Set<number> { return pickSeekers(this.ents, rnd); }

    startHunt(): void { this.emit({ k: 'hu', t: this.cfg.hunt }); }

    /** a shot that hit a real prop (1) or a hider (2) */
    shot(sh: PEnt | undefined, kind: number, idx: number): void {
        if (this.phase !== 'hunt' || !sh || sh.role !== 'seeker' || sh.gone || sh.stunT > 0) return;
        if (kind === 2) {
            const t = this.ents[idx]; if (!t || t.gone || t.role !== 'hider') return;
            t.hp -= DMG; sh.hp = Math.min(100, sh.hp + HEAL); sh.score += PTS.hit; this.dirty = true;
            if (t.hp <= 0) this.found(t, sh);
        } else if (kind === 1) {
            sh.hp -= MISS; this.dirty = true;
            if (sh.hp <= 0) { sh.hp = 0; this.emit({ k: 'stun', i: sh.i }); }
        }
    }

    found(t: PEnt, by: PEnt): void {
        by.score += PTS.find; by.finds++; this.dirty = true;
        this.emit({ k: 'fd', t: t.i, by: by.i, v: this.cfg.found === 'spec' ? 1 : 0 });
        this.check();
    }

    /** a found seeker asked to spectate */
    spectate(e: PEnt | undefined): void {
        if (!e || e.gone || e.role !== 'seeker' || !e.caught || this.phase !== 'hunt') return;
        this.emit({ k: 'vw', i: e.i });
        this.check();
    }

    /** a taunt scores during the hunt (auto taunts don't) */
    taunted(e: PEnt | undefined, auto: boolean): void {
        if (e && this.phase === 'hunt' && e.role === 'hider' && !auto) { e.score += PTS.taunt; e.taunts++; this.dirty = true; }
    }

    /** a hider changed prop: health keeps its proportion of the new maximum */
    propChanged(e: PEnt, was: number, now: number): void {
        if (e.role !== 'hider') return;
        const om = was >= 0 ? this.hp[was] ?? 100 : 100, nm = now >= 0 ? this.hp[now] ?? 100 : 100;
        e.hp = Math.max(1, Math.round(e.hp / om * nm)); this.dirty = true;
    }

    endRound(w: 'h' | 's'): void {
        for (const e of this.ents) if (!e.gone) {
            if (w === 'h' && e.role === 'hider') { e.score += PTS.survive; e.surv++; }
            if (w === 's' && e.role === 'seeker' && !e.caught) e.score += PTS.seekWin;
        }
        this.emit({ k: 're', w, t: POST_T, sc: this.ents.map((e) => e.score), sv: this.ents.map((e) => e.surv) });
    }

    /** the round is won when every hider is found, or every seeker is gone */
    check(): void {
        if (this.phase !== 'hunt') return;
        const live = this.live();
        if (!live.some((e) => e.role === 'hider')) this.endRound('s');
        else if (!live.some((e) => e.role === 'seeker')) this.endRound('h');
    }

    endGame(): void {
        if (this.over) return;
        this.emit({ k: 'over', rows: this.rows(), rounds: this.round });
    }

    rows(): ResultRow[] { return this.ents.map((e) => ({ i: e.i, name: e.name, sc: e.score, fd: e.finds, sv: e.surv, ta: e.taunts, gone: e.gone ? 1 : 0 })); }

    /** the sim's step: dizzy seekers come back with half health, the phases move on, hiders score, the sync goes out */
    simStep(dt: number, rnd: Rng, online: boolean): void {
        if (this.phase === 'over') return;
        for (const e of this.ents) if (e.stunT > 0 && e.stunT - dt <= 0 && e.hp <= 0 && e.role === 'seeker') { e.hp = 50; this.dirty = true; }
        if (this.phase === 'hide' && this.t <= 0) this.startHunt();
        else if (this.phase === 'hunt') {
            this.survT += dt;
            if (this.survT >= SURV_EVERY) { this.survT -= SURV_EVERY; for (const e of this.ents) if (!e.gone && e.role === 'hider') e.score += PTS.tick; this.dirty = true; }
            if (this.t <= 0) this.endRound('h'); else this.check();
        } else if (this.phase === 'post' && this.t <= 0) {
            if (this.round < this.cfg.rounds) this.startRound(this.round + 1, this.nextSeekers(rnd)); else this.endGame();
        }
        if (!online) return;
        this.syncT -= dt;
        if ((this.phase as Phase) !== 'over' && (this.syncT <= 0 || (this.dirty && this.syncT < 0.38))) {
            this.syncT = 0.5; this.dirty = false;
            this.emit(this.sync());
        }
    }

    sync(): SyncMsg {
        const r1 = (v: number) => Math.round(v * 10) / 10;
        return {
            k: 'sy', ph: this.phase, t: r1(this.t), n: this.round, ht: this.hTotal,
            hp: this.ents.map((e) => Math.round(e.hp)), st: this.ents.map((e) => r1(Math.max(0, e.stunT))),
            ro: this.ents.map((e) => e.gone ? 'x' : e.role === 'hider' ? 'h' : e.role === 'spec' ? 'v' : e.caught ? 'c' : 's').join(''),
            sc: this.ents.map((e) => e.score), fd: this.ents.map((e) => e.finds), sv: this.ents.map((e) => e.surv), ta: this.ents.map((e) => e.taunts), sk: this.ents.map((e) => e.seekN),
        };
    }

    // ---------- every screen applies what the sim decided ----------
    apply(m: SimMsg, rnd: Rng = Math.random): void {
        switch (m.k) {
            case 'rs': {
                this.round = m.n; this.phase = 'hide'; this.t = m.t; this.survT = 0;
                this.ents.forEach((e, i) => {
                    if (m.ro[i] === 'x') { this.gone(e); return; }
                    if (e.gone) return;
                    e.role = m.ro[i] === 's' ? 'seeker' : 'hider'; e.caught = false; e.hp = 100; e.stunT = 0; e.fireCd = 0; e.tauntCd = 0; e.changeCd = 0;
                    e.score = m.sc[i] ?? e.score; e.seekN = m.sk[i] ?? e.seekN;
                });
                this.hTotal = this.hiding();
                break;
            }
            case 'hu':
                if (this.phase === 'hunt') { this.t = m.t; break; }
                this.phase = 'hunt'; this.t = m.t; this.survT = 0;
                for (const e of this.ents) e.autoT = this.cfg.auto ? this.cfg.auto * (0.45 + rnd() * 0.55) : 0;
                break;
            case 'fd': {
                const t = this.ents[m.t]; if (!t) break;
                if (m.v) this.makeSpec(t); else { t.role = 'seeker'; t.caught = true; t.hp = 100; t.stunT = FOUND_STUN; }
                break;
            }
            case 'stun': { const e = this.ents[m.i]; if (e) { e.stunT = STUN_T; e.hp = 0; } break; }
            case 'vw': { const e = this.ents[m.i]; if (e) this.makeSpec(e); break; }
            case 're':
                this.phase = 'post'; this.t = m.t;
                this.ents.forEach((e, i) => { e.score = m.sc[i] ?? e.score; e.surv = m.sv[i] ?? e.surv; });
                break;
            case 'sy': this.applySync(m); break;
            case 'over': this.over = m; this.phase = 'over'; m.rows.forEach((r) => { const e = this.ents[r.i]; if (e) { e.score = r.sc; e.finds = r.fd; e.surv = r.sv; e.taunts = r.ta; } }); break;
        }
    }

    makeSpec(e: PEnt): void { e.role = 'spec'; e.caught = true; e.hp = 100; e.stunT = 0; }

    gone(e: PEnt): void { e.gone = true; e.role = 'gone'; }

    /** someone left the match */
    left(e: PEnt): void { if (!e.gone) { this.gone(e); this.dirty = true; } }

    private applySync(d: SyncMsg): void {
        if (this.phase === 'over') return;
        if (d.n !== this.round) {
            // a watcher who came in late, or a round start that went missing: take the round as it stands
            this.round = d.n; this.phase = d.ph; this.t = d.t; this.hTotal = d.ht;
        }
        if (d.ph !== this.phase && this.phase !== 'post') { if (d.ph === 'hunt' && this.phase === 'hide') this.apply({ k: 'hu', t: d.t }); else if (d.ph === 'post') this.phase = 'post'; }
        this.t = d.t;
        if (d.ht) this.hTotal = d.ht;
        this.ents.forEach((e, i) => {
            const c = d.ro[i];
            if (c === undefined) return;
            if (c === 'x') { this.gone(e); return; }
            e.hp = d.hp[i] ?? e.hp;
            const st = d.st[i] ?? 0; if (st > 0 || e.stunT > 0) e.stunT = st;
            e.score = d.sc[i] ?? e.score; e.finds = d.fd[i] ?? e.finds; e.surv = d.sv[i] ?? e.surv; e.taunts = d.ta[i] ?? e.taunts; e.seekN = d.sk[i] ?? e.seekN;
            e.role = ROLE_CODE[c] ?? e.role; e.caught = c === 'c' || c === 'v';
        });
    }

    /** the results, best first (score, then hiders found) */
    static ranked(rows: readonly ResultRow[]): ResultRow[] { return [...rows].sort((a, b) => (b.sc - a.sc) || (b.fd - a.fd)); }

    /** did this player win? (top score, ties included) */
    static won(rows: readonly ResultRow[], i: number): boolean {
        const r = PropRules.ranked(rows), top = r[0], mine = r.find((x) => x.i === i);
        return !!top && !!mine && mine.sc === top.sc;
    }
}

// ---------- checking what arrives ----------
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const nums = (v: unknown, n: number): v is number[] => Array.isArray(v) && v.length <= 64 && v.length >= n && v.every(num);
const v3 = (v: unknown): v is [number, number, number] => Array.isArray(v) && v.length === 3 && v.every(num);
const str = (v: unknown, max = 64): v is string => typeof v === 'string' && v.length <= max;
const PHASES: readonly Phase[] = ['idle', 'hide', 'hunt', 'post', 'over'];

function readRows(v: unknown): ResultRow[] | null {
    if (!Array.isArray(v) || v.length > 64) return null;
    const out: ResultRow[] = [];
    for (const r of v) {
        if (!r || typeof r !== 'object' || Array.isArray(r)) return null;
        const o = r as Record<string, unknown>;
        if (!num(o.i) || !str(o.name) || !num(o.sc) || !num(o.fd) || !num(o.sv) || !num(o.ta)) return null;
        out.push({ i: o.i | 0, name: o.name, sc: o.sc, fd: o.fd | 0, sv: o.sv | 0, ta: o.ta | 0, gone: o.gone ? 1 : 0 });
    }
    return out;
}

function readSync(m: Record<string, unknown>): SyncMsg | null {
    if (!PHASES.includes(m.ph as Phase) || !num(m.t) || !num(m.n) || !str(m.ro) || !/^[hscvx]*$/.test(m.ro)) return null;
    const n = m.ro.length;
    if (!nums(m.hp, n) || !nums(m.st, n) || !nums(m.sc, n) || !nums(m.fd, n) || !nums(m.sv, n) || !nums(m.ta, n)) return null;
    return { k: 'sy', ph: m.ph as Phase, t: m.t, n: m.n | 0, ht: num(m.ht) ? m.ht | 0 : 0, hp: m.hp, st: m.st, ro: m.ro, sc: m.sc, fd: m.fd, sv: m.sv, ta: m.ta, sk: nums(m.sk, n) ? m.sk : new Array<number>(n).fill(0) };
}

/** a message from another screen, checked (nothing in it is trusted); null if it isn't one of ours */
export function parseMsg(d: Json | Uint8Array): PropMsg | null {
    if (!d || typeof d !== 'object' || Array.isArray(d) || d instanceof Uint8Array) return null;
    const m = d as Record<string, unknown>;
    switch (m.k) {
        case 'rs': return num(m.n) && str(m.ro) && /^[shx]*$/.test(m.ro) && num(m.t) && nums(m.sc, m.ro.length) ? { k: 'rs', n: m.n | 0, ro: m.ro, t: m.t, sc: m.sc, sk: nums(m.sk, m.ro.length) ? m.sk : new Array<number>(m.ro.length).fill(0) } : null;
        case 'hu': return num(m.t) ? { k: 'hu', t: m.t } : null;
        case 'fd': return num(m.t) && num(m.by) ? { k: 'fd', t: m.t | 0, by: m.by | 0, v: m.v ? 1 : 0 } : null;
        case 'stun': return num(m.i) ? { k: 'stun', i: m.i | 0 } : null;
        case 'vw': return num(m.i) ? { k: 'vw', i: m.i | 0 } : null;
        case 're': return (m.w === 'h' || m.w === 's') && num(m.t) && nums(m.sc, 0) && nums(m.sv, 0) ? { k: 're', w: m.w, t: m.t, sc: m.sc, sv: m.sv } : null;
        case 'sy': return readSync(m);
        case 'over': { const rows = readRows(m.rows); return rows && num(m.rounds) ? { k: 'over', rows, rounds: m.rounds | 0 } : null; }
        case 'sh': return num(m.i) && v3(m.f) && v3(m.e) && (m.r === 0 || m.r === 1 || m.r === 2) && num(m.x) ? { k: 'sh', i: m.i | 0, f: m.f, e: m.e, r: m.r, x: m.x | 0 } : null;
        case 'ta': return num(m.i) && num(m.s) ? { k: 'ta', i: m.i | 0, s: clamp(m.s | 0, 0, TAUNTS.length - 1), a: m.a ? 1 : 0 } : null;
        case 'sp': return num(m.i) ? { k: 'sp', i: m.i | 0 } : null;
        case 'snap': {
            const s = m.sy && typeof m.sy === 'object' && !Array.isArray(m.sy) ? readSync(m.sy as Record<string, unknown>) : null;
            if (!s) return null;
            const o = m.over && typeof m.over === 'object' ? m.over as Record<string, unknown> : null, rows = o ? readRows(o.rows) : null;
            return { k: 'snap', sy: s, over: rows && o && num(o.rounds) ? { k: 'over', rows, rounds: o.rounds | 0 } : null };
        }
        default: return null;
    }
}

/** is this a message only the sim may send? */
export const isSimMsg = (m: PropMsg): m is SimMsg => m.k === 'rs' || m.k === 'hu' || m.k === 'fd' || m.k === 'stun' || m.k === 'vw' || m.k === 're' || m.k === 'sy' || m.k === 'over';

/** m:ss */
export const fmtTime = (t: number): string => { const s = Math.max(0, Math.ceil(t)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
