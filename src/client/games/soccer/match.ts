// One Wobbly Soccer match on screen. Its Scene draws nothing in 3D (a dark background); the game is a 2D canvas this
// match puts over the 3D canvas (under the HUD and the touch controls) and takes away again. This file is the glue:
// keys and touch buttons into game.ts, the mesh into game.ts, game.ts into draw.ts and the HUD store, the sounds,
// the full-time card, rematch and leaving.

import * as THREE from 'three';
import type { Engine, Scene } from '../../engine';
import type { TouchButton } from '../../engine/touch';
import type { Json } from '../../../shared/protocol';
import { hudStore, toast } from '../../state/hud';
import type { Cheat, LobbyPlayer, MatchContext } from '../types';
import { drawSoccer } from './draw';
import type { SndKind } from './fx';
import { SoccerGame, type SoccerCheats } from './game';
import { MODES, fmtClock } from './info';
import { GROUND, RESULTS_FOR, buildRoster, lookOf, normCfg, type Keys, type SoccerCfg, type SoccerEntry, type Team } from './rules';
import { endMatch, forceGoal, type Held, type SimEvent } from './sim';
import { soccerSound } from './sound';
import { resetSoccerHud, soccerActions, soccerStore, type SoccerResults } from './store';
import { ICONS, svgIcon } from '../../icons';
import i_dig from '@phosphor-icons/core/fill/shovel-fill.svg?raw';
import i_jump from '@phosphor-icons/core/fill/arrow-fat-up-fill.svg?raw';

/** the keys of each seat on this keyboard (P1's arrows go to a friend when one plays on them) */
const KEYSETS: Record<Keys, { j: string[]; l: string[]; r: string[]; d: string[] }> = {
    p1: { j: ['KeyW'], l: ['KeyA'], r: ['KeyD'], d: ['KeyS'] },
    arrows: { j: ['ArrowUp'], l: ['ArrowLeft'], r: ['ArrowRight'], d: ['ArrowDown'] },
    tfhg: { j: ['KeyT'], l: ['KeyF'], r: ['KeyH'], d: ['KeyG'] },
    ijkl: { j: ['KeyI'], l: ['KeyJ'], r: ['KeyL'], d: ['KeyK'] },
};
/** the town's own uses of keys the match needs, off while it runs */
const TOWN_OFF = ['forward', 'back', 'left', 'right', 'turnLeft', 'turnRight', 'jump', 'use', 'sprint', 'zoomIn', 'zoomOut', 'emote1', 'emote2', 'emote3', 'emote4', 'emote5', 'horn', 'shiftLock'];
const ACT = (k: Keys, b: 'j' | 'l' | 'r' | 'd') => `soc_${k}_${b}`;
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export class SoccerMatch implements Scene {
    readonly scene = new THREE.Scene();
    readonly camera = new THREE.PerspectiveCamera(50, 1, 0.1, 10);
    game!: SoccerGame;
    readonly cfg: SoccerCfg;
    private roster: SoccerEntry[];
    private engine: Engine | null = null;
    private cv: HTMLCanvasElement | null = null;
    private g: CanvasRenderingContext2D | null = null;
    private offs: (() => void)[] = [];
    private restore: (() => void) | null = null;
    private release: (() => void) | null = null;
    private resultOffs: (() => void)[] = [];
    private buttons: TouchButton[] = [];
    private started = false;
    private disposed = false;
    private muted: boolean;
    private resultsLeft = 0;
    private ended = false;
    private playSecs = 0;
    private labels: string[] = [];
    /** admin powers that stay on (the game reads this same object; see cheats()) */
    private cheat: SoccerCheats = { freeze: false, kick: false };

    constructor(readonly ctx: MatchContext) {
        this.cfg = normCfg(ctx.cfg);
        this.roster = ctx.roster as SoccerEntry[];
        this.muted = ctx.load('muted') === '1';
        this.scene.background = new THREE.Color('#121214');
        this.makeGame(ctx.seed);
        if (ctx.mesh) this.offs.push(ctx.mesh.on('message', (from, d) => { if (!this.disposed) this.game.got(from, d, performance.now()); }));
        // my look follows me to a new browser (def.ts reads it back)
        const mine = this.roster.find((r) => r.id === ctx.me);
        if (mine && !ctx.watching) ctx.save('look', JSON.stringify(lookOf(mine.pick)));
        soccerActions.main = () => this.resultsMain();
        soccerActions.alt = () => this.resultsAlt();
        soccerActions.mute = () => this.toggleMute();
        soccerActions.leave = () => this.ctx.leave();
    }

    get online(): boolean { return !!this.ctx.mesh; }
    get watching(): boolean { return this.ctx.watching; }

    private makeGame(seed: number): void {
        const ctx = this.ctx, mesh = ctx.mesh && !ctx.watching ? ctx.mesh : null;
        this.game = new SoccerGame(this.cfg, this.roster, seed, ctx.watching ? null : ctx.me, {
            send: mesh ? (d, o) => mesh.send(d, { reliable: o.reliable, ...(o.to ? { to: o.to } : {}) }) : undefined,
            isSim: () => !ctx.watching && ctx.isSim(),
            simId: () => ctx.simId(),
            snd: (k: SndKind, v?: number) => { if (this.engine && !this.muted) soccerSound(this.engine.sound, k, v); },
            teamName: (t) => this.teamName(t),
            event: (e) => this.onEvent(e),
        });
        this.game.cheat = this.cheat;
        this.labels = this.makeLabels();
    }

    // ---------- names ----------
    private makeLabels(): string[] {
        const couch = this.roster.some((r) => r.keys && r.keys !== 'p1');
        return this.roster.map((r, i) => {
            if (this.game.left.has(i)) return 'BOT';
            if (r.bot) return this.online || r.team === this.myTeam() ? 'BOT' : 'CPU';
            if (r.keys && couch) return `P${({ p1: 1, arrows: r.team === 2 ? 2 : 3, tfhg: 3, ijkl: 4 } as const)[r.keys]}`;
            if (r.id === this.ctx.me && !this.watching) return 'YOU';
            return r.name.toUpperCase().slice(0, 14);
        });
    }

    private myTeam(): Team { return this.roster.find((r) => r.id === this.ctx.me)?.team ?? 1; }

    /** "Blue Team" in 2v2, else the one player's name ("CPU" for a bot) */
    private teamName(t: Team): string {
        const side = this.roster.filter((r) => r.team === t);
        if (side.length !== 1) return t === 1 ? 'Blue Team' : 'Red Team';
        const r = side[0], i = this.roster.indexOf(r);
        if (r.bot || this.game?.left.has(i)) return this.online ? 'Bot' : 'CPU';
        return r.name;
    }

    // ---------- the Scene ----------
    enter(engine: Engine): void {
        this.engine = engine;
        const cv = document.createElement('canvas');
        cv.className = 'soccer-stage';
        Object.assign(cv.style, { position: 'fixed', inset: '0', width: '100vw', height: '100dvh', zIndex: '2', pointerEvents: 'none', display: 'block' });
        engine.canvas.after(cv);
        this.cv = cv;
        this.g = cv.getContext('2d');
        this.bindInput(engine);
        this.buildHud();
    }

    exit(): void { this.cleanup(); }
    bloom(): null { return null; }

    private bindInput(engine: Engine): void {
        const inp = engine.input, T = inp.touch;
        const map: Record<string, string[]> = {};
        for (const a of TOWN_OFF) map[a] = [];
        map.socMute = ['KeyM'];
        const keysUsed = new Set(this.game.local.map((i) => this.roster[i].keys ?? 'p1'));
        if (!this.watching) {
            keysUsed.add('p1');
            for (const k of keysUsed) for (const b of ['j', 'l', 'r', 'd'] as const) map[ACT(k, b)] = [...KEYSETS[k][b]];
            // alone on the keyboard, the arrows (and Space for jump) are P1's too
            if (!keysUsed.has('arrows')) for (const b of ['j', 'l', 'r', 'd'] as const) map[ACT('p1', b)].push(...KEYSETS.arrows[b]);
            map[ACT('p1', 'j')].push('Space');
        }
        this.restore = inp.pushBindings(map);
        inp.wantLock = false;
        this.offs.push(inp.onPress('socMute', () => this.toggleMute()));
        for (const b of ['jump', 'use', 'sprint', 'zoomIn', 'zoomOut']) T.showBuiltIn(b, false);
        if (this.watching) return;
        // touch: lean on the left thumb, dig and the big jump on the right (the old layout)
        const add = (action: string, icon: string, side: 'left' | 'right', x: number, bottom: number, size: number, cls = '') => {
            const b = T.addButton({ action, svg: svgIcon(icon), pos: { right: side === 'right' ? x : 0, bottom, size }, className: 'soccer-tb ' + cls });
            if (side === 'left') { b.el.style.right = 'auto'; b.el.style.left = `max(${x}px, env(safe-area-inset-left))`; }
            this.buttons.push(b);
        };
        add(ACT('p1', 'l'), ICONS.caretLeft, 'left', 22, 26, 76, 'soccer-tb-lean');
        add(ACT('p1', 'r'), ICONS.caretRight, 'left', 112, 26, 76, 'soccer-tb-lean');
        add(ACT('p1', 'd'), i_dig, 'right', 128, 26, 72, 'soccer-tb-dig');
        add(ACT('p1', 'j'), i_jump, 'right', 22, 34, 96, 'soccer-tb-jump');
    }

    private unbindInput(): void {
        const inp = this.engine?.input; if (!inp) return;
        this.restore?.(); this.restore = null;
        this.release?.(); this.release = null;
        for (const b of this.buttons) b.remove();
        this.buttons = [];
        for (const b of ['jump', 'sprint', 'zoomIn', 'zoomOut']) inp.touch.showBuiltIn(b, true);
    }

    /** a local player's buttons now */
    private heldOf(k: Keys): Held {
        const inp = this.engine!.input, h = (b: 'j' | 'l' | 'r' | 'd') => inp.held(ACT(k, b));
        const out: Held = { l: h('l'), r: h('r'), j: h('j'), d: h('d') };
        if (k === 'p1') {
            const mv = inp.readMove();
            if (mv.x < -0.35) out.l = true;
            if (mv.x > 0.35) out.r = true;
            if (inp.held('jump')) out.j = true;   // a gamepad's A
        }
        return out;
    }

    // ---------- the Match ----------
    start(): void {
        this.started = true;
        if (this.watching) toast('Watching Wobbly Soccer · Esc to stop', 2500);
    }

    onPeerLeft(id: string): void {
        if (this.game.playerLeft(id)) { this.labels = this.makeLabels(); this.pubTags(); }
    }

    onSimChange(_sim: string, mine: boolean): void {
        this.game.simChanged(mine);
        if (mine && !this.watching) toast("You're running the match now", 2000);
    }

    onWatcher(id: string): void { this.ctx.mesh?.send(this.game.snapshot(), { to: id }); }

    // ---------- every step ----------
    fixedUpdate(dt: number): void {
        if (!this.started || !this.engine || this.disposed) return;
        const inp = this.engine.input, held = new Map<number, Held>();
        for (const i of this.game.local) held.set(i, this.heldOf(this.roster[i].keys ?? 'p1'));
        const paused = !this.online && !inp.enabled;
        this.game.step(held, performance.now(), paused);
        const s = this.game.s;
        if (!paused && s.phase !== 'over' && s.phase !== 'countdown') this.playSecs += dt;
        // online results stay up a while, then the sim takes everyone back to the lobby
        if (s.phase === 'over' && this.resultsLeft > 0) {
            this.resultsLeft = Math.max(0, this.resultsLeft - dt);
            if (this.resultsLeft <= 0 && this.ctx.isSim() && !this.watching) this.endMatch();
        }
    }

    // ---------- every frame ----------
    update(): void {
        if (!this.engine || this.disposed || !this.cv || !this.g) return;
        const cv = this.cv, w = window.innerWidth, h = window.innerHeight;
        const cap = this.engine.quality === 'low' ? 1.5 : this.engine.quality === 'medium' ? 2 : 3;
        const dpr = Math.min(window.devicePixelRatio || 1, cap);
        const pw = Math.max(1, Math.round(w * dpr)), ph = Math.max(1, Math.round(h * dpr));
        if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; }
        const D = this.game.disp;
        const duelKeys = this.duelCaptions();
        drawSoccer(this.g, D, { w, h, dpr: pw / w, t: performance.now(), labels: this.labels, showLabels: D.phase === 'countdown' || D.players.length > 2 || this.online, duel: duelKeys, reduced: reduced() });
        this.publish();
    }

    /** the duel's captions: who and which key */
    private duelCaptions(): [string, string] {
        const d = this.game.disp.duel, touch = hudStore.getState().touch;
        const cap = (t: Team): string => {
            if (!d) return '';
            const i = d.pair[t - 1], r = this.roster[i], lbl = this.labels[i] ?? '';
            if (r.bot || this.game.left.has(i)) return lbl;
            const k = r.keys ?? 'p1';
            const key = touch || this.online ? 'JUMP' : k === 'p1' ? (this.roster.some((x) => x.keys === 'arrows') ? 'W' : 'W / ↑') : { arrows: '↑', tfhg: 'T', ijkl: 'I' }[k];
            return `${lbl} · ${key}`;
        };
        return [cap(1), cap(2)];
    }

    // ---------- the HUD ----------
    private buildHud(): void {
        resetSoccerHud();
        soccerStore.setState({ open: true, watching: this.watching, muted: this.muted, hint: !this.watching });
        this.pubTags();
    }

    private pubTags(): void {
        const side = (t: Team) => {
            const l = this.roster.map((r, i) => (r.team === t ? this.labels[i] : null)).filter(Boolean);
            return l.length > 1 && l.every((x) => x === 'CPU') ? `CPU ×${l.length}` : l.join(' + ');   // as the old game: "CPU ×2"
        };
        soccerStore.setState({ tags: [side(1), side(2)] });
    }

    private publish(): void {
        const s = this.game.s, st = soccerStore.getState(), patch: Partial<typeof st> = {};
        const sc = this.game.disp.score;
        if (st.sc[0] !== sc[0] || st.sc[1] !== sc[1]) {
            patch.sc = [sc[0], sc[1]];
            patch.pop = [st.pop[0] + (sc[0] > st.sc[0] ? 1 : 0), st.pop[1] + (sc[1] > st.sc[1] ? 1 : 0)];
        }
        const m = MODES[this.cfg.mode];
        let info: string, low = false;
        const D = this.game.disp;
        if (m.kind === 'time') {
            if (D.overtime) info = 'OVERTIME · NEXT GOAL WINS';
            else { const sec = Math.ceil(D.matchFrames / 60); info = fmtClock(sec); low = sec <= 10; }
        } else if (m.kind === 'none') info = 'GOLDEN GOAL · NEXT GOAL WINS';
        else if (m.kind === 'endless') info = 'INFINITE · NO LIMIT';
        else info = (m.tag ? m.tag + ' · ' : '') + 'FIRST TO ' + this.cfg.target;
        if (info !== st.info) patch.info = info;
        if (low !== st.low) patch.low = low;
        // the controls hint goes once the first kickoff is over
        if (st.hint && (s.phase !== 'countdown' || s.short)) patch.hint = false;
        if (st.results && st.results.left !== null && Math.ceil(this.resultsLeft) !== st.results.left) patch.results = { ...st.results, left: Math.ceil(this.resultsLeft) };
        if (Object.keys(patch).length) soccerStore.setState(patch);
    }

    private onEvent(e: SimEvent): void {
        if (e.k === 'over') this.showResults(e.w, e.sc);
        if (e.k === 'banner' && e.text === 'PLAYER LEFT') { this.labels = this.makeLabels(); this.pubTags(); }
    }

    private toggleMute(): void {
        this.muted = !this.muted;
        this.ctx.save('muted', this.muted ? '1' : '0');
        soccerStore.setState({ muted: this.muted });
    }

    // ---------- full time ----------
    private showResults(w: Team, sc: [number, number]): void {
        if (soccerStore.getState().results) return;
        const me = this.roster.find((r) => r.id === this.ctx.me);
        const won = this.watching || !me ? null : me.team === w;
        if (won) this.ctx.stats({ wins: 1, w_soccer: 1 });
        const sim = this.ctx.isSim();
        this.resultsLeft = this.online ? RESULTS_FOR : 0;
        const res: SoccerResults = {
            title: `${this.teamName(w)} Wins!`, team: w, sc: [sc[0], sc[1]], won,
            sub: `${MODES[this.cfg.mode].name} · ${fmtClock(Math.round(this.game.s.elapsed / 60))} played`,
            main: this.watching ? 'Stop watching' : this.online ? (sim ? 'Back to lobby' : 'Leave') : 'Rematch',
            alt: this.online ? null : 'Back to town',
            left: this.online ? RESULTS_FOR : null,
        };
        soccerStore.setState({ results: res });
        if (this.engine && !this.release) this.release = this.engine.input.capture(['Enter', 'NumpadEnter', 'Escape']);
        this.dropResultKeys();
        const inp = this.engine?.input;
        if (inp) {
            inp.bind('socMain', ['Enter', 'NumpadEnter']); inp.bind('socAlt', ['Escape']);
            this.resultOffs.push(inp.onPress('socMain', () => this.resultsMain()), inp.onPress('socAlt', () => this.resultsAlt()), () => { inp.unbind('socMain'); inp.unbind('socAlt'); });
        }
    }

    private dropResultKeys(): void { for (const off of this.resultOffs) off(); this.resultOffs = []; }

    private endMatch(): void {
        if (this.ended) return;
        this.ended = true;
        const s = this.game.s;
        this.ctx.end({ sc: [s.score[0], s.score[1]] });
    }

    private resultsMain(): void {
        if (!this.game.over) return;
        if (this.watching) { this.ctx.leave(); return; }
        if (!this.online) { this.rematch(); return; }
        if (this.ctx.isSim()) this.endMatch(); else this.ctx.leave();
    }

    private resultsAlt(): void {
        if (!this.game.over) return;
        if (this.online) this.ctx.leave(); else this.ctx.end();
    }

    /** alone: the same settings again */
    private rematch(): void {
        const me = this.roster.find((e) => e.id === this.ctx.me);
        const players: LobbyPlayer[] = [{ id: this.ctx.me, name: this.ctx.myAvatar.name, pick: (me?.pick ?? {}) as Record<string, Json>, party: null, av: this.ctx.myAvatar }];
        const seed = (Math.random() * 0x7fffffff) | 0;
        this.roster = buildRoster({ cfg: this.ctx.cfg, players, seed });
        this.release?.(); this.release = null;
        this.dropResultKeys();
        this.makeGame(seed);
        this.ended = false; this.resultsLeft = 0;
        this.buildHud();
        soccerStore.setState({ hint: false });
    }

    // ---------- admin powers ----------
    /**
     * The admin panel's list (read again every time it draws). Everything in soccer (the ball, the bots, the score,
     * even my own blob) is run by the sim, so online the list is empty unless I'm the sim.
     */
    cheats(): Cheat[] {
        const g = this.game, s = g.s, C = this.cheat;
        if (this.watching || !this.ctx.isSim() || g.me < 0 || s.phase === 'over') return [];
        const mine: Team = s.players[g.me]?.playerNum ?? this.myTeam(), other: Team = mine === 1 ? 2 : 1;
        // a button pressed a moment after the list was drawn: check again
        const live = (): boolean => !this.disposed && this.ctx.isSim() && this.game.s.phase !== 'over';
        const flag = (id: keyof SoccerCheats, label: string, hint: string): Cheat => ({ id, label, hint, on: () => C[id], act: () => { C[id] = !C[id]; } });
        const out: Cheat[] = [flag('kick', 'Super kick', 'Every ball you kick or dig flies hard at their goal')];
        if (s.players.some((p) => p.isBot)) out.push(flag('freeze', 'Freeze bots', 'Bots stop thinking and stand still'));
        if (s.phase === 'countdown') out.push({ id: 'go', label: 'Skip countdown', hint: 'Kick off now', act: () => { const S = this.game.s; if (live() && S.phase === 'countdown') S.countdown = 1; } });
        out.push(
            { id: 'ball', label: 'Ball to my feet', hint: 'The nearest ball drops in front of you', act: () => { if (live()) this.ballToFeet(); } },
            { id: 'goal', label: 'Goal for my team', hint: 'Score one for your side now', act: () => { if (live()) forceGoal(this.game.s, mine); } },
            { id: 'goalThem', label: 'Goal for the others', hint: 'Score one for the other side now', act: () => { if (live()) forceGoal(this.game.s, other); } },
            { id: 'win', label: 'Win the match', hint: 'Go a goal ahead and blow the final whistle', act: () => {
                const S = this.game.s; if (!live()) return;
                S.score[mine - 1] = Math.max(S.score[mine - 1], S.score[other - 1] + 1);
                S.duel = null; endMatch(S);
            } },
            { id: 'end', label: 'End the match', hint: 'Final whistle now with the score as it is (a draw goes to Red)', act: () => {
                const S = this.game.s; if (!live()) return;
                S.duel = null; endMatch(S);
            } },
        );
        return out;
    }

    /** the ball nearest my blob, put down just in front of it, facing their goal */
    private ballToFeet(): void {
        const g = this.game, s = g.s, p = s.players[g.me];
        if (!p || !s.balls.length || s.phase === 'duel') return;
        let b = s.balls[0];
        for (const x of s.balls) if (Math.abs(x.x - p.x) < Math.abs(b.x - p.x)) b = x;
        const dir = p.playerNum === 1 ? 1 : -1;
        b.x = Math.max(b.radius, Math.min(s.fieldW - b.radius, p.x + dir * (p.radius + b.radius + 6)));
        b.y = GROUND - b.radius; b.vx = 0; b.vy = 0;
    }

    // ---------- done ----------
    private cleanup(): void {
        if (!this.engine) return;
        this.unbindInput();
        this.cv?.remove(); this.cv = null; this.g = null;
        this.engine = null;
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.cheat.freeze = this.cheat.kick = false;
        if (!this.watching) { const mins = Math.floor(this.playSecs / 60); if (mins > 0) this.ctx.stats({ mins }); }
        for (const off of this.offs) off();
        this.offs = [];
        this.dropResultKeys();
        this.cleanup();
        resetSoccerHud();
        soccerActions.main = soccerActions.alt = soccerActions.mute = soccerActions.leave = () => {};
    }
}
