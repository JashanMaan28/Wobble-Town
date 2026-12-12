// One Wobble Chess match: the game state, turns from taps (on the 2D or the 3D board), the CPU, the clocks, the
// network and the end. The rules are in rules.ts and the CPU in bot.ts; this file connects them to the engine,
// the 3D scene (view3d.ts) and the HUD (store.ts).
//
// Online, White and Black are the roster's two players (or a person and the CPU, which the sim runs). A move is a
// reliable JSON event numbered by its half-move; every client (watchers too) checks it against the rules before
// playing it, and only from whoever controls the side to move. Mate, stalemate and the draws follow from the moves,
// so every client sees them by itself. Resigning and draws are events from the player; running out of time is
// decided by the sim. When the game is over the sim sends everyone back to the lobby after RESULT_S seconds.
//
// The view: the player picks 2D (a flat board drawn by the HUD) or 3D (this scene), any time, with the HUD button or
// V. The choice is kept in localStorage. In 2D this scene draws nothing but a plain background.

import * as THREE from 'three';
import type { Engine, Scene } from '../../engine';
import type { QualitySpec, QualityTier } from '../../engine/quality';
import type { Json } from '../../../shared/protocol';
import { toast } from '../../state/hud';
import type { Cheat, MatchContext, RosterEntry } from '../types';
import { Thinker, botTakesDraw, type Level } from './bot';
import { MAX_PLIES, mayWait, moverClock, sideAt, snapFitsPlayer, snapResultOk, timeLoss } from './guard';
import { clockOf, colorOfEntry, levelOf } from './roster';
import {
    Game, KING, colorOf, inCheck, kindOf, kingSquare, other, type Color, type Move, type Result,
} from './rules';
import { chessActions, chessClocks, chessStore, type ChessResult, type SideCard, type ViewMode } from './store';
import { Board3D, MOVE_S, squareX, squareZ } from './view3d';

/** online: how long the result stays up before everyone goes back to the lobby */
const RESULT_S = 15;
/** the CPU never answers faster than this (seconds), so its moves don't snap in */
const BOT_MIN_S = 0.55;
const VIEW_KEY = 'wobbleTown.chess.view';
const VALUE = [0, 1, 3, 3, 5, 9, 0];
const TAP_PX = 10;

type Msg =
    | { t: 'mv'; n: number; f: number; to: number; p: number; c: number }
    | { t: 'resign'; side: Color }
    | { t: 'draw'; side: Color; a: 'offer' | 'yes' | 'no' }
    | { t: 'over'; why: 'time' | 'left'; loser: Color }
    | { t: 'snap'; moves: number[][]; clocks: number[]; result: Result | null; draw: Color | null };

const isColor = (v: unknown): v is Color => v === 'w' || v === 'b';
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);

function parse(d: Json | Uint8Array): Msg | null {
    if (!d || typeof d !== 'object' || Array.isArray(d) || d instanceof Uint8Array) return null;
    const m = d as Record<string, Json>;
    switch (m.t) {
        case 'mv': return isInt(m.n) && isInt(m.f) && isInt(m.to) && isInt(m.p) && typeof m.c === 'number' && m.f >= 0 && m.f < 64 && m.to >= 0 && m.to < 64 ? m as unknown as Msg : null;
        case 'resign': return isColor(m.side) ? m as unknown as Msg : null;
        case 'draw': return isColor(m.side) && (m.a === 'offer' || m.a === 'yes' || m.a === 'no') ? m as unknown as Msg : null;
        case 'over': return isColor(m.loser) && (m.why === 'time' || m.why === 'left') ? m as unknown as Msg : null;
        case 'snap': return Array.isArray(m.moves) && Array.isArray(m.clocks) ? m as unknown as Msg : null;
        default: return null;
    }
}

function savedView(): ViewMode {
    try { return localStorage.getItem(VIEW_KEY) === '2d' ? '2d' : '3d'; } catch { return '3d'; }
}

export class ChessMatch implements Scene {
    readonly scene = new THREE.Scene();
    readonly camera = new THREE.PerspectiveCamera(40, 1, 0.1, 400);
    game = new Game();
    private engine: Engine | null = null;
    private board: Board3D | null = null;
    private sun = new THREE.DirectionalLight('#fff1d6', 1.7);
    private hemi = new THREE.HemisphereLight('#d9f0ff', '#6f8a4a', 0.95);
    private readonly sides: Record<Color, RosterEntry>;
    private readonly mine: Color | null;
    private readonly level: Level;
    private readonly clockMs: number;
    private clocks = { w: 0, b: 0 };
    /** the clock of the side to move when their turn began: a mover can't say they have more than that */
    private turnStart = 0;
    /** the sim said this side ran out of time while my count still had some: it stands once my count runs out too */
    private timeClaim: Color | null = null;
    private view: ViewMode = savedView();
    private selected = -1;
    private promoMove: { from: number; to: number } | null = null;
    private drawOffer: Color | null = null;
    /** the half-move at which each side last offered a draw (one offer per move) */
    private offeredAt = { w: -1, b: -1 };
    /** moves that arrived ahead of the ones before them */
    private pending = new Map<number, { from: string; m: Msg & { t: 'mv' } }>();
    /** everyone who has been the sim (the CPU's moves may still be on their way from an old one) */
    private sims = new Set<string>();
    private thinker: Thinker | null = null;
    private thinkPly = -1;
    private thinkFor = 0;
    private overSeen = false;
    private endIn = -1;
    private startedAt = performance.now();
    private lastTick = performance.now();
    private offs: (() => void)[] = [];
    private cam = { yaw: 0, pitch: 1.02, zoom: 1, yawNow: 0, pitchNow: 1.02 };
    private bg = new THREE.Color('#8fd3ff');
    private disposed = false;

    constructor(readonly ctx: MatchContext) {
        const w = ctx.roster.find((e) => colorOfEntry(e) === 'w'), b = ctx.roster.find((e) => colorOfEntry(e) === 'b');
        this.sides = {
            w: w ?? { id: 'bot0', name: 'CPU', bot: true, color: 'w' },
            b: b ?? { id: 'bot1', name: 'CPU', bot: true, color: 'b' },
        };
        const me = ctx.watching ? undefined : ctx.roster.find((e) => e.id === ctx.me && !e.bot);
        this.mine = me ? colorOfEntry(me) : null;
        this.level = levelOf(ctx.cfg);
        this.clockMs = clockOf(ctx.cfg) * 60000;
        this.clocks.w = this.clocks.b = this.clockMs;
        this.turnStart = this.clockMs;
        this.sims.add(ctx.simId());
        this.cam.yaw = this.cam.yawNow = this.mine === 'b' ? Math.PI : 0;
        if (ctx.mesh) this.offs.push(ctx.mesh.on('message', (from, d) => this.onMessage(from, d)));

        this.scene.background = this.bg;
        this.scene.fog = new THREE.Fog('#8fd3ff', 40, 90);
        this.scene.add(this.hemi);
        this.sun.position.set(7, 14, 9);
        Object.assign(this.sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 50 });
        this.sun.shadow.bias = -0.0005; this.sun.shadow.normalBias = 0.03;
        this.scene.add(this.sun);

        chessActions.tap = (sq) => this.tap(sq);
        chessActions.promote = (k) => this.promote(k);
        chessActions.cancelPromo = () => { this.promoMove = null; this.push(); };
        chessActions.toggleView = () => this.setView(this.view === '3d' ? '2d' : '3d');
        chessActions.resign = () => this.resign();
        chessActions.offerDraw = () => this.offerDraw();
        chessActions.answerDraw = (yes) => this.answerDraw(yes);
        chessActions.again = () => this.again();
        chessActions.leave = () => (this.online ? this.ctx.leave() : this.ctx.end());
    }

    get online(): boolean { return !!this.ctx.mesh; }
    private get watching(): boolean { return this.ctx.watching; }
    /** do I run the CPU and the clocks' end? */
    private get sim(): boolean { return this.ctx.isSim(); }

    // ---------- the Scene ----------
    enter(engine: Engine): void {
        this.engine = engine;
        const low = engine.quality === 'low';
        this.board = new Board3D(low);
        this.scene.add(this.board.group);
        this.board.sync(this.game.pos.board);
        this.onQuality(engine.quality, engine.spec);
        this.bindInput(engine);
        this.setView(this.view, true);
        this.push();
    }

    exit(): void { /* dispose() frees everything */ }

    fixedUpdate(): void { /* everything runs per frame */ }

    onQuality(_q: QualityTier, spec: QualitySpec): void {
        this.sun.castShadow = spec.shadows;
        this.sun.shadow.mapSize.set(spec.shadowSize, spec.shadowSize);
        this.sun.shadow.map?.dispose();
        this.sun.shadow.map = null;
    }

    render(renderer: THREE.WebGLRenderer): void {
        renderer.setRenderTarget(null);
        if (this.view === '2d') {
            // the HUD draws the board; here there is only a plain background behind it
            const old = renderer.getClearColor(new THREE.Color()), a = renderer.getClearAlpha();
            renderer.setClearColor(this.bg, 1);
            renderer.clear();
            renderer.setClearColor(old, a);
            return;
        }
        renderer.clear();
        renderer.render(this.scene, this.camera);
    }

    update(dt: number): void {
        const engine = this.engine;
        if (!engine || this.disposed) return;
        const real = Math.min(0.1, dt);
        this.board?.update(real);
        this.updateCamera(engine, real);
        this.tickClock();
        this.driveBot(real);
        if (this.endIn > 0) {
            this.endIn -= real;
            const left = Math.max(0, Math.ceil(this.endIn));
            if (chessStore.getState().backIn !== left) chessStore.setState({ backIn: left });
            if (this.endIn <= 0 && this.sim && this.online) this.ctx.end(this.game.result as unknown as Json);
        }
    }

    start(): void {
        this.startedAt = performance.now();
        this.lastTick = performance.now();
        this.push();
    }

    // ---------- the camera (3D) ----------
    private updateCamera(engine: Engine, dt: number): void {
        const c = this.cam, inp = engine.input;
        if (this.view === '3d') {
            c.yaw += inp.look.x;
            c.pitch = Math.max(0.42, Math.min(1.45, c.pitch + inp.look.y));
            c.zoom = Math.max(0.65, Math.min(1.7, c.zoom * Math.pow(1.08, inp.zoom)));
        }
        const k = 1 - Math.exp(-dt * 10);
        c.yawNow += (c.yaw - c.yawNow) * k;
        c.pitchNow += (c.pitch - c.pitchNow) * k;
        const aspect = engine.width / Math.max(1, engine.height);
        if (Math.abs(this.camera.aspect - aspect) > 1e-3) { this.camera.aspect = aspect; this.camera.updateProjectionMatrix(); }
        // far enough back that the whole board fits across the screen, even on a phone held upright
        const half = Math.atan(Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * aspect);
        const fit = Math.max(16, 5.5 / Math.tan(half)) * c.zoom;
        const y = Math.sin(c.pitchNow) * fit, flat = Math.cos(c.pitchNow) * fit;
        this.camera.position.set(Math.sin(c.yawNow) * flat, y, Math.cos(c.yawNow) * flat);
        this.camera.lookAt(0, -0.6, 0);
    }

    // ---------- input ----------
    private bindInput(engine: Engine): void {
        const input = engine.input, cv = engine.canvas;
        const restore = input.pushBindings({ chessView: ['KeyV'] });
        const offV = input.onPress('chessView', () => chessActions.toggleView());
        const touch = input.touch;
        touch.root.classList.add('chess-touch');
        for (const a of ['jump', 'sprint', 'use']) touch.showBuiltIn(a, false);
        // a tap (or click) that barely moved picks a square; a drag turns the camera (the engine does that)
        let down: { x: number; y: number; id: number; t: number } | null = null;
        const pd = (e: PointerEvent) => {
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            down = { x: e.clientX, y: e.clientY, id: e.pointerId, t: performance.now() };
        };
        const pu = (e: PointerEvent) => {
            const d = down;
            down = null;
            if (!d || d.id !== e.pointerId || this.view !== '3d') return;
            if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > TAP_PX || performance.now() - d.t > 700) return;
            const sq = this.pickAt(e.clientX, e.clientY);
            if (sq >= 0) this.tap(sq);
            else this.deselect();
        };
        const pm = (e: PointerEvent) => {
            if (e.pointerType !== 'mouse' || this.view !== '3d' || down) return;
            const sq = this.pickAt(e.clientX, e.clientY);
            cv.style.cursor = sq >= 0 && this.clickable(sq) ? 'pointer' : '';
        };
        cv.addEventListener('pointerdown', pd);
        window.addEventListener('pointerup', pu);
        cv.addEventListener('pointermove', pm);
        this.offs.push(() => {
            restore(); offV();
            cv.removeEventListener('pointerdown', pd); window.removeEventListener('pointerup', pu); cv.removeEventListener('pointermove', pm);
            cv.style.cursor = '';
            touch.root.classList.remove('chess-touch');
            for (const a of ['jump', 'sprint', 'zoomIn', 'zoomOut']) touch.showBuiltIn(a, true);
        });
    }

    private pickAt(x: number, y: number): number {
        const engine = this.engine;
        if (!engine || !this.board) return -1;
        const r = engine.canvas.getBoundingClientRect();
        const ndc = new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
        return this.board.pick(ndc, this.camera);
    }

    private setView(v: ViewMode, first = false): void {
        if (v === this.view && !first) return;
        this.view = v;
        try { localStorage.setItem(VIEW_KEY, v); } catch { /* fine */ }
        const t = this.engine?.input.touch;
        if (t) { t.showBuiltIn('zoomIn', v === '3d'); t.showBuiltIn('zoomOut', v === '3d'); }
        if (this.engine) this.engine.canvas.style.cursor = '';
        if (!first) this.engine?.sound.click();
        this.push();
    }

    // ---------- who plays ----------
    private isBot(c: Color): boolean { return !!this.sides[c].bot; }

    /** may this peer act for this side? A person for their own colour; the sim (now or before) for the CPU */
    private controls(from: string, c: Color): boolean {
        return this.isBot(c) ? this.sims.has(from) : this.sides[c].id === from;
    }

    private myTurn(): boolean {
        return !!this.mine && !this.game.over && this.game.turn === this.mine && !this.outOfTime(this.mine);
    }

    private outOfTime(c: Color): boolean { return this.clockMs > 0 && this.clocks[c] <= 0; }

    private clickable(sq: number): boolean {
        if (!this.myTurn()) return false;
        const p = this.game.pos.board[sq]!;
        if (p && colorOf(p) === this.mine) return true;
        return this.selected >= 0 && this.game.movesFrom(this.selected).some((m) => m.to === sq);
    }

    // ---------- playing ----------
    private tap(sq: number): void {
        if (this.promoMove || !this.myTurn()) return;
        const p = this.game.pos.board[sq]!;
        if (this.selected >= 0 && sq !== this.selected) {
            const moves = this.game.movesFrom(this.selected).filter((m) => m.to === sq);
            if (moves.length) {
                if (moves[0]!.promo) { this.promoMove = { from: this.selected, to: sq }; this.push(); return; }
                this.playMine(this.selected, sq, 0);
                return;
            }
        }
        if (p && colorOf(p) === this.mine && sq !== this.selected) {
            this.selected = sq;
            this.engine?.sound.click();
        } else this.selected = -1;
        this.push();
    }

    private deselect(): void {
        if (this.selected < 0) return;
        this.selected = -1;
        this.push();
    }

    private promote(kind: number): void {
        const pm = this.promoMove;
        this.promoMove = null;
        if (pm && this.myTurn()) this.playMine(pm.from, pm.to, kind);
        else this.push();
    }

    private playMine(from: number, to: number, promo: number): void {
        const n = this.game.moves.length;
        const m = this.apply(from, to, promo, -1);
        if (m) this.send({ t: 'mv', n, f: from, to, p: m.promo, c: this.clockMs ? Math.round(this.clocks[colorOf(m.piece)]) : -1 });
    }

    /** play a move (mine, the CPU's or one that arrived) and show it. `clock` = the mover's time left as they saw it, or -1 */
    private apply(from: number, to: number, promo: number, clock: number): Move | null {
        const g = this.game;
        const m = g.play(from, to, promo);
        if (!m) return null;
        const mover = colorOf(m.piece);
        // the mover's own count of their clock, within what they had at the start of the turn (guard.ts)
        if (this.clockMs && clock >= 0) this.clocks[mover] = moverClock(clock, this.turnStart, this.clocks[mover]);
        this.turnStart = this.clocks[other(mover)];
        this.timeClaim = null;
        // moving instead of answering turns a draw offer down
        if (this.drawOffer === other(mover)) this.drawOffer = null;
        this.selected = -1;
        this.promoMove = null;
        this.thinker = null;
        this.board?.animate(m, g.pos.board);
        this.lastTick = performance.now();
        const s = this.engine?.sound;
        if (s) {
            const yaw = this.cam.yawNow;
            const pan = (square: number) => (squareX(square) * Math.cos(yaw) - squareZ(square) * Math.sin(yaw)) * 0.12;
            const resonance = 420 - 34 * kindOf(m.piece);
            s.noise(0.095, 0.05, 800, 0.8, 0, pan(m.from));
            if (m.cap) {
                s.noise(0.055, 0.11, 1740, 1.5, MOVE_S - 0.065, pan(m.to));
                s.tone(650, 0.065, 'sine', 0.04, 530, MOVE_S - 0.065, pan(m.to));
            }
            s.noise(0.048, 0.09, 1150, 1.1, MOVE_S, pan(m.to));
            s.tone(resonance, 0.09, 'sine', 0.075, resonance * 0.82, MOVE_S, pan(m.to));
            if (!g.over && inCheck(g.pos)) s.tone(740, 0.23, 'triangle', 0.032, null, MOVE_S + 0.065);
        }
        if (g.over) this.onOver();
        this.push();
        return m;
    }

    private resign(): void {
        if (!this.mine || this.game.over) return;
        this.game.finish({ winner: other(this.mine), why: 'resign' });
        this.send({ t: 'resign', side: this.mine });
        this.onOver();
        this.push();
    }

    private offerDraw(): void {
        const me = this.mine, g = this.game;
        if (!me || g.over || this.drawOffer || this.offeredAt[me] === g.moves.length) return;
        this.offeredAt[me] = g.moves.length;
        this.drawOffer = me;
        this.send({ t: 'draw', side: me, a: 'offer' });
        this.push();
        const them = other(me);
        if (this.isBot(them) && this.sim) setTimeout(() => this.botAnswer(them), 700);
    }

    private botAnswer(bot: Color): void {
        if (this.disposed || this.game.over || this.drawOffer !== other(bot)) return;
        const yes = botTakesDraw(this.game.pos, bot === 'w');
        this.send({ t: 'draw', side: bot, a: yes ? 'yes' : 'no' });
        this.drawAnswered(bot, yes);
    }

    private answerDraw(yes: boolean): void {
        const me = this.mine;
        if (!me || this.game.over || this.drawOffer !== other(me)) return;
        this.send({ t: 'draw', side: me, a: yes ? 'yes' : 'no' });
        this.drawAnswered(me, yes);
    }

    private drawAnswered(by: Color, yes: boolean): void {
        if (yes) {
            this.game.finish({ winner: null, why: 'agreed' });
            this.onOver();
        } else {
            this.drawOffer = null;
            if (by !== this.mine) toast(`${this.sides[by].name} said no to a draw`, 2200);
        }
        this.push();
    }

    /** a new game against the CPU, same colours (alone only) */
    private again(): void {
        if (this.online) return;
        this.game = new Game();
        this.clocks.w = this.clocks.b = this.clockMs;
        this.turnStart = this.clockMs; this.timeClaim = null;
        this.selected = -1; this.promoMove = null; this.drawOffer = null; this.offeredAt = { w: -1, b: -1 };
        this.thinker = null; this.overSeen = false; this.endIn = -1;
        this.lastTick = performance.now();
        this.board?.sync(this.game.pos.board);
        this.push();
    }

    // ---------- the CPU ----------
    private driveBot(dt: number): void {
        const g = this.game, side = g.turn;
        if (g.over || !this.isBot(side) || !this.sim || this.watching) { this.thinker = null; return; }
        // alone, the pause menu pauses the CPU too
        if (!this.online && this.engine && !this.engine.input.enabled) return;
        if (!this.thinker || this.thinkPly !== g.moves.length) {
            this.thinker = new Thinker(g.pos, this.level);
            this.thinkPly = g.moves.length;
            this.thinkFor = 0;
        }
        this.thinkFor += dt;
        // a short slice each frame, so the screen keeps moving while it thinks
        if (!this.thinker.step(9) || this.thinkFor < BOT_MIN_S || this.board?.moving) return;
        const m = this.thinker.best;
        this.thinker = null;
        if (!m) return;
        const n = g.moves.length;
        const done = this.apply(m.from, m.to, m.promo, -1);
        if (done) this.send({ t: 'mv', n, f: m.from, to: m.to, p: m.promo, c: this.clockMs ? Math.round(this.clocks[side]) : -1 });
    }

    // ---------- the clocks ----------
    private tickClock(): void {
        const now = performance.now(), d = now - this.lastTick;
        this.lastTick = now;
        const g = this.game, side = g.turn;
        // alone, the pause menu stops the clock
        const paused = !this.online && !!this.engine && !this.engine.input.enabled;
        const running = this.clockMs > 0 && !g.over && g.moves.length >= 1 && !paused;
        if (running) this.clocks[side] = Math.max(0, this.clocks[side] - d);
        chessClocks.w = this.clocks.w; chessClocks.b = this.clocks.b;
        chessClocks.running = running ? side : null;
        const decide = this.sim && !this.watching;
        if (running && this.clocks[side] <= 0 && (decide || this.timeClaim === side)) {
            g.timeout(side);
            if (decide) this.send({ t: 'over', why: 'time', loser: side });
            this.onOver();
            this.push();
        }
    }

    // ---------- the network ----------
    private send(m: Msg, to?: string): void {
        const mesh = this.ctx.mesh;
        if (!mesh || (this.watching && m.t !== 'snap')) return;
        mesh.send(m as unknown as Json, to ? { to } : undefined);
    }

    private onMessage(from: string, d: Json | Uint8Array): void {
        if (this.disposed) return;
        const m = parse(d);
        if (!m) return;
        const g = this.game;
        switch (m.t) {
            case 'mv':
                if (m.n < g.moves.length) return;
                // an early move waits, if it's near and from whoever may make it (nobody else can push one out)
                if (m.n > g.moves.length) { if (mayWait(m.n, g.moves.length) && this.controls(from, sideAt(m.n))) this.pending.set(m.n, { from, m }); return; }
                this.takeMove(from, m);
                this.drain();
                return;
            case 'resign':
                if (g.over || !this.controls(from, m.side)) return;
                g.finish({ winner: other(m.side), why: 'resign' });
                this.onOver();
                this.push();
                return;
            case 'draw':
                if (g.over || !this.controls(from, m.side)) return;
                if (m.a === 'offer') {
                    this.drawOffer = m.side;
                    if (this.isBot(other(m.side)) && this.sim) setTimeout(() => this.botAnswer(other(m.side)), 700);
                    this.push();
                } else if (this.drawOffer === other(m.side)) this.drawAnswered(m.side, m.a === 'yes');
                return;
            case 'over':
                if (g.over || !this.sims.has(from)) return;
                if (m.why === 'time') {
                    // my own count of their clock must agree (guard.ts); if it still has time, wait for it
                    const v = timeLoss(g, m.loser, this.clockMs, this.clocks[m.loser]);
                    if (v === 'no') return;
                    if (v === 'later') { this.timeClaim = m.loser; return; }
                    this.clocks[m.loser] = 0; g.timeout(m.loser);
                } else {
                    // I haven't left, and the CPU can't
                    if (m.loser === this.mine || this.isBot(m.loser)) return;
                    g.finish({ winner: other(m.loser), why: 'left' });
                }
                this.onOver();
                this.push();
                return;
            case 'snap':
                if (!this.sims.has(from) && from !== this.ctx.simId()) return;
                if (m.moves.length > MAX_PLIES) return;
                if (this.watching || !this.mine) this.loadSnap(m);
                // a player only takes one before anything happened here, with none of their own moves in it
                else if (g.moves.length === 0 && !g.over && snapFitsPlayer(m.moves.length, this.mine)) this.loadSnap(m);
                return;
        }
    }

    private takeMove(from: string, m: Msg & { t: 'mv' }): void {
        if (this.game.over || !this.controls(from, this.game.turn)) return;
        this.apply(m.f, m.to, m.p, m.c);
    }

    private drain(): void {
        for (let p = this.pending.get(this.game.moves.length); p; p = this.pending.get(this.game.moves.length)) {
            this.pending.delete(this.game.moves.length);
            const before = this.game.moves.length;
            this.takeMove(p.from, p.m);
            if (this.game.moves.length === before) break;
        }
        for (const n of this.pending.keys()) if (n < this.game.moves.length) this.pending.delete(n);
    }

    /** a watcher (or someone who missed the start) gets the game so far */
    private loadSnap(s: Msg & { t: 'snap' }): void {
        const g = new Game();
        for (const mv of s.moves) {
            if (!Array.isArray(mv) || !g.play(Number(mv[0]), Number(mv[1]), Number(mv[2]) || 0)) break;
        }
        const clamp = (v: unknown) => Math.max(0, Math.min(this.clockMs, Number(v) || 0));
        const clocks = s.clocks.length === 2 ? { w: clamp(s.clocks[0]), b: clamp(s.clocks[1]) } : { ...this.clocks };
        // a player keeps their own count of their own clock
        if (this.mine) clocks[this.mine] = this.clocks[this.mine];
        // a result the moves don't give must make sense (guard.ts); the ones the moves give, the replay found
        if (s.result && !g.result && snapResultOk(g, s.result, this.mine, clocks, this.clockMs)) g.finish(s.result);
        this.game = g;
        this.clocks = clocks;
        this.turnStart = clocks[g.turn];
        this.timeClaim = null;
        this.drawOffer = isColor(s.draw) ? s.draw : null;
        this.lastTick = performance.now();
        this.board?.sync(g.pos.board);
        this.drain();
        if (g.over) this.onOver();
        this.push();
    }

    private snapshot(): Msg {
        const g = this.game;
        return { t: 'snap', moves: g.moves.map((m) => [m.from, m.to, m.promo]), clocks: [Math.round(this.clocks.w), Math.round(this.clocks.b)], result: g.result, draw: this.drawOffer };
    }

    onWatcher(id: string): void {
        if (this.sim) this.send(this.snapshot(), id);
    }

    onPeerLeft(id: string): void {
        const g = this.game;
        if (g.over) return;
        for (const c of ['w', 'b'] as Color[]) {
            if (this.sides[c].bot || this.sides[c].id !== id) continue;
            g.finish({ winner: other(c), why: 'left' });
            this.onOver();
            this.push();
            return;
        }
    }

    onSimChange(sim: string, mine: boolean): void {
        this.sims.add(sim);
        // the new sim takes over the CPU (driveBot starts it) and, after the game, the trip back to the lobby
        if (mine && this.game.over && this.endIn <= 0) this.endIn = 3;
        this.push();
    }

    // ---------- the end ----------
    private onOver(): void {
        if (this.overSeen) return;
        this.overSeen = true;
        this.selected = -1; this.promoMove = null; this.thinker = null; this.drawOffer = null;
        const r = this.game.result;
        if (!r) return;
        if (this.mine && r.winner === this.mine) this.ctx.stats({ wins: 1, w_chess: 1 });
        const s = this.engine?.sound;
        if (s) {
            if (this.mine && r.winner === this.mine) s.win();
            else if (r.winner && this.mine) s.tone(330, 0.5, 'triangle', 0.08, 160);
            else s.tone(523, 0.3, 'triangle', 0.06, 523);
        }
        if (this.online) this.endIn = RESULT_S;
    }

    private resultCard(r: Result): ChessResult {
        const name = (c: Color) => (this.mine === c ? 'You' : this.sides[c].name);
        const why: Record<Result['why'], string> = {
            mate: 'Checkmate!',
            stalemate: 'Stalemate: no legal moves, but no check',
            material: 'Neither side has enough pieces left to checkmate',
            repetition: 'The same position came up three times',
            fifty: '50 moves with no capture and no pawn move',
            resign: r.winner ? `${name(other(r.winner))} resigned` : 'Resigned',
            agreed: 'Draw agreed',
            time: r.winner ? `${name(other(r.winner))} ran out of time` : 'Out of time',
            left: r.winner ? `${this.sides[other(r.winner)].name} left the game` : 'A player left',
        };
        if (!r.winner) return { title: 'Draw', sub: why[r.why], tone: 'draw' };
        if (this.mine) return r.winner === this.mine ? { title: 'You win!', sub: why[r.why], tone: 'win' } : { title: 'You lose', sub: why[r.why], tone: 'lose' };
        return { title: `${r.winner === 'w' ? 'White' : 'Black'} wins`, sub: why[r.why], tone: 'win' };
    }

    private card(c: Color): SideCard {
        const taken = this.game.taken[c].slice().sort((a, b) => VALUE[b]! - VALUE[a]!);
        let mat = 0;
        for (const x of this.game.pos.board) if (x && (x & 7) !== KING) mat += (colorOf(x) === c ? 1 : -1) * VALUE[x & 7]!;
        return { name: this.sides[c].name, bot: !!this.sides[c].bot, taken, lead: Math.max(0, mat) };
    }

    private status(): string {
        const g = this.game;
        if (g.result) return this.resultCard(g.result).title;
        const side = g.turn, check = inCheck(g.pos);
        if (side === this.mine) return check ? 'Check! Your move' : 'Your move';
        const who = this.sides[side];
        if (who.bot) return `${who.name} is thinking…`;
        return `${this.mine ? who.name : side === 'w' ? 'White' : 'Black'} to move${check ? ' · check!' : ''}`;
    }

    /** send everything the HUD shows to the store, and the highlights to the 3D board */
    private push(): void {
        if (this.disposed) return;
        const g = this.game, last = g.last;
        const check = !g.over && inCheck(g.pos) ? kingSquare(g.pos.board, g.turn) : (g.result?.why === 'mate' ? kingSquare(g.pos.board, g.turn) : -1);
        const targets = this.selected >= 0 ? this.game.movesFrom(this.selected).map((m) => m.to).filter((t, i, a) => a.indexOf(t) === i) : [];
        const marks = { selected: this.selected, targets, last: last ? [last.from, last.to] as [number, number] : null, check, board: g.pos.board };
        this.board?.mark(marks);
        const me = this.mine;
        chessStore.setState({
            view: this.view,
            board: g.pos.board.slice(),
            turn: g.turn,
            me,
            bottom: me ?? 'w',
            selected: this.selected,
            targets,
            last: marks.last,
            check,
            white: this.card('w'),
            black: this.card('b'),
            moves: g.sans.slice(),
            clock: this.clockMs > 0,
            status: this.status(),
            promo: !!this.promoMove,
            draw: this.drawOffer ? (this.drawOffer === me ? 'out' : me ? 'in' : null) : null,
            canOffer: !!me && !g.over && !this.drawOffer && this.offeredAt[me] !== g.moves.length && g.moves.length >= 2,
            result: g.result ? this.resultCard(g.result) : null,
            online: this.online,
            watching: this.watching,
            ply: g.moves.length,
        });
    }

    cheats(): Cheat[] {
        // only against the CPU: a person's resignation can only come from that person
        if (this.watching || !this.mine || !this.isBot(other(this.mine)) || !this.sim) return [];
        return [{
            id: 'win', label: 'Win now', hint: 'End the game as a win for you',
            act: () => {
                if (!this.mine || this.game.over) return;
                const loser = other(this.mine);
                this.game.finish({ winner: this.mine, why: 'resign' });
                this.send({ t: 'resign', side: loser });
                this.onOver();
                this.push();
            },
        }];
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        const mins = Math.floor((performance.now() - this.startedAt) / 60000);
        if (!this.watching && mins > 0) this.ctx.stats({ mins });
        for (const off of this.offs) off();
        this.offs = [];
        this.board?.dispose();
        this.board = null;
        this.sun.shadow.map?.dispose();
        this.scene.clear();
        this.thinker = null;
    }
}
