// The cashier's window: your Wobux, the daily bonus, a lifeline if you're broke, and how to earn more.

import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import { useApp } from '../app';
import { Button } from '../kit/Button';
import { closeCasino } from '../../state/casino';
import { DAILY_CENTS, LIFELINE_CENTS, LIFELINE_MS, WIN_CENTS, dailyReady, fmtW, lifelineReady, takeDaily, takeLifeline, wobuxStore } from '../../state/wobux';
import { Wallet } from '../../games/casinokit/ui';
import { casinoSound } from '../../games/casinokit/sound';

export function Cashier() {
    const app = useApp(), S = app.engine.sound;
    const cents = useStore(wobuxStore, (s) => s.cents);
    const life = useStore(wobuxStore, (s) => s.life);
    useStore(wobuxStore, (s) => s.daily);
    const [now, setNow] = useState(Date.now());
    useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
    const daily = dailyReady(), lifeOk = lifelineReady(now), broke = cents < 100;
    const wait = Math.max(0, LIFELINE_MS - (now - life)), mins = Math.floor(wait / 60000), secs = Math.floor(wait / 1000) % 60;
    return (
        <div className="wk wk-dialog czm-back" onPointerDown={(e) => { if (e.target === e.currentTarget) closeCasino(); }}>
            <div className="czm czm--cashier" role="dialog" aria-modal="true" aria-label="Cashier" style={{ '--czm-c': '#ffd24a' } as React.CSSProperties}>
                <header className="czm__head">
                    <h2 className="czm__title">CASHIER</h2>
                    <Button size="sm" square tone="paper" onClick={closeCasino} aria-label="Close" title="Close (Esc)" className="czm__x">✕</Button>
                </header>
                <p className="czm__hello">“Welcome to the Wobble Casino, sugar. What can Penny do for you?”</p>
                <Wallet label="Your Wobux" className="czm__bigwallet" />
                <div className="czm-cash">
                    <div className="czm-cash__row">
                        <div><b>Daily bonus</b><span>{fmtW(DAILY_CENTS)} once a day, on the house</span></div>
                        <Button tone="leaf" size="lg" disabled={!daily} onClick={() => { if (takeDaily()) casinoSound(S, 'bigwin'); }}>{daily ? `Collect ${fmtW(DAILY_CENTS)}` : 'Come back tomorrow'}</Button>
                    </div>
                    <div className="czm-cash__row">
                        <div><b>Lifeline</b><span>Down to under W$1? Here's {fmtW(LIFELINE_CENTS)} to get back in (every 10 minutes)</span></div>
                        <Button tone="sun" size="lg" disabled={!lifeOk} onClick={() => { if (takeLifeline()) casinoSound(S, 'win'); }}>
                            {lifeOk ? `Take ${fmtW(LIFELINE_CENTS)}` : !broke ? 'Not broke yet!' : `In ${mins}:${String(secs).padStart(2, '0')}`}
                        </Button>
                    </div>
                </div>
                <ul className="czm-cash__how">
                    <li><b>Win any minigame</b> in Wobble Town: +{fmtW(WIN_CENTS)}</li>
                    <li><b>Slots and Plinko</b> take any bet from W$0.01</li>
                    <li><b>At the tables</b> (Blackjack, Hold'em, Roulette) your Wobux are your chips. Sit down and they come with you.</li>
                    <li><b>Wobble Bluff</b> is in the back corner, just for fun (and jelly)</li>
                </ul>
            </div>
        </div>
    );
}
