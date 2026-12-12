// A rare roll's moment, bigger the rarer it is (the timing is state/rngcut.ts). The screen dims; a luck orb charges in
// the middle, climbing through the tiers' colours with a rising note on each step and its tier's name under it; it bursts
// and the name lands, the odds count up to the real ones, and a silly line goes under it. Each tier has its own weather
// after the burst: sparks (Rare), shards (Epic), gold rays and confetti (Legendary), a nebula and petals (Mythic), an
// aurora under the stars (Celestial), light from above and feathers (Divine). Impossible goes black and quiet, the screen
// cracks, and everything floods with colour. From Mythic up the camera swings round you, already wearing it
// (town/rng/rngtown.ts), so the name sits low and the middle of the screen stays clear. A click, a tap or Esc skips it.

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
import { quipOf } from './quips';
import { AuraName, auraVars, fmtLuck } from './names';

type Phase = 'charge' | 'fizzle' | 'blackout' | 'crack' | 'reveal';
type Cut = NonNullable<RngUi['cut']>;

/** the fanfare when the name lands: notes (Hz) played one after another, and the wave */
const FANFARE: Partial<Record<Aura['tier'], { notes: number[]; type: OscillatorType; dur: number; gap: number }>> = {
    rare: { notes: [659, 988], type: 'triangle', dur: 0.22, gap: 0.09 },
    epic: { notes: [523, 659, 784, 1047], type: 'triangle', dur: 0.26, gap: 0.09 },
    legendary: { notes: [523, 659, 784, 1047, 1319], type: 'triangle', dur: 0.34, gap: 0.1 },
    mythic: { notes: [587, 740, 880, 1175, 1480, 1760], type: 'triangle', dur: 0.4, gap: 0.1 },
    celestial: { notes: [1047, 1319, 1568, 2093, 1568, 2093, 2637], type: 'sine', dur: 0.5, gap: 0.08 },
    divine: { notes: [262, 330, 392, 523, 659, 784], type: 'sine', dur: 1.8, gap: 0.12 },
    impossible: { notes: [131, 196, 262, 392, 523, 784, 1047, 1568], type: 'sawtooth', dur: 1.2, gap: 0.07 },
};

/** the player asked for less motion: no shaking, and fewer particles */
const still = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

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
    const cv = useRef<HTMLCanvasElement>(null), root = useRef<HTMLDivElement>(null), odds = useRef<HTMLSpanElement>(null);
    const q = useMemo(() => quipOf(cut.r, a.tier), [cut.r, a.tier]);
    const lines = useMemo(() => (plan.blackout ? cracks(window.innerWidth, window.innerHeight) : []), [plan.blackout]);
    const rank = tierRank(a.tier), imp = a.tier === 'impossible';
    const drop = cut.r.drop ? SHOP.get(cut.r.drop) : null;

    useEffect(() => {
        const el = root.current!, fx = new CutFx(cv.current!), S = sound;
        const cols = [a.col, a.col2], tierCol = TIERS[a.tier].col;
        let raf = 0, last = performance.now(), ph: Phase = 'charge', st = -1, gl = 0;
        const calm = still();
        const resize = () => fx.resize();
        window.addEventListener('resize', resize);
        const center = () => [fx.w / 2, fx.h * 0.42] as const;

        const onStep = (k: number) => {
            // a rising note each step, and a ring of sparks off the orb
            const [x, y] = center(), col = TIERS[plan.steps[k]!.tier].col;
            S.tone(330 * Math.pow(1.19, k), 0.14, 'triangle', 0.05);
            if (k > 0) fx.burst(x, y, 10 + k * 3, [col], 260 + k * 30);
        };
        const onPhase = (to: Phase) => {
            const [x, y] = center();
            if (to === 'fizzle') S.tone(520, 0.6, 'sine', 0.05, 130);
            else if (to === 'charge' && ph === 'fizzle') { S.tone(180, 0.45, 'sawtooth', 0.035, 900); fx.burst(x, y, 40, [tierCol, '#ffffff'], 420); }
            else if (to === 'blackout') { fx.clear(); S.tone(70, 0.5, 'sine', 0.06, 30); S.tone(55, 2.2, 'sawtooth', 0.025, 41, 0.5); }
            else if (to === 'crack') { for (let i = 0; i < 4; i++) S.noise(0.18, 0.07, 2600 + i * 500, 2, i * 0.3); }
            else if (to === 'reveal') {
                const n = [0, 0, 70, 110, 170, 230, 300, 340, 520][rank] ?? 120;
                const kinds: Kind[] = rank >= tierRank('legendary') ? ['spark', 'shard', 'spark'] : ['spark'];
                fx.burst(x, y, n, imp ? ['#ff4d6d', '#ffd60a', '#3ddc84', '#4dabf7', '#b77cff', ...cols] : [...cols, tierCol, '#ffffff'], 520 + rank * 70, kinds);
                S.noise(0.5 + rank * 0.05, 0.06 + rank * 0.006, 700, 0.7);
                const f = FANFARE[a.tier];
                if (f) f.notes.forEach((hz, i) => S.tone(hz, f.dur, f.type, a.tier === 'impossible' ? 0.03 : 0.05, null, 0.12 + i * f.gap));
            }
        };

        const loop = (now: number) => {
            const dt = Math.min(0.05, (now - last) / 1000);
            last = now;
            const t = Date.now() - cut.t0, [x, y] = center();
            const np: Phase = t >= plan.burst ? 'reveal'
                : plan.blackout && t >= plan.blackout[1] ? 'crack'
                    : plan.blackout && t >= plan.blackout[0] ? 'blackout'
                        : plan.fizzle && t >= plan.fizzle[0] && t < plan.fizzle[1] ? 'fizzle' : 'charge';
            if (np !== ph) { onPhase(np); ph = np; setPhase(np); }
            const k = ph === 'charge' || ph === 'fizzle' ? stepAt(plan, t) : st;
            if (k !== st) { st = k; setStep(k); if (k >= 0) onStep(k); }
            // the orb swells as it climbs
            const top = plan.steps[plan.steps.length - (imp ? 2 : 1)]!.t;
            el.style.setProperty('--k', Math.min(1, Math.max(0, t / Math.max(1, top))).toFixed(3));
            // a shake that builds while it charges (Legendary and up), a kick at the burst, a rumble while it cracks
            let shake = 0;
            if (ph === 'charge' && rank >= tierRank('legendary')) shake = Math.pow(Math.min(1, t / top), 2) * (rank - 3) * 1.4;
            if (ph === 'crack') shake = 7;
            if (ph === 'reveal') shake = Math.max(0, 1 - (t - plan.burst) / 450) * (2 + rank * 1.2);
            if (calm) shake = 0;
            el.style.translate = shake > 0.05 ? `${((Math.random() - 0.5) * shake).toFixed(1)}px ${((Math.random() - 0.5) * shake).toFixed(1)}px` : '';
            // particles
            if (ph === 'charge' || ph === 'fizzle') {
                const col = TIERS[plan.steps[Math.max(0, st)]!.tier].col;
                fx.every('mote', ph === 'fizzle' ? 6 : 26 + rank * 8, dt, () => fx.mote(x, y, 46 + 40 * Math.min(1, t / top), col));
                if (rank >= tierRank('mythic')) fx.every('streak', 18 + (rank - 5) * 16, dt, () => fx.streak(x, y, col));
            } else if (ph === 'blackout') {
                const g = Math.min(GLITCH.length - 1, Math.floor(((t - plan.blackout![0]) / (plan.blackout![1] - plan.blackout![0])) * GLITCH.length));
                if (g !== gl) { gl = g; setGlitch(g); S.noise(0.06, 0.03, 4000, 3); }
            } else if (ph === 'crack') {
                fx.every('sq', 30, dt, () => fx.square(['#ffffff', '#00ffd5', '#ff00e5']));
            } else {
                ambient(fx, a, calm ? dt * 0.3 : dt);
                // the odds count up to the real ones
                const u = Math.min(1, Math.max(0, (t - plan.burst - 150) / 900)), e = 1 - Math.pow(1 - u, 3);
                if (odds.current) odds.current.textContent = `1 in ${Math.max(1, Math.round(a.n * e)).toLocaleString('en-US')}`;
            }
            fx.step(dt);
            fx.draw();
            raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);
        return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', resize); };
    }, [sound, a, cut, plan, rank, imp]);

    const stepTier = step >= 0 ? plan.steps[step]!.tier : 'common';
    const orbCol = stepTier === 'impossible' ? '#ffffff' : TIERS[stepTier].col;
    const rings = Math.min(3, Math.max(1, rank - 1));
    const extra = !drop && q.extra;
    const style = { ...auraVars(a), '--dark': plan.dark, '--oc': orbCol, '--ms': `${plan.ms}ms` } as CSSProperties;
    return (
        <div ref={root} className={cx('rng-cut', `rng-cut--${a.tier}`, `is-${phase}`, plan.orbit && 'is-orbit')} style={style} aria-live="polite"
            onPointerDown={() => { if (Date.now() - cut.t0 > 400) onSkip(); }}>
            <div className="rng-cut__dim" />
            <div className="rng-cut__theme" aria-hidden="true" />
            <canvas ref={cv} className="rng-cut__fx" aria-hidden="true" />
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
