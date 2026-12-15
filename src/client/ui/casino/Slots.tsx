// A slot machine's screen: three reels, one pay line, a bet you can type down to CR 0.01 (or build from chips), Spin
// (or Space), auto-spin, and the pay table. The server rolls each spin and takes the bet (your credits); the win shows when
// the reels stop (the server paid it already). The machine's screen in the town spins along with yours.

import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { useApp } from '../app';
import { Button } from '../kit/Button';
import { Icon } from '../../icons/Icon';
import { casinoStore, closeCasino } from '../../state/casino';
import { addWin, fmtC, slotSpin, creditStore } from '../../state/credits';
import { toast } from '../../state/hud';
import { CHERRY1, CHERRY2, PAY3, SLOT_MAX, SLOT_THEMES, STRIP, STRIP_LEN, SYMBOLS, SYM_NAMES, WOBBLE2, lineWin, symAt, type Spin } from '../../../shared/casino/slots';
import { symUrl } from '../../casino/art';
import { BetBox, Money, Wallet } from '../../games/casinokit/ui';
import { casinoSound, type CasinoSound } from '../../games/casinokit/sound';

/** how long each reel spins (s), and how many extra laps it makes */
const DUR = [1.05, 1.45, 1.85], LAPS = [2, 3, 4];
const AUTO = [10, 25, 100] as const;

interface Reel { from: number; dist: number; t0: number; dur: number; done: boolean }

const ease = (k: number): number => {
    // fast at first, then a small overshoot and back, like a reel catching
    const c = 1.2, x = k - 1;
    return 1 + (c + 1) * x * x * x + c * x * x;
};

function winText(s: Spin): string {
    const w = s.win;
    if (w.kind === 'three') return w.sym === 'wobble' ? 'WOBBLE JACKPOT!' : `Three ${SYM_NAMES[w.sym!]}${w.sym === 'cherry' || w.sym === 'bar' ? 's' : ''}!`;
    if (w.kind === 'wobble2') return 'Two Wobble Jellies!';
    if (w.kind === 'cherry') return w.mult === CHERRY2 ? 'Two cherries' : 'A cherry';
    return '';
}

export function Slots({ i }: { i: number }) {
    const app = useApp(), S = app.engine.sound;
    const th = SLOT_THEMES[i % SLOT_THEMES.length]!;
    const cents = useStore(creditStore, (s) => s.cents);
    const [bet, setBet] = useState(() => Math.min(100, cents) || 1);
    const [busy, setBusy] = useState(false);
    const [last, setLast] = useState<Spin | null>(null);
    const [auto, setAuto] = useState(0);
    const [table, setTable] = useState(false);
    const strips = useRef<(HTMLDivElement | null)[]>([]);
    const pos = useRef<number[]>([0, 7, 14]);
    const reels = useRef<Reel[]>([]);
    const pending = useRef<{ s: Spin } | null>(null);
    const snd = useCallback((k: CasinoSound) => casinoSound(S, k), [S]);

    const place = (r: number, p: number) => {
        const el = strips.current[r]; if (!el) return;
        const cell = (el.firstElementChild as HTMLElement | null)?.offsetHeight || 66;   // one symbol's height (the CSS sets it)
        const off = ((p % STRIP_LEN) + STRIP_LEN) % STRIP_LEN + STRIP_LEN;
        el.style.transform = `translateY(${-(off - 1) * cell}px)`;
    };
    useEffect(() => { pos.current.forEach((p, r) => place(r, p)); }, []);

    // pay out what's still turning if the screen closes (or the page does)
    useEffect(() => {
        // (the server paid it when it rolled the spin: this only shows it)
        const payNow = () => { const p = pending.current; pending.current = null; if (p && p.s.pay > 0) addWin(p.s.pay); };
        window.addEventListener('pagehide', payNow);
        return () => {
            window.removeEventListener('pagehide', payNow);
            payNow();
            const b = { ...casinoStore.getState().busy }; delete b[String(i)]; casinoStore.setState({ busy: b });
        };
    }, [i]);

    const finish = useCallback(() => {
        const p = pending.current; if (!p) return;
        pending.current = null;
        const s = p.s;
        setLast(s); setBusy(false);
        if (s.pay > 0) {
            addWin(s.pay);
            snd(s.win.kind === 'three' && s.win.sym === 'wobble' ? 'jackpot' : s.win.mult >= 50 ? 'bigwin' : 'win');
        }
    }, [snd]);

    // the server rolls the spin and takes the bet; the reels run to the stops it picked
    const asking = useRef(false);
    const go = useCallback(async (): Promise<boolean> => {
        if (pending.current || asking.current || bet <= 0 || bet > SLOT_MAX || bet > creditStore.getState().cents) return false;
        asking.current = true;
        const r = await slotSpin(i, bet);
        asking.current = false;
        if (typeof r === 'string') { toast(r, 2200); return false; }
        snd('coin');
        const line = r.stops.map((st) => symAt(st, 0));
        const s: Spin = { stops: r.stops, line, win: lineWin(line), pay: r.pay };
        pending.current = { s };
        setBusy(true); setLast(null);
        const now = performance.now();
        reels.current = s.stops.map((stop, k) => {
            const from = pos.current[k]!, back = ((from - stop) % STRIP_LEN + STRIP_LEN) % STRIP_LEN;
            return { from, dist: LAPS[k]! * STRIP_LEN + back, t0: now, dur: DUR[k]! * 1000, done: false };
        });
        const st = casinoStore.getState();
        casinoStore.setState({ stops: { ...st.stops, [i]: s.stops }, busy: { ...st.busy, [String(i)]: Date.now() + 6000 } });
        return true;
    }, [bet, i, snd]);

    // the reels turning
    useEffect(() => {
        if (!busy) return;
        let raf = 0, lastTick = 0;
        const frame = (now: number) => {
            let all = true;
            reels.current.forEach((R, r) => {
                if (R.done) return;
                const k = Math.min(1, (now - R.t0) / R.dur), p = R.from - R.dist * ease(k);
                pos.current[r] = p; place(r, p);
                if (k >= 1) { R.done = true; pos.current[r] = R.from - R.dist; place(r, pos.current[r]!); snd('stop'); } else all = false;
            });
            if (now - lastTick > 85) { lastTick = now; if (!all) snd('reel'); }
            if (all) finish(); else raf = requestAnimationFrame(frame);
        };
        raf = requestAnimationFrame(frame);
        return () => cancelAnimationFrame(raf);
    }, [busy, finish, snd]);

    // auto-spin: the next one a moment after the last stops
    useEffect(() => {
        if (busy || auto <= 0) return;
        const t = setTimeout(() => {
            void go().then((ok) => { if (ok) setAuto((a) => a - 1); else setAuto(0); });
        }, last && last.pay > 0 ? 1100 : 550);
        return () => clearTimeout(t);
    }, [busy, auto, go, last]);

    // Space spins (not while typing in the bet box)
    useEffect(() => {
        const key = (e: KeyboardEvent) => {
            if (e.code !== 'Space' || (e.target as HTMLElement)?.tagName === 'INPUT') return;
            e.preventDefault();
            if (!busy) void go();
        };
        window.addEventListener('keydown', key);
        return () => window.removeEventListener('keydown', key);
    }, [busy, go]);

    const max = Math.max(1, Math.min(SLOT_MAX, cents));
    const won = !busy && last && last.pay > 0;
    const broke = !busy && cents < bet;
    return (
        <div className="wk wk-dialog czm-back" onPointerDown={(e) => { if (e.target === e.currentTarget) closeCasino(); }}>
            <div className="czm czm--slots" role="dialog" aria-modal="true" aria-label={`${th.name} slot machine`} style={{ '--czm-c': th.col } as React.CSSProperties}>
                <header className="czm__head">
                    <h2 className="czm__title">{th.name}</h2>
                    <Wallet className="czm__wallet" />
                    <Button size="sm" square tone="paper" onClick={closeCasino} aria-label="Close" title="Close (Esc)" className="czm__x"><Icon name="close" /></Button>
                </header>
                <div className={'czm-reels' + (won ? ' is-won' : '')}>
                    {[0, 1, 2].map((r) => (
                        <div key={r} className="czm-reel">
                            <div className="czm-reel__strip" ref={(el) => { strips.current[r] = el; }}>
                                {[0, 1, 2].flatMap((c) => STRIP.map((s, k) => <img key={c * STRIP_LEN + k} src={symUrl(s, 128)} alt="" draggable={false} />))}
                            </div>
                        </div>
                    ))}
                    <div className="czm-reels__line" aria-hidden="true" />
                </div>
                <div className="czm__result" role="status" aria-live="polite">
                    {busy ? <span className="czm__spinning">Good luck…</span>
                        : last ? (last.pay > 0
                            ? <><b className="czm__win">{winText(last)}</b> <span>Won <Money c={last.pay} /> ({last.win.mult}×)</span></>
                            : <span className="czm__miss">No win this time</span>)
                            : <span>Line up three of a kind on the middle line</span>}
                </div>
                <div className="czm__controls">
                    <BetBox value={bet} onChange={setBet} max={max} disabled={busy || auto > 0} chips={[1, 10, 100, 500, 2500, 10000]} compact />
                    <div className="czm__go">
                        <Button tone="leaf" size="xl" wide disabled={busy || bet <= 0 || bet > cents} onClick={() => void go()} keyHint="Space">Spin {fmtC(bet)}</Button>
                        <div className="czm__auto">
                            {auto > 0
                                ? <Button tone="berry" size="sm" wide onClick={() => setAuto(0)}>Stop auto ({auto} left)</Button>
                                : AUTO.map((n) => <Button key={n} tone="paper" size="sm" disabled={bet <= 0 || bet > cents} onClick={() => setAuto(n)}>Auto ×{n}</Button>)}
                        </div>
                        <Button tone="paper" size="sm" onClick={() => setTable((v) => !v)}>{table ? 'Hide pays' : 'Pay table'}</Button>
                    </div>
                </div>
                {broke && <p className="czm__broke">Not enough credits for that bet. Lower it, or swap some Wobux for credits at the cashier.</p>}
                {table && (
                    <table className="czm-pays">
                        <tbody>
                            {[...SYMBOLS].reverse().map((s) => (
                                <tr key={s}><td>{[0, 1, 2].map((k) => <img key={k} src={symUrl(s, 64)} alt="" />)}</td><td>{SYM_NAMES[s]} ×3</td><td><b>{PAY3[s]}×</b></td></tr>
                            ))}
                            <tr><td><img src={symUrl('wobble', 64)} alt="" /><img src={symUrl('wobble', 64)} alt="" /></td><td>Any two Wobble Jellies</td><td><b>{WOBBLE2}×</b></td></tr>
                            <tr><td><img src={symUrl('cherry', 64)} alt="" /><img src={symUrl('cherry', 64)} alt="" /></td><td>Cherry, cherry (from the left)</td><td><b>{CHERRY2}×</b></td></tr>
                            <tr><td><img src={symUrl('cherry', 64)} alt="" /></td><td>A cherry on the first reel</td><td><b>{CHERRY1}×</b></td></tr>
                        </tbody>
                    </table>
                )}
            </div>
        </div>
    );
}
