// Wobble Chess's HUD in the Wobble kit's toy look: whose turn it is (top), a card for each player with their clock
// and the pieces they've taken, the buttons (2D / 3D, offer a draw, resign, leave) with a short move list, the
// promotion picker, a draw offer to answer and the result card. In 2D it also draws the board itself: a grid of
// squares with our own SVG pieces, tap a piece and then a square. Reads chessStore; the clocks tick in their own
// animation-frame loop from chessClocks.

import { useEffect, useRef, useState, type ReactElement } from 'react';
import { useStore } from 'zustand';
import { Icon } from '../../icons/Icon';
import i_cube from '@phosphor-icons/core/fill/cube-fill.svg?raw';
import i_flat from '@phosphor-icons/core/fill/square-half-fill.svg?raw';
import i_flag from '@phosphor-icons/core/fill/flag-fill.svg?raw';
import i_hand from '@phosphor-icons/core/fill/handshake-fill.svg?raw';
import { Glyph, PIECE_NAMES } from './glyphs';
import { BISHOP, BLACK_BIT, KNIGHT, QUEEN, ROOK, type Color } from './rules';
import { chessActions, chessClocks, chessStore, type ChessHud } from './store';
import './hud.css';

const use = <T,>(f: (s: ChessHud) => T): T => useStore(chessStore, f);
const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');
const FILES = 'abcdefgh';

const fmt = (ms: number): string => {
    const s = Math.max(0, ms) / 1000;
    if (s < 10) return s.toFixed(1);
    const whole = Math.ceil(s);
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
};

/** a clock that ticks without re-rendering the HUD */
function Clock({ c }: { c: Color }) {
    const ref = useRef<HTMLSpanElement>(null);
    const box = useRef<HTMLDivElement>(null);
    useEffect(() => {
        let raf = 0;
        const tick = () => {
            const ms = chessClocks[c];
            if (ref.current) ref.current.textContent = fmt(ms);
            box.current?.classList.toggle('is-on', chessClocks.running === c);
            box.current?.classList.toggle('is-low', ms < 20000);
            raf = requestAnimationFrame(tick);
        };
        tick();
        return () => cancelAnimationFrame(raf);
    }, [c]);
    return <div className="chess-clock" ref={box}><Icon name="timer" tone="flat" size="sm" /><span ref={ref} /></div>;
}

function Player({ c, at }: { c: Color; at: 'top' | 'bottom' }) {
    const card = use((s) => (c === 'w' ? s.white : s.black));
    const turn = use((s) => s.turn), over = use((s) => !!s.result), clock = use((s) => s.clock), me = use((s) => s.me);
    const theirs = c === 'w' ? BLACK_BIT : 0;
    return (
        <div className={cx('chess-player wk-plate', `is-${at}`, turn === c && !over && 'is-turn')}>
            <div className="chess-player__row">
                <span className={cx('chess-dot', c === 'w' ? 'is-w' : 'is-b')} />
                <span className="chess-player__name">{card.name}{me === c && <em> (you)</em>}</span>
                {clock && <Clock c={c} />}
            </div>
            <div className="chess-taken">
                {card.taken.map((k, i) => <Glyph key={i} p={k | theirs} />)}
                {card.lead > 0 && <span className="chess-lead">+{card.lead}</span>}
            </div>
        </div>
    );
}

function Square({ sq, flip }: { sq: number; flip: boolean }) {
    const p = use((s) => s.board[sq]!);
    const sel = use((s) => s.selected === sq), target = use((s) => s.targets.includes(sq));
    const last = use((s) => !!s.last && (s.last[0] === sq || s.last[1] === sq)), landed = use((s) => (s.last && s.last[1] === sq ? s.ply : 0));
    const check = use((s) => s.check === sq);
    const f = sq & 7, r = sq >> 3;
    const light = (f + r) % 2 === 1;
    const edgeRank = flip ? f === 7 : f === 0, edgeFile = flip ? r === 7 : r === 0;
    return (
        <button type="button" className={cx('chess-sq', light ? 'is-light' : 'is-dark', last && 'is-last', sel && 'is-sel', check && 'is-check', target && (p ? 'is-hit' : 'is-dot'))}
            aria-label={FILES[f]! + (r + 1)} onPointerDown={(e) => { e.preventDefault(); chessActions.tap(sq); }}>
            {edgeRank && <span className="chess-coord is-rank">{r + 1}</span>}
            {edgeFile && <span className="chess-coord is-file">{FILES[f]}</span>}
            {p ? <Glyph key={landed} p={p} className={landed ? 'is-landed' : undefined} /> : null}
        </button>
    );
}

function Board2D() {
    const bottom = use((s) => s.bottom);
    const flip = bottom === 'b';
    const order: number[] = [];
    for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
        const r = flip ? row : 7 - row, f = flip ? 7 - col : col;
        order.push(r * 8 + f);
    }
    return (
        <div className="chess-stage">
            <div className="chess-board2d">
                <div className="chess-grid">{order.map((sq) => <Square key={sq} sq={sq} flip={flip} />)}</div>
            </div>
        </div>
    );
}

function Moves() {
    const moves = use((s) => s.moves);
    const list = useRef<HTMLOListElement>(null);
    useEffect(() => { const el = list.current; if (el) el.scrollTop = el.scrollHeight; }, [moves.length]);
    const pairs: [string, string | undefined][] = [];
    for (let i = 0; i < moves.length; i += 2) pairs.push([moves[i]!, moves[i + 1]]);
    return (
        <ol className="chess-moves wk-plate" ref={list}>
            {pairs.length === 0 && <li className="is-empty">No moves yet</li>}
            {pairs.map(([w, b], i) => <li key={i}><span className="n">{i + 1}.</span><span>{w}</span><span>{b ?? ''}</span></li>)}
        </ol>
    );
}

function Buttons() {
    const view = use((s) => s.view), me = use((s) => s.me), over = use((s) => !!s.result), canOffer = use((s) => s.canOffer), draw = use((s) => s.draw);
    const [sure, setSure] = useState<'resign' | 'leave' | null>(null);
    useEffect(() => { if (!sure) return; const t = setTimeout(() => setSure(null), 3000); return () => clearTimeout(t); }, [sure]);
    const twice = (what: 'resign' | 'leave', act: () => void) => () => { if (sure === what) { setSure(null); act(); } else setSure(what); };
    return (
        <div className="chess-btns">
            <button type="button" className="wk-btn wk-btn--sky chess-btn" onClick={() => chessActions.toggleView()} title="Switch between the 2D and the 3D board (V)">
                <Icon raw={view === '3d' ? i_flat : i_cube} /><span>{view === '3d' ? '2D' : '3D'}</span>
            </button>
            {me && !over && <>
                <button type="button" className="wk-btn wk-btn--leaf chess-btn" disabled={!canOffer} onClick={() => chessActions.offerDraw()} title="Offer a draw">
                    <Icon raw={i_hand} /><span>{draw === 'out' ? 'Offered' : 'Draw'}</span>
                </button>
                <button type="button" className={cx('wk-btn wk-btn--tang chess-btn', sure === 'resign' && 'is-sure')} onClick={twice('resign', chessActions.resign)} title="Resign this game">
                    <Icon raw={i_flag} /><span>{sure === 'resign' ? 'Sure?' : 'Resign'}</span>
                </button>
            </>}
            <button type="button" className={cx('wk-btn wk-btn--berry chess-btn', sure === 'leave' && 'is-sure')} onClick={me && !over ? twice('leave', chessActions.leave) : () => chessActions.leave()} title="Leave the game">
                <Icon name="leave" /><span>{sure === 'leave' ? 'Sure?' : 'Leave'}</span>
            </button>
        </div>
    );
}

function Promo() {
    const promo = use((s) => s.promo), me = use((s) => s.me);
    if (!promo || !me) return null;
    const bit = me === 'b' ? BLACK_BIT : 0;
    return (
        <div className="chess-center">
            <div className="chess-pop wk-panel">
                <div className="wk-title wk-title--sm wk-title--sun">Promote to</div>
                <div className="chess-promo">
                    {[QUEEN, ROOK, BISHOP, KNIGHT].map((k) => (
                        <button type="button" key={k} className="wk-btn wk-btn--paper chess-promo__btn" onClick={() => chessActions.promote(k)} aria-label={PIECE_NAMES[k]}>
                            <Glyph p={k | bit} /><span>{PIECE_NAMES[k]}</span>
                        </button>
                    ))}
                </div>
                <button type="button" className="wk-btn wk-btn--sm" onClick={() => chessActions.cancelPromo()}>Cancel</button>
            </div>
        </div>
    );
}

function DrawOffer() {
    const draw = use((s) => s.draw), result = use((s) => s.result);
    const other = use((s) => (s.me === 'w' ? s.black.name : s.white.name));
    if (draw !== 'in' || result) return null;
    return (
        <div className="chess-offer wk-plate">
            <Icon raw={i_hand} tone="leaf" />
            <span><b>{other}</b> offers a draw</span>
            <button type="button" className="wk-btn wk-btn--sm wk-btn--leaf" onClick={() => chessActions.answerDraw(true)}>Accept</button>
            <button type="button" className="wk-btn wk-btn--sm wk-btn--berry" onClick={() => chessActions.answerDraw(false)}>No</button>
        </div>
    );
}

function ResultCard() {
    const r = use((s) => s.result), online = use((s) => s.online), backIn = use((s) => s.backIn), watching = use((s) => s.watching);
    const [hidden, setHidden] = useState(false);
    useEffect(() => { setHidden(false); }, [r]);
    if (!r) return null;
    if (hidden) return <button type="button" className="wk-btn wk-btn--sun chess-reshow" onClick={() => setHidden(false)}><Icon name="trophy" /><span>Result</span></button>;
    const tone = r.tone === 'win' ? 'sun' : r.tone === 'lose' ? 'berry' : 'sky';
    return (
        <div className="chess-center">
            <div className="chess-pop chess-result wk-panel">
                <div className={`wk-title wk-title--md wk-title--${tone}`}>{r.title}</div>
                <p className="chess-result__sub">{r.sub}</p>
                {online
                    ? <p className="chess-result__back wk-muted">Back to the lobby in {backIn}…</p>
                    : null}
                <div className="chess-result__row">
                    {!online && <button type="button" className="wk-btn wk-btn--sun" onClick={() => chessActions.again()}><Icon name="repeat" /><span>Play again</span></button>}
                    <button type="button" className="wk-btn" onClick={() => setHidden(true)}><Icon name="search" /><span>See the board</span></button>
                    <button type="button" className="wk-btn wk-btn--berry" onClick={() => chessActions.leave()}><Icon name={online && !watching ? 'leave' : 'home'} /><span>{online ? 'Leave' : 'Back to town'}</span></button>
                </div>
            </div>
        </div>
    );
}

export function Hud(): ReactElement {
    const view = use((s) => s.view), bottom = use((s) => s.bottom), status = use((s) => s.status), watching = use((s) => s.watching);
    const top: Color = bottom === 'w' ? 'b' : 'w';
    return (
        <div className={cx('chess-hud', `is-${view}`)}>
            {view === '2d' && <Board2D />}
            <div className="chess-status wk-plate wk-plate--pill">{watching && <Icon name="watch" tone="sky" size="sm" />}<span>{status}</span></div>
            <Player c={top} at="top" />
            <Player c={bottom} at="bottom" />
            <div className="chess-side">
                <Buttons />
                <Moves />
            </div>
            <DrawOffer />
            <Promo />
            <ResultCard />
        </div>
    );
}
