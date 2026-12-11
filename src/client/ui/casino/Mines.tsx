// A Wobble Mines cabinet's screen: set a bet and how many mines hide in the 5 by 5 grid (1 to 24), then turn tiles
// over. Every gem raises the multiplier; a mine loses the bet. Cash out any time after the first gem. The server hides
// the mines, takes the bet and pays the cash-out (shared/casino/mines.ts has the rules: it pays back 85% in the long
// run, however you play). A round left open (the screen closed, the page reloaded) is still there when you come back.

import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { useApp } from '../app';
import { Button } from '../kit/Button';
import { closeCasino } from '../../state/casino';
import { fmtC, minesAct, creditStore } from '../../state/credits';
import { toast } from '../../state/hud';
import { count, EDGE, has, MAX_MINES, MIN_MINES, MINES_MAX, MINES_MAX_WIN, multShown, payOf, SIDE, TILES, type MinesEnd, type MinesRound } from '../../../shared/casino/mines';
import { BetBox, Money, Wallet } from '../../games/casinokit/ui';
import { casinoSound } from '../../games/casinokit/sound';

const MINE_CHOICES = Array.from({ length: MAX_MINES - MIN_MINES + 1 }, (_, i) => i + MIN_MINES);
const QUICK_MINES = [1, 3, 5, 10, 24] as const;

function Gem({ dim }: { dim?: boolean }) {
    return (
        <svg viewBox="0 0 64 64" className={'czm-mines__ico' + (dim ? ' is-dim' : '')} aria-hidden="true">
            <polygon points="14,22 22,10 42,10 50,22 32,56" fill="#2fdc5a" />
            <polygon points="14,22 50,22 32,56" fill="#1fb948" />
            <polygon points="22,10 32,22 42,10" fill="#7dff9c" />
            <polygon points="14,22 22,10 32,22" fill="#57f07a" />
            <polygon points="42,10 50,22 32,22" fill="#3fe36a" />
            <polygon points="24,22 40,22 32,56" fill="#2ccd55" />
        </svg>
    );
}

function Bomb({ dim }: { dim?: boolean }) {
    return (
        <svg viewBox="0 0 64 64" className={'czm-mines__ico' + (dim ? ' is-dim' : '')} aria-hidden="true">
            <circle cx="30" cy="36" r="20" fill="#e8283f" />
            <circle cx="23" cy="29" r="6" fill="#ff7a8a" opacity="0.7" />
            <rect x="38" y="12" width="9" height="9" rx="2" transform="rotate(40 42 16)" fill="#4a1018" />
            <path d="M45 13 q5 -6 10 -3" stroke="#4a1018" strokeWidth="3" fill="none" strokeLinecap="round" />
            <g fill="#ffd24a"><circle cx="56" cy="9" r="4" /><circle cx="56" cy="9" r="7" opacity="0.35" /></g>
        </svg>
    );
}

export function Mines({ i }: { i: number }) {
    void i;
    const app = useApp(), S = app.engine.sound;
    const cents = useStore(creditStore, (s) => s.cents);
    const [bet, setBet] = useState(() => Math.min(100, cents) || 1);
    const [mines, setMines] = useState(3);
    const [round, setRound] = useState<MinesRound | null>(null);
    const [end, setEnd] = useState<MinesEnd | null>(null);
    /** waiting on the server (the tile being turned, or -1 for the big button) */
    const [busy, setBusy] = useState<number | null>(null);
    /** the newest gem, to pop */
    const [fresh, setFresh] = useState(-1);
    const busyRef = useRef(false);

    // a round left in play comes back
    useEffect(() => {
        void minesAct('get').then((r) => {
            if (typeof r === 'string' || !r.r) return;
            setRound(r.r); setMines(r.r.mines); setBet(r.r.bet);
        });
    }, []);

    const run = useCallback(async (tile: number, f: () => ReturnType<typeof minesAct>) => {
        if (busyRef.current) return null;
        busyRef.current = true; setBusy(tile);
        const r = await f();
        busyRef.current = false; setBusy(null);
        if (typeof r === 'string') { toast(r, 2200); return null; }
        return r;
    }, []);

    const finish = useCallback((e: MinesEnd, r: MinesRound | null) => {
        setRound(r); setEnd(e);
        if (e.hit >= 0) { casinoSound(S, 'stop'); casinoSound(S, 'lose'); }
        else casinoSound(S, e.pay >= (round?.bet ?? 0) * 5 ? 'bigwin' : 'win');
    }, [S, round]);

    const start = useCallback(async () => {
        if (round || bet <= 0 || bet > MINES_MAX || bet > creditStore.getState().cents) return;
        const r = await run(-1, () => minesAct('start', { bet, n: mines }));
        if (!r?.r) return;
        casinoSound(S, 'chip');
        setEnd(null); setFresh(-1); setRound(r.r);
    }, [round, bet, mines, run, S]);

    const cash = useCallback(async () => {
        if (!round || count(round.picks) === 0) return;
        const r = await run(-1, () => minesAct('cash'));
        if (r?.end) finish(r.end, r.r);
    }, [round, run, finish]);

    const pick = useCallback(async (t: number) => {
        if (!round || has(round.picks, t)) return;
        const r = await run(t, () => minesAct('pick', { i: t }));
        if (!r) return;
        if (r.end) { setFresh(r.end.hit >= 0 ? -1 : t); finish(r.end, r.r); return; }
        if (r.r) { setFresh(t); setRound(r.r); casinoSound(S, 'coin'); }
    }, [round, run, finish, S]);

    const pickRandom = useCallback(() => {
        if (!round) return;
        const left = Array.from({ length: TILES }, (_, t) => t).filter((t) => !has(round.picks, t));
        if (left.length) void pick(left[Math.floor(Math.random() * left.length)]!);
    }, [round, pick]);

    // Space bets, or cashes out once you've found a gem (not while typing)
    useEffect(() => {
        const key = (e: KeyboardEvent) => {
            if (e.code !== 'Space' || (e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'SELECT') return;
            e.preventDefault();
            if (!round) void start(); else void cash();
        };
        window.addEventListener('keydown', key);
        return () => window.removeEventListener('keydown', key);
    }, [round, start, cash]);

    const n = round?.mines ?? mines, k = round ? count(round.picks) : 0, b = round?.bet ?? bet;
    const nextMult = multShown(n, k + 1), gemChance = (TILES - n - k) / (TILES - k);
    const max = Math.max(1, Math.min(MINES_MAX, cents));
    const shown = (t: number): 'gem' | 'mine' | 'hidden' | 'gem-dim' | 'mine-dim' => {
        if (round) return has(round.picks, t) ? 'gem' : 'hidden';
        if (!end) return 'hidden';
        if (has(end.layout, t)) return t === end.hit ? 'mine' : 'mine-dim';
        return has(end.picks, t) || t === fresh ? 'gem' : 'gem-dim';
    };

    return (
        <div className="wk wk-dialog czm-back" onPointerDown={(e) => { if (e.target === e.currentTarget) closeCasino(); }}>
            <div className="czm czm--mines" role="dialog" aria-modal="true" aria-label="Wobble Mines" style={{ '--czm-c': '#3fe36a' } as React.CSSProperties}>
                <header className="czm__head">
                    <h2 className="czm__title">MINES</h2>
                    <Wallet className="czm__wallet" />
                    <Button size="sm" square tone="paper" onClick={closeCasino} aria-label="Close" title="Close (Esc)" className="czm__x">✕</Button>
                </header>
                <div className="czm-mines">
                    <div className="czm__controls czm-mines__side">
                        <BetBox value={b} onChange={setBet} max={max} disabled={!!round} chips={[10, 100, 1000, 10000]} compact />
                        <label className="czm-mines__pick">
                            <span className="wk-label">Mines</span>
                            <select className="wk-input czm-mines__sel" value={n} disabled={!!round} onChange={(e) => setMines(Number(e.target.value))}
                                onKeyDown={(e) => e.stopPropagation()} aria-label="How many mines">
                                {MINE_CHOICES.map((m) => <option key={m} value={m}>{m}</option>)}
                            </select>
                        </label>
                        <div className="czm-mines__quick" role="group" aria-label="Quick mine counts">
                            {QUICK_MINES.map((m) => (
                                <button key={m} type="button" className={'czm-mines__q' + (m === n ? ' is-on' : '')} disabled={!!round} onClick={() => setMines(m)}>{m}</button>
                            ))}
                        </div>
                        {round
                            ? <>
                                <Button tone="leaf" size="lg" wide disabled={k === 0 || busy !== null} onClick={() => void cash()} keyHint="Space">
                                    {k === 0 ? 'PICK A TILE' : 'CASH OUT'}
                                </Button>
                                <Button tone="paper" size="md" wide disabled={busy !== null} onClick={pickRandom}>Random tile</Button>
                            </>
                            : <Button tone="leaf" size="lg" wide disabled={busy !== null || bet <= 0 || bet > cents} onClick={() => void start()} keyHint="Space">BET {fmtC(bet)}</Button>}
                        <dl className="czm-mines__stats">
                            <div><dt>Multiplier</dt><dd>{multShown(n, k).toFixed(2)}×</dd></div>
                            <div><dt>Next gem</dt><dd>{k < TILES - n ? `${nextMult.toFixed(2)}×` : '—'}</dd></div>
                            <div><dt>Gem chance</dt><dd>{k < TILES - n ? `${Math.round(gemChance * 100)}%` : '—'}</dd></div>
                            <div><dt>Gems found</dt><dd>{k} / {TILES - n}</dd></div>
                            <div className="czm-mines__wide"><dt>Cash out now</dt><dd>{fmtC(payOf(b, n, k))}</dd></div>
                        </dl>
                        <p className="czm__hint">Pays back {Math.round(EDGE * 100)}% on average, however you play. Max win {fmtC(MINES_MAX_WIN, { short: true })}.</p>
                    </div>
                    <div className="czm-mines__board" style={{ '--side': SIDE } as React.CSSProperties} role="grid" aria-label="The minefield">
                        {Array.from({ length: TILES }, (_, t) => {
                            const s = shown(t);
                            return (
                                <button key={t} type="button" role="gridcell"
                                    className={'czm-mines__tile is-' + s + (busy === t ? ' is-busy' : '') + (t === fresh && s === 'gem' ? ' is-fresh' : '') + (end && t === end.hit ? ' is-boom' : '')}
                                    disabled={!round || s !== 'hidden' || busy !== null} onClick={() => void pick(t)}
                                    aria-label={s === 'hidden' ? `Tile ${t + 1}` : s.startsWith('gem') ? 'Gem' : 'Mine'}>
                                    {s.startsWith('gem') && <Gem dim={s === 'gem-dim'} />}
                                    {s.startsWith('mine') && <Bomb dim={s === 'mine-dim'} />}
                                </button>
                            );
                        })}
                        {end && (
                            <div className={'czm-mines__end' + (end.hit >= 0 ? ' is-lost' : '')} role="status" aria-live="polite">
                                {end.hit >= 0
                                    ? <span>BOOM! <small>Bet lost</small></span>
                                    : <span>{multShown(n, count(end.picks)).toFixed(2)}× <Money c={end.pay} /></span>}
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
