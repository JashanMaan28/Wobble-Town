// A game of Wobble Bluff at its table in the Wobble Casino, played inside the town (town.takeOver): you sit in your chair, the
// camera looks over your shoulder at the table, and people walking by see everyone sitting there.
//
// Who does what:
//   alone       I run the Table (rules.ts): every hand, the bots, the timeline.
//   the sim     the same, and it sends everyone the public state + events ({k:'s'}) and each player only their own
//               hand ({k:'h'}, to them alone). Plays and calls come to it ({k:'a'}); it checks them.
//   a player    draws the public state, holds only their own hand, sends plays and calls to the sim.
//   watching    draws the public state; never gets a hand, sends nothing.
// The sim leaving: every player sends the new sim their own hand and pile cards ({k:'mine'}); it rebuilds the
// table from the last public state (takeover.ts) and the game goes on in the same round.
// The tutorial: players vote ({k:'a', a:'tut', v}); the Table runs it while a round is dealt, and Coco, a host in a
// dealer's suit, comes to stand by the table and says each step (casinokit/tutorial.ts, the steps in lesson.ts).

import * as THREE from 'three';
import type { Character } from '../../engine/character';
import type { Engine } from '../../engine';
import { clamp, lerp } from '../../engine/math';
import type { Input } from '../../engine/input';
import type { TownScene } from '../../town/town';
import type { Off } from '../../net/types';
import type { Json } from '../../../shared/protocol';
import { toast } from '../../state/hud';
import type { Cheat, MatchContext, RosterEntry } from '../types';
import { TableHost } from '../casinokit/people';
import { isTutPub, newStep, tutEnded, tutOn, tutView, type TutVote } from '../casinokit/tutorial';
import { CSX, CSY, CSZ, CS_TOP, CS_TURN, SEATS, standSpot } from './consts';
import { HOST_NAME, LESSON } from './lesson';
import { seatOf, turnTable } from './roster';
import { claimWords, isOk, rankOf, RANKS, sortHand, Table, type Ev, type PubState, type SeatIn } from './rules';
import { playCardSound, type CardSound } from './sound';
import { CAFE } from './spot';
import { cardsActions, cardsClock, cardsLive, cardsStore, resetCardsHud, type Badge, type ResultRow, type Seg } from './store';
import { readReport, rebuild, Reports, takesOver, type Report } from './takeover';
import { TableView } from './view';

/** how long online results stay up before the sim closes the table */
export const RESULTS_FOR = 15;
/** how long a new sim waits for the players' hands */
const TAKEOVER_WAIT = 2500;
const PICK_KEYS = ['cPick1', 'cPick2', 'cPick3', 'cPick4', 'cPick5'];

const BLUFF_LINES = ['BLUFF!', 'Liar!', 'I don\'t buy it!', 'Nope. BLUFF!', 'Show me!'];
const C = new THREE.Vector3(CSX, CS_TOP, CSZ);

type Msg = Record<string, unknown>;
const isObj = (d: unknown): d is Msg => !!d && typeof d === 'object' && !Array.isArray(d) && !(d instanceof Uint8Array);
const isPub = (s: unknown): s is PubState => isObj(s) && typeof s.v === 'number' && typeof s.gid === 'number' && typeof s.ph === 'string' && Array.isArray(s.pl) && s.pl.length === 4 && Array.isArray(s.claims)
    && typeof s.ck === 'number' && isTutPub(s.tut);
/** how long the host stays after the lesson (s) */
const HOST_STAYS = 3.5;

interface Later { t: number; fn: () => void }

export class CardsMatch {
    readonly engine: Engine;
    readonly town: TownScene;
    roster: RosterEntry[];
    /** my seat (-1 = watching) */
    mySeat: number;
    /** the whole truth, when I'm the sim */
    T: Table | null = null;
    /** the public state as last seen */
    P: PubState | null = null;
    private pAt = 0;
    /** who sent P (the sim at the time) */
    private pFrom = '';
    /** my cards and what I put on the pile this round */
    hand: number[] = [];
    myPile: number[] = [];
    private handRd = -1;
    sel: number[] = [];
    readonly view: TableView;
    /** hands reported to me, by sender (for when I take over as the sim; only the ones from around the takeover count) */
    readonly reports = new Reports();
    /** who left the match */
    readonly gone = new Set<string>();
    /** I'm the new sim, waiting for the hands */
    private wait: { since: number } | null = null;
    /** messages from someone I don't know is the sim yet (the room's news can come after theirs) */
    private early: { from: string; s?: Msg; h?: Msg } | null = null;
    private release: (() => void) | null = null;
    private offs: Off[] = [];
    private later: Later[] = [];
    private zoom = 0;
    private camEye = new THREE.Vector3();
    private camLook = new THREE.Vector3();
    private watchYaw = 0;
    private shake = 0;
    private hideMe = false;
    private standAt = 0;
    private logId = 0;
    private bannerT = 0;
    private bannerKey = 0;
    private dialKey = 0;
    private hiddenTags = new Set<Character>();
    private startedAt = 0;
    private started = false;
    private ended = false;
    private disposed = false;
    private statsSent = false;
    private reduced: boolean;
    private touchShown: { jump: boolean; sprint: boolean } | null = null;
    /** the town's view of the table (passby.ts): what was last sent, when, and what's waiting to go */
    private streetKey = '';
    private streetAt = 0;
    private streetPend: Json | null = null;
    private spinN = 0;
    private revN = 0;
    private lastCall: { rank: number; c: number[] } | null = null;
    /** admin powers that stay on (see cheats()) */
    private cheatLucky = false;
    private cheatTrust = false;
    private cheatClock = false;
    /** the tutorial's host, while there's a lesson (and a moment after) */
    private host: TableHost | null = null;
    private hostT = 0;

    constructor(readonly ctx: MatchContext) {
        this.engine = ctx.engine;
        this.town = ctx.town;
        let roster = ctx.roster.filter((e) => seatOf(e) >= 0 && seatOf(e) < 4);
        // alone: turn the table so I sit in the chair I pressed E on (or the one nearest me)
        if (!ctx.mesh) {
            const me = this.town.me, want = CAFE.want >= 0 ? CAFE.want : nearestSeat(me ? me.x : CSX, me ? me.z : CSZ + 10);
            roster = turnTable(roster, ctx.me, want);
        }
        CAFE.want = -1;
        CAFE.street?.();   // the passers-by view of the table makes way
        this.roster = roster;
        const mine = ctx.watching ? undefined : roster.find((e) => e.id === ctx.me);
        this.mySeat = mine ? seatOf(mine) : -1;
        this.reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
        this.view = new TableView(this.town, {
            sound: (k) => this.sound(k),
            charOf: (s) => this.charOf(s),
            low: () => this.engine.quality === 'low',
            reduced: this.reduced,
            onSplat: (s) => { if (this.mySeat >= 0 && !this.reduced) this.shake = s === this.mySeat ? 0.8 : 0.35; },
        });
        if (ctx.mesh) this.offs.push(ctx.mesh.on('message', (from, d) => this.onMessage(from, d)));
        cardsActions.toggle = (c) => this.toggle(c);
        cardsActions.play = () => this.playSel();
        cardsActions.call = () => this.callBluff();
        cardsActions.stand = () => this.stand(true);
        cardsActions.main = () => this.resultsMain();
        cardsActions.alt = () => this.resultsAlt();
        cardsActions.tut = (v) => this.tutVote(v);
        // the table's clock, as this screen guesses it: the sim's when the last state was made, plus the time since
        cardsClock.now = () => (this.P ? this.P.ck + (performance.now() - this.pAt) : 0);
    }

    get online(): boolean { return !!this.ctx.mesh; }
    get watching(): boolean { return this.ctx.watching || this.mySeat < 0; }
    get isSim(): boolean { return !this.watching && this.ctx.isSim(); }

    private seatIns(): SeatIn[] {
        return this.roster.map((e) => ({ s: seatOf(e), id: e.id, nm: e.name, user: typeof e.user === 'string' ? e.user : '', bot: e.bot }));
    }

    // ---------- start and stop ----------
    start(): void {
        if (this.started) return;
        this.started = true;
        this.startedAt = performance.now();
        const town = this.town, me = town.me, input = this.engine.input;
        if (this.isSim) {
            this.T = new Table(this.seatIns(), Math.random, { resultsFor: this.online ? RESULTS_FOR : Infinity });
            this.T.start();
        }
        if (!this.watching) {
            const self = this;
            this.release = town.takeOver({
                step: (dt, inp) => this.step(dt, inp),
                camera: (dt, _a, cam) => this.seatCamera(dt, cam),
                prompt: () => null,
                get hideMe() { return self.hideMe; },
                wantLock: false,
            });
            const seat = CAFE.seats[this.mySeat]!;
            if (seat.by && seat.by !== me) seat.by = null;
            me.sit(seat);
            me.snap();
            town.remotes.resend();
            const restore = input.pushBindings({
                cPick1: ['Digit1', 'Numpad1'], cPick2: ['Digit2', 'Numpad2'], cPick3: ['Digit3', 'Numpad3'], cPick4: ['Digit4', 'Numpad4'], cPick5: ['Digit5', 'Numpad5'],
                cPlay: ['Enter', 'NumpadEnter'], cCall: ['KeyB'], cStand: ['Space'], cTeach: ['KeyT'], cNext: ['KeyN'],
            });
            const free = input.capture(['Enter', 'NumpadEnter']);
            this.offs.push(() => { restore(); free(); });
            this.touchShown = { jump: true, sprint: true };
            input.touch.showBuiltIn('jump', false); input.touch.showBuiltIn('sprint', false);
        } else {
            // watching: the camera looks at the table from the street side; drag (or the arrow keys) to go round it
            this.watchYaw = Math.PI / 4;   // between two chairs, so nobody's back is in the way
            this.release = town.takeOver({ step: (dt) => this.step(dt, input), camera: (dt, _a, cam) => this.watchCamera(dt, cam), prompt: () => null, wantLock: false });
        }
        const cam = town.camera;
        cam.updateMatrixWorld();
        this.camEye.copy(cam.position);
        this.camLook.copy(cam.position).add(new THREE.Vector3(0, 0, -10).applyQuaternion(cam.quaternion));
        this.offs.push(this.engine.onFrame((dt) => this.frame(dt)));
        cardsStore.setState({ open: true, watching: this.watching, seated: !this.watching });
        this.logLine([{ t: this.watching ? 'Watching the ' : 'You sat down at the ' }, { t: 'Wobble Bluff', c: 'b' }, { t: ' table' }]);
        if (this.T) this.flushSim();
        this.refresh();
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        const mins = Math.floor((performance.now() - this.startedAt) / 60000);
        if (this.started && !this.watching && mins > 0) this.ctx.stats({ mins });
        this.release?.(); this.release = null;
        const me = this.town.me;
        if (!this.watching && me) {
            const seat = CAFE.seats[this.mySeat]!;
            if (me.seat === seat) { me.seat = null; seat.by = null; }
            const p = standSpot(this.mySeat);
            me.place(p.x, p.y, p.z, p.yaw);
            me.av.body.rotation.x = 0;
            this.town.rig.yaw = p.yaw; this.town.rig.snap();
            this.town.remotes.resend();
        }
        for (const off of this.offs) off();
        this.offs = [];
        if (this.touchShown) { this.engine.input.touch.showBuiltIn('jump', true); this.engine.input.touch.showBuiltIn('sprint', true); }
        for (const ch of this.hiddenTags) if (ch.tag) ch.tag.visible = true;
        this.hiddenTags.clear();
        this.view.dispose();
        this.host?.dispose(); this.host = null;
        this.later = [];
        this.cheatLucky = this.cheatTrust = this.cheatClock = false;
        resetCardsHud();
        for (const k of Object.keys(cardsActions) as (keyof typeof cardsActions)[]) cardsActions[k] = () => {};
    }

    // ---------- the network ----------
    private send(d: Json, to?: string): void {
        const m = this.ctx.mesh;
        if (!m || this.ctx.watching) return;
        m.send(d, to ? { to } : undefined);
    }

    private onMessage(from: string, d: Json | Uint8Array): void {
        if (!isObj(d) || this.disposed) return;
        switch (d.k) {
            case 's':
                if (this.T) return;
                if (from !== this.ctx.simId()) { this.early = { ...(this.early?.from === from ? this.early : { from }), s: d }; return; }
                this.gotState(from, d);
                return;
            case 'h':
                if (this.T || this.watching) return;
                if (from !== this.ctx.simId()) { this.early = { ...(this.early?.from === from ? this.early : { from }), h: d }; return; }
                this.gotHand(d);
                return;
            case 'a':
                if (!this.T || !this.roster.some((e) => e.id === from && !e.bot)) return;
                this.T.act(from, d);
                this.flushSim();
                return;
            case 'mine': {
                const r = readReport(d);
                // only while I don't run a table (a would-be new sim), from a player at it
                if (r && !this.T && !this.watching && from !== this.ctx.me && this.roster.some((e) => e.id === from && !e.bot)) this.reports.put(from, r, performance.now());
                return;
            }
        }
    }

    private gotState(from: string, d: Msg): void {
        if (!isPub(d.s)) return;
        const e = Array.isArray(d.e) ? (d.e as Ev[]).filter(isObj) : [];
        this.apply(from, d.s, e);
    }

    private gotHand(d: Msg): void {
        const h = d.h, p = d.p;
        if (!Array.isArray(h) || !h.every((c) => Number.isInteger(c) && c >= 0 && c < 20)) return;
        this.hand = (h as number[]).slice();
        this.myPile = Array.isArray(p) ? (p as number[]).filter((c) => Number.isInteger(c)) : [];
        this.handRd = typeof d.rd === 'number' ? d.rd : this.handRd;
        this.sel = this.sel.filter((c) => this.hand.includes(c));
        this.refresh();
    }

    /** the sim's news: the public state and what happened */
    private apply(from: string, s: PubState, evs: Ev[]): void {
        const prev = this.P;
        if (prev && !takesOver(prev, this.pFrom, s, from)) return;
        this.P = s; this.pAt = performance.now(); this.pFrom = from;
        this.lesson(prev, s);
        for (const e of evs) this.present(e, s);
        if (s.ph === 'turn' && (!prev || prev.turn !== s.turn || prev.ph !== 'turn') && this.myTurn()) this.sound('turn');
        if (s.ph === 'res' && prev?.ph !== 'res') this.showResults();
        this.refresh();
    }

    /** sim: send what changed (the public state to all, each hand to its owner) and draw it here */
    private flushSim(): void {
        const T = this.T; if (!T) return;
        const out = T.flush();
        if (out) {
            this.send({ k: 's', s: out.s as unknown as Json, e: out.e as unknown as Json });
            this.apply(this.ctx.me, out.s, out.e);
        }
        for (const s of T.handDirty) {
            const p = T.d.pl[s]; if (!p || p.bot) continue;
            const msg = { k: 'h', h: p.hand.slice(), p: T.pileOf(s), rd: T.d.rd, gid: T.d.gid };
            if (s === this.mySeat) this.gotHand(msg); else this.send(msg, p.id);
        }
        T.handDirty.clear();
        if (T.finished && !this.ended) this.endMatch();
        this.street();
    }

    /** sim, online: a short public summary for people walking past the table (sent from frame(), at most every 400 ms) */
    private street(): void {
        const P = this.P;
        if (!this.T || !this.online || !P || this.ended) return;
        const d: Json = {
            g: P.gid, ph: P.ph, rk: P.rank, rd: P.rd, t: P.turn, pile: P.pile, ls: P.last?.s ?? -1, ln: P.last?.n ?? 0, w: P.win,
            sp: P.sp && (P.ph === 'spin' || P.ph === 'dunk') ? [this.spinN, P.sp.s, P.sp.k, P.sp.hit, P.sp.slot] : null,
            rv: P.ph === 'reveal' && this.lastCall ? [this.revN, this.lastCall.rank, ...this.lastCall.c] : null,
            pl: P.pl.filter((q): q is NonNullable<typeof q> => !!q).map((q) => [q.s, q.nm, q.bot, q.n, q.out, q.dk, q.left, q.user, q.bot ? '' : q.id]),
        };
        const key = JSON.stringify(d);
        if (key === this.streetKey) return;
        this.streetKey = key; this.streetPend = d;
    }

    private streetSend(): void {
        const net = this.ctx.net;
        if (!net || net.status !== 'on' || !this.T || this.ctx.watching) return;
        const now = performance.now();
        if (this.streetPend && now - this.streetAt > 400) { net.townEvent({ cb: this.streetPend }); this.streetAt = now; this.streetPend = null; }
        else if (!this.streetPend && this.streetKey && now - this.streetAt > 10_000) { this.streetPend = JSON.parse(this.streetKey) as Json; }   // now and then, for people who just arrived
    }

    onPeerLeft(id: string): void {
        this.gone.add(id);
        this.reports.delete(id);
        if (this.T) { const s = this.T.seatOf(id); if (s >= 0) this.T.leave(s); this.flushSim(); }
    }

    onSimChange(sim: string, mine: boolean): void {
        if (this.watching) { this.takeEarly(sim); return; }
        if (mine) {
            if (this.T || this.wait) return;
            this.wait = { since: performance.now() };
            cardsStore.setState({ wait: true });
            this.checkWait();
            return;
        }
        this.takeEarly(sim);
        // tell the new sim what only I know: my cards
        const P = this.P, q = P?.pl[this.mySeat];
        if (P && q && !q.left) this.send({ k: 'mine', h: this.hand.slice(), p: this.myPile.slice(), rd: this.handRd, gid: P.gid }, sim);
    }

    private takeEarly(sim: string): void {
        const E = this.early; this.early = null;
        if (!E || E.from !== sim) return;
        if (E.s) this.gotState(E.from, E.s);
        if (E.h && !this.watching) this.gotHand(E.h);
    }

    /** the new sim: everyone's hand is in (or it waited long enough): rebuild the table and go on */
    private checkWait(): void {
        if (!this.wait || this.disposed) return;
        const P = this.P;
        const need = this.roster.filter((e) => !e.bot && e.id !== this.ctx.me && !this.gone.has(e.id) && P?.pl[seatOf(e)] && !P.pl[seatOf(e)]!.left);
        const got = this.reports.fresh(this.wait.since);
        const all = need.every((e) => got.has(e.id));
        if (!all && performance.now() - this.wait.since < TAKEOVER_WAIT) return;
        this.wait = null;
        cardsStore.setState({ wait: false });
        if (!P) {
            this.T = new Table(this.seatIns(), Math.random, { resultsFor: RESULTS_FOR });
            this.T.start();
        } else {
            const bySeat = new Map<number, Report>();
            for (const [id, r] of got) { const e = this.roster.find((x) => x.id === id); if (e && seatOf(e) !== this.mySeat) bySeat.set(seatOf(e), r); }
            if (this.mySeat >= 0 && P.pl[this.mySeat]) bySeat.set(this.mySeat, { rd: this.handRd, gid: P.gid, h: this.hand.slice(), p: this.myPile.slice() });
            // my own cards come first and stand; the others' reports are checked against them and each other (takeover.ts)
            this.T = rebuild(P, bySeat, Math.random, { elapsed: (performance.now() - this.pAt) / 1000, resultsFor: RESULTS_FOR, gone: this.gone, first: this.mySeat });
            this.T.evs.unshift({ e: 'host', id: this.ctx.me });
            this.T.dirty = true;
        }
        this.reports.clear();
        this.flushSim();
    }

    onWatcher(id: string): void {
        if (!this.T) return;
        this.send({ k: 's', s: this.T.pub() as unknown as Json, e: [] }, id);
    }

    // ---------- my moves ----------
    myTurn(): boolean {
        const P = this.P;
        return !!P && !this.watching && P.ph === 'turn' && P.turn === this.mySeat && !!P.pl[this.mySeat] && !P.pl[this.mySeat]!.out;
    }

    private toHost(d: { a: 'play'; c: number[] } | { a: 'call' } | { a: 'tut'; v: TutVote }): void {
        if (this.T) { this.T.act(this.ctx.me, d); this.flushSim(); }
        else this.send({ k: 'a', ...d }, this.ctx.simId());
    }

    toggle(c: number): void {
        if (this.watching || !this.hand.includes(c)) return;
        const i = this.sel.indexOf(c);
        if (i >= 0) this.sel.splice(i, 1); else if (this.sel.length < 3) this.sel.push(c); else { this.sel.shift(); this.sel.push(c); }
        this.engine.sound.click();
        this.refresh();
    }

    playSel(): void {
        if (!this.myTurn() || this.P!.must || !this.sel.length) return;
        const c = this.sel.slice();
        this.sel = [];
        cardsStore.setState({ flying: { cards: sortHand(c), key: cardsStore.getState().played + 1 }, played: cardsStore.getState().played + 1 });
        this.toHost({ a: 'play', c });
        this.refresh();
    }

    /** a vote on the tutorial: Teach me (T) before one, Next (N) / Back / Stop during it */
    tutVote(v: TutVote): void {
        const P = this.P, q = P?.pl[this.mySeat];
        if (!P || this.watching || !q || q.left) return;
        if ((v === 'want') === tutOn(P.tut)) return;
        this.engine.sound.click();
        this.toHost({ a: 'tut', v });
    }

    /** the host comes over for a lesson, says each step, and goes again after */
    private lesson(prev: PubState | null, s: PubState): void {
        const k = newStep(prev?.tut, s.tut);
        if (k >= 0) {
            if (!this.host) this.host = new TableHost(this.town, HOST_NAME, this.hostSpot());
            this.hostT = 0;
            const S = LESSON[k];
            if (S) this.host.say(S.say, Math.min(8, Math.max(4, s.tut.len / 1000)));
        } else if (tutEnded(prev?.tut, s.tut) && this.host) {
            this.host.say('Have fun, and don\'t get jellied!', HOST_STAYS);
            this.hostT = HOST_STAYS;
        }
    }

    /** where the host stands: by the table across from me, between two chairs (clear of the chairs and jelly rigs) */
    private hostSpot(): { x: number; y: number; z: number; yaw: number } {
        const S = SEATS[this.mySeat];
        const dx = S ? -S.ox + S.px : -1, dz = S ? -S.oz + S.pz : -1, r = 4.4;
        return { x: CSX + dx * r, y: CSY, z: CSZ + dz * r, yaw: Math.atan2(-dx, -dz) };
    }

    callBluff(): void {
        const P = this.P;
        if (!this.myTurn() || !P!.last || P!.last.s === this.mySeat) return;
        this.toHost({ a: 'call' });
    }

    /** Space / the button: stand up (mid-game it asks first, because you forfeit) */
    stand(confirm: boolean): void {
        if (this.watching) { this.ctx.leave(); return; }
        const P = this.P, q = P?.pl[this.mySeat];
        const live = !!P && P.ph !== 'over' && P.ph !== 'res' && !!q && !q.out;
        if (live && confirm && performance.now() - this.standAt > 2500) {
            this.standAt = performance.now();
            toast('Press Space again to stand up and forfeit', 2400);
            return;
        }
        this.ctx.leave();
    }

    private resultsMain(): void {
        if (this.watching) { this.ctx.leave(); return; }
        if (!this.online) { this.rematch(); return; }
        if (this.isSim) this.endMatch(); else this.ctx.leave();
    }

    private resultsAlt(): void { this.ctx.leave(); }

    private endMatch(): void {
        if (this.ended || !this.T) return;
        this.ended = true;
        if (this.ctx.net?.status === 'on') this.ctx.net.townEvent({ cb: 0 });
        this.ctx.end(this.T.result() as unknown as Json);
    }

    /** alone: deal again with the same people round the table */
    private rematch(): void {
        if (this.online) return;
        const tut = this.T?.d.tut;
        this.T = new Table(this.seatIns(), Math.random, { resultsFor: Infinity });
        // a lesson asked for at the end of the last game comes with the next one
        if (tut?.due) { this.T.d.tut.due = true; this.T.d.tut.want = tut.want.slice(); }
        this.P = null; this.hand = []; this.myPile = []; this.sel = []; this.statsSent = false;
        this.view.fadeReveal();
        cardsStore.setState({ results: null, banner: null, dial: null });
        this.T.start();
        this.flushSim();
    }

    // ---------- admin powers ----------
    /**
     * The admin panel's powers. They act on the whole truth (every hand, the bots, the timeline), which only the
     * dealer holds: alone, or online as the sim. A player who isn't the sim, or someone watching, gets none.
     */
    cheats(): Cheat[] {
        if (this.watching || !this.T || this.disposed) return [];
        const act = (fn: (T: Table) => void) => () => { const T = this.T; if (!T || this.disposed) return; fn(T); this.flushSim(); this.refresh(); };
        return [
            { id: 'hands', label: 'Show every hand', hint: 'Writes everyone else\'s cards into the table log', act: act((T) => this.cheatHands(T)) },
            { id: 'peek', label: 'Peek at the last play', hint: 'Shows the cards under the last claim, and whether it was a bluff', act: act((T) => this.cheatPeek(T)) },
            {
                id: 'stack', label: 'Deal me a winning hand', hint: 'Swaps my off-rank cards for table-rank ones, so every claim I make is true',
                act: act((T) => { if (!T.stackHand(this.mySeat)) toast('Nothing to swap: my hand is already all good (or I\'m out)', 2400); }),
            },
            {
                id: 'skip', label: 'Skip this turn', hint: 'Whoever is playing now passes without playing a card',
                act: act((T) => {
                    const s = T.d.turn;
                    if (T.skipTurn()) this.logLine([{ t: `${this.nm(s)} ${this.v(s, 'skip')} a turn (admin)` }]);
                    else toast('There is no turn to skip right now', 2000);
                }),
            },
            {
                id: 'win', label: 'Win the game', hint: 'Everyone else gets jellied at once and I win (no win added to my stats)',
                act: act((T) => {
                    const sent = this.statsSent;
                    this.statsSent = true;   // a forced win isn't counted
                    if (!T.forceWin(this.mySeat)) { this.statsSent = sent; toast('The game is already over, or I\'m out', 2000); }
                }),
            },
            { id: 'lucky', label: 'Lucky Jelly Dial', hint: 'My spins of the Jelly Dial never hit', on: () => this.cheatLucky, act: () => { this.cheatLucky = !this.cheatLucky; } },
            { id: 'trust', label: 'Bots never call bluff', hint: 'Bots believe every claim, unless they have to call', on: () => this.cheatTrust, act: () => { this.cheatTrust = !this.cheatTrust; } },
            { id: 'clock', label: 'No turn timer', hint: 'My turn never runs out', on: () => this.cheatClock, act: () => { this.cheatClock = !this.cheatClock; } },
        ];
    }

    /** the toggles, handed to the table before every step (it may be a new table: a rematch, a takeover) */
    private applyCheats(T: Table): void {
        T.cheat.lucky = this.cheatLucky ? this.mySeat : -1;
        T.cheat.trusting = this.cheatTrust;
        // no turn timer: my clock is wound back up before it runs out (and sent, so the bar refills)
        if (this.cheatClock && T.d.ph === 'turn' && T.d.turn === this.mySeat && T.d.tl < 2) { T.d.tl = CS_TURN; T.dirty = true; }
    }

    private cheatHands(T: Table): void {
        const others = T.players.filter((p) => p.s !== this.mySeat && !p.out);
        if (!others.length) { toast('Nobody else holds cards', 2000); return; }
        for (const p of others) {
            const segs: Seg[] = [{ t: `${p.nm}: `, c: 'b' }];
            if (p.hand.length) for (const c of sortHand(p.hand)) segs.push({ icon: rankOf(c) });
            else segs.push({ t: 'no cards' });
            this.logLine(segs);
        }
    }

    private cheatPeek(T: Table): void {
        const L = T.last;
        if (!L) { toast('Nothing on the pile yet', 2000); return; }
        const liar = L.cards.some((c) => !isOk(c, T.d.rank));
        this.logLine([{ t: `${this.nm(L.s)}: ` }, ...L.cards.map((c): Seg => ({ icon: rankOf(c) })), { t: liar ? ' · a bluff' : ' · all true', c: liar ? 'berry' : 'leaf' }]);
    }

    // ---------- every step ----------
    private step(dt: number, input: Input): void {
        if (this.disposed) return;
        const me = this.town.me;
        if (!this.watching) {
            const seat = CAFE.seats[this.mySeat]!;
            if (me.seat !== seat) {
                if (me.dead || !me.sit(seat)) { this.ctx.leave(); return; }   // something got me out of the chair
            }
            for (let i = 0; i < 5; i++) if (input.pressed(PICK_KEYS[i]!)) { const c = sortHand(this.hand)[i]; if (c !== undefined) this.toggle(c); }
            if (input.pressed('cPlay')) { if (cardsStore.getState().results && !this.online) this.rematch(); else this.playSel(); }
            if (input.pressed('cCall')) this.callBluff();
            if (input.pressed('cStand')) this.stand(true);
            if (input.pressed('cTeach')) this.tutVote('want');
            if (input.pressed('cNext')) this.tutVote('next');
        }
        if (this.wait) this.checkWait();
        const T = this.T;
        if (T) {
            const paused = !this.online && !input.enabled;   // alone, a menu is open
            this.applyCheats(T);
            if (!paused) T.step(dt);
            this.flushSim();
        }
    }

    // ---------- every frame ----------
    private frame(dt: number): void {
        if (this.disposed || !this.started) return;
        const cam = this.town.camera;
        cam.updateMatrixWorld();
        const P = this.P;
        this.view.update(dt, P, cam, !this.watching && this.hideMe ? this.mySeat : -1);
        this.streetSend();
        // the tutorial's host: animated while here, gone a moment after the lesson
        if (this.host) {
            this.host.update(dt);
            if (!P || !tutOn(P.tut)) { this.hostT -= dt; if (this.hostT <= 0) { this.host.dispose(); this.host = null; } }
        }
        // things that happen a moment after an event
        for (let i = this.later.length - 1; i >= 0; i--) { const L = this.later[i]!; L.t -= dt; if (L.t <= 0) { this.later.splice(i, 1); L.fn(); } }
        // the big banner
        if (this.bannerT > 0) { this.bannerT -= dt; if (this.bannerT <= 0) cardsStore.setState({ banner: null }); }
        // the HUD's seat badges name everyone at the table: their 3D name tags would fill the screen this close
        const tagged = new Set<Character>();
        for (let s = 0; s < 4; s++) {
            const ch = this.charOf(s), L = cardsLive.tags[s]!;
            if (ch && ch !== this.town.me && ch.tag) { ch.tag.visible = false; tagged.add(ch); }
            const q = P?.pl[s];
            if (!q || q.left || (s === this.mySeat && !this.watching)) { L.show = false; continue; }
            const p = (ch ? ch.focus(new THREE.Vector3(), 4.6) : new THREE.Vector3(SEATS[s]!.x, SEATS[s]!.y + 4.6, SEATS[s]!.z)).project(cam);
            L.show = p.z < 1 && p.z > -1;
            L.x = (p.x + 1) / 2 * this.engine.width; L.y = (1 - p.y) / 2 * this.engine.height;
        }
        for (const ch of this.hiddenTags) if (!tagged.has(ch) && ch.tag) ch.tag.visible = true;
        this.hiddenTags = tagged;
        // the turn timer
        const left = P && P.ph === 'turn' ? P.tl - (performance.now() - this.pAt) / 1000 : 0;
        cardsLive.timer = clamp(left / CS_TURN, 0, 1);
        cardsLive.low = left < 6;
        // the results' countdown
        const R = cardsStore.getState().results;
        if (R && R.left !== null && P && P.ph === 'res') {
            const l = Math.max(0, Math.ceil(P.tl - (performance.now() - this.pAt) / 1000));
            if (l !== R.left) cardsStore.setState({ results: { ...R, left: l } });
        }
    }

    /** the character in seat s right now */
    charOf(s: number): Character | null {
        if (s === this.mySeat && !this.watching) return this.town.me;
        const e = this.roster.find((x) => seatOf(x) === s);
        if (!e) return null;
        if (e.bot) return this.view.bots[s] ?? null;
        const r = this.town.remotes.list.get(e.id);
        return r && !r.ch.hidden ? r.ch : null;
    }

    private seatCamera(dt: number, cam: THREE.PerspectiveCamera): void {
        const S = SEATS[this.mySeat]!, input = this.engine.input;
        if (input.zoom) { this.zoom = clamp(this.zoom + (input.zoom > 0 ? 0.25 : -0.25), 0, 1); input.zoom = 0; }
        const z = this.zoom;
        // a phone held upright sees less sideways: sit back a little so the players either side stay in view
        const back = Math.min(6, Math.max(0, (this.engine.height / Math.max(1, this.engine.width) - 1) * 5)), up = back * 0.45;
        const eye = new THREE.Vector3(S.x + S.ox * (lerp(1.6, 4.2, z) + back), lerp(10.6, 13.2, z) + up, S.z + S.oz * (lerp(1.6, 4.2, z) + back));
        // the old game looked 1.7 past the centre at 0.9 over the felt; the new HUD sits lower and wider, so the camera looks a
        // little nearer and lower to keep the pile in view above your hand
        const look = new THREE.Vector3(CSX - S.ox * lerp(0.9, 0.8, z), CS_TOP + lerp(0.2, 0.1, z), CSZ - S.oz * lerp(0.9, 0.8, z));
        // drama: everyone looks at whoever is spinning the dial or getting dunked
        const sp = this.view.spin, J = sp ? this.view.jel[sp.s] : null, live = !!this.P;
        let mineSpin = false;
        if (sp && sp.t < sp.dur + 2.4) {
            if (sp.s === this.mySeat && live) { mineSpin = true; eye.copy(C).addScaledVector(new THREE.Vector3(S.ox, 0, S.oz), -1.2); eye.y = 9.5; look.set(S.x, 5.2, S.z); }
            else { const ch = this.charOf(sp.s), h = ch ? ch.focus(new THREE.Vector3(), 3.4) : new THREE.Vector3(SEATS[sp.s]!.x, SEATS[sp.s]!.y + 3.4, SEATS[sp.s]!.z); look.lerp(h, 0.55); if (J?.on) look.y = Math.max(look.y, 5); }
        }
        // from your seat you look over your own shoulder: your avatar and your own jelly rig would be in the way
        this.hideMe = !mineSpin;
        this.placeCamera(dt, cam, eye, look);
    }

    private watchCamera(dt: number, cam: THREE.PerspectiveCamera): void {
        const input = this.engine.input;
        this.watchYaw -= input.look.x;
        if (input.held('turnLeft')) this.watchYaw += dt * 1.6;
        if (input.held('turnRight')) this.watchYaw -= dt * 1.6;
        if (input.zoom) { this.zoom = clamp(this.zoom + (input.zoom > 0 ? 0.25 : -0.25), 0, 1); input.zoom = 0; }
        const d = lerp(13, 20, this.zoom);
        const eye = new THREE.Vector3(CSX + Math.sin(this.watchYaw) * d, lerp(14, 19, this.zoom), CSZ + Math.cos(this.watchYaw) * d);
        const look = new THREE.Vector3(CSX, CS_TOP + 1, CSZ);
        const sp = this.view.spin;
        if (sp && sp.t < sp.dur + 2.4) { const ch = this.charOf(sp.s); if (ch) look.lerp(ch.focus(new THREE.Vector3(), 3.4), 0.4); }
        this.placeCamera(dt, cam, eye, look);
    }

    private placeCamera(dt: number, cam: THREE.PerspectiveCamera, eye: THREE.Vector3, look: THREE.Vector3): void {
        const k = this.reduced ? 1 - Math.pow(0.0001, dt) : 1 - Math.pow(0.004, dt);
        this.camEye.lerp(eye, k); this.camLook.lerp(look, k);
        cam.position.copy(this.camEye);
        if (this.shake > 0) { cam.position.x += (Math.random() - 0.5) * this.shake; cam.position.y += (Math.random() - 0.5) * this.shake; this.shake = Math.max(0, this.shake - dt * 1.6); }
        cam.lookAt(this.camLook);
    }

    // ---------- what happened, told on screen ----------
    private nm(s: number): string {
        const q = this.P?.pl[s];
        return q ? (s === this.mySeat && !this.watching ? 'You' : q.nm) : '?';
    }
    /** "play" or "plays": You play, Ann plays */
    private v(s: number, verb: string): string { return s === this.mySeat && !this.watching ? verb : verb.endsWith('y') && !/[aeiou]y$/.test(verb) ? verb.slice(0, -1) + 'ies' : verb + 's'; }

    private say(s: number, text: string): void { const ch = this.charOf(s); if (ch && ch !== this.town.me) ch.say(text); }

    sound(k: CardSound): void { playCardSound(this.engine.sound, k); }

    private logLine(segs: Seg[]): void {
        const log = [...cardsStore.getState().log, { id: ++this.logId, segs }];
        cardsStore.setState({ log: log.slice(-7) });
    }

    private big(text: string, sub: Seg[], dur: number, tone: '' | 'berry' | 'leaf' | 'sun' = '', icon = -1): void {
        this.bannerT = dur;
        cardsStore.setState({ banner: { text, sub, tone, icon, key: ++this.bannerKey } });
    }

    private present(e: Ev, P: PubState): void {
        const nm = (s: number) => this.nm(s), me = (s: number) => s === this.mySeat && !this.watching;
        switch (e.e) {
            case 'start': this.sound('deal'); this.logLine([{ t: 'New game!', c: 'b' }, { t: ' Cards on the table…' }]); break;
            case 'round':
                this.view.fadeReveal();
                this.logLine([{ t: `Round ${e.rd}`, c: 'b' }, { t: ' · table rank ' }, { icon: e.rank }, { t: ` ${RANKS[e.rank]!.n}`, c: 'b' }, { t: ` · ${nm(e.s)} ${this.v(e.s, 'start')}` }]);
                this.big(RANKS[e.rank]!.n.toUpperCase(), [{ t: `Round ${e.rd} · play ${RANKS[e.rank]!.pl} (or say you are)` }], 1.9, '', e.rank);
                this.sound('deal');
                this.sel = [];
                break;
            case 'play':
                this.logLine([{ t: `${nm(e.s)} ${this.v(e.s, 'play')} ` }, { t: String(e.n), c: 'b' }, { t: ' × ' }, { icon: P.rank }, ...(e.emp ? [{ t: ' · out of cards, safe this round' }] : [])]);
                this.say(e.s, `${claimWords(e.n, P.rank)}${e.n > 2 ? '!' : '.'}`);
                this.sound('card');
                break;
            case 'call': {
                this.logLine([{ t: `${nm(e.s)} ${this.v(e.s, 'call')} BLUFF`, c: 'berry' }, { t: ` on ${nm(e.t)}!` }]);
                this.say(e.s, P.pl[e.s]?.bot ? BLUFF_LINES[(Math.random() * BLUFF_LINES.length) | 0]! : 'BLUFF!');
                this.view.startReveal(e.c, e.rank);
                this.revN++; this.lastCall = { rank: e.rank, c: e.c.slice() };
                this.big('BLUFF!', [{ t: `${nm(e.s)} → ${nm(e.t)}` }], 1.6, 'berry');
                this.sound('call');
                this.later.push({ t: 1.3, fn: () => {
                    const loser = e.liar ? e.t : e.s;
                    this.logLine([{ t: e.liar ? 'It was a bluff! ' : 'All true! ' }, ...e.c.map((c) => ({ icon: rankOf(c) })), { t: ` · ${nm(loser)} ${this.v(loser, 'take')} the dial` }]);
                    this.big(e.liar ? 'CAUGHT!' : 'TRUE!', [{ t: `${nm(loser)} ${this.v(loser, 'spin')} the Jelly Dial` }], 1.4, e.liar ? 'berry' : 'leaf');
                    this.sound(e.liar ? 'good' : 'bad');
                } });
                break;
            }
            case 'spin':
                this.logLine([{ t: `${nm(e.s)} ${this.v(e.s, 'spin')} the Jelly Dial · ` }, { t: `${e.k} in 6`, c: 'b' }]);
                this.view.fadeReveal();
                this.view.startSpin(e.s, e.k, e.hit, e.slot);
                this.spinN++;
                this.dialPop(e.s, e.k, e.hit, e.slot);
                break;
            case 'dunk':
                this.logLine([{ t: 'SPLAT!', c: 'leaf' }, { t: ` ${nm(e.s)} ${me(e.s) ? 'are' : 'is'} jellied and out` }]);
                this.big('SPLAT!', [{ t: `${nm(e.s)} ${me(e.s) ? 'are' : 'is'} out` }], 2.2, 'leaf');
                this.view.dropJelly(e.s);
                break;
            case 'safe':
                this.logLine([{ t: `Phew! ${nm(e.s)} ${me(e.s) ? 'are' : 'is'} safe` }]);
                this.big('SAFE!', [{ t: `${nm(e.s)} dodged the jelly` }], 1.3, 'leaf');
                this.sound('safe');
                break;
            case 'left': this.logLine([{ t: `${nm(e.s)} left the table · out` }]); break;
            case 'auto': this.logLine([{ t: `${nm(e.s)} ran out of time` }]); break;
            case 'host': this.logLine([{ t: `${e.id === this.ctx.me ? 'You' : this.ctx.nameOf(e.id)} ${e.id === this.ctx.me ? 'are' : 'is'} dealing now · the game goes on` }]); break;
            case 'over': {
                const w = P.pl[e.s];
                this.logLine(w ? [{ t: '', i: 'trophy' }, { t: nm(e.s), c: 'b' }, { t: ` ${this.v(e.s, 'win')} Wobble Bluff!` }] : [{ t: 'Game over' }]);
                this.big(w ? (me(e.s) ? 'YOU WIN!' : `${w.nm.toUpperCase()} WINS!`) : 'GAME OVER', [{ t: 'last one standing' }], 3.5, 'sun');
                if (w) { this.view.confetti(e.s); if (!me(e.s)) this.say(e.s, 'I win!'); }
                this.sound(w && me(e.s) ? 'win' : 'over');
                if (w && me(e.s) && !this.statsSent) { this.statsSent = true; this.ctx.stats({ wins: 1, w_cards: 1 }); }
                break;
            }
        }
    }

    /** the Jelly Dial up close, for everyone at the table */
    private dialPop(s: number, k: number, hit: 0 | 1, slot: number): void {
        const q = this.P?.pl[s];
        const who = q ? (s === this.mySeat && !this.watching ? 'Your' : `${q.nm}'s`) : '';
        const key = ++this.dialKey;
        cardsStore.setState({ dial: { who, k, slot, hit: !!hit, res: '', key } });
        this.later.push({ t: 3.05, fn: () => { const d = cardsStore.getState().dial; if (d?.key === key) cardsStore.setState({ dial: { ...d, res: hit ? 'hit' : 'ok' } }); } });
        this.later.push({ t: hit ? 4.3 : 3.9, fn: () => { if (cardsStore.getState().dial?.key === key) cardsStore.setState({ dial: null }); } });
    }

    private showResults(): void {
        const P = this.P!, w = P.pl[P.win];
        const order = P.order.slice().reverse();
        const rows: ResultRow[] = order.map((name, i) => {
            const q = P.pl.find((x) => x?.nm === name);
            return { place: i + 1, name, me: !!q && q.s === this.mySeat && !this.watching, bot: !!q?.bot, win: i === 0 && !!w, left: !!q?.left };
        });
        const iWon = !!w && w.s === this.mySeat && !this.watching;
        const title = w ? (iWon ? 'YOU WIN!' : `${w.nm} wins!`) : 'Game over';
        const sub = w ? 'Last one standing at the Bluff table' : 'Nobody kept their head dry';
        const online = this.online, sim = this.isSim;
        cardsStore.setState({
            results: {
                title, sub, win: iWon, rows,
                main: this.watching ? 'Stop watching' : !online ? 'Deal again' : sim ? 'Back to the lobby' : 'Stand up',
                alt: !online && !this.watching ? 'Stand up' : null,
                left: online ? Math.max(0, Math.ceil(P.tl)) : null,
            },
        });
    }

    // ---------- the HUD ----------
    refresh(): void {
        if (this.disposed) return;
        const P = this.P, my = this.myTurn(), q = P?.pl[this.mySeat];
        const badges: Badge[] = [];
        if (P) for (let s = 0; s < 4; s++) {
            const b = P.pl[s];
            if (!b || b.left || (s === this.mySeat && !this.watching)) continue;
            badges.push({ s, name: b.nm, n: b.n, k: b.out ? 6 : Math.min(6, b.dk + 1), out: !!b.out, left: !!b.left, safe: !b.out && !b.n && P.ph !== 'over' && P.ph !== 'res' && P.ph !== 'start', turn: P.ph === 'turn' && P.turn === s, bot: !!b.bot });
        }
        let status: Seg[] = [];
        if (P) {
            const tq = P.pl[P.turn];
            if (tutOn(P.tut)) status = [{ t: 'Lesson time! ', c: 'sun' }, { t: 'The game waits until it\'s over' }];
            else if (P.ph === 'start' || P.ph === 'deal') status = [{ t: 'Dealing…' }];
            else if (P.ph === 'turn') status = my ? (P.must ? [{ t: 'Your turn: everyone else is out of cards, call BLUFF!', c: 'sun' }] : [{ t: 'Your turn!', c: 'sun' }, { t: ` Play 1–3 cards${P.last && P.last.s !== this.mySeat ? ' or call BLUFF' : ''}` }]) : tq ? [{ t: tq.nm, c: 'b' }, { t: ' is thinking…' }] : [];
            else if (P.ph === 'reveal') status = [{ t: 'Bluff called! Flipping the cards…' }];
            else if (P.ph === 'spin' || P.ph === 'dunk') status = [{ t: 'The Jelly Dial…' }];
            else status = [{ t: 'Game over' }];
        }
        const last: Seg[] | null = P?.last && P.ph === 'turn' ? [{ t: 'Last: ' }, { t: this.nm(P.last.s), c: 'b' }, { t: ` said ${P.last.n} × ` }, { icon: P.rank }] : null;
        const hand = sortHand(this.hand).map((c, i) => ({ c, r: rankOf(c), sel: this.sel.includes(c), key: i + 1 }));
        let note = '';
        if (q?.left) note = 'You left this game';
        else if (q?.out) note = 'You got jellied! Watch the rest, or stand up.';
        else if (P && q && !this.hand.length && (P.ph === 'turn' || P.ph === 'deal')) note = 'Out of cards: you\'re safe this round';
        cardsStore.setState({
            table: P && P.ph !== 'res' ? { rank: P.rank, rd: P.rd, pile: P.pile, status, last, timer: P.ph === 'turn' } : null,
            badges, hand: q && !q.out ? hand : [], rank: P?.rank ?? 0, myTurn: my, selN: this.sel.length, note,
            canPlay: my && !P!.must && this.sel.length > 0,
            canCall: my && !!P!.last && P!.last.s !== this.mySeat,
            tut: P ? tutView(P.tut, LESSON, P.pl.flatMap((x) => (x && !x.bot && !x.left ? [x.id] : [])), this.ctx.me) : cardsStore.getState().tut,
        });
    }
}

/** the chair nearest to a spot */
export function nearestSeat(x: number, z: number): number {
    let best = 0, bd = Infinity;
    for (const S of SEATS) { const d = Math.hypot(S.x - x, S.z - z); if (d < bd) { bd = d; best = S.i; } }
    return best;
}
