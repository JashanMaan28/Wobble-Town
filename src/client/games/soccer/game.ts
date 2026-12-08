// One Wobbly Soccer match, all four ways, with no engine and no DOM (match.ts plugs it into the engine).
//
//   alone            runs the sim: my buttons (and friends' on the same keyboard), the bots, the rules
//   online, the sim  the same, plus everyone else's buttons from the mesh; sends frames and events
//   online, a player sends my buttons; draws the sim's frames a little in the past, my own blob drawn ahead
//   watching         draws the sim's frames; sends nothing
//
// `s` is the newest state (the sim's own, or the newest frame plus reliable events): the score, the phase.
// `disp` is what's drawn: `s` itself on the sim, an interpolated copy elsewhere. When the sim leaves, the new
// sim carries on from its `s`: bots get fresh brains, people's buttons keep coming in.

import type { Json } from '../../../shared/protocol';
import { applyEvent, stepFx, type FxOpts } from './fx';
import { GROUND } from './rules';
import { checkEvent, applySnap, decodeFrame, decodeInput, encodeFrame, encodeInput, isSmall, type InputFrame, type Snap, type TimedEvent } from './net';
import type { Actor } from './physics';
import { applyHeld, createSim, makeBot, stepSim, NO_HELD, type Held, type SimEvent, type SimPlayer, type SoccerState } from './sim';
import type { SoccerCfg, SoccerEntry, Team } from './rules';

export interface GameHooks extends FxOpts {
    /** send to everyone (or one peer); left out alone */
    send?: (data: Json | Uint8Array, opts: { reliable: boolean; to?: string }) => void;
    isSim(): boolean;
    simId(): string;
    /** something worth telling the HUD (a goal, the end, the duel) */
    event?: (e: SimEvent) => void;
}

/** admin powers that stay on (match.ts owns the object; they only do anything on the sim) */
export interface SoccerCheats {
    /** bots stop thinking and pressing buttons */
    freeze: boolean;
    /** every ball my player kicks or digs flies hard at the other goal */
    kick: boolean;
}

/** how far behind the newest frame the others are drawn (steps); more when frames come slowly (the relay) */
const MIN_DELAY = 6;
const STEP_MS = 1000 / 60;

export class SoccerGame {
    s: SoccerState;
    disp: SoccerState;
    readonly roster: SoccerEntry[];
    /** my player (-1 = watching) */
    readonly me: number;
    /** players run from this keyboard (me, and friends on the same keyboard) */
    readonly local: number[];
    /** people who left (a bot plays for them) */
    readonly left = new Set<number>();
    /** a bot plays for me (tests, demos) */
    auto = false;
    cheat: SoccerCheats = { freeze: false, kick: false };
    private snaps: Snap[] = [];
    private latestT = -1;
    private latestAt = 0;
    private renderT = -1;
    private gap = 3;
    private queuedAt = -1;
    private pending: TimedEvent[] = [];
    private recent: TimedEvent[] = [];
    private remote = new Map<number, InputFrame>();
    private myIn = { prev: { ...NO_HELD }, jc: 0, dc: 0, sentAt: -99 };
    private pred: { x: number; y: number } | null = null;
    private wasSim: boolean;

    constructor(readonly cfg: SoccerCfg, roster: SoccerEntry[], seed: number, me: string | null, private hooks: GameHooks) {
        this.roster = roster;
        const sim: SimPlayer[] = roster.map((r) => ({ team: r.team, bot: r.bot, lvl: r.lvl, name: r.name, look: r.pick as unknown as SimPlayer['look'] }));
        this.s = createSim(cfg, sim, seed);
        this.disp = this.s;
        this.me = me === null ? -1 : roster.findIndex((r) => r.id === me);
        // friends on this keyboard only exist when I'm alone in the lobby (see rules.buildRoster)
        this.local = this.me < 0 ? [] : roster.map((_, i) => i).filter((i) => i === this.me || (!roster[i].bot && !!roster[i].keys && roster[i].keys !== 'p1'));
        this.wasSim = hooks.isSim();
        if (!this.wasSim) this.disp = cloneState(this.s);
    }

    get sim(): boolean { return this.hooks.isSim(); }
    get online(): boolean { return !!this.hooks.send; }
    get watching(): boolean { return this.me < 0; }
    get over(): boolean { return this.s.phase === 'over'; }

    /**
     * One 60 Hz step. `held` = the buttons of my local players this step (by player index).
     * `now` = performance.now(), for drawing the others' frames.
     */
    step(held: Map<number, Held>, now: number, paused = false): void {
        if (this.sim) this.simStep(held, paused);
        else this.followStep(held, now);
    }

    private simStep(held: Map<number, Held>, paused: boolean): void {
        const s = this.s;
        if (paused) return;
        if (this.auto && this.me >= 0 && !s.players[this.me].isBot) makeBot(s, this.me, 'normal');
        for (const [i, h] of held) if (!s.players[i]?.isBot) applyHeld(s, i, h);
        // frozen bots: for this step they count as people with no buttons down, so they neither think nor move themselves
        const frozen = this.cheat.freeze ? s.players.filter((p) => p.isBot) : [];
        for (const p of frozen) { p.isBot = false; p.input.left = p.input.right = false; p.isCharging = false; p.chargeAmount = 0; p.digCharging = false; p.digCharge = 0; }
        stepSim(s);
        for (const p of frozen) p.isBot = true;
        const ev = s.ev.splice(0);
        if (this.cheat.kick) this.superKick(s, ev);
        for (const e of ev) this.show(s, e);
        stepFx(s, this.hooks);
        if (!this.online) return;
        for (const e of ev) {
            if (isSmall(e)) this.recent.push({ at: s.tick, e });
            else this.hooks.send!({ t: 'ev', at: s.tick, e: e as unknown as Json }, { reliable: true });
        }
        while (this.recent.length && s.tick - this.recent[0].at >= 12) this.recent.shift();
        if (s.tick % 3 === 0) this.hooks.send!(encodeFrame(s, this.recent), { reliable: false });
    }

    /** admin power: a ball my player just kicked or dug flies low and hard at the other goal */
    private superKick(s: SoccerState, ev: SimEvent[]): void {
        const p = s.players[this.me]; if (!p) return;
        const dir = p.playerNum === 1 ? 1 : -1;
        for (const e of ev) {
            if ((e.k !== 'kick' && e.k !== 'dig') || e.p !== this.me) continue;
            const b = s.balls[e.b]; if (!b) continue;
            b.vx = dir * 24; b.vy = -6;
        }
    }

    private show(s: SoccerState, e: SimEvent): void {
        applyEvent(s, e, this.hooks);
        this.hooks.event?.(e);
    }

    /** a player or a watcher: send my buttons, follow the sim's frames */
    private followStep(held: Map<number, Held>, now: number): void {
        const h = this.me >= 0 ? held.get(this.me) : undefined;
        if (h && this.online) {
            const M = this.myIn;
            if (h.j && !M.prev.j) M.jc = (M.jc + 1) & 255;
            if (h.d && !M.prev.d) M.dc = (M.dc + 1) & 255;
            const changed = h.j !== M.prev.j || h.d !== M.prev.d || h.l !== M.prev.l || h.r !== M.prev.r;
            M.prev = { ...h };
            M.sentAt++;
            if (changed || M.sentAt >= 3) { M.sentAt = 0; this.hooks.send!(encodeInput({ i: this.me, ...h, jc: M.jc, dc: M.dc }), { reliable: false }); }
        }
        const D = this.disp;
        if (this.latestT >= 0) {
            const delay = Math.max(MIN_DELAY, this.gap * 1.6 + 1);
            const target = this.latestT + (now - this.latestAt) / STEP_MS - delay;
            if (this.renderT < 0 || Math.abs(target - this.renderT) > 30) this.renderT = target;
            else this.renderT += 1 + (target - this.renderT) * 0.05;
            this.interpolate(this.renderT);
            // small events whose moment has come
            while (this.pending.length && this.pending[0].at <= this.renderT) this.show(D, this.pending.shift()!.e);
            if (this.me >= 0) this.predictSelf(h, now);
        }
        stepFx(D, this.hooks);
    }

    /** the frames either side of `T`, blended into disp */
    private interpolate(T: number): void {
        const S = this.snaps, D = this.disp;
        let a = S[0], b = S[0];
        for (let i = 0; i < S.length; i++) { if (S[i].tick <= T) a = S[i]; b = S[i]; if (S[i].tick >= T) break; }
        const k = b.tick > a.tick ? Math.max(0, Math.min(1, (T - a.tick) / (b.tick - a.tick))) : 0;
        applySnap(D, k < 0.5 ? a : b);
        const L = (x: number, y: number) => x + (y - x) * k;
        D.players.forEach((p, i) => {
            const A = a.players[i], B = b.players[i] ?? A; if (!A) return;
            p.x = L(A.x, B.x); p.y = L(A.y, B.y); p.angle = L(A.angle, B.angle); p.vx = A.vx; p.vy = A.vy;
        });
        D.balls.forEach((bl, i) => {
            const A = a.balls[i], B = b.balls[i] ?? A; if (!A) return;
            bl.x = L(A.x, B.x); bl.y = L(A.y, B.y); bl.vx = A.vx; bl.vy = A.vy; bl.spin = L(A.spin, B.spin);
        });
        // the score and the end come from the newest news (a goal event arrives before its frames are drawn)
        D.score = [Math.max(D.score[0], this.s.score[0]), Math.max(D.score[1], this.s.score[1])];
    }

    /** draw my own blob ahead of the frames, where my buttons are taking it (visual only, as the old game did) */
    private predictSelf(h: Held | undefined, now: number): void {
        const p = this.disp.players[this.me], last = this.snaps[this.snaps.length - 1], A = last?.players[this.me];
        if (!p || !A || this.disp.phase === 'duel') { this.pred = null; return; }
        const lead = Math.min(6, (now - this.latestAt) / STEP_MS + 3);
        const lean = (h?.r ? 1 : 0) - (h?.l ? 1 : 0);
        const onGround = A.y + p.radius >= GROUND - 2;
        const tx = A.x + A.vx * lead + (onGround ? lean * 0.15 * lead * lead / 4 : 0);
        let ty = A.y + A.vy * lead;
        if (ty + p.radius > GROUND) ty = GROUND - p.radius;
        let q = this.pred;
        if (!q || Math.abs(q.x - tx) > 120 || Math.abs(q.y - ty) > 120) q = this.pred = { x: tx, y: ty };   // a jump (kickoff)
        else { q.x += (tx - q.x) * 0.5; q.y += (ty - q.y) * 0.5; }
        p.x = q.x; p.y = q.y;
        p.vx = A.vx; p.vy = A.vy;
        if (lean) p.angle += (lean * 0.6 - p.angle) * 0.3;
    }

    // ---------- the mesh ----------
    /** a message from `from` */
    got(from: string, d: Json | Uint8Array, now: number): void {
        if (d instanceof Uint8Array) {
            if (d[0] === 0x49) { this.gotInput(from, d); return; }
            if (from !== this.hooks.simId() || this.sim) return;
            const f = decodeFrame(d);
            if (!f || f.players.length !== this.s.players.length || f.balls.length !== this.s.balls.length) return;
            this.gotFrame(f, now);
            return;
        }
        if (!d || typeof d !== 'object' || Array.isArray(d) || this.sim || from !== this.hooks.simId()) return;
        if (d.t === 'ev') {
            const e = checkEvent(d.e, this.s);
            if (!e) return;
            if (e.k === 'goal') this.s.score = [e.sc[0], e.sc[1]];
            if (e.k === 'over') { this.s.score = [e.sc[0], e.sc[1]]; this.s.phase = 'over'; this.s.winner = e.w; }
            this.show(this.disp, e);
        }
    }

    private gotFrame(f: Snap, now: number): void {
        if (f.tick <= this.latestT) return;
        if (this.latestT >= 0) { const g = f.tick - this.latestT; if (g > 0 && g < 60) this.gap += (g - this.gap) * 0.15; }
        this.snaps.push(f);
        if (this.snaps.length > 40) this.snaps.shift();
        this.latestT = f.tick;
        this.latestAt = now;
        const over = this.s.phase === 'over';
        const sc: [number, number] = [this.s.score[0], this.s.score[1]];
        applySnap(this.s, f);
        // a goal or the end that arrived reliably is never undone by an older frame
        this.s.score = [Math.max(sc[0], this.s.score[0]), Math.max(sc[1], this.s.score[1])];
        if (over) this.s.phase = 'over';
        for (const x of f.events) if (x.at > this.queuedAt) this.pending.push(x);
        for (const x of f.events) this.queuedAt = Math.max(this.queuedAt, x.at);
        this.pending.sort((a, b) => a.at - b.at);
        if (this.pending.length > 200) this.pending.splice(0, this.pending.length - 200);
    }

    /** the sim: someone's buttons. Only their own player, only from them. */
    private gotInput(from: string, d: Uint8Array): void {
        if (!this.sim) { const f = decodeInput(d); if (f && this.roster[f.i]?.id === from) this.remote.set(f.i, f); return; }
        const f = decodeInput(d);
        if (!f) return;
        const i = f.i, r = this.roster[i], p = this.s.players[i];
        if (!r || r.id !== from || r.bot || !p || p.isBot || this.left.has(i)) return;
        this.feed(i, f);
    }

    /** apply a player's input frame: every press since the last frame happens, then they hold what they hold now */
    private feed(i: number, f: InputFrame): void {
        const s = this.s, last = this.remote.get(i);
        this.remote.set(i, f);
        const jp = last ? (f.jc - last.jc) & 255 : 0, dp = last ? (f.dc - last.dc) & 255 : 0;
        const tap = (key: 'j' | 'd', n: number) => {
            for (let k = 0; k < Math.min(n, 12); k++) {
                if (s.held[i][key]) applyHeld(s, i, { ...s.held[i], [key]: false });
                applyHeld(s, i, { ...s.held[i], [key]: true });
            }
        };
        tap('d', dp);
        tap('j', jp);
        applyHeld(s, i, { l: f.l, r: f.r, j: f.j, d: f.d });
    }

    /** sim: a watcher arrived; everything they need is one frame */
    snapshot(): Uint8Array { return encodeFrame(this.s); }

    /** someone left: a bot plays for them (the sim announces it) */
    playerLeft(id: string): boolean {
        const i = this.roster.findIndex((r) => r.id === id);
        if (i < 0 || this.left.has(i) || this.roster[i].bot) return false;
        this.left.add(i);
        this.remote.delete(i);
        if (this.sim && !this.s.players[i].isBot) {
            makeBot(this.s, i, this.cfg.diff);
            this.s.ev.push({ k: 'banner', text: 'PLAYER LEFT', sub: 'A bot takes over', color: '#ffffff', dur: 90, small: true });
        }
        return true;
    }

    /** the sim changed. If it's me now, carry on from the newest state: the bots, the rules and the clock are mine. */
    simChanged(mine: boolean): void {
        if (!mine) { this.snaps = []; this.latestT = -1; this.renderT = -1; this.pending = []; this.queuedAt = -1; return; }
        if (this.wasSim) return;
        this.wasSim = true;
        const s = this.s;
        s.fx = this.disp.fx;
        s.ev = [];
        s.players.forEach((p, i) => {
            const r = this.roster[i];
            if (r.bot || this.left.has(i) || p.isBot) { makeBot(s, i, r.lvl ?? this.cfg.diff); return; }
            s.brains[i] = null;
            const f = this.remote.get(i);
            s.held[i] = f && i !== this.me ? { l: f.l, r: f.r, j: f.j, d: f.d } : { l: p.input.left, r: p.input.right, j: p.isCharging, d: p.digCharging };
        });
        if (this.me >= 0) this.myPrev(s);
        this.disp = s;
        this.snaps = []; this.pending = [];
        for (const B of s.brains) if (B) B.cooldown = 10;
    }

    private myPrev(s: SoccerState): void {
        const p = s.players[this.me];
        s.held[this.me] = { l: p.input.left, r: p.input.right, j: p.isCharging, d: p.digCharging };
    }

    /** the player I control on screen (for the HUD) */
    myActor(): Actor | null { return this.me >= 0 ? this.disp.players[this.me] ?? null : null; }
}

/** a copy of the match to draw into (same bodies, own fx) */
export function cloneState(s: SoccerState): SoccerState {
    return {
        ...s,
        players: s.players.map((p) => ({ ...p, input: { ...p.input } })),
        balls: s.balls.map((b) => ({ ...b, input: { ...b.input } })),
        score: [s.score[0], s.score[1]],
        held: s.held.map((h) => ({ ...h })),
        brains: s.brains.map(() => null),
        ev: [],
        fx: { ...s.fx, particles: [], trails: [], kickAt: [], prevFull: [], prevDig: [] },
    };
}

export type { Team };
