// The Strike HUD in the Wobble kit's glossy cartoon look (art/refs/ui-hud.png): the score pill at the top centre
// (blue and red sides, the round clock in the middle, the phase under it, portraits beside it), the minimap top
// left, the kill feed top right, the crosshair (its gap is the spread), the hit marker, red edges when hurt,
// flash / darkness / stun overlays, the sniper scope, health and shield bars with sticker icons bottom left, the gun
// bottom right, round ability buttons with cooldown sweeps bottom centre, the plant / defuse bar, hints, the big
// outlined banners with spark marks, the Tab scoreboard, the buy shop and the results. Watching: who you follow and
// how to switch. Reads strikeStore; what moves every frame comes from strikeLive. No emoji: icons are the kit's.

import { useEffect, useRef, type CSSProperties, type RefObject } from 'react';
import { useStore } from 'zustand';
import { Icon } from '../../icons/Icon';
import { hudStore } from '../../state/hud';
import { SI } from './icons';
import { strikeActions, strikeLive, strikeStore, type BuyItem, type Group, type HSeg, type Port, type StrikeHud } from './store';
import './hud.css';

const use = <T,>(f: (s: StrikeHud) => T): T => useStore(strikeStore, f);
const useTouch = (): boolean => useStore(hudStore, (s) => s.touch);
const vars = (o: Record<string, string | number>): CSSProperties => o as CSSProperties;

const Segs = ({ s }: { s: HSeg[] }) => <>{s.map((x, i) => x.k
    ? <kbd key={i} className="wk-key wk-key--sm">{x.t}</kbd>
    : <span key={i} style={x.c ? { color: x.c } : undefined}>{x.ic && <Icon raw={x.ic} className="strike-sico" />}{x.t}</span>)}</>;
const text = (s: HSeg[]): string => s.map((x) => x.t).join('');

/** the spark marks either side of big lettering (the reference's yellow ticks) */
function Spark({ r }: { r?: boolean }) {
    const d = 'M30 24 L10 9 M33 34 L6 34 M30 44 L10 59';
    return <svg className={'strike-spark' + (r ? ' r' : '')} viewBox="0 0 40 68" aria-hidden="true" focusable="false"><path className="o" d={d} /><path className="f" d={d} /></svg>;
}

function Portrait({ p }: { p: Port }) {
    return <div className={'strike-tp' + (p.dead ? ' dead' : '') + (p.followed ? ' wsF' : '')} title={p.name}>
        {p.thumb ? <img src={p.thumb} alt="" /> : <img alt="" />}
        {p.icon && <b className="strike-tpi" style={vars({ '--c': p.col })}><Icon raw={p.icon} /></b>}
        {p.dead && <Icon raw={SI.skull} className="strike-tpx" />}
    </div>;
}

/** the phase tag's colour */
function phaseTone(phase: string, core: boolean): string {
    if (core || phase.includes('PLANTED')) return 'core';
    if (phase.includes('BUY')) return 'sun';
    if (phase.includes('WON')) return 'leaf';
    if (phase.includes('LOST')) return 'berry';
    if (phase.includes('READY') || phase.includes('WAITING')) return 'paper';
    return 'sky';
}

function Top() {
    const t = use((s) => s.top);
    if (!t) return null;
    return <>
        <div className="strike-top">
            <div className="strike-port l">{t.left.map((p) => <Portrait key={p.idx} p={p} />)}</div>
            <div className={'strike-score' + (t.core ? ' core' : '')}>
                <b className="ally wk-num">{t.l}</b>
                <div className="strike-clock">
                    <Icon raw={t.core ? SI.core : SI.timer} className={t.core ? 'strike-corei' : 'wk-ico--ink'} />
                    {t.clock && <span>{t.clock}</span>}
                </div>
                <b className="foe wk-num">{t.r}</b>
            </div>
            <div className="strike-port r">{t.right.map((p) => <Portrait key={p.idx} p={p} />)}</div>
        </div>
        {t.phase && <div className={'strike-phase ' + phaseTone(t.phase, t.core)}>{t.phase}</div>}
        {t.info.length > 0 && <div className="strike-wsinfo">{t.info.map((x, i) => <span key={i} className="wk-cap" style={{ color: x.c }}>{x.t}</span>)}</div>}
    </>;
}

function Feed() {
    const f = use((s) => s.feed);
    return <div className="strike-feed">{f.map((x) => <div key={x.id} className={x.mine ? 'mine' : ''}>
        {x.k && <span className="n" style={{ color: x.kc }}>{x.k}</span>}
        {(x.w || x.k) && <span className="w">{x.w}</span>}
        {x.head && <Icon raw={SI.head} tone="sun" className="strike-headi" label="headshot" />}
        <span className="n" style={{ color: x.vc }}>{x.v}</span>
    </div>)}</div>;
}

function Health() {
    const hp = use((s) => s.hp), sh = use((s) => s.sh), extra = use((s) => s.extra), credits = use((s) => s.credits);
    return <div className={'strike-health wk-plate' + (hp <= 30 ? ' low' : '')}>
        {credits !== null && <div className="strike-cr"><span className="wk-label">Credits</span><b><Icon raw={SI.coins} tone="sun" /><span className="wk-num wk-num--sun">{credits}</span></b></div>}
        <div className="strike-meter hp">
            <Icon raw={SI.heart} tone="berry" className="strike-mico" />
            <div className="wk-bar wk-bar--lg strike-hpbar" style={vars({ '--v': Math.max(0, Math.min(1, hp / 100)) })} />
            <b className="wk-num strike-hpn">{hp}<small> / 100</small></b>
        </div>
        <div className={'strike-meter sh' + (sh > 0 ? '' : ' none')}>
            <Icon raw={SI.shield} tone="sky" className="strike-mico" />
            <div className="wk-bar wk-bar--sky strike-shbar" style={vars({ '--v': Math.min(1, sh / 50) })} />
            <b className="wk-num strike-shn">{sh > 0 ? sh : ''}</b>
        </div>
        {extra.length > 0 && <div className="strike-extra"><Segs s={extra} /></div>}
    </div>;
}

function Ammo() {
    const a = use((s) => s.ammo), watching = use((s) => s.watching);
    if (!a) return null;
    return <div className="strike-ammo wk-plate">
        <div className="strike-wname">{a.icon && <Icon raw={a.icon} />}<span>{a.name}</span></div>
        {!watching && <div className={'strike-ammonum' + (a.low ? ' low' : '')}><b className="wk-num">{a.mag}</b>{a.res ? <span className="wk-num">/ {a.res}</span> : null}</div>}
        {!watching && <div className="strike-slots">{a.slots.map((s) => <span key={s.n} className={s.on ? 'on' : ''} style={vars({ '--w': s.col })}><kbd className="wk-key wk-key--sm">{s.n}</kbd>{s.name}</span>)}</div>}
    </div>;
}

/** C, Q and E show their charges as dots; X its points */
function Pips({ s }: { s: string }) {
    return <span className="strike-pips">{Array.from(s).map((c, i) => <i key={i} className={c === '●' ? 'on' : ''} />)}</span>;
}

function Abil() {
    const ab = use((s) => s.abil), touch = useTouch();
    if (!ab) return null;
    return <div className="strike-abil">{ab.map((a) => <div key={a.key} data-ab={a.key} className={'strike-ab' + (a.on ? ' on' : '') + (a.ult ? ' ult' : '')}
        style={vars({ '--c': a.col, '--p': a.p ?? (a.on ? 1 : 0) })} title={a.name}>
        <i className="strike-abface"><Icon raw={a.icon} /></i>
        {!touch && <kbd className="wk-key wk-key--sm">{a.key}</kbd>}
        <em className="strike-abn">{a.key === 'X' ? <span className="wk-num">{a.pips}</span> : <Pips s={a.pips} />}{a.cd ? <span className="wk-num secs" data-live="ecd" data-cd={a.cd} /> : null}</em>
    </div>)}</div>;
}

function Center() {
    const c = use((s) => s.center), touch = useTouch();
    if (!c) return null;
    const t = text(c.big);
    return <div key={c.key} className="strike-center">
        {c.big.length > 0 && <div className={'big' + (t.length > 18 ? ' long' : '')}>
            {!touch || t.length < 16 ? <Spark /> : null}
            <b className="wk-num">{c.big.map((x, i) => <span key={i} style={x.c ? { color: x.c } : undefined}>{x.t}</span>)}</b>
            {!touch || t.length < 16 ? <Spark r /> : null}
        </div>}
        {c.sub.length > 0 && <div className="sm"><Segs s={c.sub} /><span data-live="respawn" /></div>}
    </div>;
}

function Table({ groups, final }: { groups: Group[]; final?: boolean }) {
    return <>{groups.map((g, gi) => <div key={gi} className="strike-tgroup">
        {g.label && <div className={'strike-tsep ' + g.cls}><span className="wk-cap">{g.label}</span></div>}
        <div className="strike-row h"><span /><span>Player</span><span>{g.rows.some((r) => r.credits) ? 'Credits' : ''}</span><span>K</span><span>D</span><span>A</span></div>
        {g.rows.map((r) => <div key={r.idx} className={'strike-row' + (r.me ? ' me' : '') + (r.dead && !final ? ' dead' : '') + (r.gone ? ' gone' : '')}>
            <span className="strike-av">{r.thumb ? <img src={r.thumb} alt="" /> : <img alt="" />}{r.icon && <b className="strike-ricon" style={vars({ '--c': r.col })}><Icon raw={r.icon} /></b>}</span>
            <span className="nm">{r.name}{r.net && <Icon raw={SI.net} tone="sky" className="strike-neti" label="online" />}</span>
            <span className="cr">{r.credits && <><Icon raw={SI.coins} tone="sun" />{r.credits}</>}</span><b>{r.k}</b><b>{r.d}</b><b>{r.a}</b>
        </div>)}
    </div>)}</>;
}

function Scores() {
    const t = use((s) => s.table);
    if (!t) return null;
    return <div className="strike-table wk-panel">
        <div className="wk-sash wk-sash--grape">Scoreboard</div>
        <div className="strike-tbody"><Table groups={t} /></div>
    </div>;
}

function Item({ it }: { it: BuyItem }) {
    const free = it.price === 'free';
    return <button className={'strike-bitem' + (it.own ? ' own' : '') + (it.cant ? ' cant' : '')} data-buy={it.id} style={vars({ '--w': it.col })}
        onClick={(e) => { e.stopPropagation(); strikeActions.buy(it.id); }}>
        <i className="strike-bico">{it.icon && <Icon raw={it.icon} />}</i>
        <b className="nm"><Segs s={it.name} /></b>
        <span className={'strike-price wk-tag ' + (it.own ? 'wk-tag--leaf' : free ? 'wk-tag--sky' : 'wk-tag--sun')}>{it.own ? <Icon raw={SI.check} /> : !free ? <Icon raw={SI.coins} /> : null}{it.price}</span>
        <small>{it.info}</small>
    </button>;
}

function Buy() {
    const b = use((s) => s.buy), touch = useTouch();
    if (!b) return null;
    return <div className="strike-buyscrim"><div className="strike-buy wk-panel" onPointerDown={(e) => e.stopPropagation()}>
        <h3 className="wk-sash wk-sash--sun">{b.title}</h3>
        <div className="bhead">
            {b.credits !== null && <span className="cr wk-plate wk-plate--pill"><Icon raw={SI.coins} tone="sun" /><b className="wk-num wk-num--sun">{b.credits}</b></span>}
            <p className="bnote">{b.note}</p>
            <button className="strike-obtn wk-btn wk-btn--leaf" onClick={() => strikeActions.closeBuy()}><Icon raw={SI.check} />Done{!touch && <kbd className="wk-key wk-key--sm">B</kbd>}</button>
        </div>
        <div className="bbody wk-scroll">
            <div className="bgrid">{b.cols.map((c) => <div key={c.title} className="bcol"><h4 className="wk-label">{c.title}</h4>{c.items.map((it) => <Item key={it.id} it={it} />)}</div>)}</div>
            {b.extra.length > 0 && <><h4 className="wk-label bxh">Gear</h4><div className="bextra">{b.extra.map((it) => <Item key={it.id} it={it} />)}</div></>}
        </div>
    </div></div>;
}

function Results() {
    const r = use((s) => s.results);
    if (!r) return null;
    const t = text(r.title), tone = t.includes('VICTORY') ? 'sun' : t.includes('DEFEAT') ? 'berry' : 'white';
    return <div className="strike-overlay">
        <div className={'strike-res ' + tone}>
            <h2 className="strike-restitle"><Spark /><b className={'wk-num' + (tone === 'white' ? '' : ' wk-num--' + tone)}>{r.title.map((x, i) => <span key={i} style={x.c && tone === 'white' ? { color: x.c } : undefined}>{x.t}</span>)}</b><Spark r /></h2>
            <div className="strike-respanel wk-panel">
                <div className={'wk-sash ' + (tone === 'berry' ? 'wk-sash--berry' : tone === 'sun' ? 'wk-sash--leaf' : 'wk-sash--grape')}>{r.sub || 'Results'}</div>
                <div className="strike-restable wk-scroll"><Table groups={r.groups} final /></div>
                <div className="strike-foot">
                    {r.alt && <button className="strike-obtn wk-btn wk-btn--paper wk-btn--lg" onClick={() => strikeActions.alt()}><Icon raw={SI.leave} tone="ink" />{r.alt}</button>}
                    <button className="strike-obtn solid wk-btn wk-btn--sun wk-btn--lg" onClick={() => strikeActions.main()}>{r.main}{r.left !== null && r.left > 0 ? <span className="strike-left">{r.left}</span> : null}</button>
                </div>
            </div>
        </div>
    </div>;
}

function Watch() {
    const w = use((s) => s.watch), touch = useTouch();
    if (!w) return null;
    return <div className="strike-wsbar wk-plate">
        <div className="wst">
            <div className="wsl"><b className="strike-wstag wk-tag wk-tag--sun"><Icon raw={SI.watch} />WATCHING</b> <span className="wsg">Wobble Strike · </span><Segs s={w.who} /></div>
            {!touch && <div className="wsk"><Segs s={w.keys} /></div>}
        </div>
        <button className="strike-obtn wk-btn wk-btn--plate wk-btn--icon" title="Previous player" aria-label="Previous player" onPointerDown={(e) => { e.stopPropagation(); strikeActions.watchNext(-1); }}><Icon raw={SI.prev} /></button>
        <button className="strike-obtn wk-btn wk-btn--plate wk-btn--icon" title="Next player" aria-label="Next player" onPointerDown={(e) => { e.stopPropagation(); strikeActions.watchNext(1); }}><Icon raw={SI.next} /></button>
        <button className="strike-obtn wk-btn wk-btn--sky wk-btn--icon" title="Change view" aria-label="Change view" onPointerDown={(e) => { e.stopPropagation(); strikeActions.watchView(); }}><Icon raw={SI.watch} /></button>
        <button className="strike-obtn solid wk-btn wk-btn--berry" onClick={() => strikeActions.leave()}><Icon raw={SI.leave} />Leave</button>
    </div>;
}

function Toast() {
    const t = use((s) => s.toast);
    if (!t) return null;
    return <div key={t.key} className="strike-toast">{t.text}</div>;
}

/** everything that moves every frame (only touches the DOM when a value changed) */
function useLive(root: RefObject<HTMLDivElement | null>): void {
    useEffect(() => {
        let raf = 0;
        const last: Record<string, string> = {};
        const q = <T extends HTMLElement>(s: string) => root.current?.querySelector<T>(s) ?? null;
        /** set a style property only when it changes */
        const put = (el: HTMLElement | null, key: string, prop: string, v: string) => {
            if (!el) { delete last[key]; return; }
            if (last[key] === v && el.dataset.k === key) return;
            last[key] = v; el.dataset.k = key; el.style.setProperty(prop, v);
        };
        const tick = () => {
            raf = requestAnimationFrame(tick);
            const el = root.current; if (!el) return;
            const L = strikeLive;
            const xh = q<HTMLElement>('.strike-xhair');
            if (xh) {
                xh.style.display = L.gap < 0 ? 'none' : '';
                if (L.gap >= 0) { const [t, b, l, r] = Array.from(xh.querySelectorAll<HTMLElement>('i')); const g = L.gap; if (t && b && l && r) { t.style.top = (-g - 7) + 'px'; b.style.top = g + 'px'; l.style.left = (-g - 7) + 'px'; r.style.left = g + 'px'; } }
            }
            const sc = q<HTMLElement>('.strike-scope'); if (sc) sc.style.display = L.scope ? 'block' : 'none';
            const hm = q<HTMLElement>('.strike-hitmark'); if (hm) { hm.style.opacity = L.hit > 0 ? '1' : '0'; hm.classList.toggle('kill', L.hitKill); hm.classList.toggle('head', L.hitHead && !L.hitKill); }
            const set = (s: string, v: number) => { const e = q<HTMLElement>(s); if (e) e.style.opacity = String(v); };
            set('.strike-vignette', L.vignette); set('.strike-flash', L.flash); set('.strike-dark', L.dark); set('.strike-stun', L.stun);
            put(q<HTMLElement>('.strike-usebar .wk-bar'), 'use', '--v', Math.min(1, L.use).toFixed(3));
            put(q<HTMLElement>('.strike-hpbar'), 'hp', '--fill', L.hpColor);
            const rs = q<HTMLElement>('[data-live="respawn"]'); if (rs && rs.textContent !== L.respawn) rs.textContent = L.respawn;
            // the signature ability's recharge: seconds on the button while it charges
            const ec = q<HTMLElement>('[data-live="ecd"]');
            if (ec) {
                const secs = L.ecd > 0 ? (L.ecd * Number(ec.dataset.cd || 0)).toFixed(1) + 's' : '';
                if (ec.textContent !== secs) { ec.textContent = secs; ec.closest('.strike-ab')?.classList.toggle('cooling', !!secs); }
            }
            const mini = q<HTMLCanvasElement>('.strike-mini'); if (mini && L.mini) L.mini(mini);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [root]);
}

export function Hud() {
    const open = use((s) => s.open), watching = use((s) => s.watching), dead = use((s) => s.dead), noF = use((s) => s.noFollow), teams = use((s) => s.teams);
    const click = use((s) => s.click), reload = use((s) => s.reload), hint = use((s) => s.hint), useB = use((s) => s.use), results = use((s) => s.results), touch = useTouch();
    const root = useRef<HTMLDivElement>(null);
    useLive(root);
    if (!open) return null;
    const cls = 'strike-hud' + (watching ? ' watching' : '') + (dead ? ' isdead' : '') + (noF ? ' nofollow' : '') + (!teams ? ' dm' : '') + (touch ? ' touch' : '') + (results ? ' res' : '');
    return <div ref={root} className={cls}>
        <Top />
        <canvas className="strike-mini" width={180} height={146} />
        <Feed />
        {!watching && <>
            <div className="strike-scope" />
            <div className="strike-xhair"><i className="t" /><i className="b" /><i className="l" /><i className="r" /><b /></div>
            <div className="strike-hitmark" />
            <div className="strike-vignette" />
            <div className="strike-stun" />
            <div className="strike-dark" />
            <div className="strike-flash" />
        </>}
        {!(watching && noF) && <Health />}
        {!watching && <Abil />}
        {!(watching && noF) && <Ammo />}
        {!watching && useB && <div className="strike-usebar"><div className="lbl wk-cap"><Icon raw={SI.core} className="strike-corei" />{useB.label}</div><div className="wk-bar wk-bar--lg" /></div>}
        {hint.length > 0 && !(dead && !watching) && <div className="strike-hint"><Segs s={hint} /></div>}
        <Center />
        {!watching && reload && <div className={'strike-reload' + (reload.startsWith('Reloading') ? '' : ' warn')}>{reload.startsWith('Reloading') && <Icon raw={SI.reload} className="strike-spin" />}{reload}</div>}
        {click && !watching && !results && <div className="strike-click" onClick={() => strikeActions.lockMouse()}>
            <span className="wk-btn wk-btn--sun wk-btn--lg"><Icon raw={SI.click} />Click to play</span>
            <small><kbd className="wk-key wk-key--sm">Esc</kbd> opens the menu</small>
        </div>}
        <Scores />
        <Buy />
        <Watch />
        <Results />
        <Toast />
    </div>;
}
