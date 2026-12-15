// A Plinko cabinet's screen: pick a risk (Chill, Spicy, Wild), set a bet (down to CR 0.01) and drop balls, as many
// as you like at once. Each ball bounces down twelve rows of pegs into a bin that pays a multiple of its bet. The bet
// comes off when the ball drops (the server picks its path and pays it) and the win shows when it lands.

import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { useApp } from '../app';
import { Button } from '../kit/Button';
import { Icon } from '../../icons/Icon';
import { Seg } from '../kit/Choice';
import { closeCasino } from '../../state/casino';
import { addWin, fmtC, plinkoDrop, creditStore } from '../../state/credits';
import { toast } from '../../state/hud';
import { PLINKO_BATCH } from '../../../shared/casino/bank';
import { BINS, PLINKO_MAX, RISKS, RISK_NAMES, ROWS, type Drop, type Risk } from '../../../shared/casino/plinko';
import { BetBox, Money, Wallet } from '../../games/casinokit/ui';
import { casinoSound } from '../../games/casinokit/sound';

const W = 560, H = 500, TOP = 46, GAP = W / (ROWS + 3), DY = (H - TOP - 70) / ROWS, BIN_Y = TOP + ROWS * DY + 18;
const MAX_BALLS = 40;

interface Ball { d: Drop; bet: number; t: number; paid: boolean; hue: number }

/** a bin's colour (the Afterglow palette): watermelon pays big, periwinkle pays well, mint pays it back, dim pays less */
const binCol = (m: number): string => (m >= 10 ? '#ff6485' : m >= 2 ? '#978aff' : m >= 1 ? '#75f6c3' : '#323a6c');

/** where a ball is, `t` rows in (it hits peg row r at t = r, and the bins at t = ROWS + 1) */
function ballAt(path: number[], t: number): [number, number] {
    const cx = W / 2;
    if (t <= 0) return [cx, TOP - 30 + 30 * Math.max(0, t + 1)];
    const i = Math.min(ROWS, Math.floor(t)), f = t - i;
    let off = 0;
    for (let j = 0; j < i; j++) off += path[j]! ? 0.5 : -0.5;
    if (i >= ROWS) return [cx + off * GAP, TOP + (ROWS - 1) * DY + Math.min(1, f) * (BIN_Y - (TOP + (ROWS - 1) * DY)) - 6];
    const nx = path[i]! ? 0.5 : -0.5;
    // from on top of peg row i to on top of row i + 1, a little hop in between
    const y0 = TOP + i * DY - 9, y1 = TOP + (i + 1) * DY - 9;
    return [cx + (off + nx * f) * GAP, y0 + (y1 - y0) * f * f - Math.sin(f * Math.PI) * DY * 0.35];
}

export function Plinko({ i }: { i: number }) {
    void i;
    const app = useApp(), S = app.engine.sound;
    const cents = useStore(creditStore, (s) => s.cents);
    const [bet, setBet] = useState(() => Math.min(100, cents) || 1);
    const [risk, setRisk] = useState<Risk>('mid');
    const [flying, setFlying] = useState(0);
    const [last, setLast] = useState<{ pay: number; mult: number; bet: number; n: number } | null>(null);
    const canvas = useRef<HTMLCanvasElement>(null);
    const balls = useRef<Ball[]>([]);
    const glow = useRef<number[]>(new Array(ROWS + 1).fill(0));
    const riskRef = useRef(risk); riskRef.current = risk;

    // show the wins of the balls still falling if the screen closes (the server paid them already)
    useEffect(() => {
        const payNow = () => { for (const b of balls.current) if (!b.paid) { b.paid = true; if (b.d.pay > 0) addWin(b.d.pay); } };
        window.addEventListener('pagehide', payNow);
        return () => { window.removeEventListener('pagehide', payNow); payNow(); };
    }, []);

    // The server drops the balls. Presses while it's answering wait and go together (up to PLINKO_BATCH a request).
    const want = useRef(0), asking = useRef(false);
    const send = useCallback(async () => {
        if (asking.current || want.current <= 0) return;
        const n = Math.min(PLINKO_BATCH, want.current), b = bet, risk = riskRef.current;
        want.current -= n; asking.current = true;
        const r = await plinkoDrop(risk, b, n);
        asking.current = false;
        if (typeof r === 'string') { want.current = 0; toast(r, 2200); return; }
        for (const d of r) balls.current.push({ d: { ...d, mult: BINS[risk][d.bin]! }, bet: b, t: -1, paid: false, hue: [158, 248, 348][Math.floor(Math.random() * 3)]! });
        casinoSound(S, 'chip');
        setFlying(balls.current.length);
        void send();
    }, [bet, S]);
    const dropOne = useCallback(() => {
        const queued = balls.current.length + want.current;
        if (bet <= 0 || bet > PLINKO_MAX || queued >= MAX_BALLS || bet * (want.current + 1) > creditStore.getState().cents) return false;
        want.current++;
        void send();
        return true;
    }, [bet, send]);

    // the board, every frame
    useEffect(() => {
        const cv = canvas.current; if (!cv) return;
        const g = cv.getContext('2d')!;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        cv.width = W * dpr; cv.height = H * dpr; g.scale(dpr, dpr);
        let raf = 0, prev = performance.now();
        const frame = (now: number) => {
            const dt = Math.min(0.05, (now - prev) / 1000); prev = now;
            g.clearRect(0, 0, W, H);
            // pegs
            g.fillStyle = 'rgba(214, 210, 255, 0.85)';
            for (let r = 0; r < ROWS; r++) for (let j = 0; j <= r + 2; j++) {
                g.beginPath(); g.arc(W / 2 + (j - (r + 2) / 2) * GAP, TOP + r * DY, 4.2, 0, Math.PI * 2); g.fill();
            }
            // bins
            const mults = BINS[riskRef.current];
            mults.forEach((m, b) => {
                const x = W / 2 + (b - ROWS / 2) * GAP, k = glow.current[b]!;
                glow.current[b] = Math.max(0, k - dt * 2.2);
                g.save();
                g.fillStyle = binCol(m); g.globalAlpha = 0.82 + k * 0.18;
                g.shadowColor = binCol(m); g.shadowBlur = k * 24;
                const bw = GAP - 4, by = BIN_Y + 4 - k * 6;
                g.beginPath(); g.roundRect(x - bw / 2, by, bw, 30, 6); g.fill();
                g.restore();
                g.fillStyle = m >= 1 ? '#10142e' : '#c6c9ef'; g.font = `${m >= 100 ? 11 : 13}px "Lilita One", "Segoe UI", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
                g.fillText(`${m}×`, x, BIN_Y + 19 - k * 6);
            });
            // balls
            const keep: Ball[] = [];
            for (const b of balls.current) {
                const before = Math.floor(b.t);
                b.t += dt * 7.5;
                if (Math.floor(b.t) !== before && b.t > 0 && b.t < ROWS) casinoSound(S, 'tick');
                if (b.t >= ROWS + 1 && !b.paid) {
                    b.paid = true;
                    glow.current[b.d.bin] = 1;
                    if (b.d.pay > 0) addWin(b.d.pay);
                    casinoSound(S, b.d.mult >= 10 ? 'bigwin' : b.d.mult >= 1 ? 'coin' : 'click');
                    setLast((l) => ({ pay: b.d.pay, mult: b.d.mult, bet: b.bet, n: (l?.n ?? 0) + 1 }));
                }
                if (b.t < ROWS + 1.6) keep.push(b);
                const [x, y] = ballAt(b.d.path, b.t);
                g.save(); g.globalAlpha = b.t > ROWS + 1 ? Math.max(0, 1 - (b.t - ROWS - 1) / 0.6) : 1;
                g.fillStyle = `hsl(${b.hue} 100% 74%)`; g.shadowColor = g.fillStyle; g.shadowBlur = 14;
                g.beginPath(); g.arc(x, y, 7.5, 0, Math.PI * 2); g.fill();
                g.restore();
            }
            if (keep.length !== balls.current.length) { balls.current = keep; setFlying(keep.length); }
            raf = requestAnimationFrame(frame);
        };
        raf = requestAnimationFrame(frame);
        return () => cancelAnimationFrame(raf);
    }, [S]);

    // Space drops a ball (not while typing)
    useEffect(() => {
        const key = (e: KeyboardEvent) => {
            if (e.code !== 'Space' || (e.target as HTMLElement)?.tagName === 'INPUT') return;
            e.preventDefault(); dropOne();
        };
        window.addEventListener('keydown', key);
        return () => window.removeEventListener('keydown', key);
    }, [dropOne]);

    const max = Math.max(1, Math.min(PLINKO_MAX, cents));
    return (
        <div className="wk wk-dialog czm-back" onPointerDown={(e) => { if (e.target === e.currentTarget) closeCasino(); }}>
            <div className="czm czm--plinko" role="dialog" aria-modal="true" aria-label="Wobble Plinko" style={{ '--czm-c': '#978aff' } as React.CSSProperties}>
                <header className="czm__head">
                    <h2 className="czm__title">Plinko</h2>
                    <Wallet className="czm__wallet" />
                    <Button size="sm" square tone="paper" onClick={closeCasino} aria-label="Close" title="Close (Esc)" className="czm__x"><Icon name="close" /></Button>
                </header>
                <div className="czm-plinko">
                    <canvas ref={canvas} className="czm-plinko__board" style={{ aspectRatio: `${W} / ${H}` }} aria-label="The Plinko board" />
                    <div className="czm__result" role="status" aria-live="polite">
                        {last
                            ? <span key={last.n}>Last ball: <b>{last.mult}×</b> · {last.pay > 0 ? <>won <Money c={last.pay} /></> : 'nothing back'}</span>
                            : <span>Drop a ball. The edges pay big, the middle pays small.</span>}
                    </div>
                </div>
                <div className="czm__controls">
                    <div className="czm__risk">
                        <Seg label="Risk" value={risk} disabled={flying > 0} onChange={setRisk} options={RISKS.map((r) => ({ value: r, label: RISK_NAMES[r], title: `Edges pay ${BINS[r][0]}×` }))} />
                        {flying > 0 && <span className="czm__hint">Risk changes once the balls land</span>}
                    </div>
                    <BetBox value={bet} onChange={setBet} max={max} chips={[1, 10, 100, 500, 2500, 10000]} compact />
                    <Button tone="leaf" size="xl" wide disabled={bet <= 0 || bet > cents || flying >= MAX_BALLS} onClick={() => dropOne()} keyHint="Space">Drop {fmtC(bet)}</Button>
                </div>
            </div>
        </div>
    );
}
