// The Wobble Hold'em HUD, built from the Wobble kit and the casino's pieces: your credits top left, the board and the
// pots at the top, the seats down the right (stacks, bets, what they did, the button, whose turn with a timer), your
// two cards big at the bottom with what they make, the action bar (Fold, Check / Call, Bet / Raise with the bet box
// and pot-size buttons), banners for the winners and a short log. Reads pokerStore; the timer bar reads pokerLive.
// Vivienne's tutorial shows in the dock between hands; Teach me sits under Stand up.

import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import { Icon } from '../../icons/Icon';
import { hudStore } from '../../state/hud';
import { fmtC } from '../../state/credits';
import { Banner, BetBox, Money, PlayingCard, Timer, Wallet } from '../casinokit/ui';
import { TeachMe, TutorPanel } from '../casinokit/tutor';
import { pokerActions, pokerClock, pokerLive, pokerStore, type MyTurn, type PokerHud, type SeatRow } from './store';
import './hud.css';

const use = <T,>(f: (s: PokerHud) => T): T => useStore(pokerStore, f);
const useTouch = (): boolean => useStore(hudStore, (s) => s.touch);

/** the timer bar for seat s while it's their turn, redrawn about ten times a second */
function TurnTimer({ s }: { s: number }) {
    const [left, setLeft] = useState(pokerLive.left);
    useEffect(() => {
        let raf = 0, last = 0;
        const tick = (t: number) => {
            raf = requestAnimationFrame(tick);
            if (t - last < 100) return;
            last = t;
            setLeft(pokerLive.turn === s ? pokerLive.left : 0);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [s]);
    return <Timer left={left} total={pokerLive.total} />;
}

const Key = ({ k }: { k: string }) => (useTouch() ? null : <kbd className="wk-key wk-key--sm poker-key">{k}</kbd>);

function Board() {
    const board = use((s) => s.board), pots = use((s) => s.pots), best = use((s) => s.best), status = use((s) => s.status), blinds = use((s) => s.blinds);
    const lit = best.length ? new Set(best) : null;
    const total = pots.reduce((t, p) => t + p, 0);
    return (
        <div className="poker-top">
            <div className="poker-board wk-plate cz-plate" data-tut="board">
                <div className="poker-cards">
                    {[0, 1, 2, 3, 4].map((k) => board[k] !== undefined
                        ? <PlayingCard key={k} c={board[k]!} size="sm" dim={!!lit && !lit.has(board[k]!)} className="poker-bc" />
                        : <span key={k} className="poker-slot" aria-hidden="true" />)}
                </div>
                <div className="poker-pots">
                    {pots.length > 1
                        ? pots.map((p, i) => <span key={i} className="poker-pot"><span className="wk-label">{i ? `Side ${i}` : 'Main'}</span><Money c={p} /></span>)
                        : <span className="poker-pot"><span className="wk-label">Pot</span><Money c={total} /></span>}
                    <span className="poker-blinds wk-label">Blinds {fmtC(blinds[0])} / {fmtC(blinds[1])}</span>
                </div>
            </div>
            {status && <div className="poker-status wk-plate wk-plate--pill">{status}</div>}
        </div>
    );
}

function Seat({ r }: { r: SeatRow }) {
    return (
        <div className={'poker-seat' + (r.turn ? ' is-turn' : '') + (r.fold ? ' is-fold' : '') + (r.me ? ' is-me' : '') + (r.won ? ' is-won' : '') + (r.waiting || r.out ? ' is-wait' : '')}>
            <div className="poker-seat__row">
                {r.btn ? <b className="poker-btn" title="Dealer button">D</b> : <span className="poker-btn is-none" />}
                <span className="poker-seat__nm">{r.me ? 'You' : r.nm}{r.bot && <Icon name="robot" className="poker-bot" />}</span>
                <Money c={r.stack} short className="poker-seat__st" />
            </div>
            <div className="poker-seat__row poker-seat__sub">
                {r.won ? <span className="wk-tag wk-tag--sun">won {fmtC(r.won)}</span>
                    : r.out ? <span className="wk-tag">out</span>
                        : r.waiting ? <span className="wk-tag">next hand</span>
                            : r.last ? <span className={'wk-tag poker-last' + (r.allIn ? ' is-all' : r.fold ? ' is-fold' : '')}>{r.last}</span> : <span />}
                {r.bet > 0 && <span className="poker-bet"><i className="poker-chip" aria-hidden="true" /><Money c={r.bet} /></span>}
            </div>
            {r.turn && <TurnTimer s={r.s} />}
        </div>
    );
}

function Seats() {
    const seats = use((s) => s.seats);
    if (!seats.length) return null;
    return <div className="poker-seats wk-plate cz-plate" aria-label="Players" data-tut="seats">{seats.map((r) => <Seat key={r.s} r={r} />)}</div>;
}

/** the raise box: the exact amount, or a share of the pot */
function RaiseBox({ t }: { t: MyTurn }) {
    const raiseTo = use((s) => s.raiseTo);
    const to = (f: number) => {
        const call = Math.max(0, t.cur - t.bet);
        return Math.max(t.minTo, Math.min(t.maxTo, Math.round(t.cur + (t.pot + call) * f)));
    };
    const set = (c: number) => pokerActions.setRaise(Math.max(t.minTo, Math.min(t.maxTo, c)));
    return (
        <div className="poker-raise wk-plate cz-plate">
            <div className="poker-presets">
                <button type="button" className="wk-btn wk-btn--sm wk-btn--plate" onClick={() => set(to(0.5))}>½ pot</button>
                <button type="button" className="wk-btn wk-btn--sm wk-btn--plate" onClick={() => set(to(0.75))}>¾ pot</button>
                <button type="button" className="wk-btn wk-btn--sm wk-btn--plate" onClick={() => set(to(1))}>Pot</button>
                <button type="button" className="wk-btn wk-btn--sm wk-btn--berry" onClick={() => set(t.maxTo)}>All in</button>
            </div>
            <BetBox value={raiseTo} onChange={(c) => pokerActions.setRaise(c)} min={t.minTo} max={t.maxTo} label={t.cur > 0 ? 'Raise to' : 'Bet'} compact />
        </div>
    );
}

function Actions() {
    const t = use((s) => s.turn), raiseTo = use((s) => s.raiseTo);
    if (!t) return null;
    const amt = Math.max(t.minTo, Math.min(t.maxTo, raiseTo || t.minTo));
    const shove = amt >= t.maxTo;
    return (
        <div className="poker-acts">
            {t.canRaise && <RaiseBox t={t} />}
            <div className="poker-bar">
                <button type="button" id="pokerFold" className="wk-btn wk-btn--lg poker-fold" onClick={() => pokerActions.fold()}>Fold<Key k="F" /></button>
                <button type="button" id="pokerCall" className="wk-btn wk-btn--lg wk-btn--sky poker-call" onClick={() => pokerActions.checkCall()}>
                    {t.canCheck ? 'Check' : t.toCall >= t.maxTo - t.bet ? <>All in <Money c={t.toCall} /></> : <>Call <Money c={t.toCall} /></>}<Key k="C" />
                </button>
                {t.canRaise && (
                    <button type="button" id="pokerRaise" className="wk-btn wk-btn--lg wk-btn--sun poker-raisebtn" onClick={() => pokerActions.raise(amt)}>
                        {shove ? 'All in' : t.cur > 0 ? 'Raise to' : 'Bet'} <Money c={amt} /><Key k="R" />
                    </button>
                )}
            </div>
        </div>
    );
}

function Mine() {
    const hole = use((s) => s.hole), name = use((s) => s.handName), best = use((s) => s.best), my = use((s) => !!s.turn), rebuy = use((s) => s.rebuy);
    const lit = best.length ? new Set(best) : null;
    if (rebuy) {
        return (
            <div className="poker-rebuy wk-plate cz-plate">
                {rebuy === 'can'
                    ? <><span>Out of chips.</span><button type="button" id="pokerRebuy" className="wk-btn wk-btn--sun" onClick={() => pokerActions.rebuy()}>Rebuy</button></>
                    : <span>Out of credits: swap some Wobux at the cashier, then sit down again.</span>}
            </div>
        );
    }
    if (hole.length !== 2) return null;
    return (
        <div className={'poker-mine' + (my ? ' is-turn' : '')} data-tut="mine">
            <div className="poker-hole">{hole.map((c) => <PlayingCard key={c} c={c} size="lg" dim={!!lit && !lit.has(c)} />)}</div>
            {name && <div className="poker-hand">{name}</div>}
        </div>
    );
}

function Log() {
    const log = use((s) => s.log), touch = useTouch();
    if (touch) return null;
    return <div className="poker-log">{log.slice(-5).map((l) => <div key={l.id} className="wk-plate wk-plate--light">{l.text}</div>)}</div>;
}

function Corner() {
    const watching = use((s) => s.watching), seated = use((s) => s.seated), tut = use((s) => s.tut), touch = useTouch();
    return (
        <div className="poker-corner">
            <Wallet />
            <button type="button" id="pokerStand" className="wk-btn wk-btn--sm wk-btn--plate poker-stand" data-tut="stand" onClick={() => pokerActions.stand()}>
                <Icon name="leave" />{watching ? 'Stop watching' : seated ? 'Stand up' : 'Leave'}{!touch && <kbd className="wk-key wk-key--sm">Space</kbd>}
            </button>
            <TeachMe v={tut} onVote={(v) => pokerActions.tut(v)} due="after this hand" className="poker-teach is-corner" />
        </div>
    );
}

function Hints() {
    const touch = useTouch(), t = use((s) => s.turn);
    if (touch || !t) return null;
    return (
        <div className="poker-hint wk-plate wk-plate--light">
            <kbd className="wk-key wk-key--sm">F</kbd> fold · <kbd className="wk-key wk-key--sm">C</kbd> check / call · <kbd className="wk-key wk-key--sm">R</kbd> {t.cur > 0 ? 'raise' : 'bet'} · <kbd className="wk-key wk-key--sm">A</kbd> all in (twice)
        </div>
    );
}

function Banners() {
    const b = use((s) => s.banner);
    return b ? <Banner key={b.key} text={b.text} sub={b.sub} tone={b.tone} /> : null;
}

export function Hud() {
    const open = use((s) => s.open), watching = use((s) => s.watching), wait = use((s) => s.wait), tut = use((s) => s.tut), myTurn = use((s) => !!s.turn), touch = useTouch();
    if (!open) return null;
    return (
        <div className={'poker-hud wk' + (touch ? ' is-touch' : '') + (watching ? ' is-watching' : '')}>
            <Corner />
            <Board />
            <Seats />
            <Banners />
            {wait && <div className="poker-wait wk-plate wk-plate--pill">Taking over the table…</div>}
            <Log />
            <div className="poker-dock">
                {!watching && <><Mine /><Actions /><Hints /></>}
                {!myTurn && <TeachMe v={tut} onVote={(v) => pokerActions.tut(v)} due="after this hand" className="poker-teach is-dock" />}
                <TutorPanel v={tut} now={pokerClock.now} onVote={(v) => pokerActions.tut(v)} who="Vivienne" className="poker-tut" />
            </div>
        </div>
    );
}
