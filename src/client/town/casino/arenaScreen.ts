// The betting room's big screen (fetched the first time you come near it: it brings Wobbly Soccer's drawing code).
//
// It shows the server's match the way a soccer watcher sees one: a SoccerGame with no player of its own (me = null)
// takes the server's spectator frames and reliable events (arenaFeed) and draws them a little in the past, smoothly
// (game.ts: followStep). Around the match it draws the score bug with the fighters' names and what's riding on each;
// while betting is open it shows the next match's card instead, and after the match the result.

import * as THREE from 'three';
import { FixedStep } from '../../engine/loop';
import { ARENA_SOCCER, BET_SECS, RAKE_PCT, fighterOnTeam, type ArenaPub } from '../../../shared/arena';
import type { Json } from '../../../shared/protocol';
import { arenaFeed, arenaSecsLeft, arenaStore } from '../../state/arena';
import { fmtC } from '../../state/credits';
import { drawSoccer } from '../../games/soccer/draw';
import { SoccerGame } from '../../games/soccer/game';
import { TEAM, normCfg, type SoccerEntry } from '../../games/soccer/rules';

const W = 1024, H = 576;
const FONT = '"Lilita One", "Segoe UI", Arial, sans-serif';
/** the two fighters' colours before sides are drawn (neither blue nor red) */
const NEUTRAL = ['#ffd24a', '#c08cff'] as const;
const NO_KEYS = new Map();

export class ArenaScreen {
    private cv = document.createElement('canvas');
    private g: CanvasRenderingContext2D;
    readonly texture: THREE.CanvasTexture;
    private game: SoccerGame | null = null;
    private gameM = -1;
    private names: [string, string] = ['', ''];
    private fixed = new FixedStep();
    private drawT = 0;
    private offs: (() => void)[] = [];
    /** what the browser tests read */
    readonly stats = { frames: 0, draws: 0, match: -1 };

    constructor(private mat: THREE.MeshBasicMaterial) {
        this.cv.width = W; this.cv.height = H;
        this.g = this.cv.getContext('2d')!;
        this.texture = new THREE.CanvasTexture(this.cv);
        this.texture.colorSpace = THREE.SRGBColorSpace; this.texture.generateMipmaps = false; this.texture.minFilter = THREE.LinearFilter;
        mat.map = this.texture; mat.color.set('#ffffff').multiplyScalar(1.15); mat.needsUpdate = true;
        const onFrame = (b: Uint8Array) => { this.stats.frames++; this.sync()?.got('arena', b, performance.now()); };
        const onEvent = (at: number, e: Json) => { this.sync()?.got('arena', { t: 'ev', at, e }, performance.now()); };
        arenaFeed.frame.add(onFrame); arenaFeed.event.add(onEvent);
        this.offs.push(() => arenaFeed.frame.delete(onFrame), () => arenaFeed.event.delete(onEvent));
        this.paint();
    }

    /** the match on screen, made when a new one kicks off (null while betting, or before the server has said anything) */
    private sync(): SoccerGame | null {
        const p = arenaStore.getState().pub;
        if (!p || p.ph === 'bet' || p.blue === null) { this.game = null; this.gameM = -1; return null; }
        if (this.gameM === p.m && this.game) return this.game;
        const cfg = normCfg({ ...ARENA_SOCCER, arena: p.st } as Record<string, Json>);
        const roster: SoccerEntry[] = ([1, 2] as const).map((team) => {
            const F = p.f[fighterOnTeam(p.blue!, team)];
            return { id: `f${team}`, name: F.nm, bot: true, team, lvl: 'hard', pick: { skin: 'classic', hat: F.hat, boots: 'none', acc: 'none' } };
        });
        this.names = [roster[0]!.name, roster[1]!.name];
        this.game = new SoccerGame(cfg, roster, 1, null, { isSim: () => false, simId: () => 'arena', teamName: (t) => this.names[t - 1] ?? '' });
        this.gameM = p.m; this.stats.match = p.m;
        return this.game;
    }

    /** one frame while someone can see the screen: run the match's smoothing at 60 Hz, draw at 30 */
    frame(dt: number): void {
        const game = this.sync(), now = performance.now();
        if (game) { const n = this.fixed.advance(dt); for (let i = 0; i < n; i++) game.step(NO_KEYS, now); }
        this.drawT += dt;
        if (this.drawT < 1 / 30) return;
        this.drawT = 0;
        this.paint();
    }

    private paint(): void {
        const g = this.g, st = arenaStore.getState(), p = st.pub;
        g.save();
        if (this.game && p) {
            drawSoccer(g, this.game.disp, { w: W, h: H, bg: '#0b0f14', labels: this.names, showLabels: true });
            this.scoreBug(g, p, this.game.disp.score);
            if (p.ph === 'res') this.result(g, p, arenaSecsLeft(st));
        } else if (p) this.card(g, p, arenaSecsLeft(st));
        else this.idle(g);
        g.restore();
        this.texture.needsUpdate = true;
        this.stats.draws++;
    }

    // ---------- the pieces ----------
    private text(s: string, x: number, y: number, size: number, col: string, align: CanvasTextAlign = 'center'): void {
        const g = this.g;
        g.font = `${size}px ${FONT}`; g.textAlign = align; g.textBaseline = 'middle'; g.fillStyle = col;
        g.fillText(s, x, y);
    }

    private pill(x: number, y: number, w: number, h: number, col: string): void {
        const g = this.g;
        g.fillStyle = col; g.beginPath(); g.roundRect(x, y, w, h, h / 2); g.fill();
    }

    private backdrop(): void {
        const g = this.g, gr = g.createLinearGradient(0, 0, 0, H);
        gr.addColorStop(0, '#1b1446'); gr.addColorStop(1, '#070812');
        g.fillStyle = gr; g.fillRect(0, 0, W, H);
        g.strokeStyle = 'rgba(255,210,74,0.35)'; g.lineWidth = 6; g.strokeRect(14, 14, W - 28, H - 28);
    }

    private idle(g: CanvasRenderingContext2D): void {
        this.backdrop();
        this.text('WOBBLE ARENA', W / 2, H / 2 - 30, 72, '#ffd24a');
        this.text('Warming up the next match…', W / 2, H / 2 + 40, 30, '#ffffff');
        void g;
    }

    /** betting is open: the next match's card */
    private card(g: CanvasRenderingContext2D, p: ArenaPub, secs: number): void {
        this.backdrop();
        this.text('NEXT MATCH · HARD CPU · FIRST TO 3', W / 2, 62, 34, '#9dffcf');
        for (const i of [0, 1] as const) {
            const cx = i === 0 ? W * 0.27 : W * 0.73, F = p.f[i];
            g.fillStyle = 'rgba(255,255,255,0.06)'; g.beginPath(); g.roundRect(cx - 200, 110, 400, 250, 26); g.fill();
            g.strokeStyle = NEUTRAL[i]; g.lineWidth = 5; g.stroke();
            // the fighter: a jelly blob in their own colour (sides come at kickoff)
            g.fillStyle = NEUTRAL[i]; g.beginPath(); g.arc(cx, 190, 44, 0, Math.PI * 2); g.fill();
            g.fillStyle = '#1d2350'; g.beginPath(); g.arc(cx - 14, 182, 6, 0, Math.PI * 2); g.arc(cx + 14, 182, 6, 0, Math.PI * 2); g.fill();
            this.text(F.nm, cx, 268, F.nm.length > 16 ? 32 : 38, '#ffffff');
            this.text(`${fmtC(p.pot[i])} riding`, cx, 312, 26, NEUTRAL[i]);
            this.text(`${p.n[i]} backer${p.n[i] === 1 ? '' : 's'}`, cx, 340, 20, 'rgba(255,255,255,0.7)');
        }
        this.text('VS', W / 2, 235, 64, '#ff4f8b');
        // the countdown, with a bar that runs out
        const k = Math.max(0, Math.min(1, secs / BET_SECS));
        this.pill(W / 2 - 300, 392, 600, 22, 'rgba(255,255,255,0.12)');
        this.pill(W / 2 - 300, 392, Math.max(22, 600 * k), 22, secs <= 5 ? '#ff4f8b' : '#3dffa0');
        this.text(secs > 0 ? `BETS CLOSE IN ${secs}` : 'BETS CLOSED · KICKOFF!', W / 2, 452, 44, '#ffffff');
        this.text(`Bet at the windows · winners get 2:1 (${RAKE_PCT}% rake on winnings) · sides are drawn at kickoff`, W / 2, 510, 21, 'rgba(255,255,255,0.75)');
    }

    /** the score bug: blue's fighter and score, red's, and what's on each */
    private scoreBug(g: CanvasRenderingContext2D, p: ArenaPub, score: [number, number]): void {
        if (p.blue === null) return;
        const y = 16, h = 50, cx = W / 2, bw = 330;
        this.pill(cx - bw - 6, y, bw, h, TEAM[1]);
        this.pill(cx + 6, y, bw, h, TEAM[2]);
        const blueF = fighterOnTeam(p.blue, 1), redF = fighterOnTeam(p.blue, 2);
        this.text(this.names[0], cx - bw + 14, y + h / 2 + 1, 24, '#ffffff', 'left');
        this.text(String(score[0]), cx - 34, y + h / 2 + 1, 38, '#ffffff');
        this.text(this.names[1], cx + bw - 14, y + h / 2 + 1, 24, '#ffffff', 'right');
        this.text(String(score[1]), cx + 34, y + h / 2 + 1, 38, '#ffffff');
        g.fillStyle = 'rgba(0,0,0,0.55)'; g.beginPath(); g.roundRect(cx - 250, y + h + 6, 500, 30, 15); g.fill();
        this.text(`${fmtC(p.pot[blueF])} on blue  ·  ${fmtC(p.pot[redF])} on red`, cx, y + h + 22, 19, '#ffffff');
    }

    /** the match is over: who won, or that it was called off */
    private result(g: CanvasRenderingContext2D, p: ArenaPub, secs: number): void {
        g.fillStyle = 'rgba(5,6,14,0.72)'; g.beginPath(); g.roundRect(W / 2 - 330, H / 2 - 95, 660, 190, 28); g.fill();
        g.strokeStyle = '#ffd24a'; g.lineWidth = 5; g.stroke();
        if (p.off || p.win === null) {
            this.text('CALLED OFF', W / 2, H / 2 - 30, 60, '#ffffff');
            this.text('Every bet comes back', W / 2, H / 2 + 28, 28, '#9dffcf');
        } else {
            const F = p.f[p.win], col = p.blue !== null && p.win === p.blue ? TEAM[1] : TEAM[2];
            this.text(`${F.nm} WINS`, W / 2, H / 2 - 34, F.nm.length > 14 ? 48 : 58, col);
            if (p.sc) this.text(`${p.sc[0]} – ${p.sc[1]}`, W / 2, H / 2 + 20, 40, '#ffffff');
        }
        this.text(`Next match's betting opens in ${secs}`, W / 2, H / 2 + 66, 22, 'rgba(255,255,255,0.8)');
    }

    dispose(): void {
        for (const f of this.offs) f();
        this.offs = [];
        this.mat.map = null; this.mat.color.set('#0b0e1a'); this.mat.needsUpdate = true;
        this.texture.dispose(); this.cv.width = this.cv.height = 0;
        this.game = null;
    }
}
