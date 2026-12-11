// The Wobble Wilds HUD in the kit's glossy cartoon look: the day clock, hearts and food over a glossy hotbar,
// the crosshair with the digging ring, what you're looking at, the inventory with the crafting list (or the
// creative palette), the "you fainted" card, and the first-time tips. Reads wildsStore; the red edges and the
// digging ring come from wildsLive in one animation frame loop.

import { useEffect, useRef, type CSSProperties } from 'react';
import { useStore } from 'zustand';
import { Icon } from '../../icons/Icon';
import heart from '@phosphor-icons/core/fill/heart-fill.svg?raw';
import heartHalf from '@phosphor-icons/core/fill/heart-half-fill.svg?raw';
import drum from '@phosphor-icons/core/fill/bowl-food-fill.svg?raw';
import sun from '@phosphor-icons/core/fill/sun-fill.svg?raw';
import moon from '@phosphor-icons/core/fill/moon-stars-fill.svg?raw';
import hammer from '@phosphor-icons/core/fill/hammer-fill.svg?raw';
import fire from '@phosphor-icons/core/fill/fire-fill.svg?raw';
import users from '@phosphor-icons/core/fill/users-fill.svg?raw';
import bag from '@phosphor-icons/core/fill/backpack-fill.svg?raw';
import close from '@phosphor-icons/core/fill/x-fill.svg?raw';
import { wildsActions, wildsLive, wildsStore, type IconsView, type RecipeView, type SlotView, type WildsHud } from './store';
import './hud.css';

const use = <T,>(f: (s: WildsHud) => T): T => useStore(wildsStore, f);

function iconCss(ic: IconsView | null, id: number, size: number): CSSProperties {
    const n = ic?.cell[id]; if (!ic || n === undefined || !ic.url) return {};
    return { backgroundImage: `url(${ic.url})`, backgroundSize: `${ic.cols * size}px ${ic.rows * size}px`, backgroundPosition: `${-(n % ic.cols) * size}px ${-Math.floor(n / ic.cols) * size}px` };
}

function Item({ id, size = 40 }: { id: number; size?: number }) {
    const ic = use((s) => s.icons);
    return <i className="wilds-item" style={{ width: size, height: size, ...iconCss(ic, id, size) }} />;
}

function SlotBox({ s, on, picked, onClick, num }: { s: SlotView | null; on?: boolean; picked?: boolean; onClick?: (shift: boolean) => void; num?: number }) {
    return <button type="button" className={'wilds-slot' + (on ? ' is-on' : '') + (picked ? ' is-picked' : '')} title={s?.name ?? ''}
        onClick={(e) => onClick?.(e.shiftKey)} tabIndex={-1}>
        {num !== undefined && <small className="wilds-key">{num}</small>}
        {s && <Item id={s.id} />}
        {s && s.n > 1 && <b className="wilds-n">{s.n}</b>}
        {s && s.wear !== null && s.wear < 1 && <span className="wilds-wear"><span style={{ width: `${Math.round(s.wear * 100)}%`, background: s.wear > 0.5 ? 'var(--wk-leaf)' : s.wear > 0.2 ? 'var(--wk-sun)' : 'var(--wk-berry)' }} /></span>}
    </button>;
}

function Bars() {
    const hp = use((s) => s.hp), food = use((s) => s.food), creative = use((s) => s.creative);
    if (creative) return null;
    const row = (v: number, full: string, half: string | null, cls: string) => <div className={'wilds-bar ' + cls}>{Array.from({ length: 10 }, (_, i) => {
        const f = v - i * 2;
        return <Icon key={i} raw={f >= 2 ? full : f >= 1 && half ? half : full} className={f >= 1 ? '' : 'is-empty'} />;
    })}</div>;
    return <div className="wilds-bars">{row(hp, heart, heartHalf, 'is-hp')}{row(food, drum, null, 'is-food')}</div>;
}

function Hotbar() {
    const hot = use((s) => s.hot), sel = use((s) => s.sel), touch = use((s) => s.touch);
    return <div className="wilds-hot">
        {hot.map((s, i) => <SlotBox key={i} s={s} on={i === sel} num={touch ? undefined : i + 1} onClick={() => wildsActions.select(i)} />)}
        {touch && <button type="button" className="wilds-slot wilds-bagbtn" onClick={() => wildsActions.openInv()}><Icon raw={bag} /></button>}
    </div>;
}

function Top() {
    const clock = use((s) => s.clock), night = use((s) => s.night), creative = use((s) => s.creative), players = use((s) => s.players);
    return <div className="wilds-top">
        <div className="wk-plate wk-plate--pill wilds-clock"><Icon raw={night ? moon : sun} tone={night ? 'grape' : 'sun'} />{clock}</div>
        {creative && <div className="wk-plate wk-plate--pill wilds-mode">Creative</div>}
        {players > 1 && <div className="wk-plate wk-plate--pill wilds-mode"><Icon raw={users} tone="sky" />{players}</div>}
    </div>;
}

function Cross() {
    const ring = useRef<HTMLDivElement>(null);
    useEffect(() => {
        let raf = 0;
        const tick = () => { const r = ring.current; if (r) { const m = wildsLive.dig; r.style.opacity = m >= 0 ? '1' : '0'; r.style.setProperty('--p', String(Math.max(0, m))); } raf = requestAnimationFrame(tick); };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, []);
    return <div className="wilds-cross"><i /><b /><div ref={ring} className="wilds-dig" /></div>;
}

function Hurt() {
    const r = useRef<HTMLDivElement>(null);
    useEffect(() => {
        let raf = 0;
        const tick = () => { if (r.current) r.current.style.opacity = String(Math.min(1, wildsLive.hurt * 2)); raf = requestAnimationFrame(tick); };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, []);
    return <div ref={r} className="wilds-hurt" />;
}

function Recipe({ r }: { r: RecipeView }) {
    const where = r.at === 'bench' ? 'Workbench' : r.at === 'kiln' ? 'Kiln' : '';
    return <div className={'wilds-rec' + (r.ok && r.here ? '' : ' is-off')}>
        <div className="wilds-rec-out"><Item id={r.out} size={36} />{r.n > 1 && <b className="wilds-n">{r.n}</b>}</div>
        <div className="wilds-rec-mid">
            <b>{r.name}</b>
            <div className="wilds-need">{r.need.map((x) => <span key={x.id} className={x.have >= x.n ? '' : 'is-short'}><Item id={x.id} size={20} />{x.n}</span>)}
                {where && <span className={'wilds-at' + (r.here ? '' : ' is-short')}><Icon raw={r.at === 'kiln' ? fire : hammer} tone="flat" />{where}</span>}</div>
        </div>
        <button type="button" className="wk-btn wk-btn--sm wk-btn--sun" disabled={!r.ok || !r.here} onClick={(e) => wildsActions.craft(r.id, e.shiftKey)} title="Shift-click: as many as you can">Make</button>
    </div>;
}

function Inventory() {
    const inv = use((s) => s.inv), bagS = use((s) => s.bag), hot = use((s) => s.hot), pick = use((s) => s.pick), recipes = use((s) => s.recipes);
    const creative = use((s) => s.creative), palette = use((s) => s.palette), st = use((s) => s.stations);
    if (!inv) return null;
    const click = (i: number) => (shift: boolean) => wildsActions.clickSlot(i, shift);
    return <div className="wilds-inv-wrap" onContextMenu={(e) => e.preventDefault()}>
        <div className="wk-panel wilds-inv wk-pop-in">
            <button type="button" className="wk-btn wk-btn--icon wk-btn--round wilds-x" onClick={() => wildsActions.closeInv()}><Icon raw={close} label="Close" /></button>
            <div className="wilds-inv-left">
                <h3 className="wk-heading">Backpack</h3>
                <div className="wilds-grid">{bagS.map((s, i) => <SlotBox key={i} s={s} picked={pick === i + 9} onClick={click(i + 9)} />)}</div>
                <div className="wilds-grid wilds-grid--hot">{hot.map((s, i) => <SlotBox key={i} s={s} picked={pick === i} onClick={click(i)} />)}</div>
                <p className="wk-muted wilds-tip">Click a slot, then another to move or swap · Shift-click sends it across{pick >= 0 && <> · <button type="button" className="wk-btn wk-btn--sm" onClick={() => wildsActions.trash()}>Throw away</button></>}</p>
            </div>
            <div className="wilds-inv-right">
                {creative ? <>
                    <h3 className="wk-heading">Every block and item</h3>
                    <div className="wilds-palette wk-scroll">{palette.map((id) => <button key={id} type="button" className="wilds-slot" onClick={() => wildsActions.take(id)}><Item id={id} /></button>)}</div>
                </> : <>
                    <h3 className="wk-heading">Make things</h3>
                    <div className="wilds-stations">
                        <span className={st.bench ? 'is-on' : ''}><Icon raw={hammer} tone="flat" />Workbench {st.bench ? 'nearby' : 'not nearby'}</span>
                        <span className={st.kiln ? 'is-on' : ''}><Icon raw={fire} tone="flat" />Kiln {st.kiln ? 'nearby' : 'not nearby'}</span>
                    </div>
                    <div className="wilds-recs wk-scroll">{recipes.map((r) => <Recipe key={r.id} r={r} />)}</div>
                </>}
            </div>
        </div>
    </div>;
}

function Dead() {
    const d = use((s) => s.dead);
    if (!d) return null;
    return <div className="wilds-dead"><div className="wk-panel wk-pop-in wilds-dead-card">
        <h2 className="wk-heading">You fainted!</h2>
        <p className="wk-muted">{d}</p>
        <p className="wk-muted">You keep everything you carry.</p>
        <button type="button" className="wk-btn wk-btn--sun wk-btn--lg" onClick={() => wildsActions.respawn()}>Wake up at home</button>
    </div></div>;
}

function Help() {
    const help = use((s) => s.help), touch = use((s) => s.touch), creative = use((s) => s.creative), inv = use((s) => s.inv);
    if (!help || inv) return null;
    const k = (t: string) => <kbd className="wk-key wk-key--sm">{t}</kbd>;
    return <div className="wk-plate wilds-help" onClick={() => wildsActions.hideHelp()}>
        <b>Welcome to the wilds!</b>
        {touch ? <ul><li>Hold the pick button to dig, tap the cube to build</li><li>The backpack opens your bag and the crafting list</li></ul>
            : <ul>
                <li>{k('Click')} hold to dig · {k('Right click')} build or eat</li>
                <li>{k('E')} backpack and crafting · {k('1')}-{k('9')} / wheel pick an item</li>
                {creative ? <li>Double-tap {k('Space')} to fly · {k('Shift')} goes down</li> : <li>Punch a tree for logs, make planks, then a Workbench</li>}
                {!creative && <li>Gloomies come out at night: build a hut and light it with lanterns</li>}
            </ul>}
        <small className="wk-muted">Click to hide</small>
    </div>;
}

function Loading() {
    const l = use((s) => s.loading);
    if (!l) return null;
    return <div className="wilds-loading"><div className="wk-plate wk-plate--pill wk-pulse">{l}</div></div>;
}

export function Hud() {
    const open = use((s) => s.open), look = use((s) => s.look), toast = use((s) => s.toast), watching = use((s) => s.watching), inv = use((s) => s.inv);
    if (!open) return null;
    return <div className="wilds-hud">
        <Hurt />
        <Top />
        {!watching && !inv && <Cross />}
        {look && !inv && <div className="wilds-look">{look}</div>}
        {toast && <div key={toast.key} className="wk-plate wk-plate--pill wilds-toast wk-pop-in">{toast.text}</div>}
        {!watching && <div className="wilds-bottom"><Bars /><Hotbar /></div>}
        <Help />
        <Inventory />
        <Dead />
        <Loading />
    </div>;
}
