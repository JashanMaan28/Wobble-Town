// A Wobux rain in town (state/townLive.ts, town/wobuxRain.ts): a gold banner across the top with how long it has left,
// and a "+N" that floats up from the middle of the screen for each coin I pick up.

import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import { dropPop, liveStore } from '../../state/townLive';
import { useApp } from '../app';
import { WobuxIcon } from '../common/Wobux';
import './rain.css';

const clock = (ms: number): string => {
    const s = Math.max(0, Math.ceil(ms / 1000)), m = Math.floor(s / 60);
    return `${m}:${String(s % 60).padStart(2, '0')}`;
};

export function RainHud() {
    const rain = useStore(liveStore, (s) => s.rain);
    const pops = useStore(liveStore, (s) => s.pops);
    const { net } = useApp();
    const [, tick] = useState(0);
    useEffect(() => {
        if (!rain) return;
        const t = setInterval(() => tick((n) => n + 1), 500);
        return () => clearInterval(t);
    }, [rain]);
    return (
        <>
            {rain && (
                <div className="wk-rain" role="status" aria-live="polite">
                    <span className="wk-rain__coin" aria-hidden="true"><WobuxIcon /></span>
                    <span className="wk-rain__text">
                        <b>WOBUX RAIN!</b>
                        <span>{rain.total.toLocaleString('en-US')} Wobux falling · run into the coins to grab them</span>
                    </span>
                    <span className="wk-rain__time">{clock(rain.end - net.serverNow())}</span>
                </div>
            )}
            <div className="wk-rainpops" aria-hidden="true">
                {pops.map((p) => <Pop key={p.seq} seq={p.seq} n={p.n} />)}
            </div>
        </>
    );
}

function Pop({ seq, n }: { seq: number; n: number }) {
    useEffect(() => { const t = setTimeout(() => dropPop(seq), 1400); return () => clearTimeout(t); }, [seq]);
    return <span className="wk-rainpop"><WobuxIcon sparkle={false} />+{n.toLocaleString('en-US')}</span>;
}
