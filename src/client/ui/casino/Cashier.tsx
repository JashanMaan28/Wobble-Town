// The cashier's window (Penny): swap Wobux for casino credits, and credits back for Wobux. One Wobux is one credit;
// only whole Wobux move, so cents of credits stay credits. The server does the swap (state/credits.ts exchange).
// Also the panel a guest gets at any machine or table: the casino plays for Wobux, which live on an account.

import { useState } from 'react';
import { useStore } from 'zustand';
import { useApp } from '../app';
import { Button } from '../kit/Button';
import { Icon } from '../../icons/Icon';
import { ui } from '../store';
import { closeCasino } from '../../state/casino';
import { exchange, fmtC, creditStore } from '../../state/credits';
import { toast } from '../../state/hud';
import { CENTS_PER_WOBUX, MAX_EXCHANGE } from '../../../shared/casino/bank';
import { Wallet } from '../../games/casinokit/ui';
import { casinoSound } from '../../games/casinokit/sound';
import { WobuxIcon, fmtWobux, useWobux } from '../common/Wobux';

const QUICK = [10, 100, 1000];

function Shell({ title, label, children }: { title: string; label: string; children: React.ReactNode }) {
    return (
        <div className="wk wk-dialog czm-back" onPointerDown={(e) => { if (e.target === e.currentTarget) closeCasino(); }}>
            <div className="czm czm--cashier" role="dialog" aria-modal="true" aria-label={label} style={{ '--czm-c': '#75f6c3' } as React.CSSProperties}>
                <header className="czm__head">
                    <h2 className="czm__title">{title}</h2>
                    <Button size="sm" square tone="paper" onClick={closeCasino} aria-label="Close" title="Close (Esc)" className="czm__x"><Icon name="close" /></Button>
                </header>
                {children}
            </div>
        </div>
    );
}

/** one direction of the swap: how many whole Wobux, quick amounts, All, and the button */
function Swap({ dir, max, onDone }: { dir: 'in' | 'out'; max: number; onDone: () => void }) {
    const [text, setText] = useState('');
    const [busy, setBusy] = useState(false);
    const n = Math.floor(Number(text.replace(/[\s,]/g, '')));
    const ok = Number.isFinite(n) && n >= 1 && n <= Math.min(max, MAX_EXCHANGE);
    const go = async (k: number) => {
        if (busy || k < 1) return;
        setBusy(true);
        const e = await exchange(dir, k);
        setBusy(false);
        if (e) { toast(e, 2400); return; }
        setText('');
        onDone();
    };
    const inn = dir === 'in';
    return (
        <div className="czm-cash__row czm-swap">
            <div>
                <b>{inn ? 'Wobux → credits' : 'Credits → Wobux'}</b>
                <span>{inn ? `You have ${fmtWobux(max)} Wobux` : `You can cash out ${fmtWobux(max)} Wobux`}</span>
                <div className="czm-swap__pick">
                    <input className="wk-input czm-swap__in" inputMode="numeric" placeholder="How many" value={text} disabled={busy}
                        aria-label={inn ? 'Wobux to swap for credits' : 'Credits to swap for Wobux'}
                        onChange={(e) => setText(e.target.value.replace(/[^\d,]/g, '').slice(0, 9))}
                        onKeyDown={(e) => { if (e.key === 'Enter' && ok) void go(n); }} />
                    {QUICK.filter((q) => q <= max).map((q) => <Button key={q} size="sm" tone="paper" disabled={busy} onClick={() => setText(String(q))}>{fmtWobux(q)}</Button>)}
                    <Button size="sm" tone="paper" disabled={busy || max < 1} onClick={() => setText(String(Math.min(max, MAX_EXCHANGE)))}>All</Button>
                </div>
            </div>
            <Button tone={inn ? 'leaf' : 'sky'} size="lg" disabled={busy || !ok} onClick={() => void go(n)}>
                {inn ? `Get ${ok ? fmtC(n * CENTS_PER_WOBUX) : 'credits'}` : `Get ${ok ? fmtWobux(n) + ' ' : ''}Wobux`}
            </Button>
        </div>
    );
}

export function Cashier() {
    const app = useApp(), S = app.engine.sound;
    const cents = useStore(creditStore, (s) => s.cents);
    const ready = useStore(creditStore, (s) => s.ready);
    const wobux = useWobux();
    const done = () => casinoSound(S, 'coin');
    return (
        <Shell title="Cashier" label="Cashier">
            <p className="czm__hello">“Welcome to the Wobble Casino, sugar. Swap your Wobux for chips here, and cash them back any time.”</p>
            <div className="czm-cash__bal">
                <div className="czm-cash__wbx"><WobuxIcon /><b>{fmtWobux(wobux)}</b><span>Wobux</span></div>
                <Wallet label="Your credits" className="czm__bigwallet" />
            </div>
            {!ready && <p className="czm__hello">Asking the bank…</p>}
            <div className="czm-cash">
                <Swap dir="in" max={wobux} onDone={done} />
                <Swap dir="out" max={Math.floor(cents / CENTS_PER_WOBUX)} onDone={done} />
            </div>
            <ul className="czm-cash__how">
                <li><b>1 Wobux = 1 credit.</b> Credits go down to CR 0.01, so you can bet tiny amounts.</li>
                <li><b>Slots and Plinko</b> take any bet from CR 0.01. The house rolls every spin.</li>
                <li><b>At the tables</b> (Blackjack, Hold'em, Roulette) all your credits come with you as chips, and go back when you stand up.</li>
                <li><b>Cash out</b> whole credits back into Wobux whenever you like. Leftover cents stay as credits.</li>
            </ul>
        </Shell>
    );
}

/** a guest at a machine or a table */
export function SignupNeeded() {
    return (
        <Shell title="Members only" label="Make an account to play">
            <p className="czm__hello">“Sorry, sugar: the casino plays for Wobux, and Wobux live on an account. Make one (it's free) and come right back.”</p>
            <Button tone="leaf" size="lg" wide onClick={() => { closeCasino(); ui.openMenu('account'); }}>Make an account or log in</Button>
            <p className="czm-cash__how">Wobble Bluff in the back corner plays for fun, so anyone can join that one.</p>
        </Shell>
    );
}
