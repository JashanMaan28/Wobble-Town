// The Wobble Roulette HUD, built from the Wobble kit and the casino kit's pieces: your credits top left, the round's
// status with the countdown and the last numbers top centre, who's at the table top right, the big result in the
// middle, and at the bottom the betting board (click a number, a line, a crossing or an edge; everyone's chips show on
// it in their colours) over the chip chooser and the buttons. While the wheel spins the board slides down out of the
// way. Reads rouletteStore; the countdown comes from rouletteLive in an animation frame.
// Marco's tutorial takes the controls' place while it runs (no bets then); Teach me sits in the status plate.

import { useEffect, useRef, useState, type MouseEvent as RMouseEvent, type PointerEvent as RPointerEvent } from 'react';
import { useStore } from 'zustand';
import { Icon } from '../../icons/Icon';
import { hudStore } from '../../state/hud';
import { fmtC } from '../../state/credits';
import { Button } from '../../ui/kit/Button';
import { Banner, BetBox, Money, Timer, Wallet } from '../casinokit/ui';
import { TeachMe, TutorPanel } from '../casinokit/tutor';
import { BOARD_H, BOARD_W, BOXES, hitTest, spotOf, spread } from './board';
import { SEAT_COLS, SEAT_NAMES } from './geo';
import { betDef, betName, colourOf } from './rules';
import { rouletteActions, rouletteClock, rouletteLive, rouletteStore, type BoardChip, type RouletteHud } from './store';
import './hud.css';

const use = <T,>(f: (s: RouletteHud) => T): T => useStore(rouletteStore, f);
const useTouch = (): boolean => useStore(hudStore, (s) => s.touch);

/** svg units to one board unit, and the margin round the board (chips on the edge stick out) */
const U = 100, M = 24;
const VB = `${-M} ${-M} ${BOARD_W * U + M * 2} ${BOARD_H * U + M * 2}`;

/** an amount on a chip: 5¢, 2.50, 25, 1.5K, 2M */
function short(c: number): string {
    if (c < 100) return `${c}¢`;
    const w = c / 100;
    if (w >= 1e6) return `${+(w / 1e6).toFixed(w >= 1e7 ? 0 : 1)}M`;
    if (w >= 1e3) return `${+(w / 1e3).toFixed(w >= 1e4 ? 0 : 1)}K`;
    return String(+w.toFixed(2));
}

const toneOf = (n: number): 'berry' | 'grape' | 'leaf' => (colourOf(n) === 'red' ? 'berry' : colourOf(n) === 'black' ? 'grape' : 'leaf');

/** one number from the history, in its colour */
const Num = ({ n, big }: { n: number; big?: boolean }) => <span className={`roulette-num is-${colourOf(n)}${big ? ' is-big' : ''}`}>{n}</span>;

function Chips({ chips }: { chips: BoardChip[] }) {
    // piles of several players on one spot spread apart, as on the felt
    const by = new Map<string, number[]>();
    for (const c of chips) { const l = by.get(c.key); if (l) l.push(c.s); else by.set(c.key, [c.s]); }
    return (
        <g className="roulette-chips">
            {chips.map((c) => {
                const p = spotOf(c.key), who = by.get(c.key)!;
                if (!p) return null;
                const d = spread(who.indexOf(c.s), who.length, 0.2);
                const x = (p.u + d.u) * U, y = (p.v + d.v) * U;
                return (
                    <g key={c.s + '|' + c.key} className={'roulette-chip' + (c.me ? ' is-me' : '')} transform={`translate(${x} ${y})`}>
                        <circle r={25} fill={SEAT_COLS[c.s]} />
                        <circle r={17} className="roulette-chip__ring" />
                        <text y={1}>{short(c.c)}</text>
                    </g>
                );
            })}
        </g>
    );
}

function Board() {
    const chips = use((s) => s.chips), canBet = use((s) => s.canBet), remove = use((s) => s.remove), win = use((s) => s.win), touch = useTouch();
    const [hover, setHover] = useState<string | null>(null);
    const svg = useRef<SVGSVGElement>(null);
    const keyAt = (e: { clientX: number; clientY: number }): string | null => {
        const el = svg.current;
        if (!el) return null;
        const r = el.getBoundingClientRect(), w = BOARD_W * U + M * 2, h = BOARD_H * U + M * 2;
        return hitTest(((e.clientX - r.left) / r.width * w - M) / U, ((e.clientY - r.top) / r.height * h - M) / U);
    };
    const move = (e: RPointerEvent<SVGSVGElement>) => { const k = keyAt(e); if (k !== hover) setHover(k); };
    const click = (e: RMouseEvent<SVGSVGElement>) => {
        const k = keyAt(e);
        if (!k || !canBet) return;
        if (remove) rouletteActions.take(k); else rouletteActions.place(k);
    };
    const context = (e: RMouseEvent<SVGSVGElement>) => {
        e.preventDefault();
        const k = keyAt(e);
        if (k && canBet) rouletteActions.take(k);
    };
    const cover = hover ? betDef(hover)?.nums ?? [] : [];
    const hs = hover ? spotOf(hover) : null;
    return (
        <div className="roulette-boardwrap" data-tut="board">
            <svg ref={svg} className={'roulette-board' + (canBet ? ' is-live' : '') + (remove ? ' is-remove' : '')} viewBox={VB} aria-label="The betting layout"
                onPointerMove={move} onPointerDown={move} onPointerLeave={() => setHover(null)} onClick={click} onContextMenu={context}>
                <rect className="roulette-felt" x={-M} y={-M} width={BOARD_W * U + M * 2} height={BOARD_H * U + M * 2} rx={28} />
                {BOXES.map((b) => {
                    const x = b.u0 * U, y = b.v0 * U, w = (b.u1 - b.u0) * U, h = (b.v1 - b.v0) * U, num = b.key.startsWith('n');
                    const lit = hover !== null && (b.key === hover || (num && cover.includes(Number(b.key.slice(1)))));
                    const won = win !== null && b.key === 'n' + win;
                    return (
                        <g key={b.key} className={'roulette-box' + (num ? ` is-${b.tone}` : '') + (lit ? ' is-lit' : '') + (won ? ' is-win' : '')}>
                            {b.key === 'n0'
                                ? <path d={`M${x + w} ${y} H${x + w * 0.35} L${x} ${y + h / 2} L${x + w * 0.35} ${y + h} H${x + w} Z`} />
                                : <rect x={x} y={y} width={w} height={h} />}
                            {b.key === 'red' || b.key === 'black'
                                ? <path className={'roulette-dia is-' + b.key} d={`M${x + w / 2} ${y + h * 0.16} L${x + w * 0.75} ${y + h / 2} L${x + w / 2} ${y + h * 0.84} L${x + w * 0.25} ${y + h / 2} Z`} />
                                : <text x={x + w / 2} y={y + h / 2 + 2} className={num ? 'roulette-n' : 'roulette-t'} transform={b.key === 'n0' ? `rotate(-90 ${x + w / 2} ${y + h / 2})` : undefined}>{b.text}</text>}
                        </g>
                    );
                })}
                <Chips chips={chips} />
                {hs && canBet && !touch && <circle className={'roulette-ghost' + (remove ? ' is-remove' : '')} cx={hs.u * U} cy={hs.v * U} r={22} />}
            </svg>
            <div className="roulette-hoverline">{hover ? <>{betName(hover)} · pays {betDef(hover)!.pays} to 1</> : canBet ? (touch ? 'Tap a number, a line or a crossing to bet' : 'Click to bet · right-click to take off') : ' '}</div>
        </div>
    );
}

function Countdown() {
    const on = use((s) => s.timer);
    const [left, setLeft] = useState(0);
    useEffect(() => {
        if (!on) return;
        let raf = 0, shown = -1;
        const tick = () => {
            raf = requestAnimationFrame(tick);
            const l = Math.round(rouletteLive.left * 10) / 10;
            if (l !== shown) { shown = l; setLeft(l); }
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [on]);
    if (!on) return null;
    return (
        <div className={'roulette-count' + (left <= 5 ? ' is-low' : '')}>
            <b className="roulette-secs">{Math.ceil(left)}</b>
            <Timer left={left} total={rouletteLive.total} />
        </div>
    );
}

function Status() {
    const ph = use((s) => s.ph), timer = use((s) => s.timer), win = use((s) => s.win), hist = use((s) => s.hist), seat = use((s) => s.seat);
    const full = use((s) => s.full), watching = use((s) => s.watching), tut = use((s) => s.tut);
    let line: string;
    if (ph === 'wait' || (seat < 0 && !full && !watching && ph === 'bet')) line = 'Finding you a seat…';
    else if (tut.on) line = 'Lesson time! Bets wait';
    else if (ph === 'bet') line = timer ? 'Place your bets' : 'Place your bets · the clock starts with the first chip';
    else if (ph === 'spin') line = 'No more bets';
    else line = win !== null ? `${win} ${colourOf(win)}` : 'The ball has landed';
    return (
        <div className="roulette-status wk-plate cz-plate" data-tut="status">
            <div className="roulette-status__top">
                <span className={'roulette-phase' + (ph === 'spin' ? ' is-spin' : '')}>{line}</span>
                <Countdown />
            </div>
            {(hist.length > 0 || (tut.seated && !tut.on)) && (
                <div className="roulette-status__foot">
                    {hist.length > 0 && (
                        <div className="roulette-hist" aria-label="Last numbers">
                            <span className="wk-label">Last</span>
                            {hist.map((n, i) => <Num key={hist.length - i} n={n} big={i === 0} />)}
                        </div>
                    )}
                    <TeachMe v={tut} onVote={(v) => rouletteActions.tut(v)} due="before the next spin" className="roulette-teach" />
                </div>
            )}
        </div>
    );
}

function Seats() {
    const seats = use((s) => s.seats), ph = use((s) => s.ph);
    if (!seats.length) return null;
    return (
        <div className="roulette-seats" data-tut="seats">
            {seats.map((t) => (
                <div key={t.s} className={'roulette-seat wk-plate wk-plate--light' + (t.me ? ' is-me' : '')} style={{ ['--seat' as string]: SEAT_COLS[t.s] }}>
                    <i className="roulette-dot" title={SEAT_NAMES[t.s]} />
                    <span className="roulette-seat__nm">{t.nm}{t.me ? ' (you)' : ''}</span>
                    <Money c={t.stack} short className="roulette-seat__st" />
                    {t.on > 0 && <span className="roulette-seat__on">on <Money c={t.on} short /></span>}
                    {ph === 'bet' && t.go && <Icon name="check" tone="leaf" className="roulette-seat__go" label="Ready to spin" />}
                </div>
            ))}
        </div>
    );
}

function Result() {
    const r = use((s) => s.result);
    if (!r) return null;
    const sub = r.bet > 0 ? (r.ret > 0 ? <>You win <Money c={r.ret} /></> : <>You lose <Money c={-r.bet} /></>) : undefined;
    return (
        <div key={r.key} className="roulette-result">
            <Banner text={`${r.n} ${r.n === 0 ? 'zero' : colourOf(r.n)}`} tone={toneOf(r.n)} sub={sub} />
        </div>
    );
}

function Note() {
    const n = use((s) => s.note);
    if (!n) return null;
    return <div key={n.key} className="roulette-note wk-plate wk-plate--pill" role="status">{n.text}</div>;
}

function Controls() {
    const chip = use((s) => s.chip), stack = use((s) => s.stack), mine = use((s) => s.mine), max = use((s) => s.max), table = use((s) => s.table);
    const canBet = use((s) => s.canBet), canUndo = use((s) => s.canUndo), rebet = use((s) => s.rebet), remove = use((s) => s.remove);
    const went = use((s) => s.went), ready = use((s) => s.ready), seated = use((s) => s.seated), hidden = use((s) => s.hidden);
    const room = Math.max(1, Math.min(max || chip, stack + mine));
    return (
        <div className="roulette-controls">
            <div className="roulette-chipbox wk-plate cz-plate">
                <BetBox value={chip} onChange={(c) => rouletteActions.setChip(c)} min={1} max={room} label="Chip" disabled={!canBet} compact />
            </div>
            <div className="roulette-side">
                <div className="roulette-totals wk-plate cz-plate">
                    <span><span className="wk-label">Your bets</span><Money c={mine} /></span>
                    <span><span className="wk-label">Table</span><Money c={table} short /></span>
                    <span><span className="wk-label">Max</span><Money c={max} short /></span>
                </div>
                <div className="roulette-btns">
                    <Button size="sm" tone="plate" icon="back" keyHint="Z" disabled={!canUndo} onClick={() => rouletteActions.undo()}>Undo</Button>
                    <Button size="sm" tone="plate" icon="trash" keyHint="C" disabled={!canBet || mine === 0} onClick={() => rouletteActions.clear()}>Clear</Button>
                    <Button size="sm" tone="plate" icon="repeat" keyHint="R" disabled={!canBet || !rebet} onClick={() => rouletteActions.rebet()} title={rebet ? `Last round's bets again: ${fmtC(rebet)}` : undefined}>Rebet</Button>
                    <Button size="sm" tone="plate" keyHint="X" disabled={!canBet || !rebet} onClick={() => rouletteActions.double()} title={rebet ? `Last round's bets doubled: ${fmtC(rebet * 2)}` : undefined}>Double</Button>
                    <Button size="sm" tone={remove ? 'berry' : 'plate'} icon="minus" on={remove} disabled={!canBet} onClick={() => rouletteActions.toggleRemove()} aria-pressed={remove}>Remove</Button>
                    <Button size="sm" tone="plate" icon={hidden ? 'up' : 'down'} keyHint="B" onClick={() => rouletteActions.toggleBoard()}>Board</Button>
                </div>
                <div className="roulette-go">
                    <Button tone="sun" icon="spin" keyHint="Enter" disabled={!canBet || went || table === 0} onClick={() => rouletteActions.spin()} className="roulette-spin">
                        {went ? `Waiting ${ready}/${seated}` : 'Spin'}
                    </Button>
                    <Button size="sm" tone="plate" icon="leave" keyHint="Space" onClick={() => rouletteActions.stand()}>Stand up</Button>
                </div>
            </div>
        </div>
    );
}

function Watching() {
    const full = use((s) => s.full), watching = use((s) => s.watching);
    return (
        <div className="roulette-watch wk-plate wk-plate--pill">
            <span><Icon name="watch" tone="sky" />{watching ? <>Watching <b>Wobble Roulette</b></> : full ? 'The table is full: you\'ll sit down when a chair is free' : 'Finding you a seat…'}</span>
            <Button size="sm" tone="berry" onClick={() => rouletteActions.stand()}>{watching ? 'Stop watching' : 'Leave'}</Button>
        </div>
    );
}

export function Hud() {
    const open = use((s) => s.open), seat = use((s) => s.seat), away = use((s) => s.away), hidden = use((s) => s.hidden), ph = use((s) => s.ph), touch = useTouch();
    const tut = use((s) => s.tut), watching = use((s) => s.watching);
    if (!open) return null;
    const seated = seat >= 0;
    // the lesson keeps the dock up even if the board was hidden (it's in the dock)
    const off = away || (hidden && !tut.on);
    return (
        <div className={'roulette-hud wk' + (touch ? ' is-touch' : '')}>
            <div className="roulette-top">
                <Wallet className="roulette-wallet" />
                <Status />
                <Seats />
            </div>
            <Result />
            <div className={'roulette-dock' + (off ? ' is-away' : '') + (seated ? '' : ' is-watching')}>
                <div className="roulette-main">
                    <Note />
                    <Board />
                </div>
                {tut.on
                    ? <TutorPanel v={tut} now={rouletteClock.now} onVote={(v) => rouletteActions.tut(v)} who="Marco" className="roulette-tut">
                        <Button size="sm" tone={seated ? 'plate' : 'berry'} icon="leave" keyHint={seated ? 'Space' : undefined} onClick={() => rouletteActions.stand()}>
                            {seated ? 'Stand up' : watching ? 'Stop watching' : 'Leave'}
                        </Button>
                    </TutorPanel>
                    : seated ? <Controls /> : <Watching />}
            </div>
            {off && seated && (
                <Button size="sm" tone="plate" icon="up" className="roulette-peek" onClick={() => { if (hidden) rouletteActions.toggleBoard(); }} disabled={away && !hidden}>
                    {away && !hidden ? (ph === 'spin' ? 'Spinning…' : 'Paying out…') : 'Show board'}
                </Button>
            )}
        </div>
    );
}
