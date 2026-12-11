// The Wobble Arena's betting window: back one of the two CPU fighters on the big screen while betting is open. The
// server takes the bet from your credits and pays winners when the match ends (server/arena.ts); this only asks and
// shows what it said. One fighter per match; you can add to your bet on them until kickoff.

import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import { Button } from '../kit/Button';
import { closeCasino } from '../../state/casino';
import { creditStore, fmtC } from '../../state/credits';
import { arenaBet, arenaSecsLeft, arenaStore } from '../../state/arena';
import { BET_SECS, MAX_BET, MIN_BET, RAKE_PCT, arenaPayout, type Fighter } from '../../../shared/arena';
import { BetBox, Money, Wallet } from '../../games/casinokit/ui';

const NEUTRAL = ['#ffd24a', '#c08cff'] as const;

export function ArenaPanel() {
    const st = useStore(arenaStore);
    const cents = useStore(creditStore, (s) => s.cents);
    const [bet, setBet] = useState(() => Math.min(100, cents) || MIN_BET);
    const [pick, setPick] = useState<Fighter | null>(null);
    const [, tick] = useState(0);
    // the countdown
    useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 250); return () => clearInterval(t); }, []);

    const p = st.pub, mine = st.mine && p && st.mine.m === p.m ? st.mine : null;
    const backed = mine?.f ?? null, side = backed ?? pick;
    const secs = arenaSecsLeft(st), open = !!p && p.ph === 'bet' && secs > 0;
    const room = Math.max(0, MAX_BET - (mine?.amt ?? 0));
    const max = Math.max(MIN_BET, Math.min(room, cents));
    const can = open && side !== null && !st.sending && bet >= MIN_BET && bet <= cents && bet <= room;

    let status: React.ReactNode;
    if (!st.inside) status = <span>Step into the Wobble Arena to bet on its matches</span>;
    else if (!p) status = <span>Warming up the next match…</span>;
    else if (open) status = <span>Bets close in <b>{secs}s</b> · sides are drawn at kickoff</span>;
    else if (p.ph === 'bet') status = <span>Bets closed · kickoff!</span>;
    else if (p.ph === 'play') status = <span>Match on · betting opens again after it</span>;
    else if (p.off) status = <span>Called off · every bet came back</span>;
    else status = <span><b>{p.win !== null ? p.f[p.win].nm : ''}</b> won · next match's betting opens in {secs}s</span>;

    const paid = st.paid && p && st.paid.m === p.m ? st.paid : null;
    return (
        <div className="wk wk-dialog czm-back" onPointerDown={(e) => { if (e.target === e.currentTarget) closeCasino(); }}>
            <div className="czm czm--arena" role="dialog" aria-modal="true" aria-label="Wobble Arena betting window" style={{ '--czm-c': '#3dffa0' } as React.CSSProperties}>
                <header className="czm__head">
                    <h2 className="czm__title">Wobble Arena</h2>
                    <Wallet className="czm__wallet" />
                    <Button size="sm" square tone="paper" onClick={closeCasino} aria-label="Close" title="Close (Esc)" className="czm__x">✕</Button>
                </header>
                <div className="czm__result" role="status" aria-live="polite" data-testid="arena-status">{status}</div>
                {p && (
                    <div className="cza-fighters">
                        {([0, 1] as const).map((i) => {
                            const F = p.f[i], chosen = side === i, locked = backed !== null && backed !== i;
                            const team = p.blue === null ? null : p.blue === i ? 'blue' : 'red';
                            return (
                                <button key={i} type="button" className={'cza-fighter' + (chosen ? ' is-on' : '')} style={{ '--cza-c': NEUTRAL[i] } as React.CSSProperties}
                                    disabled={!open || locked} aria-pressed={chosen} onClick={() => setPick(i)} data-testid={`arena-fighter-${i}`}>
                                    <span className="cza-fighter__name">{F.nm}</span>
                                    {team && <span className={'cza-fighter__team cza-fighter__team--' + team}>{team}</span>}
                                    <span className="cza-fighter__pot"><Money c={p.pot[i]} /> · {p.n[i]} backer{p.n[i] === 1 ? '' : 's'}</span>
                                    {p.win === i && <span className="cza-fighter__won">WINNER</span>}
                                </button>
                            );
                        })}
                    </div>
                )}
                <div className="czm__controls">
                    <BetBox value={bet} onChange={setBet} max={max} disabled={!open} chips={[100, 500, 1000, 5000, 25000, 100000]} compact />
                    <Button tone="berry" size="lg" wide disabled={!can} onClick={() => { if (side !== null) arenaBet(side, bet); }} data-testid="arena-bet">
                        {side === null ? 'Pick a fighter' : `${backed !== null ? 'Add' : 'Bet'} ${fmtC(bet)}`}
                    </Button>
                </div>
                {mine && mine.f !== null && (
                    <p className="cza-mine" data-testid="arena-mine">
                        Your bet: <Money c={mine.amt} /> on <b>{p!.f[mine.f].nm}</b>
                        {paid ? <> · {paid.paid! > 0 ? <>paid <Money c={paid.paid!} /></> : 'lost'}</> : <> · pays <Money c={arenaPayout(mine.amt)} /> if they win</>}
                    </p>
                )}
                {open && bet > cents && <p className="czm__broke">Not enough credits for that bet. Swap some Wobux for credits at the cashier.</p>}
                <p className="cza-rules">
                    Hard CPU vs hard CPU, first to 3, on the big screen. Betting is open for {BET_SECS}s before each match and closes at kickoff.
                    One fighter per match. A winning bet pays 2:1 less a {RAKE_PCT}% rake on the winnings (CR 1 back pays CR {((arenaPayout(100)) / 100).toFixed(2)}).
                    Winnings count towards the daily table limit. Up to {fmtC(MAX_BET)} a match.
                </p>
            </div>
        </div>
    );
}
