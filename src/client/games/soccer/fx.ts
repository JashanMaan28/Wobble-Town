// The old game's EFFECTS and the visual half of FLOW: particles (dust in the arena's colours, team sparks on kicks,
// gold sparkles on a full charge, confetti), the banner on screen, screen shake, the white flash, ball trails and the
// camera on the long field. Every client runs this for the match it shows: the sim from its own events, everyone
// else from the events the sim sends. No DOM; sounds go out through `snd`.

import Cosmetics from './cosmetics/registry';
import type { FxSpec } from './cosmetics/registry';
import { DIG_MAX, grounded, type Actor } from './physics';
import { GOLD, GROUND, TEAM, W, type Team } from './rules';
import type { SimEvent, SoccerState } from './sim';
import { rigOf, type Emit } from './premium';

export interface Particle {
    x: number; y: number; vx: number; vy: number;
    life: number; max: number; size: number; color: string;
    g: number; drag: number; confetti: boolean; rot: number; vr: number;
}

export interface Banner { text: string; sub: string; color: string; dur: number; t: number; small: boolean }

export interface FxState {
    tick: number;
    particles: Particle[];
    banner: Banner | null;
    shake: number;
    flash: number;
    camX: number;
    /** the last positions of each ball (drawn as its trail) */
    trails: { x: number; y: number }[][];
    /** when each ball last played its kick sound */
    kickAt: number[];
    prevFull: boolean[];
    prevDig: number[];
}

export const newFx = (): FxState => ({ tick: 0, particles: [], banner: null, shake: 0, flash: 0, camX: 0, trails: [], kickAt: [], prevFull: [], prevDig: [] });

export type SndKind = 'kick' | 'bounce' | 'bump' | 'jump' | 'charged' | 'beep' | 'beepHi' | 'whistle' | 'dig' | 'digFull' | 'goal' | 'fanfare' | 'tapBlue' | 'tapRed' | 'duelWin';

export interface FxOpts {
    /** play a sound (left out: silent, as the TV is) */
    snd?: (k: SndKind, v?: number) => void;
    /** "Blue Team", "Player 1", "CPU", a name: for GOAL! and the duel */
    teamName?: (t: Team) => string;
}

interface EmitOpts { color?: string | readonly string[] | null; speed?: number; life?: number; size?: number; gravity?: number; drag?: number; spread?: number; angle?: number; confetti?: boolean }

export function emit(fx: FxState, x: number, y: number, n: number, o: EmitOpts = {}): void {
    for (let i = 0; i < n; i++) {
        if (fx.particles.length > 600) fx.particles.shift();
        const a = (o.angle ?? -Math.PI / 2) + (Math.random() - 0.5) * (o.spread ?? Math.PI * 2);
        const sp = (o.speed ?? 3) * (0.4 + Math.random() * 0.8);
        const life = (o.life ?? 30) * (0.6 + Math.random() * 0.6);
        const color = Array.isArray(o.color) ? o.color[(Math.random() * o.color.length) | 0] : (o.color as string | undefined) || '#fff';
        fx.particles.push({
            x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life, max: life, size: (o.size ?? 3) * (0.6 + Math.random() * 0.8),
            color, g: o.gravity ?? 0.15, drag: o.drag ?? 0.97, confetti: !!o.confetti, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4,
        });
    }
}

/** emit() bound to one match's effects, for a premium skin's rig */
const emitTo = (fx: FxState): Emit => (x, y, n, o) => emit(fx, x, y, n, o);

function updateParticles(fx: FxState): void {
    let w = 0;
    const P = fx.particles;
    for (let i = 0; i < P.length; i++) {
        const p = P[i];
        p.vy += p.g; p.vx *= p.drag; p.vy *= p.drag; p.x += p.vx; p.y += p.vy; p.rot += p.vr; p.life--;
        if (p.life > 0) P[w++] = p;
    }
    P.length = w;
}

export function groundDustColor(s: SoccerState): string[] {
    const a = Cosmetics.get('arena', s.cfg.arena);
    if (a.ground === 'sand') return ['#f7e3b5', '#e9cf94'];
    if (a.ground === 'neon') return ['#ff2bd6', '#00f0ff'];
    return ['#b8e994', '#78e08f', '#dfe6e9'];
}

// ball trail particles: a preset name or an emitter object from the ball's definition
const BALL_FX: Record<string, FxSpec> = {
    fire: { color: ['#ffb703', '#fb5607', '#ffd166'], speed: 0.8, life: 20, size: 5, gravity: -0.05, every: 1, minSpeed: 3 },
    sparkle: { color: null, speed: 0.6, life: 18, size: 2.5, gravity: 0, drag: 0.9, every: 3, minSpeed: 4 },
    smoke: { color: ['rgba(200,200,200,0.6)', 'rgba(120,120,120,0.5)'], speed: 0.4, life: 26, size: 4, gravity: -0.03, drag: 0.95, every: 3, minSpeed: 4 },
};
const ballFxCache = new Map<string, { every: number; minSpeed: number; opts: EmitOpts } | null>();
function ballFx(id: string): { every: number; minSpeed: number; opts: EmitOpts } | null {
    if (ballFxCache.has(id)) return ballFxCache.get(id)!;
    const def = Cosmetics.get('ball', id);
    let out: { every: number; minSpeed: number; opts: EmitOpts } | null = null;
    if (def.fx) {
        const { every = 3, minSpeed = 4, ...opts } = typeof def.fx === 'string' ? BALL_FX[def.fx] ?? {} : def.fx;
        if (!opts.color) opts.color = ['#ffffff', `rgb(${def.trail || '255,255,255'})`];
        out = { every: Math.max(1, Math.round(every)), minSpeed, opts: opts as EmitOpts };
    }
    ballFxCache.set(id, out);
    return out;
}

/** the long field's camera: centred on the ball (the average of the balls in Multi-Ball) */
export function updateCamera(s: SoccerState, snap: boolean): void {
    const fx = s.fx, FW = s.fieldW;
    if (FW <= W) { fx.camX = 0; return; }
    let bx = 0;
    for (const b of s.balls) bx += b.x;
    bx /= s.balls.length || 1;
    const tx = Math.max(0, Math.min(FW - W, bx - W / 2));
    fx.camX = snap ? tx : fx.camX + (tx - fx.camX) * 0.15;
    fx.camX = Math.max(tx - 160, Math.min(tx + 160, fx.camX));   // never let the ball drift far from the centre
}

const name = (o: FxOpts, t: Team) => o.teamName?.(t) ?? (t === 1 ? 'Blue Team' : 'Red Team');

/** show one thing that happened */
export function applyEvent(s: SoccerState, e: SimEvent, o: FxOpts = {}): void {
    const fx = s.fx, snd = o.snd ?? (() => {});
    const P = (i: number): Actor | undefined => s.players[i], B = (i: number): Actor | undefined => s.balls[i];
    switch (e.k) {
        case 'kick': {
            const p = P(e.p), b = B(e.b); if (!p || !b) return;
            if (fx.tick - (fx.kickAt[e.b] ?? -99) > 4) { snd('kick', e.v); fx.kickAt[e.b] = fx.tick; }
            const k = p.radius / (p.radius + b.radius), cx = p.x + (b.x - p.x) * k, cy = p.y + (b.y - p.y) * k;
            emit(fx, cx, cy, Math.min(14, Math.round(e.v)), { color: [TEAM[p.playerNum], '#ffffff'], speed: 2 + e.v * 0.35, life: 18, size: 2.5, gravity: 0.08, drag: 0.93 });
            if (e.v > 12) fx.shake = Math.max(fx.shake, Math.min(8, e.v * 0.4));
            break;
        }
        case 'bounce': snd('bounce', e.v); break;
        case 'land': {
            const p = P(e.p); if (!p) return;
            emit(fx, p.x, GROUND, Math.min(14, e.v | 0), { color: groundDustColor(s), speed: 2.5, spread: Math.PI * 0.9, life: 22, size: 3, gravity: 0.12 });
            rigOf(p)?.splash?.('land', p, e.v, emitTo(fx));
            break;
        }
        case 'jump': {
            const p = P(e.p); if (!p) return;
            snd('jump', e.c);
            rigOf(p)?.splash?.('jump', p, e.c, emitTo(fx));
            emit(fx, p.x, GROUND, 6 + Math.round(e.c * 16), { color: groundDustColor(s), speed: 2 + e.c * 3, spread: Math.PI * 0.8, life: 24, size: 3.5, gravity: 0.1 });
            if (e.c > 0.95) {
                emit(fx, p.x, GROUND - 10, 24, { color: [GOLD, '#ffeaa7', '#fff'], speed: 5, life: 26, size: 3, gravity: 0.05, drag: 0.92 });
                fx.shake = Math.max(fx.shake, 4);
            }
            break;
        }
        case 'bump': snd('bump'); fx.shake = Math.max(fx.shake, 3); break;
        case 'dig': {
            const b = B(e.b); if (!b) return;
            snd('dig', e.r);
            emit(fx, b.x, GROUND, 14 + Math.round(e.r * 16), { color: groundDustColor(s), speed: 3.5 + e.r * 3, angle: -Math.PI / 2, spread: Math.PI * 0.7, life: 26, size: 3.5, gravity: 0.18 });
            if (e.r > 0.95) fx.shake = Math.max(fx.shake, 4);
            break;
        }
        case 'digMiss': { const p = P(e.p); if (p) emit(fx, p.x, GROUND, 5, { color: groundDustColor(s), speed: 1.5, angle: -Math.PI / 2, spread: Math.PI * 0.6, life: 16, size: 2.5 }); break; }
        case 'beep': snd(e.hi ? 'beepHi' : 'beep'); break;
        case 'whistle': snd('whistle'); break;
        case 'banner': fx.banner = { text: e.text, sub: e.sub, color: e.color, dur: e.dur, t: 0, small: e.small }; break;
        case 'goal': {
            fx.flash = 0.45; fx.shake = 10;
            snd('goal');
            const pal = Cosmetics.get('ball', s.cfg.ball).goal ?? [TEAM[e.side], '#ffffff', GOLD];
            emit(fx, e.x, e.y, 70, { color: pal, speed: 8, life: 70, size: 5, gravity: 0.18, drag: 0.96, confetti: true });
            fx.banner = { text: 'GOAL!', sub: `${name(o, e.side)} scores` + (e.streak >= 2 ? ` · ${e.streak} in a row` : ''), color: TEAM[e.side], dur: 115, t: 0, small: false };
            break;
        }
        case 'duel': {
            const b = B(e.b);
            fx.banner = null; fx.shake = 6;
            snd('whistle');
            if (b) emit(fx, b.x, b.y, 24, { color: [GOLD, '#ffffff'], speed: 5, life: 26, size: 3, gravity: 0.05, drag: 0.92 });
            break;
        }
        case 'tap': {
            snd(e.team === 1 ? 'tapBlue' : 'tapRed');
            const d = s.duel, p = d ? P(d.pair[e.team - 1]) : undefined;
            if (p) emit(fx, p.x, p.y - p.radius, 2, { color: TEAM[e.team], speed: 2.5, life: 14, size: 2.5, gravity: 0.05 });
            break;
        }
        case 'duelEnd': {
            const p = P(e.p);
            fx.shake = 8;
            snd('duelWin');
            if (p) emit(fx, p.x, p.y - p.radius, 30, { color: [TEAM[e.w], '#ffffff', GOLD], speed: 6, life: 40, size: 4, gravity: 0.12, confetti: true });
            fx.banner = { text: 'POSSESSION', sub: `${name(o, e.w)} wins the duel`, color: TEAM[e.w], dur: 80, t: 0, small: true };
            break;
        }
        case 'over':
            snd('fanfare');
            for (let i = 0; i < 4; i++) emit(fx, fx.camX + 150 + i * 240, 60, 40, { color: [TEAM[e.w], '#ffffff', GOLD], speed: 6, angle: Math.PI / 2, spread: Math.PI, life: 140, size: 6, gravity: 0.08, drag: 0.985, confetti: true });
            break;
    }
}

/** one 60 Hz step of the visuals for the match on screen (after the sim stepped, or after a snapshot was drawn in) */
export function stepFx(s: SoccerState, o: FxOpts = {}): void {
    const fx = s.fx, snd = o.snd ?? (() => {});
    fx.tick++;
    updateParticles(fx);
    updateCamera(s, s.phase === 'countdown');
    if (fx.shake > 0) { fx.shake *= 0.88; if (fx.shake < 0.3) fx.shake = 0; }
    if (fx.flash > 0) { fx.flash -= 0.03; if (fx.flash < 0) fx.flash = 0; }
    if (fx.banner && ++fx.banner.t >= fx.banner.dur) fx.banner = null;
    const live = s.phase === 'playing' || s.phase === 'goal';
    // the ball's trail and its own particles
    const bfx = ballFx(s.cfg.ball);
    s.balls.forEach((b, i) => {
        const tr = fx.trails[i] ?? (fx.trails[i] = []);
        if (!live) return;
        tr.push({ x: b.x, y: b.y });
        if (tr.length > 9) tr.shift();
        if (bfx && fx.tick % bfx.every === 0 && Math.hypot(b.vx, b.vy) > bfx.minSpeed) emit(fx, b.x, b.y, 1, bfx.opts);
    });
    if (s.phase === 'countdown') for (const tr of fx.trails) tr.length = 0;
    // charging: the full-charge ping and dust under the feet; digging: dust and the full ping
    s.players.forEach((p, i) => {
        const full = p.chargeAmount === p.maxCharge;
        if (full && !fx.prevFull[i] && !p.isBot) snd('charged');
        fx.prevFull[i] = full;
        if (live && p.isCharging && p.chargeAmount > 5 && fx.tick % 6 === 0) {
            emit(fx, p.x + (Math.random() - 0.5) * 40, GROUND - 2, 1, { color: full ? GOLD : 'rgba(255,255,255,0.8)', speed: 1.2, angle: -Math.PI / 2, spread: 0.6, life: 25, size: 2.5, gravity: -0.02 });
        }
        const dc = p.digCharging ? p.digCharge : 0, grew = dc > (fx.prevDig[i] ?? 0);
        if (grew && dc === DIG_MAX && !p.isBot) snd('digFull');
        if (grew && grounded(p) && fx.tick % 5 === 0) emit(fx, p.x + (Math.random() - 0.5) * 30, GROUND - 1, 1, { color: groundDustColor(s), speed: 1.4, angle: -Math.PI / 2, spread: 1, life: 18, size: 2.2, gravity: 0.1 });
        fx.prevDig[i] = dc;
    });
}
