// The Wobble Gum HUD: coins, the bubble meter, what the next island takes, the sell button at a stand, and the
// shop (flavours hold more, gum blows faster, islands you've reached). Built from the Wobble kit; icons, never emoji.

import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import { hudStore } from '../../state/hud';
import { Icon } from '../../icons/Icon';
import i_up from '@phosphor-icons/core/fill/arrow-fat-up-fill.svg?raw';
import i_gum from '@phosphor-icons/core/fill/balloon-fill.svg?raw';
import { FLAVORS, GUMS, ZONES, short } from './data';
import { gumActions, gumHud, type GumHud, type ShopTab } from './store';
import './hud.css';

const use = <T,>(f: (s: GumHud) => T): T => useStore(gumHud, f);
const useTouch = (): boolean => useStore(hudStore, (s) => s.touch);

function Purse() {
    const coins = use((s) => s.coins), gain = use((s) => s.gain), others = use((s) => s.others);
    return <div className="gum-purse">
        <div className="gum-coins wk-plate"><Icon name="coins" tone="sun" /><b className="wk-num">{short(coins)}</b>
            {gain && <span key={gain.id} className="gum-gain">{gain.text}</span>}
        </div>
        {others > 0 && <span className="gum-others wk-tag"><Icon name="people" />{others + 1} here</span>}
    </div>;
}

function Where() {
    const zone = use((s) => s.zone), next = use((s) => s.next), bubble = use((s) => s.bubble);
    const Z = ZONES[zone]!;
    return <div className="gum-where">
        <div className="gum-zone wk-plate"><b>{Z.name}</b><span>Island {zone + 1} of {ZONES.length} · sells ×{Z.mult}</span></div>
        {next && <div className={'gum-next wk-plate' + (bubble >= next.need ? ' is-ready' : '')}>
            <Icon raw={i_up} />
            {bubble >= next.need ? <span>Ready! Jump from the glowing pad to <b>{next.name}</b></span>
                : next.fits ? <span><b>{next.name}</b> needs a bubble of <b>{short(next.need)}</b></span>
                    : <span><b>{next.name}</b> needs a bubble of <b>{short(next.need)}</b> · buy a bigger flavour</span>}
        </div>}
    </div>;
}

function Meter() {
    const bubble = use((s) => s.bubble), cap = use((s) => s.cap), flavor = use((s) => s.flavor), jump = use((s) => s.jump), touch = useTouch();
    const f = FLAVORS[flavor]!;
    return <div className="gum-meter wk-plate">
        <div className="gum-meter__top"><span className="gum-dot" style={{ background: f.col }} /><b>{f.name}</b><span className="gum-meter__n wk-num">{short(bubble)} / {short(cap)}</span></div>
        <div className="wk-bar wk-bar--lg" style={{ '--v': cap ? bubble / cap : 0, '--fill': f.col, '--fill-d': f.col } as React.CSSProperties} />
        <div className="gum-meter__sub">
            <span><Icon raw={i_up} />Jump {jump} studs</span>
            {!touch && <span>Hold <kbd className="wk-key wk-key--sm">F</kbd> or click to blow</span>}
        </div>
    </div>;
}

function Side() {
    const sell = use((s) => s.sell), bubble = use((s) => s.bubble), touch = useTouch();
    return <div className="gum-side">
        {sell && <button type="button" className={'wk-btn wk-btn--sun gum-sell' + (bubble > 0 ? ' wk-pulse' : '')} onClick={() => gumActions.sell()}>
            <Icon name="coins" />{bubble > 0 ? <>Sell for {short(sell.value)}</> : <>Sell stand ×{sell.mult}</>}{!touch && <kbd className="wk-key wk-key--sm">E</kbd>}
        </button>}
        <button type="button" className="wk-btn wk-btn--sm gum-shopbtn" onClick={() => gumActions.shop('flavors')}><Icon name="store" />Shop{!touch && <kbd className="wk-key wk-key--sm">B</kbd>}</button>
    </div>;
}

function Msg() {
    const msg = use((s) => s.msg);
    const [show, setShow] = useState(false);
    useEffect(() => { if (!msg) return; setShow(true); const t = setTimeout(() => setShow(false), 3600); return () => clearTimeout(t); }, [msg]);
    if (!msg || !show) return null;
    return <div key={msg.id} className="gum-msg wk-toast">{msg.text}</div>;
}

function Row(p: { col?: string; name: string; sub: string; state: 'own' | 'buy' | 'locked'; price?: number; can?: boolean; label?: string; act?: () => void }) {
    return <div className={'gum-row is-' + p.state}>
        {p.col ? <span className="gum-dot gum-dot--lg" style={{ background: p.col }} /> : <span className="gum-dot gum-dot--lg gum-dot--ico"><Icon raw={i_gum} /></span>}
        <div className="gum-row__txt"><b>{p.name}</b><span>{p.sub}</span></div>
        {p.state === 'own' ? <span className="wk-tag wk-tag--leaf"><Icon name="check" />{p.label ?? 'Owned'}</span>
            : p.state === 'buy' ? <button type="button" className={'wk-btn wk-btn--sm ' + (p.can ? 'wk-btn--sun' : 'wk-btn--paper')} onClick={p.act}><Icon name="coins" />{p.label ?? short(p.price ?? 0)}</button>
                : <span className="gum-lock"><Icon name="lock" />{p.price !== undefined ? short(p.price) : p.label}</span>}
    </div>;
}

function Shop() {
    const tab = use((s) => s.shop), coins = use((s) => s.coins), flavor = use((s) => s.flavor), gum = use((s) => s.gum), top = use((s) => s.top), zone = use((s) => s.zone);
    if (!tab) return null;
    const tabs: [ShopTab, string][] = [['flavors', 'Flavours'], ['gum', 'Gum'], ['zones', 'Islands']];
    return <div className="gum-overlay" onClick={(e) => { if (e.target === e.currentTarget) gumActions.shop(null); }}>
        <div className="gum-shop wk-panel wk-pop-in" role="dialog" aria-label="Gum shop">
            <div className="gum-shop__head">
                <div className="wk-tabs">{tabs.map(([k, label]) => <button key={k} type="button" className={'wk-tab' + (tab === k ? ' is-on' : '')} onClick={() => gumActions.shop(k)}>{label}</button>)}</div>
                <span className="gum-shop__coins"><Icon name="coins" tone="sun" /><b>{short(coins)}</b></span>
                <button type="button" className="wk-btn wk-btn--berry wk-btn--icon wk-btn--sm" aria-label="Close" onClick={() => gumActions.shop(null)}><Icon name="close" /></button>
            </div>
            <p className="gum-shop__note">{tab === 'flavors' ? 'A flavour is how big your bubble can get. Bigger bubbles sell for more and jump higher.'
                : tab === 'gum' ? 'Better gum adds more to your bubble with every puff.'
                    : 'Hop straight to any island you have reached. Higher islands pay more for bubbles.'}</p>
            <div className="gum-list wk-scroll">
                {tab === 'flavors' && FLAVORS.map((f, i) => <Row key={i} col={f.col} name={f.name} sub={`Holds ${short(f.cap)}`} price={f.price}
                    state={i <= flavor ? 'own' : i === flavor + 1 ? 'buy' : 'locked'} label={i === flavor ? 'Using' : undefined} can={coins >= f.price} act={() => gumActions.buyFlavor(i)} />)}
                {tab === 'gum' && GUMS.map((g, i) => <Row key={i} name={g.name} sub={`+${short(g.power)} a puff`} price={g.price}
                    state={i <= gum ? 'own' : i === gum + 1 ? 'buy' : 'locked'} label={i === gum ? 'Using' : undefined} can={coins >= g.price} act={() => gumActions.buyGum(i)} />)}
                {tab === 'zones' && ZONES.map((z, i) => <Row key={i} col={z.top} name={z.name} sub={`Sells ×${z.mult} · ${z.y} studs up`}
                    state={i === zone ? 'own' : i <= top ? 'buy' : 'locked'} label={i === zone ? 'You are here' : i <= top ? 'Go' : 'Not reached'} can act={() => gumActions.warp(i)} />)}
            </div>
        </div>
    </div>;
}

export function Hud() {
    const on = use((s) => s.on);
    if (!on) return null;
    return <div className="gum-hud">
        <Purse />
        <Where />
        <Msg />
        <Side />
        <Meter />
        <Shop />
    </div>;
}
