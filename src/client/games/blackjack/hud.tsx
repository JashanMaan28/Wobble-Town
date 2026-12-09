// The Wobble Blackjack HUD, built from the Wobble kit and the casino's pieces: your credits top left, the dealer's
// hand and the round's countdown at the top, the others at the table on the right, your hand(s) big at the bottom
// with Hit / Stand / Double / Split (or the bet box while betting), and the big words (Blackjack!, Bust, Push...).
// Rosa's tutorial takes the bet box's place while it runs; Teach me sits by Stand up.
// Reads bjStore; the countdown ticks on its own from the deadline and the shared clock.

import { useEffect, useReducer } from 'react';
import { useStore } from 'zustand';
import { Icon } from '../../icons/Icon';
import { hudStore } from '../../state/hud';
import { Button } from '../../ui/kit/Button';
import { fmtC } from '../../state/credits';
import { Banner, BetBox, Hand, Money, Timer, Wallet } from '../casinokit/ui';
import { TeachMe, TutorPanel } from '../casinokit/tutor';
import { DEALER_NAME } from './geo';
import type { Result } from './rules';
import { bjActions, bjStore, type BjHud, type HandView, type SeatView } from './store';
import './hud.css';

const use = <T,>(f: (s: BjHud) => T): T => useStore(bjStore, f);
const useTouch = (): boolean => useStore(hudStore, (s) => s.touch);

const RES: Record<Result, { t: string; cls: string }> = {
    bj: { t: 'Blackjack', cls: 'is-sun' }, win: { t: 'Win', cls: 'is-leaf' }, push: { t: 'Push', cls: 'is-sky' },
    lose: { t: 'Lose', cls: 'is-berry' }, bust: { t: 'Bust', cls: 'is-berry' },
};

function ResTag({ h }: { h: HandView }) {
    if (h.res) return <span className={'blackjack-res ' + RES[h.res].cls}>{RES[h.res].t}</span>;
    if (h.bust) return <span className="blackjack-res is-berry">Bust</span>;
    return null;
}

/** seconds left of the phase, ticking a few times a second */
function Countdown() {
    const dl = use((s) => s.dl), total = use((s) => s.dlTotal), ph = use((s) => s.ph);
    const [, tick] = useReducer((x: number) => x + 1, 0);
    useEffect(() => {
        if (!dl) return;
        const t = setInterval(tick, 200);
        return () => clearInterval(t);
    }, [dl]);
    if (!dl || ph === 'settle') return null;
    const left = Math.max(0, (dl - bjActions.now()) / 1000);
    return (
        <div className="blackjack-timer">
            <Timer left={left} total={total / 1000} />
            <b className="blackjack-secs">{Math.ceil(left)}</b>
        </div>
    );
}

function Dealer() {
    const d = use((s) => s.dealer), status = use((s) => s.status), shuffled = use((s) => s.shuffled), ph = use((s) => s.ph);
    return (
        <div className="blackjack-dealer cz-plate wk-plate" data-tut="dealer">
            <div className="blackjack-dhead">
                <span className="wk-label">Dealer</span>
                {d.total && <b className={'blackjack-dtotal' + (d.bust ? ' is-bust' : '')}>{d.bust ? `Bust · ${d.total}` : d.total}</b>}
            </div>
            {d.cards.length > 0 ? <Hand cards={d.cards} size="md" /> : <div className="blackjack-dempty">{ph === 'bet' && shuffled ? 'Fresh shoe' : 'Stands on all 17s'}</div>}
            <div className="blackjack-status">{status}</div>
            <Countdown />
        </div>
    );
}

function Others() {
    const others = use((s) => s.others), touch = useTouch();
    if (!others.length) return null;
    return (
        <div className={'blackjack-others cz-plate wk-plate' + (touch ? ' is-touch' : '')} aria-label="The others at the table" data-tut="seats">
            <span className="wk-label blackjack-othead">At the table</span>
            {others.map((o) => <Other key={o.s} o={o} />)}
        </div>
    );
}

function Other({ o }: { o: SeatView }) {
    return (
        <div className={'blackjack-other' + (o.turn ? ' is-turn' : '')}>
            <span className="blackjack-onm">{o.bot && <Icon name="robot" className="blackjack-bot" />}{o.nm}</span>
            <span className="blackjack-ohands">
                {o.hands.map((h, k) => <span key={k} className="blackjack-oh"><b>{h.total}</b><ResTag h={h} /></span>)}
            </span>
            {o.bet > 0 && <Money c={o.bet} short className="blackjack-obet" />}
        </div>
    );
}

function Mine() {
    const mine = use((s) => s.mine), ph = use((s) => s.ph);
    if (!mine) return null;
    if (!mine.hands.length) {
        if (ph === 'bet' && mine.bet > 0) return <div className="blackjack-placed wk-plate">Your bet <Money c={mine.bet} /></div>;
        return null;
    }
    const n = mine.hands.length;
    return (
        <div className="blackjack-mine">
            {mine.hands.map((h, k) => (
                <div key={k} className={'blackjack-hand' + (h.turn ? ' is-turn' : '') + (h.res ? ' is-done' : '')}>
                    <Hand cards={h.cards} size={n > 1 ? 'md' : 'lg'} total={h.total ? <span className={h.bust ? 'blackjack-busted' : ''}>{h.total}</span> : null} />
                    <div className="blackjack-hbet">
                        <Money c={h.bet} />{h.dbl && <span className="wk-tag wk-tag--sun">Doubled</span>}<ResTag h={h} />
                    </div>
                </div>
            ))}
        </div>
    );
}

function BetPanel() {
    const amt = use((s) => s.amt), max = use((s) => s.betMax), last = use((s) => s.last), touch = useTouch();
    return (
        <div className="blackjack-betpanel cz-plate wk-plate">
            <BetBox value={amt} onChange={(c) => bjActions.setAmt(c)} max={max} compact={touch} />
            <div className="blackjack-betbtns">
                <Button tone="sun" size="lg" keyHint="Enter" disabled={amt < 1 || amt > max} onClick={() => bjActions.bet(amt)}>Bet {fmtC(amt)}</Button>
                {last > 0 && last !== amt && <Button tone="plate" icon="repeat" disabled={last > max} onClick={() => bjActions.repeat()}>Repeat {fmtC(last)}</Button>}
            </div>
        </div>
    );
}

function Actions() {
    const can = use((s) => s.can);
    return (
        <div className="blackjack-acts">
            <Button tone="leaf" size="lg" keyHint="H" disabled={!can.hit} onClick={() => bjActions.move('hit')}>Hit</Button>
            <Button tone="berry" size="lg" keyHint="S" disabled={!can.stand} onClick={() => bjActions.move('stand')}>Stand</Button>
            <Button tone="sun" size="lg" keyHint="D" disabled={!can.double} onClick={() => bjActions.move('double')}>Double</Button>
            <Button tone="grape" size="lg" keyHint="P" disabled={!can.split} onClick={() => bjActions.move('split')}>Split</Button>
        </div>
    );
}

function BannerNow() {
    const b = use((s) => s.banner);
    if (!b) return null;
    return <Banner key={b.key} text={b.text} sub={b.sub} tone={b.tone} />;
}

export function Hud() {
    const open = use((s) => s.open), watching = use((s) => s.watching), seated = use((s) => s.seated), ph = use((s) => s.ph);
    const betMax = use((s) => s.betMax), myTurn = use((s) => s.myTurn), max = use((s) => s.tableMax), warn = use((s) => s.standWarn), touch = useTouch();
    const tut = use((s) => s.tut);
    if (!open) return null;
    return (
        <div className={'blackjack-hud wk' + (touch ? ' is-touch' : '')}>
            <div className="blackjack-top">
                <Wallet />
                {max > 0 && <span className="blackjack-limit wk-plate wk-plate--pill" data-tut="limit">Limit <Money c={max} short /></span>}
            </div>
            <Dealer />
            <Others />
            <BannerNow />
            <div className="blackjack-dock">
                <Mine />
                {seated && ph === 'bet' && betMax >= 1 && <BetPanel />}
                {seated && myTurn && <Actions />}
                <TutorPanel v={tut} now={bjActions.now} onVote={(v) => bjActions.tut(v)} who={DEALER_NAME} className="blackjack-tut" />
                <div className="blackjack-foot">
                    {watching && <span className="blackjack-watch wk-plate wk-plate--pill"><Icon name="watch" tone="sky" />Watching <b>Wobble Blackjack</b></span>}
                    <Button size="sm" tone={warn ? 'berry' : 'plate'} icon="leave" keyHint={watching ? undefined : 'Space'} className="blackjack-stand" data-tut="stand" onClick={() => bjActions.stand()}>
                        {watching ? 'Stop watching' : warn ? 'Again: bet is lost' : 'Stand up'}
                    </Button>
                    <TeachMe v={tut} onVote={(v) => bjActions.tut(v)} due="before the next deal" />
                </div>
            </div>
        </div>
    );
}
