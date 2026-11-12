// The Wobble Beds HUD in the kit's glossy cartoon look (app/art/refs/ui-hud.png): the clock and the next event, the
// teams and their beds, the kill feed, the crosshair, the big outlined banners with spark marks (BED DESTROYED, FINAL
// KILL, VICTORY), health and armour with sticker icons and outlined numbers, the glossy hotbar, your resources, the
// shop and the team upgrades as glossy item cards under a sash, the Tab scoreboard and the results.
// Reads bedsStore; the red edges and the mining ring come from bedsLive in one animation frame loop.

import { useEffect, useRef } from 'react';
import { useStore } from 'zustand';
import { Icon } from '../../icons/Icon';
import { bi } from './icons';
import { bedsActions, bedsLive, bedsStore, type BedsHud, type ResultRow, type Seg, type ShopCard, type SlotView } from './store';
import './hud.css';

const use = <T,>(f: (s: BedsHud) => T): T => useStore(bedsStore, f);

const Segs = ({ s }: { s: Seg[] }) => <>{s.map((x, i) => {
    const ico = x.i ? <Icon raw={bi(x.i)} className="beds-si" /> : null;
    if (x.k) return <kbd key={i} className="wk-key">{x.t}</kbd>;
    if (x.c) return <b key={i} style={{ color: x.c }}>{ico}{x.t}</b>;
    if (x.b) return <b key={i}>{ico}{x.t}</b>;
    return <span key={i}>{ico}{x.t}</span>;
})}</>;

const RAYS = 'M27 9 L16 17 M31 26 L17 26 M27 43 L16 35';
/** the little burst marks either side of a big word */
const Spark = ({ flip }: { flip?: boolean }) => (
    <svg className={'beds-spark' + (flip ? ' is-flip' : '')} viewBox="0 0 40 52" aria-hidden="true" focusable="false"><path className="o" d={RAYS} /><path className="f" d={RAYS} /></svg>
);

function Top() {
    const clock = use((s) => s.clock), next = use((s) => s.next), intro = use((s) => s.intro);
    if (intro) return null;
    return <div className="beds-top">
        <div className="beds-clock"><Icon raw={bi('timer')} tone="ink" />{clock}</div>
        {next.length > 0 && <div className="wk-plate wk-plate--pill beds-next"><Segs s={next} /></div>}
    </div>;
}

function Teams() {
    const teams = use((s) => s.teams);
    return <div className="beds-teams">{teams.map((T) => <div key={T.t} className={'wk-plate beds-team' + (T.elim ? ' is-out' : '') + (T.mine ? ' is-mine' : '')} style={{ ['--team' as string]: T.col }}>
        <b className={'beds-bed' + (!T.bed && !T.elim ? ' is-gone' : '')} title={T.elim ? 'Out' : T.bed ? 'Bed standing' : 'Bed gone · players alive now'}>
            {T.elim ? <Icon raw={bi('skull')} /> : T.bed ? <Icon raw={bi('bed')} /> : <><Icon raw={bi('heartBreak')} tone="berry" /><span className="wk-num">{T.alive}</span></>}
        </b>
        <span className="beds-tname">{T.n}</span>
        <small>{T.elim ? 'out' : `${T.left} left`}</small>
    </div>)}</div>;
}

function Feed() {
    const f = use((s) => s.feed);
    return <div className="beds-feed">{f.map((x) => <div key={x.id} className="wk-plate wk-plate--pill beds-line"><Segs s={x.segs} /></div>)}</div>;
}

function Cross() {
    const on = use((s) => s.cross), foe = use((s) => s.crossFoe);
    const ring = useRef<HTMLDivElement>(null);
    useEffect(() => {
        let raf = 0;
        const tick = () => { const r = ring.current; if (r) { const m = bedsLive.mine; r.style.opacity = m >= 0 ? '1' : '0'; r.style.setProperty('--p', String(Math.max(0, m))); } raf = requestAnimationFrame(tick); };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, []);
    return <div className={'beds-cross' + (foe ? ' is-foe' : '')} style={{ opacity: on ? 1 : 0 }}><i /><b /><div ref={ring} className="beds-mine" /></div>;
}

function Hurt() {
    const r = useRef<HTMLDivElement>(null);
    useEffect(() => {
        let raf = 0;
        const tick = () => { if (r.current) r.current.style.opacity = String(Math.min(1, bedsLive.hurt * 2)); raf = requestAnimationFrame(tick); };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, []);
    return <div ref={r} className="beds-hurt" />;
}

function Center() {
    const c = use((s) => s.center), intro = use((s) => s.intro);
    if (intro) return <div className="beds-center"><div key={intro.n} className="wk-num wk-num--sun beds-count">{intro.n}</div><div className="wk-plate wk-plate--pill beds-sub">{intro.sub}</div></div>;
    if (!c) return null;
    return <div key={c.key} className="beds-center beds-banner">
        <div className="beds-shout"><Spark /><div className="wk-title beds-big" style={{ color: c.col }}>{c.big}</div><Spark flip /></div>
        {c.small && <div className="wk-plate wk-plate--pill beds-sub">{c.small}</div>}
    </div>;
}

function Hint() {
    const h = use((s) => s.hint);
    if (!h.length) return null;
    return <div className="wk-plate wk-plate--pill beds-hint"><Segs s={h} /></div>;
}

function Slot({ s }: { s: SlotView }) {
    return <button type="button" className={'beds-slot' + (s.on ? ' is-on' : '')} title={s.name} onPointerDown={(e) => { e.preventDefault(); bedsActions.select(s.k); }}>
        {s.key && <u>{s.key}</u>}
        {s.block ? <i className="beds-blk" style={{ background: s.block }} /> : <Icon raw={bi(s.icon)} className="beds-ico" />}
        {s.tier && <s style={{ background: s.tier }} />}
        {s.count && <b className="wk-num">{s.count}</b>}
    </button>;
}

const RES = ['iron', 'gold', 'dia', 'em'] as const;
const RES_TONE = { iron: undefined, gold: 'sun', dia: 'sky', em: 'leaf' } as const;
const Gem = ({ r }: { r: typeof RES[number] }) => <Icon raw={bi('gem')} tone={RES_TONE[r]} className="beds-gem" />;

function Bottom() {
    const hp = use((s) => s.hp), hot = use((s) => s.hot), res = use((s) => s.res);
    const f = hp ? Math.max(0, Math.min(1, hp.hp / hp.max)) : 0;
    return <div className="beds-bottom">
        <Hint />
        <div className="beds-mid">
        {hp && <div className="wk-plate beds-health">
            <div className="beds-hprow">
                <Icon raw={bi('heart')} tone="berry" className="beds-hpico" />
                <div className={'wk-bar wk-bar--lg beds-hpbar ' + (f > 0.5 ? '' : f > 0.25 ? 'wk-bar--sun' : 'wk-bar--berry')} style={{ ['--v' as string]: String(f) }}>
                    {hp.abs > 0 && <i className="beds-abs" style={{ width: `${Math.min(1, hp.abs / hp.max) * 100}%` }} />}
                    <span className="wk-num beds-hpnum">{hp.hp} / {hp.max}{hp.abs ? <em> +{hp.abs}</em> : null}</span>
                </div>
            </div>
            <div className="beds-armor"><Icon raw={bi('shield')} tone="sky" /><span>{hp.armor}</span>{hp.sprint && <span className="wk-tag wk-tag--sun"><Icon raw={bi('run')} />Sprint</span>}</div>
        </div>}
        {res && <div className="beds-res">{RES.map((r) => <div key={r} className={`wk-plate beds-r beds-r--${r}` + (res[r] ? '' : ' is-zero')}><Gem r={r} /><span className="wk-num">{res[r]}</span></div>)}</div>}
        </div>
        {hot.length > 0 && <div className="beds-hot">{hot.map((s) => <Slot key={s.k} s={s} />)}</div>}
    </div>;
}

function Dead() {
    const d = use((s) => s.dead);
    if (!d) return null;
    return <div className="beds-dead">
        <div className={`wk-title wk-title--md wk-title--${d.tone}`}>{d.title === 'WATCHING' && <Icon raw={bi('eye')} className="beds-tico" />}{d.title}</div>
        <div className="wk-plate wk-plate--pill"><Segs s={d.sub} /></div>
    </div>;
}

function Click() {
    const c = use((s) => s.click);
    if (!c) return null;
    return <div className="beds-click"><button type="button" className="wk-btn wk-btn--sun wk-btn--lg" onClick={() => bedsActions.lockMouse()}>Click to play</button><span className="wk-plate wk-plate--pill"><kbd className="wk-key">Esc</kbd> menu</span></div>;
}

const RES_NAME: Record<string, string> = { iron: 'Iron', gold: 'Gold', dia: 'Diamond', em: 'Emerald' };
function Price({ c }: { c: ShopCard }) {
    if (!c.price) return <span className="wk-tag wk-tag--leaf beds-owned"><Icon raw={bi('trophy')} />{c.owned}</span>;
    const { n, r } = c.price;
    return <span className={`wk-tag beds-price beds-price--${r}`}><Gem r={r as typeof RES[number]} /><b>{n}</b> {RES_NAME[r]}{n > 1 && (r === 'dia' || r === 'em') ? 's' : ''}</span>;
}

function Shop() {
    const v = use((s) => s.shop), touch = use((s) => s.touch);
    if (!v) return null;
    const upg = v.kind === 'upg';
    return <div className="beds-shopwrap">
        <div className="wk-scrim" onPointerDown={(e) => { if (e.target === e.currentTarget) bedsActions.closeShop(); }} />
        <div className={'wk-panel beds-shop wk-drop-in' + (upg ? ' is-upg' : '')} role="dialog" aria-label={v.title}>
            <div className={'wk-sash ' + (upg ? 'wk-sash--grape' : 'wk-sash--sun')}><Icon raw={bi(upg ? 'up' : 'shop')} className="beds-sashico" />{v.title}</div>
            <button type="button" className="wk-btn wk-btn--sm wk-btn--berry wk-btn--icon beds-x" aria-label="Close" onClick={() => bedsActions.closeShop()}><Icon raw={bi('close')} /></button>
            {!touch && <kbd className="wk-key wk-key--sm beds-xkey">Esc</kbd>}
            <div className="beds-shopbar">
                {v.cats.length > 0 && <div className="wk-tabs beds-tabs">{v.cats.map((c) => <button key={c.cat} type="button" className={'wk-tab' + (c.on ? ' is-on' : '')} onClick={() => bedsActions.tab(c.cat)}><Icon raw={bi(c.icon)} className="beds-tabico" />{c.cat}</button>)}</div>}
                <div className="beds-shopres">{RES.map((r) => <span key={r} className={`wk-tag beds-price beds-price--${r}`}><Gem r={r} /><b>{v.res[r]}</b></span>)}</div>
            </div>
            <div className="beds-cards wk-scroll">{v.cards.map((c) => <button key={c.id} type="button" data-id={c.id} className={'wk-card beds-card' + (c.owned ? ' is-owned' : '') + (c.poor ? ' is-poor' : '')}
                onClick={() => (c.id.startsWith('u:') ? bedsActions.upg(c.id.slice(2)) : bedsActions.buy(c.id))}>
                <div className={'beds-cardart ' + (upg ? 'wk-tone--grape' : 'wk-tone--sky')}>{c.block ? <i className="beds-blk beds-blk--lg" style={{ background: c.block }} /> : <Icon raw={bi(c.icon)} />}</div>
                <div className="beds-cardtxt"><b>{c.name}</b><small>{c.desc}</small>{c.pips && <em className="beds-pips" aria-label={c.pips}>{[...c.pips].map((p, i) => <i key={i} className={p === '●' ? 'is-on' : ''} />)}</em>}</div>
                <Price c={c} />
            </button>)}</div>
        </div>
    </div>;
}

function Table({ rows }: { rows: ResultRow[] }) {
    return <div className="beds-table">
        <div className="beds-tr beds-th"><span /><span>Player</span><span>Kills</span><span>Finals</span><span>Beds</span><span>Deaths</span></div>
        {rows.map((r) => <div key={r.i} className={'beds-tr' + (r.me ? ' is-me' : '')} style={{ ['--team' as string]: r.col }}>
            <span>{r.win ? <Icon raw={bi('crown')} tone="sun" /> : null}</span><b>{r.name}</b><span>{r.k}</span><span>{r.f}</span><span>{r.b}</span><span>{r.d}</span>
        </div>)}
    </div>;
}

function Scores() {
    const t = use((s) => s.table);
    if (!t) return null;
    return <div className="wk-panel beds-scores"><div className="wk-sash wk-sash--sky">Scores</div><Table rows={t} /></div>;
}

function Results() {
    const r = use((s) => s.results);
    if (!r) return null;
    const tone = r.tone === 'sun' ? 'sun' : r.tone === 'berry' ? 'berry' : 'sky';
    return <div className="beds-shopwrap">
        <div className="wk-scrim" />
        <div className="wk-panel beds-results wk-drop-in" role="dialog" aria-label={r.title}>
            <div className={`wk-sash wk-sash--${tone}`}>Wobble Beds</div>
            <h2 className="beds-rtitle"><Spark /><span className={'wk-title ' + (r.tone === 'sun' ? 'wk-title--sun' : r.tone === 'berry' ? 'wk-title--berry' : '')}>{r.title}</span><Spark flip /></h2>
            <div className="beds-rbody wk-scroll">
                <p className="beds-rsub"><Segs s={r.sub} /></p>
                <Table rows={r.rows} />
            </div>
            <div className="wk-row beds-rbtns">
                {r.alt && <button type="button" className="wk-btn wk-btn--paper" onClick={() => bedsActions.alt()}>{r.alt} <kbd className="wk-key">Esc</kbd></button>}
                <button type="button" className="wk-btn wk-btn--sun wk-btn--lg" onClick={() => bedsActions.main()}>{r.main}{r.left !== null ? ` · ${r.left}` : ''} <kbd className="wk-key">Enter</kbd></button>
            </div>
        </div>
    </div>;
}

function Toast() {
    const t = use((s) => s.toast);
    if (!t) return null;
    return <div className="beds-toast"><div key={t.key} className="wk-toast">{t.text}</div></div>;
}

export function Hud() {
    const open = use((s) => s.open), watching = use((s) => s.watching), touch = use((s) => s.touch);
    if (!open) return null;
    return <div className={'wk beds-hud' + (watching ? ' is-watching' : '') + (touch ? ' is-touch' : '')}>
        <Hurt />
        <Top />
        <Teams />
        <Feed />
        <Cross />
        <Center />
        <Dead />
        <Bottom />
        <Click />
        <Scores />
        <Shop />
        <Results />
        <Toast />
    </div>;
}
