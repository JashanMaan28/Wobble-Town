// The cashier's window (Penny): your Gold Chips, where they come from (jobs around town), and cashing whole chips out
// into Wobux: 10 GC for 1 Wobux, a few a day (shared/casino/bank.ts). Chips can't be bought, with cash or with Wobux.
// The server does the cash-out (state/credits.ts exchange).
// Also the panel a guest gets at any machine or table: chips live on an account.

import { useState } from 'react';
import { useStore } from 'zustand';
import { useApp } from '../app';
import { Button } from '../kit/Button';
import { Icon } from '../../icons/Icon';
import { ui } from '../store';
import { closeCasino } from '../../state/casino';
import { exchange, fmtC, creditStore } from '../../state/credits';
import { toast } from '../../state/hud';
import { CASHOUT_DAY, CENTS_PER_WOBUX } from '../../../shared/casino/bank';
import { Wallet } from '../../games/casinokit/ui';
import { casinoSound } from '../../games/casinokit/sound';
import { WobuxIcon, fmtWobux, useWobux } from '../common/Wobux';
import { openJobBoard } from '../jobs/Jobs';

const QUICK = [1, 5, 10, 25];

function Shell({ title, label, children }: { title: string; label: string; children: React.ReactNode }) {
    return (
        <div className="wk wk-dialog czm-back" onPointerDown={(e) => { if (e.target === e.currentTarget) closeCasino(); }}>
            <div className="czm czm--cashier" role="dialog" aria-modal="true" aria-label={label} style={{ '--czm-c': '#ffd24a' } as React.CSSProperties}>
                <header className="czm__head">
                    <h2 className="czm__title">{title}</h2>
                    <Button size="sm" square tone="paper" onClick={closeCasino} aria-label="Close" title="Close (Esc)" className="czm__x"><Icon name="close" /></Button>
                </header>
                {children}
            </div>
        </div>
    );
}

/** cash out: how many whole Wobux (10 GC each), quick amounts, Most, and the button */
function CashOut({ max, day, onDone }: { max: number; day: number; onDone: () => void }) {
    const [text, setText] = useState('');
    const [busy, setBusy] = useState(false);
    const n = Math.floor(Number(text.replace(/[\s,]/g, '')));
    const ok = Number.isFinite(n) && n >= 1 && n <= max;
    const go = async (k: number) => {
        if (busy || k < 1) return;
        setBusy(true);
        const e = await exchange('out', k);
        setBusy(false);
        if (e) { toast(e, 2600); return; }
        setText('');
        onDone();
    };
    return (
        <div className="czm-cash__row czm-swap">
            <div>
                <b>Chips → Wobux</b>
                <span>{!day ? "That's all the cashing out for today. Come back tomorrow!" : max < day ? `Up to ${fmtWobux(max)} Wobux with your chips (${fmtWobux(day)} more allowed today)` : `Up to ${fmtWobux(max)} more Wobux today`}</span>
                <div className="czm-swap__pick">
                    <input className="wk-input czm-swap__in" inputMode="numeric" placeholder="Wobux" value={text} disabled={busy || !max}
                        aria-label="Wobux to cash out"
                        onChange={(e) => setText(e.target.value.replace(/[^\d,]/g, '').slice(0, 6))}
                        onKeyDown={(e) => { if (e.key === 'Enter' && ok) void go(n); }} />
                    {QUICK.filter((q) => q <= max).map((q) => <Button key={q} size="sm" tone="paper" disabled={busy} onClick={() => setText(String(q))}>{q}</Button>)}
                    <Button size="sm" tone="paper" disabled={busy || max < 1} onClick={() => setText(String(max))}>Most</Button>
                </div>
            </div>
            <Button tone="sun" size="lg" disabled={busy || !ok} onClick={() => void go(n)}>
                {ok ? `${fmtC(n * CENTS_PER_WOBUX, { short: true })} → ${fmtWobux(n)} Wobux` : 'Cash out'}
            </Button>
        </div>
    );
}

export function Cashier() {
    const app = useApp(), S = app.engine.sound;
    const cents = useStore(creditStore, (s) => s.cents);
    const ready = useStore(creditStore, (s) => s.ready);
    const outLeft = useStore(creditStore, (s) => s.outLeft);
    const wobux = useWobux();
    const done = () => casinoSound(S, 'coin');
    const can = Math.min(outLeft, Math.floor(cents / CENTS_PER_WOBUX));
    return (
        <Shell title="Cashier" label="Cashier">
            <p className="czm__hello">“Welcome to the Wobble Casino, sugar. We play for Gold Chips in here. You can't buy them: you earn them, working jobs around town.”</p>
            <div className="czm-cash__bal">
                <Wallet label="Your Gold Chips" className="czm__bigwallet" />
                <div className="czm-cash__wbx"><WobuxIcon /><b>{fmtWobux(wobux)}</b><span>Wobux</span></div>
            </div>
            {!ready && <p className="czm__hello">Asking the bank…</p>}
            <div className="czm-cash">
                <div className="czm-cash__row czm-earn">
                    <div>
                        <b>Need chips?</b>
                        <span>Deliver parcels, sweep the streets or water the gardens. Every shift pays Gold Chips (and Wobble Pass XP).</span>
                    </div>
                    <Button tone="leaf" size="lg" icon="box" onClick={() => { closeCasino(); openJobBoard(); }}>Find a job</Button>
                </div>
                <CashOut max={can} day={outLeft} onDone={done} />
            </div>
            <ul className="czm-cash__how">
                <li><b>Gold Chips are the casino's own money.</b> They go down to GC 0.01, so you can bet tiny amounts.</li>
                <li><b>Cash out</b> whole chips into Wobux: 10 GC for 1 Wobux, up to {CASHOUT_DAY} Wobux a day.</li>
                <li><b>No buying in.</b> Wobux, cash and supporter perks never turn into chips, so the casino stays just for fun.</li>
                <li><b>At the tables</b> (Blackjack, Hold'em, Roulette) all your chips come with you, and go back when you stand up.</li>
            </ul>
        </Shell>
    );
}

/** a guest at a machine or a table */
export function SignupNeeded() {
    return (
        <Shell title="Members only" label="Make an account to play">
            <p className="czm__hello">“Sorry, sugar: the casino plays for Gold Chips, and chips live on an account. Make one (it's free) and come right back.”</p>
            <Button tone="leaf" size="lg" wide onClick={() => { closeCasino(); ui.openMenu('account'); }}>Make an account or log in</Button>
            <p className="czm-cash__how">Wobble Bluff in the back corner plays for fun, so anyone can join that one.</p>
        </Shell>
    );
}
