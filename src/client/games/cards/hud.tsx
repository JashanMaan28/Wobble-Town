// The Wobble Bluff HUD, built from the Wobble kit: a dock at the bottom centre (the table status plate, your
// hand as chunky cartoon cards, Play / BLUFF! / Stand up), badges floating over everyone else at the table, the big
// banners in the middle, the Jelly Dial up close, the log, and the results card.
// Reads cardsStore; the timer bar and the badge positions come from cardsLive in one animation-frame loop.
// Coco's tutorial shows at the top centre while it runs; Teach me sits by Stand up.

import { useEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { Icon as Ico } from '../../icons/Icon';
import { ICONS } from '../../icons/core';
import { hudStore } from '../../state/hud';
import { TeachMe, TutorPanel } from '../casinokit/tutor';
import { iconUrls } from './art';
import { RANKS } from './rules';
import { HOST_NAME } from './lesson';
import { cardsActions, cardsClock, cardsLive, cardsStore, type Badge, type CardsHud, type Seg } from './store';
import './hud.css';

const use = <T,>(f: (s: CardsHud) => T): T => useStore(cardsStore, f);
const useTouch = (): boolean => useStore(hudStore, (s) => s.touch);

function Icon({ r, cls = 'cards-ri' }: { r: number; cls?: string }) {
    return <img className={cls} src={iconUrls()[r]} alt={RANKS[r]?.n ?? ''} draggable={false} />;
}

const ui = (n?: string) => (n ? (ICONS as Record<string, string>)[n] ?? '' : '');
const Segs = ({ s }: { s: Seg[] }) => <>{s.map((x, i) => x.icon !== undefined ? <Icon key={i} r={x.icon} />
    : x.i ? <Ico key={i} raw={ui(x.i)} tone="sun" className="cards-si" /> : x.c ? <b key={i} className={'cards-' + x.c}>{x.t}</b> : <span key={i}>{x.t}</span>)}</>;

const RAYS = 'M28 18 L15 7 M30 26 L11 26 M28 34 L15 45';
/** the little burst marks either side of a big word */
const Spark = ({ flip }: { flip?: boolean }) => (
    <svg className={'cards-spark' + (flip ? ' is-flip' : '')} viewBox="0 0 40 52" aria-hidden="true" focusable="false"><path className="o" d={RAYS} /><path className="f" d={RAYS} /></svg>
);

/** one playing card: a thick outline, a big rank picture and name; lifts on hover, pops up when picked */
function Card({ c, r, sel, k, onTap, touch }: { c: number; r: number; sel: boolean; k: number; onTap?: () => void; touch: boolean }) {
    return (
        <button type="button" className={`cards-card r${r}${sel ? ' is-on' : ''}`} data-c={c} aria-pressed={sel} aria-label={`${RANKS[r]!.n}${sel ? ' (picked)' : ''}`}
            onClick={onTap}>
            <span className="cards-face"><span className="cards-cn"><Icon r={r} cls="cards-ci" /></span><Icon r={r} cls="cards-big" /></span>
            <b className="cards-rn">{RANKS[r]!.n}</b>
            {r === 3 && <i className="cards-wild">WILD</i>}
            {!touch && <kbd className="wk-key wk-key--sm cards-k">{k}</kbd>}
        </button>
    );
}

function Status() {
    const t = use((s) => s.table), wait = use((s) => s.wait);
    if (!t) return wait ? <div className="cards-status wk-plate"><div className="cards-st">Taking over the table…</div></div> : null;
    return (
        <div className={`cards-status wk-plate r${t.rank}`} data-tut="rank">
            <div className="cards-trk">
                <Icon r={t.rank} cls="cards-tri" />
                <div><span className="wk-label">{t.rd ? <><span className="cards-trl">Table rank · </span>round {t.rd}</> : 'Table rank'}</span><b className="cards-rank wk-cap">{RANKS[t.rank]!.n.toUpperCase()}</b></div>
            </div>
            <div className="cards-st">
                <div className="cards-stl"><Segs s={wait ? [{ t: 'Taking over the table…' }] : t.status} /></div>
                {t.last && <div className="cards-last"><Segs s={t.last} /></div>}
                {t.timer && <div className="wk-bar wk-bar--sm cards-timer" data-live="timer" />}
            </div>
            <div className="cards-pile"><span className="cards-pilen"><Ico name="cards" /><b className="wk-num">{t.pile}</b></span><span className="wk-label">on the pile</span></div>
        </div>
    );
}

function Hand() {
    const hand = use((s) => s.hand), my = use((s) => s.myTurn), note = use((s) => s.note), fly = use((s) => s.flying), touch = useTouch();
    const [gone, setGone] = useState(0);
    useEffect(() => { if (!fly) return; const t = setTimeout(() => setGone(fly.key), 520); return () => clearTimeout(t); }, [fly]);
    return (
        <div className={'cards-hand' + (my ? ' is-turn' : '')} data-tut="hand">
            {note ? <div className="cards-note wk-plate">{note}</div> : hand.map((h) => <Card key={h.c} c={h.c} r={h.r} sel={h.sel} k={h.key} touch={touch} onTap={() => cardsActions.toggle(h.c)} />)}
            {fly && fly.key !== gone && <div key={fly.key} className="cards-fly" aria-hidden="true">{fly.cards.map((c) => <span key={c} className={`cards-card cards-ghost r${c >= 18 ? 3 : (c / 6) | 0}`}><Icon r={c >= 18 ? 3 : (c / 6) | 0} cls="cards-big" /></span>)}</div>}
        </div>
    );
}

function Actions() {
    const canPlay = use((s) => s.canPlay), canCall = use((s) => s.canCall), n = use((s) => s.selN), rank = use((s) => s.rank), note = use((s) => s.note), touch = useTouch();
    const tut = use((s) => s.tut);
    const R = RANKS[rank]!;
    return (
        <div className="cards-acts">
            {!note && <>
                <button type="button" id="cardsPlay" className="wk-btn wk-btn--sun wk-btn--lg cards-play" data-tut="play" disabled={!canPlay} onClick={() => cardsActions.play()}>
                    {n ? <>Play {n} as <Icon r={rank} /> {n === 1 ? R.n : R.pl}</> : <>Pick cards to play as <Icon r={rank} /> {R.pl}</>}
                    {!touch && <kbd className="wk-key">Enter</kbd>}
                </button>
                <button type="button" id="cardsCall" className="wk-btn wk-btn--berry wk-btn--lg cards-call" data-tut="call" disabled={!canCall} onClick={() => cardsActions.call()}><Ico name="megaphone" />BLUFF!{!touch && <kbd className="wk-key">B</kbd>}</button>
            </>}
            <button type="button" id="cardsStand" className="wk-btn wk-btn--plate wk-btn--sm cards-stand" data-tut="stand" onClick={() => cardsActions.stand()}><Ico name="leave" />Stand up{!touch && <kbd className="wk-key">Space</kbd>}</button>
            <TeachMe v={tut} onVote={(v) => cardsActions.tut(v)} due="when the next round is dealt" className="cards-teach" />
        </div>
    );
}

function Tag({ b }: { b: Badge }) {
    return (
        <div className={'cards-tag wk-plate' + (b.turn ? ' is-turn' : '') + (b.out ? ' is-out' : '')} data-tag={b.s} style={{ display: 'none' }}>
            <b>{b.name}</b>
            <span className="cards-tagrow">
                {!b.out && <><i className="cards-mini" /><b className="wk-num">×{b.n}</b></>}
                <i className="cards-pie" style={{ ['--k' as string]: `${b.k * 60}deg` }} title="Jelly Dial" />
                {!b.out && `${b.k}/6`}
            </span>
            {b.out ? <em className="wk-tag wk-tag--leaf">JELLIED</em> : b.safe ? <em className="wk-tag wk-tag--sky">SAFE</em> : b.turn ? <em className="wk-tag wk-tag--sun">TURN</em> : null}
        </div>
    );
}

function Banner() {
    const b = use((s) => s.banner);
    if (!b) return null;
    return (
        <div className="cards-banner">
            <div key={b.key} className="cards-bin">
                <div className="cards-shout"><Spark /><div className={'wk-title' + (b.tone ? ` wk-title--${b.tone}` : '')}>{b.icon >= 0 && <Icon r={b.icon} cls="cards-bi" />}{b.text}</div><Spark flip /></div>
                {b.sub.length > 0 && <div className="wk-plate wk-plate--pill cards-bsub"><Segs s={b.sub} /></div>}
            </div>
        </div>
    );
}

function Dial() {
    const d = use((s) => s.dial), ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const w = ref.current; if (!w || !d) return;
        // spin to the slice the sim picked (the pointer is at the top)
        w.style.transition = 'none'; w.style.transform = 'rotate(0deg)';
        void w.offsetWidth;
        const deg = 360 * 5 - (d.slot + 0.5 + (Math.random() - 0.5) * 0.6) * 60;
        const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
        w.style.transition = reduced ? 'none' : 'transform 3s cubic-bezier(.15,.7,.2,1)'; w.style.transform = `rotate(${deg}deg)`;
    }, [d?.key]);
    if (!d) return null;
    return (
        <div className="cards-dial wk-plate" data-dial={d.key}>
            <div className="cards-dname">{d.who} Jelly Dial · <b className="wk-num wk-num--berry">{d.k}</b> in 6</div>
            <div className="cards-wheel"><div ref={ref} className="cards-w" style={{ ['--k' as string]: `${d.k * 60}deg` }} /><i /><b /></div>
            <div className={'cards-dres wk-title' + (d.res ? ' is-' + d.res : '')}>{d.res === 'hit' ? 'SPLAT!' : d.res === 'ok' ? 'SAFE!' : ''}</div>
        </div>
    );
}

function Log() {
    const log = use((s) => s.log), touch = useTouch();
    if (touch) return null;
    return <div className="cards-log">{log.slice(-4).map((l) => <div key={l.id} className="wk-plate wk-plate--light"><Segs s={l.segs} /></div>)}</div>;
}

function Results() {
    const r = use((s) => s.results);
    if (!r) return null;
    return (
        <div className="cards-res-wrap">
            <div className="cards-res wk-panel wk-pop-in" role="dialog" aria-label="Results">
                <div className={'wk-sash ' + (r.win ? 'wk-sash--sun' : 'wk-sash--berry')}><Ico name="cards" className="cards-sashico" />Wobble Bluff</div>
                <h2 className="cards-rtitle"><Spark /><span className={'wk-title' + (r.win ? ' wk-title--sun' : '')}>{r.title}</span><Spark flip /></h2>
                <p className="wk-muted cards-rsub">{r.sub}</p>
                <div className="cards-rows">
                    {r.rows.map((x) => (
                        <div key={x.place + x.name} className={'cards-row' + (x.me ? ' is-me' : '') + (x.win ? ' is-win' : '')}>
                            <b className="cards-place">{x.place === 1 ? <Ico name="trophy" tone="sun" label="1" /> : x.place}</b>
                            <span className="cards-rname">{x.name}{x.me ? ' (you)' : ''}</span>
                            <span className={'wk-tag' + (x.win ? ' wk-tag--sun' : x.left ? '' : ' wk-tag--leaf')}>{x.win ? 'winner' : `${x.bot ? 'bot · ' : ''}${x.left ? 'left' : 'jellied'}`}</span>
                        </div>
                    ))}
                </div>
                <div className="cards-rfoot">
                    {r.alt && <button type="button" className="wk-btn" id="cardsAlt" onClick={() => cardsActions.alt()}>{r.alt}</button>}
                    <button type="button" className="wk-btn wk-btn--sun" id="cardsMain" onClick={() => cardsActions.main()}>{r.main}{r.left !== null && r.left > 0 ? ` (${r.left})` : ''}</button>
                </div>
            </div>
        </div>
    );
}

function Watching() {
    return (
        <div className="cards-watch wk-plate wk-plate--pill">
            <span className="cards-wname"><Ico name="watch" tone="sky" />Watching <b>Wobble Bluff</b></span>
            <button type="button" id="cardsLeaveWatch" className="wk-btn wk-btn--sm wk-btn--berry" onClick={() => cardsActions.stand()}>Stop watching</button>
        </div>
    );
}

/** the timer bar and the floating badges, every frame */
function useLive(root: React.RefObject<HTMLDivElement | null>): void {
    useEffect(() => {
        let raf = 0;
        const tick = () => {
            raf = requestAnimationFrame(tick);
            const el = root.current; if (!el) return;
            const L = cardsLive;
            const tm = el.querySelector<HTMLElement>('[data-live="timer"]');
            if (tm) { tm.style.setProperty('--v', L.timer.toFixed(3)); tm.classList.toggle('wk-bar--berry', L.low); tm.classList.toggle('wk-bar--leaf', !L.low); }
            el.querySelectorAll<HTMLElement>('[data-tag]').forEach((t) => {
                const p = L.tags[Number(t.dataset.tag)];
                if (!p || !p.show) { if (t.style.display !== 'none') t.style.display = 'none'; return; }
                t.style.display = ''; t.style.left = p.x.toFixed(0) + 'px'; t.style.top = p.y.toFixed(0) + 'px';
            });
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [root]);
}

export function Hud() {
    const open = use((s) => s.open), watching = use((s) => s.watching), badges = use((s) => s.badges), touch = useTouch(), note = use((s) => s.note);
    const tut = use((s) => s.tut);
    const root = useRef<HTMLDivElement>(null);
    useLive(root);
    if (!open) return null;
    return (
        <div ref={root} className={'cards-hud wk' + (touch ? ' is-touch' : '') + (watching ? ' is-watching' : '')}>
            <div className="cards-tags">{badges.map((b) => <Tag key={b.s} b={b} />)}</div>
            <Banner />
            <Dial />
            <TutorPanel v={tut} now={cardsClock.now} onVote={(v) => cardsActions.tut(v)} who={HOST_NAME} className="cards-tut" />
            <div className="cards-dock">
                <div className="cards-left"><Log /><Status /></div>
                {!watching && <div className="cards-mine">
                    <Hand />
                    <Actions />
                    {!touch && !note && <div className="cards-hint wk-plate wk-plate--light"><kbd className="wk-key">1</kbd>–<kbd className="wk-key">5</kbd> or click to pick up to 3 cards · <kbd className="wk-key">Enter</kbd> play · <kbd className="wk-key">B</kbd> call bluff · Wobble = wild · <kbd className="wk-key">Space</kbd> stand up</div>}
                </div>}
                {watching && <Watching />}
            </div>
            <Results />
        </div>
    );
}
