// A rare roll's moment, bigger the rarer it is (the timing is state/rngcut.ts), each tier adding to the last. The
// screen dims; a luck orb charges in the middle, warp streaks rushing at it, climbing through the tiers' colours with a
// rising note on each step and its tier's name under it. It draws in on itself, bursts in shockwaves and a flare of
// speed lines, and the name lands low on the screen while the camera moves in on you wearing it (town/rng/rngtown.ts):
// a push in for Rare, a sweep for Epic, a low hero angle for Legendary, all the way round from Mythic. On top of that:
//   Epic        film bars close in, lightning arcs into the orb, two shockwaves
//   Legendary   god rays behind the orb, the screen's edge flaring on every step, confetti cannons, the tier stamped down
//   Mythic      the world drains of colour while it charges and floods back at the burst; a long silent draw-in
//   Celestial+  the orb becomes a scene of the aura's own (scenes.ts)
//   Impossible  black and quiet, its scene out of the dark, the screen cracks, everything floods with colour
// Each tier has its own weather after the burst: sparks (Rare), shards (Epic), gold rays and confetti (Legendary), a
// nebula and petals (Mythic), an aurora under the stars (Celestial), light from above and feathers (Divine). A click, a
// tap or Esc skips it.

import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useStore } from 'zustand';
import { AURA, TIERS, tierRank, type Aura } from '../../../shared/rng/auras';
import { SHOP } from '../../../shared/shop';
import { useApp } from '../app';
import type { Sound } from '../../engine/sound';
import { cx } from '../kit/cx';
import { hudStore } from '../../state/hud';
import { rngStore, skipCut, type RngUi } from '../../state/rng';
import { cutPlan, stepAt, type CutPlan } from '../../state/rngcut';
import { CutFx, type Kind } from './cutfx';
import { SceneLayer, sceneFor } from './scenes';
import { quipOf } from './quips';
import { AuraName, auraVars, fmtLuck } from './names';
import { cutSfx } from './sfx';

type Phase = 'charge' | 'fizzle' | 'blackout' | 'scene' | 'crack' | 'reveal';
type Cut = NonNullable<RngUi['cut']>;

/** the player asked for less motion: no shaking, and fewer particles */
const still = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

const rnd = (lo: number, hi: number) => lo + Math.random() * (hi - lo);

/** what the screen says while it's black (Impossible) */
const GLITCH = ['…', 'hm.', 'something is wrong', 'the odds don\'t go this low', 'LUCK OVERFLOW', 'please stand by'];

/** the moment on screen now, if there is one */
export function RngCut() {
    const app = useApp();
    const touch = useStore(hudStore, (s) => s.touch);
    const cut = useStore(rngStore, (s) => s.cut);
    const a = cut ? AURA.get(cut.r.a) : undefined;
    const plan = a ? cutPlan(a.tier) : null;
    if (!cut || !a || !plan) return null;
    return <RollMoment key={cut.t0} cut={cut} a={a} plan={plan} sound={app.engine.sound} touch={touch} onSkip={skipCut} />;
}

/** the screen shattering from the middle (Impossible): jagged cracks out to the edges with a few side branches, and
 * rings of short cracks between them, like glass that's been hit. In screen pixels. */
function cracks(w: number, h: number): string[] {
    const cx = w / 2, cy = h * 0.42, R = Math.hypot(w, h) * 0.6, N = 10, out: string[] = [];
    const spokes: [number, number][][] = [];
    const f = (x: number, y: number) => `${x.toFixed(0)} ${y.toFixed(0)}`;
    for (let i = 0; i < N; i++) {
        let a = (i / N) * Math.PI * 2 + (Math.random() - 0.5) * 0.35, r = 0;
        const pts: [number, number][] = [[cx, cy]];
        while (r < R) {
            r += R * (0.05 + Math.random() * 0.08);
            a += (Math.random() - 0.5) * 0.28;
            pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
        }
        spokes.push(pts);
        out.push('M' + pts.map(([x, y]) => f(x, y)).join(' L'));
        // a branch or two off the side
        for (let b = 0; b < 2; b++) {
            const at = pts[2 + Math.floor(Math.random() * (pts.length - 3))]!, ba = a + (Math.random() < 0.5 ? 1 : -1) * (0.5 + Math.random() * 0.5), bl = R * (0.08 + Math.random() * 0.12);
            out.push(`M${f(at[0], at[1])} L${f(at[0] + Math.cos(ba) * bl * 0.5 + (Math.random() - 0.5) * 8, at[1] + Math.sin(ba) * bl * 0.5)} L${f(at[0] + Math.cos(ba) * bl, at[1] + Math.sin(ba) * bl)}`);
        }
    }
    // rings: join neighbouring cracks near the middle
    for (const ring of [2, 4]) {
        for (let i = 0; i < N; i++) {
            if (Math.random() < 0.25) continue;
            const p = spokes[i]![Math.min(ring, spokes[i]!.length - 1)]!, q = spokes[(i + 1) % N]![Math.min(ring + (Math.random() < 0.5 ? 0 : 1), spokes[(i + 1) % N]!.length - 1)]!;
            out.push(`M${f(p[0], p[1])} L${f((p[0] + q[0]) / 2 + (Math.random() - 0.5) * 14, (p[1] + q[1]) / 2 + (Math.random() - 0.5) * 14)} L${f(q[0], q[1])}`);
        }
    }
    return out;
}

export function RollMoment({ cut, a, plan, sound, touch, onSkip }: {
    cut: Cut; a: Aura; plan: CutPlan; sound: Sound; touch: boolean; onSkip: () => void;
}) {
    const [phase, setPhase] = useState<Phase>('charge');
    const [step, setStep] = useState(-1);
    const [glitch, setGlitch] = useState(0);
    const cv = useRef<HTMLCanvasElement>(null), sc = useRef<HTMLCanvasElement>(null), root = useRef<HTMLDivElement>(null), odds = useRef<HTMLSpanElement>(null);
    const q = useMemo(() => quipOf(cut.r, a.tier), [cut.r, a.tier]);
    const lines = useMemo(() => (plan.blackout ? cracks(window.innerWidth, window.innerHeight) : []), [plan.blackout]);
    const rank = tierRank(a.tier), imp = a.tier === 'impossible';
    /** this tier is `t` or rarer */
    const up = (t: Parameters<typeof tierRank>[0]) => rank >= tierRank(t);
    const drop = cut.r.drop ? SHOP.get(cut.r.drop) : null;

    useEffect(() => {
        const el = root.current!, fx = new CutFx(cv.current!), S = cutSfx(sound, a, plan);
        const layer = new SceneLayer(sc.current!), scene = plan.scene ? sceneFor(a, fx) : null;
        const cols = [a.col, a.col2], tierCol = TIERS[a.tier].col, ups = (t: Parameters<typeof tierRank>[0]) => rank >= tierRank(t);
        let raf = 0, last = performance.now(), ph: Phase = 'charge', st = -1, gl = 0;
        const calm = still();
        /** things to do a moment later (ms from the start) */
        const later: [number, () => void][] = [];
        const resize = () => { fx.resize(); layer.resize(); };
        window.addEventListener('resize', resize);
        const center = () => [fx.w / 2, fx.h * 0.42] as const;

        const onStep = (k: number) => {
            // a rising note each step, and a ring of sparks off the orb
            const [x, y] = center(), col = TIERS[plan.steps[k]!.tier].col;
            S.step(k);
            if (k > 0) fx.burst(x, y, 10 + k * 3, [col], 260 + k * 30);
            // from Epic each step sends a ripple out of the orb
            if (k > 0 && ups('epic')) fx.ring(x, y, 90 + k * 22, col, 3, 0, 0.5);
        };
        const onPhase = (to: Phase) => {
            const [x, y] = center();
            S.phase(to, ph);
            if (to === 'charge' && ph === 'fizzle') fx.burst(x, y, 40, [tierCol, '#ffffff'], 420);
            else if (to === 'blackout') fx.clear();
            else if (to === 'scene' && ph !== 'blackout') { fx.burst(x, y, 50, [tierCol, '#ffffff', ...cols], 480); fx.ring(x, y, 260, '#ffffff', 5, 0, 0.6); }
            if (ph === 'scene') layer.clear();
            if (to === 'reveal') {
                const n = [0, 0, 70, 110, 170, 230, 300, 340, 520][rank] ?? 120, D = Math.hypot(fx.w, fx.h) * 0.62;
                const kinds: Kind[] = ups('legendary') ? ['spark', 'shard', 'spark'] : ['spark'];
                const burstCols = imp ? ['#ff4d6d', '#ffd60a', '#3ddc84', '#4dabf7', '#b77cff', ...cols] : [...cols, tierCol, '#ffffff'];
                fx.burst(x, y, n, burstCols, 520 + rank * 70, kinds);
                // a flare of speed lines, and shockwaves: one for Rare, another each tier up to four
                fx.burst(x, y, calm ? 10 : 22 + rank * 9, ['#ffffff', tierCol], 2400, ['streak']);
                const waves = Math.min(4, rank - 1);
                for (let i = 0; i < waves; i++) fx.ring(x, y, D * (0.55 + i * 0.18), i % 2 ? tierCol : '#ffffff', 10 - i * 1.5, i * 0.13, 0.9 + i * 0.15);
                // Legendary up: confetti cannons from the bottom corners, twice
                if (ups('legendary') && !calm) {
                    const fire = () => { fx.cannon(0, fx.h, 1, 40 + rank * 6, burstCols); fx.cannon(fx.w, fx.h, -1, 40 + rank * 6, burstCols); };
                    fire();
                    later.push([plan.burst + 650, fire]);
                }
            }
        };

        const loop = (now: number) => {
            const dt = Math.min(0.05, (now - last) / 1000);
            last = now;
            const t = Date.now() - cut.t0, [x, y] = center();
            const np: Phase = t >= plan.burst ? 'reveal'
                : plan.crack !== null && t >= plan.crack ? 'crack'
                    : plan.scene && t >= plan.scene[0] ? 'scene'
                        : plan.blackout && t >= plan.blackout[0] ? 'blackout'
                            : plan.fizzle && t >= plan.fizzle[0] && t < plan.fizzle[1] ? 'fizzle' : 'charge';
            if (np !== ph) { onPhase(np); ph = np; setPhase(np); }
            const k = ph === 'charge' || ph === 'fizzle' ? stepAt(plan, t) : st;
            if (k !== st) { st = k; setStep(k); if (k >= 0) onStep(k); }
            S.frame(t);
            // the orb swells as it climbs
            const top = plan.steps[plan.steps.length - (imp ? 2 : 1)]!.t;
            el.style.setProperty('--k', Math.min(1, Math.max(0, t / Math.max(1, top))).toFixed(3));
            // it draws in before the burst
            const inh = ph === 'charge' ? Math.min(1, Math.max(0, (t - plan.inhale) / Math.max(1, plan.burst - plan.inhale))) : 0;
            el.style.setProperty('--in', inh.toFixed(3));
            const su = plan.scene ? Math.min(1, Math.max(0, (t - plan.scene[0]) / (plan.scene[1] - plan.scene[0]))) : 0;
            el.style.setProperty('--su', su.toFixed(3));
            while (later.length && t >= later[0]![0]) later.shift()![1]();
            // a shake that builds while it charges (Legendary and up), a kick at the burst, a rumble while it cracks
            let shake = 0;
            if (ph === 'charge' && rank >= tierRank('legendary')) shake = Math.pow(Math.min(1, t / top), 2) * (rank - 3) * 1.4 * (1 - inh);
            if (ph === 'scene') shake = Math.pow(su, 3) * 5;
            if (ph === 'crack') shake = 7;
            if (ph === 'reveal') shake = Math.max(0, 1 - (t - plan.burst) / 450) * (2 + rank * 1.2);
            if (calm) shake = 0;
            el.style.translate = shake > 0.05 ? `${((Math.random() - 0.5) * shake).toFixed(1)}px ${((Math.random() - 0.5) * shake).toFixed(1)}px` : '';
            // particles
            if (ph === 'charge' || ph === 'fizzle') {
                const col = TIERS[plan.steps[Math.max(0, st)]!.tier].col, orbR = 29 + 39 * Math.min(1, t / top);
                // motes spiralling in (a flood of them while it draws in), streaks rushing at it from every edge
                fx.every('mote', ph === 'fizzle' ? 6 : (26 + rank * 8) * (1 + inh * 3), dt, () => fx.mote(x, y, 46 + 40 * Math.min(1, t / top), col));
                if (ph === 'charge') fx.every('streak', calm ? 2 : 4 + (rank - 2) * 6 + inh * 30, dt, () => fx.streak(x, y, col));
                // Epic up: lightning arcing into the orb
                if (ph === 'charge' && ups('epic') && !calm) fx.every('arc', 2 + (rank - 3) * 2.4, dt, () => {
                    const ang = Math.random() * Math.PI * 2, d0 = orbR + rnd(150, 300), d1 = orbR * 0.8;
                    fx.arc(x + Math.cos(ang) * d0, y + Math.sin(ang) * d0, x + Math.cos(ang + rnd(-0.3, 0.3)) * d1, y + Math.sin(ang + rnd(-0.3, 0.3)) * d1, col, 2 + rank * 0.25);
                });
            } else if (ph === 'blackout') {
                const g = Math.min(GLITCH.length - 1, Math.floor(((t - plan.blackout![0]) / (plan.blackout![1] - plan.blackout![0])) * GLITCH.length));
                if (g !== gl) { gl = g; setGlitch(g); S.glitch(); }
            } else if (ph === 'scene' && scene && plan.scene) {
                layer.clear();
                scene({ g: layer.g, w: layer.w, h: layer.h, x, y, R: Math.min(layer.w, layer.h) * 0.3, u: su, s: (t - plan.scene[0]) / 1000, dt: calm ? dt * 0.5 : dt });
            } else if (ph === 'crack') {
                fx.every('sq', 30, dt, () => fx.square(['#ffffff', '#00ffd5', '#ff00e5']));
            } else {
                ambient(fx, a, calm ? dt * 0.3 : dt);
                // the odds count up to the real ones
                const u = Math.min(1, Math.max(0, (t - plan.burst - 300) / 1300)), e = 1 - Math.pow(1 - u, 3);
                if (odds.current) odds.current.textContent = `1 in ${Math.max(1, Math.round(a.n * e)).toLocaleString('en-US')}`;
            }
            fx.step(dt);
            fx.draw();
            raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);
        return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', resize); S.stop(); };
    }, [sound, a, cut, plan, rank, imp]);

    const stepTier = step >= 0 ? plan.steps[step]!.tier : 'common';
    const orbCol = stepTier === 'impossible' ? '#ffffff' : TIERS[stepTier].col;
    const rings = Math.min(3, Math.max(1, rank - 1));
    const extra = !drop && q.extra;
    const style = { ...auraVars(a), '--dark': plan.dark, '--oc': orbCol, '--ms': `${plan.ms}ms` } as CSSProperties;
    return (
        <div ref={root} className={cx('rng-cut', `rng-cut--${a.tier}`, `is-${phase}`, plan.orbit && 'is-orbit', up('epic') && 'has-bars', up('legendary') && 'has-rays',
            up('mythic') && 'has-grey', plan.scene && `scene-${a.id}`)} style={style} aria-live="polite"
            onPointerDown={() => { if (Date.now() - cut.t0 > 400) onSkip(); }}>
            <div className="rng-cut__dim" />
            <div className="rng-cut__theme" aria-hidden="true" />
            <canvas ref={sc} className="rng-cut__scene" aria-hidden="true" />
            <canvas ref={cv} className="rng-cut__fx" aria-hidden="true" />
            {up('epic') && <div className="rng-cut__bars" aria-hidden="true" />}
            {up('legendary') && step > 0 && (phase === 'charge' || phase === 'fizzle') && <span key={'e' + step} className="rng-cut__edge" aria-hidden="true" />}
            {(phase === 'charge' || phase === 'fizzle' || phase === 'blackout') && (
                <div className={cx('rng-orb', phase === 'blackout' && 'is-implode')} aria-hidden="true">
                    {Array.from({ length: rings }, (_, i) => <i key={i} className={`rng-orb__ring rng-orb__ring--${i + 1}`} />)}
                    <b className="rng-orb__core" />
                    <span key={step} className="rng-orb__pulse" />
                    {phase !== 'blackout' && <span key={'l' + step} className="rng-orb__label">{step >= 0 ? TIERS[stepTier].name : ''}</span>}
                </div>
            )}
            {phase === 'blackout' && <div key={glitch} className="rng-cut__glitch">{GLITCH[glitch]}</div>}
            {lines.length > 0 && (phase === 'crack' || phase === 'reveal') && (
                <svg className="rng-cut__cracks" viewBox={`0 0 ${window.innerWidth} ${window.innerHeight}`} preserveAspectRatio="none" aria-hidden="true">
                    {lines.map((d, i) => <path key={i} d={d} pathLength={1} style={{ animationDelay: `${(i % 30) * 35}ms` }} />)}
                </svg>
            )}
            {phase === 'reveal' && <div className="rng-cut__flash" aria-hidden="true" />}
            {phase === 'reveal' && (
                <div className="rng-cut__card">
                    <span className="rng-cut__shine" aria-hidden="true" />
                    <div className="rng-cut__tier">{imp ? 'IMPOSSIBLE' : TIERS[a.tier].name}{cut.r.first && <span className="rng-cut__new">NEW</span>}</div>
                    <AuraName a={a} big />
                    <div className="rng-cut__odds"><span ref={odds}>1 in 1</span></div>
                    <div className="rng-cut__quip">{q.line}</div>
                    {extra && <div className="rng-cut__extra">{extra}</div>}
                    <div className="rng-cut__luck">Luck {fmtLuck(cut.r.luck)}{cut.r.bonus && ' · bonus roll'}{cut.r.star && ' · Starburst'}</div>
                    {drop && <div className="rng-cut__drop">…and you found <b>{drop.name}</b>!</div>}
                </div>
            )}
            <div className="rng-cut__skip">{touch ? 'Tap' : 'Click'} to skip</div>
        </div>
    );
}

/** each tier's weather after the burst */
function ambient(fx: CutFx, a: Aura, dt: number): void {
    const cols = [a.col, a.col2];
    switch (a.tier) {
        case 'rare': fx.every('amb', 16, dt, () => fx.rise(cols)); break;
        case 'epic': fx.every('amb', 22, dt, () => fx.rise(cols, Math.random() < 0.5 ? 'shard' : 'spark')); break;
        case 'legendary':
            fx.every('amb', 70, dt, () => fx.fall('confetti', ['#ffd60a', '#ffc233', '#fff3b0', ...cols]));
            fx.every('amb2', 14, dt, () => fx.rise(['#ffd60a', '#fff3b0']));
            break;
        case 'mythic':
            fx.every('amb', 34, dt, () => fx.fall('petal', ['#ff8fc7', '#ffc2e0', ...cols]));
            fx.every('amb2', 26, dt, () => fx.rise(cols));
            break;
        case 'celestial':
            fx.every('amb', 40, dt, () => fx.twinkle(['#ffffff', '#bdf4ff', ...cols]));
            fx.every('amb2', 1.6, dt, () => fx.streak(fx.w * (0.2 + Math.random() * 0.6), fx.h * 1.6, '#ffffff'));
            break;
        case 'divine':
            fx.every('amb', 16, dt, () => fx.fall('feather', ['#ffffff', '#fff8e1', '#fff3b0']));
            fx.every('amb2', 34, dt, () => fx.rise(['#fff3b0', '#ffffff', ...cols]));
            break;
        case 'impossible':
            fx.every('amb', 40, dt, () => fx.square(['#ff4d6d', '#ffd60a', '#3ddc84', '#4dabf7', '#b77cff', ...cols]));
            fx.every('amb2', 50, dt, () => fx.rise(cols));
            fx.every('amb3', 0.9, dt, () => fx.burst(fx.w * (0.15 + Math.random() * 0.7), fx.h * (0.15 + Math.random() * 0.5), 50, cols, 420));
            break;
        default: break;
    }
}
